// ─── ENGINE of DuplicatesTab.jsx ───
// Moved out of DuplicatesTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDuplicatesTabEngine: duplicate record groups: stock, sales, the chosen survivor
import { useCallback, useEffect, useMemo, useState } from "react";
import { buildDuplicateGroups } from "./duplicateGroups";
import { loadSalesByPid } from "./duplicateSales";
import { loadAllStock } from "./hubCleanupStore";
import { useLabelIdentity } from "../../utils/labelIdentityStore";
import { allLocationIds } from "./locations";
import { useCanRetireProducts } from "./ProductActions.jsx";


export function useDuplicatesTabEngine({ products = [], registry }) {/*@lift useDuplicatesTabEngine*/
  const identity = useLabelIdentity();
  const canRetire = useCanRetireProducts();
  const [allStock, setAllStock] = useState(null);
  const [sales, setSales] = useState(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState({});     // groupKey → chosen survivor id
  const [merge, setMerge] = useState(null);     // { loser, survivor }
  const [limit, setLimit] = useState(25);

  const locs = useMemo(() => allLocationIds(registry), [registry]);

  const load = useCallback(async () => {
    setError("");
    const [stock, byPid] = await Promise.all([
      loadAllStock(locs).catch((e) => { setError(String(e?.message || e)); return null; }),
      loadSalesByPid().catch(() => ({})),      // sales are evidence, never a blocker
    ]);
    setAllStock(stock);
    setSales(byPid || {});
  }, [locs]);

  useEffect(() => { load(); }, [load]);

  const groups = useMemo(() => {
    if (!allStock || !identity.ready) return null;
    return buildDuplicateGroups({ products, allStock, identityMap: identity.map, salesByPid: sales || {} });
  }, [products, allStock, identity.map, identity.ready, sales]);

  const openMerge = (group) => {
    const survivorId = picked[group.key] || group.survivorId;
    const survivor = group.members.find((m) => m.id === survivorId);
    // The FIRST non-survivor is the loser this tap opens. A group of three is
    // two merges — the screen comes back with the third still listed.
    const loser = group.members.find((m) => m.id !== survivorId);
    if (!survivor || !loser) return;
    setMerge({ loser: loser.product, survivor: survivor.product });
  };/*@end useDuplicatesTabEngine*/
  return {
    identity, canRetire, allStock, setAllStock, sales, setSales, error, setError, picked, setPicked, merge, setMerge, limit, setLimit, locs, load,
    groups, openMerge,
  };
}
