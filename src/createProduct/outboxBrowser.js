// The Add Product outbox, wired to this app: the createProduct callable, the
// device's IndexedDB, Storage for the photo, and the signed-in user.
//
// SIGN-OUT STOPS IT AT ONCE (synchronously, in the auth callback): nothing is
// sent for a user who has signed out. Their drafts stay on the device and
// resume the next time that same user signs in — on this device.
import { useSyncExternalStore } from "react";
import { httpsCallable } from "../utils/callable.js";
import { onAuthStateChanged } from "firebase/auth";
import { ref, get, update } from "firebase/database";
import { ref as storageRef, uploadBytesResumable, getDownloadURL, uploadBytes, deleteObject } from "firebase/storage";
import { auth, database, functions, storage } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { deviceStamp } from "../device/deviceStamp";
import { writeProductThumb } from "../utils/productThumb";
import { uploadPhotoMasterBestEffort } from "../utils/photoMasterBrowser";
import { extractDominantColours } from "../utils/dominantColours";
import { answerStyleCodeSibling, recordLabelCodes } from "../components/stock/hubCleanupStore";
import { createOutbox } from "./outboxCore";
import { createDraftStore } from "./draftStore";
import { runFollowUps } from "./followUps";
import { cleanCreatePayload } from "./createProductCore";
import { noteServerCreateMissing } from "./flag";

// A resumable upload: a dropped line pauses it and it carries on by itself.
// One that makes NO progress for STALL_MS is cancelled and fails, so the
// outbox tries it again after its wait instead of hanging on it (S25-FASTSAVE).
export const STALL_MS = 2 * 60 * 1000;
const uploadPhoto = (path, blob, metadata) => new Promise((resolve, reject) => {
  const r = storageRef(storage, path);
  const task = uploadBytesResumable(r, blob, metadata);
  let last = -1, timer = null;
  const arm = () => { clearTimeout(timer); timer = setTimeout(() => { try { task.cancel(); } catch { /* already over */ } reject(new Error("The photo upload made no progress. It will be tried again.")); }, STALL_MS); };
  arm();
  task.on("state_changed",
    (snap) => { if (snap.bytesTransferred !== last) { last = snap.bytesTransferred; arm(); } },
    (err) => { clearTimeout(timer); reject(err); },
    () => { clearTimeout(timer); getDownloadURL(r).then(resolve, reject); });
});
const uploadThumbObject = (path, blob, metadata) => uploadBytes(storageRef(storage, path), blob, metadata);
const removeThumbObject = (path) => deleteObject(storageRef(storage, path));

export const browserFollowUpDeps = {
  uploadPhoto,
  writeThumb: (pid, blob) => writeProductThumb(pid, blob, { upload: uploadThumbObject, remove: removeThumbObject }),
  uploadMaster: (pid, file) => uploadPhotoMasterBestEffort(pid, file, { by: auth.currentUser?.uid ?? null }),
  extractColours: (blob) => extractDominantColours(blob),
  readPhotoUrl: async (pid) => (await get(ref(database, `products/${pid}/photoUrl`))).val() || null,
  patchProduct: (pid, patch) => update(ref(database, `products/${pid}`), patch),
  answerSibling: (args) => answerStyleCodeSibling(args),
  recordLabelCodes: (args) => recordLabelCodes(args),
  nowMs: () => serverNowMs(),
};

const newProductId = () => "p" + serverNowMs();
const newKey = () => {
  try { return crypto.randomUUID().replace(/-/g, ""); }
  catch { return `k${serverNowMs().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`.slice(0, 40).padEnd(16, "0"); }
};

let callable = null;
const send = async (payload, forUid) => {
  // The call carries whoever is signed in NOW. If that is no longer the person
  // whose draft this is (an account switch between the queue and the send),
  // nothing is sent: the draft stays with its owner (Sonnet review, #1055).
  const me = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null;
  if (forUid && me !== forUid) { const e = new Error("signed-in account changed"); e.code = "aborted"; throw e; }
  if (!callable) callable = httpsCallable(functions, "createProduct", { timeout: 70000 });
  return (await callable(payload)).data;
};

export const outbox = createOutbox({
  store: createDraftStore(),
  send,
  followUp: (draft) => runFollowUps(draft, browserFollowUpDeps),
  newProductId,
  onFeatureMissing: noteServerCreateMissing,
});

let wired = false;
/** Idempotent. Called at app start and by the Admin screen. */
export function startProductOutbox() {
  if (wired) return;
  wired = true;
  try {
    onAuthStateChanged(auth, (user) => {
      if (user && !user.isAnonymous) outbox.start(user.uid);
      else outbox.stop();
    });
  } catch { /* no auth — nothing to send for */ }
  try {
    window.addEventListener("online", () => { outbox.retryNow(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") outbox.retryNow(); });
  } catch { /* no DOM */ }
}

/**
 * The form's Save. Checks the draft the way the server will, takes it, and
 * returns at once: { ok:true, key } — or { ok:false, message } with NOTHING
 * taken, so the form keeps every field.
 */
export function acceptProductDraft({ form, recvQtys, recvLoc, intake, needsSources = false }) {
  startProductOutbox();
  const uid = auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser.uid : null;
  if (!uid) return { ok: false, message: "Sign in again, then save." };
  const by = deviceStamp();
  const cleaned = cleanCreatePayload({
    key: newKey(),
    productId: newProductId(),
    form: {
      name: form.name, categoryKey: form.categoryKey, sizeRun: form.sizeRun, photo: form.photo, hubs: form.hubs,
      stockPrice: form.stockPrice, retailPrice: form.retailPrice, hasShoeBoxOption: form.hasShoeBoxOption,
      printedBarcode: form.printedBarcode || null,
    },
    intake: intake ? {
      styleCode: intake.styleCode ?? null, labelColorway: intake.labelColorway ?? null, labelUpc: intake.labelUpc ?? null,
      labelModelName: intake.labelModelName ?? null, styleCodeSource: intake.styleCodeSource ?? null,
      styleCodeFetchedAt: intake.styleCodeFetchedAt ?? null, exempt: intake.exempt ?? null,
    } : null,
    recvLoc, recvQtys,
    by: { deviceId: by.deviceId, personName: by.personName, store: by.store, homeStore: by.homeStore, away: by.away },
  });
  if (!cleaned.ok) return { ok: false, message: cleaned.message };
  // Start (or re-start) for this user BEFORE accepting: accept needs a user.
  outbox.start(uid);
  try {
    const { key, persisted } = outbox.accept({
      key: cleaned.payload.key, payload: cleaned.payload, name: cleaned.payload.form.name,
      extras: { form, recvQtys, recvLoc, intake, needsSources },
    });
    return { ok: true, key, persisted };
  } catch (err) {
    return { ok: false, message: String(err?.message || err) };
  }
}

export function useSavingProducts() {
  return useSyncExternalStore(outbox.subscribe, outbox.getSnapshot, outbox.getSnapshot);
}
