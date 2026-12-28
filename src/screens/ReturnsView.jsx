// ReturnsView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { useKept } from "../components/sky/wayBack.js";
import { useState, useMemo, useCallback, useDeferredValue } from "react";
import { ref, push, get } from "firebase/database";
import { database } from "../firebase";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { categorize } from "../utils/productCategory";
import { SizeTag } from "../components/SizeTag";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { applyMovement } from "../components/stock/applyMovement";
import { currentNetwork } from "../utils/networkStore";
import { hubOfRecord, stockHubIds } from "../utils/sectionRouting";
import { rankOrdersForNumber, parseTypedOrderNumber } from "../utils/orderNumberLookup";
import { isFootwearLine } from "../utils/footwearLine";
import { liveProductOf, HUB_LABELS, DayCollapsible, orderSaleDate, useIsNarrow, getSAPastDateString } from "./shared.jsx";
import { ProductPhoto, STATUS, FONT, resolveProductById, getSADateString, tsMs, useReturnsLog } from "./base.jsx";

// Hubs that hold sellable stock (hubC is a clothing-trial destination, NOT a
// stock location). Used to validate a return's origin hub before any reversal.
const isStockHub = (hub) => stockHubIds(currentNetwork()).includes(hub);

// resolveReturnDestination — where a returned order's stock belongs WHEN no
// recorded disp_ transfer exists to reverse. Mirrors recordDispatchTransfer's
// origin logic (destShop = the shop it shipped to; placedAtHub = the origin hub).
//   • "stay"              — clothing / accessories / perfume (incl. hubC trials):
//                           these never moved as a tracked hub→shop transfer, so a
//                           return has nothing to reverse in the hub ledger (the
//                           shop reconciles its own cell). Processed as success.
//   • "footwear_no_ledger"— a shoe with no disp_ record: the outbound leg was
//                           never ledgered (pre-transfer-era or a failed dispatch),
//                           so firing a reverse would credit a hub that never lost
//                           the unit — a phantom +1 that HIDES a shortage. We surface
//                           it for manual routing instead; historical restock is the
//                           reconciliation pass's job. originHub (when resolvable) is
//                           returned so staff know where the shoe belongs.
function resolveReturnDestination(order, productCategory) {
  // The size-based classifier is authoritative for everything EXCEPT kids sneaker
  // sizes 28–35, which it misreads as waist/Clothing (WAIST_MIN=28) and would wrongly
  // keep a returned kids shoe at the shop. The product's own stored category — pinned
  // to "Footwear" for kids at admin-save, and corrected by the review-categories tool —
  // is trusted ONLY to fix that one misfire: flipping a Clothing classification to
  // Footwear. We deliberately do NOT trust the stored category wholesale, because
  // admins can mint custom top-level categories that must not be blanket-routed as
  // footwear. (Orders don't carry productCategory, so the caller resolves it via
  // order.productId; trusting productType alone is also wrong — accessories/perfume
  // default to productType "sneaker" and would be mis-routed as footwear.)
  let cat = categorize(order.productName, [order.size]).category;
  if (cat === "Clothing" && productCategory === "Footwear") cat = "Footwear";
  const staysAtShop =
    order.productType === "clothing" ||
    cat === "Clothing" || cat === "Accessories" || cat === "Perfume";
  if (staysAtShop) return { mode: "stay", reason: `${String(cat).toLowerCase()}_stays_at_shop` };
  const to = order.placedAtHub || order.hub;
  return { mode: "footwear_no_ledger", originHub: isStockHub(to) ? to : null };
}

// Composite "this exact order was SUCCESSFULLY returned" lookup —
// `${SA-date}::${orderNumber}`. orderNumber is DAILY-SCOPED (it resets each day),
// so a bare all-time set of returned numbers wrongly flags today's freshly-SOLD
// #001 as returned just because some PAST day's #001 was returned. Keying by the
// return's own SA-date (same basis as returnedOrderIdsOnSADate above) and matching
// on the order side via orderSaleDate(o) confines each match to a single day.
// Only rows that actually LEDGERED (ledgered === true — a reversed transfer, an
// idempotent re-tap, or a clothing/accessory "stays at shop" that needs no move)
// mark the card green. A failed reverse (write error) or an unresolved footwear
// return stays actionable so it can be RETRIED — otherwise a silent failure would
// read as "Returned" and could never be re-run (the original PE-negative bug).
function returnedCompositeKeySet(returnsLog) {
  const set = new Set();
  (returnsLog || []).forEach(r => {
    if (!r.orderNumber || !r.timestamp) return;
    if (r.ledgered !== true) return;   // failures / unledgered stay actionable
    const d = new Date(new Date(r.timestamp).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
    set.add(`${d}::${r.orderNumber}`);
  });
  return set;
}

// ─── RETURNS LOG ─────────────────────────────────────────────────────────────
function logReturn(entry) {
  push(ref(database, "returns_log"), entry)
    .catch(err => console.warn("logReturn failed:", err));
}

// Order numbers start again each day, so the day's time goes with it.
const returnKey = (o) => `${o.createdAt || o.readyAt || o.updatedAt}:${o.id}`;

export function ReturnsView({ orders, products = [], onExit }) {
  const [search,      setSearch]      = useKept("ReturnsView.search", "");
  const [expandedId,  setExpandedId]  = useKept("ReturnsView.expandedId", null);
  const [failure,     setFailure]     = useState(null);  // { orderId, kind, message } — a return that did NOT ledger
  const [retFilter,   setRetFilter]   = useKept("ReturnsView.retFilter", "all"); // all | toreturn | returned
  const returnsLog = useReturnsLog();
  const todayDate  = getSADateString();
  // Desktop workspace gate (>=1024px). Mobile keeps the single column.
  const isWide = !useIsNarrow(1024);

  // Ready/Collected orders from the last 3 days (Phase 10). DayCollapsible
  // buckets these into Today / Yesterday / 2 days ago. SA-time slices match
  // the convention used elsewhere in the file (+2h shift before slicing).
  const last3DaysOrders = useMemo(() => {
    const allowed = new Set([todayDate, getSAPastDateString(1), getSAPastDateString(2)]);
    return orders
      .filter(o => {
        if (o.status !== STATUS.READY && o.status !== STATUS.COLLECTED) return false;
        const ts = o.readyAt || o.updatedAt;
        if (!ts) return false;
        const saDate = new Date(new Date(ts).getTime() + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);
        return allowed.has(saDate);
      })
      .sort((a, b) => tsMs(b.readyAt || b.updatedAt) - tsMs(a.readyAt || a.updatedAt));
  }, [orders, todayDate]);

  // Composite `${SA-date}::${orderNumber}` set of already-returned orders. NOT a
  // bare orderNumber set: numbers reset daily, so a bare set flags every later
  // day's same-numbered SALE as "Returned" (the false-positive bug). Matched
  // per-order below via orderSaleDate(order).
  const returnedKeys = useMemo(() => returnedCompositeKeySet(returnsLog), [returnsLog]);

  const listSearch = useDeferredValue(search);   // the letter shows at once, the list follows
  const filtered = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return last3DaysOrders;
    // A number finds the customer orders WITH that number — newest first,
    // open first (utils/orderNumberLookup.js, Junid 26 Nov 2026) — not every
    // key that happens to contain the digits. Anything else searches by name.
    if (parseTypedOrderNumber(q)) return rankOrdersForNumber(last3DaysOrders, q, { nowMs: serverNowMs() });
    return last3DaysOrders.filter(o => String(o.id).toLowerCase() === q || (o.customerName || "").toLowerCase().includes(q));
  }, [last3DaysOrders, listSearch]);

  // R1 (stock-integrity) — a confirmed return MOVES THE LEDGER, not just the log.
  // The dispatch wrote a deterministic disp_ transfer (hub→shop); its id is
  // reconstructible from the order, so we reverse EXACTLY that movement
  // (shop→origin hub, same qty/size) — and ONLY when it exists. Orders whose
  // dispatch never transferred (pre-fix leaks, hubC, legacy) are logged
  // ledgered:false instead of guessing a move that would corrupt a hub cell.
  // returns_log keeps its role as the human report feed, now enriched with
  // productId/qty/ledgered so it can always be audited against the ledger.
  // RETAINED, NOT WIRED (2026-07-29, owner). The Returns list still renders and
  // returns_log still feeds Insights, but no UI calls this: nothing goes back to
  // a hub any more — sneakers never left it, and clothing that reaches the shop
  // stays as shop stock. Kept whole (with resolveReturnDestination, the disp_
  // reversal and logReturn) because "returning to a hub" is a policy that could
  // come back, and re-deriving this reversal logic from scratch — including the
  // date-scoped disp_ id and the negative-tolerant reversal — would be a far
  // bigger job than re-attaching a button. Do not delete as dead code.
  // eslint-disable-next-line no-unused-vars
  const submitReturn = async (order) => {
    const scrub = (s) => s.replace(/[.#$[\]/\s:]/g, "_");
    const dispId = scrub(`disp_${order.id}_${order.createdAt || ""}`);
    const retId  = scrub(`ret_${order.id}_${order.createdAt || ""}`);
    let ledgered = false;
    let ledgerNote = "no_dispatch_transfer";
    let failMsg = null;          // set → surfaced in the UI; card stays actionable
    let failKind = "error";      // "error" (retryable write fail) | "notice" (route by hand)
    try {
      const dispSnap = await get(ref(database, `stock_movements/${dispId}`));
      const disp = dispSnap.val();
      if (disp && disp.type === "transfer_out" && disp.from && disp.to) {
        // PRIMARY — reverse the recorded dispatch EXACTLY (shop→origin hub, same
        // qty/size). The unit demonstrably left the shop, so the shop cell may
        // legitimately pass through negative (allowNegative; the rule now permits
        // a transfer_out leg to go negative, matching sold/return).
        const res = await applyMovement({
          type: "transfer_out",
          productId: disp.productId,
          size: disp.size,            // the size that actually shipped (incl. substitutions)
          qty: disp.qty || 1,
          from: disp.to,              // shop the parcel was sent to…
          to: disp.from,              // …back to the hub the dispatch debited
          actorRole: "warehouse",
          reason: "order return (reverses dispatch)",
          link: { orderId: order.id, reverses: dispId },
          ts: serverNowIso(),
          movementId: retId,
          allowNegative: true,
        });
        if (res?.ok) { ledgered = true; ledgerNote = res.idempotent ? "already_reversed" : "reversed"; }
        else {
          ledgerNote = `reverse_failed:${res?.reason || "unknown"}`;
          failMsg = `Stock NOT returned (${res?.reason || "write failed"}). Not marked returned — tap Confirm again to retry.`;
        }
      } else {
        // FALLBACK — no recorded dispatch transfer to reverse. Resolve intent.
        // Read the product's stored category (orders don't carry it) so kids sneaker
        // sizes 26–35 aren't misread as clothing by the size-based classifier.
        const prod = resolveProductById(order.productId);
        const dest = resolveReturnDestination(order, prod?.category);
        if (dest.mode === "stay") {
          // Clothing / accessory / perfume: never a tracked hub→shop transfer, so
          // there is nothing to reverse in the hub ledger. Processed successfully.
          ledgered = true;
          ledgerNote = `no_transfer_needed:${dest.reason}`;
        } else if (isFootwearLine(prod, order.sentSize ?? order.size)) {
          // ── FOOTWEAR NOW SELLS FROM THE HUB (2026-07-29) ───────────────────
          // Send writes no transfer, so a return has NOTHING to reverse — the
          // stock never left the hub's books. This is the normal, expected path
          // for a shoe that came back, not an error: the pair physically goes
          // to the shelf and the ledger was already correct.
          //
          // This branch REPLACES the old "no dispatch to reverse — restock by
          // hand via Lightspeed" warning, which would now fire on every single
          // returned sneaker and train staff to ignore it.
          ledgered = true;
          ledgerNote = "footwear_no_transfer_to_reverse";
        } else {
          // Non-footwear with no disp_ record — do NOT fire a phantom hub credit
          // (would hide a shortage). Surface it for manual routing; the recon pass
          // restocks the backlog honestly.
          ledgerNote = "no_dispatch_transfer";
          failKind = "notice";
          const where = dest.originHub ? (HUB_LABELS[dest.originHub] || dest.originHub) : "its origin hub";
          failMsg = `No recorded dispatch to reverse. Restock this shoe to ${where} by hand (Lightspeed) — not marked returned.`;
        }
      }
    } catch (err) {
      ledgerNote = `reverse_failed:${String(err?.message || err).slice(0, 60)}`;
      failMsg = `Return error — stock not moved. Not marked returned.`;
    }
    logReturn({
      timestamp:   serverNowIso(),
      date:        todayDate,
      orderNumber: order.id,
      productName: order.productName,
      productId:   order.productId || null,
      qty:         order.qty || 1,
      size:        order.size,
      customerName:order.customerName,
      reason:      null,
      placedAtHub: hubOfRecord(currentNetwork(), order, "hub1"),
      destShop: order.destShop ?? null,
      ledgered,
      ledgerNote,
    });
    if (failMsg) {
      // Keep the card expanded so the operator sees the reason and can act/retry.
      setFailure({ orderId: order.id, kind: failKind, message: failMsg });
    } else {
      setFailure(f => (f && f.orderId === order.id ? null : f));
      setExpandedId(null);
    }
  };

  // Returned-state test + derived lists for the filter chips.
  const isRet = useCallback((o) => returnedKeys.has(`${orderSaleDate(o)}::${o.id}`), [returnedKeys]);
  const returnedCount = useMemo(() => filtered.filter(isRet).length, [filtered, isRet]);
  const toReturnCount = filtered.length - returnedCount;
  const viewList = useMemo(() => retFilter === "returned" ? filtered.filter(isRet)
                 : retFilter === "toreturn" ? filtered.filter(o => !isRet(o))
                 : filtered, [filtered, isRet, retFilter]);

  // Search box (icon + input) — sits in the header on desktop, in the body on mobile.
  const searchEl = (
    <div style={{ position:"relative", width:"100%", maxWidth: isWide ? 300 : 560 }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)", opacity:.4 }}><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/></svg>
      <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search order # or customer…"
        style={{ width:"100%", boxSizing:"border-box", background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.14)", borderRadius:11, color:"#fff", fontSize:13.5, padding:"10px 12px 10px 36px", outline:"none" }}/>
    </div>
  );

  // Filter chips with live counts.
  const filterEl = (
    <div style={{ marginBottom:14 }}>
      <ChipTabs label="Show" value={retFilter} onChange={setRetFilter} items={[{ id:"all", label:"All", count:filtered.length }, { id:"toreturn", label:"To return", count:toReturnCount }, { id:"returned", label:"Returned", count:returnedCount }]} />
    </div>
  );

  const failureEl = failure ? (
    <div role="alert" style={{ marginBottom:16, padding:"11px 14px", borderRadius:12, fontSize:12.5, lineHeight:1.5, display:"flex", gap:10, alignItems:"flex-start",
        background: failure.kind === "notice" ? "rgba(245,158,11,.1)" : "rgba(239,68,68,.1)",
        border: "1px solid " + (failure.kind === "notice" ? "rgba(245,158,11,.35)" : "rgba(239,68,68,.35)"),
        color: failure.kind === "notice" ? "#FBBF24" : "#F87171" }}>
      <span style={{ flex:1 }}><strong>#{failure.orderId}</strong> — {failure.message}</span>
      <span onClick={() => setFailure(null)} style={{ cursor:"pointer", opacity:.7, fontWeight:700 }}>×</span>
    </div>
  ) : null;

  // Purpose-built return card — product photo, order/size/customer, status, and a
  // confirm panel that spells out exactly what the reversal does.
  const returnCard = (order) => {
    const isReturned = isRet(order);
    const isExpanded = expandedId === order.id;
    return (
      <div className={isExpanded ? undefined : "prow"} style={{ background:"rgba(255,255,255,.024)", border: isReturned ? "1px solid rgba(74,222,128,.28)" : isExpanded ? "1px solid rgba(74,127,255,.5)" : "1px solid rgba(255,255,255,.08)", borderRadius:16, overflow:"hidden", transition:"border-color .18s, box-shadow .18s", boxShadow: isExpanded ? "0 12px 24px -6px rgba(74,127,255,.55)" : "none", opacity: isReturned ? .78 : 1 }}>
        <div style={{ display:"flex", alignItems:"center", gap:13, padding:14 }}>
          <ProductPhoto productId={order.productId} product={liveProductOf(products, order.productId)} url={order.productPhotoUrl} photo={order.productPhoto} size={52} radius={11}/>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8 }}>
              <span className="ret-siri" style={{ fontSize:14, fontWeight:800, letterSpacing:".04em", fontVariantNumeric:"tabular-nums" }}>#{order.id}</span>
              <span style={{ fontSize:9.5, fontWeight:700, color:"rgba(233,238,255,.4)", textTransform:"uppercase", letterSpacing:".07em" }}>{order.status === STATUS.COLLECTED ? "Collected" : "Ready"}</span>
            </div>
            <div style={{ fontSize:14, fontWeight:600, color:"#fff", marginTop:3, lineHeight:1.3, overflowWrap:"anywhere" }}>{order.productName}</div>
            <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:6, minWidth:0 }}>
              <span style={{ flexShrink:0, fontSize:11, fontWeight:700, color:"#cfe0ff", background:"rgba(74,127,255,.12)", border:"1px solid rgba(74,127,255,.25)", borderRadius:7, padding:"2px 8px" }}>Size <SizeTag item={order} size={order.size}/></span>
              <span style={{ fontSize:11.5, color:"rgba(233,238,255,.5)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", minWidth:0 }}>{order.customerName || "—"}</span>
            </div>
          </div>
          <div style={{ flexShrink:0 }}>
            {isReturned ? (
              <span style={{ display:"inline-flex", alignItems:"center", gap:5, color:"#4ADE80", fontSize:12, fontWeight:700, background:"rgba(74,222,128,.12)", border:"1px solid rgba(74,222,128,.3)", borderRadius:999, padding:"5px 13px" }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                Returned
              </span>
            ) : (
              // The "Log Return" action is GONE (owner, 2026-07-29): nothing goes
              // back to a hub, so there is nothing to log. Leaving the button
              // while its confirm panel says "nothing to send back" was the worst
              // of both — a control that opens onto a dead end. The row is now
              // read-only history. submitReturn and the whole reversal path stay
              // in the file, deliberately unwired; see the note on submitReturn.
              <span style={{ display:"inline-flex", alignItems:"center", gap:5, color:"rgba(233,238,255,.4)", fontSize:11.5, fontWeight:600, background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.08)", borderRadius:999, padding:"5px 12px", whiteSpace:"nowrap" }}>
                Stock stays put
              </span>
            )}
          </div>
        </div>
        {/* ── RETURN ACTION REMOVED (2026-07-29, owner) ─────────────────────
            Nothing goes back to a hub, so there is nothing to return:
              • SNEAKERS were never transferred to the shop — the stock stayed
                booked at the hub, so a pair coming back has nothing to reverse.
              • CLOTHING that reaches the shop STAYS there as shop stock.
            Both the "Log Return" button and its confirm panel are gone; the row
            is read-only history now.

            THE CODE IS DELIBERATELY RETAINED — submitReturn, the date-scoped
            disp_ reversal, resolveReturnDestination, logReturn and the
            returns_log feed are untouched, and the Returns list still renders.
            See the note on submitReturn. This is a UI change, not a rebuild. */}
      </div>
    );
  };

  // Kept while a letter is typed: only a changed list (or day) draws the cards again.
  const listEl = useMemo(() => (
    <DayCollapsible
      sectionKey="returns"
      items={viewList}
      columns={isWide ? 2 : 1}
      dateOf={(o) => o.readyAt || o.updatedAt}
      // The order's own name, never its place in the list: with the place in it a new order on top renamed and rebuilt every card.
      keyOf={returnKey}
      hold={`${retFilter}|${listSearch}`}
      emptyMessage={
        last3DaysOrders.length === 0
          ? "No orders marked Ready or Collected in the last 3 days."
          : retFilter === "returned" ? "Nothing returned in this window yet."
          : retFilter === "toreturn" ? "Everything in view has been returned."
          : "No orders match your search."
      }
      renderItem={returnCard}
    />
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [viewList, isWide, last3DaysOrders, retFilter, listSearch, expandedId, isRet, products, todayDate]);

  const body = (
    <>
      <style>{`
        .ret-siri{color:var(--sky-navy)}
      `}</style>
      {failureEl}{filterEl}{listEl}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px). Mobile keeps the single column below. ──
  if (isWide) {
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div data-legacy-header="" style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:10 }}>&larr; Exit</button>
          <div style={{ display:"flex", alignItems:"center", gap:10, background:"rgba(74,127,255,.1)", border:"1px solid rgba(74,127,255,.32)", borderRadius:11, padding:"10px 12px" }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#9DBCFF" strokeWidth="2" strokeLinecap="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>
            <div style={{ fontSize:13.5, fontWeight:800, color:"#cfe0ff" }}>Returns</div>
          </div>
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: toReturnCount ? "#9DBCFF" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{toReturnCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>To return</div>
            </div>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color: returnedCount ? "#4ADE80" : "rgba(233,238,255,.5)", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{returnedCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Returned</div>
            </div>
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 18px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)", display:"flex", alignItems:"center", gap:24 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>Returns</div>
              <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>Find a recent sale, then confirm — it reverses the dispatch and restocks the item.</div>
            </div>
            {searchEl}
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"20px 30px 48px" }}>
            <div style={{ maxWidth:1160, margin:"0 auto" }}>
              {body}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      {/* The header above carries Back and the title now; the old "← Exit · TITLE" bar said both again (S161). */}
      <div style={{ padding:"8px var(--id-edge) 24px" }}>
        <div style={{ marginBottom:12 }}>{searchEl}</div>
        <div className="id-quiet id-onsky" style={{ margin:"0 2px 10px" }}>{last3DaysOrders.length} done in the last 3 days</div>
        {body}
      </div>
    </div>
  );
}
export default ReturnsView;
