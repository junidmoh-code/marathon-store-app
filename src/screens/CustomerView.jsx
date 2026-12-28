// CustomerView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { useInnerBack } from "../components/sky/innerBack.js";
import { useKept } from "../components/sky/wayBack.js";
import { useState, useEffect, useRef, useMemo } from "react";
import { database } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import { SizeTag } from "../components/SizeTag";
import { lookupOrderByNumber, rankOrdersForNumber, parseTypedOrderNumber, saDayOf, orderWhenLabel, shortCustomerName, trackableOrders, liveKeysForTyped, overlayLiveOrders } from "../utils/orderNumberLookup";
import { readTypedOrder, liveReadForShop } from "../utils/trackingLiveRead";
import { STATUS_CONFIG, SHOP_LABELS, holdHub2Ready, useIsNarrow } from "./shared.jsx";
import { ProductPhoto, STATUS, FONT } from "./base.jsx";

// ─── CUSTOMER VIEW ────────────────────────────────────────────────────────────
// Shop the order was placed for. destShop is the source of truth; fall back to
// the Pine universe for legacy orders that only carry placedAtHub.
function orderShopLabel(o) {
  if (o?.destShop && SHOP_LABELS[o.destShop]) return SHOP_LABELS[o.destShop];
  // Hub 3 serves Pine AND Concrete now, so the hub no longer names the shop.
  // Only an order with NO destShop — one from before orders carried it, when
  // Hub 3 was Pine's alone — is still read off its hub.
  if (!o?.destShop && o?.placedAtHub === "hub3") return SHOP_LABELS["marathon-pine"] || "Pine";
  return null;
}
// "2h ago" / "just now" relative time (recomputed on render).
function relTime(iso) {
  if (!iso) return null;
  const mins = Math.floor((serverNowMs() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}
function absTime(iso) {
  if (!iso) return null;
  return new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
}


export function CustomerView({ orders, shop = null, onExit }) {
  const [orderId, setOrderId] = useKept("CustomerView.orderId", "");
  const [found, setFound] = useKept("CustomerView.found", null);
  const [searched, setSearched] = useKept("CustomerView.searched", false);
  // More than one OPEN order with the typed number (orderNumberLookup.js):
  // a short picker, staff tap the right one. null = no picker.
  const [picks, setPicks] = useKept("CustomerView.picks", null);
  // The number the picker answers for — not the live input, which may be
  // edited after the search.
  const [pickedNumber, setPickedNumber] = useKept("CustomerView.pickedNumber", "");
  // Use the whole screen on desktop (≥1024px); phones keep the single column.
  const isWide = !useIsNarrow(1024);
  // Respect the Hub-2 dispatch hold on this customer-facing page: a READY order
  // whose reveal instant hasn't passed must read as "being prepared". Ticks every
  // 10s so the hold releases at the reveal time (mirrors the TV board).
  const [revealClock, setRevealClock] = useState(() => serverNowMs());
  useEffect(() => { const id = setInterval(() => setRevealClock(serverNowMs()), 10000); return () => clearInterval(id); }, []);
  // TODAY ONLY (Junid, 9 Dec 2026): store numbers restart daily, so the tracker
  // holds today's store orders (South African day, server clock) and website
  // orders from any day — never a refill line (utils/orderNumberLookup.js
  // trackableOrders). Search, the rail and Recent Orders all read this list.
  // S130: records read live for a typed number are laid over the saved copy.
  const [liveRead, setLiveRead] = useState(() => new Map());
  const [checking, setChecking] = useState(false);
  const searchSeq = useRef(0);
  const liveReadRef = useRef(liveRead);
  const ordersRef = useRef(orders);
  ordersRef.current = orders;
  const heldOrders = useMemo(() => trackableOrders(overlayLiveOrders(orders, liveReadForShop(liveRead, shop)), revealClock).map(o => holdHub2Ready(o, revealClock)), [orders, liveRead, shop, revealClock]);
  // Keep an open detail pane live: re-sync `found` from heldOrders as the reveal
  // clock ticks and as orders update — else a held order never flips to Ready at
  // its reveal, and later live status changes (Ready→Collected/OOS) stay hidden
  // until the customer re-searches. No-op when nothing is open.
  useEffect(() => {
    // Same key AND same createdAt: the number is a daily counter, so a newer
    // order written over this key is a DIFFERENT order — the pane keeps the
    // one the person chose rather than swapping to it silently.
    setFound(prev => (prev ? (heldOrders.find(o => o.id === prev.id && o.createdAt === prev.createdAt) || prev) : prev));
  }, [heldOrders]);

  // A typed NUMBER goes through the one lookup rule (utils/orderNumberLookup.js,
  // Junid 26 Nov 2026): customer orders only — never a refill line "R007-22" —
  // this shop first, open before finished, today's first; several open → a
  // picker; an earlier day's order only when nothing else matched, and dated.
  // Anything else typed (a full key) must match an order's key exactly.
  const runLookup = (clean, heldOrders) => {
    if (parseTypedOrderNumber(clean)) {
      const res = lookupOrderByNumber(heldOrders, clean, { shop, nowMs: serverNowMs() });
      setFound(res.kind === "one" ? res.options[0].order : null);
      setPicks(res.kind === "pick" ? res.options : null);
      setPickedNumber(clean);
      return;
    }
    setPicks(null);
    setFound(heldOrders.find(o => o.id === clean || o.id === clean.toUpperCase()) || null);
  };
  const doSearch = (idOverride) => {
    const raw = (idOverride ?? orderId).toString();
    const clean = raw.trim().replace(/^#/, "");
    if (!clean) return;
    const seq = ++searchSeq.current;     // a newer search or a tapped row retires any read in flight
    setChecking(false);
    setOrderId(clean);
    setSearched(true);
    // Answer from the list at once, then ask the database for the one typed key
    // (S130): the saved copy may not hold today's order yet, or may still hold
    // yesterday's record under the same daily key.
    runLookup(clean, heldOrders);
    const keys = liveKeysForTyped(clean).filter((k) => !/^R/.test(k));
    if (!keys.length) return;
    setChecking(true);
    const timeout = new Promise((res) => setTimeout(() => res("timeout"), 6000));
    let reads;
    try {
      reads = keys.map((k) => Promise.race([
        readTypedOrder(database, k, shop).then((order) => [k, order]).catch(() => null),
        timeout,
      ]));
    } catch { setChecking(false); return; }
    Promise.all(reads).then((pairs) => {
      if (seq !== searchSeq.current) return;
      const m = new Map();
      for (const pr of pairs) if (Array.isArray(pr) && pr[1] && typeof pr[1] === "object") m.set(pr[0], pr[1]);
      if (m.size) {
        liveReadRef.current = new Map([...liveReadRef.current, ...m]);
        if (liveReadRef.current.size > 20) liveReadRef.current = new Map([...liveReadRef.current].slice(-20));
        setLiveRead(liveReadRef.current);
        const now = serverNowMs();
        const merged = trackableOrders(overlayLiveOrders(ordersRef.current, liveReadForShop(liveReadRef.current, shop)), now).map(o => holdHub2Ready(o, now));
        runLookup(clean, merged);
      }
    }).catch(() => {}).finally(() => { if (seq === searchSeq.current) setChecking(false); });
  };
  // A row tapped in a list (picker, rail, recent orders) IS the order — never
  // re-resolved from its number, which another order may share.
  const pickOrder = (o) => { searchSeq.current += 1; setChecking(false); setOrderId(o.id); setFound(o); setPicks(null); setSearched(true); };
  const reset = () => { liveReadRef.current = new Map(); setLiveRead(liveReadRef.current); searchSeq.current += 1; setChecking(false); setFound(null); setSearched(false); setOrderId(""); setPicks(null); };

  useInnerBack(!isWide && found ? reset : null, "Order tracking"); // Back = Track another order

  // An order from an EARLIER day is always shown with its date, so a recycled
  // number can never pass for today's order.
  const foundEarlier = found ? (saDayOf(Date.parse(found.createdAt || "")) ?? "") < (saDayOf(serverNowMs()) ?? "") : false;
  // The key now holds a NEWER order (the daily number came round again): the
  // pane keeps the order the person chose, and says plainly it has been replaced.
  const foundReplaced = !!found && heldOrders.some(o => o.id === found.id && o.createdAt !== found.createdAt);
  const earlierMark = foundReplaced ? (
    <div role="note" style={{ marginBottom: 12, background: "rgba(251,191,36,.1)", border: "1px solid rgba(251,191,36,.4)", color: "#FBBF24", borderRadius: 12, padding: "10px 14px", fontSize: 13, fontWeight: 700 }}>
      #{found.id} now belongs to a newer order — this one was placed {orderWhenLabel(found)}. Track another order to see the new one.
    </div>
  ) : foundEarlier ? (
    <div role="note" style={{ marginBottom: 12, background: "rgba(251,191,36,.1)", border: "1px solid rgba(251,191,36,.4)", color: "#FBBF24", borderRadius: 12, padding: "10px 14px", fontSize: 13, fontWeight: 700 }}>
      {found.createdAt ? `Not today's order — placed ${orderWhenLabel(found)}` : "Not today's order — date unknown"}
    </div>
  ) : null;
  // Each row shows the order as it is NOW (status moves while the picker is
  // open): the snapshot is re-found in the live list by number + createdAt.
  const livePick = (o) => heldOrders.find(x => x.id === o.id && x.createdAt === o.createdAt) || o;
  const pickerList = picks ? (
    <div role="group" aria-label={`Orders with number ${pickedNumber}`} style={{ marginTop: 16 }}>
      <div role="status" style={{ fontSize: 13, fontWeight: 700, color: "rgba(233,238,255,.75)", marginBottom: 10 }}>
        {picks.length} orders have #{pickedNumber}. Tap the right one.
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {picks.map(({ order: snap, earlier }, i) => {
          const o = livePick(snap);
          const c = STATUS_CONFIG[o.status];
          return (
            <button key={`${o.id}:${o.createdAt || i}`} onClick={() => pickOrder(o)} className="ot-press"
                    style={{ width: "100%", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 14, padding: 12, cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 11, fontFamily: FONT }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: earlier ? "#FBBF24" : "#fff" }}>{orderWhenLabel(o)}</div>
                <div style={{ fontSize: 12, color: "rgba(233,238,255,.6)", marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {orderShopLabel(o) || "—"} · {shortCustomerName(o.customerName)} · {o.productName}
                </div>
              </div>
              {c && <span style={{ flexShrink: 0, background: c.bg, color: c.color, border: `1px solid ${c.border}`, borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 700 }}>{c.label}</span>}
            </button>
          );
        })}
      </div>
    </div>
  ) : null;

  const cfg = found ? STATUS_CONFIG[found.status] : null;

  // Lifecycle timeline — adapts to the order's status/branch. Each step:
  // { label, time, state: done | current | pending | error }.
  const steps = useMemo(() => {
    if (!found) return [];
    const s = found.status;
    const out = [{ label: "Order placed", sub: "Sent to the warehouse", time: found.createdAt, state: "done" }];
    if (s === STATUS.OUT_OF_STOCK) {
      out.push({ label: "Out of stock", sub: "Speak to an assistant", time: found.outOfStockAt, state: "error" });
    } else if (s === STATUS.COMING_TOMORROW) {
      out.push({ label: "Preparing", sub: "Being picked", time: null, state: "done" });
      out.push({ label: "Available tomorrow", sub: "Come back tomorrow to collect", time: found.comingTomorrowAt, state: "current" });
    } else {
      const readyDone = s === STATUS.READY || s === STATUS.COLLECTED;
      out.push({ label: "Preparing", sub: "Being picked & checked", time: null, state: readyDone ? "done" : "current" });
      out.push({ label: "Ready to collect", sub: "Waiting for you at the store", time: readyDone ? found.readyAt : null, state: readyDone ? (s === STATUS.COLLECTED ? "done" : "current") : "pending" });
      out.push({ label: "Collected", sub: "Enjoy!", time: found.collectedAt, state: s === STATUS.COLLECTED ? "done" : "pending" });
    }
    return out;
  }, [found]);

  const STEP_C = {
    done:    { dot: "#4ADE80", ring: "rgba(74,222,128,.25)", text: "#fff" },
    current: { dot: "#4A7FFF", ring: "rgba(74,127,255,.3)",  text: "#fff" },
    error:   { dot: "#F87171", ring: "rgba(248,113,113,.25)", text: "#FCA5A5" },
    pending: { dot: "rgba(255,255,255,.18)", ring: "transparent", text: "rgba(255,255,255,.4)" },
  };

  const shopLabel = found ? orderShopLabel(found) : null;

  const STATUS_MSG = {
    [STATUS.INCOMING]:        "Your order is being prepared. We'll have it ready soon.",
    [STATUS.READY]:           "Your order is ready. Please collect it at the store.",
    [STATUS.OUT_OF_STOCK]:    "Sorry, this item is out of stock. Please speak to an assistant.",
    [STATUS.COLLECTED]:       "This order has been collected. Thank you.",
    [STATUS.COMING_TOMORROW]: "Your item will be available tomorrow. Please come back then.",
  };

  // ── FULL-SCREEN DESKTOP WORKSPACE (≥1024px) — search/recent rail + rich pane ──
  if (isWide) {
    const q = orderId.trim().toLowerCase();
    // A number lists only customer orders with that number (this shop first,
    // open first, newest first) — a substring of the key used to pull in every
    // refill line "R007-…" from other days. Anything else searches by name.
    const railList = (q
      ? (parseTypedOrderNumber(q) ? rankOrdersForNumber(heldOrders, q, { shop, nowMs: serverNowMs() }) : heldOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q)))
      : heldOrders).slice(0, 60);
    const statusAt = found ? ({ [STATUS.INCOMING]: found.createdAt, [STATUS.READY]: found.readyAt, [STATUS.OUT_OF_STOCK]: found.outOfStockAt, [STATUS.COMING_TOMORROW]: found.comingTomorrowAt, [STATUS.COLLECTED]: found.collectedAt }[found.status] || found.updatedAt) : null;
    const subbed = found && found.sentSize && found.sentSize !== found.size ? found.sentSize : null;
    const tags = [];
    if (found?.isLayby) tags.push("Layby");
    if (found?.requestDisplayPartner) tags.push("Display Partner");
    else if (found?.requestDisplay) tags.push("Display");
    const detailRow = (label, value) => value == null || value === "" ? null : (
      <div style={{ display: "flex", justifyContent: "space-between", gap: 14, padding: "11px 0", borderBottom: "1px solid rgba(255,255,255,.06)" }}>
        <span style={{ fontSize: 12.5, color: "rgba(233,238,255,.5)", flexShrink: 0 }}>{label}</span>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: "#fff", textAlign: "right", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</span>
      </div>
    );
    return (
      <div style={{ height: "100vh", maxHeight: "100dvh", background: "#000", color: "#f3f6ff", fontFamily: FONT, display: "grid", gridTemplateColumns: "340px minmax(0,1fr)", overflow: "hidden" }}>
        <style>{`@keyframes otPulse{50%{opacity:.6}}
          .ot-press{transition:transform .1s ease, filter .12s ease}.ot-press:active{transform:scale(.98)}.ot-press:hover{filter:brightness(1.08)}
          .ot-row{transition:background .12s ease, border-color .12s ease}.ot-row:hover{background:rgba(255,255,255,.05)}`}</style>
        {/* RAIL — search + orders */}
        <aside style={{ background: "rgba(255,255,255,.015)", borderRight: "1px solid rgba(255,255,255,.08)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ padding: "22px 16px 12px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16 }}>
              <div data-legacy-header="" style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                <span style={{ fontSize: 19, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
                <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
              </div>
              {onExit && <button onClick={onExit} className="ot-press one-back" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", color: "rgba(233,238,255,.6)", borderRadius: 9, padding: "6px 11px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Exit</button>}
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.3px", marginBottom: 12 }}>Order Tracking</div>
            <div style={{ position: "relative" }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", opacity: .4 }}><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></svg>
              <input value={orderId} onChange={e => setOrderId(e.target.value)} onKeyDown={e => e.key === "Enter" && doSearch()} placeholder="Order # or customer…"
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px 10px 34px", borderRadius: 11, fontSize: 13.5, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.12)", color: "#fff", outline: "none", fontFamily: FONT }} />
            </div>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "4px 10px 16px", display: "flex", flexDirection: "column", gap: 7 }}>
            {railList.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "rgba(233,238,255,.4)", fontSize: 13 }}>No matching orders.</div>}
            {railList.map(o => {
              const c = STATUS_CONFIG[o.status];
              const on = found && found.id === o.id && found.createdAt === o.createdAt;
              return (
                <button key={`${o.id}:${o.createdAt || ""}`} className="ot-row" onClick={() => pickOrder(o)}
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, borderRadius: 12, cursor: "pointer", textAlign: "left", fontFamily: FONT,
                           background: on ? "var(--sky-fill)" : "transparent", border: on ? "1px solid rgba(74,127,255,.45)" : "1px solid transparent" }}>
                  <ProductPhoto productId={o.productId} url={o.productPhotoUrl} photo={o.productPhoto} size={40} radius={9} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>#{o.id} · {o.productName}</div>
                    <div style={{ fontSize: 11, color: "rgba(233,238,255,.45)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.customerName || "—"}</div>
                  </div>
                  {c && <span style={{ flexShrink: 0, width: 8, height: 8, borderRadius: "50%", background: c.color, boxShadow: `0 0 6px ${c.color}` }} title={c.label} />}
                </button>
              );
            })}
          </div>
        </aside>

        {/* MAIN — detail or empty state */}
        <div style={{ minWidth: 0, overflow: "auto" }}>
          {!found && picks ? (
            <div style={{ padding: "36px 40px 60px", maxWidth: 640, margin: "0 auto" }}>{pickerList}</div>
          ) : found && cfg ? (
            <div style={{ padding: "36px 40px 60px", maxWidth: 880, margin: "0 auto" }}>
              {earlierMark}
              {/* HERO — compact, cohesive */}
              <div style={{ display: "flex", gap: 20, alignItems: "center", background: "linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.02))", border: "1px solid rgba(255,255,255,.1)", borderRadius: 22, padding: 20, boxShadow: "0 12px 24px -6px rgba(0,0,0,.9), inset 0 1px 0 rgba(255,255,255,.08)", marginBottom: 16 }}>
                <div style={{ width: 116, height: 116, borderRadius: 18, overflow: "hidden", border: "1px solid rgba(255,255,255,.12)", background: "rgba(255,255,255,.06)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 50, flexShrink: 0 }}>
                  {found.productPhotoUrl ? <PrimaryPhoto product={{ id: found.productId, photoUrl: found.productPhotoUrl }} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={e => { e.currentTarget.style.display = "none"; }} /> : (found.productPhoto || "👟")}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ fontSize: 15, fontWeight: 800, color: "#9DBCFF", letterSpacing: ".02em", fontVariantNumeric: "tabular-nums" }}>#{found.id}</span>
                    <span style={{ background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`, borderRadius: 999, padding: "5px 13px", fontWeight: 800, fontSize: 12.5, display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ width: 6, height: 6, borderRadius: "50%", background: cfg.color, boxShadow: `0 0 7px ${cfg.color}` }} />
                      {cfg.label}
                    </span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: "#fff", marginTop: 7, lineHeight: 1.2 }}>{found.productName}</div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 12 }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: "#cfe0ff", background: "rgba(74,127,255,.14)", border: "1px solid rgba(74,127,255,.28)", borderRadius: 8, padding: "3px 10px" }}>Size <SizeTag item={found} size={found.size} /></span>
                    {found.qty > 1 && <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(233,238,255,.7)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, padding: "3px 10px" }}>×{found.qty}</span>}
                    {shopLabel && <span style={{ fontSize: 11.5, fontWeight: 700, color: "rgba(233,238,255,.7)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, padding: "3px 10px" }}>{shopLabel}</span>}
                    {tags.map(t => <span key={t} style={{ fontSize: 11.5, fontWeight: 700, color: "#FBBF24", background: "rgba(251,191,36,.12)", border: "1px solid rgba(251,191,36,.3)", borderRadius: 8, padding: "3px 10px" }}>{t}</span>)}
                  </div>
                </div>
              </div>

              {/* Status message strip */}
              <div style={{ background: `linear-gradient(90deg, ${cfg.color}22, transparent)`, borderLeft: `3px solid ${cfg.color}`, borderRadius: 12, padding: "13px 16px", marginBottom: 16, fontSize: 13.5, color: "rgba(233,238,255,.85)", lineHeight: 1.5 }}>
                <b style={{ color: cfg.color }}>{cfg.label}{statusAt ? ` · ${relTime(statusAt)}` : ""}</b> — {STATUS_MSG[found.status] || ""}
              </div>

              {/* Two columns: timeline + details */}
              <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 16, alignItems: "start" }}>
                <div style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 18, padding: "20px 22px 8px", boxShadow: "0 12px 24px -10px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.05)" }}>
                  <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 18 }}>Progress</div>
                  {steps.map((st, i) => {
                    const c = STEP_C[st.state];
                    const last = i === steps.length - 1;
                    return (
                      <div key={st.label} style={{ display: "flex", gap: 15 }}>
                        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
                          <div style={{ width: 20, height: 20, borderRadius: "50%", background: c.dot, border: `2px solid ${c.ring === "transparent" ? "rgba(255,255,255,.14)" : c.ring}`, display: "flex", alignItems: "center", justifyContent: "center", animation: st.state === "current" ? "otPulse 1.8s infinite" : "none" }}>
                            {st.state === "done" && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#04120a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                            {st.state === "error" && <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#1a0606" strokeWidth="4" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>}
                          </div>
                          {!last && <div style={{ width: 2, flex: 1, minHeight: 30, background: st.state === "done" ? "rgba(74,222,128,.35)" : "rgba(255,255,255,.08)", margin: "4px 0" }} />}
                        </div>
                        <div style={{ flex: 1, paddingBottom: last ? 12 : 18, marginTop: -1 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
                            <div style={{ fontSize: 15, fontWeight: 700, color: c.text }}>{st.label}</div>
                            {st.time && <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{absTime(st.time)}</div>}
                          </div>
                          <div style={{ fontSize: 12.5, color: st.state === "pending" ? "rgba(233,238,255,.3)" : "rgba(233,238,255,.55)", marginTop: 3 }}>{st.sub}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.09)", borderRadius: 18, padding: "20px 20px 8px", boxShadow: "0 12px 24px -10px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.05)" }}>
                  <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 6 }}>Details</div>
                  {detailRow("Customer", found.customerName)}
                  {detailRow("Phone", found.customerPhone)}
                  {detailRow("Ordered from", shopLabel)}
                  {subbed && detailRow("Sent instead", <span style={{ color: "#FBBF24" }}><SizeTag size={subbed} item={found} /></span>)}
                  {detailRow("Placed", absTime(found.createdAt))}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, textAlign: "center", padding: 40, color: "rgba(233,238,255,.4)" }}>
              <svg width="54" height="54" viewBox="0 0 24 24" fill="none" stroke="rgba(74,127,255,.55)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></svg>
              <div style={{ fontSize: 17, fontWeight: 700, color: "rgba(233,238,255,.7)" }}>{searched ? `No order #${orderId} found` : "Select an order to track"}</div>
              <div style={{ fontSize: 13, maxWidth: 340, lineHeight: 1.5 }}>{searched ? "Double-check the number on the slip, or pick one from the list." : "Search by order number or customer, or pick one from the list on the left."}</div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#000", color: "#fff", fontFamily: FONT, maxWidth: isWide ? 1120 : 480, margin: "0 auto", padding: isWide ? "40px 40px 64px" : "6px 18px 48px", boxSizing: "border-box" }}>
      <style>{`@keyframes otPulse{50%{opacity:.6}}
        .ot-press{transition:transform .1s ease, filter .12s ease}.ot-press:active{transform:scale(.98)}.ot-press:hover{filter:brightness(1.08)}`}</style>

      {/* Brand header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 22 }}>
        <div data-legacy-header="" style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
          <span style={{ fontSize: 20, fontWeight: 800, fontStyle: "italic", letterSpacing: "-0.6px" }}>marathon</span>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 5, color: "#4A7FFF" }}>CLUB</span>
        </div>
        {onExit && <button onClick={onExit} className="ot-press b2-dup" style={{ background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", color: "rgba(233,238,255,.6)", borderRadius: 9, padding: "7px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Back</button>}
      </div>

      <h1 className="b2-dup" style={{ fontSize: 26, fontWeight: 800, letterSpacing: "-0.5px", marginBottom: 4 }}>Order Tracking</h1>
      <div style={{ fontSize: 13, color: "rgba(233,238,255,.5)", marginBottom: 22 }}>Enter your order number to see live status.</div>

      {/* Search */}
      {!found && (
        <div style={{ maxWidth: isWide ? 460 : "100%" }}>
          <input placeholder="000" value={orderId} onChange={e => setOrderId(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^([A-Z]{0,3})(.*)$/, (_m, p, rest) => p + rest.replace(/[^0-9]/g, "")))}
                 onKeyDown={e => e.key === "Enter" && doSearch()} maxLength={4}
                 // The digit keypad, as always — unless a store's own sequence is in
                 // use (an order key like "P007" is on the board), when the customer
                 // needs the letter too.
                 inputMode={heldOrders.some(o => /^[A-QS-Z]/.test(String(o?.id ?? ""))) ? "text" : "numeric"}
                 style={{ width: "100%", boxSizing: "border-box", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.12)", borderRadius: 16, padding: "18px", color: "#fff", fontSize: 34, fontWeight: 800, textAlign: "center", letterSpacing: "12px", outline: "none", marginBottom: 10, fontVariantNumeric: "tabular-nums" }} />
          <button onClick={() => doSearch()} className="ot-press"
                  style={{ width: "100%", background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 13, padding: 15, fontSize: 14.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT, boxShadow: "0 10px 24px -10px rgba(74,127,255,.8)" }}>
            Track order →
          </button>
        </div>
      )}

      {!found && pickerList}

      {searched && !found && !picks && checking && (
        <div role="status" style={{ marginTop: 16, color: "rgba(233,238,255,.6)", fontSize: 13.5 }}>Checking…</div>
      )}

      {searched && !found && !picks && !checking && (
        <div style={{ maxWidth: isWide ? 460 : "100%", marginTop: 16, color: "#F87171", background: "rgba(248,113,113,.1)", border: "1px solid rgba(248,113,113,.35)", borderRadius: 14, padding: "14px 16px", fontSize: 13.5, textAlign: "center" }}>
          No order <b>#{orderId}</b> found. Double-check the number on your slip.
        </div>
      )}

      {/* Result */}
      {found && cfg && earlierMark}
      {found && cfg && (
        <div style={{ display: isWide ? "grid" : "block", gridTemplateColumns: isWide ? "minmax(0, 460px) minmax(0, 1fr)" : undefined, gap: isWide ? 18 : 0, alignItems: "start" }}>
          {/* Hero card — photo, product, shop, status */}
          <div style={{ background: "linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.02))", border: "1px solid rgba(255,255,255,.1)", borderRadius: 20, padding: isWide ? 22 : 18, boxShadow: "0 12px 24px -6px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.08)", marginBottom: isWide ? 0 : 14 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase" }}>Order</div>
                <div style={{ fontSize: 30, fontWeight: 800, color: "#fff", lineHeight: 1, letterSpacing: ".02em", fontVariantNumeric: "tabular-nums" }}>#{found.id}</div>
              </div>
              <div style={{ background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}`, borderRadius: 999, padding: "7px 15px", fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ width: 7, height: 7, borderRadius: "50%", background: cfg.color, boxShadow: `0 0 8px ${cfg.color}` }} />
                {cfg.label}
              </div>
            </div>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              <ProductPhoto productId={found.productId} url={found.productPhotoUrl} photo={found.productPhoto} size={78} radius={14} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: "#fff", lineHeight: 1.25 }}>{found.productName}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 7, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#cfe0ff", background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.25)", borderRadius: 7, padding: "2px 9px" }}>Size <SizeTag size={found.size} item={found} /></span>
                  {found.qty > 1 && <span style={{ fontSize: 12, fontWeight: 700, color: "rgba(233,238,255,.6)", background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.1)", borderRadius: 7, padding: "2px 9px" }}>×{found.qty}</span>}
                </div>
              </div>
            </div>
            {/* Meta row: shop + placed time + customer */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", marginTop: 16, paddingTop: 14, borderTop: "1px solid rgba(255,255,255,.07)" }}>
              {shopLabel && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3, display: "flex", alignItems: "center", gap: 5 }}>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l1-5h16l1 5M4 9v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9M3 9h18" /></svg>
                    Ordered from
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>{shopLabel}</div>
                </div>
              )}
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3 }}>Placed</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#fff" }}>{relTime(found.createdAt) || "—"}</div>
              </div>
              {found.customerName && (
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: "rgba(233,238,255,.4)", fontWeight: 600, letterSpacing: ".06em", textTransform: "uppercase", marginBottom: 3 }}>Customer</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{found.customerName}</div>
                </div>
              )}
            </div>
          </div>

          {/* Timeline */}
          <div style={{ background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 18, padding: "18px 18px 8px" }}>
            <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 14 }}>Progress</div>
            {steps.map((st, i) => {
              const c = STEP_C[st.state];
              const last = i === steps.length - 1;
              return (
                <div key={st.label} style={{ display: "flex", gap: 14, position: "relative" }}>
                  {/* dot + connector */}
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
                    <div style={{ width: 18, height: 18, borderRadius: "50%", background: c.dot, border: `2px solid ${c.ring === "transparent" ? "rgba(255,255,255,.14)" : c.ring}`, display: "flex", alignItems: "center", justifyContent: "center",
                                  animation: st.state === "current" ? "otPulse 1.8s infinite" : "none" }}>
                      {st.state === "done" && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#04120a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>}
                      {st.state === "error" && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#1a0606" strokeWidth="4" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>}
                    </div>
                    {!last && <div style={{ width: 2, flex: 1, minHeight: 26, background: st.state === "done" ? "rgba(74,222,128,.35)" : "rgba(255,255,255,.08)", margin: "3px 0" }} />}
                  </div>
                  {/* label + time */}
                  <div style={{ flex: 1, paddingBottom: last ? 10 : 16, marginTop: -2 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: c.text }}>{st.label}</div>
                      {st.time && <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{absTime(st.time)}</div>}
                    </div>
                    <div style={{ fontSize: 12, color: st.state === "pending" ? "rgba(233,238,255,.3)" : "rgba(233,238,255,.55)", marginTop: 2 }}>{st.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Search another */}
          <button onClick={reset} className="ot-press"
                  style={{ gridColumn: isWide ? "1 / -1" : undefined, width: isWide ? "auto" : "100%", justifySelf: isWide ? "start" : undefined, marginTop: 16, background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.12)", color: "rgba(233,238,255,.75)", borderRadius: 13, padding: isWide ? "12px 22px" : 14, fontSize: 14, fontWeight: 700, cursor: "pointer", fontFamily: FONT }}>
            ← Track another order
          </button>
        </div>
      )}

      {/* Recent orders (before searching) */}
      {!found && !searched && heldOrders.length > 0 && (
        <div style={{ marginTop: 26 }}>
          <div style={{ fontSize: 11, color: "rgba(233,238,255,.4)", fontWeight: 700, letterSpacing: ".08em", textTransform: "uppercase", marginBottom: 10 }}>Recent orders</div>
          <div style={{ display: "grid", gridTemplateColumns: isWide ? "repeat(auto-fill, minmax(320px, 1fr))" : "minmax(0, 1fr)", gap: 10 }}>
            {heldOrders.slice(0, isWide ? 12 : 5).map(o => {
              const c = STATUS_CONFIG[o.status];
              return (
                <button key={`${o.id}:${o.createdAt || ""}`} onClick={() => pickOrder(o)} className="ot-press ot-card prow"
                        style={{ width: "100%", background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.08)", borderRadius: 14, padding: 10, cursor: "pointer", textAlign: "left", display: "flex", alignItems: "center", gap: 11, fontFamily: FONT }}>
                  <ProductPhoto productId={o.productId} url={o.productPhotoUrl} photo={o.productPhoto} size={44} radius={10} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.3, color: "#fff", overflowWrap: "anywhere" }}>#{o.id} · {o.productName}</div>
                    <div style={{ fontSize: 11.5, color: "rgba(233,238,255,.45)", marginTop: 2 }}>{o.customerName || "—"}{orderShopLabel(o) ? ` · ${orderShopLabel(o)}` : ""}</div>
                  </div>
                  {c && <span style={{ flexShrink: 0, background: c.bg, color: c.color, border: `1px solid ${c.border}`, borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 700 }}>{c.label}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
export default CustomerView;
