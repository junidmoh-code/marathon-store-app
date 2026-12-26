// CustomersView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { useKept } from "../components/sky/wayBack.js";
import { useState, useEffect, useMemo, useDeferredValue } from "react";
import { ref, update, push } from "firebase/database";
import { httpsCallable } from "../utils/callable.js";
import { database, functions } from "../firebase";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import NearRows from "../components/shared/NearRows.jsx";
import { useInsightsWindow } from "../insights/useInsightsWindow";
import { subscribeLivePath } from "../utils/sharedLiveRead";
import { phoneKeyVariants, phoneGroupKey } from "../utils/phone";
import { filterCustomerList } from "../utils/customerSearch";
import { resolveCustomerKey } from "../utils/orderCustomer";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { BLUE_L, bGray, inputStyle, usePersistedTab, ALL_TIME_START, ALL_TIME_END, useSaDayTick, useCustomersDb, useIsNarrow } from "./shared.jsx";
import { FONT, CARD, BLUE, BORDER, RADIUS, useAuthReady, tsMs, useReturnsLog } from "./base.jsx";

// Button style presets
export const bGreen    = { background:"rgba(0,150,70,.2)",    border:"1px solid rgba(0,150,70,.5)",    color:"#4ADE80",  borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };

// ─── CUSTOMER DATABASE ────────────────────────────────────────────────────────
// New customer records are keyed by the canonical local phone form
// ("0XXXXXXXXX", see customerWriteKey in utils/phone) — the same shape the POS
// mints at the till, so one person = one record across both apps. Records
// created before this change may still live under the international "27…" key;
// every read probes all shapes (phoneKeyVariants) and updates in place.
// resolveCustomerKey + the order-time identity flow (C-number claim, order
// bookkeeping upsert) live in utils/orderCustomer.js.
function phoneToKey(phone) {
  return (phone || "").replace(/\D/g, "") || "unknown";
}

function setCustomerOptIn(phone, optedIn) {
  if (phoneToKey(phone) === "unknown") return;
  // Same variant resolution — opting in must not create a stub twin at the
  // other key shape when the customer already exists.
  resolveCustomerKey(phone).then(({ key, existing }) => {
    update(ref(database, `customers/${key}`), { optedIn, phone: existing?.phone || phone });
  }).catch(err => console.warn("setCustomerOptIn failed:", err));
}

export function useBroadcastHistory() {
  const authReady = useAuthReady();
  const [broadcasts, setBroadcasts] = useState([]);
  useEffect(() => {
    if (!authReady) return;
    // Shared and held through a short hide (utils/sharedLiveRead.js).
    const unsub = subscribeLivePath("broadcasts", snap => {
      const data = snap.val();
      if (!data) { setBroadcasts([]); return; }
      setBroadcasts(Object.values(data).filter(Boolean)
        .sort((a, b) => tsMs(b.sentAt) - tsMs(a.sentAt)));
    }, (err) => console.warn("/broadcasts read failed:", err?.message ?? err));
    return () => unsub();
  }, [authReady]);
  return broadcasts;
}

function saveBroadcast(record) {
  push(ref(database, "broadcasts"), record)
    .catch(err => console.warn("saveBroadcast failed:", err));
}

export function CustomersView({ onExit }) {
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
  const [period, setPeriod] = useKept("CustomersView.period", "all");    // insights window: all | month
  const [drill,  setDrill]  = useKept("CustomersView.drill", null);     // customer being dug into (or null)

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
  const [search, setSearch] = useKept("CustomersView.search", "");
  // Phone matching is on national significant digits (filterCustomerList), so
  // "081…", "27 81…" and "+2781…" all find a record stored in any dialect.
  const listSearch = useDeferredValue(search);   // the letter shows at once, the list follows
  const displayList = useMemo(() => filterCustomerList(customerList, listSearch), [customerList, listSearch]);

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
  }, [drill, insightsLog, returnsLog]);

  const content = (
    <>
        {/* ── TAB 0: INSIGHTS ── */}
        {tab === "insights" && (
          <CustomerInsights stats={stats} period={period} setPeriod={setPeriod} isWide={isWide} DOW={DOW} onDrill={setDrill} fmt={fmt} />
        )}

        {/* ── TAB 1: CUSTOMER LIST ── */}
        {tab === "list" && (
          <div>
            <input placeholder="Search by name or phone…" value={search} onChange={e => setSearch(e.target.value)}
              style={{ ...inputStyle, marginBottom:"1.25rem" }} />
            {displayList.length === 0 ? (
              <div style={{ textAlign:"center", color:"#444", padding:"4rem", fontSize:"0.9rem" }}>
                {customerList.length === 0 ? "No customers yet — orders will appear here." : "No customers match your search."}
              </div>
            ) : (
              <NearRows items={displayList} keyOf={(c) => phoneGroupKey(c.phone)} estimate={96} render={(c) => (
                  <div style={{ marginBottom:12, background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.1rem 1.25rem", display:"flex", alignItems:"center", gap:"1rem" }}>
                    <div style={{ width:40, height:40, borderRadius:"50%", background:"rgba(60,110,255,.1)", border:BORDER, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"1.1rem", color:BLUE_L, flexShrink:0 }}>
                      {(c.name || "?")[0].toUpperCase()}
                    </div>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontWeight:"700", color:"#fff", fontSize:"0.95rem" }}>{c.name}</div>
                      <div style={{ color:"#555", fontSize:"0.78rem" }}>{c.phone || "No phone"}</div>
                      <div style={{ color:"#444", fontSize:"0.72rem", marginTop:"0.2rem" }}>
                        {c.orderCount} order{c.orderCount !== 1 ? "s" : ""} · First: {fmt(c.firstOrderAt)} · Last: {fmt(c.lastOrderAt)}
                      </div>
                    </div>
                    {/* Opt-in toggle */}
                    <label style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:"0.25rem", cursor:"pointer", flexShrink:0 }}>
                      <div style={{
                        width:44, height:24, borderRadius:"999px", position:"relative", cursor:"pointer",
                        background: c.optedIn ? BLUE : "rgba(150,165,185,.4)", transition:"background 0.2s",
                      }} onClick={() => setCustomerOptIn(c.phone, !c.optedIn)}>
                        <div style={{
                          width:18, height:18, borderRadius:"50%", background:"#fff",
                          position:"absolute", top:3, left: c.optedIn ? 23 : 3,
                          transition:"left 0.2s",
                        }} />
                      </div>
                      <span style={{ fontSize:"0.6rem", color: c.optedIn ? BLUE_L : "#444" }}>
                        {c.optedIn ? "Marketing on" : "No marketing"}
                      </span>
                    </label>
                  </div>
                )} />
            )}
          </div>
        )}

        {/* ── TAB 2: BROADCAST ── */}
        {tab === "broadcast" && (
          <div>
            {/* Opted-in count */}
            <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem 1.5rem", marginBottom:"1.5rem", display:"flex", alignItems:"center", gap:"1rem" }}>
              <div style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:"800", fontSize:"3rem", color:BLUE, lineHeight:1, letterSpacing:"0.05em" }}>{optedInList.length}</div>
              <div>
                <div style={{ fontWeight:"700", color:"#fff" }}>Opted-in customers</div>
                <div style={{ color:"#555", fontSize:"0.8rem" }}>These customers will receive your broadcast</div>
              </div>
            </div>

            {/* Note about template */}
            <div style={{ background:"rgba(60,110,255,.08)", border:"1px solid rgba(60,110,255,.3)", borderRadius:RADIUS, padding:"0.85rem 1rem", marginBottom:"1.25rem", color:"#4A7FFF", fontSize:"0.8rem" }}>
              ⚠️ Broadcasts use WhatsApp template <strong>marathon_broadcast</strong> with your message as the first variable. Create this template in Meta Business Manager to enable sending.
            </div>

            {/* Message compose */}
            <div style={{ background:CARD, border:BORDER, borderRadius:RADIUS, padding:"1.25rem", marginBottom:"1rem" }}>
              <div style={{ color:"#888", fontSize:"0.8rem", marginBottom:"0.5rem" }}>Message</div>
              <textarea
                placeholder="Type your broadcast message here…"
                value={broadcastMsg} onChange={e => setBroadcastMsg(e.target.value)}
                rows={4}
                style={{ ...inputStyle, resize:"vertical", fontFamily:"inherit" }}
              />
              <button
                className="sg-go"
                onClick={sendBroadcast}
                disabled={!broadcastMsg.trim() || !optedInList.length || sending}
                style={{
                  marginTop:"0.85rem", width:"100%", padding:"0.85rem",
                  ...(broadcastMsg.trim() && optedInList.length && !sending ? bGreen : bGray),
                  fontSize:"1rem",
                }}>
                {sending ? "Sending…" : `Send to ${optedInList.length} customer${optedInList.length !== 1 ? "s" : ""} →`}
              </button>
              {sendResult && <div style={{ marginTop:"0.65rem", color:"#4ADE80", fontSize:"0.85rem", textAlign:"center" }}>{sendResult}</div>}
            </div>

            {/* Broadcast history */}
            <div style={{ fontWeight:"700", color:"#fff", marginBottom:"0.75rem" }}>Broadcast History</div>
            {broadcasts.length === 0 ? (
              <div style={{ color:"#444", textAlign:"center", padding:"2rem", fontSize:"0.85rem" }}>No broadcasts sent yet</div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:"0.65rem" }}>
                {broadcasts.map((b, i) => (
                  <div key={i} style={{ background:CARD, border:BORDER, borderRadius:"12px", padding:"1rem 1.25rem" }}>
                    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"0.4rem" }}>
                      <span style={{ color:"#888", fontSize:"0.75rem" }}>
                        {new Date(b.sentAt).toLocaleString([], { day:"numeric", month:"short", year:"numeric", hour:"2-digit", minute:"2-digit" })}
                      </span>
                      <span style={{ background:"rgba(60,110,255,.12)", color:BLUE_L, border:BORDER, borderRadius:"999px", padding:"1px 8px", fontSize:"0.72rem", fontWeight:"600" }}>
                        {b.recipientCount} sent
                      </span>
                    </div>
                    <div style={{ color:"#ccc", fontSize:"0.87rem" }}>{b.message}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
    </>
  );

  // ── FULL-SCREEN DESKTOP WORKSPACE (>=1024px) — nav rail + wide main pane ──
  if (isWide) {
    const NAV = [["insights", "Insights"], ["list", "Customer List"], ["broadcast", "Broadcast"]];
    const NAV_ICON = {
      insights: <><rect x="3" y="12" width="4" height="9" rx="1" /><rect x="10" y="6" width="4" height="15" rx="1" /><rect x="17" y="9" width="4" height="12" rx="1" /></>,
      list:     <><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /></>,
      broadcast:<><path d="M3 11l18-5v12L3 14v-3z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></>,
    };
    const navItem = ([key, label]) => {
      const on = tab === key;
      return (
        <button key={key} onClick={() => setTab(key)}
          style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", textAlign: "left", cursor: "pointer", fontFamily: FONT, fontSize: 13, fontWeight: 600, borderRadius: 10, padding: "9px 11px",
                   background: on ? "var(--sky-fill)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition: "background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: .9 }}>{NAV_ICON[key]}</svg>
          <span style={{ flex: 1 }}>{label}</span>
        </button>
      );
    };
    return (
      <div style={{ height: "100vh", maxHeight: "100dvh", background: "#000", color: "#f3f6ff", fontFamily: FONT, display: "grid", gridTemplateColumns: "240px minmax(0,1fr)", overflow: "hidden" }}>
        <aside style={{ background: "rgba(255,255,255,.015)", borderRight: "1px solid rgba(255,255,255,.08)", padding: "22px 13px 16px", display: "flex", flexDirection: "column", gap: 3, overflow: "auto" }}>
          <div data-legacy-header="" style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "0 9px 10px" }}>
            <span style={{ fontSize: 19, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
            <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={handleExit} style={{ display: "flex", alignItems: "center", gap: 8, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)", color: "rgba(233,238,255,.6)", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer", fontFamily: FONT, marginBottom: 8 }}>&larr; Exit</button>
          <div style={{ fontSize: 9, letterSpacing: ".2em", textTransform: "uppercase", color: "rgba(233,238,255,.3)", padding: "6px 9px", fontWeight: 700 }}>Customers</div>
          {NAV.map(navItem)}
          <div style={{ flex: 1 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ flex: 1, background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 11, padding: "9px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#9DBCFF", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{customerList.length}</div>
              <div style={{ fontSize: 9.5, color: "rgba(233,238,255,.45)", marginTop: 3, letterSpacing: ".04em", textTransform: "uppercase", fontWeight: 600 }}>Total</div>
            </div>
            <div style={{ flex: 1, background: "rgba(255,255,255,.022)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 11, padding: "9px 10px" }}>
              <div style={{ fontSize: 18, fontWeight: 800, color: "#4ADE80", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{optedInList.length}</div>
              <div style={{ fontSize: 9.5, color: "rgba(233,238,255,.45)", marginTop: 3, letterSpacing: ".04em", textTransform: "uppercase", fontWeight: 600 }}>Opt-in</div>
            </div>
          </div>
        </aside>
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: "20px 32px 16px", borderBottom: "1px solid rgba(255,255,255,.08)", background: "radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize: 23, fontWeight: 800, letterSpacing: "-0.4px" }}>{tab === "insights" ? "Customer Insights" : tab === "list" ? "Customer List" : "Broadcast"}</div>
            <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.55)", marginTop: 3 }}>{tab === "insights" ? "Who your customers are, how they behave, and who to keep." : tab === "list" ? "Every customer, searchable, with marketing opt-in." : "Message your opted-in customers on WhatsApp."}</div>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "22px 32px 56px" }}>
            <div style={{ maxWidth: 1400, margin: "0 auto" }}>
              {content}
            </div>
          </div>
        </div>
        {drill && <CustomerDrillModal drill={drill} detail={drillDetail} onClose={() => setDrill(null)} fmt={fmt} />}
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth: isWide ? 1120 : 430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* The header above carries Back and the title now; the old "← Exit · TITLE" bar said both again (S161). */}
      <div style={{ padding: isWide ? "14px 24px 0" : "8px var(--id-edge) 0" }}>
        <ChipTabs sections label="Customer sections" value={tab} onChange={setTab} items={[{ id:"insights", label:"Insights" }, { id:"list", label:"List", name:"Customer List" }, { id:"broadcast", label:"Broadcast" }]} />
        <div className="id-quiet id-onsky" style={{ margin:"10px 2px 0" }}>{customerList.length} customers · {optedInList.length} opt-in</div>
      </div>

      <div style={{ padding: isWide ? "1rem 24px 1.5rem" : "12px var(--id-edge) 24px" }}>

        {content}
      </div>
      {drill && <CustomerDrillModal drill={drill} detail={drillDetail} onClose={() => setDrill(null)} fmt={fmt} />}
    </div>
  );
}
export default CustomersView;

// ─── CUSTOMER INSIGHTS ────────────────────────────────────────────────────────
function CustomerInsights({ stats, period, setPeriod, isWide, DOW, onDrill, fmt }) {
  const card = { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 16, boxShadow: "0 12px 24px -14px rgba(0,0,0,.85)" };
  const kpi = (value, label, sub, color) => (
    <div style={{ ...card, padding: "16px 18px" }}>
      <div style={{ fontSize: 30, fontWeight: 800, color: color || "#9DBCFF", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: "#fff", marginTop: 8 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: "rgba(233,238,255,.45)", marginTop: 2 }}>{sub}</div>}
    </div>
  );
  const rankRow = (i, name, sub, value, onClick) => (
    <button key={i + name} onClick={onClick} disabled={!onClick}
      style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", textAlign: "left", padding: "10px 14px", background: "transparent", border: "none", borderTop: i > 0 ? "1px solid rgba(255,255,255,.05)" : "none", cursor: onClick ? "pointer" : "default", fontFamily: FONT }}>
      <span style={{ width: 18, fontSize: 12, fontWeight: 800, color: i < 3 ? "#9DBCFF" : "rgba(233,238,255,.3)", textAlign: "right", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{i + 1}</span>
      <div style={{ width: 30, height: 30, borderRadius: "50%", background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.25)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 800, color: "#9DBCFF", flexShrink: 0 }}>{(name || "?")[0].toUpperCase()}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</div>
        {sub && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
      </div>
      <div style={{ fontSize: 14, fontWeight: 800, color: "#fff", fontVariantNumeric: "tabular-nums", flexShrink: 0 }}>{value}</div>
      {onClick && <span style={{ color: "rgba(233,238,255,.3)", flexShrink: 0, fontSize: 15 }}>›</span>}
    </button>
  );
  const board = (title, subtitle, items, render) => (
    <div style={{ ...card, overflow: "hidden" }}>
      <div style={{ padding: "14px 16px 11px", borderBottom: "1px solid rgba(255,255,255,.06)" }}>
        <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>{title}</div>
        {subtitle && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", marginTop: 2 }}>{subtitle}</div>}
      </div>
      <div>
        {items.length === 0 ? <div style={{ padding: 22, textAlign: "center", color: "rgba(233,238,255,.35)", fontSize: 12.5 }}>Nothing yet in this window.</div> : items.map((it, i) => render(it, i))}
      </div>
    </div>
  );

  const repeatPct = stats.total ? Math.round(stats.repeat.length / stats.total * 100) : 0;
  const recentActive = stats.recentActive;

  // Area chart for the new-customer trend.
  const TrendChart = ({ data }) => {
    const max = Math.max(...data.map(d => d.value), 1);
    const W = 720, H = 150, pad = 8;
    const x = i => data.length > 1 ? (i / (data.length - 1)) * (W - pad * 2) + pad : W / 2;
    const y = v => H - 10 - (v / max) * (H - 26);
    const pts = data.map((d, i) => [x(i), y(d.value)]);
    const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const area = `${line} L${x(data.length - 1).toFixed(1)},${H} L${x(0).toFixed(1)},${H} Z`;
    return (
      <div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" width="100%" height={150} style={{ display: "block" }}>
          <defs><linearGradient id="ctGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--id-spark)" stopOpacity=".38" /><stop offset="1" stopColor="var(--id-spark)" stopOpacity="0" /></linearGradient></defs>
          <path d={area} fill="url(#ctGrad)" />
          <path d={line} fill="none" stroke="var(--id-spark)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={2.6} fill="var(--id-spark)" />)}
        </svg>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6 }}>
          {data.map((d, i) => <div key={i} style={{ flex: 1, textAlign: "center", fontSize: 9.5, color: "rgba(233,238,255,.4)", overflow: "hidden" }}>{data.length <= 12 || i % 3 === 0 ? d.label : ""}</div>)}
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {/* Period toggle */}
      <div style={{ display: "inline-flex", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 12, padding: 3, alignSelf: "flex-start" }}>
        {[["all", "All time"], ["month", "This month"]].map(([k, l]) => {
          const on = period === k;
          return <button key={k} onClick={() => setPeriod(k)} style={{ padding: "7px 16px", borderRadius: 10, border: "none", cursor: "pointer", fontSize: 12.5, fontWeight: 700, fontFamily: FONT, background: on ? "var(--sky-fill)" : "transparent", color: on ? "#cfe0ff" : "rgba(233,238,255,.5)" }}>{l}</button>;
        })}
      </div>

      {/* KPIs */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "repeat(4,1fr)" : "repeat(2,1fr)", gap: 12 }}>
        {kpi(stats.total, "Total customers", "all time")}
        {kpi(stats.newInPeriod.length, period === "month" ? "New this month" : "New (all-time)", period === "month" ? "joined this month" : "distinct customers")}
        {kpi(stats.avgNewPerDay.toFixed(1), "New / day", period === "month" ? "avg this month" : "avg all-time", "#4ADE80")}
        {kpi(`${repeatPct}%`, "Repeat rate", `${stats.repeat.length} with 2+ orders`, "#FBBF24")}
      </div>

      {/* New-customer trend + weekday, side by side on desktop */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "1.55fr 1fr" : "1fr", gap: 16 }}>
      <div style={{ ...card, padding: "16px 18px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>New customers over time</div>
          <div style={{ fontSize: 12, color: "rgba(233,238,255,.5)" }}>{period === "month" ? "this month, by day" : "last 12 months"}</div>
        </div>
        <TrendChart data={stats.trend} />
      </div>

      {/* Busiest weekday */}
      <div style={{ ...card, padding: "16px 18px 14px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: "#fff" }}>By weekday</div>
          <div style={{ fontSize: 12, color: "rgba(233,238,255,.5)" }}>Busiest: <b style={{ color: "#9DBCFF" }}>{stats.newInPeriod.length ? DOW[stats.peakDow] : "—"}</b></div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 128 }}>
          {stats.dow.map((v, d) => {
            const peak = d === stats.peakDow && v > 0;
            const h = v === 0 ? 0 : Math.max(6, v / stats.dowMax * 100);
            return (
              <div key={d} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: peak ? "#9DBCFF" : "rgba(233,238,255,.5)", marginBottom: 4 }}>{v || ""}</div>
                <div style={{ width: "100%", height: `${h}%`, borderRadius: "6px 6px 0 0", background: peak ? "var(--id-bar-peak)" : "var(--id-bar)", boxShadow: peak ? "var(--id-peak-glow)" : "none" }} />
                <div style={{ fontSize: 10.5, color: peak ? "#9DBCFF" : "rgba(233,238,255,.4)", marginTop: 6, fontWeight: peak ? 700 : 500 }}>{DOW[d]}</div>
              </div>
            );
          })}
        </div>
      </div>
      </div>

      {/* Leaderboards */}
      <div style={{ display: "grid", gridTemplateColumns: isWide ? "1fr 1fr" : "1fr", gap: 16 }}>
        {board("Most orders", "Top customers — tap to dig in", stats.mostOrders, (c, i) => rankRow(i, c.name, c.phone || "no phone", c[stats.orderKey], () => onDrill(c)))}
        {board("Most returns", "Returns per customer — tap to dig in", stats.mostReturns, (c, i) => rankRow(i, c.name, `${c.all} order${c.all !== 1 ? "s" : ""} · ${Math.round(c.returns / Math.max(1, c.all) * 100)}% returned`, c.returns, () => onDrill(c)))}
        {board("Newest customers", period === "month" ? "Joined this month" : "Most recent first order", stats.newest, (c, i) => rankRow(i, c.name, fmt(c.first), `${c.all}×`, () => onDrill(c)))}
        {board("Recently active", "Last order first", recentActive, (c, i) => rankRow(i, c.name, fmt(c.last), `${c.all}×`, () => onDrill(c)))}
      </div>
    </div>
  );
}

// Drill-in sheet for a single customer — their orders + returns.
function CustomerDrillModal({ drill, detail, onClose, fmt }) {
  const orders = detail?.orders || [];
  const rets = detail?.rets || [];
  const chip = (label, value) => (
    <div style={{ flex: 1, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 12, padding: "10px 12px", minWidth: 0 }}>
      <div style={{ fontSize: 18, fontWeight: 800, color: "#fff", lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: 10.5, color: "rgba(233,238,255,.45)", marginTop: 4, textTransform: "uppercase", letterSpacing: ".04em", fontWeight: 600 }}>{label}</div>
    </div>
  );
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 200, background: "rgba(0,0,0,.62)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}><SheetBack onClose={onClose} />
      <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 560, maxHeight: "84vh", overflow: "auto", background: "#0b0f18", border: "1px solid rgba(255,255,255,.12)", borderRadius: 20, boxShadow: "0 12px 24px -6px rgba(0,0,0,.9)", fontFamily: FONT }}>
        <div style={{ display: "flex", alignItems: "center", gap: 13, padding: "18px 18px 14px", borderBottom: "1px solid rgba(255,255,255,.07)", position: "sticky", top: 0, background: "#0b0f18", zIndex: 1 }}>
          <div style={{ width: 44, height: 44, borderRadius: "50%", background: "rgba(74,127,255,.14)", border: "1px solid rgba(74,127,255,.3)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 800, color: "#9DBCFF", flexShrink: 0 }}>{(drill.name || "?")[0].toUpperCase()}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{drill.name || "Unknown"}</div>
            <div style={{ fontSize: 12.5, color: "rgba(233,238,255,.5)" }}>{drill.phone || "No phone on file"}</div>
          </div>
          <button onClick={onClose} style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.12)", color: "rgba(233,238,255,.7)", borderRadius: 9, width: 30, height: 30, cursor: "pointer", fontSize: 16, lineHeight: 1, fontFamily: FONT }}>×</button>
        </div>
        <div style={{ padding: 16 }}>
          <div style={{ display: "flex", gap: 10, marginBottom: 16 }}>
            {chip("Orders", orders.length)}
            {chip("Returns", rets.length)}
            {chip("First", orders.length ? fmt(orders[orders.length - 1].timestamp) : "—")}
            {chip("Last", orders.length ? fmt(orders[0].timestamp) : "—")}
          </div>
          <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", margin: "4px 0 8px" }}>Orders</div>
          {orders.length === 0 ? <div style={{ color: "rgba(233,238,255,.35)", fontSize: 12.5, padding: "8px 0" }}>No orders on record.</div> : (
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {orders.slice(0, 40).map((o, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)", borderRadius: 11, padding: "9px 12px" }}>
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: "#9DBCFF", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>#{o.orderNumber || "—"}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.productName}{o.size ? ` · Sz ${o.size}` : ""}</div>
                  </div>
                  <span style={{ fontSize: 11, color: "rgba(233,238,255,.4)", flexShrink: 0 }}>{new Date(o.timestamp).toLocaleDateString([], { day: "numeric", month: "short" })}</span>
                </div>
              ))}
            </div>
          )}
          {rets.length > 0 && (
            <>
              <div style={{ fontSize: 11, color: "rgba(248,113,113,.7)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", margin: "16px 0 8px" }}>Returns</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                {rets.slice(0, 20).map((r, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(248,113,113,.07)", border: "1px solid rgba(248,113,113,.2)", borderRadius: 11, padding: "9px 12px" }}>
                    <span style={{ fontSize: 12.5, fontWeight: 800, color: "#F87171", flexShrink: 0 }}>#{r.orderNumber || "—"}</span>
                    <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.productName}{r.size ? ` · Sz ${r.size}` : ""}</div>
                    <span style={{ fontSize: 11, color: "rgba(233,238,255,.4)", flexShrink: 0 }}>{r.timestamp ? new Date(r.timestamp).toLocaleDateString([], { day: "numeric", month: "short" }) : ""}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
