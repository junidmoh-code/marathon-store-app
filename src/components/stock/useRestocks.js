// ─── MISSING PRODUCTS — THE RESTOCK RECORDS, LIVE ─────────────────────────────
// Products received again at Central inside the window (restockCore.js). Two
// small reads: the window setting (settings/restockWindowDays) and the receive
// index from the window's first key (settings/restocks, orderByKey().startAt) —
// never the whole node. Both are under /settings, which every signed-in user may
// read, so no rule is involved.
//
// → { map: Map pid → record, settled, error, days }. An unreadable index is an
// empty map with error: true — the list still works, only without restocks first.
import { useEffect, useMemo, useState } from "react";
import { ref, onValue, query, orderByKey, startAt } from "firebase/database";
import { database } from "../../firebase";
import { RESTOCK_INDEX, RESTOCK_WINDOW, windowDaysOf, windowStartKey, restockMap } from "./restockCore";

const HOUR_MS = 3600_000;

export function useRestocks() {
  const [days, setDays] = useState({ v: null, settled: false });
  const [idx, setIdx] = useState({ v: null, settled: false, error: false });
  // The window's first key moves with the clock; re-anchored hourly (a receive is days, not minutes).
  const [anchor, setAnchor] = useState(() => Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
  useEffect(() => {
    const t = setInterval(() => setAnchor(Math.floor(Date.now() / HOUR_MS) * HOUR_MS), HOUR_MS / 4);
    return () => clearInterval(t);
  }, []);
  useEffect(() => onValue(ref(database, RESTOCK_WINDOW), (s) => setDays({ v: s.val(), settled: true }), () => setDays({ v: null, settled: true })), []);
  const d = windowDaysOf(days.v);
  useEffect(() => {
    if (!days.settled) return undefined;
    const failed = (e) => { console.warn("Restock read error:", e); setIdx({ v: null, settled: true, error: true }); };
    try {
      return onValue(query(ref(database, RESTOCK_INDEX), orderByKey(), startAt(windowStartKey(anchor, d))),
        (s) => setIdx({ v: s.val(), settled: true, error: false }), failed);
    } catch (e) {
      // (never blocks the list: without the records it is the list it always was)
      failed(e);
      return undefined;
    }
  }, [days.settled, d, anchor]);
  const map = useMemo(() => restockMap(idx.v, Date.now(), d), [idx.v, d, anchor]); // eslint-disable-line react-hooks/exhaustive-deps
  return { map, settled: days.settled && idx.settled, error: idx.error, days: d };
}
