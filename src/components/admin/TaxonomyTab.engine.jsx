// ─── ENGINE of TaxonomyTab.jsx ───
// Moved out of TaxonomyTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTaxonomyTabEngine: who may change sizes and categories, and which panel is open
// useSizesPanelEngine: the size runs and which categories use each
// useRunCardEngine: adding one size to a size run
import { useMemo, useState } from "react";
import { ref, runTransaction, update, serverTimestamp } from "firebase/database";
import { database } from "../../firebase.js";
import { usePermissions } from "../PermissionsContext.jsx";
import { sizeRunsOf, validateNewSize, appendSizeToRun } from "../../utils/sizeRuns.js";
import { labelForKey } from "../../utils/productTaxonomy.js";

/*@lift core1*/

const REGISTRY = "settings/productTaxonomy";/*@end core1*/

export {
  REGISTRY,
};

export function useTaxonomyTabEngine({ registry, source }) {/*@lift useTaxonomyTabEngine*/
  // ── The component's OWN permission gate (layer 2 — see header) ────────────
  const { hasPermission, isSuperAdmin } = usePermissions();
  const allowed = isSuperAdmin || hasPermission("product_admin");
  const [panel, setPanel] = useState("sizes");/*@end useTaxonomyTabEngine*/
  return {
    hasPermission, isSuperAdmin, allowed, panel, setPanel,
  };
}

export function useSizesPanelEngine({ registry, live }) {/*@lift useSizesPanelEngine*/
  const runs = useMemo(() => sizeRunsOf(registry), [registry]);
  // Which categories resolve through each run — so the owner can see the blast
  // radius of an addition BEFORE making it. From the registry, never /products.
  const usedBy = useMemo(() => {
    const map = {};
    for (const [ck, cat] of Object.entries((registry && registry.cats) || {})) {
      if (cat && typeof cat === "object" && cat.sizeRunKey && cat.active !== false) {
        (map[cat.sizeRunKey] = map[cat.sizeRunKey] || []).push(labelForKey(registry, ck));
      }
    }
    for (const k of Object.keys(map)) map[k].sort();
    return map;
  }, [registry]);/*@end useSizesPanelEngine*/
  return {
    runs, usedBy,
  };
}

export function useRunCardEngine({ runKey, run, runs, usedBy, live }) {/*@lift useRunCardEngine*/
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);   // last size added, for the flash
  const [error, setError] = useState(null); // write-path failure

  // Live validation as the operator types — the block happens BEFORE the
  // button, with the message naming the existing size that collides.
  const verdict = input.trim() ? validateNewSize(runs, runKey, input) : null;

  const add = async () => {
    if (!live || busy || !verdict || !verdict.ok) return;
    setBusy(true); setError(null);
    try {
      const size = verdict.size;
      // Transaction on the PARENT sizeRuns node, not the single run — so the
      // FULL validation (in-run duplicates AND the cross-run spelling check)
      // re-runs against the fresh server value on every retry. A child-level
      // transaction could only re-check its own run, leaving a race where two
      // devices land "4XL" and "XXXXL" in two different runs at once — exactly
      // the two-spellings split this screen exists to block.
      const res = await runTransaction(ref(database, `${REGISTRY}/sizeRuns`), (cur) => {
        // Resolve exactly like the UI does (seed fallback for absent runs).
        const resolved = sizeRunsOf({ sizeRuns: cur && typeof cur === "object" ? cur : {} });
        const target = resolved[runKey];
        if (!target) return undefined;                        // unknown run vanished — abort
        const v = validateNewSize(resolved, runKey, size);
        if (!v.ok) return undefined;                          // raced duplicate — abort
        // Start from the RAW current value, then overlay the resolved runs —
        // so a half-written or blanked console child under /sizeRuns survives
        // the write instead of being silently deleted by the node replace.
        return {
          ...(cur && typeof cur === "object" ? cur : {}),
          ...Object.fromEntries(Object.entries(resolved).map(([k, r]) => [k, { key: k, label: r.label || k, sizes: r.sizes }])),
          [runKey]: { key: runKey, label: target.label || runKey, sizes: appendSizeToRun(target.sizes, v.size) },
        };
      });
      if (!res.committed) {
        setError("Not added — that size already exists (someone else may have just added it).");
      } else {
        await update(ref(database, REGISTRY), { updatedAt: serverTimestamp(), updatedBy: "taxonomy-tab" });
        setDone(size); setInput("");
        setTimeout(() => setDone(null), 4000);
      }
    } catch (e) {
      setError(e && e.message ? `Write failed: ${e.message}` : "Write failed.");
    } finally {
      setBusy(false);
    }
  };/*@end useRunCardEngine*/
  return {
    input, setInput, busy, setBusy, done, setDone, error, setError, verdict, add,
  };
}
