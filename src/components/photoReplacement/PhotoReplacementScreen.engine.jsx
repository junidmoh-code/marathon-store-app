// ─── ENGINE of PhotoReplacementScreen.jsx ───
// Moved out of PhotoReplacementScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePhotoReplacementEngine: the photo replacement queue: take or keep a photo, skip, pick from up next
import { useEffect, useMemo, useRef, useState } from "react";
import { photoReplacementQueue, photoReplacementReason, photoReplacementDone, isPhotoReplaced, photoAddedBy, canKeepCurrentPhoto } from "../../utils/photoReplacement";
import { serverNowMs } from "../../utils/serverTime";

/*@lift core1*/

const SAST_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const saDayStartMs = (now) => Math.floor((now + SAST_MS) / DAY_MS) * DAY_MS - SAST_MS;/*@end core1*/
/*@lift core2*/

function useName(uid, nameOf) {
  const [name, setName] = useState(null);
  useEffect(() => {
    let live = true;
    setName(null);
    if (uid && nameOf) Promise.resolve(nameOf(uid)).then((n) => { if (live) setName(n || null); }).catch(() => {});
    return () => { live = false; };
  }, [uid, nameOf]);
  return name;
}

// Finished this session, kept across leaving and reopening the card, so a
// product cannot reappear (and be done twice) before the mirror delivers its
// photoReplaced (Sonnet review #1034).
// Per person: on a shared phone the next account starts from the catalogue.
const sessionDoneByUid = new Map();
const sessionDoneFor = (uid) => {
  const k = uid || "";
  if (!sessionDoneByUid.has(k)) sessionDoneByUid.set(k, new Set());
  return sessionDoneByUid.get(k);
};/*@end core2*/
/*@lift core3*/

// THE WHOLE LIST CAN BE PICKED FROM (Junid, 3 Dec 2026). The list used to stop
// at six rows, so only those six could be picked. Now every product waiting is
// in it. Rows mount a page at a time as the end of the list scrolls into view,
// and each row's thumbnail is the 300px till thumbnail fetched by the browser
// only when it is about to be seen (PrimaryPhoto: loading="lazy") — so a list
// of hundreds costs what is on screen. No read is added: the rows come from
// the catalogue this device already holds.
export const UP_NEXT_PAGE = 30;
/** The rows to mount: everything waiting except the one shown big, up to `shown`. PURE. */
export function upNextRows(queue, current, shown = Infinity) {
  const rest = (queue || []).filter((p) => p !== current);
  return { rows: rest.slice(0, Math.max(0, shown)), total: rest.length };
}/*@end core3*/

export {
  SAST_MS, DAY_MS, useName, sessionDoneByUid, sessionDoneFor,
};

export function usePhotoReplacementEngine({ products, uid, actions, onExit }) {/*@lift usePhotoReplacementEngine*/
  const [doneLocal, setDoneLocal] = useState(() => new Set(sessionDoneFor(uid)));
  // The product the camera / library was opened FOR. The camera can stay open
  // for a while; if the list shifts meanwhile, the photo still goes to this
  // product — never to whichever one happens to be first by then.
  const targetRef = useRef(null);
  const [skipped, setSkipped] = useState([]);
  const [pickedId, setPickedId] = useState(null);
  const [busy, setBusy] = useState(null);       // "replace" | "keep" | null
  const [error, setError] = useState(null);
  const [flash, setFlash] = useState(null);
  const cameraRef = useRef(null);
  const libraryRef = useRef(null);
  // Without IntersectionObserver (an old webview) nothing could ask for the next page, so every row mounts.
  const [shown, setShown] = useState(() => (typeof IntersectionObserver === "undefined" ? Infinity : UP_NEXT_PAGE));
  const sentinelRef = useRef(null);

  const queue = useMemo(() => {
    const q = photoReplacementQueue(products).filter((p) => !doneLocal.has(p.id));
    if (!skipped.length) return q;
    const skip = new Set(skipped);
    return [...q.filter((p) => !skip.has(p.id)), ...skipped.map((id) => q.find((p) => p.id === id)).filter(Boolean)];
  }, [products, doneLocal, skipped]);

  const dayStart = saDayStartMs(serverNowMs());
  const done = useMemo(() => photoReplacementDone(products, { uid, dayStartMs: dayStart }), [products, uid, dayStart]);
  const current = queue.find((p) => p.id === pickedId) || queue[0] || null;
  const reason = current ? photoReplacementReason(current) : null;
  const canKeep = current ? canKeepCurrentPhoto(current, uid) : false;
  const creatorName = useName(current?.createdBy?.uid || null, actions?.nameOf);
  const photoBy = current ? photoAddedBy(current) : null;
  const photoByName = useName(photoBy && photoBy !== current?.createdBy?.uid ? photoBy : null, actions?.nameOf);
  const { rows: upNext, total: upNextTotal } = upNextRows(queue, current, shown);
  const moreToMount = upNext.length < upNextTotal;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !moreToMount || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setShown((n) => n + UP_NEXT_PAGE); }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [moreToMount, upNext.length]);

  const finished = (p, text) => {
    sessionDoneFor(uid).add(p.id);
    setDoneLocal((s) => new Set(s).add(p.id));
    setSkipped((s) => s.filter((id) => id !== p.id));
    setPickedId(null);
    setFlash(text);
    setTimeout(() => setFlash(null), 1800);
  };

  const onFile = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";            // the same photo picked twice must still fire
    const targetId = targetRef.current;
    targetRef.current = null;
    if (!file || busy || !targetId) return;
    const p = queue.find((x) => x.id === targetId);
    if (!p) { setError("That product is no longer in the list (it was finished while the camera was open) — nothing was saved."); return; }
    setBusy("replace"); setError(null);
    try {
      const r = await actions.replace(p, file, { uid });
      if (r?.ok) finished(p, `✓ ${p.name || "Product"} — new photo saved`);
      else if (r?.already) { finished(p, `${p.name || "Product"} was already done on another phone`); }
      else setError(r?.message || "The photo could not be saved. Try again.");
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setBusy(null); }
  };

  const onKeep = async () => {
    if (!current || busy) return;
    const p = current;
    setBusy("keep"); setError(null);
    try {
      const r = await actions.keep(p, { uid });
      if (r?.ok) finished(p, `✓ ${p.name || "Product"} — photo kept`);
      else if (r?.already) { finished(p, `${p.name || "Product"} was already done on another phone`); }
      else setError(r?.message || "Could not save. Try again.");
    } catch (err) {
      setError(String(err?.message || err));
    } finally { setBusy(null); }
  };

  const skip = () => {
    if (!current || busy) return;
    setSkipped((s) => [...s.filter((id) => id !== current.id), current.id]);
    setPickedId(null);
    setError(null);
  };

  // Finished here but not yet back through the mirror: counted once, until
  // the catalogue itself carries photoReplaced.
  const pending = [...doneLocal].filter((id) => {
    const p = (products || []).find((x) => x && x.id === id);
    return p && !isPhotoReplaced(p);
  }).length;
  const mineToday = done.mineToday + pending;
  const totalDone = done.total + pending;/*@end usePhotoReplacementEngine*/
  return {
    doneLocal, setDoneLocal, targetRef, skipped, setSkipped, pickedId, setPickedId, busy, setBusy, error, setError, flash, setFlash, cameraRef,
    libraryRef, shown, setShown, sentinelRef, queue, dayStart, done, current, reason, canKeep, creatorName, photoBy, photoByName, upNext, upNextTotal,
    moreToMount, finished, onFile, onKeep, skip, pending, mineToday, totalDone,
  };
}
