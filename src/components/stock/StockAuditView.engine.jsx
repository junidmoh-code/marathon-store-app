// ─── ENGINE of StockAuditView.jsx ───
// Moved out of StockAuditView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStockAuditEngine: Stock Audit: scope, the day, the two reads, the rows and the Fixed action
import { useEffect, useMemo, useState } from "react";
import { usePathState } from "./useStock";
import { AUDIT_STORES, AUDIT_HUBS, auditStoresForViewer, snapshotPath, resultsPath, hubSnapshotPath, hubResultsPath, saDateOf } from "../../config/stockAudit";
import { serverNowMs } from "../../utils/serverTime";


export function useStockAuditEngine({ onExit, products = [], myShop = null }) {/*@lift useStockAuditEngine*/
  const stores = auditStoresForViewer(AUDIT_STORES, myShop);
  const [tab, setTab] = useState("oos");
  const [hub, setHub] = useState(AUDIT_HUBS[0].id);
  const [picked, setStore] = useState(stores[0]?.id ?? null);
  // Derived, not frozen at mount: a grant that lands mid-session (AuthGate
  // streams /users/{uid}) moves the screen onto the new shop at once, and a
  // shop that is no longer in scope is never read or written.
  const store = stores.some((s) => s.id === picked) ? picked : stores[0]?.id ?? null;
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState(null);

  // Server-anchored, and it FOLLOWS MIDNIGHT. Frozen at mount, a tablet left on
  // the counter overnight keeps reading and writing yesterday's results node,
  // so the morning's checks file under the wrong day and the rows they close do
  // not disappear.
  const [saDate, setSaDate] = useState(() => saDateOf(serverNowMs()));
  useEffect(() => {
    const nextMidnight = Date.parse(`${saDate}T00:00:00.000Z`) + 864e5 - 2 * 60 * 60 * 1000;
    const delay = Math.max(nextMidnight - serverNowMs(), 1000) + 1000;
    const t = setTimeout(() => setSaDate(saDateOf(serverNowMs())), delay);
    return () => clearTimeout(t);
  }, [saDate]);

  // ONE subscription pair, following whichever tab is up. Holding both would
  // double the read for a list nobody is looking at.
  const onHubs = tab === "oos";
  const scope = onHubs ? hub : store;
  // No audit shop for this viewer: subscribe to nothing on the Audit tab.
  const snap = usePathState(onHubs ? hubSnapshotPath(hub) : store ? snapshotPath(store) : null, true);
  const results = usePathState(onHubs ? hubResultsPath(hub, saDate) : store ? resultsPath(store, saDate) : null, true);

  // Photos off the products list App already streams — no snapshot bytes, no
  // read of our own. A renamed or merged product simply has no picture, and the
  // row still reads because the name travelled in the snapshot.
  const photoById = useMemo(() => {
    const m = new Map();
    for (const p of products || []) if (p && p.id) m.set(p.id, p.photoUrl || p.photo || null);
    return m;
  }, [products]);

  const data = snap.value;
  const done = results.value || {};
  // "Not answered yet" and "the read was denied" are not "nothing has been done
  // today" — usePathState tells the three apart, so the list waits for the
  // answer and, if it never comes, shows the rows without offering to act.
  const resultsKnown = results.settled && !results.error;

  const rows = useMemo(() => {
    if (!data) return [];
    return onHubs
      ? (data.oos?.rows || []).filter((r) => !done[r.k])
      : (data.rotation?.rows || []).filter((r) => !done[r.p]);
  }, [data, done, onHubs]);

  const act = async (key, fn) => {
    if (busy) return;
    setBusy(key); setNote(null);
    try {
      const res = await fn();
      if (!res?.ok) setNote(res?.reason === "not_authenticated" ? "Signed out — sign in and try again." : "Could not save.");
    } catch (e) {
      setNote(e?.message || "Could not save.");
    } finally { setBusy(null); }
  };

  const chips = onHubs ? AUDIT_HUBS : stores;
  const stale = data && data.saDate && data.saDate !== saDate;/*@end useStockAuditEngine*/
  return {
    stores, tab, setTab, hub, setHub, picked, setStore, store, busy, setBusy, note, setNote, saDate, setSaDate, onHubs, scope, snap, results, photoById,
    data, done, resultsKnown, rows, act, chips, stale,
  };
}
