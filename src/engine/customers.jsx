// ─── ENGINE: Customers: the list from the log, opt-in, insights, the old per-customer broadcast (CustomersView) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { phoneKeyVariants, phoneGroupKey } from "../utils/phone";
import { filterCustomerList } from "../utils/customerSearch";
import {
  usePersistedTab, useAuthReady, ALL_TIME_START, ALL_TIME_END, useSaDayTick, tsMs, useReturnsLog, useCustomersDb, useBroadcastHistory, saveBroadcast,
  useIsNarrow,
} from "./core";

export function useCustomersEngine({ onExit }) {/*@lift useCustomersEngine*/
  const [tab, setTab] = usePersistedTab("customers", "insights");
  // ALL-TIME, and it has to be: the customer list is every `placed` event ever,
  // deduplicated by phone, and the stats walk the same set. What changes is
  // where it comes from — rollup day nodes plus a bounded read for today,
  // rather than 35.99 MB of /insights_log on every mount.
  const customersSaDay = useSaDayTick();
  const customersAuthReady = useAuthReady();
  const { log: insightsLog } = useInsightsWindow({
    startIso: ALL_TIME_START,
    endIso: ALL_TIME_END,
    allTime: true,
    enabled: customersAuthReady,
    saDay: customersSaDay,
  });
  const customersDb  = useCustomersDb();
  const broadcasts   = useBroadcastHistory();
  const returnsLog   = useReturnsLog();
  const isWide       = !useIsNarrow(1024);
  const [period, setPeriod] = useState("all");    // insights window: all | month
  const [drill,  setDrill]  = useState(null);     // customer being dug into (or null)

  // ── Customer list: deduplicate by phone from insights_log ──
  const customerList = useMemo(() => {
    const byPhone = {};
    insightsLog.filter(e => e.action === "placed").forEach(e => {
      const phone = e.customerPhone || "";
      // Group by canonical identity (phoneGroupKey), not raw digits — the log
      // holds the same person as "0813…", "27813…" and "+27813…" across eras,
      // and raw-digit grouping shows them as three customers.
      const key   = phoneGroupKey(phone);
      if (!byPhone[key]) {
        byPhone[key] = { phone, name: e.customerName || "Unknown", firstOrderAt: e.timestamp, lastOrderAt: e.timestamp, orderCount: 0 };
      } else {
        if (e.timestamp < byPhone[key].firstOrderAt) byPhone[key].firstOrderAt = e.timestamp;
        if (e.timestamp > byPhone[key].lastOrderAt)  byPhone[key].lastOrderAt  = e.timestamp;
      }
      byPhone[key].orderCount++;
    });
    // Merge Firebase opt-in status. Records may live under the local "0…" key
    // (new canonical form) or the legacy international "27…" key — probe every
    // shape, same as resolveCustomerKey, so opt-in follows the record. Merge
    // tombstones are skipped: a later survivor-side opt-in never reaches the
    // tombstone, so reading it would silently drop the customer from the
    // broadcast list.
    return Object.values(byPhone)
      .map(c => {
        const fb = phoneKeyVariants(c.phone).map(k => customersDb[k]).find(v => v && !v.mergedInto) || {};
        return { ...c, optedIn: fb.optedIn || false };
      })
      .sort((a, b) => tsMs(b.lastOrderAt) - tsMs(a.lastOrderAt));
  }, [insightsLog, customersDb]);

  const optedInList = useMemo(() => customerList.filter(c => c.optedIn), [customerList]);

  // ── Broadcast state ──
  const [broadcastMsg, setBroadcastMsg] = useState("");
  const [sending, setSending]           = useState(false);
  const [sendResult, setSendResult]     = useState(null);

  const sendBroadcast = async () => {
    if (!broadcastMsg.trim() || !optedInList.length || sending) return;
    setSending(true);
    setSendResult(null);
    let sent = 0;
    for (const c of optedInList) {
      if (!c.phone) continue;
      try {
        // Routed through the authenticated sendWhatsApp callable (no longer the
        // raw HTTP URL). NOTE: "marathon_broadcast" is not a known template in
        // the function, so this legacy path is rejected server-side — real
        // broadcasts go through the sendBroadcast callable. Left wired to the
        // callable only so no code references the retired open endpoint.
        await httpsCallable(functions, "sendWhatsApp")({
          templateName: "marathon_broadcast",
          recipientPhone: c.phone,
          templateParams: [broadcastMsg.trim()],
        });
        sent++;
      } catch (e) {
        console.warn("Broadcast send failed for", c.phone, e);
      }
    }
    saveBroadcast({ message: broadcastMsg.trim(), sentAt: serverNowIso(), recipientCount: sent });
    setSendResult(`Sent to ${sent} customer${sent !== 1 ? "s" : ""}`);
    setBroadcastMsg("");
    setSending(false);
  };

  // ── Search ──
  const [search, setSearch] = useState("");
  // Phone matching is on national significant digits (filterCustomerList), so
  // "081…", "27 81…" and "+2781…" all find a record stored in any dialect.
  const displayList = useMemo(() => filterCustomerList(customerList, search), [customerList, search]);

  const fmt = iso => iso ? new Date(iso).toLocaleDateString([], { day:"numeric", month:"short", year:"numeric" }) : "—";
  const handleExit = () => onExit();

  // ── Customer insights ─────────────────────────────────────────────────────
  // All derived from insights_log "placed" events (the durable per-order feed).
  const stats = useMemo(() => {
    const monthStart = new Date(serverNowMs()); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
    const startMs = period === "month" ? monthStart.getTime() : 0;
    // Canonical grouping (phoneGroupKey) so one person's 0/27/+27 dialects
    // aggregate as one customer in every stat below.
    const custKeyOf = (phone, name) => phoneGroupKey(phone) !== "unknown" ? phoneGroupKey(phone) : `name:${(name || "").trim().toLowerCase()}`;

    // Aggregate orders per customer, DEDUPED by order identity (date::orderNumber)
    // so a double-fire checkout can't inflate a customer's count. Build an order
    // map at the same time so returns attribute back to the exact customer.
    const seen = new Set();
    const orderByKey = {};  // `${date}::${orderNumber}` -> customer key
    const byKey = {};
    insightsLog.filter(e => e.action === "placed" && (e.customerPhone || e.customerName)).forEach(e => {
      const d = (e.timestamp || "").slice(0, 10);
      const ck = custKeyOf(e.customerPhone, e.customerName);
      if (e.orderNumber != null) {
        const ordKey = `${d}::${e.orderNumber}`;
        if (seen.has(ordKey)) return;          // duplicate placed for the same order/day
        seen.add(ordKey);
        orderByKey[ordKey] = ck;
      }
      if (!byKey[ck]) byKey[ck] = { key: ck, phone: e.customerPhone || "", name: e.customerName || "Unknown", first: e.timestamp, last: e.timestamp, all: 0, inPeriod: 0, returns: 0 };
      const c = byKey[ck];
      if (e.timestamp < c.first) c.first = e.timestamp;
      if (e.timestamp > c.last)  c.last  = e.timestamp;
      if (e.customerName && (!c.name || c.name === "Unknown")) c.name = e.customerName;
      if (e.customerPhone && !c.phone) c.phone = e.customerPhone;
      c.all++;
      if (tsMs(e.timestamp) >= startMs) c.inPeriod++;
    });

    // Returns → attributed to the customer who owned the order (date::orderNumber),
    // falling back to name. Deduped by order identity so a re-fire counts once.
    const retSeen = new Set();
    returnsLog.forEach(r => {
      if (period === "month" && !(tsMs(r.timestamp) >= startMs)) return;
      const d = r.date || (r.timestamp || "").slice(0, 10);
      if (r.orderNumber != null) { const rk = `${d}::${r.orderNumber}`; if (retSeen.has(rk)) return; retSeen.add(rk); }
      const mappedCk = (r.orderNumber != null && orderByKey[`${d}::${r.orderNumber}`]) || `name:${(r.customerName || "").trim().toLowerCase()}`;
      if (!byKey[mappedCk]) byKey[mappedCk] = { key: mappedCk, phone: "", name: r.customerName || "Unknown", first: r.timestamp, last: r.timestamp, all: 0, inPeriod: 0, returns: 0 };
      byKey[mappedCk].returns++;
    });

    const arr = Object.values(byKey).filter(c => c.all > 0);
    const newInPeriod = arr.filter(c => tsMs(c.first) >= startMs);
    const repeat = arr.filter(c => c.all > 1);
    const dow = [0, 0, 0, 0, 0, 0, 0];
    newInPeriod.forEach(c => { dow[new Date(c.first).getDay()]++; });
    const dowMax = Math.max(...dow, 1);
    const peakDow = newInPeriod.length ? dow.indexOf(Math.max(...dow)) : -1;
    const firstEver = arr.length ? Math.min(...arr.map(c => tsMs(c.first))) : serverNowMs();
    const spanDays = period === "month" ? Math.max(1, new Date(serverNowMs()).getDate()) : Math.max(1, Math.ceil((serverNowMs() - firstEver) / 86400000));
    const avgNewPerDay = newInPeriod.length / spanDays;
    const orderKey = period === "month" ? "inPeriod" : "all";
    const mostOrders  = [...arr].filter(c => c[orderKey] > 0).sort((a, b) => b[orderKey] - a[orderKey]).slice(0, 12);
    const mostReturns = [...arr].filter(c => c.returns > 0).sort((a, b) => b.returns - a.returns).slice(0, 12);
    const newest      = [...newInPeriod].sort((a, b) => tsMs(b.first) - tsMs(a.first)).slice(0, 12);
    const recentActive = [...arr].sort((a, b) => tsMs(b.last) - tsMs(a.last)).slice(0, 12);
    const totalReturns = arr.reduce((n, c) => n + c.returns, 0);

    // New-customer trend — day buckets (this month) or the last 12 months (all time).
    const trend = [];
    if (period === "month") {
      const days = new Date(serverNowMs()).getDate();
      const counts = {};
      newInPeriod.forEach(c => { const dd = new Date(c.first).getDate(); counts[dd] = (counts[dd] || 0) + 1; });
      for (let dd = 1; dd <= days; dd++) trend.push({ label: String(dd), value: counts[dd] || 0 });
    } else {
      const counts = {};
      arr.forEach(c => { const m = (c.first || "").slice(0, 7); counts[m] = (counts[m] || 0) + 1; });
      const now = new Date(serverNowMs());
      for (let i = 11; i >= 0; i--) {
        const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
        trend.push({ label: dt.toLocaleDateString([], { month: "short" }), value: counts[key] || 0 });
      }
    }
    return { arr, total: arr.length, newInPeriod, repeat, dow, dowMax, peakDow, avgNewPerDay, mostOrders, mostReturns, newest, recentActive, totalReturns, orderKey, trend };
  }, [insightsLog, returnsLog, period]);

  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  // Orders + returns for the drilled-in customer.
  const drillDetail = useMemo(() => {
    if (!drill) return null;
    const key = drill.key;
    const orders = insightsLog.filter(e => e.action === "placed" &&
      (phoneGroupKey(e.customerPhone) === key || `name:${(e.customerName || "").trim().toLowerCase()}` === key))
      .sort((a, b) => tsMs(b.timestamp) - tsMs(a.timestamp));
    const rets = returnsLog.filter(r => (r.customerName || "").trim().toLowerCase() === (drill.name || "").trim().toLowerCase());
    return { orders, rets };
  }, [drill, insightsLog, returnsLog]);/*@end useCustomersEngine*/
  return {
    tab, setTab, customersSaDay, customersAuthReady, insightsLog, customersDb, broadcasts, returnsLog, isWide, period, setPeriod, drill, setDrill,
    customerList, optedInList, broadcastMsg, setBroadcastMsg, sending, setSending, sendResult, setSendResult, sendBroadcast, search, setSearch,
    displayList, fmt, handleExit, stats, DOW, drillDetail,
  };
}
