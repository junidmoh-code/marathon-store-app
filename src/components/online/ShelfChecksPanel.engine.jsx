// ─── ENGINE of ShelfChecksPanel.jsx ───
// Moved out of ShelfChecksPanel.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useShelfChecksEngine: the shelf checks list and the website orders that reached Central
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";

/*@lift core1*/

const webShelfList = httpsCallable(functions, "webShelfList");
const webShelfAnswer = httpsCallable(functions, "webShelfAnswer");
const REFRESH_MS = 60 * 1000;/*@end core1*/
/*@lift core2*/

/** A keyboard-wedge scanner types the code fast and ends with Enter. → the code, or null while typing. */
export function scanBuffer() {
  let buf = "", last = 0;
  return (key, at) => {
    if (key === "Enter") { const code = buf; buf = ""; return code.length >= 6 ? code : null; }
    if (key.length !== 1) return null;
    if (at - last > 80) buf = ""; // a person typing, not a scanner
    last = at; buf += key;
    return null;
  };
}/*@end core2*/

export {
  webShelfList, webShelfAnswer, REFRESH_MS,
};

export function useShelfChecksEngine({ loc, style = null, active = true, mode = "inline", onStatus = null, stripOnly = false }) {/*@lift useShelfChecksEngine*/
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(false); // no permission / not a place with a list
  const [busyId, setBusyId] = useState(null);
  const [note, setNote] = useState(null);
  const [open, setOpen] = useState(true);
  const live = useRef(true);
  const onStatusRef = useRef(onStatus);
  onStatusRef.current = onStatus;
  // The place the panel is showing NOW: an answer for a place the screen has left is ignored.
  const locNow = useRef(loc);
  locNow.current = loc;
  const activeRef = useRef(active);
  activeRef.current = active;
  const onRef = useRef(true);
  // Strip-only: the website strip shows whatever the shelf-check switch says, so it keeps the one-minute refresh.
  onRef.current = stripOnly || (data ? data.on !== false : true);
  const now = Date.now();

  const load = useCallback(async () => {
    if (!loc) return;
    try {
      const res = await webShelfList({ loc });
      if (live.current && locNow.current === loc) { setData(res.data); setHidden(false); if (onStatusRef.current) onStatusRef.current({ on: res.data?.on !== false }); }
    } catch (err) {
      if (!live.current || locNow.current !== loc) return;
      if (err?.code === "functions/permission-denied" || err?.code === "functions/unauthenticated") setHidden(true);
      // Any other failure: keep what is on screen; the next refresh tries again.
    }
  }, [loc]);

  useEffect(() => {
    live.current = true;
    setData(null); setHidden(false);
    load();
    // Every minute while the screen is in front; every ten minutes otherwise (a hidden tab, or a shop that is
    // switched off — so a shop Junid switches on gets its tab without a reload).
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      if (typeof document !== "undefined" && document.hidden) return;
      if ((activeRef.current && onRef.current) || ticks % 10 === 0) load();
    }, REFRESH_MS);
    return () => { live.current = false; clearInterval(id); };
  }, [load]);

  const answer = useCallback(async (check, result, count) => {
    setBusyId(check.id); setNote(null);
    try {
      const res = await webShelfAnswer({ loc, id: check.id, result, ...(result === "count" ? { count } : {}) });
      if (!live.current || locNow.current !== loc) return;
      setData(res.data);
      if (res.data?.ok === false) setNote(res.data.reason === "stale" || res.data.reason === "gone" ? "That shelf has changed since this morning, so it is off the list." : "That did not save. Try again.");
    } catch {
      if (live.current) setNote("That did not save. Try again.");
    } finally {
      if (live.current) setBusyId(null);
    }
  }, [loc]);

  // A scan of a listed single piece is "Found". Nothing is typed.
  const checks = useMemo(() => (stripOnly ? [] : data?.checks || []), [data, stripOnly]);
  useEffect(() => {
    // Only while this screen is the one in front (a hidden tab must not answer a scan made on another).
    if (!checks.length || !active) return undefined;
    const feed = scanBuffer();
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      const code = feed(e.key, e.timeStamp);
      if (!code) return;
      const hit = checks.find((c) => c.barcode && String(c.barcode) === code);
      if (!hit) return;
      if (hit.confirm || Number(hit.shown) === 1) answer(hit, "found");
      else setNote(`${hit.name}: tap how many are on the shelf.`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [checks, answer, active]);

  if (!loc || hidden || !data) return null;
  const done = stripOnly ? 0 : (data.today?.found || 0) + (data.today?.notFound || 0) + (data.today?.counted || 0) + (data.today?.corrected || 0);
  const webRows = loc === "central" ? data.webRows || [] : [];/*@end useShelfChecksEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    data, setData, hidden, setHidden, busyId, setBusyId, note, setNote, open, setOpen, live, onStatusRef, locNow, activeRef, onRef, now, load, answer,
    checks, done, webRows,
  };
}
