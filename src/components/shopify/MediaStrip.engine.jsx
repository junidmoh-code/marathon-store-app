// ─── ENGINE of MediaStrip.jsx ───
// Moved out of MediaStrip.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMediaStripEngine: the publishing photos and videos: add, move, primary, remove
// makeAiReplace: AI Studio: the new photo in place of the one it came from
// makeAiAdd: AI Studio: the new photo added to the list
import { useEffect, useRef, useState } from "react";
import { GRAY, GREEN, RED, AMBER, BLUE_L, tabOff } from "../stock/ui";
import { shopifyVideoProblem, MAX_PUBLISH_MEDIA, resolveMediaList, storagePathOf } from "./publishShared";
import { isOn } from "./shopifyPublishCore";
import { prepareMediaItem, pickedKind, pickedFileProblem, newMediaId } from "./mediaUpload";
import { commitPublishMedia } from "./publishMediaCommit";
import { browserPrimaryPhotoDeps } from "./appPhoto";
import { moveItem, makePrimary, removeItem, replaceItem } from "./mediaEdits";
import { usePermissions } from "../PermissionsContext";
import { auth } from "../../firebase";

/*@lift core1*/

// What the reconciler last said about an item on Shopify, in Junid's words.
const SHOPIFY_STATE = {
  queued: { text: "waiting for its turn to go to Shopify", color: GRAY },
  uploading: { text: "sending to Shopify", color: BLUE_L },
  processing: { text: "Shopify is processing it", color: BLUE_L },
  ready: { text: "on Shopify", color: GREEN },
  failed: { text: "Shopify could not process it", color: RED },
};
export function shopifyLine(item, node) {
  const tooBig = shopifyVideoProblem(item);
  if (tooBig) return { text: tooBig, color: AMBER, tooBig: true };
  const st = node?.mediaShopify?.[item.id];
  if (st && SHOPIFY_STATE[st.status]) {
    const s = SHOPIFY_STATE[st.status];
    return { text: st.note ? `${s.text} — ${st.note}` : s.text, color: s.color };
  }
  if (node?.state === "live") return { text: "goes to Shopify at the next sync (within a few minutes)", color: GRAY };
  return { text: "goes to Shopify when the product is published", color: GRAY };
}

const fmtDuration = (ms) => {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const fmtBytes = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);/*@end core1*/
/*@lift core2*/

const PHASE_TEXT = {
  waiting: "waiting", hashing: "checking the file", checking: "checking it isn't another product's",
  uploading: "uploading", paused: "paused — no connection; resumes by itself", poster: "saving the preview",
  saving: "adding to the list", done: "added", failed: "not added",
};/*@end core2*/

export {
  SHOPIFY_STATE, fmtDuration, fmtBytes, PHASE_TEXT,
};

export function useMediaStripEngine({ product, node, onChanged }) {/*@lift useMediaStripEngine*/
  const { hasPermission, isSuperAdmin } = usePermissions();
  const canGenerate = isSuperAdmin || hasPermission("photo_generation");
  const { items } = resolveMediaList(node, product);
  const [sel, setSel] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState(null);
  const [queue, setQueue] = useState([]); // [{ key, label, kind, phase, done, total, error, cancel }]
  const nodeRef = useRef(node);
  useEffect(() => { nodeRef.current = node; }, [node]);
  const runningRef = useRef(false);
  const galleryRef = useRef(null);
  const photoCamRef = useRef(null);
  const videoCamRef = useRef(null);
  const live = isOn(node);
  const selected = sel !== null ? items[sel] : null;
  useEffect(() => { setConfirmRemove(false); }, [sel]);
  useEffect(() => { if (sel !== null && sel >= items.length) setSel(null); }, [sel, items.length]);

  // EVERY list write goes through commitPublishMedia, which makes the app
  // photo follow a changed PRIMARY (primaryPhotoCore). Here: fold the node
  // back and say what happened to the app photo. → the store's answer.
  const commit = async (op, node0, list) => {
    const { res, app } = await commitPublishMedia(product, node0, op, list, browserPrimaryPhotoDeps);
    if (!res?.ok) return res;
    nodeRef.current = res.node;
    onChanged(product.id, res.node);
    if (app && !app.ok) setErr(app.message);
    else if (app?.changed) setNote("The new primary photo is now the product's photo in the app too.");
    return res;
  };

  // → true iff the list committed.
  const write = async (next, after) => {
    if (!next) return false;
    setBusy(true); setErr(null); setNote(null);
    try {
      // The basis is the SAME snapshot `items` came from (the rendered node):
      // a write computed from a list that has since grown must be refused,
      // never silently drop what was added in between.
      const res = await commit("set", node, next);
      if (!res?.ok) { setErr(res?.message || "Not saved."); return false; }
      after?.();
      return true;
    } catch (e) {
      setErr(String(e?.message || e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  // ── ADDING ──────────────────────────────────────────────────────────────────
  const patchRow = (key, patch) => setQueue((q) => q.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // ONE pump drains the pending rows in order, whatever batch they came from:
  // files picked while an upload is still running join the same line.
  const pendingRef = useRef([]);
  const pump = async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      while (pendingRef.current.length) {
        const row = pendingRef.current.shift();
        patchRow(row.key, { phase: "hashing" });
        try {
          const current = resolveMediaList(nodeRef.current, product).items;
          const item = await prepareMediaItem(product.id, row.file, {
            existing: current,
            uid: auth.currentUser?.uid || null,
            onStep: ({ phase, done, total }) => patchRow(row.key, { phase, done, total }),
            registerCancel: (fn) => patchRow(row.key, { cancel: fn }),
          });
          patchRow(row.key, { phase: "saving", cancel: null });
          const res = await commit("append", nodeRef.current, [item]);
          if (!res?.ok) throw new Error(res?.message || "Not saved.");
          patchRow(row.key, { phase: "done" });
        } catch (e) {
          const canceled = /canceled|cancelled/i.test(String(e?.code || e?.message || ""));
          patchRow(row.key, { phase: "failed", cancel: null,
                              error: canceled ? "Cancelled — nothing was added." : String(e?.message || e) });
        }
      }
    } finally {
      runningRef.current = false;
      // Finished rows fade from the queue; refusals stay until dismissed.
      setTimeout(() => setQueue((q) => q.filter((r) => r.phase !== "done")), 2500);
    }
  };

  const onPicked = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;
    setErr(null); setNote(null);
    // Files still waiting in the queue count against Shopify's cap too.
    const room = MAX_PUBLISH_MEDIA - items.length - pendingRef.current.length;
    // With no photo in the list yet a video cannot go first, so photos go first.
    const hasPhoto = items.some((m) => m.type === "photo");
    const ordered = hasPhoto ? files : [...files.filter((f) => pickedKind(f) === "photo"), ...files.filter((f) => pickedKind(f) !== "photo")];
    const rows = ordered.map((file, i) => {
      const kind = pickedKind(file);
      const problem = pickedFileProblem(file) || (i >= room ? `Shopify takes at most ${MAX_PUBLISH_MEDIA} photos and videos per product.` : null);
      return { key: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`, kind: kind || "file",
               label: `${kind === "video" ? "Video" : "Photo"} ${i + 1} of ${ordered.length}${kind === "video" ? ` · ${fmtBytes(file.size)}` : ""}`,
               phase: problem ? "failed" : "waiting", error: problem, file };
    });
    setQueue((q) => [...q.filter((r) => r.phase !== "done"), ...rows]);
    pendingRef.current.push(...rows.filter((r) => r.phase === "waiting"));
    pump();
  };
  const uploading = queue.some((r) => !["done", "failed"].includes(r.phase));

  const chip = (label, onClick, enabled = true, style = {}) => (
    <button key={label} type="button" disabled={busy || !enabled} onClick={onClick}
      style={{ ...tabOff, padding: "6px 11px", fontSize: "0.7rem", opacity: busy || !enabled ? 0.45 : 1, ...style }}>
      {label}
    </button>
  );

  const i = sel;
  const back = i !== null ? moveItem(items, i, -1) : null;
  const fwd = i !== null ? moveItem(items, i, 1) : null;
  const prim = i !== null ? makePrimary(items, i) : null;
  const rem = i !== null ? removeItem(items, i) : null;
  const line = selected ? shopifyLine(selected, node) : null;
  const photoCount = items.filter((m) => m.type === "photo").length;/*@end useMediaStripEngine*/
  return {
    hasPermission, isSuperAdmin, canGenerate, items, sel, setSel, confirmRemove, setConfirmRemove, busy, setBusy, err, setErr, note, setNote, queue,
    setQueue, nodeRef, runningRef, galleryRef, photoCamRef, videoCamRef, live, selected, commit, write, patchRow, pendingRef, pump, onPicked, uploading,
    chip, i, back, fwd, prim, rem, line, photoCount,
  };
}

export function makeAiReplace({ write, items }) {
  return /*@lift makeAiReplace*/(url, sourceUrl, meta = {}) => write(replaceItem(items, sourceUrl, {
                  id: newMediaId(), type: "photo", url, path: storagePathOf(url) || undefined, sha256: meta.sha256,
                  source: "ai", derivedFrom: sourceUrl, addedBy: auth.currentUser?.uid || undefined,
                }))/*@end makeAiReplace*/;
}

export function makeAiAdd({ setBusy, setErr, commit, nodeRef, selected, setSel, product }) {
  return /*@lift makeAiAdd*/async (url, meta = {}) => {
                  setBusy(true); setErr(null);
                  try {
                    const res = await commit("append", nodeRef.current, [{
                      id: newMediaId(), type: "photo", url, path: storagePathOf(url) || undefined,
                      sha256: meta.sha256, source: "ai", derivedFrom: selected.url,
                      ...(auth.currentUser?.uid ? { addedBy: auth.currentUser.uid } : {}),
                    }]);
                    if (!res?.ok) { setErr(res?.message || "Not saved."); return false; }
                    setSel(resolveMediaList(res.node, product).items.length - 1);
                    return true;
                  } finally { setBusy(false); }
                }/*@end makeAiAdd*/;
}
