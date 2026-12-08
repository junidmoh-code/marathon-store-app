"use strict";
// ─── bfApprovedPhotoMain: an approved generated photo becomes the app's main photo ──
// S33-PHOTOMAIN, Junid 8 Dec 2026. Every approval on the Black Friday card (any tab,
// one tap or bulk, a New Arrivals approval mirrored in, an Undo that approves again)
// ends as a write to bf_campaign_2026/picks/{pid} — the same write bfWebQueue turns
// into the Shopify publish and the posting brain reads for the WhatsApp group poster.
// This trigger is the THIRD effect of that one write: the app's main photo. It never
// writes the pick, the web queue, the poster or Shopify, so nothing is posted or
// published twice, and it never generates anything.
//
// Order: the 300px till thumbnail is rebuilt FIRST (from the approved photo), then
// photoUrl moves — so a device that sees the new photoUrl never caches the old thumbnail.
// Deploy BY NAME: firebase deploy --only functions:bfApprovedPhotoMain
const { onValueWritten } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const core = require("./approvedMain.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}
const BUCKET = "marathon-club.firebasestorage.app";
const ROOT = "bf_campaign_2026";

/** Rebuild products/{pid}/thumb_300.webp from the approved photo (overwrites: the photo moved). */
async function rebuildThumb({ bucket, sharp, newToken = () => require("node:crypto").randomUUID() }, pid, url) {
  const source = core.pathOf(url);
  if (!source || !source.startsWith(`products/${pid}/`)) return { made: false };
  const [buf] = await bucket.file(source).download();
  const webp = await sharp(buf, { failOn: "none" }).rotate().resize({ width: 300, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
  await bucket.file(`products/${pid}/thumb_300.webp`).save(webp, {
    resumable: false,
    metadata: { contentType: "image/webp", cacheControl: "public, max-age=0, must-revalidate",
      metadata: { kind: "thumb", by: "bfApprovedPhotoMain", firebaseStorageDownloadTokens: newToken() } },
  });
  return { made: true, bytes: webp.length };
}

/** Read the product's photo fields (keyed reads only) and apply the patch. → { done, why? } */
async function applyApproved({ db, bucket, sharp, now = () => Date.now(), checkPick = true }, pid, url, by = null) {
  const kid = (k) => db.ref(`products/${pid}/${k}`).once("value").then((s) => s.val());
  const vals = await Promise.all(core.FIELDS.map(kid));
  const product = Object.fromEntries(core.FIELDS.map((k, i) => [k, vals[i]]));
  if (!product.name && !product.photoUrl) return { done: false, why: "no product" };
  if (product.mergedInto || product.deleted) return { done: false, why: "merged or deleted" };
  // The original behind a generated main, when it is not already recorded: the history says.
  if (core.isAiPhotoUrl(product.photoUrl) && !product.photoUrlOriginal) product.photoHistory = await kid("photoHistory");
  const at = now();
  const patch = core.approvedMainPatch(pid, product, url, { at, by });
  if (!patch) return { done: false, why: "already the main photo, or not a generated photo of this product" };
  if ("photoUrl" in patch) {
    // No thumbnail of the new photo → the main photo does not move (an old thumbnail under the new photo's
    // marker would show the old picture on every till for good — productThumbReady never replaces one).
    try { await rebuildThumb({ bucket, sharp }, pid, url); }
    catch (e) { return { done: false, why: `thumbnail: ${String((e && e.message) || e)}` }; }
    // The rebuild took seconds: a newer approval, or a staff re-shoot, meanwhile wins (re-checked, then written).
    const [pickNow, photoNow] = await Promise.all([db.ref(`${ROOT}/picks/${pid}`).once("value").then((s) => s.val()), kid("photoUrl")]);
    if (checkPick && !(pickNow && pickNow.state === "approved" && pickNow.shown === url)) return { done: false, why: "approval changed meanwhile" };
    if ((photoNow ?? null) !== (product.photoUrl ?? null)) return { done: false, why: "main photo changed meanwhile" };
  }
  await db.ref(`products/${pid}`).update(patch);
  return { done: true, patch };
}

const bfApprovedPhotoMain = onValueWritten(
  { ref: `/${ROOT}/picks/{pid}`, instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "512MiB",
    timeoutSeconds: 60, concurrency: 4, maxInstances: 10, retry: false },
  async (event) => {
    const pid = event.params.pid;
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(String(pid))) return;
    const ch = core.pickChange(event.data.before.val(), event.data.after.val());
    if (!ch) return;
    const db = admin.database();
    // Only the pick as it is NOW counts (events can arrive late or out of order).
    const now = (await db.ref(`${ROOT}/picks/${pid}`).once("value")).val();
    if (!now || now.state !== "approved" || now.shown !== ch.url) return;
    try {
      const out = await applyApproved({ db, bucket: admin.storage().bucket(BUCKET), sharp: require("sharp") }, pid, ch.url, now.approvedBy || now.by || null);
      if (out.done) console.log(`bfApprovedPhotoMain ${pid}: main photo set`);
    } catch (e) {
      console.error(`bfApprovedPhotoMain ${pid}: ${String((e && e.message) || e)}`);
    }
  },
);

module.exports = { bfApprovedPhotoMain, _internals: { applyApproved, rebuildThumb } };
