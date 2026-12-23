// ─── ENGINE of TaxonomyCategoriesPanel.jsx ───
// Moved out of TaxonomyCategoriesPanel.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCategoriesPanelEngine: the categories in the registry, in order
// useCreateCategoryEngine: creating a category
// useCatRowEngine: renaming a category or moving it to another size run
import { useMemo, useState } from "react";
import { ref, runTransaction, update, serverTimestamp } from "firebase/database";
import { database } from "../../firebase.js";
import { sizeRunsOf, runSizes, sizeFamily, sizesForCat } from "../../utils/sizeRuns.js";
import { deriveNewCategory, checksChoiceForLane } from "../../utils/taxonomyCategoryCreate.js";

/*@lift core1*/

const REGISTRY = "settings/productTaxonomy";/*@end core1*/

export {
  REGISTRY,
};

export function useCategoriesPanelEngine({ registry, live }) {/*@lift useCategoriesPanelEngine*/
  const runs = useMemo(() => sizeRunsOf(registry), [registry]);
  const cats = useMemo(
    () => Object.values((registry && registry.cats) || {})
      .filter((c) => c && typeof c === "object" && c.key)
      .sort((a, b) => (a.order ?? 999) - (b.order ?? 999) || String(a.label).localeCompare(String(b.label))),
    [registry],
  );/*@end useCategoriesPanelEngine*/
  return {
    runs, cats,
  };
}

export function useCreateCategoryEngine({ registry, runs, live }) {/*@lift useCreateCategoryEngine*/
  const [label, setLabel] = useState("");
  const [top, setTop] = useState("clothing");
  const [oneSize, setOneSize] = useState(false);
  const [sizeRunKey, setSizeRunKey] = useState("apparel");
  const [lane, setLane] = useState("clothing");
  const [checks, setChecks] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);       // {kind:'ok'|'err', text}

  const forced = checksChoiceForLane(lane);
  const derived = useMemo(
    () => (label.trim().length >= 2
      ? deriveNewCategory({ label, top, oneSize, sizeRunKey, refillLane: lane, displayChecks: checks }, registry)
      : null),
    [label, top, oneSize, sizeRunKey, lane, checks, registry],
  );

  const create = async () => {
    if (!live || busy || !derived || !derived.ok) return;
    setBusy(true); setMsg(null);
    try {
      // Never overwrite: the transaction aborts if the key appeared meanwhile.
      const res = await runTransaction(ref(database, `${REGISTRY}/cats/${derived.key}`), (cur) => {
        if (cur !== null) return undefined;
        return derived.record;
      });
      if (!res.committed) {
        setMsg({ kind: "err", text: `"${derived.key}" already exists — nothing was written.` });
      } else {
        await update(ref(database, REGISTRY), { updatedAt: serverTimestamp(), updatedBy: "taxonomy-tab" });
        setMsg({ kind: "ok", text: `Created "${derived.record.label}". It is live in the Add Product form now.` });
        setLabel("");
      }
    } catch (e) {
      setMsg({ kind: "err", text: e && e.message ? `Write failed: ${e.message}` : "Write failed." });
    } finally {
      setBusy(false);
    }
  };/*@end useCreateCategoryEngine*/
  return {
    label, setLabel, top, setTop, oneSize, setOneSize, sizeRunKey, setSizeRunKey, lane, setLane, checks, setChecks, busy, setBusy, msg, setMsg, forced,
    derived, create,
  };
}

export function useCatRowEngine({ cat, runs, live }) {/*@lift useCatRowEngine*/
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(cat.label || cat.key);
  const [runKey, setRunKey] = useState(cat.sizeRunKey || "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const oneSize = cat.sizeMode === "one";
  // Reassignment stays WITHIN the size family: offering the apparel letters to
  // a UK-sized shoe category would let one tap change what every future
  // product of that category can be received in — nonsensically. The current
  // run is always offerable (so Save with no change never blocks), and a
  // category whose own sizes are MIXED or empty (a custom console shape with
  // no family) gets every run offered — otherwise it could never be brought
  // onto a run through this screen at all.
  const family = sizeFamily(sizesForCat({ sizeRuns: runs }, cat));
  const offerableRuns = Object.values(runs).filter(
    (r) => r.key === cat.sizeRunKey || family === "mixed" || sizeFamily(r.sizes) === family,
  );

  const save = async () => {
    if (!live || busy) return;
    const nextLabel = label.trim();
    if (nextLabel.length < 2) { setErr("Label too short."); return; }
    setBusy(true); setErr(null);
    try {
      const updates = { [`cats/${cat.key}/label`]: nextLabel, updatedAt: serverTimestamp(), updatedBy: "taxonomy-tab" };
      if (!oneSize && runKey && runKey !== cat.sizeRunKey && runs[runKey]
          && offerableRuns.some((r) => r.key === runKey)) {
        updates[`cats/${cat.key}/sizeRunKey`] = runKey;
        // Keep the literal fallback snapshot coherent with the newly chosen run
        // — it is only ever read when the run itself cannot be resolved.
        updates[`cats/${cat.key}/sizes`] = runSizes(runs[runKey]);
      }
      await update(ref(database, REGISTRY), updates);
      setEditing(false);
    } catch (e) {
      setErr(e && e.message ? e.message : "Write failed.");
    } finally {
      setBusy(false);
    }
  };/*@end useCatRowEngine*/
  return {
    editing, setEditing, label, setLabel, runKey, setRunKey, busy, setBusy, err, setErr, oneSize, family, offerableRuns, save,
  };
}
