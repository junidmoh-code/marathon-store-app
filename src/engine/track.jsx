// ─── ENGINE: tracking a customer's order: the lookup, the live read of a typed number, the picker and the timeline ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo } from "react";
import { database } from "../firebase";
import { serverNowMs } from "../utils/serverTime";
import { lookupOrderByNumber, parseTypedOrderNumber, saDayOf, orderWhenLabel, shortCustomerName, trackableOrders, liveKeysForTyped, overlayLiveOrders } from "../utils/orderNumberLookup";
import { readTypedOrder, liveReadForShop } from "../utils/trackingLiveRead";
import {
  STATUS, FONT, STATUS_CONFIG, holdHub2Ready, useIsNarrow, orderShopLabel,
} from "./core";

export function useTrackEngine({ orders, shop = null, onExit }) {/*@lift useTrackEngine*/
  const [orderId, setOrderId] = useState("");
  const [found, setFound] = useState(null);
  const [searched, setSearched] = useState(false);
  // More than one OPEN order with the typed number (orderNumberLookup.js):
  // a short picker, staff tap the right one. null = no picker.
  const [picks, setPicks] = useState(null);
  // The number the picker answers for — not the live input, which may be
  // edited after the search.
  const [pickedNumber, setPickedNumber] = useState("");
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
  };/*@end useTrackEngine*/
  return {
    orderId, setOrderId, found, setFound, searched, setSearched, picks, setPicks, pickedNumber, setPickedNumber, isWide, revealClock, setRevealClock,
    liveRead, setLiveRead, checking, setChecking, searchSeq, liveReadRef, ordersRef, heldOrders, runLookup, doSearch, pickOrder, reset, foundEarlier,
    foundReplaced, earlierMark, livePick, pickerList, cfg, steps, STEP_C, shopLabel, STATUS_MSG,
  };
}
