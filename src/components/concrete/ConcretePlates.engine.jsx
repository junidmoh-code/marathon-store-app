// ─── ENGINE of ConcretePlates.jsx ───
// Moved out of ConcretePlates.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useConcretePlatesEngine: the Concrete plates: upload, make, test, approve, discard
import { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { resetPlateStatus } from "../../utils/concretePlateStatus";

/*@lift core1*/

const call = (data) => httpsCallable(functions, "concretePlates", { timeout: 540000 })(data).then((r) => r.data);
const callHS = (data) => httpsCallable(functions, "houseStyles", { timeout: 120000 })(data).then((r) => r.data);/*@end core1*/
/*@lift core2*/
const PLATE_COST = "about R4 (one Gemini call)";
const zar = (v) => (Number.isFinite(Number(v)) && v !== null ? `R${Number(v).toFixed(2)}` : null);

/** The upload button of each plate (Junid's words) and the House Styles group its photo is kept in. */
export const PLATE_UPLOAD = Object.freeze({
  single: { label: "Single piece (pink pants on the post)", group: "clothing" },
  set: { label: "Two-piece set (black tracksuit on the T-bar)", group: "clothing" },
  bag: { label: "Bag on the plinth", group: "bags" },
});
export const PLATE_ORDER = Object.freeze(["single", "set", "bag"]);

/**
 * Make a plate, then one test photo on it (the draft). steps: say(text). → { plate, test, testError }.
 * refPath: a House Styles photo; image: base64; neither = Remake from the same photo.
 */
export async function makeAndTest({ which, refPath = null, image = null, say = () => {} }) {
  const label = which === "bag" ? "PLATE-BAG" : which === "set" ? "PLATE-SET" : "PLATE-SINGLE";
  say(`Making ${label} — about a minute (one Gemini call, ${PLATE_COST.replace(/ \(.*/, "")}).`);
  const made = await call({ action: "make", which, ...(refPath ? { refPath } : {}), ...(image ? { image } : {}) });
  resetPlateStatus();
  const version = made?.plate?.draft?.version;
  if (!version) return { plate: made?.plate || null, test: null, testError: "the new plate did not come back — look below" };
  say(`${label} is made. Now one test photo on it for a sample product — about a minute (one more Gemini call).`);
  try {
    const t = await call({ action: "test", which, version });
    const lost = t.ok !== false && t.kept === false ? "the plate changed (approved, remade or discarded) while the test ran, so the test photo was not kept" : null;
    return { plate: t.plate || made.plate, test: t.test || null, testError: t.ok === false ? `${t.error}${t.costZar ? ` (charged ${zar(t.costZar)})` : ""}` : lost };
  } catch (e) {
    return { plate: made.plate, test: null, testError: String(e?.message || e) };
  }
}

/** A photo file → base64 JPEG, longest edge ≤ 3072 (EXIF orientation applied by the browser). */
export async function fileToJpegBase64(file, edge = 3072) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file could not be read as a photo.")); i.src = url; });
    const k = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.92).split(",")[1];
  } finally { URL.revokeObjectURL(url); }
}/*@end core2*/

export {
  call, callHS, PLATE_COST, zar,
};

export function useConcretePlatesEngine({ reloadKey = 0, only = null, onRefsChanged = null }) {/*@lift useConcretePlatesEngine*/
  const [plates, setPlates] = useState(null);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = useCallback(async () => {
    try { const r = await call({ action: "get" }); setPlates(r.plates); }
    catch (e) { setMsg(`The plates could not be read — ${e?.message || e}`); }
  }, []);
  useEffect(() => { load(); }, [load, reloadKey]);
  // While a plate or test is being made (this page reopened mid-make, or another device), look again every 10 s.
  const anyMaking = !!plates && Object.values(plates).some((p) => p && p.making);
  useEffect(() => {
    if (!anyMaking || busy) return undefined;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [anyMaking, busy, load]);
  const act = async ({ action, which, file = null, version = null }) => {
    setBusy(which); setMsg(null);
    try {
      if (action === "upload" || action === "make") {
        let refPath = null;
        if (action === "upload") {
          // The photo is kept on House Styles (Concrete › its group) first; the plate is made from that copy.
          setMsg("Uploading the photo…");
          const added = await callHS({ action: "add", house: "concrete", group: PLATE_UPLOAD[which].group, image: await fileToJpegBase64(file, 3072) });
          refPath = added?.ref?.path || null;
          if (onRefsChanged) onRefsChanged();
          if (!refPath) throw new Error("the photo was not stored — try again");
        }
        const r = await makeAndTest({ which, refPath, say: (t) => { setMsg(t); load(); } });
        setMsg(r.testError ? `The plate is ready, but the test photo failed — ${r.testError}. Check the plate, then Approve plate or Remake.`
          : `The plate and its test photo are ready${r.test?.costZar ? ` (test ${zar(r.test.costZar)})` : ""} — check them, then Approve plate or Remake.`);
      } else if (action === "test") {
        setMsg("Making one test photo on the new plate — about a minute (one Gemini call).");
        const t = await call({ action: "test", which, version });
        setMsg(t.ok === false ? `The test photo failed — ${t.error}${t.costZar ? ` (charged ${zar(t.costZar)})` : ""}.`
          : t.kept === false ? "The plate changed (approved, remade or discarded) while the test ran, so the test photo was not kept."
          : `The test photo is ready${t.test?.costZar ? ` (${zar(t.test.costZar)})` : ""}.`);
      } else {
        await call({ action, which, ...(version ? { version } : {}) });
        setMsg(action === "approve" ? "Approved — every Concrete photo of this kind uses it from now on." : "Discarded.");
      }
    } catch (e) { setMsg(String(e?.message || e)); }
    resetPlateStatus(); // the chooser sees the new state at once
    setBusy(null); load();
  };
  const keys = (only || PLATE_ORDER).filter((w) => plates && plates[w]);/*@end useConcretePlatesEngine*/
  return {
    plates, setPlates, busy, setBusy, msg, setMsg, load, anyMaking, act, keys,
  };
}
