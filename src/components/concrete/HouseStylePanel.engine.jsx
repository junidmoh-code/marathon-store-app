// ─── ENGINE of HouseStylePanel.jsx ───
// Moved out of HouseStylePanel.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// makeUploadRefs: adding reference photos
// makeRunQueue: queueing AI studio photos
// makeStyleAct: one house style action, with its message
import { addRefs, queueGeneration } from "./houseStyleStore";
import { DEFAULT_MODEL } from "../../utils/concreteHouseStyle";


export function makeUploadRefs({ setBusy, setMsg }) {
  return /*@lift makeUploadRefs*/async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) return;
    setBusy(true); setMsg(`Uploading ${list.length}…`);
    const r = await addRefs(list, (n) => setMsg(`Uploaded ${n}/${list.length}…`));
    setBusy(false);
    const bad = r.filter((x) => !x.ok);
    setMsg(bad.length ? bad.map((b) => b.message).join(" · ") : `${r.length} reference photo${r.length === 1 ? "" : "s"} added.`);
  }/*@end makeUploadRefs*/;
}

export function makeRunQueue({ setBusy, cfg, model, setConfirm, setMsg, setSel }) {
  return /*@lift makeRunQueue*/async (pids) => {
    setBusy(true);
    const r = await queueGeneration(pids, { ...cfg, model: model ?? cfg?.model ?? DEFAULT_MODEL });
    setBusy(false); setConfirm(null);
    setMsg(r.ok ? `${r.count} queued — the Mac mini generates them (about a minute each).` : r.message);
    if (r.ok) setSel(new Set());
  }/*@end makeRunQueue*/;
}

export function makeStyleAct({ setBusy, setMsg }) {
  return /*@lift makeStyleAct*/async (fn, ...a) => { setBusy(true); const r = await fn(...a); setBusy(false); if (!r.ok) setMsg(r.message); }/*@end makeStyleAct*/;
}
