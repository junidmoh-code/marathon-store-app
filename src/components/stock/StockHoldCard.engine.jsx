// ─── ENGINE of StockHoldCard.jsx ───
// Moved out of StockHoldCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStockHoldCardEngine: the Shipment Release card: how many wait, and how late
import { useEffect, useState } from "react";
import { canReleaseStockHold } from "../../config/stockHold";
import { loadHoldConfig, loadHeld } from "./stockHoldStore";
import { groupShipments, oldestPendingMs } from "./stockHoldCore";
import { serverNowMs } from "../../utils/serverTime";


export function useStockHoldCardEngine({ viewer, onOpen }) {/*@lift useStockHoldCardEngine*/
  const [state, setState] = useState(null);   // { allowed, enabled, shipments, oldestMs }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const config = await loadHoldConfig();
        if (!canReleaseStockHold(viewer, config)) { if (!cancelled) setState({ allowed: false }); return; }
        const held = await loadHeld();
        if (cancelled) return;
        const now = serverNowMs();
        const shipments = groupShipments(held, now);
        setState({ allowed: true, enabled: config?.enabled === true, shipments, oldestMs: oldestPendingMs(shipments, now) });
      } catch {
        if (!cancelled) setState({ allowed: false });
      }
    })();
    return () => { cancelled = true; };
    // viewer is a fresh object each render; its identity fields are what matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer?.email, viewer?.uid]);

  if (!state || !state.allowed) return null;

  const n = state.shipments.length;
  const units = state.shipments.reduce((t, s) => t + s.units, 0);
  const overdue = state.oldestMs > 0;
  const veryLate = state.oldestMs > 24 * 3600e3;/*@end useStockHoldCardEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    state, setState, n, units, overdue, veryLate,
  };
}
