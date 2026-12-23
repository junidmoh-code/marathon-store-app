// ─── REFILL HISTORY'S LOGIC, WORD FOR WORD (P07-restock) ─────────────────────
// Junid said yes on 23 Dec 2026, 22:53. What refillHistoryCore.js exports is
// imported. What RefillHistory.jsx keeps inside its component (the minute clock,
// the day / location / status choice, the three ranged request reads, the ranged
// movement read, the buckets and counts) is COPIED here word for word: every piece
// between an opening copy mark (naming its file) and a closing one is found
// unchanged in that file by src/next/hosts/P07-restock-history.test.js.
// RefillHistory.jsx lines copied: 48-52, 60, 62-69, 105-112, 114-223, and the
// small expressions of 229, 230, 234, 250, 260, 261, 277, 284, 304, 310, 313,
// 316 and 337.
// One-shot reads, as today: never a live listener, never a whole-node read
// (unless REQUESTS_INDEXED is switched off in refillHistoryCore.js, as today).
//
// The host is mounted only while stock.restock.history is open in the tab in
// front, so the reads start when the screen opens and stop when it closes, as
// they do when today's Source screen shows its Refill History tab.
import { useEffect, useMemo, useState } from "react";
import { ref, query, orderByChild, startAt, endBefore, equalTo, get } from "firebase/database";
import { database } from "../../firebase";
import { serverNowMs } from "../../utils/serverTime";
import { useEngineConfig } from "../../components/stock/useStock";
import { useNetwork } from "../../utils/useNetwork";
import { useMySections } from "../../utils/useMySections";
import { parseReleaseTimes, releaseWindowsRawFor, isReleased } from "../../components/stock/releaseWindows";
import {
  REQUESTS_INDEXED, resolveRange, saDayOf, shiftDay, hubStepsFor, stepHub,
  STATUS_LABEL, STATUS_EXPLAIN, REASON_TEXT, requestRows, movementRows, mergeRows,
} from "../../components/stock/refillHistoryCore";
import { nameOf } from "../../components/stock/sectionRouting";
import { readPathOnce } from "../../offline/localReads";
import { usePersistedTab } from "../../components/stock/hooks";
import { createHost } from "../engine";

/*<< components/stock/RefillHistory.jsx */
const LOC_LABEL = {
  hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", central: "Central",
  "marathon-pe": "Marathon PE", trophy: "Trophy", "marathon-pine": "Marathon Pine",
};
const loc = (k) => LOC_LABEL[k] || nameOf(k);   // a location this map does not name is named by the network registry
/*>>*/
/*<< components/stock/RefillHistory.jsx */
const KIND_LABEL = { display_in: "Display → hub", display_out: "Sent out" };
/*>>*/
/*<< components/stock/RefillHistory.jsx */
const TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Johannesburg", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
const fmtTime = (ms) => TIME_FMT.format(new Date(ms));
const DAY_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long",
});
const fmtDay = (saDay) => DAY_FMT.format(new Date(`${saDay}T12:00:00.000Z`));
/*>>*/

// The words of a status tab, of a row's quantity, of the location's note: the
// same expressions RefillHistory.jsx draws with.
const tabLabel = (k) => /*<< components/stock/RefillHistory.jsx */KIND_LABEL[k] || STATUS_LABEL[k]/*>>*/;
const qtyOf = (r) => /*<< components/stock/RefillHistory.jsx */r.movedQty ?? r.qty/*>>*/;
const hubNote = (hubStep) => /*<< components/stock/RefillHistory.jsx */hubStep.key === "all" ? "hubs and shops together" : hubStep.key === "shops" ? "Marathon PE · Trophy · Pine · Hub 3" : null/*>>*/;
const placeOf = (hubStep) => /*<< components/stock/RefillHistory.jsx */hubStep.label === "All" ? "any location" : hubStep.label/*>>*/;
// Whether a row has a "why and who" part at all, and which of its sentences show.
const hasWhy = (r) => /*<< components/stock/RefillHistory.jsx */(r.reason || r.actorUid || r.actorRole || r.byEngine || r.auto || r.uncounted || r.status === "rejected")/*>>*/;
const reasonText = (r) => /*<< components/stock/RefillHistory.jsx */REASON_TEXT[r.reason] || r.reason/*>>*/;
const actorOf = (r) => /*<< components/stock/RefillHistory.jsx */r.actorUid ? ` (${String(r.actorUid).slice(0, 8)})` : ""/*>>*/;
const raisedOf = (r) => /*<< components/stock/RefillHistory.jsx */r.raisedMs && r.resolvedMs && r.raisedMs !== r.ts ? ` · raised ${fmtTime(r.raisedMs)}` : ""/*>>*/;
const explainOf = (tab) => /*<< components/stock/RefillHistory.jsx */STATUS_EXPLAIN[tab] || ""/*>>*/;
const openNote = (tab) => /*<< components/stock/RefillHistory.jsx */(tab === "requested" || tab === "queued") && " · shown whatever the raise date"/*>>*/;
export { loc, tabLabel, qtyOf, hubNote, placeOf, hasWhy, reasonText, actorOf, raisedOf, explainOf, openNote, fmtTime, fmtDay, REQUESTS_INDEXED };

/*<< components/stock/RefillHistory.jsx */
function useNowMinute() {
  const [now, setNow] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setNow(serverNowMs()), 60000);
    return () => clearInterval(id);
  }, []);
  return now;
}
/*>>*/

export function useRefillHistoryEngine({ /*<< components/stock/RefillHistory.jsx */products = [] }) {
  const nowMs = useNowMinute();
  const todayStr = saDayOf(nowMs);
  const [day, setDay] = useState(todayStr);
  const [hubIdx, setHubIdx] = useState(0);
  const [tab, setTab] = useState("requested");

  // The one-day range drives every bounded query, exactly as the old quick
  // ranges did — resolved once per selection, not per render.
  const range = useMemo(() => resolveRange("custom", serverNowMs(), { from: day, to: day }), [day]);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  // The stops come from the network registry, so a location added since the
  // list was written (Concrete, the Concrete Stockroom) has its requests shown.
  // Only the added locations this account's sections include.
  const { registry: historyNet } = useNetwork();
  const { canSee: canSeeLoc } = useMySections();
  // Memoised: a fresh step object each render would re-run every scan below.
  const hubSteps = useMemo(() => hubStepsFor(historyNet, canSeeLoc), [historyNet, canSeeLoc]);
  const hubStep = hubSteps[hubIdx];

  // Queued = open but behind the next release window — same config, same pure
  // gate as the pick queue.
  const engineConfig = useEngineConfig();
  const windows = useMemo(() => parseReleaseTimes(releaseWindowsRawFor(engineConfig?.releaseWindows, engineConfig?.releaseAllUntil, nowMs)), [engineConfig?.releaseWindows, engineConfig?.releaseAllUntil, nowMs]);

  // ── movements: ranged, against the EXISTING ts index ───────────────────────
  const [movements, setMovements] = useState(null);   // null = loading
  const [mvError, setMvError] = useState(null);
  useEffect(() => {
    let alive = true;
    setMovements(null); setMvError(null);
    get(query(ref(database, "stock_movements"), orderByChild("ts"), startAt(range.fromIso), endBefore(range.toIso)))
      .then((snap) => {
        if (!alive) return;
        const val = snap.val() || {};
        setMovements(Object.entries(val).map(([id, m]) => ({ id, ...m })));
      })
      .catch((e) => { if (alive) { setMovements([]); setMvError(e?.message || "read failed"); } });
    return () => { alive = false; };
  }, [range.fromIso, range.toIso]);

  // ── requests: createdAt-ranged + resolvedAt-ranged + the open set ──────────
  // Indexed: three bounded queries merged by id. Unindexed: ONE whole-node
  // get() per mount (the range is applied in memory — re-reading ~3.7 MB per
  // day-step would be the worst of both worlds). One-shot either way.
  const [requests, setRequests] = useState(null);   // null = loading
  const [rrError, setRrError] = useState(null);
  const queryKey = REQUESTS_INDEXED ? `${range.fromIso}|${range.toIso}` : "all";
  useEffect(() => {
    let alive = true;
    setRequests(null); setRrError(null);
    const fetch = REQUESTS_INDEXED
      ? Promise.all([
          get(query(ref(database, "refill_requests"), orderByChild("createdAt"), startAt(range.fromIso), endBefore(range.toIso)))
            .then((s) => s.val() || {}),
          get(query(ref(database, "refill_requests"), orderByChild("resolvedAt"), startAt(range.fromIso), endBefore(range.toIso)))
            .then((s) => s.val() || {}),
          // The open backlog. Keep ONLY status "open": a legacy closed row
          // missing resolvedAt must not smuggle an out-of-range outcome in.
          get(query(ref(database, "refill_requests"), orderByChild("resolvedAt"), equalTo(null)))
            .then((s) => {
              const val = s.val() || {};
              const open = {};
              for (const [id, r] of Object.entries(val)) if (r?.status === "open") open[id] = r;
              return open;
            }),
        ]).then(([a, b, c]) => ({ ...a, ...b, ...c }))
      : readPathOnce("refill_requests",
          () => get(ref(database, "refill_requests")).then((s) => s.val())).then((v) => v || {});
    fetch
      .then((val) => { if (alive) setRequests(Object.entries(val).map(([id, r]) => ({ id, ...r }))); })
      .catch((e) => { if (alive) { setRequests([]); setRrError(e?.message || "read failed"); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryKey]);

  const loading = movements === null || requests === null;

  const rows = useMemo(() => {
    if (loading) return [];
    return mergeRows(requestRows(requests || [], range, hubStep.locs), movementRows(movements || [], range, hubStep.locs));
  }, [requests, movements, range, hubStep, loading]);

  // Which tab does a row belong to? Display kinds keep their kind; an open
  // request splits Open (released) vs Queued (behind the window); the rest is
  // its classified status. `nowMs` is the minute ticker above, and it is a
  // dependency of BOTH memos, so crossing a release instant re-buckets Queued
  // rows into Open without any user interaction.
  const bucketOf = (r) => {
    if (r.kind === "display_in" || r.kind === "display_out") return r.kind;
    if (r.status === "requested") return isReleased(r, nowMs, windows) ? "requested" : "queued";
    return r.status;
  };
  const counts = useMemo(() => {
    const out = {};
    for (const r of rows) {
      const b = bucketOf(r);
      out[b] = (out[b] || 0) + 1;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, windows, nowMs]);
  const shown = useMemo(() => rows.filter((r) => bucketOf(r) === tab), [rows, tab, windows, nowMs]); // eslint-disable-line react-hooks/exhaustive-deps

  const TAB_KEYS = ["requested", "queued", "fulfilled", "rejected", "withdrawn", "parked",
    ...(counts.display_in ? ["display_in"] : []), ...(counts.display_out ? ["display_out"] : [])];

  const dayBack = shiftDay(day, -1, todayStr);
  const dayForward = shiftDay(day, +1, todayStr);   // null AT today — arrow disabled/*>>*/
  // The steppers' moves and the day's title, as RefillHistory.jsx's StepperBar props make them.
  const goBack = /*<< components/stock/RefillHistory.jsx */() => dayBack && setDay(dayBack)/*>>*/;
  const goForward = /*<< components/stock/RefillHistory.jsx */() => dayForward && setDay(dayForward)/*>>*/;
  const dayTitle = /*<< components/stock/RefillHistory.jsx */day === todayStr ? "Today" : shiftDay(day, +1, todayStr) === todayStr ? "Yesterday" : fmtDay(day).split(" ")[0]/*>>*/;
  return {
    nowMs, todayStr, day, setDay, hubIdx, setHubIdx, hubSteps, hubStep, tab, setTab, byId, loading, mvError, rrError,
    rows, counts, shown, bucketOf, TAB_KEYS, dayBack, dayForward, goBack, goForward, dayTitle, stepHub,
  };
}

// Opening Refill History is choosing its tab on today's Source screen: that
// screen remembers it on this device ("tabState:source"), and opens on it next
// time. The same hook, the same key, the same value.
function useRememberHistoryTab() {
  const [, setSourceTab] = usePersistedTab("source", "hub1refill");
  useEffect(() => { setSourceTab("refillhistory"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

const history = createHost(({ app }) => {
  useRememberHistoryTab();
  return useRefillHistoryEngine({ products: app.products || [] });
});
export const RefillHistoryHost = history.Host, useRefillHistory = history.use;
