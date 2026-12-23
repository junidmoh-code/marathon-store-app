// ─── ENGINE of FindBox.jsx ───
// Moved out of FindBox.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useUploadBoxEngine: uploading a photo of the product's box
// useFindBoxEngine: finding the product's box online, or generating one
import { boxKindOf } from "../../../functions/lib/box-kinds.mjs";
import { useEffect, useRef, useState } from "react";

/*@lift core1*/

export const FIND_POLL_MS = 1_500;
export const FIND_WAIT_MS = 20_000;   // the longest the card ever shows "finding box…"
export const GEN_WAIT_MS = 25_000;/*@end core1*/
/*@lift core2*/
// The plural for "Use for all Cartier watches".
const PLURAL = { shoe: "shoes", watch: "watches", glasses: "glasses", perfume: "perfumes", jewellery: "jewellery", bag: "bags", cap: "caps", belt: "belts", wallet: "wallets", gift: "products" };/*@end core2*/
/*@lift core3*/

const errText = (e) => String((e && e.message) || e || "Something went wrong").replace(/^.*?:\s(?=[A-Z])/, "");/*@end core3*/
/*@lift core4*/

/** A photo file → base64 JPEG, at most 1600 px (the phone's photos are far larger). */
export async function fileToJpegBase64(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file is not a photo.")); i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * s)); c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * s));
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.86).split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}

/** Tells the list that this row's panel is open (true) and closed or gone (false): nothing may move meanwhile. */
function useOpenSignal(open, onOpenChange) {
  const cb = useRef(onOpenChange);
  cb.current = onOpenChange;
  useEffect(() => {
    if (!open) return undefined;
    if (cb.current) cb.current(true);
    return () => { if (cb.current) cb.current(false); };
  }, [open]);
}/*@end core4*/

export {
  PLURAL, errText, useOpenSignal,
};

export function useUploadBoxEngine({ pid, brand = null, kind = "shoe", api, onDone = () => {}, style = null, disabled = false, encode = fileToJpegBase64, panelTarget = null, onOpenChange = null }) {/*@lift useUploadBoxEngine*/
  const plural = PLURAL[kind] || PLURAL.shoe;
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [forBrand, setForBrand] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(null);
  useOpenSignal(!!file || busy, onOpenChange); // (the "saved" note alone is not an open panel)
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const pick = (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    setFile(f); setError(null); setSaved(null);
    try { setPreview(URL.createObjectURL(f)); } catch { setPreview(null); }
  };
  const save = async () => {
    if (!file || busy) return;
    setBusy(true); setError(null);
    try {
      const data = await encode(file);
      const v = await api.boxFind({ action: "upload", pid, data, forBrand });
      setSaved(v); setFile(null); setPreview(null);
      onDone(v);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  };/*@end useUploadBoxEngine*/
  return {
    plural, fileRef, file, setFile, preview, setPreview, forBrand, setForBrand, busy, setBusy, error, setError, saved, setSaved, pick, save,
  };
}

export function useFindBoxEngine({ r, api, onGenerate = null, offer = null, disabled = false, style = null, panelTarget = null, kind: kindProp = null, onOpenChange = null }) {/*@lift useFindBoxEngine*/
  const [open, setOpen] = useState(false);
  useOpenSignal(open, onOpenChange);
  const [view, setView] = useState(null);     // the brand view from boxFind
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);     // the box id being picked
  const [waiting, setWaiting] = useState(null); // "find" | "generate" while the card waits; null otherwise
  const [timedOut, setTimedOut] = useState(false);
  const [others, setOthers] = useState(false);
  const [used, setUsed] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const live = useRef(true);
  const poll = useRef(null);
  const taps = useRef(0);
  const waitTap = useRef(0);      // the tap the card is waiting for (0: not waiting)
  const deadline = useRef(null);  // ONE deadline per operation, whatever the calls in it take (CodeRabbit, PR #1131)
  useEffect(() => () => { live.current = false; clearTimeout(poll.current); }, []);

  const show = (v) => { if (!live.current || !v) return; setView(v); };
  const stopWaiting = (out) => { clearTimeout(poll.current); clearTimeout(deadline.current); waitTap.current = 0; if (!live.current) return; setWaiting(null); if (out) setTimedOut(true); };
  const startWaiting = (kind, tap, limit) => {
    waitTap.current = tap; setWaiting(kind);
    clearTimeout(deadline.current);
    deadline.current = setTimeout(() => { if (live.current && waitTap.current === tap && taps.current === tap) stopWaiting(true); }, limit);
  };
  useEffect(() => () => clearTimeout(deadline.current), []);
  // Poll until the library answers (state "found") or the search ends — never longer than `limit`.
  const wait = (key, began, limit, kind) => {
    clearTimeout(poll.current);
    const tap = taps.current;
    poll.current = setTimeout(async () => {
      if (!live.current || taps.current !== tap) return;
      const late = Date.now() - began >= limit;
      try {
        const v = await api.boxFind({ action: "status", key, pid: r.pid });
        if (!live.current || taps.current !== tap) return;
        const settled = v.state === "found" || (kind === "find" && v.state !== "finding");
        if (settled || late) { show(kind === "generate" && v.state !== "found" ? { ...v, state: "none" } : v); stopWaiting(late && !settled); return; }
        show(kind === "generate" ? { ...v, state: "generating" } : v);
      } catch (e) {
        if (!live.current || taps.current !== tap) return;   // a stale failure never touches a newer search
        if (late) { stopWaiting(true); setError(errText(e)); return; }
      }
      if (!live.current || taps.current !== tap || waitTap.current !== tap) return;
      wait(key, began, limit, kind);
    }, FIND_POLL_MS);
  };
  const find = async (again = false) => {
    clearTimeout(poll.current);
    setOpen(true); setError(null); setTimedOut(false); setUsed(false); setDrawn(false);
    const began = Date.now();
    const tap = ++taps.current;
    // The whole operation — the first call and every status call — is held to FIND_WAIT_MS.
    startWaiting("find", tap, FIND_WAIT_MS);
    try {
      const v = await api.boxFind({ action: "find", pid: r.pid, ...(again ? { again: true } : {}) });
      if (!live.current || taps.current !== tap) return;
      show(v);
      if (waitTap.current !== tap) return; // the deadline passed while the first answer was on its way
      if (v.state === "finding") wait(v.key, began, FIND_WAIT_MS, "find"); else stopWaiting(false);
    } catch (e) { if (live.current && taps.current === tap) { setError(errText(e)); stopWaiting(false); } }
  };
  const generateBox = async () => {
    clearTimeout(poll.current);
    const tap = ++taps.current;
    setError(null); setTimedOut(false); setDrawn(false);
    const began = Date.now();
    startWaiting("generate", tap, GEN_WAIT_MS);
    try {
      const v = await api.boxFind({ action: "generate", pid: r.pid });
      if (!live.current || taps.current !== tap || waitTap.current !== tap) return;
      show(v);
      wait(v.key, began, GEN_WAIT_MS, "generate");
    } catch (e) { if (live.current && taps.current === tap) { setError(errText(e)); stopWaiting(false); } }
  };
  const generateWith = async () => {
    if (!view || busy) return;
    setBusy("found"); setError(null);
    try {
      if (onGenerate) { setOpen(false); onGenerate(r, view.key); }
      else { const u = await api.boxFind({ action: "use", pid: r.pid }); if (live.current) { if (u && u.drawn) setDrawn(true); else setUsed(true); } }
    } catch (e) { if (live.current) setError(errText(e)); }
    finally { if (live.current) setBusy(null); }
  };
  const pick = async (c) => {
    if (!view || busy) return;
    setBusy(c.id); setError(null);
    try {
      // With the product: the box picked is THIS product's box from now on (and the brand's).
      const v = await api.boxFind({ action: "choose", key: view.key, id: c.id, pid: r.pid });
      show(v);
      if (onGenerate) { setOpen(false); onGenerate(r, v.key); }
      else if (live.current) setUsed(true);
    } catch (e) { if (live.current) setError(errText(e)); }
    finally { if (live.current) setBusy(null); }
  };

  const box = view && view.state === "found" ? view.box : null;
  const choices = (view && view.choices) || [];
  const showChoices = choices.length > 0 && (!box || others);
  const nothing = !waiting && !box && !showChoices && (timedOut || (view && ["failed", "none", "ready"].includes(view.state)) || !!error);
  const brand = view ? view.brand : null;
  const kind = kindProp || (view && view.boxKind) || boxKindOf(r) || "shoe";/*@end useFindBoxEngine*/
  return {
    open, setOpen, view, setView, error, setError, busy, setBusy, waiting, setWaiting, timedOut, setTimedOut, others, setOthers, used, setUsed, drawn,
    setDrawn, live, poll, taps, waitTap, deadline, show, stopWaiting, startWaiting, wait, find, generateBox, generateWith, pick, box, choices,
    showChoices, nothing, brand, kind,
  };
}
