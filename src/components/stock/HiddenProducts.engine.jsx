// ─── ENGINE of HiddenProducts.jsx ───
// Moved out of HiddenProducts.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHiddenProductsEngine: the hidden list: filter, sort, Unhide
import { useMemo, useState } from "react";
import { ref, update } from "firebase/database";
import { database } from "../../firebase";
import { usePermissions } from "../PermissionsContext";
import { serverNowMs } from "../../utils/serverTime";
import { hiddenRows, sortAndFilterHidden, unhideUpdate } from "./hiddenProductsCore";

/*@lift core1*/

const fmtAt = (ms) => {
  if (!ms) return "—";
  const d = new Date(ms);
  const today = new Date(serverNowMs()).toDateString() === d.toDateString();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return today ? `today ${hm}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${hm}`;
};/*@end core1*/

export {
  fmtAt,
};

export function useHiddenProductsEngine({ products = [], cards = [], hiddenMap = null }) {/*@lift useHiddenProductsEngine*/
  const { permRecord, isSuperAdmin } = usePermissions();
  const actorRole = isSuperAdmin ? "admin" : (permRecord?.stockRole || null);
  const canAct = ["store", "warehouse", "admin"].includes(actorRole);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const [busyPid, setBusyPid] = useState(null);
  const [errPid, setErrPid] = useState({});
  // Sort + filter by reason and by date hidden — the scale controls: with
  // hundreds of seasonal entries parked here, "show me only Seasonal, oldest
  // first" is how a batch gets reviewed and unhidden.
  const [reasonFilter, setReasonFilter] = useState("all");
  const [sort, setSort] = useState("newest");

  const rows = useMemo(() => hiddenRows(hiddenMap, cards), [hiddenMap, cards]);
  const shown = useMemo(() => sortAndFilterHidden(rows, { reason: reasonFilter, sort }), [rows, reasonFilter, sort]);

  // Unhide is ONE action — delete the entry; the card (if the product is
  // still stranded) reappears in the main list via the same subscription
  // that removed it. Nothing else is written.
  const unhide = async (pid) => {
    if (busyPid || !canAct) return;
    setBusyPid(pid);
    try {
      await update(ref(database), unhideUpdate([pid]));
      setErrPid((e) => { const n = { ...e }; delete n[pid]; return n; });
    } catch (e) {
      setErrPid((prev) => ({ ...prev, [pid]: `Couldn't unhide — retry. (${e?.message || "error"})` }));
    }
    setBusyPid(null);
  };/*@end useHiddenProductsEngine*/
  return {
    permRecord, isSuperAdmin, actorRole, canAct, byId, busyPid, setBusyPid, errPid, setErrPid, reasonFilter, setReasonFilter, sort, setSort, rows, shown,
    unhide,
  };
}
