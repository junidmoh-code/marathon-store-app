// ─── ENGINE of HouseStylesPage.jsx ───
// Moved out of HouseStylesPage.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHouseSlotEngine: one house style group: upload, delete, scene note
// useHouseStylesEngine: House Styles: which house, the groups, make a plate from a photo
import { useCallback, useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { fileToJpegBase64, makeAndTest } from "../concrete/ConcretePlates";

/*@lift core1*/
// The Concrete groups with plates of their own, and those plates (caps and accessories stand on PLATE-BAG for now).
const PLATES_OF = Object.freeze({ clothing: ["single", "set"], bags: ["bag"] });/*@end core1*/
/*@lift core2*/

const callHS = (data) => httpsCallable(functions, "houseStyles", { timeout: 120000 })(data).then((r) => r.data);/*@end core2*/

export {
  PLATES_OF, callHS,
};

export function useHouseSlotEngine({ house, group, slot, busy, setBusy, onChanged, onMakePlate }) {/*@lift useHouseSlotEngine*/
  const fileRef = useRef(null);
  const [note, setNote] = useState(slot.note || "");
  const [msg, setMsg] = useState(null);
  const [view, setView] = useState(null);
  useEffect(() => { setNote(slot.note || ""); }, [slot.note]);
  const upload = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.(heic|jpe?g|png|webp)$/i.test(f.name));
    if (!list.length) return;
    setBusy(true);
    let ok = 0; const bad = [];
    for (const f of list) {
      setMsg(`Uploading ${ok + bad.length + 1} of ${list.length}…`);
      try { await callHS({ action: "add", house, group, image: await fileToJpegBase64(f, 3072) }); ok++; }
      catch (e) { bad.push(`${f.name}: ${e?.message || e}`); }
    }
    setBusy(false);
    setMsg(bad.length ? bad.join(" · ") : `${ok} photo${ok === 1 ? "" : "s"} added.`);
    onChanged();
  };
  const del = async (r) => {
    setBusy(true);
    try { await callHS({ action: "delete", house, group, id: r.id }); setMsg("Deleted."); setView(null); }
    catch (e) { setMsg(String(e?.message || e)); }
    setBusy(false); onChanged();
  };
  const saveNote = async () => {
    if (note.trim() === (slot.note || "")) return;
    setBusy(true);
    try { await callHS({ action: "note", house, group, note }); setMsg("Scene note saved."); }
    catch (e) { setMsg(String(e?.message || e)); }
    setBusy(false); onChanged();
  };
  const plates = house === "concrete" ? PLATES_OF[group] || [] : [];
  const plateSlot = plates.length > 0;/*@end useHouseSlotEngine*/
  return {
    fileRef, note, setNote, msg, setMsg, view, setView, upload, del, saveNote, plates, plateSlot,
  };
}

export function useHouseStylesEngine({ onExit }) {/*@lift useHouseStylesEngine*/
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [house, setHouse] = useState(() => (typeof window !== "undefined" && /concrete/.test(window.location.hash) ? "concrete" : "marathon"));
  const [plateKey, setPlateKey] = useState(0);
  const [plateMsg, setPlateMsg] = useState(null);
  const [confirm, setConfirm] = useState(null); // { which, ref }
  const load = useCallback(async () => {
    try { setData(await callHS({ action: "get" })); setError(null); }
    catch (e) { setError(`House styles could not be read — ${e?.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const makePlate = async ({ which, ref }) => {
    setBusy(true);
    try {
      const r = await makeAndTest({ which, refPath: ref.path, say: (text) => { setPlateMsg({ which, text }); setPlateKey((k) => k + 1); } });
      setPlateMsg({ which, text: r.testError ? `The plate is ready, but the test photo failed — ${r.testError}. Check the plate below.` : "The new plate and its test photo are ready — check them below, then Approve plate or Remake." });
    } catch (e) { setPlateMsg({ which, text: String(e?.message || e) }); }
    setBusy(false); setPlateKey((k) => k + 1);
  };
  const groups = data?.groups || ["clothing", "bags", "caps", "accessories", "footwear"];/*@end useHouseStylesEngine*/
  return {
    data, setData, error, setError, busy, setBusy, house, setHouse, plateKey, setPlateKey, plateMsg, setPlateMsg, confirm, setConfirm, load, makePlate,
    groups,
  };
}
