// WarehouseView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { useKept } from "../components/sky/wayBack.js";
import { useOpenAtTop } from "../components/sky/openAtTop.js";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { ref, update, get, query, orderByChild, equalTo } from "firebase/database";
import { database, auth } from "../firebase";
import { stockCellPath } from "../utils/sizeKey";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { useMirroredPath } from "../offline/useMirroredPath";
import { useHeldValue } from "../utils/useHeldValue.js";
import { useOrdersGap } from "../offline/useOrdersGap.js";
import { applyOrdersGap } from "../offline/ordersGap.js";
import { useNewestOrdersWindow } from "../offline/newestOrdersWindow.js";
import { usePaneShown } from "../components/shared/KeepAlivePanes.jsx";
import { useStableList } from "../components/shared/useStableList";
import { StableRow, NewRowsBar } from "../components/shared/StableRow.jsx";
import { runPerCell } from "../utils/perCellParallel";
import { stockSizeKey } from "../utils/sizeKey";
import { subscribeLiveQuery, childQueryKey } from "../utils/sharedLiveRead";
import { setUpdateBusy } from "../update/updateChecker";
import { usePermissions } from "../components/PermissionsContext";
import { formatSize } from "../utils/sizeLabel";
import { SizeTag } from "../components/SizeTag";
import { kidsBothLabel } from "../utils/kidsSizeChart";
// COUNT-INTEGRITY (owner spec 2026-08-12) — the display SLOT: which size is on
// which shop's floor, informational only, read by the hub count as "1 on
// display at Marathon PE". Slot writes are one-liners on the existing display
// flows; they move no stock. Beside it, TEMPORARY like the count card: the
// Shipment Release surface for the central→hub held-credit lane — the card and
// route render nothing once STOCK_HOLD_ENABLED is off.
import { setDisplaySlot } from "../components/stock/displaySlots";
// Stock Audit — the daily shelf-walk lists (Out of Stock / Not Selling). Both
// are precomputed once a day inside refillHealthScan; the screen reads one
// small node per store and nothing else.
import { WebOrderBanner } from "../components/online/WebOrderBadge.jsx";
import { hubQueueDay } from "../utils/onlineOrders.js";
import { compareHubQueue, leadsInToday } from "../utils/hubQueueOrder.js";
import Hub3PullTab from "../components/stock/Hub3PullTab";
import { allowPageZoom } from "../pageZoom.js";
import { countByDest } from "../components/stock/hub3PullCore";
import PineDesignerTab from "../components/stock/PineDesignerTab";
import { concreteCount } from "../components/stock/pineDesignerCore";
import { orderActionName, stampPatch } from "../device/deviceStamp";
import { countReject, thisDevicePaused } from "../device/rejectCount";
import { PAUSED_MESSAGE } from "../device/deviceRejects";
import { useFocusOrder } from "../push/useFocusOrder";
import { orderCardKey } from "../push/deepLink";
import WarehouseTop, { WAREHOUSE_SKY_CSS } from "../components/sky/WarehouseTop.jsx";
import ChipTabs from "../components/shared/ChipTabs.jsx";
import { displaySendNeedsSize } from "../utils/displaySend";
import { sendFlowInit, sendFlowReduce, sendConfirmCopy, sentBannerCopy } from "../utils/sendConfirm";
import { applyMovement } from "../components/stock/applyMovement";
import { readyPromisedByCell, promisedKey } from "../components/stock/availabilityCore";
import { input as stockInput } from "../components/stock/ui";
import { labelFor } from "../components/stock/locations";
import { useNetwork } from "../utils/useNetwork";
import { listenerRetryDelay } from "../utils/listenerRetry";
import { currentNetwork } from "../utils/networkStore";
import { listLocations as registryListLocations } from "../utils/networkRegistry";
import { divisionSendShop } from "../components/stock/displayDivisions";
import { useMySections } from "../utils/useMySections";
import { fallbackHub, hubOfRecord, stockHubIds, crHubIds, warehouseHubGroups, hubAllowedForViewer, shopsOfHub, orderIsAtHub, hubOrderField, dispatchHoldMs, storedHubVerdict, warehouseTabKeys } from "../utils/sectionRouting";
import { useStockCells, useDisplayRowsState, usePathState } from "../components/stock/useStock";
import { withIndexedRequests } from "../components/stock/displayRequestCore";
import { useAllOpenDisplayIndex, readOpenIndexSoon } from "../components/stock/displayOpenIndexStore";
import { displaySaleEntryPath } from "../components/stock/displaySellCore";
import { displaySlotStoreFor, depletedTaskRevivable } from "../components/stock/displayPairCore";
import { sendDisplayRow, closeDisplayRow } from "../components/stock/displayRowStore";
import { hasOpenDisplayRequest, otherOpenDisplayRequests, requestStoreFor, openRowsFor, displayRowHubs, displayRequestBadge, awaitsDisplaySale, isDivisionDisplayRequest } from "../components/stock/displayRowCore";
import { recordDivisionSend, clearDivisionSend } from "../components/stock/displaySentStore";
import { printDispatchLabel, SEND_PRINTS_LABEL } from "../components/stock/printDispatch";
import { withoutUndefined } from "../utils/withoutUndefined";
import LaybyTab, { LaybyExceptionsBanner, PullCard } from "../components/layby/LaybyTab";
import { useLaybys, useLaybyPulls } from "../components/layby/useLayby";
import { dispatchSkipsStock } from "../utils/dispatchStockPolicy";
import { storageHubOf, LAYBY_STATUS, laybyQueueRow } from "../components/layby/contract";
import { holdReleaseUpdate } from "../components/stock/onHoldRefill";
import { crMovementId, crLineCreatedAt, mergeActiveCRBatches, pendingUnits } from "../components/stock/crQueueGrouping";
import { sizeRank as hubSizeRankOf } from "../components/stock/hubSizeRank";
// The cross-app footwear gate. MIRRORED in marathon-pos-app/src/shared/footwearLine.js —
// if the two ever disagree, stock is deducted in one app and never credited in the other.
import { isFootwearLine, productIsFootwear } from "../utils/footwearLine";
// May a customer-order dispatch drive the source hub negative? Allow-list, keyed
// on the CATALOGUE — see utils/dispatchNegativeGate.js for why neither the order's
// nor the catalogue's `productType` can be the key.
import { dispatchAllowsNegative } from "../utils/dispatchNegativeGate";
import { sendWhatsAppTemplate, liveProductOf, productPhotos, GalleryLightbox, sourceDisplaySize, BLUE_L, STATUS_CONFIG, usePersistedTab, HUB_LABELS, SHOP_LABELS, getProductHubs, logInsight, DayCollapsible, useIsNarrow } from "./shared.jsx";
import { ProductPhoto, STATUS, FONT, BG, CARD, RADIUS, useAuthReady, resolveProductById, tsMs } from "./base.jsx";

// ─── SIZE RANGE + SUBSTITUTE HELPERS ──────────────────────────────────────────
// Canonical numeric range used to decide whether a ±1 substitute is in bounds.
// Matches the spread of SNEAKER_SIZES / SIZES_FOOTWEAR ([3..13] since
// 2026-08-08); kept here so the Warehouse picker doesn't have to import it.
const SIZE_MIN = 3;
const SIZE_MAX = 13;   // run extended to 12/13 (2026-08-08) — substitutes may now offer them

// Given a requested size string, returns { below, above } as size strings
// representing one FULL size down / up (delta ±1.0). Either side is null when
// out of [SIZE_MIN, SIZE_MAX] range. Half-size in → half-size out:
//   "5"   → { below: "4",   above: "6" }
//   "5.5" → { below: "4.5", above: "6.5" }
//   "3"   → { below: null,  above: "4" }
//   "11"  → { below: "10",  above: null }
function subSizeOptions(requestedSize) {
  const n = Number(requestedSize);
  if (!isFinite(n)) return { below: null, above: null };
  const fmt = v => (v % 1 === 0 ? String(v) : v.toFixed(1));
  const lo = n - 1;
  const hi = n + 1;
  return {
    below: lo >= SIZE_MIN ? fmt(lo) : null,
    above: hi <= SIZE_MAX ? fmt(hi) : null,
  };
}
// Sections: CR_HUB_BY_UNIVERSE is now only Marathon PE's / Trophy's answer (the
// literal they have always had). Every other shop asks the network registry
// (utils/sectionRouting.js), and the hubs that carry the CR tab are read from
// it too: every hub that is not sneakers-only — Hub 2, Hub 3, the Concrete
// Stockroom.
const crHubsNow = () => crHubIds(currentNetwork());

// ─── ONE HUB'S ORDERS (Junid, 26 Nov 2026) ───────────────────────────────────
// The hub Orders card used to read the WHOLE /orders node (4.4 MB on 26 Nov).
// It now asks for the selected hub's orders only — orderByChild(hub field)
// .equalTo(hub), indexed in the live rules — and a device with the offline
// mirror filters its local copy the same way (orderIsAtHub), downloading nothing.
// Measured 26 Nov: Hub 1 805 KB, Hub 2 3,110 KB (its clothing refill lines),
// Hub 3 488 KB, against 4,402 KB for the whole node.
export function useHubOrders(hub, network) {
  const authReady = useAuthReady() && !!hub;
  const mirrored = useMirroredPath("orders", authReady);
  const live = mirrored.verdict === "fallback";
  // Same gap reader as useOrders (offline/ordersGap.js, S46): the queue shows
  // an order the moment it is placed, not when the copy has caught up.
  const ordersGap = useOrdersGap(!live && mirrored.settled && authReady, null);
  // Live newest-orders window over the copy (offline/newestOrdersWindow.js, S118):
  // a new order shows the moment it is written, whatever the mirror or socket is doing.
  const windowRows = useNewestOrdersWindow(!live && mirrored.settled && authReady);
  const [hubRetryTick, setHubRetryTick] = useState(0);
  const hubRetryTries = useRef(0);
  const field = hub ? hubOrderField(network, hub) : null;
  const shape = useCallback((data) => Object.assign(
    Object.values(data || {}).filter((o) => o?.status !== "cancelled")
      .filter((o) => o && typeof o === "object" && !Array.isArray(o))
      .filter((o) => orderIsAtHub(network, o, hub))
      .sort((a, b) => tsMs(b?.createdAt) - tsMs(a?.createdAt)),
    { settled: true, scope: hub },
  ), [network, hub]);
  // The queue this device still holds live is on the first drawing, not one render later.
  const held = useHeldValue();
  const [orders, setOrders] = useState(() => held.first({ key: field ? childQueryKey("orders", field, hub) : null, on: authReady && !!field, live, mirrored: null },
    shape, Object.assign([], { settled: false, scope: hub })));

  useEffect(() => {
    if (live || !mirrored.settled || !hub) return;
    // Window first, gap last: the window never carries a delete, so a removal the
    // gap has read must win over a window row the retry is still holding.
    setOrders(shape(applyOrdersGap(applyOrdersGap(mirrored.value, windowRows), ordersGap)));
  }, [live, mirrored.settled, mirrored.value, ordersGap, windowRows, hub, shape]);

  useEffect(() => {
    if (!authReady || !live || !field) return undefined;
    const readRef = query(ref(database, "orders"), orderByChild(field), equalTo(hub));
    let retryTimer = null;
    held.check(childQueryKey("orders", field, hub), () => setOrders(Object.assign([], { settled: false, scope: hub })));
    const unsub = subscribeLiveQuery(childQueryKey("orders", field, hub), () => readRef,
      (snap) => { hubRetryTries.current = 0; if (!held.drawn(snap)) setOrders(shape(snap.val())); },
      (err) => {
        console.warn(`Firebase read error on /orders (${field}=${hub}):`, err);
        setOrders((prev) => (prev.scope === hub ? Object.assign(prev.slice(), { settled: prev.settled === true, error: true, scope: hub }) : Object.assign([], { settled: false, error: true, scope: hub })));
        // A cancelled listener is never re-opened by the SDK: open it again on
        // the backoff, the rows above stay on screen meanwhile.
        const delay = listenerRetryDelay(hubRetryTries.current);
        hubRetryTries.current += 1;
        retryTimer = setTimeout(() => setHubRetryTick((n) => n + 1), delay);
      });
    return () => { if (retryTimer) clearTimeout(retryTimer); unsub(); };
  }, [authReady, live, field, hub, shape, hubRetryTick]);

  const pending = useMemo(() => Object.assign([], { settled: false, scope: hub }), [hub]);
  return orders.scope === hub ? orders : pending;
}

// Patch a single order. Used by WarehouseView and DisplayView.
// Writes only the changed fields directly to /orders/{id} — no array
// replacement, no race with concurrent writes to other orders.
// Every action carries the device stamp — who, on which device, when — under
// orders/{id}/stamps, one key per action (src/device/deviceStamp.js).
function updateOrder(id, patch) {
  // Undefined values dropped first: update() throws on them synchronously,
  // which escaped as a red banner (Junid 26 Nov 2026). A real failure is
  // logged, never thrown at the person who tapped.
  try {
    return update(ref(database, `orders/${id}`), withoutUndefined(stampPatch(patch, orderActionName(patch)))).catch((err) => {
      console.warn(`Firebase updateOrder(${id}) failed:`, err);
    });
  } catch (err) {
    console.warn(`Firebase updateOrder(${id}) refused:`, err?.message || err);
    return Promise.resolve();
  }
}

// ── CR (Clothing Refill / "Shop Refill") fulfilment = a REAL hub→store transfer ──
// A shop's CR request is fulfilled per-size by the warehouse. Each fulfilled size
// moves stock hub→store through the single writer, on its OWN reason so it stays
// separable from the Clothing-SOLD replenishment ledger (which tallyRefills nets
// under CLOTHING_REFILL_REASON). Negative-guarded — applyMovement refuses to drive
// the hub cell below zero (returns insufficient_stock instead).
const CLOTHING_CR_REASON      = "clothing_cr";
const CLOTHING_CR_UNDO_REASON = "clothing_cr_undo";
// ── Uncounted send (the warehouse override) ───────────────────────────────────
// The clothing buffer is scattered/uncounted: an item can be physically at the hub
// yet have a 0 (or missing) /stock cell there, so the normal transfer_out is blocked
// ("no stock"). The override lets a warehouse/admin add the requested units DIRECTLY
// into the destination shop with NO source deduction — a `received` movement, whose
// only cell effect is +to (see applyMovement.cellDeltas). Use ONLY when the goods are
// physically present but uncounted; if the DB actually holds them elsewhere (Trophy/
// Central) this creates a reconcilable overcount, so every such move is stamped
// CLOTHING_CR_UNCOUNTED_REASON in the ledger to be found/reconciled later.
const CLOTHING_CR_UNCOUNTED_REASON      = "clothing_cr_uncounted";
const CLOTHING_CR_UNCOUNTED_UNDO_REASON = "clothing_cr_uncounted_undo";

// IDEMPOTENCY: both directions are keyed on the order line + its CREATION DATE +
// fulfil GENERATION (clothingRefillGen, bumped by each undo). Within one
// (order,date,gen): a re-tapped Send, a flag-write that failed after the
// transfer landed, or two devices racing the batch all collapse into ONE ledger
// movement — while a later undo→re-fulfil cycle (next gen) moves stock again as
// it should. crMovementId itself lives in crQueueGrouping.js (imported above)
// so the grouping test pins the REAL id builder; the createdAt each call must
// thread in is the LINE's own request date — crLineCreatedAt — because a
// product-grouped card holds lines from several requests (see that module).

async function fireCRRefill({ store, productId, size, qty, from, actorRole, orderId, createdAt, gen = 0 }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from, to: store,
    reason: CLOTHING_CR_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cr", orderId, createdAt, gen),
  });
}

// Reverse ONE fulfilled CR size: store→hub, netted against the forward move.
async function reverseCRRefill({ store, productId, size, qty, hub, orderId, createdAt, gen = 0, actorRole }) {
  return applyMovement({
    type: "transfer_out",
    productId, size, qty,
    from: store, to: hub,
    reason: CLOTHING_CR_UNDO_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("crundo", orderId, createdAt, gen),
  });
}

// Uncounted send: add the requested units straight into the destination shop, NO
// source deduction (type "received" → +to only). Idempotent on the same line/date/gen.
async function fireCRUncounted({ store, productId, size, qty, actorRole, orderId, createdAt, gen = 0 }) {
  return applyMovement({
    type: "received",
    productId, size, qty,
    to: store,
    reason: CLOTHING_CR_UNCOUNTED_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cruncounted", orderId, createdAt, gen),
  });
}

// Reverse an uncounted send: it was created from nothing, so undo destroys it — a
// NEGATIVE adjustment on the shop cell (−from). Rules gate `adjustment` to admin, so
// undoing an uncounted send needs an admin (warehouse can send, only admin can undo).
async function reverseCRUncounted({ store, productId, size, qty, orderId, createdAt, gen = 0, actorRole }) {
  return applyMovement({
    type: "adjustment",
    productId, size, qty,
    from: store,
    reason: CLOTHING_CR_UNCOUNTED_UNDO_REASON,
    actorRole: actorRole || null,
    link: { orderId, refillId: `cr_${store}_${productId}` },
    movementId: crMovementId("cruncountedundo", orderId, createdAt, gen),
  });
}

// Run ONE CR movement leg, normalising a thrown error or a void return into a
// { ok:false, reason } result so callers can branch uniformly.
// The order writes a Shop Refill send used to fire and forget (the reject, the
// retry plan) are now awaited, so the card's reload hold covers them — but for
// at most 8 s: offline, the write waits in the local queue and must not wedge
// the card (CodeRabbit, #1122). updateOrder never throws.
const ORDER_SETTLE_MS = 8000;
function settleOrderWrite(p) {
  let t;
  return Promise.race([Promise.resolve(p), new Promise((r) => { t = setTimeout(r, ORDER_SETTLE_MS); })]).finally(() => clearTimeout(t));
}

async function runCRLeg(fn) {
  try { return (await fn()) || { ok: false, reason: "transfer failed" }; }
  catch { return { ok: false, reason: "network error" }; }
}

// Compact relative-time label for a card ("just now", "3h ago", "2d ago").
export function relativeTimeFromIso(iso) {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const mins = Math.floor((serverNowMs() - then) / 60000);
  if (mins < 1)  return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24)  return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

// ─── ORDER NUMBER COUNTER ─────────────────────────────────────────────────────
// Cycles 001 → 999 → 001, resets at SA midnight. Uses a Firebase transaction so
// two devices placing orders at the same time get unique numbers.
//
// The day key MUST NOT come from the device clock. /orderCounter and
// /refillCounter are single shared nodes, and the transactions below reset the
// counter to 1 whenever the stored day != the day key the caller computed. So a
// device that disagrees about the calendar date — wrong timezone OR wrong clock —
// resets the sequence for EVERYONE, re-issuing 001, 002 … Because orders are
// keyed by their number (/orders/001), a re-issued number silently OVERWRITES
// the earlier order. On 2026-07-17 this reset the counter 4 times and destroyed
// 47 orders before the numbers were pinned to server time (PR #236).
// getTodayKey / getNextOrderNumber MOVED to src/utils/orderCounter.js
// (2026-09-08), byte-identical, because the wall-walk "Request Display" raises
// an ordinary display-partner request from the Stock section and needs the same
// number space. Imported at the top of this file; nothing about the rule
// changed, and a second copy of it is exactly what the note above warns about.

// ─── SHOP-REFILL NUMBER COUNTER ───────────────────────────────────────────────
// Clothing "Shop Refill" requests get their OWN daily counter, kept completely
// separate from the sneaker orderCounter above. This is why:
//   • The sneaker sequence (001–999) is what shows on the customer TV and gets
//     written on shoeboxes — one shoe = one number. A busy day of clothing
//     refills must NOT eat into (or fragment) that sequence.
//   • Refill numbers are prefixed "R" (R001, R002 …) so a refill node key
//     (/orders/R001-1) can never collide with a sneaker node key (/orders/001),
//     and the two live in independent number spaces.
// ONE R-number is drawn per refill CART (not per line — see placeRefillRequests),
// so a 30-size refill burns exactly one refill number, never 30. Daily reset +
// 001–999 cycle mirror the sneaker counter (refills are ephemeral too, and
// /orders is daily-scoped by design). The per-line node keys are R{n}-{i}.
// getNextRefillNumber now lives beside getNextOrderNumber in
// utils/orderCounter.js (same transaction, unchanged for Marathon PE / Trophy:
// /refillCounter, "R001"). A shop with its own number prefix draws from its own
// counter and gets "RP001" — see utils/orderNumbering.js.

// ─── HUB 2 DISPATCH HOLD ──────────────────────────────────────────────────────
// Hub 2 fulfils shop orders that physically TRAVEL to the shop, so telling the
// customer the instant the warehouse taps Sent pulls them in before the parcel
// lands. For Hub 2 "Ready" only, the customer-facing reveal (TV board + voice +
// WhatsApp) is held this long after Sent; the warehouse side is unaffected (the
// order is READY immediately, still POS-collectable). OOS / Tomorrow are never
// held. The reveal instant is written once as notifyReadyAt (single source of
// truth the TV gates on and the server sweep sends the WhatsApp at), so this
// constant lives in exactly one place. Change here to retune (no other edits).
const HUB2_DISPATCH_HOLD_MS = 6 * 60 * 1000;
// Hubs whose parcels physically travel to the shop → hold the customer reveal.
// The server sweep is hub-agnostic (it keys off notifyReadyAt), so this set is
// the ONLY place that decides which hubs are held.
// Sections: the per-hub answer lives in utils/sectionRouting.js (dispatchHoldMs)
// — Hub 2 and, since 9 Nov 2026, Hub 3. The constant's value is shared by both.
const HELD_DISPATCH_HUBS = { has: (hub) => dispatchHoldMs(hub) > 0 };

// Per-queue nav glyphs for the desktop workspace rail (mirrors the mobile tab
// strip icons). Keyed by the same tab keys used in tabDefs.
const WH_TAB_ICON = {
  queue:    <><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></>,
  clothing: <path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/>,
  refills:  <><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></>,
  layby:    <path d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-14L4 7m8 4v10m0-10L4 7v10l8 4"/>,
};
// ONE REJECT BUTTON (Junid, 26 Nov 2026): when Central has none, this button
// used to read "Out of stock" right beside the card's own "Out of stock" — two
// buttons for one action. The card's button is the one (it runs the same
// updateStatus out-of-stock path; the website chain move and single-piece
// write-down follow from that status on the poller). So in that case this slot
// shows nothing (hideWhenOOS); with Central holding the size it is
// "Schedule for Tomorrow".

const SEND_CONFIRM_MS = 15000;
export function WarehouseView({ products = [], onExit }) {
  // S124: pinch-zoom (incl. product pictures) works here only; leaving puts the lock back at 1x.
  useEffect(() => allowPageZoom(), []);
  const [mainTab, setMainTab] = usePersistedTab("warehouse", "queue");
  // The display ROW LEDGER (/settings/displayRows). The send closes whatever is
  // open for that wall in the same write that opens the new row, so it needs to
  // know what IS open — and it must read it from a live subscription rather
  // than a fetch at tap time, because a fetch at tap time is a read the
  // operator waits on with a shoe in their hand. Subscribed only while the
  // Refills tab is the one on screen.
  //
  // ITS READINESS IS LOAD-BEARING, not decoration. An unanswered subscription
  // and an empty ledger are the same null, so a Send confirmed before the node
  // has answered would close NOTHING and open a second row beside the one
  // already there — manufacturing the exact duplicate the ledger exists to
  // surface. The send refuses until it has actually been read.
  // (Spec-conformance review.)
  const displayRowsState = useDisplayRowsState(mainTab === "refills");
  const displayRows = displayRowsState.value;
  const [filter, setFilter] = useKept("WarehouseView.filter", "incoming");
  const [onHoldExpanded, setOnHoldExpanded] = useKept("WarehouseView.onHoldExpanded", false);
  // THE HUB THIS DEVICE WORKS AS is whatever localStorage.warehouseHub says —
  // staff pick it, and a push deep link can write it. It is only HONOURED when
  // it is a hub this viewer's sections allow: anything else (the other
  // section's hub, a stale or made-up id) reads as "no hub picked" and the
  // picker below, which only offers allowed hubs, is shown instead.
  const { canSee: canSeeHub, registry: whNet } = useMySections();
  const [storedHub, setSelectedHub] = useState(() => localStorage.getItem("warehouseHub") || null);
useOpenAtTop(storedHub);
  const selectedHub = hubAllowedForViewer(whNet, canSeeHub, storedHub) ? storedHub : null;
  // This hub's orders only (useHubOrders) — the app-wide whole-node read is
  // switched off while this card is open (Junid 26 Nov 2026).
  const liveOrders = useHubOrders(selectedHub, whNet);
  const openDisplayIndex = useAllOpenDisplayIndex(whNet);   // S68: other hubs' open display requests, for the guards
  // Orders this device has just sent, shown as sent at once while the write
  // runs (markSentAndPrint). An entry stops applying the moment the live
  // record has left Incoming, or if it is a different order (number reused).
  const [optimisticSent, setOptimisticSent] = useState({});
  // The newest live list, for the send's confirmation timer (no re-render).
  const liveOrdersRef = useRef(liveOrders);
  liveOrdersRef.current = liveOrders;
  // One send per order at a time: a double tap must not write Ready, the
  // insight row and the WhatsApp twice (the ledger itself is idempotent).
  const sendingRef = useRef(new Set());
  const orders = useMemo(() => {
    const keys = Object.keys(optimisticSent);
    if (!keys.length) return liveOrders;
    return Object.assign((liveOrders || []).map((o) => {
      const p = optimisticSent[o?.id];
      return p && p.createdAt === (o.createdAt ?? null) && (o.status === STATUS.INCOMING || o.status === STATUS.COMING_TOMORROW) ? { ...o, ...p.patch } : o;
    }), { settled: liveOrders?.settled, scope: liveOrders?.scope, error: liveOrders?.error });
  }, [liveOrders, optimisticSent]);
  // S68: this hub's orders plus every open display request elsewhere — guards only.
  const guardOrders = useMemo(() => withIndexedRequests(orders, openDisplayIndex), [orders, openDisplayIndex]);
  // Drop entries the live list has caught up with.
  useEffect(() => {
    const keys = Object.keys(optimisticSent);
    if (!keys.length) return;
    // Only when the live record has LEFT Incoming, or the number now belongs to
    // another order. A missing row is a scope or hub switch mid-write, not an
    // answer (architect review of #1002).
    const stale = keys.filter((k) => { const o = (liveOrders || []).find((x) => x?.id === k); return !!o && ((o.status !== STATUS.INCOMING && o.status !== STATUS.COMING_TOMORROW) || (o.createdAt ?? null) !== optimisticSent[k].createdAt); });
    if (stale.length) setOptimisticSent((m) => { const n = { ...m }; for (const k of stale) delete n[k]; return n; });
  }, [liveOrders, optimisticSent]);
  // …AND A HUB THAT IS NOT ALLOWED DOES NOT STAY ON THE DEVICE. Not honouring
  // it was enough to keep the screen right, but the id sat in localStorage for
  // good — a Section 2 device went on carrying "hub3" from a mis-tapped link.
  // Dropped once /network has answered — a failed read is not an answer, so it
  // waits (never on the built-in registry alone:
  // a hub that exists only in the live node would otherwise be thrown away on
  // every cold start). An account whose sections have not loaded yet reads as
  // "both", so nothing is dropped early on that side either.
  const { settled: whNetSettled, error: whNetError } = useNetwork();
  const storedHubFate = storedHubVerdict(whNet, canSeeHub, storedHub, whNetSettled && !whNetError);
  useEffect(() => {
    if (storedHubFate !== "drop") return;
    localStorage.removeItem("warehouseHub");
    setSelectedHub(null);
  }, [storedHubFate]);
  // Phase 12C/14B: clamp mainTab when the user switches hubs and the previously
  // selected tab no longer exists for the new hub (CR Orders on the CR hubs,
  // hub2+hub3). Fall back to Order Queue. NOTE: must come AFTER selectedHub's
  // declaration — placing this useEffect before it triggers a TDZ
  // ReferenceError on the dependency array evaluation at render time.
  useEffect(() => {
    // The Restock Status tab was removed from the warehouse — Source owns
    // restock now. Clamp any persisted "restock" selection back to the queue.
    if (mainTab === "restock") setMainTab("queue");
    // CR Orders exists on every CR hub (hub2 + hub3, from CR_HUBS); clamp the rest.
    if (!crHubsNow().includes(selectedHub) && mainTab === "clothing") setMainTab("queue");
    // Trial: hubC has only the Order Queue tab — clamp anything else back.
    if (selectedHub === "hubC" && mainTab !== "queue") setMainTab("queue");
    // The "Marathon" tab (Hub 1 / Hub 2 asks) is Hub 3's alone.
    if (selectedHub !== "hub3" && mainTab === "marathon") setMainTab("queue");
    // Phase 15: the Depleted tab was removed from the warehouse (moved to the
    // home-page tile). Clamp any persisted "depleted" selection back to the
    // queue so returning users don't land on a now-nonexistent blank tab.
    if (mainTab === "depleted") setMainTab("queue");
  }, [selectedHub, mainTab]);
  // Phase 14B: hub3 filters by placedAtHub (the source of truth for the Pine
  // universe); hub1/hub2 still use the legacy order.hub field for back-compat.
  // Trial: hubC (customer clothing) also filters by placedAtHub.
  // Sections: the same split, asked of the registry (utils/sectionRouting.js) —
  // Hub 1 / Hub 2 by the legacy field, every other hub (Hub 3, the Concrete
  // Stockroom, hubC) by placedAtHub. A hub-less order defaults to Hub 1 only
  // when it is Marathon PE's / Trophy's, or names no shop at all.
  const orderInHub = (o, h) => orderIsAtHub(whNet, o, h);

  const selectHub = (hub) => {
    // The picker only offers allowed hubs; this is the same check at the write,
    // so nothing outside the viewer's sections is ever persisted from here.
    if (!hubAllowedForViewer(whNet, canSeeHub, hub)) return;
    localStorage.setItem("warehouseHub", hub);
    setSelectedHub(hub);
  };

  // ── Hooks hoisted before the conditional return ────────────────────────
  // Every useState/useMemo/useEffect must run in the same order on every
  // render. With these declared after the (!selectedHub) early return,
  // toggling between the landing screen and a hub-active view misaligns
  // React's internal hook indices — post-return state (refills, clothing
  // batches, 30s ticker, pickerOpenId) leaked between hubs and a hard
  // refresh was the only way to realign them. dueRefills short-circuits
  // when selectedHub is null so the landing-screen pass is harmless.
  const [pickerOpenId, setPickerOpenId] = useState(null);
  // HUB 3 "Marathon" tab badge (Junid, 5 Dec 2026): the small mirror of open
  // Hub 1 / Hub 2 → Hub 3 sneaker asks, read only while Hub 3 is selected.
  const hub3PullOpen = usePathState("refill_engine/hub3Pull/open", selectedHub === "hub3").value;
  // HUB 1 / HUB 2 "Concrete" tab badge (Pine designer move, Junid 5 Dec 2026):
  // the small mirror of open old-designer rows to Hub 3, read only at those hubs.
  const pineDesignerOpen = usePathState("refill_engine/pineDesigner/open", selectedHub === "hub1" || selectedHub === "hub2").value;
  // ── Display-send confirm flow (owner fix 2026-08-06) ─────────────────────
  // One machine per order card (src/utils/sendConfirm.js): Send → size prompt
  // → large-type confirm → commit. NOTHING commits from a size tap. The banner
  // shows what was just sent for a few seconds after the card leaves.
  // Keyed by id+createdAt, NEVER bare order.id: the order counter resets daily
  // and reuses the same /orders/{id} path (the 2026-07-17 counter incident), so
  // a flow left sitting at the confirm step overnight must not attach itself to
  // the NEXT day's unrelated order at the same id — that would resurrect the
  // exact mis-tap-commits defect this machine removes.
  const [sendFlows, setSendFlows] = useState({});          // { `${id}::${createdAt}`: flowState }
  const [sentBanner, setSentBanner] = useState(null);      // { text, until }
  const sendFlowKey = (order) => `${order.id}::${order.createdAt ?? ""}`;
  const sendFlowDispatch = (order, action) => {
    const k = sendFlowKey(order);
    setSendFlows((m) => ({ ...m, [k]: sendFlowReduce(m[k] || sendFlowInit(), action) }));
  };
  useEffect(() => {
    if (!sentBanner) return;
    const t = setTimeout(() => setSentBanner(null), Math.max(0, sentBanner.until - Date.now()));
    return () => clearTimeout(t);
  }, [sentBanner]);
  // Which Ready-tab row's ⋮ action menu is open (one at a time). A dispatched
  // order lives in the Ready tab — there is no separate "Sent" tab.
  const [menuOpenId, setMenuOpenId] = useState(null);
  // A push notification tapped for ONE order leaves a marker naming it; this
  // scrolls that card into view and rings it (src/push/useFocusOrder.js).
  // Armed only once a hub is chosen, because before that there is no queue to
  // search and the marker would be spent on the hub picker.
  const focusOrderKey = useFocusOrder(!!selectedHub);
  // Dispatch-label print toast (non-blocking — Send never waits on the printer).
  const [printToast, setPrintToast] = useState(null);
  const showPausedToast = () => {
    setPrintToast({ kind: "err", text: PAUSED_MESSAGE });
    setTimeout(() => setPrintToast(null), 6000);
  };
  const [nowTick, setNowTick] = useState(() => serverNowMs());
  useEffect(() => {
    // Once a minute (was 30 s): every tick re-renders the whole queue, and no
    // reading on it needs finer than a minute (Junid 26 Nov 2026, tablets).
    const id = setInterval(() => setNowTick(serverNowMs()), 60 * 1000);
    return () => clearInterval(id);
  }, []);
  // ── Layby (warehouse side) ───────────────────────────────────────────────
  // Live subscriptions to the shared /laybys + /laybyPulls nodes. Hoisted above
  // the hub-selector early return like every other hook here (Rules of Hooks).
  // Read-only until a hub is picked; LaybyTab/banner filter by selectedHub.
  const laybys = useLaybys();
  const laybyPulls = useLaybyPulls();
  // Which layby sub-queue to open on next mount. The exceptions banner flips this
  // to "exceptions" so a tap jumps straight there; keyed remount applies it.
  const [laybySub, setLaybySub] = useKept("WarehouseView.laybySub", "receiving");
  // A layby request card's product photo, full screen (null = closed).
  const [laybyPhoto, setLaybyPhoto] = useState(null);
  const DISPLAY_REFILL_DELAY_MS = 15 * 60 * 1000;
  const RESOLVED_VISIBLE_MS     = 24 * 60 * 60 * 1000;
  // A Stock Depleted task stays visible (and revivable, below) for a week:
  // its shelf was empty BECAUSE the display pair was the last unit, and the
  // engine's replenishment typically lands in 1-3 days — a 24h window lost
  // the task before the stock arrived, leaving the display slot empty with
  // no surface anywhere (the exact vacancy hole the 2026-08-26 display-pair
  // work closes).
  const DEPLETED_VISIBLE_MS     = 7 * 24 * 60 * 60 * 1000;
  const { dueRefills, completedRefills } = useMemo(() => {
    if (!selectedHub) return { dueRefills: [], completedRefills: [] };
    const due = [];
    const completed = [];
    const resolvedAtMs = (o) => {
      const iso = o.displayRefilledAt || o.displayRefillStockDepletedAt;
      return iso ? new Date(iso).getTime() : 0;
    };
    (orders || []).forEach(o => {
      if (!o.requestDisplayPartner) return;
      if (!o.displayRefillScheduledAt) return;
      if (o.displayRefillHub !== selectedHub) return;
      if (o.displayRefillStatus) {
        const rAt = resolvedAtMs(o);
        // The 7-day depleted window (and the revival below) is HUB 1 ONLY —
        // the display-pair pull is a hub1 feature and hub2/hub3 keep their
        // 24h behaviour exactly (owner constraint, 2026-08-26).
        const win = o.displayRefillStatus === "stockDepleted" && selectedHub === "hub1"
          ? DEPLETED_VISIBLE_MS : RESOLVED_VISIBLE_MS;
        if (rAt && nowTick - rAt < win) completed.push(o);
      } else {
        const scheduledAt = new Date(o.displayRefillScheduledAt).getTime();
        if (nowTick - scheduledAt >= DISPLAY_REFILL_DELAY_MS) due.push(o);
      }
    });
    due.sort((a, b) =>
      new Date(a.displayRefillScheduledAt).getTime() -
      new Date(b.displayRefillScheduledAt).getTime()
    );
    completed.sort((a, b) => resolvedAtMs(b) - resolvedAtMs(a));
    return { dueRefills: due, completedRefills: completed };
  }, [orders, selectedHub, nowTick]);
  // ── DEPLETED-TASK REVIVAL (2026-08-26) — the empty display slot loop ──────
  // A Stock Depleted task returns to the DUE list the moment the hub can give
  // a unit out again (single-cell probes through the shared resolver — booked
  // minus ready promises, because a pulled pair stays booked until the till
  // sale). No manual step: pull → task (+15 min) → shelf empty → depleted →
  // engine replenishes the cell → the task comes back → Refilled re-sets the
  // slot. A handful of ~250 B reads per tab visit.
  const whProductsById = useMemo(() => {
    const m = {};
    for (const p of products || []) if (p?.id) m[p.id] = p;
    return m;
  }, [products]);
  // nowTick (30s, server-anchored) is both the clock passed in AND a dep:
  // with the 20-minute collection deadline (owner directive 2026-09-01) a
  // promise crossing the boundary must be re-judged on a QUIET tab too, not
  // only when some /orders write fires the listener — the same staleness the
  // assistant view's promiseTick closes for hub1Promised.
  const whPromised = useMemo(
    () => readyPromisedByCell(orders, selectedHub, whProductsById, nowTick),
    [orders, selectedHub, whProductsById, nowTick]
  );
  const depletedCards = useMemo(
    () => selectedHub === "hub1"
      ? completedRefills.filter((o) => o.displayRefillStatus === "stockDepleted")
      : [],
    [completedRefills, selectedHub]
  );
  const depletedIdsKey = depletedCards.map((o) => o.id).sort().join(",");
  // Coarse re-probe tick (5 min): a ready promise consuming the last unit, or
  // fresh stock landing, updates "Stock has arrived" without a tab remount —
  // and without probing on every /orders stream delta.
  const reviveTick = Math.floor(nowTick / (5 * 60 * 1000));
  // Which depleted cards clause 1 will not let back into the due list — see the
  // paragraph inside the probe. Derived here, and reduced to a STABLE STRING
  // KEY for the probe's dep list, because the probe deliberately does not run
  // on every /orders delta (it does single-cell reads) and `orders` as a dep
  // would make it do exactly that.
  const revivalBlockedIds = useMemo(() => {
    const out = {};
    for (const o of depletedCards) {
      const reqStore = requestStoreFor(o);
      if (!o.productId) continue;
      if (hasOpenDisplayRequest(guardOrders, { store: reqStore, division: o.displayDivision, productId: o.productId, exceptId: o.id, network: whNet })) out[o.id] = true;
    }
    return out;
  }, [depletedCards, guardOrders, whNet]);
  const revivalBlockedKey = Object.keys(revivalBlockedIds).sort().join(",");
  const [revivedIds, setRevivedIds] = useState({});
  useEffect(() => {
    if (!depletedIdsKey) { setRevivedIds({}); return undefined; }
    let on = true;
    (async () => {
      const out = {};
      for (const o of depletedCards) {
        const size = o.displayRefillSize || o.sentSize || o.size;
        if (!o.productId || !size) continue;
        // ── CLAUSE 1 REACHES THE REVIVAL TOO ───────────────────────────────
        // A revived card is a display task the warehouse can SEND, so a wall
        // holding one is a wall that has already been asked for. But the card
        // still carries `displayRefillStatus: "stockDepleted"`, which is one of
        // the things isOpenDisplayRequest counts as RESOLVED — so the checkout
        // and wall-walk guards both read this wall as free and let a second
        // request through, and two pairs walk to one wall. The guard is right
        // about a depleted task (it IS resolved); the revival is what re-opens
        // it, so the revival is where the second one has to be refused.
        //
        // Refusing the REVIVAL, not the new request, is deliberate: the newer
        // request is a live intention someone just expressed, and the depleted
        // card is days old by construction. The card stays where it was, as a
        // completed task, and comes back on its own once the newer request is
        // resolved. (Spec-conformance review.)
        if (revivalBlockedIds[o.id]) continue;
        try {
          const snap = await get(ref(database, stockCellPath(selectedHub, o.productId, String(size))));
          const cellQty = snap.val()?.qty ?? 0;
          const promised = whPromised[promisedKey(o.productId, size)] || 0;
          if (depletedTaskRevivable({ cellQty, promised })) out[o.id] = true;
        } catch { /* unreadable cell = not revived; the card stays completed */ }
      }
      if (on) setRevivedIds(out);
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [depletedIdsKey, selectedHub, reviveTick, revivalBlockedKey]);
  // Session-local dismissal: tapping Stock Depleted on a REVIVED card is the
  // operator saying "I looked, there is still nothing to put out" — without
  // this the probe would bounce the card straight back and the button would
  // read as dead. The probe's opinion returns on the next session.
  const [dismissedRevived, setDismissedRevived] = useState({});
  const dueWithRevived = useMemo(() => [
    ...dueRefills,
    // `revivalBlockedIds` again, and not only inside the probe: the probe is
    // async and its result is a snapshot, so a request raised after it last ran
    // would leave an already-revived card sendable until the next tick. The
    // clause-1 answer is synchronous — apply it at the point of display too.
    ...depletedCards.filter((o) => revivedIds[o.id] && !dismissedRevived[o.id] && !revivalBlockedIds[o.id])
      // _revivedAt buckets the card under TODAY in the day-collapsed list —
      // its scheduledAt is days old by construction (the whole point of the
      // revival) and would land it in the collapsed "Older" section.
      .map((o) => ({ ...o, _revivedDepleted: true, _revivedAt: new Date(nowTick).toISOString() })),
  ], [dueRefills, depletedCards, revivedIds, dismissedRevived, revivalBlockedIds, nowTick]);
  const completedSansRevived = useMemo(
    () => completedRefills.filter((o) => !revivedIds[o.id] || dismissedRevived[o.id] || revivalBlockedIds[o.id]),
    [completedRefills, revivedIds, dismissedRevived, revivalBlockedIds]
  );
  const [showRefilledCompleted, setShowRefilledCompleted] = useKept("WarehouseView.showRefilledCompleted", false);
  // Size run order — the SHARED hubSizeRank comparator (letters S→4XL in run
  // order, footwear/waist numerically including half sizes, 12 and 13; never
  // lexically). Replaces a local indexOf list that dropped unlisted half sizes
  // (6.5, 9.5…) to an arbitrary tail position.
  const sizeRank = hubSizeRankOf;
  const { clothingActiveBatches, clothingCompletedBatches } = useMemo(() => {
    const byKey = new Map();
    (orders || []).forEach(o => {
      // CR Orders = "Shop Refill" requests ONLY. Customer clothing orders now
      // also land on this hub (they route via CR_HUB_BY_UNIVERSE since
      // 2026-07-16) but belong to the main Order Queue, whose Send fires the
      // dispatch transfer — accepting them here too would let staff move the
      // same stock twice (CR fulfil + queue dispatch). Mirrors the main
      // queue's inverse filter (customerName !== "Shop Refill").
      if (o.productType !== "clothing" || o.customerName !== "Shop Refill") return;
      // Each CR hub sees ONLY its own requests: PE/Trophy CRs land on hub2,
      // Pine CRs on hub3 (placedAtHub, written by placeRefillRequests via
      // CR_HUB_BY_UNIVERSE; o.hub fallback covers legacy hub2-era orders).
      if (hubOfRecord(whNet, o, "hub2") !== selectedHub) return;
      // This byKey layer is PER REQUEST (product, store, createdAt) — it is
      // what History records and what resolution rolls up over. The OPEN queue
      // is then merged down to one card per (product, store) by
      // mergeActiveCRBatches below, so a size requested later joins the
      // product's existing card. destShop stays in every key: PE and Trophy
      // requests must NEVER share a card — warehouse staff always know exactly
      // which store a batch is for.
      const key = `${o.productId}__${o.destShop || ""}__${o.createdAt}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          batchKey: key,
          productId: o.productId,
          productName: o.productName,
          productPhoto: o.productPhoto,
          productPhotoUrl: o.productPhotoUrl,
          createdAt: o.createdAt,
          items: [],
        });
      }
      const b = byKey.get(key);
      // destShop drives the hub→shop transfer on fulfil; all lines of one request
      // share it, so stamp the batch from the first line that carries it.
      if (!b.destShop && o.destShop) b.destShop = o.destShop;
      // Engine-created requests get an AUTO chip so staff know no human placed it.
      if (o.autoRefill) b.autoRefill = true;
      // Shadow-mode previews are READ-ONLY: they show exactly how Live Mode will
      // look but can't be fulfilled (fulfillCRBatch also refuses them).
      if (o.autoShadow) b.shadow = true;
      b.items.push({
        orderId: o.id,
        size: o.size,
        // The line's OWN request date — movement ids embed it (crLineCreatedAt),
        // and a product-grouped card mixes lines from several requests, so the
        // card-level createdAt can no longer stand in for it.
        createdAt: o.createdAt,
        qty: o.qty || 1,
        // A website-order escalation (docs/ONLINE-ORDERS.md § Escalation):
        // the card names the order its size is for.
        webRef: typeof o.onlineRef === "string" ? o.onlineRef : null,
        status: o.clothingRefillStatus || null,
        refilledQty: o.clothingRefilledQty ?? null,   // units actually sent (partial-aware)
        refilledCountedQty: o.clothingRefilledCountedQty ?? null,     // portion that was a real hub transfer
        refilledUncountedQty: o.clothingRefilledUncountedQty ?? null, // portion added to shop from nothing
        refilledAt: o.clothingRefilledAt || null,
        outOfStockAt: o.clothingOutOfStockAt || null,
        placedAtHub: hubOfRecord(whNet, o, "hub2"),
        gen: o.clothingRefillGen || 0,                // fulfil generation — keys idempotent movementIds
        uncounted: !!o.clothingUncounted,             // fulfilled via the uncounted override (no source deduction)
        // Locked split for a partially-attempted line: reused verbatim on retry so the
        // counted/uncounted split can't be re-derived from a hub cell that changed between
        // taps (guards the concurrency double-count). planGen ties the lock to this gen.
        planGen: o.clothingPlanGen ?? null,
        planCountedQty: o.clothingPlanCountedQty ?? null,
        planUncountedQty: o.clothingPlanUncountedQty ?? null,
      });
    });
    const active = [];
    const completed = [];
    byKey.forEach(batch => {
      batch.items.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
      // Per-size fulfil (Approach B): a batch can now resolve to a MIX — some
      // sizes fulfilled (available), some declined (rejected/outOfStock). It's
      // "resolved" once every line has a status; batch.status rolls up to
      // available | partial | rejected for the completed card.
      const isDeclined = (s) => s === "rejected" || s === "outOfStock";
      const allResolved = batch.items.length > 0 && batch.items.every(it => it.status);
      if (allResolved) {
        const availCount = batch.items.filter(it => it.status === "available").length;
        const declCount  = batch.items.filter(it => isDeclined(it.status)).length;
        batch.status = availCount === 0 ? "rejected" : declCount === 0 ? "available" : "partial";
        // Pick the most recent resolution timestamp as the batch's resolvedAt.
        const stamps = batch.items.map(it => it.refilledAt || it.outOfStockAt).filter(Boolean);
        batch.resolvedAt = stamps.sort().pop() || batch.createdAt;
        const resolvedMs = new Date(batch.resolvedAt).getTime();
        if (nowTick - resolvedMs < RESOLVED_VISIBLE_MS) completed.push(batch);
      } else {
        batch.status = null;
        active.push(batch);
      }
    });
    // OPEN queue: one card per (product, destination shop) — a size requested
    // later joins the product's existing card instead of starting a new row
    // (owner spec 2026-08-09). Presentation only: item records pass through by
    // reference, and History below stays per-request. The tab re-sorts these
    // oldest-first; a merged card's createdAt is its oldest ask.
    const mergedActive = mergeActiveCRBatches(active);
    mergedActive.sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
    completed.sort((a, b) => tsMs(b.resolvedAt) - tsMs(a.resolvedAt));
    return { clothingActiveBatches: mergedActive, clothingCompletedBatches: completed };
  }, [orders, nowTick, selectedHub]);
  // CR fulfil (Approach B): firing a real hub2→store transfer needs a stock-capable
  // role (applyMovement is rule-gated on stockRole), plus live Hub 2 on-hand to cap
  // per-size fulfil qty, plus a photo lightbox for the cards.
  const { permRecord: whStockPerm, isSuperAdmin: whStockSuper } = usePermissions();
  const crActorRole = whStockSuper ? "admin" : (whStockPerm?.stockRole || null);
  const canFulfilCR = crActorRole === "admin" || crActorRole === "warehouse";
  // Subscribe to THIS hub's stock only when it's a CR hub (hub2/hub3) — the CR
  // tab fulfils from the selected hub's own cells. "__off__" resolves to an
  // empty node elsewhere, so hub1/hubC devices don't stream a stock subtree.
  const crHubCells = useStockCells(crHubsNow().includes(selectedHub) ? selectedHub : "__off__"); // { pid: { size: cell } }
  const [crPhoto, setCrPhoto] = useState(null);
  // Desktop workspace gate (≥1024px). Mobile keeps the existing single-column
  // layout below; wide screens get a left rail of queues + a titled main pane.
  const isWide = !useIsNarrow(1024);

  // Hub selector screen — shown until staff pick a hub
  if (!selectedHub) {
    return (
      <div style={{ minHeight:"100vh", background:BG, color:"#fff", fontFamily:FONT, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"flex-start", padding:"18px var(--id-edge)" }}>
        <h2 style={{ width:"100%", maxWidth:520, margin:"0 0 20px", font:"400 26px/1.2 var(--sky-font)", color:"var(--sky-ink-deep)" }}>Select your hub to continue</h2>
        {/* Sections: the hubs come from the network registry, grouped by section
            and limited to the sections this viewer may work in. */}
        {warehouseHubGroups(whNet, canSeeHub).map((group, gi, groups) => (
        <div key={group.section} style={{ width:"100%", maxWidth:"520px", marginBottom:"1.25rem" }}>
        {groups.length > 1 && <div style={{ font:"500 15px/1.2 var(--sky-font)", color:"var(--sky-ink-deep)", margin:"0 2px 9px" }}>{group.name}</div>}
        <div className="wh-pick">
          {group.items.map(({ id: val, label }) => (
            <button key={val} type="button" className="id-hubpick" onClick={() => selectHub(val)}
              >
              <span style={{ font:"300 30px/1.1 var(--sky-font)", color:"var(--sky-ink-deep)" }}>{label}</span>
              <span className="id-quiet">Tap to select</span>
            </button>
          ))}
        </div>
        </div>
        ))}
      </div>
    );
  }

  // Filter orders to only this hub. hub1/hub2: legacy order.hub field.
  // hub3 (Phase 14B): placedAtHub field — orders flow in here based on which
  // Store Assistant universe they were placed in.
  //
  // Layby pull requests surface in the SAME main queue (no separate Layby box):
  // a pending pull → Incoming, a sent pull → Ready, so they flow through the same
  // status pills + day grouping as orders. Each carries _pull + isLayby so the
  // queue renders the real PullCard (L-xxxxx invoice + Sent/Reject/Return) — layby
  // behaviour is unchanged, they're just seen with everything else. Matches the
  // TV board's existing orders+laybys merge.
  // The row shape lives in the layby contract (laybyQueueRow) so the test that
  // pins "Sent → Today's history row, no buttons" drives this exact mapping.
  // PENDING = unactioned work, bucketed current-day so the 3-day window can
  // NEVER hide it; the card still shows the true requested-age.
  const laybyNowIso = serverNowIso();
  const hubLaybyOrders = (laybyPulls || [])
    .map(p => laybyQueueRow(p, selectedHub, laybyNowIso, whNet))
    .filter(Boolean);
  // CR / clothing-refill requests (customerName "Shop Refill") live in the SAME
  // /orders node but belong only in the CR Orders tab — exclude them from the main
  // queue feeder so both the visible list AND every pill count/badge drop them in
  // one place. Regular orders always carry a validated non-empty customerName, and
  // layby pull rows have no customerName, so this can't hide a real order.
  // Website orders arrive here as ordinary /orders records (customer "Shopify",
  // the order's three-letter code as the number) — the same queue, the same
  // Mark as Sent; dispatch moves no stock for them (dispatchSkipsStock).
  // NO ON HOLD (Junid, 26 Nov 2026 11:32): on-hold orders were closed as
  // cancelled and none can be made; anything still on hold or cancelled is
  // never shown on the card (a missing item is raised by the refill scan).
  const hubOrders = [
    ...orders.filter(o => orderInHub(o, selectedHub) && o.customerName !== "Shop Refill")
      .filter(o => o.status !== STATUS.COMING_TOMORROW && o.status !== "cancelled"),
    ...hubLaybyOrders,
  ];

  // extraPatch is merged into the Firebase update — used to stamp sentSize when
  // the warehouse picks a substitute size. Insights/restock logs continue to
  // log order.size (the customer-requested value); only Source view surfaces
  // sentSize, by design.
  const updateStatus = async (order, status, extraPatch = {}, { gateChecked = false } = {}) => {
    // No on-hold orders can be made (Junid, 26 Nov 2026 11:32).
    if (status === STATUS.COMING_TOMORROW) { console.warn(`[on-hold removed] #${order?.id} not put on hold`); return false; }
    // A phone Junid has quarantined changes nothing (src/device/deviceRejects.js).
    // gateChecked: the caller already asked, and stock may have moved since —
    // asking again could strand a transfer with its order never marked.
    if (!gateChecked && await thisDevicePaused()) { showPausedToast(); return false; }
    const now = serverNowIso();
    // ── THE POS IS THE ONLY RESTOCK TRIGGER (2026-07-30, owner) ──────────────
    // This used to write a restock_log entry on COLLECTED. Source is now fed by
    // the SALE — the POS writes restock_log itself, for order collections
    // (logOrderCollection.js) and walk-ins (logFootwearSold.js) — and the POS is
    // also what marks an order collected in the first place (markOrderCollected.js
    // writes status directly to /orders). So this branch could only ever fire if
    // someone marked an order collected from THIS app, and every time it did it
    // would add a SECOND restock entry for a sale the POS had already logged:
    // Source would be told to restock one pair twice.
    //
    // Removed rather than guarded, because a "collected" that did not come from a
    // till is not a sale, and inventing a restock request for it is exactly the
    // phantom-request behaviour this whole change removes.
    const patch = { status, updatedAt: now, ...extraPatch };
    if (status === STATUS.READY)           patch.readyAt = now;
    if (status === STATUS.OUT_OF_STOCK)    patch.outOfStockAt = now;
    // Out of Stock is a reject: one more on this device's count for Junid's
    // device lists (src/device/rejectCount.js) — and, on the order itself,
    // WHO and WHICH PHONE (2026-09-25). Before this a sneaker Out of Stock
    // recorded neither, and four false ones at Hub 2 could only be traced
    // through the profiler captures. The stamps/ history names the phone too,
    // but these two fields are what a person or the engine reads.
    if (status === STATUS.OUT_OF_STOCK) {
      const rej = countReject({ kind: "order", ref: order.id, hub: hubOfRecord(whNet, order, "hub1"), productId: order.productId, size: order.size });
      patch.outOfStockByUid = rej.uid;
      patch.outOfStockDeviceId = rej.deviceId;
      // WHEN, on the server's clock (serverNowMs — taken by countReject's own
      // deviceStamp, so it can differ from the stamps/ entry by a few ms). Passive: written with every reject whether or not the device
      // gates are on (src/device/deviceGatesSwitch.js); it never blocks.
      patch.outOfStockDeviceAtMs = rej.atMs;
    }
    // A FAILED display-pair pull reinstates the slot it tombstoned at order
    // creation: the pair never left the floor, and without this the marker
    // disappears while the cell still reads 1 — the next order for that size
    // would be a plain line into an empty shelf, the exact false-OOS the pull
    // exists to kill. Best-effort, like the clear it reverses.
    if (status === STATUS.OUT_OF_STOCK && order.displayPairRequest === true && order.productId && order.size) {
      // The pair never left the wall, so it was not sold: today's display
      // counter stops counting it (Junid, 10 Dec — display pair selling).
      {
        const saleAt = Date.parse(order.createdAt);
        const salePath = Number.isFinite(saleAt) ? displaySaleEntryPath(saleAt, order.id) : null;
        if (salePath) update(ref(database, salePath), { cancelled: true }).catch(() => {});
      }
      const slotStore = displaySlotStoreFor(order);
      if (slotStore) {
        setDisplaySlot({
          store: slotStore, productId: order.productId, productName: order.productName || "",
          size: String(order.size), bookedHub: hubOfRecord(whNet, order, "hub1"),
          // `now` is the instant stamped on outOfStockAt in the same patch, so
          // the write and displayPairCore's replay of this reinstate agree.
          source: "manual", orderId: order.id, at: now,
        }).catch(() => {});
      }
    }
    // Hub 2 dispatch hold: a Hub 2 order going READY holds its customer-facing
    // reveal (TV + voice + WhatsApp) until notifyReadyAt = now + HUB2_DISPATCH_HOLD_MS.
    // readyNotifyPending flags it for the server reveal sweep (which sends the
    // WhatsApp when due). The flag is written on EVERY transition — true only for a
    // Hub 2 Ready, false otherwise — so a revert / OOS / collected clears it and a
    // held send can never fire late. Non-hub2 Ready keeps the instant path below.
    const isHeldReady = status === STATUS.READY && HELD_DISPATCH_HUBS.has(hubOfRecord(whNet, order, "hub1"));
    patch.readyNotifyPending = isHeldReady;
    // Write the reveal instant for a held Ready; clear any stale one otherwise so a
    // later non-held transition can never be wrongly held by a leftover notifyReadyAt.
    patch.notifyReadyAt = isHeldReady ? new Date(serverNowMs() + HUB2_DISPATCH_HOLD_MS).toISOString() : null;
    if (status === STATUS.COMING_TOMORROW) patch.comingTomorrowAt = now;
    if (status === STATUS.COLLECTED)       patch.collectedAt = now;

    // ── ON HOLD RAISES NOTHING (Junid, 1 Nov 2026) ───────────────────────────
    // Until 1 Nov a hold ("Coming Tomorrow") also wrote a /refill_requests row
    // against the order's hub (onHoldRefill.js, owner spec 2026-08-08). Junid
    // has ruled that the refill scan is the ONLY requester: the hold is now the
    // customer-facing status alone (warehouse tab, TV row, status page, the
    // orderTomorrowNotify WhatsApp). The hub's stock comes when the hourly scan
    // finds it below policy. The release block below still withdraws any hold
    // request raised BEFORE this change.
    // ── RELEASING a hold withdraws its still-open refill ask ─────────────────
    // (Kimi review, PR #335.) Marking the order Ready/Collected/OOS means the
    // hold's need is gone; without this the queue keeps asking for stock nobody
    // wants. Only an OPEN request is touched — a picker's fulfil always wins.
    // "hold_released" + resolvedBy renders as "No longer needed, by <person>".
    if (status !== STATUS.COMING_TOMORROW && order.onHoldRefillRequestId) {
      const rel = holdReleaseUpdate(order, status, { nowIso: now, uid: auth.currentUser?.uid || null });
      if (rel) {
        try {
          const reqRef = ref(database, `refill_requests/${rel.requestId}`);
          const live = (await get(reqRef)).val();
          if (live && live.status === "open") await update(reqRef, stampPatch(rel.patch, "hold-released"));
        } catch (err) {
          console.warn(`On-hold refill request ${rel.requestId} not withdrawn (${err?.message || err}) — the engine's satisfied-sweep will retire it.`);
        }
      }
    }

    // ── Display Partner refill scheduling (Phase 9) ────────────────────────
    // When a Display Partner order is marked READY, schedule a refill task on
    // the hub where it was placed (display requests now route to the product's
    // own hub, so placedAtHub == the product's stocking hub). Resets refilled
    // state so a re-sent order starts a fresh 15-min window. When the order
    // leaves READY for anything other than COLLECTED, cancel the scheduled refill.
    if (order.requestDisplayPartner) {
      // ── S34 (Junid, 9 Dec 2026): SENDING A PARTNER RAISES NOTHING ────────
      // A customer's display-partner order no longer schedules the wall's
      // replacement when it goes READY: the customer often does not buy, the
      // partner comes back, and the old display is still on the wall. The
      // replacement is raised server-side only when the till SELLS the order
      // in the display size (functions/displayOnArrival/displayOnSale.js).
      // Wall-walk requests and display-pair pulls keep their own path below.
      // Footwear only (CodeRabbit): the sale trigger acts on sneakers alone,
      // so any other line keeps the READY path rather than raising nothing ever.
      if (status === STATUS.READY && awaitsDisplaySale(order) && productIsFootwear(resolveProductById(order.productId))) {
        // nothing to schedule — the sale raises it
      } else if (status === STATUS.READY) {
        // Resolved through the UNFILTERED index — an order stamped with a
        // merged-away productId must still route by its survivor's hubs.
        const product = resolveProductById(order.productId);
        // ── CLAUSE 1 ON THE PATH THAT ACTUALLY MINTS THE TASK ──────────────
        // This line IS the auto-raise: it schedules the refill task the
        // warehouse sees fifteen minutes later, and nothing raises it by hand.
        // The one-open-request guard sat on the two places a request is CREATED
        // and not here, where one is RE-OPENED — so the reachable second-opener
        // was:
        //
        //   order A goes out of stock  -> scheduledAt cleared, A reads closed
        //   someone raises order B for the same wall  -> guard passes, correctly
        //   A's "Available" button  -> markSentWithTransfer -> READY -> re-stamp
        //   result: two due tasks, two pairs walked to one wall.
        //
        // A wall that already has an open request does not get a second task.
        // The order still goes READY — that is the customer's half and it is
        // real — it simply does not schedule a duplicate refill.
        // (Spec-conformance review.)
        const reqStore = requestStoreFor(order);
        const blockers = otherOpenDisplayRequests(guardOrders, { store: reqStore, division: order.displayDivision, productId: order.productId, exceptId: order.id, network: whNet });
        //
        // NO EARLY RETURN. The order still goes READY and everything the
        // CUSTOMER's half depends on still happens — the insight log, the
        // order_ready WhatsApp, the normal write below. Only the wall's refill
        // task is withheld. Returning here would have silently swallowed a
        // customer notification to enforce a rule about a display wall.
        //
        // AND WITHHOLDING TOUCHES NOTHING ELSE. A first cut nulled scheduledAt
        // but still ran the four resets below, which was worse than the bug it
        // fixed: an order that had ALREADY been resolved (`refilled`) and was
        // then marked READY while blocked had its resolution wiped, leaving
        // scheduledAt null, displayRefillStatus null and status "ready" — which
        // isOpenDisplayRequest reads as OPEN. A fence with no task behind it:
        // invisible in the warehouse list, and it would hold that wall until
        // the daily /orders id recycled, long after the real blocker resolved.
        // (CodeRabbit.)
        //
        // So a blocked READY leaves every display-refill field exactly as it
        // found them. A resolved order stays resolved and fences nothing.
        if (blockers.length) {
          console.warn(`Display refill NOT scheduled for #${order.id}: order #${blockers[0].id} already holds an open display request for ${order.productId} at ${reqStore}.`);
        } else {
          patch.displayRefillScheduledAt     = now;
          // Phase 14B: refill task routes by where the order was placed —
          // Pine-placed orders go to Hub 3's refill section. Falls back to the
          // product's stocking hub for legacy orders without placedAtHub.
          patch.displayRefillHub             = order.placedAtHub || getProductHubs(product)[0] || "hub1";
          patch.displayRefillStatus          = null;
          patch.displayRefilledAt            = null;
          patch.displayRefillStockDepletedAt = null;
          patch.displayRefilledBy            = null;
        }
      } else if (status !== STATUS.COLLECTED) {
        patch.displayRefillScheduledAt = null;
        patch.displayRefillHub         = null;
      }
    }

    updateOrder(order.id, patch);
    const insightAction = { [STATUS.READY]:"ready", [STATUS.OUT_OF_STOCK]:"out_of_stock", [STATUS.COMING_TOMORROW]:"tomorrow", [STATUS.COLLECTED]:"collected" }[status];
    if (insightAction) logInsight({
      timestamp: now,
      // productId joins analytics on the durable key; see the note at the
      // checkout logInsight site. Older events fall back to productName.
      // ?? null keeps the key present for legacy orders lacking productId —
      // RTDB drops undefined fields, which would break the "always present"
      // contract and force consumers to guess.
      productId: order.productId ?? null,
      productName: order.productName,
      productCategory: order.productCategory || "",
      productType: order.productType || "sneaker",
      size: order.size,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      orderNumber: order.id,
      action: insightAction,
      placedAtHub: hubOfRecord(currentNetwork(), order, "hub1"),
      destShop: order.destShop ?? null,
      // A "tomorrow" event that raised a refill request carries the id, so the
      // durable log can also suppress the held card after the daily order-number
      // reset clobbers the live order row.
      ...(status === STATUS.COMING_TOMORROW && patch.onHoldRefillRequestId
        ? { refillRequestId: patch.onHoldRefillRequestId } : {}),
      // Who + which phone said out of stock, on the permanent log.
      ...(status === STATUS.OUT_OF_STOCK ? { byUid: patch.outOfStockByUid, deviceId: patch.outOfStockDeviceId } : {}),
    });
    // ── WhatsApp notifications ───────────────────────────────────────────────
    // order_ready template: pass customer_name and order_number ONLY.
    // No timer/minutes — the customer should not feel time pressure.
    // Template body suggested: "Hi {{1}}, your order #{{2}} is ready to collect
    // at Marathon Club. See you soon!"
    // A held-hub Ready is deferred — the server reveal sweep sends order_ready at
    // notifyReadyAt. Every other Ready notifies immediately, as before.
    if (status === STATUS.READY && !isHeldReady)
      sendWhatsAppTemplate(order.customerPhone, "order_ready", [order.customerName || "there", order.id]);
    if (status === STATUS.OUT_OF_STOCK)
      sendWhatsAppTemplate(order.customerPhone, "rder_out_of_stock", [order.id]);
    // NO CLIENT WhatsApp on COMING_TOMORROW — and that is not the same thing as
    // no message. The send is the SERVER's: functions orderTomorrowNotify fires
    // order_tomorrow ("scheduled for tomorrow, we will notify you when it is
    // ready") off /orders/{id}/status the moment this handler writes it.
    //
    // It hangs off the WRITE rather than the button because the client
    // fire-and-forget e115cde deleted is the shape that once sent the same
    // message 2-5 times and got the gateway number banned. It is behind a
    // create-once claim, so a sleeping tablet can neither lose it nor repeat
    // it. Nothing to add here: updateOrder(patch) above IS the trigger.
    //
    // ── WHO ELSE SENDS order_ready, AND THE ONE KNOWN OVERLAP ────────────────
    // order_ready has THREE producers, and they are NOT all server-side:
    //   1. the client, four lines up — every non-held Ready, immediately;
    //   2. dispatchHoldRevealSweep — a Hub 2 Ready, deferred to notifyReadyAt;
    //   3. holdAvailabilityNotify (PR #385) — a HELD order's refill line
    //      reaching `fulfilled`, i.e. the stock physically arriving.
    //
    // order_tomorrow and (3) are not duplicates of each other: the first
    // promises the second, in those words. But (1) and (3) CAN both fire for
    // one held order — #385 messages "ready to collect" when the refill
    // fulfils, and staff then marking that same order Ready sends the identical
    // text again from (1). The producer's 90s dedupe only catches it if those
    // two happen within 90 seconds, which the real workflow does not guarantee.
    // NOT FIXED HERE — out of scope for the order_tomorrow restoration (#386),
    // and as of this writing no held order has completed that path in
    // production yet. Flagged for the owner; the fix belongs with #385.
  };

  // Mark an order Sent AND auto-print its dispatch label — but ONLY when the hub→shop
  // transfer actually moves stock. The label is the physical signal that the transfer
  // succeeded (the item is counted & in-system): if no stock moved (uncounted hub /
  // insufficient stock / not recordable) there is NO label, so the picker knows to
  // route the item through Lightspeed instead. The order is still marked Sent either
  // way — only the label is gated.
  // GESTURE NOTE: connectTransport (inside printDispatchLabel) only needs the click's
  // user-gesture for the FIRST device pairing; reconnects need none. We await the
  // (sub-second) transfer before printing, so the first pairing's chooser still opens
  // well within the browser's ~5s transient-activation window.
  // extraPatch.sentSize carries a warehouse size substitution → the label barcodes
  // the size physically shipping.
  // A3 (stock-integrity) — transfer FIRST, then flip the status, so a skipped
  // ledger move can never hide behind an already-Sent order. The order is
  // marked Sent either way (the parcel physically leaves regardless), but a
  // failed/unrecordable transfer is STAMPED on the order (transferFailed:
  // reason) — an auditable flag a sweep can query, not a toast that fades.
  // Returns the transfer result so callers can gate their own follow-ups.
  const markSentWithTransfer = async (order, extraPatch = {}) => {
    // Asked BEFORE the transfer: a paused phone must not move stock either.
    // Asked ONCE — updateStatus below is told it was, so a flag landing
    // between the transfer and the status can't leave the order unmarked.
    if (await thisDevicePaused()) { showPausedToast(); return { moved: false, skipped: false, blockSend: true, reason: "device_paused" }; }
    const sentSize = extraPatch.sentSize ?? order.sentSize ?? order.size ?? null;
    const transfer = await recordDispatchTransfer(order, sentSize);
    // Clothing negative guard: a clothing order whose size the hub no longer
    // has does NOT get marked Sent — the order stays pending and the toast
    // tells the picker to mark it Out of Stock instead. (The assistant-side
    // grey-out means a zero at send time is "reality changed" — that deserves
    // a stop, not a silent negative. Sneakers keep the A1 always-move
    // behavior below: their parcels physically leave regardless.)
    if (transfer.blockSend) return transfer;
    // `skipped` is a DELIBERATE no-move (footwear now sells from the hub), not a
    // failure — it must not stamp transferFailed, which drives the "route via
    // Lightspeed" warnings and the reconciliation reports.
    updateStatus(order, STATUS.READY, {
      ...extraPatch,
      ...(transfer.moved || transfer.skipped
        ? { transferFailed: null }
        : { transferFailed: transfer.reason || "unknown" }),
    }, { gateChecked: true });
    return transfer;
  };

  // SEND IS INSTANT (Junid, 26 Nov 2026). The card moves the moment Send is
  // pressed (optimisticSent, applied to the list this view renders); the
  // transfer and the status write run in the background in the same order as
  // before (A3: transfer first). Only a real failure brings the card back,
  // with a plain message and Retry. No label is printed on send
  // (SEND_PRINTS_LABEL, printDispatch.js) — the printer is never contacted.
  const markSentAndPrint = (order, extraPatch = {}) => {
    const sentSize = extraPatch.sentSize ?? order.sentSize ?? order.size ?? null;
    const key = order.id;
    const flightKey = `${order.id}|${order.createdAt ?? ""}`;
    if (sendingRef.current.has(flightKey)) return Promise.resolve();
    sendingRef.current.add(flightKey);
    setOptimisticSent((m) => ({ ...m, [key]: { createdAt: order.createdAt ?? null, patch: { status: STATUS.READY, readyAt: serverNowIso(), ...extraPatch } } }));
    const undo = (text) => {
      setOptimisticSent((m) => { const n = { ...m }; delete n[key]; return n; });
      if (text) setPrintToast({ kind: "err", text, retry: () => { setPrintToast(null); markSentAndPrint(order, extraPatch); } });
    };
    // CONFIRMATION. A rejected status write is reverted by the database to
    // Incoming, and the overlay would hide that. So if the live record is still
    // Incoming SEND_CONFIRM_MS after the tap, the card comes back with Retry
    // (an offline write is applied locally at once, so it never trips this).
    const confirm = () => {
      sendingRef.current.delete(flightKey);
      setTimeout(() => {
        const live = (liveOrdersRef.current || []).find((x) => x?.id === key && (x.createdAt ?? null) === (order.createdAt ?? null));
        if (live && (live.status === STATUS.INCOMING || live.status === STATUS.COMING_TOMORROW)) undo(`#${order.id} did not save — check the connection and tap Retry.`);
      }, SEND_CONFIRM_MS);
    };
    return markSentWithTransfer(order, extraPatch).then((transfer) => {
      // The refusal already explained itself (paused toast / "NOT sent — hub shows 0").
      if (transfer?.blockSend) { sendingRef.current.delete(flightKey); undo(null); return transfer; }
      confirm();
      if (!SEND_PRINTS_LABEL) return transfer;
      // A skipped footwear transfer still gets its label — the parcel physically
      // travels to the shop exactly as before; only the ledger move is gone.
      if (!transfer.moved && !transfer.skipped) return transfer;
      sendTimeLabel(order, sentSize);
      return transfer;
    }).catch((err) => {
      console.warn(`Send failed for #${order.id}:`, err?.message || err);
      sendingRef.current.delete(flightKey);
      undo(`#${order.id} did not save — check the connection and tap Retry.`);
    });
  };
  // Kept for the day SEND_PRINTS_LABEL returns; nothing calls it while it is false.
  const sendTimeLabel = (order, sentSize) => {
    printDispatchLabel({ ...order, sentSize })
      .then((res) => {
        const diag = res?.diag ? ` [${res.diag}]` : "";
        if (res?.ok) setPrintToast({ kind: "ok", text: `Dispatch label printed for #${order.id}.${diag}` });
        else setPrintToast({ kind: "err", text: `Label didn't print (${res?.error || "unknown"}). Order sent — retry print.${diag}` });
        setTimeout(() => setPrintToast(null), 7000);
      })
      .catch(() => {
        setPrintToast({ kind: "err", text: "Label didn't print. Order sent — retry print." });
        setTimeout(() => setPrintToast(null), 4200);
      });
  };

  // Reprint a dispatched order's label on demand — these sit in the Ready tab — for when
  // the original auto-print (the Mark-as-Sent gate, #109) was lost to a printer trip.
  // PRINT-ONLY: it reuses the exact same printDispatchLabel path/transport/layout,
  // barcoding the SENT size from the order's saved data, but deliberately does NOT call
  // recordDispatchTransfer — the stock already moved on the original send, so a reprint
  // must never write the ledger or double-deduct. Fired straight from the ⋮ menu click
  // (no await before connect) so the BLE chooser keeps its user-gesture, like the original.
  const reprintDispatchLabel = (order) => {
    setMenuOpenId(null);
    const sentSize = order.sentSize ?? order.size ?? null;
    printDispatchLabel({ ...order, sentSize })
      .then((res) => {
        const diag = res?.diag ? ` [${res.diag}]` : "";
        if (res?.ok) setPrintToast({ kind: "ok", text: `Label reprinted for #${order.id}.${diag}` });
        else setPrintToast({ kind: "err", text: `Reprint failed (${res?.error || "unknown"}). Try again.${diag}` });
        setTimeout(() => setPrintToast(null), 7000);
      })
      .catch(() => {
        setPrintToast({ kind: "err", text: "Reprint failed. Try again." });
        setTimeout(() => setPrintToast(null), 4200);
      });
  };

  // Record the physical move of stock OUT of the source warehouse hub and INTO the
  // destination shop, so each shop's on-hand is the running total of its own
  // recorded transfers (reuses the existing ledger — applyMovement writes the
  // /stock_movements audit row + both balance cells atomically). The transfer call
  // itself is UNCHANGED; this now RETURNS whether stock actually moved so the caller
  // can gate the dispatch label on it. Returns true only when stock moved (incl. an
  // idempotent re-send); returns false — with a non-blocking toast telling the picker
  // to route via Lightspeed — when the move isn't recordable or the hub is short.
  const recordDispatchTransfer = async (order, sentSize) => {
    // ── SNEAKERS NO LONGER MOVE ON SEND (2026-07-29) ─────────────────────────
    // Footwear stock stays booked at its hub. The parcel still physically travels
    // and the order still flows exactly as before — but no ledger transfer is
    // written, because the POS now deducts the sale at the hub instead.
    //
    // This is the half of the change that must NEVER run alone. If the transfer
    // stops while the POS still deducts at the shop, every sneaker sale hits a
    // shop cell holding zero and goes negative — precisely the 361-cell hole at
    // Marathon PE that this work exists to remove. Deploy both apps together.
    //
    // Why this is safe for everything else: the gate needs the CATALOGUE and the
    // SIZE to positively agree (see utils/footwearLine.js). Clothing, perfume,
    // bags, an unknown product, a missing size — all fall through and keep
    // writing the transfer exactly as they do today.
    // Unfiltered-index lookup: a merged-away id resolves to its survivor, so
    // the footwear short-circuit below cannot silently fail open into a second
    // hub→shop deduction for an order placed against the losing record.
    // A WEBSITE order (channel "online") never moves stock on Send, footwear or
    // clothing: its one deduction is the POS Pack, from the hub that sent it
    // (utils/dispatchStockPolicy.js). Checked FIRST and independently of the
    // catalogue, so no product lookup can make it fall through.
    const skip = dispatchSkipsStock(order);
    if (skip) return { moved: false, reason: skip, skipped: true };
    const orderProduct = resolveProductById(order.productId);
    if (isFootwearLine(orderProduct, sentSize ?? order.size)) {
      return { moved: false, reason: "footwear_sells_from_hub", skipped: true };
    }
    // New orders carry destShop; legacy pine orders infer marathon-pine; legacy
    // central orders can't be disambiguated (Marathon PE vs Trophy) → not recordable.
    const toShop = order.destShop || (order.placedStore === "pine" ? "marathon-pine" : null);
    // Prefer placedAtHub, but fall back to order.hub — legacy orders in this component
    // are routed by order.hub, and (now that the label is gated on the transfer) an
    // unrecognised hub would wrongly suppress the label. VALID_HUBS still filters it.
    const fromHub = order.placedAtHub || order.hub;
    // hubC (clothing-customer trials) isn't a stock location — only real hub→shop
    // sends are recorded.
    const VALID_HUBS = stockHubIds(whNet);
    if (!toShop || !VALID_HUBS.includes(fromHub)) {
      // No recordable hub→shop transfer → no stock moved → no label.
      setPrintToast({ kind: "err", text: `Sent — no hub→shop transfer recorded for #${order.id}. No label — route via Lightspeed.` });
      setTimeout(() => setPrintToast(null), 7000);
      return { moved: false, reason: "no_route" };
    }
    // Idempotent + date-unique movementId: order.id is the DAILY counter (reused
    // across days), so scope by createdAt — a re-tap is a no-op, but #042 on two
    // different days stay distinct movements. Strip RTDB-illegal key chars.
    // Clothing orders KEEP the disp_ prefix (the return flow reconstructs it to
    // reverse the exact dispatch), but are ledger-tagged reason:"clothing_order"
    // so their movements stay separable from clothing_refill / clothing_cr.
    const movementId = `disp_${order.id}_${order.createdAt || ""}`.replace(/[.#$[\]/\s:]/g, "_");
    const isClothing = order.productType === "clothing";
    // THE NEGATIVE FLOOR IS ON BY DEFAULT. `allowNegative` is an ALLOW-LIST keyed
    // on the catalogue (utils/dispatchNegativeGate.js), not the old deny-list
    // `!isClothing` — that deny-list handed the A1 sneaker exemption to every
    // type nobody had thought about, and on 2026-07-27 it let four perfume
    // dispatches drive hub1 to −4 out of a hub that has never held perfume.
    // Footwear keeps the exemption unchanged; everything else gets the floor and
    // returns insufficient_stock, which blocks the send below.
    const allowNegative = dispatchAllowsNegative(orderProduct);
    try {
      const res = await applyMovement({
        type: "transfer_out",            // ledger's from→to type (−from, +to)
        productId: order.productId,
        size: sentSize ?? order.size ?? null,  // applyMovement encodes via stockCellPath
        qty: order.qty || 1,
        from: fromHub,
        to: toShop,
        actorRole: "warehouse",
        reason: isClothing ? "clothing_order" : null,
        link: { orderId: order.id },
        ts: serverNowIso(),
        movementId,
        // A1 (stock-integrity) — a SNEAKER dispatch ALWAYS moves the ledger. A
        // short or never-counted hub cell goes NEGATIVE instead of silently
        // skipping the transfer (the old behavior shipped the parcel with zero
        // ledger effect, and the shop cell then went negative at the till — the
        // −534 hole at PE). The hub negative is the honest shortage signal for
        // the count team. CLOTHING is the opposite: the assistant could only
        // order sizes the hub showed stock for, so a zero at send time means
        // reality changed — the send is BLOCKED (insufficient_stock below)
        // rather than driving the hub negative. Since the allow-list, every
        // non-footwear type behaves like clothing here, not like a sneaker.
        allowNegative,
      });
      if (res && res.ok === false) {
        if (res.reason === "insufficient_stock") {
          // The negative guard tripped — the hub does not have it. Was clothing
          // only while the gate was a deny-list; now any non-footwear line can
          // land here, and the response is the same one clothing has always had.
          // Do NOT mark Sent (blockSend); the picker resolves it via the Out of
          // Stock action, which notifies the customer.
          //
          // Unreachable for a footwear line: allowNegative bypasses the floor,
          // and the floor is the only source of this reason. So this branch
          // cannot change sneaker behaviour.
          setPrintToast({ kind: "err", text: `#${order.id} NOT sent — ${HUB_LABELS[fromHub] || fromHub} shows ${res.available ?? 0} on this size. Tap Out of stock instead.` });
          setTimeout(() => setPrintToast(null), 9000);
          return { moved: false, reason: "insufficient_stock", blockSend: true };
        }
        // Footwear (the only type that still carries allowNegative): the floor
        // can't fire for it, so only a genuine write/auth failure lands here.
        setPrintToast({ kind: "err", text: `Sent — but stock not deducted (${res.reason || "write failed"}). No label — route via Lightspeed.` });
        setTimeout(() => setPrintToast(null), 7000);
        return { moved: false, reason: res.reason || "write_failed" };
      }
      // Warn (don't block) when the move drove the hub cell negative — the item
      // shipped before the hub counted it. One extra read, only for the warning.
      try {
        const cellSnap = await get(ref(database, stockCellPath(fromHub, order.productId, sentSize ?? order.size ?? null)));
        const q = cellSnap.val()?.qty;
        if (typeof q === "number" && q < 0) {
          setPrintToast({ kind: "err", text: `#${order.id} sent — ${fromHub} is now ${q} on this size (dispatched before counted). Flag for recount.` });
          setTimeout(() => setPrintToast(null), 9000);
        }
      } catch { /* warning only — never affects the dispatch */ }
      return { moved: true };
    } catch {
      // Ledger write error — we can't confirm stock moved, so withhold the label.
      setPrintToast({ kind: "err", text: `Sent — but stock not deducted (write error). No label — route via Lightspeed.` });
      setTimeout(() => setPrintToast(null), 7000);
      return { moved: false, reason: "write_error" };
    }
  };

  // ── Display refill helpers (Phase 9 / 9.5) ───────────────────────────────
  // Resolve a partner-order refill task to one of two terminal states:
  // 'refilled' (display replenished) or 'stockDepleted' (no inventory left,
  // feeds Phase 11 Insights). displayRefilledBy stores the hub label
  // (anonymous auth has no email; selectedHub is the meaningful signal).
  const setDisplayRefillStatus = async (order, status, refillSize = null) => {
    const now = serverNowIso();
    const patch = {
      displayRefillStatus: status,
      displayRefilledBy:   selectedHub,
      updatedAt:           now,
    };
    if (status === "refilled") {
      patch.displayRefilledAt            = now;
      patch.displayRefillStockDepletedAt = null;
      // ── THE SIZE OF THE PAIR NOW ON THE DISPLAY ────────────────────────────
      // This is the moment a specific pair goes onto the shelf, so this is where
      // its size becomes a fact worth recording. A Display Partner REQUEST is
      // deliberately size-optional ("send a pair, any size"); the pair itself
      // never is. Recording it here is what lets the register say what is
      // actually on the floor — and what stops the sale of that pair being
      // unattributable to a hub cell later.
      // The size stays on the ORDER, where the POS reads it — and ALSO sets the
      // display SLOT for the destination shop (owner spec 2026-08-12: the count
      // reads the slot's CURRENT state, so a mid-count size change needs no
      // re-walk of the floor). Best-effort: a lost slot write costs the count
      // one label, never the refill itself.
      if (refillSize) {
        patch.displayRefillSize = String(refillSize);
      }
    } else if (status === "stockDepleted") {
      patch.displayRefillStockDepletedAt = now;
      patch.displayRefilledAt            = null;
    }

    // ── CLAUSE 2 — SEND IS ONE ATOMIC WRITE ────────────────────────────────
    // The operator has picked a size and confirmed. In a SINGLE multi-path
    // update: every open display row for this product at this wall is CLOSED
    // (reason `replaced`, with the instant and the actor), the new row is
    // OPENED at the picked size, and the request is cleared by carrying this
    // very `patch` into the same update.
    //
    // It used to be two writes — the order patch, then a slot write — and the
    // gap between them is exactly how a wall ends up with a request that is
    // still asking and a record that has already moved on. The display SLOT
    // stays its own fenced transaction inside sendDisplayRow (a multi-path
    // update cannot carry a transaction, and the fence is load-bearing); the
    // rows and the order move together.
    //
    // displaySlotStoreFor: a display-pair PULL refills the wall of the store
    // that lost the pair (displayPairStore), which can differ from the ordering
    // shop. Classic partner orders keep destShop exactly as before.
    // ── WHO GETS A ROW, AND WHO KEEPS THE OLD SLOT-ONLY PATH ────────────────
    // The ledger is a SHOE WALL ledger. Two populations are deliberately not in
    // it, and both keep the exact write they had before this change:
    //
    //   • CLOTHING and one-size partner refills. Their size is the order's own
    //     and no human picks it, so minting a row would put a size on the
    //     display record that nobody chose — the absolute rule, from the other
    //     direction — and those rows would then show up on the Duplicate
    //     Displays tab as shoe-wall work. (Spec-conformance review.)
    //   • A hub that is not in service. Junid's 24 Sep spec, applied to every
    //     store on 9 Nov 2026: a send registers the display, so a Hub 3 send opens
    //     the same row as Hub 1's and Hub 2's and closeDisplayRowOnSale can close
    //     it when it sells.
    //
    // Both still write the display SLOT exactly as they always did, so the
    // count and the marker are unaffected for them.
    // S94: a DIVISION send (a request that names a division and no shop) is registered in the same
    // write as the send, stored under the division's shop that already has a record for the shoe,
    // else its first shop. Picked size only: no size, no row.
    const divisionSendN = !displaySlotStoreFor(order) && isDivisionDisplayRequest(order)
      && productIsFootwear(resolveProductById(order.productId)) ? order.displayDivision : null;
    // `selectedHub` is last in the chain and it matters: the first three fields
    // can be absent on an older order, or hold a SHOP id rather than a hub, and
    // when they did, a genuine footwear display refill fell through the gate
    // below and wrote a slot with no ledger row — invisible, with the two tabs
    // then reading that wall as unregistered. The hub actually doing the refill
    // is the truth of last resort, and it is the same value the patch already
    // stamps as displayRefilledBy. (Independent second-brain review.)
    //
    // ...BUT `||` COULD NOT REACH IT. The chain short-circuits on the first
    // TRUTHY value, and the failure the paragraph above describes is a field
    // holding a SHOP id — which is truthy. So the fallback the comment called
    // the truth of last resort was dead: `placedAtHub: "marathon-pe"` would win
    // and `rowEligible` go false. Taking the first value that is actually a
    // gated hub makes the expression do what the paragraph says.
    //
    // IT CHANGES NO OUTCOME TODAY, and the round that wrote it said it did.
    // Every order that can reach setDisplayRefillStatus comes through the
    // refill-card build below, which drops anything where
    // `displayRefillHub !== selectedHub` — so displayRefillHub is always set,
    // always equal to selectedHub, and both the old chain and this one pick it.
    // The divergence needs an order with an unset or non-gated displayRefillHub
    // reaching here while selectedHub is a different gated hub, and that filter
    // makes it unreachable. Kept because the expression should mean what its
    // comment says and because the filter is not this line's to rely on, but
    // recorded as robustness, NOT as a live bug fixed.
    // (Adversarial review of the fix round.)
    const rowHubs = displayRowHubs(whNet);
    const rowHub = [order.displayRefillHub, order.placedAtHub, order.hub]
      .find((h) => rowHubs.includes(h)) || selectedHub || null;
    const rowEligible = productIsFootwear(resolveProductById(order.productId))
      && rowHubs.includes(rowHub);
    // A division send is registered only where a shop-named one would be: at an in-service hub.
    const rowStore = displaySlotStoreFor(order)
      || (divisionSendN !== null && refillSize && rowEligible
        ? divisionSendShop(whNet, displayRows, divisionSendN, order.productId) : null);
    if (status === "refilled" && refillSize && rowStore && order.productId && rowEligible) {
      // The ledger must have ANSWERED. See the subscription's own note.
      if (!displayRowsState.settled || displayRowsState.error) {
        window.alert("The display records have not loaded yet — give it a moment and tap Refilled again. Nothing was changed.");
        return;
      }
      const res = await sendDisplayRow({
        rows: displayRows,
        store: rowStore,
        productId: order.productId,
        productName: order.productName || "",
        size: String(refillSize),
        bookedHub: rowHub,
        orderId: order.id,
        divisionSend: divisionSendN,
        // The order's OWN instant for the "requested" timeline entry — the
        // request happened when the customer asked, not when the pair went out.
        // Stamping the send instant made every timeline read "requested and
        // sent in the same minute". (Spec-conformance review.)
        requestedAt: order.createdAt || null,
        // The request-clearing patch, carried INTO the atomic update.
        orderPatch: Object.fromEntries(Object.entries(patch).map(([k, v]) => [`orders/${order.id}/${k}`, v])),
        // `now` is the same instant the patch writes to displayRefilledAt,
        // which is what displayPairCore's replay reads — one transition, one
        // instant, whichever record it is read from.
        at: now,
      });
      if (!res.ok) {
        // The atomic write failed, so NOTHING landed — not the rows, not the
        // order. Falling through to a bare updateOrder here would resolve the
        // task while the wall's record still shows the old pair, which is the
        // split this change exists to remove. Tell the operator and stop.
        console.warn(`Display send failed for #${order.id}: ${res.message}`);
        window.alert(`The display record could not be saved (${res.message}). Nothing was changed — try again.`);
        return;
      }
      if (res.warning) console.warn(res.warning);
      // S70 marker kept for a division send: it stops counting once the slot above is live, and it
      // is the fallback if the slot write did not land.
      if (divisionSendN !== null) {
        recordDivisionSend({
          division: order.displayDivision, productId: order.productId,
          productName: order.productName || "", size: String(refillSize),
          bookedHub: rowHub, orderId: order.id, at: now,
        }).catch(() => {});
      }
    } else {
      // Stock Depleted, an undo, clothing, Pine, and a footwear refill with no
      // size to record: the write this has always been. (Product-level
      // depletion blocking was retired — a "stock depleted" resolution no
      // longer flags the product un-orderable; it only resolves this task and
      // feeds Insights below.)
      updateOrder(order.id, patch);
      // The display SLOT, byte-for-byte the write that was here before the
      // ledger existed. Clothing and Pine partner refills still set the shop's
      // slot, so the count card and the marker see exactly what they saw.
      if (status === "refilled" && refillSize && rowStore && order.productId) {
        setDisplaySlot({
          store: rowStore, productId: order.productId,
          productName: order.productName || "",
          size: String(refillSize),
          bookedHub: rowHub,
          // `now` is the same instant this patch writes to displayRefilledAt,
          // which is what displayPairCore's replay reads — one transition, one
          // instant, whichever of the two records it.
          source: "display_refill", orderId: order.id, at: now,
        }).catch(() => {});
      }
      // S70: a DIVISION "Display refill" names no shop, so the lines above
      // write no slot and the assistant view had nothing to mark until a wall
      // walk. The picked size is recorded per division for the marker only.
      if (status === "refilled" && refillSize && !rowStore && order.productId && isDivisionDisplayRequest(order)
          && productIsFootwear(resolveProductById(order.productId))) {
        recordDivisionSend({
          division: order.displayDivision, productId: order.productId,
          productName: order.productName || "", size: String(refillSize),
          bookedHub: rowHub, orderId: order.id, at: now,
        }).catch(() => {});
      }
    }

    // Stock-deplete: append an insights_log entry so the Stock Depleted tab
    // can show past-day counts. Without this, the tab only ever sees today's
    // events because orders/{id} gets overwritten when the daily orderNumber
    // counter wraps. Mirrors the action="out_of_stock" pattern used by OOS
    // Tracker. dedupeByOrderNumber + composite key handle re-fires. This stays a
    // separate best-effort append (a push, not part of the atomic update above);
    // a lost insight entry never affects whether a product is orderable.
    if (status === "stockDepleted") {
      logInsight({
        timestamp:        now,
        // productId joins analytics on the durable key; see the note at the
        // checkout logInsight site. Older events fall back to productName.
        // ?? null keeps the key present for legacy orders (RTDB drops undefined).
        productId:        order.productId ?? null,
        productName:      order.productName,
        productCategory:  order.productCategory || "",
        productType:      order.productType || "sneaker",
        size:             order.size,
        customerName:     order.customerName,
        customerPhone:    order.customerPhone,
        orderNumber:      order.id,
        action:           "stock_depleted",
        placedAtHub:      order.placedAtHub || order.hub || "hub1",
        destShop:         order.destShop ?? null,
        displayRefilledBy: selectedHub,
      });
    }
  };
  // Reverse a refill resolution — clears status + both timestamps + by-hub so
  // the task reappears in the active list. Leaves displayRefillScheduledAt
  // alone so the original 15-min window resumes from where it was.
  const undoDisplayRefill = async (order) => {
    const now = serverNowIso();
    // ── CLAUSE 1 REACHES THE UNDO TOO ──────────────────────────────────────
    // An undo RE-OPENS this order's refill task: it nulls displayRefillStatus
    // and deliberately leaves displayRefillScheduledAt, so the wall is owed a
    // pair again. That makes it a second-opener, and it had no guard — so if a
    // newer request was raised for the same wall while this one read as
    // "refilled", undoing produced two open tasks and two pairs would be walked
    // to one wall.
    //
    // Refused rather than silently skipped, because an undo is a deliberate
    // operator action and they need to know why nothing happened — and the
    // message names the order to look at instead of sending them hunting.
    // (Spec-conformance review.)
    const undoStore = requestStoreFor(order);
    // Read now as well: the live mirror may not have answered yet.
    const fresh = await readOpenIndexSoon({ store: undoStore, division: order.displayDivision }, order.productId, whNet);
    const undoBlockers = otherOpenDisplayRequests(withIndexedRequests(guardOrders, fresh), { store: undoStore, division: order.displayDivision, productId: order.productId, exceptId: order.id, network: whNet });
    if (undoBlockers.length) {
      window.alert(`Order #${undoBlockers[0].id} already has an open display request for this shoe${undoStore ? ` at ${SHOP_LABELS[undoStore] || undoStore}` : ""}. Undoing this one would send a second pair to the same wall — resolve that task instead. Nothing was changed.`);
      return;
    }
    // THE SAME READINESS GATE THE SEND HAS, for the same reason and in the
    // opposite direction. An unanswered subscription and an empty ledger are
    // the same null, so an undo before the node answers would find no rows,
    // reset the order to unrefilled and leave the row OPEN — and the next send
    // would then open a second beside it. The `console.warn` in the loop below
    // could never fire, because the loop body never ran.
    // (Independent second-brain review.)
    if (!displayRowsState.settled || displayRowsState.error) {
      window.alert("The display records have not loaded yet — give it a moment and undo again. Nothing was changed.");
      return;
    }
    // An undo says the pair did NOT go on the wall after all, so the row that
    // send opened is CANCELLED — closed with a reason, never deleted. Without
    // this the ledger would keep asserting a display that the operator has just
    // taken back, and the Duplicate tab would show it as a second pair the next
    // time a real one goes out. Found by the row's own requestOrderId; a row
    // opened by a wall walk has none and is untouched.
    // S94: a division send stored its row under one shop of the division, so look at both.
    const undoRowStores = displaySlotStoreFor(order)
      ? [displaySlotStoreFor(order)]
      : (isDivisionDisplayRequest(order)
        ? registryListLocations(whNet, { type: "store", section: order.displayDivision }).map((l) => l.id) : []);
    const openForOrder = undoRowStores
      .flatMap((st) => openRowsFor(displayRows, st, order.productId))
      // Order numbers are reused daily: a row for the same number but opened BEFORE this order
      // existed belongs to an older order (S94 review).
      .filter((r) => r.requestOrderId === order.id
        && !(Date.parse(order.createdAt || "") > (Date.parse(r.openedAt || "") || 0)));
    let closedSoFar = 0;
    for (const row of openForOrder) {
      // eslint-disable-next-line no-await-in-loop
      const res = await closeDisplayRow({ rows: displayRows, row, reason: "cancelled", via: "undo",
                                          detail: { reason: "cancelled", orderId: order.id }, at: now });
      if (!res.ok) {
        // STOP, exactly as the send path does. Warning and carrying on let the
        // order reset to "not refilled" while the row stayed OPEN — a wall with
        // a record for a task the app now treats as unresolved, and no visible
        // error. It self-heals on the next send (which closes every open row
        // for that wall) but until then it is the very state this ledger exists
        // to prevent. (CodeRabbit.)
        console.warn(`Undo could not close display row ${row.rowId}: ${res.message}`);
        // The message names what actually happened. An earlier version said
        // "nothing was changed", which is untrue once an earlier row in the
        // loop has already closed — and it is the ORDER that is being reopened,
        // while the ROW is being closed. (Adversarial review of the fix round.)
        window.alert(closedSoFar
          ? `Part of this undo did not save (${res.message}). ${closedSoFar} display record${closedSoFar === 1 ? " was" : "s were"} already closed and the order was NOT reopened — try the undo again.`
          : `The display record could not be closed (${res.message}). Nothing was changed — try again.`);
        return;
      }
      closedSoFar++;
    }
    updateOrder(order.id, {
      displayRefillStatus:          null,
      displayRefilledAt:            null,
      displayRefillStockDepletedAt: null,
      displayRefilledBy:            null,
      updatedAt:                    now,
    });
    // S70: the pair did not go out, so the sent-display marker it left goes too.
    if (isDivisionDisplayRequest(order)) {
      clearDivisionSend({ division: order.displayDivision, productId: order.productId, orderId: order.id }).catch(() => {});
    }
  };

  // ── Display Refills data (Phase 9 / 9.5) ─────────────────────────────────
  // Hooks for refills (nowTick, dueRefills) live at the top of this function
  // alongside the other hoisted hooks — see the Rules-of-Hooks note above.
  const refillsBadge = dueRefills.length;

  // ── Clothing refill (CR) batches — per CR hub: hub2 = PE/Trophy, hub3 = Pine ──
  // Hook + helpers (clothingActiveBatches/Completed, CANONICAL_SIZE_ORDER,
  // sizeRank) live at the top of this function alongside the other hoisted
  // hooks — see the Rules-of-Hooks note above.
  const clothingBadge = clothingActiveBatches.length;

  // ── Layby badges (warehouse side) ────────────────────────────────────────
  // Pull requests now live in the MAIN queue, so this tab's badge = parcels
  // awaiting scan-in (Receiving) for this hub — the tab's remaining job.
  // Missing-in-transit exceptions get the louder banner above the tabs.
  const laybyHubOf = (x) => storageHubOf(x, whNet);
  const laybyBadge = laybys.filter(l =>
    laybyHubOf(l) === selectedHub && (l.status || LAYBY_STATUS.IN_TRANSIT) === LAYBY_STATUS.IN_TRANSIT
  ).length;

  // PER-SIZE CR FULFIL (Approach B). plan = { qtys:{orderId:qty}, rejects:{orderId:true} }.
  // For each still-pending line: qty>0 → fire a REAL hub2→store transfer_out then
  // mark it available (recording the sent qty); rejected → mark rejected; else leave
  // pending. One insights_log entry per resolved line (action "ready"/"out_of_stock")
  // so historical Insights + the OOS Tracker see it, exactly as before.
  // Returns { ok, fail, errors[] } so the sheet can surface partial failures.
  const fulfillCRBatch = async (batch, plan) => {
    // Shadow previews are never fulfillable — hard guard in case any UI path
    // slips one through (the card itself renders read-only).
    if (batch?.shadow) return { ok: 0, fail: 0, errors: ["Shadow preview — enable Live Mode to fulfil"] };
    // A phone Junid has quarantined sends and rejects nothing (src/device/deviceRejects.js).
    if (await thisDevicePaused()) return { ok: 0, fail: batch.items.filter(it => !it.status).length, errors: [PAUSED_MESSAGE] };
    const now = serverNowIso();
    const store = batch.destShop;
    // SIZES SIDE BY SIDE (S25-FASTSAVE, Junid 5 Dec 2026: "every action must
    // feel instant"). Each line below is one size of one order: its own live
    // read, its own movement(s) on its own cells, its own order write — the
    // SAME code as before, unchanged. Run one after another that was ~2 s a
    // size on a weak signal; now different sizes run at the same time
    // (runPerCell) and Send waits for the slowest. Two lines of the SAME size
    // share a lane and still run in order, exactly as before (they plan from
    // the same hub count). A deactivated product goes one line at a time, so
    // its first arrival reactivates it once, as before (#1108 review).
    const one = async (it) => {
      let ok = 0, fail = 0; const errors = [];
        // A line whose split was LOCKED by a prior partial attempt (of this same gen) is
        // driven by that locked plan, not the freshly-entered qty — see the split below.
        const locked = it.planGen === it.gen && it.planCountedQty != null;
        let qty = locked
          ? (it.planCountedQty + it.planUncountedQty)
          : Math.max(0, Math.floor(plan.qtys?.[it.orderId] || 0));
        const reject = !locked && !!plan.rejects?.[it.orderId];
        if (qty > 0) {
          if (!store) { fail++; errors.push(`${formatSize(it.size)}: no destination shop on this request`); return { ok, fail, errors }; }
          // STALE-QTY CLAMP (review 2026-07-13): the engine may auto-resize an
          // order between render and this tap. Re-read the live quantity and
          // never send more than the request currently asks — the entered
          // number was captured against a card that may have shrunk.
          if (!locked) {
            try {
              const liveQ = (await get(ref(database, `orders/${it.orderId}/qty`))).val();
              if (typeof liveQ === "number" && liveQ >= 0 && qty > liveQ) qty = liveQ;
              if (qty <= 0) { errors.push(`${formatSize(it.size)}: request was resized to 0 — refresh`); fail++; return { ok, fail, errors }; }
            } catch { /* offline read — proceed with entered qty; movement idempotency still guards */ }
          }
          const from = it.placedAtHub || fallbackHub(whNet, batch.destShop, "hub2");
          // SILENT SPLIT: whatever the hub has COUNTED for this size goes as a real
          // hub→shop transfer (deducts the hub); any OVERAGE is booked as an uncounted
          // add to the shop (received — +shop, no deduction, the units weren't in the
          // system). The warehouse just typed a number and hit Send; it never sees this.
          // The split is derived from the LIVE hub cell, so on a RETRY we must reuse the
          // split LOCKED by the first attempt (below) — never re-derive it from a hub cell
          // that a concurrent writer may have changed, which would misalign the per-leg
          // idempotency keys and double-/under-count.
          let countedQty, uncountedQty;
          if (locked) {
            countedQty = it.planCountedQty;
            uncountedQty = it.planUncountedQty;
          } else {
            const availHere = Number(crHubCells?.[batch.productId]?.[it.size]?.qty) || 0;
            countedQty = Math.min(qty, Math.max(0, availHere));
            uncountedQty = qty - countedQty;
          }
          // Fire both legs INDEPENDENTLY (a failed counted leg must not block the
          // uncounted overage). Each movementId is idempotent per line+gen, so re-tapping
          // Send after a transient failure completes the rest without double-moving stock.
          let sentCounted = 0, sentUncounted = 0, legErr = null;
          if (countedQty > 0) {
            const r = await runCRLeg(() => fireCRRefill({ store, productId: batch.productId, size: it.size, qty: countedQty, from, actorRole: crActorRole, orderId: it.orderId, createdAt: crLineCreatedAt(it, batch), gen: it.gen }));
            if (r.ok) sentCounted = countedQty; else legErr = r;
          }
          if (uncountedQty > 0) {
            const r = await runCRLeg(() => fireCRUncounted({ store, productId: batch.productId, size: it.size, qty: uncountedQty, actorRole: crActorRole, orderId: it.orderId, createdAt: crLineCreatedAt(it, batch), gen: it.gen }));
            if (r.ok) sentUncounted = uncountedQty; else legErr = r;
          }
          const sent = sentCounted + sentUncounted;
          // Once the counted leg lands (hub mutated), lock in exactly what was sent — a
          // re-split of the now-drained hub would double-count. Otherwise leave the line
          // pending AND persist the split (below) so the retry reuses it verbatim.
          const hubMutated = sentCounted > 0;
          if (sent === qty || hubMutated) {
            ok++;
            // AWAITED (review 2026-07-13): the status write must land before this
            // function returns — the engine's scan treats an unresolved order
            // whose source just emptied as withdrawable, and a fire-and-forget
            // write here widens that race for no benefit.
            await updateOrder(it.orderId, { clothingRefillStatus: "available", clothingRefilledQty: sent, clothingRefilledCountedQty: sentCounted, clothingRefilledUncountedQty: sentUncounted, clothingRefilledAt: now, clothingOutOfStockAt: null, clothingOutOfStockByUid: null, clothingOutOfStockDeviceId: null, clothingOutOfStockDeviceAtMs: null, clothingRefilledBy: selectedHub, clothingUncounted: sentUncounted > 0, clothingPlanGen: null, clothingPlanCountedQty: null, clothingPlanUncountedQty: null, updatedAt: now });
            logInsight({ timestamp: now, productId: batch.productId ?? null, productName: batch.productName, productCategory: "", productType: "clothing", size: it.size, qty: sent, customerName: "Shop Refill", customerPhone: null, orderNumber: it.orderId, action: "ready", placedAtHub: it.placedAtHub || fallbackHub(whNet, batch.destShop, "hub2"), destShop: batch.destShop ?? null });
            if (sent < qty) errors.push(`${formatSize(it.size)}: only ${sent}/${qty} sent — re-request the remaining ${qty - sent}`);
          } else {
            // Nothing moved at the hub → leave pending for an idempotent re-tap, and LOCK
            // this split so the retry reuses it even if the hub cell changes in between.
            fail++;
            if (!locked) await settleOrderWrite(updateOrder(it.orderId, { clothingPlanGen: it.gen, clothingPlanCountedQty: countedQty, clothingPlanUncountedQty: uncountedQty, updatedAt: now }));
            errors.push(`${formatSize(it.size)}: ${legErr && legErr.reason === "insufficient_stock" ? `only ${legErr.available} at ${HUB_LABELS[from] || "the hub"}` : (legErr && legErr.reason) || "transfer failed"}`);
          }
        } else if (reject) {
          // Reject is a flag-only write (no stock) — allowed without a stockRole.
          // clothingOutOfStockByUid: WHO pressed it (2026-09-23), the same account
          // Central's queue records as resolvedBy. The hourly scan copies it onto
          // the request it closes, so the refusal write-off can name the person.
          // clothingOutOfStockDeviceId (2026-09-25): WHICH PHONE. The account
          // alone cannot say — accounts are shared. The scan copies it onto the
          // request it closes, so the write-off names the phone as well.
          ok++;
          const rej = countReject({ kind: "clothing", ref: it.orderId, hub: it.placedAtHub || fallbackHub(whNet, batch.destShop, "hub2"), productId: batch.productId, size: it.size });
          await settleOrderWrite(updateOrder(it.orderId, { clothingRefillStatus: "rejected", clothingOutOfStockAt: now, clothingOutOfStockByUid: auth.currentUser?.uid || null, clothingOutOfStockDeviceId: rej.deviceId, clothingOutOfStockDeviceAtMs: rej.atMs, clothingRefilledAt: null, clothingRefilledQty: null, clothingRefilledBy: selectedHub, updatedAt: now }));
          logInsight({ timestamp: now, productId: batch.productId ?? null, productName: batch.productName, productCategory: "", productType: "clothing", size: it.size, qty: it.qty, customerName: "Shop Refill", customerPhone: null, orderNumber: it.orderId, action: "out_of_stock", placedAtHub: it.placedAtHub || fallbackHub(whNet, batch.destShop, "hub2"), destShop: batch.destShop ?? null, byUid: rej.uid, deviceId: rej.deviceId });
        }
        // qty 0 & not rejected → left pending for a later pass.
      return { ok, fail, errors };
    };
    const todo = batch.items.filter((it) => !it.status);                // already resolved lines are skipped
    // One at a time when the product is deactivated — or not loaded yet, so
    // its state is unknown (CodeRabbit, #1122).
    const crProduct = products.find((p) => p.id === batch.productId);
    const tallies = await runPerCell(todo, (it) => stockSizeKey(it.size), one, (!crProduct || crProduct.deactivated) ? { concurrency: 1 } : undefined);
    let ok = 0, fail = 0; const errors = [];
    tallies.forEach((t, i) => {
      if (t && typeof t.ok === "number") { ok += t.ok; fail += t.fail; errors.push(...t.errors); return; }
      fail++; errors.push(`${formatSize(todo[i].size)}: ${(t && t.error) || "transfer failed"} — retry`);   // a throw (runPerCell caught it)
    });
    return { ok, fail, errors };
  };
  // Undo a resolved batch — reverse the REAL stock for every fulfilled line
  // (store→hub2). A line's flags are cleared ONLY if its reversal succeeded (or it
  // never moved stock): a refused reversal (e.g. the shop already sold the units)
  // keeps the line resolved so re-fulfil can't double-deduct the hub. Each cleared
  // line bumps clothingRefillGen, giving the next fulfil cycle fresh idempotency
  // keys. Returns { ok, fail, errors } for the button to surface.
  const undoClothingRefill = async (batch) => {
    const now = serverNowIso();
    let ok = 0, fail = 0; const errors = [];
    for (const it of batch.items) {
      if (it.status === "available" && (it.refilledQty || 0) > 0 && batch.destShop) {
        // Reverse each leg by its own qty: the COUNTED portion goes store→hub (like a
        // normal undo); the UNCOUNTED portion is DESTROYED via a negative adjustment
        // (admin-only per rules), since it was created from nothing on the way out.
        // Legacy lines (fulfilled before the split existed) carry no split fields — fall
        // back to the whole qty being counted, or uncounted if the old flag was set.
        const hasSplit  = it.refilledCountedQty != null || it.refilledUncountedQty != null;
        const countedQ   = hasSplit ? (it.refilledCountedQty || 0)   : (it.uncounted ? 0 : it.refilledQty);
        const uncountedQ = hasSplit ? (it.refilledUncountedQty || 0) : (it.uncounted ? it.refilledQty : 0);
        if (uncountedQ > 0 && crActorRole !== "admin") {
          fail++;
          errors.push(`${formatSize(it.size)}: undoing an uncounted send needs an admin`);
          continue;                                              // keep resolved — don't leave phantom stock
        }
        let legFail = null;
        if (countedQ > 0) {
          const r = await runCRLeg(() => reverseCRRefill({ store: batch.destShop, productId: batch.productId, size: it.size, qty: countedQ, hub: it.placedAtHub || fallbackHub(whNet, batch.destShop, "hub2"), orderId: it.orderId, createdAt: crLineCreatedAt(it, batch), gen: it.gen, actorRole: crActorRole }));
          if (!r.ok) legFail = r;
        }
        if (uncountedQ > 0 && !legFail) {
          const r = await runCRLeg(() => reverseCRUncounted({ store: batch.destShop, productId: batch.productId, size: it.size, qty: uncountedQ, orderId: it.orderId, createdAt: crLineCreatedAt(it, batch), gen: it.gen, actorRole: crActorRole }));
          if (!r.ok) legFail = r;
        }
        if (legFail) {
          fail++;
          errors.push(`${formatSize(it.size)}: ${legFail.reason === "insufficient_stock" ? `shop only has ${legFail.available} left` : (legFail.reason) || "reverse failed"}`);
          continue;                                              // keep the line resolved — stock stands
        }
      }
      ok++;
      updateOrder(it.orderId, { clothingRefillStatus: null, clothingRefilledAt: null, clothingRefilledQty: null, clothingRefilledCountedQty: null, clothingRefilledUncountedQty: null, clothingUncounted: null, clothingPlanGen: null, clothingPlanCountedQty: null, clothingPlanUncountedQty: null, clothingOutOfStockAt: null, clothingOutOfStockByUid: null, clothingOutOfStockDeviceId: null, clothingOutOfStockDeviceAtMs: null, clothingRefilledBy: null, clothingRefillGen: (it.gen || 0) + 1, updatedAt: now });
    }
    return { ok, fail, errors };
  };

  // The ON HOLD box is gone (Junid 26 Nov 2026); kept empty so nothing renders it.
  const onHoldOrders = [];

  const queueFilters = [
    { key:"incoming",     label:"Incoming",     count: hubOrders.filter(o=>o.status===STATUS.INCOMING).length },
    { key:"ready",        label:"Ready",        count: hubOrders.filter(o=>o.status===STATUS.READY).length },
    { key:"out_of_stock", label:"Out of Stock", count: hubOrders.filter(o=>o.status===STATUS.OUT_OF_STOCK).length },
    { key:"all",          label:"All",          count: hubOrders.filter(o=>o.status!==STATUS.COMING_TOMORROW).length },
  ];

  // Queue date-of resolver — adapts to the active filter so each section
  // groups by its most meaningful date.
  const queueDateOf = (o) => {
    if (filter === "ready")        return o.readyAt;
    if (filter === "out_of_stock") return o.outOfStockAt;
    return o.createdAt; // incoming + all
  };

  // OLDEST WAITING ORDER ON TOP (Junid, 23 Dec 2026): website and store orders in one list by the time they
  // came in, a new one joining at the bottom (utils/hubQueueOrder.js).
  const webWaitingPick = (o) => o.channel === "online" && o.status === STATUS.INCOMING;
  const filtered = hubOrders
    .filter(o => filter === "all" ? o.status !== STATUS.COMING_TOMORROW : o.status === filter)
    .sort(compareHubQueue(queueDateOf));

  // Tally for the incoming pill at top right
  const incomingCount = hubOrders.filter(o => o.status === STATUS.INCOMING).length;

  // Tab set for the active hub — shared by the mobile strip and the desktop rail.
  // WHICH tabs comes from warehouseTabKeys (utils/sectionRouting.js) — the same
  // list the push deep link checks a tab against, so a link can never persist a
  // tab this hub does not render. hubC: the queue alone. A CR hub (Hub 2, Hub
  // 3, the Concrete Stockroom): all four. Hub 1: no CR Orders.
  const tabMeta = { queue: ["Order Queue", null], clothing: ["CR Orders", clothingBadge], refills: ["Display Refills", refillsBadge], layby: ["Layby", laybyBadge], marathon: ["Marathon", (({ hub1, hub2 }) => hub1 + hub2)(countByDest(hub3PullOpen || {})) || null], concrete: ["Concrete", concreteCount(pineDesignerOpen || {}, selectedHub) || null] };
  const tabDefs = warehouseTabKeys(whNet, selectedHub).map((key) => [key, ...tabMeta[key]]);

  // ON-HOLD card — actionable next-day follow-up list, shared by both layouts.
  const onHoldCard = (
    <>
      {onHoldOrders.length > 0 && (
        <div style={{ margin:"0 13px 10px", background:"rgba(20,40,100,.3)", border:"1px solid rgba(60,110,255,.3)", borderRadius:14, padding:"13px 14px" }}>
          <div onClick={() => setOnHoldExpanded(e => !e)} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", cursor:"pointer" }}>
            <div style={{ display:"flex", alignItems:"center", gap:10 }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 4px rgba(60,110,255,.5))" }}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              <div style={{ fontSize:14, fontWeight:700, color:"#4A7FFF", letterSpacing:"0.3px" }}>ON HOLD</div>
              <div style={{ width:28, height:28, borderRadius:"50%", background:"rgba(60,110,255,.25)", display:"flex", alignItems:"center", justifyContent:"center", fontSize:12, fontWeight:700, color:"#6A9FFF", boxShadow:"0 0 8px rgba(60,110,255,.4)" }}>{onHoldOrders.length}</div>
              <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", lineHeight:1.4 }}>Next-day<br/>follow-up</div>
            </div>
            <div style={{ fontSize:12, color:"#4A7FFF", fontWeight:600 }}>{onHoldExpanded ? "Hide ∧" : "Show all ∨"}</div>
          </div>
          {!onHoldExpanded && onHoldOrders[0] && (
            <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,.06)" }}>
              <ProductPhoto productId={onHoldOrders[0].productId} product={whProductsById[onHoldOrders[0].productId]} url={onHoldOrders[0].productPhotoUrl} photo={onHoldOrders[0].productPhoto} size={44} radius={8}/>
              <div style={{ fontSize:13, fontWeight:700, color:"#4A7FFF" }}>#{onHoldOrders[0].id}</div>
              <div style={{ fontSize:13, color:"rgba(255,255,255,.8)", flex:1 }}>{onHoldOrders[0].productName}{onHoldOrders[0].size ? ` — Size ${onHoldOrders[0].size}` : ""}</div>
              {onHoldOrders.length > 1 && <div style={{ fontSize:12, color:"#4A7FFF", fontWeight:600 }}>+{onHoldOrders.length - 1} more</div>}
            </div>
          )}
          {onHoldExpanded && (
            <div style={{ marginTop:10, paddingTop:10, borderTop:"1px solid rgba(255,255,255,.06)", display:"flex", flexDirection:"column", gap:10 }}>
              {onHoldOrders.map(order => (
                <div key={order.id} style={{ background:"rgba(60,110,255,.05)", border:"1px solid rgba(60,110,255,.15)", borderRadius:12, padding:12, display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                  <ProductPhoto productId={order.productId} product={whProductsById[order.productId]} url={order.productPhotoUrl} photo={order.productPhoto} size={40} radius={8}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontWeight:800, color:"#6A9FFF", fontSize:14 }}>#{order.id}</div>
                    <div style={{ fontWeight:600, fontSize:13 }}>{order.productName}{order.size ? ` — Sz ${order.size}` : ""}</div>
                    <div style={{ color:"#555", fontSize:11 }}>{order.customerName}</div>
                  </div>
                  <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                    {/* A2 (stock-integrity): "Available" is a dispatch — route it through the
                        SAME transfer-then-status path as Mark-as-Sent (it previously flipped the
                        status directly and never moved stock, one of the −534 leak paths).
                        No label here — PR #92 removed auto-print on this path on purpose. */}
                    <button onClick={() => markSentWithTransfer(order)} style={{ background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.3)", color:"#4ACA7A", borderRadius:8, padding:"6px 10px", fontSize:11, fontWeight:700, cursor:"pointer" }}>Available</button>
                    <button onClick={() => updateStatus(order, STATUS.OUT_OF_STOCK)} style={{ background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B", borderRadius:8, padding:"6px 10px", fontSize:11, fontWeight:700, cursor:"pointer" }}>Still OOS</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );

  // Active-tab content — shared by the mobile column and the desktop main pane.
  const content = (
    <>
      {mainTab === "queue" && (
        <>
          {/* PILLS */}
          <div className="wh-qtabs">
            <ChipTabs label="Order status" value={filter} onChange={setFilter} items={queueFilters.map((t) => ({ id:t.key, label:t.label, count: t.count > 0 ? t.count : undefined }))} max={3} />
          </div>

          {laybyPhoto && <GalleryLightbox photos={laybyPhoto} onClose={() => setLaybyPhoto(null)}/>}
          {/* ORDER CARDS — grouped by day, last 3 days only (Phase 10) */}
          <div style={{ padding:"0 var(--id-edge)" }}>
            {/* This hub's daily shelf checks (Junid, 24 Nov 2026). Website picks still to be pulled are NOT
                repeated in a box of their own (Junid, 24 Nov 2026 evening): they are in the list below, in the
                Today group whatever day they came in, bold, with their three-letter code and waiting time. */}
            {/* SHELF CHECK card removed (Junid, 26 Nov 2026 11:15: routine off everywhere). */}
            <DayCollapsible
              sectionKey={`wh-${filter}`}
              items={filtered}
              dateOf={(o) => hubQueueDay(o, (x) => leadsInToday(x, webWaitingPick, queueDateOf, serverNowIso()), queueDateOf, serverNowIso())}
              columns={isWide ? 2 : 1}
              // Cards here are STATEFUL now (TomorrowActionButton holds a
              // Central probe); the date-index fallback key would hand one
              // row's probe state to its neighbour when the list shifts.
              // A layby row keys on its PULL: a pending pull's date is "now" on
              // every render, so a date key would remount its card each tick and
              // drop a half-typed reject reason (CodeRabbit, #830).
              keyOf={(o) => (o.isLayby ? `layby:${o._pull?.pullId || o._pull?.key || o.id}` : `${queueDateOf(o) || ""}:${o.id}`)}
              hold={filter}
              overflowing={(o) => menuOpenId === o.id || pickerOpenId === o.id}
              emptyMessage="No orders in the last 3 days."
              loading={liveOrders.settled === false}
              failed={liveOrders.error === true}
              renderItem={(order) => {
            // Layby pull request — render the real PullCard inline (same L-xxxxx
            // invoice + Sent/Reject/Return); it actions via markPullSent, never the
            // order print flow.
            if (order.isLayby) {
              return (
                <PullCard pull={order._pull} selectedHub={selectedHub} nowMs={nowTick}
                  productsById={whProductsById} onOpenPhoto={setLaybyPhoto}
                  onSent={()   => { setPrintToast({ kind:"ok", text:`${order.id} marked sent to store.` }); setTimeout(() => setPrintToast(null), 4000); }}
                  onReject={() => { setPrintToast({ kind:"ok", text:`${order.id} rejected — store notified.` });  setTimeout(() => setPrintToast(null), 4000); }}
                  onReturn={() => { setPrintToast({ kind:"ok", text:`${order.id} returned to stock.` });          setTimeout(() => setPrintToast(null), 4000); }}/>
              );
            }
            const status = order.status;
            const incoming = status === STATUS.INCOMING;
            const ready    = status === STATUS.READY;
            const oos      = status === STATUS.OUT_OF_STOCK;
            // A website pick still to be pulled: its code is the headline of the red box, not the header (Junid, 24 Nov 2026, 21:05).
            const webPick  = order.channel === "online" && incoming;
            // Card backgrounds + bar by status
            const cardBg = incoming ? "rgba(15,25,60,.5)"
                          : ready   ? "rgba(0,30,15,.4)"
                          : oos     ? "rgba(40,10,10,.4)"
                                    : "rgba(6,9,20,1)";
            const cardBorder = incoming && order.channel === "online" ? "2px solid #FF453A"
                              : incoming ? "1px solid rgba(60,110,255,.2)"
                              : ready   ? "1px solid rgba(0,180,80,.15)"
                              : oos     ? "1px solid rgba(200,40,40,.15)"
                                        : "1px solid rgba(255,255,255,.07)";
            const barColor = incoming ? "rgba(60,110,255,.8)"
                            : ready   ? "rgba(0,180,80,.8)"
                            : oos     ? "rgba(200,40,40,.8)"
                                      : "rgba(200,140,0,.8)";
            const chipBg = incoming ? "rgba(60,110,255,.15)" : ready ? "rgba(0,180,80,.12)" : oos ? "rgba(200,40,40,.12)" : "rgba(255,255,255,.05)";
            const chipColor = incoming ? "#6A9FFF" : ready ? "#4ACA7A" : oos ? "#FF6B6B" : "#888";
            const chipLabel = incoming ? "Incoming" : ready ? "Ready" : oos ? "Out of Stock" : (STATUS_CONFIG[status]?.label || status);
            // The card's identity for a push focus marker: id AND createdAt,
            // because order numbers are recycled daily and the bare id would
            // ring an unrelated card from a previous day at the same number.
            const cardKey = orderCardKey(order.id, order.createdAt);
            const focused = focusOrderKey != null && focusOrderKey === cardKey;
            return (
              <div data-order-card={cardKey}
                   style={{ borderRadius:14, overflow:"hidden", position:"relative", background:cardBg,
                            border: focused ? "1px solid rgba(74,127,255,.95)" : cardBorder,
                            boxShadow: focused ? "0 0 0 3px rgba(74,127,255,.35)" : undefined,
                            transition:"box-shadow .25s ease, border-color .25s ease" }}>
                {/* color bar */}
                <div style={{ position:"absolute", left:0, top:0, bottom:0, width:3, background:`linear-gradient(180deg,transparent,${barColor},transparent)` }}/>
                <div style={{ padding:"12px 12px 12px 16px", display:"flex", alignItems:"flex-start", gap:11 }}>
                  <ProductPhoto productId={order.productId} product={whProductsById[order.productId]} url={order.productPhotoUrl} photo={order.productPhoto} size={60} radius={10}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:4 }}>
                      {!webPick && <div style={{ fontSize:13, fontWeight:800, color:"#4A7FFF", letterSpacing:"0.5px" }}>#{order.id}</div>}
                      <div style={{ fontSize:10, fontWeight:600, padding:"2px 8px", borderRadius:10, display:"flex", alignItems:"center", gap:4, background:chipBg, color:chipColor }}>
                        {incoming && <span style={{ width:5, height:5, borderRadius:"50%", background:"#4A7FFF", boxShadow:"0 0 3px #4A7FFF", display:"inline-block" }}/>}
                        {chipLabel}
                      </div>
                      {ready ? (
                        // Ready-tab ⋮ menu — reprint the dispatch label if the original
                        // auto-print was lost to a printer trip (print-only; no re-deduct).
                        // Styled as a clearly tappable bordered control, not a faint dot.
                        <div style={{ marginLeft:"auto", position:"relative" }}>
                          <button onClick={() => setMenuOpenId(menuOpenId === order.id ? null : order.id)}
                                  aria-label="Order actions"
                                  style={{ display:"flex", alignItems:"center", justifyContent:"center", minWidth:34, height:28, background:"rgba(74,202,128,.14)", border:"1px solid rgba(74,202,128,.45)", borderRadius:8, color:"#4ACA7A", fontSize:18, fontWeight:800, lineHeight:1, cursor:"pointer", padding:"0 8px" }}>⋮</button>
                          {menuOpenId === order.id && (
                            <>
                              {/* click-away backdrop */}
                              <SheetBack onClose={() => setMenuOpenId(null)} />
                              <div onClick={() => setMenuOpenId(null)} style={{ position:"fixed", inset:0, zIndex:40 }}/>
                              <div style={{ position:"absolute", right:0, top:32, zIndex:50, minWidth:160, background:"var(--r3-box, #0d1322)", border:"1px solid rgba(255,255,255,.14)", borderRadius:10, boxShadow:"0 8px 24px rgba(0,0,0,.5)", overflow:"hidden" }}>
                                <button onClick={() => reprintDispatchLabel(order)}
                                        style={{ display:"flex", alignItems:"center", gap:8, width:"100%", padding:"11px 13px", background:"none", border:"none", color:"#fff", fontSize:12.5, fontWeight:600, textAlign:"left", cursor:"pointer" }}>
                                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                                  Reprint label
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      ) : (
                        <div style={{ marginLeft:"auto", color:"rgba(255,255,255,.2)", fontSize:16 }}>···</div>
                      )}
                    </div>
                    {/* A website pick still to be pulled: red, bold, with how long it has waited (Junid, 24 Nov 2026). */}
                    {webPick && <WebOrderBanner since={order.createdAt} code={order.id} />}
                    {/* Moved here by the system from another place (Junid, 26 Nov 2026). */}
                    {order.movedNote && <div data-testid="moved-note" style={{ display:"inline-block", margin:"4px 0 6px", padding:"3px 9px", borderRadius:8, fontSize:12, fontWeight:800, color:"#FBBF24", background:"rgba(251,191,36,.12)", border:"1px solid rgba(251,191,36,.35)" }}>{order.movedNote}</div>}
                    <div style={{ fontSize: webPick ? 17 : 15, fontWeight: webPick ? 800 : 600, color:"#fff" }}>{order.productName}{order.size ? ` — Size ${order.size}` : ""}{order.qty > 1 ? ` × ${order.qty}` : ""}</div>
                    <div style={{ fontSize:11, color:"rgba(255,255,255,.4)", marginTop:3, display:"flex", alignItems:"center", gap:4 }}>
                      <svg width="10" height="10" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      {order.customerName}{order.customerPhone ? ` · ${order.customerPhone}` : ""}
                    </div>
                    {/* A website order the hub already marked Out of Stock once —
                        escalation round 2 (docs/ONLINE-ORDERS.md § Escalation). */}
                    {/* A website order swapped after the hub sent this pair (scripts/lib/swap-line.mjs). */}
                    {order.channel === "online" && order.returnToShelf && !order.returnToShelf.doneAt && (
                      <div role="alert" data-testid="hub-return-to-shelf" style={{ marginTop:6, padding:"6px 9px", borderRadius:8, background:"rgba(74,202,128,.14)", border:"2px solid #4ACA7A", color:"#4ACA7A", fontSize:12, fontWeight:900, letterSpacing:".04em" }}>
                        RETURN TO SHELF — the website customer swapped it; put this pair back
                      </div>
                    )}
                    {order.channel === "online" && order.checkProperly === true && (
                      <div role="alert" style={{ marginTop:6, padding:"6px 9px", borderRadius:8, background:"rgba(255,107,107,.14)", border:"2px solid #FF6B6B", color:"#FF6B6B", fontSize:12, fontWeight:900, letterSpacing:".04em" }}>
                        CHECK PROPERLY — website order
                      </div>
                    )}
                    {(order.requestDisplay || order.requestDisplayPartner) && (
                      <div style={{ display:"flex", gap:4, flexWrap:"wrap", marginTop:3 }}>
                        {order.requestDisplay && <span style={{ background:"rgba(60,110,255,.1)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.25)", borderRadius:10, padding:"1px 7px", fontSize:9, fontWeight:600 }}>Display</span>}
                        {order.requestDisplayPartner && <span style={{ background:"rgba(60,110,255,.12)", color:"#4A7FFF", border:"1px solid rgba(60,110,255,.3)", borderRadius:10, padding:"1px 7px", fontSize:9, fontWeight:600 }}>Partner</span>}
                      </div>
                    )}
                    <div style={{ fontSize:10, color:"rgba(255,255,255,.25)", marginTop:1 }}>{new Date(order.createdAt).toLocaleTimeString()}</div>
                  </div>
                </div>

                {incoming && (() => {
                  const { below, above } = subSizeOptions(order.size);
                  const subAvailable = !!(below || above);
                  const pickerOpen = pickerOpenId === order.id;
                  const commitSub = (chosen) => {
                    setPickerOpenId(null);
                    markSentAndPrint(order, { sentSize: chosen });
                  };
                  // ── DISPLAY SEND — SIZE IS MANDATORY (owner spec 2026-08-06) ─
                  // On a display pair request the size is captured at SEND time,
                  // from the picker holding the actual pair — required, not
                  // optional, EVEN when the order carries a requested size: the
                  // request is what the shop asked for, sentSize is what
                  // physically leaves. That captured size is what any deduction
                  // keys on and what the POS uses to know which size the
                  // display is when it sells. The rule itself is pure
                  // (src/utils/displaySend.js) so the "cannot send without a
                  // size" proof tests the exact predicate this button consults.
                  const guardProduct = resolveProductById(order.productId);
                  const needsSentSize = displaySendNeedsSize(order, guardProduct)
                    // Non-display footwear orders keep the original 2026-07-29
                    // rule: demand a size only when the order carries none.
                    || (!order.requestDisplayPartner && !order.size && !order.sentSize && productIsFootwear(guardProduct));
                  // Real sizes only — the "_" one-size sentinel is not a choice.
                  const sizeChoices = (Array.isArray(guardProduct?.sizes) ? guardProduct.sizes : [])
                    .map(String).map((s) => s.trim()).filter((s) => s && s !== "_");
                  // DISPLAY-PAIR PULL banner (2026-08-26), hoisted ABOVE the
                  // branch split: the staged send flow only renders when
                  // productIsFootwear agrees (categoryKey allow-list), and a
                  // divergently-keyed product (designer-shoes today) or a
                  // missing product record falls to the plain 2×2 grid —
                  // where "Mark as Out of Stock" is one tap away, the exact
                  // false outcome this banner exists to kill. So the banner
                  // rides the ORDER FLAG alone and renders on BOTH branches.
                  const displayPairBanner = order.displayPairRequest === true ? (
                    <div style={{ background:"rgba(251,191,36,.12)", border:"1px solid rgba(251,191,36,.5)", borderRadius:10, padding:"9px 12px", marginBottom:8 }}>
                      <div style={{ color:"#FBBF24", fontSize:12.5, fontWeight:800, letterSpacing:".04em" }}>
                        DISPLAY PAIR — it is ON THE DISPLAY{order.displayPairStore ? ` at ${labelFor(order.displayPairStore)}` : " (shop not recorded — check the display walls)"}
                      </div>
                      <div style={{ color:"#E8D5A8", fontSize:11.5, fontWeight:600, marginTop:2 }}>
                        The shelf is empty on purpose: take size {formatSize(order.size)} off the display and send it. Do not mark it out of stock.
                      </div>
                    </div>
                  ) : null;
                  if (needsSentSize) {
                    // ── STAGED, CONFIRMED SEND (owner fix 2026-08-06) ────────
                    // No inline size buttons: the card shows SEND; sizes appear
                    // only in the prompt; ONLY the explicit Confirm commits.
                    const flow = sendFlows[sendFlowKey(order)] || sendFlowInit();
                    const d = (action) => sendFlowDispatch(order, action);
                    const hubLabel = HUB_LABELS[order.placedAtHub || order.hub] || selectedHub || "the hub";
                    const commitFlow = async () => {
                      const done = sendFlowReduce(flow, { type: "CONFIRM" });
                      d({ type: "CONFIRM" });
                      if (!done.commit) return;
                      // A paused phone gets the paused message, never a
                      // "sent" banner beside it (src/device/deviceRejects.js).
                      if (await thisDevicePaused()) { showPausedToast(); return; }
                      if (done.commit.kind === "send") {
                        markSentAndPrint(order, { sentSize: done.commit.size });
                      } else {
                        updateStatus(order, STATUS.OUT_OF_STOCK);
                      }
                      setSentBanner({
                        text: sentBannerCopy(done.commit, { productName: order.productName || guardProduct?.name, hubLabel }),
                        until: Date.now() + 6000,
                      });
                    };
                    return (
                      <div style={{ padding:"0 12px 10px 16px" }}>
                        {displayPairBanner}
                        {flow.step === "idle" && (
                          <div style={{ display:"flex", gap:8 }}>
                            <button onClick={() => d({ type: "OPEN_SEND" })}
                              style={{ flex:2, padding:"14px 10px", borderRadius:10, fontSize:14, fontWeight:800, cursor:"pointer",
                                       background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.35)", color:"#4ACA7A" }}>
                              Send display pair…
                            </button>
                            <button onClick={() => d({ type: "OPEN_OOS" })}
                              style={{ flex:1, padding:"14px 10px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor:"pointer",
                                       background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B" }}>
                              Out of Stock…
                            </button>
                          </div>
                        )}
                        {flow.step === "size" && (
                          <div>
                            <div style={{ fontSize:12, fontWeight:800, color:"#FBBF24", marginBottom:8 }}>
                              WHICH SIZE ARE YOU SENDING?{order.size ? ` (the shop asked for ${order.size})` : ""}
                            </div>
                            <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                              {sizeChoices.length ? sizeChoices.map((s) => (
                                <button key={s} onClick={() => d({ type: "PICK_SIZE", size: s })}
                                  style={{ padding:"12px 16px", borderRadius:10, fontSize:14, fontWeight:800, cursor:"pointer",
                                           background: String(order.size) === s ? "rgba(74,222,128,.16)" : "rgba(60,110,255,.14)",
                                           border: String(order.size) === s ? "1px solid rgba(74,222,128,.55)" : "1px solid rgba(74,127,255,.45)",
                                           color: String(order.size) === s ? "#B7F0CC" : "#9DBCFF", minWidth:56 }}>
                                  {kidsBothLabel(s, guardProduct) ?? <SizeTag size={s} item={guardProduct} />}
                                </button>
                              )) : (
                                <div style={{ fontSize:11.5, color:"rgba(255,255,255,.45)", fontStyle:"italic" }}>
                                  This product has no sizes on record — fix the product first, then send.
                                </div>
                              )}
                              <button onClick={() => d({ type: "CANCEL" })}
                                style={{ padding:"12px 14px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor:"pointer",
                                         background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.16)", color:"rgba(255,255,255,.65)" }}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                        {(flow.step === "confirm" || flow.step === "oos-confirm") && (
                          <div style={{ background:"rgba(12,16,30,.75)", border:"1px solid rgba(120,150,255,.3)", borderRadius:12, padding:"14px 14px" }}>
                            <div style={{ fontSize:17, fontWeight:800, color:"#fff", lineHeight:1.4, marginBottom:12 }}>
                              {flow.step === "confirm"
                                ? sendConfirmCopy({ productName: order.productName || guardProduct?.name, size: flow.size, hubLabel })
                                : `Mark ${order.productName || guardProduct?.name || "this product"} as Out of Stock?`}
                            </div>
                            <div style={{ display:"flex", gap:8 }}>
                              <button onClick={commitFlow}
                                style={{ flex:2, padding:"14px 10px", borderRadius:10, fontSize:14.5, fontWeight:800, cursor:"pointer",
                                         background: flow.step === "confirm" ? "rgba(0,150,70,.25)" : "rgba(150,20,20,.22)",
                                         border: flow.step === "confirm" ? "1px solid rgba(0,180,80,.5)" : "1px solid rgba(180,40,40,.45)",
                                         color: flow.step === "confirm" ? "#4ACA7A" : "#FF8B8B" }}>
                                {flow.step === "confirm" ? "✓ CONFIRM SEND" : "✓ Confirm Out of Stock"}
                              </button>
                              <button onClick={() => d({ type: "CANCEL" })}
                                style={{ flex:1, padding:"14px 10px", borderRadius:10, fontSize:13, fontWeight:700, cursor:"pointer",
                                         background:"rgba(255,255,255,.05)", border:"1px solid rgba(255,255,255,.16)", color:"rgba(255,255,255,.7)" }}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div style={{ padding:"0 12px 10px 16px" }}>
                      {displayPairBanner}
                      {!pickerOpen ? (
                        // 2×2 action grid — Sent / OOS on top row, Tomorrow / Substitute on bottom.
                        <div className="wh-actgrid" data-sub="" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                          <button onClick={() => markSentAndPrint(order)} className="wh-act--sent"
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.3)", color:"#4ACA7A" }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                            Mark as Sent
                          </button>
                          <button onClick={() => updateStatus(order, STATUS.OUT_OF_STOCK)} className="wh-act--oos"
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.25)", color:"#FF6B6B" }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                            Out of stock
                          </button>
                          {/* "Schedule for Tomorrow" REMOVED (Junid, 26 Nov 2026 11:32): no on-hold orders. */}
                          <button className="wh-act--sub" aria-label="Substitute Size" onClick={() => subAvailable && setPickerOpenId(order.id)}
                                  disabled={!subAvailable}
                                  title={subAvailable ? "" : "No valid substitute size in range"}
                                  style={{ padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor: subAvailable ? "pointer" : "not-allowed", display:"flex", alignItems:"center", justifyContent:"center", gap:5,
                                           background: subAvailable ? "rgba(245,158,11,.12)" : "rgba(255,255,255,.03)",
                                           border:"1px solid " + (subAvailable ? "rgba(245,158,11,.35)" : "rgba(255,255,255,.06)"),
                                           color: subAvailable ? "#F59E0B" : "rgba(255,255,255,.25)",
                                           opacity: subAvailable ? 1 : 0.6 }}>
                            <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>
                            </svg>
                            <span className="wh-act__t">Substitute Size</span><span className="wh-act__s" aria-hidden="true">Size</span>
                          </button>
                        </div>
                      ) : (
                        // Inline picker — pick a size below/above the requested, or cancel.
                        <div style={{ background:"rgba(245,158,11,.06)", border:"1px solid rgba(245,158,11,.25)", borderRadius:10, padding:"10px 10px 8px" }}>
                          <div style={{ fontSize:11, fontWeight:600, color:"#F59E0B", marginBottom:8, display:"flex", alignItems:"center", gap:6 }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
                            Pick a substitute for Size <SizeTag size={order.size} item={order} />
                          </div>
                          <div style={{ display:"flex", gap:8 }}>
                            {below && (
                              <button onClick={() => commitSub(below)}
                                      style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.4)", color:"#F59E0B" }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="19 12 12 19 5 12"/><line x1="12" y1="5" x2="12" y2="19"/></svg>
                                Size <SizeTag size={below} item={order} />
                              </button>
                            )}
                            {above && (
                              <button onClick={() => commitSub(above)}
                                      style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:5, background:"rgba(245,158,11,.15)", border:"1px solid rgba(245,158,11,.4)", color:"#F59E0B" }}>
                                <svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="5 12 12 5 19 12"/><line x1="12" y1="19" x2="12" y2="5"/></svg>
                                Size <SizeTag size={above} item={order} />
                              </button>
                            )}
                            <button onClick={() => setPickerOpenId(null)}
                                    style={{ padding:"11px 12px", borderRadius:10, fontSize:12, fontWeight:600, cursor:"pointer", background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.1)", color:"rgba(255,255,255,.7)" }}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
                {/* Manual "Mark as Collected" removed — an order is collected ONLY by
                    a real POS sale (marathon-pos-app sell-by-order-number). The
                    warehouse view no longer hand-retires orders, so a still-browsing
                    customer's order can't be collected out from under the POS. */}
              </div>
            );
              }}
            />
          </div>
        </>
      )}

      {mainTab === "marathon" && (
        <div style={{ padding:"0 var(--id-edge)" }}>
          <Hub3PullTab productsById={whProductsById}
            renderPhoto={(pid, size) => <ProductPhoto productId={pid} product={whProductsById[pid]} size={size} radius={8}/>} />
        </div>
      )}

      {mainTab === "concrete" && (selectedHub === "hub1" || selectedHub === "hub2") && (
        <div style={{ padding:"0 var(--id-edge)" }}>
          <PineDesignerTab hub={selectedHub} productsById={whProductsById}
            renderPhoto={(pid, size) => <ProductPhoto productId={pid} product={whProductsById[pid]} size={size} radius={8}/>} />
        </div>
      )}

      {mainTab === "clothing" && (
        <div style={{ padding:"0 var(--id-edge)" }}>
          <ClothingRefillsTab
            shops={shopsOfHub(whNet, selectedHub)}
            activeBatches={clothingActiveBatches}
            completedBatches={clothingCompletedBatches}
            onFulfill={fulfillCRBatch}
            onUndo={undoClothingRefill}
            hubCells={crHubCells}
            hubLabel={HUB_LABELS[selectedHub] || selectedHub}
            canFulfil={canFulfilCR}
            onViewPhoto={setCrPhoto}
            products={products}
            focusOrderKey={focusOrderKey}
          />
        </div>
      )}

      {crPhoto && <GalleryLightbox photos={crPhoto} onClose={() => setCrPhoto(null)} />}

      {mainTab === "refills" && (
        <div style={{ padding:"0 var(--id-edge)" }}>
          <DisplayRefillsTab
            dueRefills={dueWithRevived}
            completedRefills={completedSansRevived}
            showCompleted={showRefilledCompleted}
            setShowCompleted={setShowRefilledCompleted}
            onSetStatus={(order, status, size) => {
              // Stock Depleted on a revived card also dismisses it locally —
              // the operator's judgement must be able to override the probe.
              if (order._revivedDepleted && status === "stockDepleted") {
                setDismissedRevived((d) => ({ ...d, [order.id]: true }));
              }
              setDisplayRefillStatus(order, status, size);
            }}
            onUndo={undoDisplayRefill}
            products={products}
            nowTick={nowTick}
            selectedHub={selectedHub}
          />
        </div>
      )}

      {mainTab === "layby" && (
        // Keyed on laybySub so the exceptions-banner tap remounts straight to the
        // Exceptions sub-queue. nowTick (30s) drives age/exception recomputation.
        <LaybyTab
          key={`layby-${laybySub}`}
          selectedHub={selectedHub}
          laybys={laybys}
          pulls={laybyPulls}
          nowMs={nowTick}
          initialSub={laybySub}
        />
      )}
    </>
  );

  // ── DESKTOP WORKSPACE (>=1024px) — left rail of queues + titled main pane.
  //    Mobile keeps the single-column layout below. ──
  if (isWide) {
    const activeTab = tabDefs.some(([k]) => k === mainTab) ? mainTab : "queue";
    const activeLabel = (tabDefs.find(([k]) => k === activeTab) || [null, "Order Queue"])[1];
    const navItem = ([key, label, badge]) => {
      const on = activeTab === key;
      return (
        <button key={key} onClick={() => setMainTab(key)}
          style={{ display:"flex", alignItems:"center", gap:11, width:"100%", textAlign:"left", cursor:"pointer", fontFamily:FONT, fontSize:13, fontWeight:600, borderRadius:10, padding:"9px 11px",
                   background: on ? "var(--sky-fill)" : "transparent", border: on ? "1px solid rgba(74,127,255,.42)" : "1px solid transparent",
                   color: on ? "#9DBCFF" : "rgba(233,238,255,.55)", transition:"background .14s, color .14s" }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0, opacity:.9 }}>{WH_TAB_ICON[key]}</svg>
          <span style={{ flex:1 }}>{label}</span>
          {badge != null && badge > 0 && (
            <span style={{ background:"#F59E0B", color:"#000", fontSize:10.5, fontWeight:800, minWidth:19, height:19, borderRadius:"50%", padding:"0 5px", display:"inline-flex", alignItems:"center", justifyContent:"center" }}>{badge}</span>
          )}
        </button>
      );
    };
    return (
      <div style={{ height:"100vh", maxHeight:"100dvh", background:"#000", color:"#f3f6ff", fontFamily:FONT, display:"grid", gridTemplateColumns:"236px minmax(0,1fr)", overflow:"hidden" }}>
        {printToast && (
          <div style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:"calc(24px + env(safe-area-inset-bottom, 0px))", zIndex:9999, maxWidth:400, width:"90%",
                        background: printToast.kind === "ok" ? "rgba(6,20,12,.97)" : "rgba(24,8,8,.97)",
                        border:"1px solid " + (printToast.kind === "ok" ? "rgba(74,222,128,.4)" : "rgba(248,113,113,.4)"),
                        color:"#fff", borderRadius:12, padding:"12px 16px", fontSize:13, fontWeight:600, boxShadow:"0 12px 24px -6px rgba(0,0,0,.8)" }}>
            {printToast.text}
          </div>
        )}
        {/* RAIL */}
        <aside style={{ background:"rgba(255,255,255,.015)", borderRight:"1px solid rgba(255,255,255,.08)", padding:"22px 13px 16px", display:"flex", flexDirection:"column", gap:3, overflow:"auto" }}>
          <div data-legacy-header="" style={{ display:"flex", alignItems:"baseline", gap:8, padding:"0 9px 10px" }}>
            <span style={{ fontSize:19, fontWeight:800, fontStyle:"italic", letterSpacing:-.6 }}>marathon</span>
            <span style={{ fontSize:9.5, fontWeight:700, letterSpacing:5, color:"#4A7FFF" }}>CLUB</span>
          </div>
          <button className="one-back" onClick={onExit} style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(255,255,255,.04)", border:"1px solid rgba(255,255,255,.08)", color:"rgba(233,238,255,.6)", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, cursor:"pointer", fontFamily:FONT, marginBottom:6 }}>&larr; Exit</button>
          {/* Hub chip + switch */}
          <div style={{ display:"flex", alignItems:"center", gap:8, background:"rgba(74,127,255,.1)", border:"1px solid rgba(74,127,255,.32)", borderRadius:11, padding:"9px 12px", marginBottom:8 }}>
            <span style={{ width:7, height:7, borderRadius:"50%", background:"#4A7FFF", boxShadow:"0 0 8px #4A7FFF", flexShrink:0 }}/>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:9, letterSpacing:".14em", textTransform:"uppercase", color:"rgba(233,238,255,.4)", fontWeight:700 }}>Hub</div>
              <div style={{ fontSize:13.5, fontWeight:800, color:"#cfe0ff", lineHeight:1.1 }}>{HUB_LABELS[selectedHub] || selectedHub}</div>
            </div>
            <button onClick={() => { localStorage.removeItem("warehouseHub"); setSelectedHub(null); }} title="Switch hub"
              style={{ background:"transparent", border:"none", color:"#9DBCFF", cursor:"pointer", padding:4, display:"flex" }}>
              <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 014-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 01-4 4H3"/></svg>
            </button>
          </div>
          <div style={{ fontSize:9, letterSpacing:".2em", textTransform:"uppercase", color:"rgba(233,238,255,.3)", padding:"6px 9px", fontWeight:700 }}>Queues</div>
          {tabDefs.map(navItem)}
          <div style={{ flex:1 }} />
          <div style={{ display:"flex", gap:8 }}>
            <div style={{ flex:1, background:"rgba(255,255,255,.022)", border:"1px solid rgba(255,255,255,.08)", borderRadius:11, padding:"9px 10px" }}>
              <div style={{ fontSize:18, fontWeight:800, color:"#9DBCFF", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{incomingCount}</div>
              <div style={{ fontSize:9.5, color:"rgba(233,238,255,.45)", marginTop:3, letterSpacing:".04em", textTransform:"uppercase", fontWeight:600 }}>Incoming</div>
            </div>
            {/* "On hold" tile removed (Junid 26 Nov 2026). */}
          </div>
        </aside>
        {/* MAIN */}
        <div style={{ minWidth:0, display:"flex", flexDirection:"column", overflow:"hidden" }}>
          <div style={{ padding:"20px 30px 16px", borderBottom:"1px solid rgba(255,255,255,.08)", background:"radial-gradient(800px 280px at 15% -60%, rgba(74,127,255,.08), transparent)" }}>
            <div style={{ fontSize:23, fontWeight:800, letterSpacing:-.4 }}>{activeLabel}</div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", marginTop:3 }}>{HUB_LABELS[selectedHub] || selectedHub} &middot; real-time order status</div>
          </div>
          <div style={{ flex:1, overflow:"auto", padding:"18px 30px 48px" }}>
            <div style={{ maxWidth:1200, margin:"0 auto" }}>
              {selectedHub !== "hubC" && (
                <LaybyExceptionsBanner laybys={laybys} selectedHub={selectedHub} nowMs={nowTick}
                  onOpen={() => { setLaybySub("exceptions"); setMainTab("layby"); }} />
              )}
              {/* On-Hold card on EVERY desktop tab (matches mobile) — it holds
                  live "Available"/"Still OOS" actions, so gating it to the Queue
                  tab stranded those actions on desktop. Self-hides when empty. */}
              {onHoldCard}
              {content}
            </div>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="wh-sky" style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto", overflowX:"hidden", paddingBottom:40 }}>
      <style>{WAREHOUSE_SKY_CSS}</style>
      {/* What was just sent — visible for a few seconds after the card leaves,
          so the operator can SEE what they did (owner fix 2026-08-06). */}
      {sentBanner && (
        <div style={{ position:"sticky", top:0, zIndex:60, margin:"0 10px", padding:"12px 14px",
                      background:"rgba(0,150,70,.95)", borderRadius:"0 0 12px 12px",
                      fontSize:14, fontWeight:800, color:"#fff", textAlign:"center",
                      boxShadow:"0 8px 24px rgba(0,0,0,.45)" }}>
          ✓ {sentBanner.text}
        </div>
      )}
      {/* Dispatch-label print toast — auto-print result on "Mark as Sent" (non-blocking). */}
      {printToast && (
        <div style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:"calc(24px + env(safe-area-inset-bottom, 0px))", zIndex:9999, maxWidth:400, width:"90%",
                      padding:"11px 14px", borderRadius:10, fontSize:12, fontWeight:600, textAlign:"center",
                      background: printToast.kind === "ok" ? "rgba(0,150,70,.92)" : "rgba(150,30,30,.94)",
                      color:"#fff", border:"1px solid rgba(255,255,255,.18)", boxShadow:"0 6px 24px rgba(0,0,0,.4)" }}>
          {printToast.text}
          {printToast.retry && (
            <button onClick={printToast.retry} style={{ marginLeft:10, padding:"5px 12px", borderRadius:8, border:"1px solid rgba(255,255,255,.5)", background:"rgba(255,255,255,.15)", color:"#fff", fontWeight:800, fontSize:12, cursor:"pointer" }}>Retry</button>
          )}
          {printToast.retry && (
            <button onClick={() => setPrintToast(null)} aria-label="Dismiss" style={{ marginLeft:6, padding:"5px 8px", borderRadius:8, border:0, background:"transparent", color:"#fff", fontSize:13, cursor:"pointer" }}>✕</button>
          )}
        </div>
      )}
      {/* THE SKY TOP BAND (Junid, 6 Nov): the header is the shell's (one header
          per screen); this is the hub + Switch Hub, the live line and the tabs
          as glass tiles. Same handlers: the Switch Hub reset and setMainTab over
          tabDefs. */}
      <WarehouseTop hubLabel={HUB_LABELS[selectedHub] || selectedHub}
        tabs={tabDefs} tab={mainTab} onTab={setMainTab}
        onSwitchHub={() => { localStorage.removeItem("warehouseHub"); setSelectedHub(null); }} />

      {/* ON HOLD CARD */}
      {onHoldCard}

      {/* LAYBY EXCEPTIONS — loud banner above the tabs on every tab. Self-hides
          when there are no missing-in-transit parcels. Tap → Layby tab,
          Exceptions sub-queue. (hubC never stores laybys, so skip it there.) */}
      {selectedHub !== "hubC" && (
        <LaybyExceptionsBanner laybys={laybys} selectedHub={selectedHub} nowMs={nowTick}
          onOpen={() => { setLaybySub("exceptions"); setMainTab("layby"); }} />
      )}

      {content}
    </div>
  );
}
export default WarehouseView;

// A display refill's own name, never its place in the list (DayCollapsible).
const refillKey = (o) => `${o.displayRefillScheduledAt || o.createdAt}:${o.id}`;

// ─── DISPLAY REFILLS TAB (Phase 9 / 9.5) ──────────────────────────────────────
// Hub-scoped list of partner-order refill tasks that have crossed the 15-min
// post-send threshold. Each due task resolves to one of two terminal states:
// 'refilled' (display replenished) or 'stockDepleted' (no inventory left to
// refill — feeds Phase 11 Insights by filtering orders). Show Completed
// toggle reveals both kinds with status-colored borders and a per-row Undo.
// nowTick is the parent's 30s ticker — used for "waiting Xm" chips so they
// update live without a render storm.
function DisplayRefillsTab({ dueRefills, completedRefills, showCompleted, setShowCompleted, onSetStatus, onUndo, nowTick, selectedHub, products = [] }) {
  // Does this refill need a size picked before it can be marked done? Only for
  // FOOTWEAR that carries no size anywhere on the order — clothing and one-size
  // items are untouched, and a partner order that already named a size just uses it.
  // Two-step confirm for a size-less footwear refill. A single tap on a size
  // button marked the task done irreversibly — too easy to fumble on a phone in
  // a warehouse. Pick, see it selected, then Send.
  const [sizeSheet, setSizeSheet] = useState(null);   // { order, options, picked }

  // ── THE ABSOLUTE RULE: NOTHING PICKS THE DISPLAY SIZE BUT THE OPERATOR ─────
  // (Owner directive, 2026-09-08 — no default, no last-used, no most-available,
  // no auto-fill, and no pre-selection.)
  //
  // EVERY footwear refill asks which size is going ON THE DISPLAY NOW. It used
  // to ask only when the order carried no size — the staged send always stamps
  // sentSize, so the sheet never appeared and the SENT size was silently
  // recorded as the display size while staff routinely put a different one out.
  // That was fixed on 2026-08-26 by always asking, but the sent size was left
  // PRESELECTED in the sheet, which is the same mistake wearing a smaller hat:
  // a preselected answer is the one that gets confirmed, so the record still
  // says "the size we sent" rather than "the size on the wall".
  //
  // So there is no `known` any more, at all. Not as a default, not as a
  // highlight, not as a sort order. The sheet opens with nothing chosen and the
  // Send button is dead until a human touches a size.
  //
  // A footwear order whose product declares NO sizes no longer falls through to
  // a direct write either: it opens the sheet, which says the product has no
  // sizes on record and offers no way through. Writing the order's size there
  // would be exactly the guess this rule forbids, and a product with no sizes
  // is a catalogue fault to fix, not a display record to invent.
  //
  // NON-FOOTWEAR IS UNCHANGED and is not an exception to the rule. A clothing
  // partner order names one size and there is no second size to choose between,
  // so nothing is being picked FOR the operator — there is nothing to pick. The
  // rule governs the shoe wall, where the sheet is the whole point.
  const refillSizeChoices = (order) => {
    const prod = resolveProductById(order.productId);
    if (!productIsFootwear(prod)) return { needed: false, options: [], known: order.sentSize || order.size || null };
    const options = (Array.isArray(prod?.sizes) ? prod.sizes : [])
      .map(String).map((x) => x.trim()).filter((x) => x && x !== "_");
    return { needed: true, options, known: null };
  };
  const fmtWaiting = (iso) => {
    const ms = nowTick - new Date(iso).getTime();
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return `${mins}m`;
    const hrs = Math.floor(mins / 60);
    return `${hrs}h ${mins % 60}m`;
  };

  if (!dueRefills.length && !completedRefills.length) return (
    <div style={{ textAlign:"center", color:"#444", padding:"4rem" }}>
      <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
      <div style={{ fontSize:"1rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No display refills pending.</div>
      <div className="sky-small" style={{ fontSize:"0.85rem", color:"#333", marginTop:"0.5rem" }}>Partner orders sent from {HUB_LABELS[selectedHub] || selectedHub} appear here 15 minutes after they're marked sent.</div>
    </div>
  );

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
      {/* Header: count + instruction */}
      {dueRefills.length > 0 && (
        <div style={{ background:"rgba(245,158,11,.06)", border:"1px solid rgba(245,158,11,.3)", borderRadius:14, padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
          <div style={{ fontWeight:800, fontSize:30, color:"#F59E0B", lineHeight:1, letterSpacing:"-1px" }}>{dueRefills.length}</div>
          <div style={{ flex:1 }}>
            <div style={{ fontWeight:700, color:"#fff", fontSize:13 }}>Display Refill{dueRefills.length !== 1 ? "s" : ""} Due</div>
            <div style={{ color:"rgba(255,255,255,.5)", fontSize:11, marginTop:2 }}>Put each item back on the display shelf, then tap Refilled.</div>
          </div>
        </div>
      )}

      {/* Show / Hide Completed toggle */}
      {completedRefills.length > 0 && (
        <button onClick={() => setShowCompleted(v => !v)}
                style={{ alignSelf:"flex-start", display:"flex", alignItems:"center", gap:6, padding:"7px 11px", borderRadius:999,
                         border: showCompleted ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
                         background: showCompleted ? "rgba(60,110,255,.12)" : "rgba(255,255,255,.03)",
                         color: showCompleted ? BLUE_L : "rgba(255,255,255,.55)",
                         fontWeight:600, fontSize:12, cursor:"pointer" }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            {showCompleted
              ? <><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></>
              : <><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></>}
          </svg>
          {showCompleted ? "Hide" : "Show"} Completed ({completedRefills.length})
        </button>
      )}

      {/* All-caught-up state */}
      {dueRefills.length === 0 && completedRefills.length > 0 && !showCompleted && (
        <div style={{ background:CARD, border:"1px solid rgba(74,222,128,.4)", borderRadius:14, padding:"22px 18px", textAlign:"center", boxShadow:"0 0 12px rgba(74,222,128,.12)" }}>
          <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ filter:"drop-shadow(0 0 6px rgba(74,222,128,.35))" }}>
            <circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/>
          </svg>
          <div style={{ color:"#fff", fontSize:14, fontWeight:700, marginTop:10 }}>All caught up</div>
          <div style={{ color:"rgba(255,255,255,.55)", fontSize:12, marginTop:4 }}>{completedRefills.length} task{completedRefills.length !== 1 ? "s" : ""} resolved.</div>
        </div>
      )}

      {/* ── SIZE CONFIRM SHEET ──────────────────────────────────────────────
          Pick a size, see it selected, then Send. Two deliberate actions, so a
          mis-tap costs nothing — it was one tap and irreversible before. */}
      {sizeSheet && (
        <div onClick={() => setSizeSheet(null)}
             style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.78)",
                      display:"flex", alignItems:"center", justifyContent:"center", padding:16, zIndex:80 }}><SheetBack onClose={() => setSizeSheet(null)} />
          <div onClick={(e) => e.stopPropagation()}
               style={{ background:"rgba(10,13,24,.97)", border:"1px solid rgba(74,127,255,.32)", borderRadius:18,
                        padding:"20px 20px 16px", maxWidth:420, width:"100%", boxShadow:"0 12px 24px -4px rgba(0,0,0,.45)" }}>
            <div style={{ fontSize:16.5, fontWeight:800, color:"#fff", marginBottom:3 }}>
              Which size is going on the display?
            </div>
            <div style={{ fontSize:12.5, color:"rgba(233,238,255,.55)", lineHeight:1.5, marginBottom:14 }}>
              #{sizeSheet.order.id} · {sizeSheet.order.productName}
              <br />
              The size of the pair you are putting out NOW — not the one that was sent.
              It goes on the display register, and the till uses it to take the sale off the right hub.
            </div>

            <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:16 }}>
              {sizeSheet.options.length ? sizeSheet.options.map((sz) => {
                const on = sizeSheet.picked === sz;
                return (
                  <button key={sz} onClick={() => setSizeSheet((v) => ({ ...v, picked: sz }))}
                    style={{ padding:"13px 17px", borderRadius:12, fontSize:15, fontWeight:800, cursor:"pointer", minWidth:56,
                             background: on ? "#4A7FFF" : "rgba(74,127,255,.10)",
                             border: `2px solid ${on ? "#4A7FFF" : "rgba(74,127,255,.30)"}`,
                             color: on ? "#fff" : "#9DBCFF",
                             boxShadow: on ? "0 0 16px rgba(74,127,255,.35)" : "none",
                             transition:"background .12s, border-color .12s" }}>
                    <SizeTag size={sz} item={sizeSheet.order} />
                  </button>
                );
              }) : (
                <div style={{ fontSize:12.5, color:"#FBBF24" }}>
                  This product has no sizes on record — fix the product first.
                </div>
              )}
            </div>

            <div style={{ display:"flex", gap:9, justifyContent:"flex-end", flexWrap:"wrap" }}>
              <button onClick={() => setSizeSheet(null)}
                style={{ background:"transparent", border:"1px solid rgba(255,255,255,.18)", color:"rgba(233,238,255,.7)",
                         borderRadius:11, padding:"11px 17px", fontSize:13, fontWeight:700, cursor:"pointer" }}>
                Cancel
              </button>
              <button
                disabled={!sizeSheet.picked}
                onClick={() => { const { order, picked } = sizeSheet; setSizeSheet(null); onSetStatus(order, "refilled", picked); }}
                style={{ background: sizeSheet.picked ? "#4ADE80" : "rgba(255,255,255,.06)",
                         border:"none", color: sizeSheet.picked ? "#04351a" : "rgba(233,238,255,.32)",
                         borderRadius:11, padding:"11px 22px", fontSize:13.5, fontWeight:800,
                         cursor: sizeSheet.picked ? "pointer" : "not-allowed" }}>
                {sizeSheet.picked ? `Size ${formatSize(sizeSheet.picked)} is on the display` : "Pick a size"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Due cards — grouped by day, oldest-first within each bucket.
          includeOlder=true preserves the Phase 9.5 "never lose a due refill"
          semantic by collapsing >3-day-old tasks into a separate Older bucket. */}
      {dueRefills.length > 0 && (
        <DayCollapsible
          sectionKey="refills-due"
          items={dueRefills}
          dateOf={(o) => o._revivedAt || o.displayRefillScheduledAt}
          keyOf={refillKey}
          hold="due"
          includeOlder={true}
          emptyMessage="No display refills due."
          renderItem={(order) => (
            <div className="wh-card">
              <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:12 }}>
                <ProductPhoto productId={order.productId} url={order.productPhotoUrl} photo={order.productPhoto} size={48} radius={10}/>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                    <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:800, fontSize:"1.1rem", color:BLUE_L, lineHeight:1 }}>#{order.id}</span>
                    <span className="wh-tag">Partner</span>
                    {/* A wall-walk "Not on the wall" request has no customer behind
                        it — say whose wall it is for, since that is the whole job. */}
                    {order.wallWalk === true && (
                      <span style={{ background:"rgba(74,127,255,.12)", color:"#4A7FFF", border:"1px solid rgba(74,127,255,.3)", borderRadius:999, padding:"1px 8px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                        {/* A new-stock request is for the DIVISION, not a shop
                            (Junid, 9 Dec 2026): one pair per side, registered
                            to a shop at "On the wall". Never print a shop. */}
                        {displayRequestBadge(order, labelFor)}
                      </span>
                    )}
                    <span className="wh-tag" style={{ marginLeft:"auto" }}>
                      waiting {fmtWaiting(order.displayRefillScheduledAt)}
                    </span>
                  </div>
                  <div style={{ fontWeight:700, color:"#fff", fontSize:13 }}>{order.productName}{order.size || order.sentSize ? ` — Size ${formatSize(sourceDisplaySize(order), order)}` : ""}</div>
                </div>
              </div>
              {/* A revived Stock Depleted task: the engine's replenishment has
                  landed, so the display can be refilled now. */}
              {order._revivedDepleted && (
                <div style={{ background:"rgba(74,222,128,.1)", border:"1px solid rgba(74,222,128,.4)", borderRadius:8, padding:"6px 10px", marginBottom:10, color:"#4ADE80", fontSize:11.5, fontWeight:700 }}>
                  Stock has arrived — this display was waiting on stock. Put a pair on the display and tap Refilled.
                </div>
              )}
              {/* A cross-store pull: the replacement pair belongs on the
                  slot's own floor, which is not the ordering shop's. */}
              {order.displayPairRequest === true && order.displayPairStore && order.displayPairStore !== order.destShop && (
                <div style={{ background:"rgba(251,191,36,.08)", border:"1px solid rgba(251,191,36,.35)", borderRadius:8, padding:"6px 10px", marginBottom:10, color:"#FBBF24", fontSize:11.5, fontWeight:700 }}>
                  The display this refill replaces is on {labelFor(order.displayPairStore)}'s floor — the new pair goes there.
                </div>
              )}
              <div className="wh-actgrid">
                <button className="wh-act--sent" onClick={() => {
                          const sz = refillSizeChoices(order);
                          // Footwear ALWAYS opens the sheet, with NOTHING picked
                          // (the absolute rule above). Clothing and one-size
                          // items have no display size to record and keep the
                          // direct action.
                          if (sz.needed) setSizeSheet({ order, options: sz.options, picked: null });
                          else onSetStatus(order, "refilled", sz.known || null);
                        }}
                        style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(0,150,70,.2)", border:"1px solid rgba(0,180,80,.4)", color:"#4ADE80" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                  Refilled
                </button>
                <button className="wh-act--oos" onClick={() => onSetStatus(order, "stockDepleted")}
                        style={{ flex:1, padding:"11px 8px", borderRadius:10, fontSize:12, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, background:"rgba(150,20,20,.15)", border:"1px solid rgba(180,40,40,.4)", color:"#F87171" }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  Stock Depleted
                </button>
              </div>
            </div>
          )}
        />
      )}

      {/* Completed cards — revealed by toggle. Day-grouped (24h cap upstream
          means at most today + yesterday will ever have items). */}
      {showCompleted && completedRefills.length > 0 && (
        <>
          <div style={{ marginTop:10, marginBottom:2, display:"flex", alignItems:"center", gap:8 }}>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
            <div style={{ fontSize:10, fontWeight:700, color:"rgba(255,255,255,.4)", letterSpacing:"1.2px" }}>COMPLETED</div>
            <div style={{ height:1, flex:1, background:"rgba(255,255,255,.06)" }} />
          </div>
          <DayCollapsible
            sectionKey="refills-done"
            items={completedRefills}
            dateOf={(o) => o.displayRefilledAt || o.displayRefillStockDepletedAt}
            keyOf={refillKey}
            hold="done"
            // Depleted tasks stay listed 7 days at hub1 — without includeOlder
            // the collapsible dropped anything past 2 days while the header
            // still counted it ("Show Completed (3)" over an empty list).
            includeOlder={true}
            emptyMessage="No completed refills."
            renderItem={(order) => {
              const isDepleted = order.displayRefillStatus === "stockDepleted";
              const accent = isDepleted ? "rgba(248,113,113,.5)"  : "rgba(74,222,128,.5)";
              const tint   = isDepleted ? "rgba(248,113,113,.1)"  : "rgba(74,222,128,.1)";
              const text   = isDepleted ? "#F87171"               : "#4ADE80";
              return (
                <div style={{ background:CARD, border:`1px solid ${accent}`, borderLeft:`3px solid ${accent}`, borderRadius:RADIUS, padding:14, opacity:0.85 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:8 }}>
                    <ProductPhoto productId={order.productId} product={liveProductOf(products, order.productId)} url={order.productPhotoUrl} photo={order.productPhoto} size={44} radius={10}/>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                        <span style={{ fontFamily:"'SF Pro Display',-apple-system,sans-serif", fontWeight:800, fontSize:"1rem", color:"rgba(255,255,255,.85)", lineHeight:1 }}>#{order.id}</span>
                        <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:tint, color:text, border:`1px solid ${accent}`, borderRadius:999, padding:"1px 7px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                          <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
                            {isDepleted
                              ? <><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></>
                              : <polyline points="20 6 9 17 4 12"/>}
                          </svg>
                          {isDepleted ? "Stock Depleted" : "Refilled"}
                        </span>
                      </div>
                      <div style={{ fontWeight:600, color:"rgba(255,255,255,.85)", fontSize:12 }}>{order.productName}{order.size || order.sentSize ? ` — Size ${formatSize(sourceDisplaySize(order))}` : ""}</div>
                    </div>
                  </div>
                  <div style={{ display:"flex", justifyContent:"flex-end" }}>
                    <button onClick={() => onUndo(order)}
                            style={{ padding:"7px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor:"pointer", display:"flex", alignItems:"center", gap:5 }}>
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
                      </svg>
                      Undo
                    </button>
                  </div>
                </div>
              );
            }}
          />
        </>
      )}
    </div>
  );
}

// ─── CR ORDERS TAB (per CR hub: hub2 = PE/Trophy, hub3 = Pine) ────────────────
// Each card represents one refill batch — clothing orders that share a
// (productId, createdAt) pair. The Phase 12B writer puts all sizes from one
// "Place Refill Request" tap into a single loop with one shared timestamp,
// so this groups by batch cleanly. Fulfilment is per size from the SELECTED
// hub's own stock (hubCells/hubLabel props); the same engine serves both hubs.
//
// Active list: last 3 days (strict, no Older bucket — clothing requests don't
// stay due indefinitely like display refills do).
// Completed list: 24h window after resolution (mirrors Phase 9.5 cleanup),
// applied upstream in the parent memo. Undo clears the status fields and
// returns the batch to the active list.
// Stepper button — verbatim copy of the Transfer screen's stepBtn
// (components/stock/Transfer.jsx) so the CR size boxes match it exactly.
// (Copied, not imported: Transfer.jsx is being modified on another branch.)
const crStepBtn = {
  width: 26, height: 30, flexShrink: 0, borderRadius: 8, border: "1px solid rgba(60,110,255,.3)",
  background: "rgba(60,110,255,.1)", color: "#9CB8FF", fontSize: 16, fontWeight: 700, cursor: "pointer",
  fontFamily: FONT, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center",
};

// Per-size status chips for a batch's items (green ✓ fulfilled · red ✕ rejected ·
// blue ×qty still pending). Shared by the active resolved-row and completed cards.
function SizeStatusChips({ items }) {
  return (
    <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:6 }}>
      {items.map(it => {
        const done = it.status === "available";
        const rej  = it.status === "rejected" || it.status === "outOfStock";
        const border = done ? "rgba(74,222,128,.4)" : rej ? "rgba(248,113,113,.4)" : "rgba(60,110,255,.25)";
        const bg     = done ? "rgba(74,222,128,.08)" : rej ? "rgba(248,113,113,.08)" : "rgba(60,110,255,.08)";
        const badge  = done ? { c:"#4ADE80", t:`✓${it.refilledQty ?? it.qty}${(it.refilledQty != null && it.refilledQty < it.qty) ? `/${it.qty}` : ""}` }
                     : rej  ? { c:"#F87171", t:"rejected" }
                     :        { c:BLUE_L, t:`×${it.qty}` };
        return (
          <span key={it.orderId} style={{ display:"inline-flex", alignItems:"center", gap:5, background:bg, border:`1px solid ${border}`, borderRadius:7, padding:"3px 8px", fontSize:11, fontWeight:600, color:"#fff" }}>
            <SizeTag size={it.size} item={it} />
            <span style={{ color:badge.c, fontSize:10, fontWeight:700 }}>{badge.t}</span>
          </span>
        );
      })}
    </div>
  );
}

// ONE COMPACT card PER PRODUCT per destination shop (accordion) — the Open
// queue arrives here already merged by mergeActiveCRBatches, so its size lines
// may span several requests raised at different times; each line keeps its own
// orderId/createdAt/status and its own stepper + reject. Collapsed: small photo
// (tap → lightbox), name, destination shop, and a sizes · units summary chip —
// many fit on screen, scannable like the Clothing-Sold list. Tap to expand THAT
// card into the per-size fulfil/reject steppers + Send; the parent keeps one
// card open at a time. Send fires a real hub2→store transfer per fulfilled size
// (onFulfill → fulfillCRBatch, idempotent per line+date+generation). History
// cards still hold exactly one request.
// Shop Refill sends on the wire, across every card: the automatic app reload
// waits for them (S25-FASTSAVE). Module-level, so collapsing the card or
// leaving the tab mid-send still holds it.
let crSendsInFlight = 0;
const noteCrSend = (d) => { crSendsInFlight = Math.max(0, crSendsInFlight + d); setUpdateBusy("cr-send", crSendsInFlight > 0); };
function CRFulfillCard({ batch, hubCells, hubLabel, canFulfil, onFulfill, onViewPhoto, products, fmtTime, open, onToggle, focusOrderKey = null }) {
  const [qtys, setQtys]       = useState({});   // { orderId: qty } (only for touched lines)
  const [touched, setTouched] = useState({});   // { orderId: true }
  const [rejects, setRejects] = useState({});   // { orderId: true }
  const [busy, setBusy]       = useState(false);
  const [msg, setMsg]         = useState(null);

  const availAt = (size) => Number(hubCells?.[batch.productId]?.[size]?.qty) || 0;
  const pending  = batch.items.filter(it => !it.status);
  const resolved = batch.items.filter(it => it.status);

  // The stepper defaults to what the hub has COUNTED for this size, but the + button /
  // input can be raised all the way to the full requested qty — the counted stock is
  // NOT a hard cap. If they send more than is counted, fulfillCRBatch silently books
  // the overage as an uncounted add to the shop (received, no deduction). The warehouse
  // UI shows nothing about this — it just looks like a normal send.
  // Without a stock role, fulfil qtys are forced to 0 — reject stays available.
  // A line whose split is LOCKED (a prior partial attempt is being finished) defaults to
  // its locked total so Send stays enabled and re-tapping completes exactly that plan —
  // fulfillCRBatch ignores the entered qty for a locked line anyway.
  const lockedTotal = (it) => (it.planGen === it.gen && it.planCountedQty != null) ? (it.planCountedQty + it.planUncountedQty) : null;
  const defaultQ = (it) => lockedTotal(it) ?? Math.min(it.qty, availAt(it.size));   // pre-fill = counted here (or locked total)
  const capOf    = (it) => lockedTotal(it) ?? it.qty;                               // they can send up to the full request
  const displayQ = (it) => (!canFulfil || rejects[it.orderId]) ? 0 : (touched[it.orderId] ? Math.min(qtys[it.orderId] || 0, capOf(it)) : defaultQ(it));
  const setQ = (orderId, v, max) => { setTouched(t => ({ ...t, [orderId]: true })); setQtys(q => ({ ...q, [orderId]: Math.max(0, Math.min(max, Math.floor(Number(v) || 0))) })); };
  const toggleReject = (orderId) => setRejects(r => { const n = { ...r }; if (n[orderId]) delete n[orderId]; else n[orderId] = true; return n; });

  const product = (products || []).find(p => p.id === batch.productId);
  const photos = product ? productPhotos(product) : (batch.productPhotoUrl ? [batch.productPhotoUrl] : []);
  const hasPhotos = onViewPhoto && photos.length > 0;

  const totalSend   = pending.reduce((s, it) => s + displayQ(it), 0);
  const totalReject = pending.filter(it => rejects[it.orderId]).length;
  const canSend = !busy && (totalSend > 0 || totalReject > 0);

  const send = async () => {
    if (!canSend) return;
    setBusy(true); setMsg(null);
    noteCrSend(+1);
    try {
      const plan = { qtys: {}, rejects };
      pending.forEach(it => { plan.qtys[it.orderId] = displayQ(it); });
      const res = await onFulfill(batch, plan);
      if (res?.errors?.length) setMsg(`${res.ok} done · ${res.fail} failed — ${res.errors.join("; ")}`);
      else { setTouched({}); setRejects({}); setQtys({}); }
    } catch (e) {
      setMsg("Send failed — check your connection and try again.");
      console.warn("CR send failed:", e);
    } finally {
      noteCrSend(-1);
      setBusy(false);
    }
  };

  // A CR card is a whole request, so it stands for SEVERAL orders. The push
  // focus marker names one of them; `data-order-card` therefore carries every
  // line's key and the lookup matches one of the list (src/push/useFocusOrder).
  // Without this a shop refill or an engine leg — most of what this feature
  // notifies about — would deep-link to the tab and ring nothing.
  const focusKeys = (batch.items || []).map((it) => orderCardKey(it.orderId, it.createdAt)).join(" ");
  const focusedHere = !!focusOrderKey && (batch.items || [])
    .some((it) => orderCardKey(it.orderId, it.createdAt) === focusOrderKey);

  return (
    <div data-order-card={focusKeys} data-cr-card=""
         style={{ background:CARD,
                  border: focusedHere ? "1px solid rgba(74,127,255,.95)"
                        : open ? "1px solid rgba(60,110,255,.55)" : "1px solid rgba(60,110,255,.3)",
                  borderLeft:"3px solid #4A7FFF", borderRadius:RADIUS,
                  boxShadow: focusedHere ? "0 0 0 3px rgba(74,127,255,.35)"
                           : open ? "0 0 12px rgba(60,110,255,.15)" : "none",
                  transition:"box-shadow .25s ease, border-color .25s ease", overflow:"hidden" }}>
      {/* Compact header row — always visible; tap to expand/collapse. */}
      <div onClick={onToggle} role="button" tabIndex={0} aria-expanded={open}
           onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}
           style={{ display:"flex", alignItems:"center", gap:10, padding:"13px 14px", cursor:"pointer" }}>
        <div onClick={hasPhotos ? (e) => { e.stopPropagation(); onViewPhoto(photos); } : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:8 }}>
          <ProductPhoto productId={batch.productId} product={product} url={batch.productPhotoUrl} photo={batch.productPhoto} size={52} radius={15}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-3, bottom:-3, width:14, height:14, borderRadius:7, background:"rgba(4,5,10,.9)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="#6A9FFF" strokeWidth="3" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </div>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontWeight:700, color:"#fff", fontSize:15.5, lineHeight:1.25, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden" }}>{batch.productName}</div>
          <div style={{ color:"rgba(255,255,255,.45)", fontSize:13, marginTop:3 }}>
            {batch.destShop ? `${labelFor(batch.destShop)} · ` : ""}{relativeTimeFromIso(batch.createdAt) || fmtTime(batch.createdAt)}
            {batch.autoRefill && (
              <span style={{ marginLeft:6, fontSize:9, fontWeight:700, color:"#FBBF24", border:"1px solid rgba(251,191,36,.4)", borderRadius:5, padding:"1px 5px", verticalAlign:"middle" }}>
                {batch.shadow ? "AUTO (SHADOW)" : "AUTO"}
              </span>
            )}
            {[...new Set((batch.items || []).map((it) => it.webRef).filter(Boolean))].map((r) => (
              <span key={r} data-web-ref style={{ marginLeft:6, fontSize:9, fontWeight:800, color:"#4ACA7A", border:"1px solid rgba(74,202,122,.45)", borderRadius:5, padding:"1px 5px", verticalAlign:"middle", letterSpacing:".06em" }}>
                WEBSITE · {r}
              </span>
            ))}
          </div>
        </div>
        <span style={{ flexShrink:0, fontSize:13, color:"var(--id-quiet)", whiteSpace:"nowrap", textAlign:"right" }}>
          {pending.length} size{pending.length === 1 ? "" : "s"} · {pendingUnits(pending)} unit{pendingUnits(pending) === 1 ? "" : "s"}
          {resolved.length > 0 ? ` · ${resolved.length} done` : ""}
        </span>
        <span className="sg-chev sg-chev--r" style={{ color:"#4A7FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s", fontSize:13, flexShrink:0 }}>▸</span>
      </div>

      {open && batch.shadow && (
        // Shadow preview: exactly what Live Mode will create, but read-only.
        <div style={{ padding:"4px 14px 14px", borderTop:"1px solid rgba(251,191,36,.2)" }}>
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:10 }}>
            {pending.map(it => (
              <span key={it.orderId} style={{ border:"1px solid rgba(251,191,36,.35)", background:"rgba(251,191,36,.07)", borderRadius:10, padding:"6px 11px", fontSize:12.5 }}>
                <b style={{ color:"#fff" }}>{it.size}</b>
                <span style={{ color:"#FBBF24", fontWeight:700 }}> ×{it.qty}</span>
              </span>
            ))}
          </div>
          <div style={{ color:"rgba(255,255,255,.4)", fontSize:11, marginTop:10 }}>
            Shadow preview — the engine would create this request for real in Live Mode. Nothing to action yet.
          </div>
        </div>
      )}

      {open && !batch.shadow && (
        <div style={{ padding:"4px 14px 14px", borderTop:"1px solid rgba(60,110,255,.12)" }}>
          {resolved.length > 0 && <SizeStatusChips items={resolved} />}

          {/* Per-size stepper GRID — verbatim the Transfer screen's size boxes
              (Transfer.jsx expanded product: compact box per size, several per
              row, −/[number]/+ capped at hub stock) plus a corner ✕ to reject
              the size. Stepper is ALWAYS visible — 0-stock sizes just cap at 0
              ("0 here" in amber) instead of hiding the input. */}
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(118px, 1fr))", gap:8, marginTop:10 }}>
            {pending.map(it => {
              const cap = capOf(it);                           // = requested qty; the + button goes this high
              const rejected = !!rejects[it.orderId];
              const q = displayQ(it);
              return (
                <div key={it.orderId} style={{ position:"relative", background:CARD, borderRadius:10, padding:"7px 8px",
                       border: rejected ? "1px solid rgba(248,113,113,.5)" : q ? "1px solid rgba(74,222,128,.4)" : "1px solid rgba(60,110,255,.12)" }}>
                  {/* Corner ✕ — reject this size (tap again to undo). */}
                  <button onClick={() => toggleReject(it.orderId)} title={rejected ? "Undo reject" : "Reject this size"}
                          style={{ position:"absolute", top:-9, right:-9, width:32, height:32, borderRadius:16, fontSize:13, fontWeight:700, cursor:"pointer", lineHeight:1, display:"flex", alignItems:"center", justifyContent:"center", padding:0,
                                   border: rejected ? "1px solid rgba(248,113,113,.7)" : "1px solid rgba(180,40,40,.45)",
                                   background: "var(--id-pop)", color:"var(--sky-bad)" }}>
                    ✕
                  </button>
                  <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", marginBottom:5 }}>
                    <span style={{ fontSize:12, color:BLUE_L, fontWeight:700 }}><SizeTag size={it.size} item={it} />{it.webRef && <span data-web-ref style={{ marginLeft:4, fontSize:8.5, fontWeight:800, color:"#4ACA7A" }}>{it.webRef}</span>}</span>
                    <span style={{ fontSize:9, color:"rgba(255,255,255,.4)" }}>×{it.qty}</span>
                  </div>
                  {rejected ? (
                    <div style={{ height:30, display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, fontWeight:700, color:"#F87171" }}>rejected</div>
                  ) : (
                    <div style={{ display:"flex", alignItems:"center", gap:4 }}>
                      <button onClick={() => setQ(it.orderId, q - 1, cap)} style={{ ...crStepBtn, opacity: q <= 0 ? 0.4 : 1 }}>−</button>
                      <input type="number" inputMode="numeric" min="0" max={cap} value={q || ""} placeholder="0"
                             disabled={!canFulfil || cap <= 0}
                             onChange={(e) => setQ(it.orderId, e.target.value, cap)}
                             style={{ ...stockInput, width:"100%", minWidth:0, boxSizing:"border-box", textAlign:"center", padding:"6px 2px", opacity: (!canFulfil || cap <= 0) ? 0.5 : 1 }} />
                      <button onClick={() => setQ(it.orderId, q + 1, cap)} style={{ ...crStepBtn, opacity: q >= cap ? 0.4 : 1 }}>+</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {msg && <div style={{ marginTop:10, fontSize:11.5, color:"#F5A623" }}>{msg}</div>}

          <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:12 }}>
            <div style={{ flex:1, fontSize:11, color:"rgba(255,255,255,.45)" }}>
              {canFulfil
                ? `Send ${totalSend} unit(s)${totalReject ? ` · reject ${totalReject}` : ""} → ${batch.destShop ? labelFor(batch.destShop) : "shop"}`
                : "No stock role — you can Reject; transfers need a warehouse/admin stock role."}
            </div>
            <button onClick={send} disabled={!canSend}
                    style={{ padding:"11px 20px", borderRadius:10, fontSize:12.5, fontWeight:700, cursor: canSend ? "pointer" : "not-allowed",
                             background: canSend ? "rgba(0,150,70,.22)" : "rgba(255,255,255,.04)",
                             border: `1px solid ${canSend ? "rgba(0,180,80,.5)" : "rgba(255,255,255,.1)"}`,
                             color: canSend ? "#4ADE80" : "rgba(255,255,255,.35)", display:"flex", alignItems:"center", gap:6 }}>
              {busy ? "Sending…" : "Send"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Busy-guarded Undo for completed CR batches — undo now reverses REAL stock, so
// the button disables while in flight and surfaces refused reversals.
function UndoCRButton({ batch, onUndo }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await onUndo(batch);
      if (res?.errors?.length) alert(`Undo: ${res.ok} line(s) reversed, ${res.fail} kept — ${res.errors.join("; ")}`);
    } catch (e) {
      alert("Undo failed — check your connection and try again.");
      console.warn("CR undo failed:", e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button onClick={run} disabled={busy}
            style={{ padding:"7px 12px", borderRadius:10, border:"1px solid rgba(255,255,255,.12)", background:"rgba(255,255,255,.04)", color:"rgba(255,255,255,.7)", fontWeight:600, fontSize:11, cursor: busy ? "wait" : "pointer", opacity: busy ? 0.6 : 1, display:"flex", alignItems:"center", gap:5 }}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>
      </svg>
      {busy ? "Undoing…" : "Undo"}
    </button>
  );
}

function ClothingRefillsTab({ activeBatches, completedBatches, onFulfill, onUndo, hubCells, hubLabel, canFulfil, onViewPhoto, products, focusOrderKey = null, shops = ["marathon-pe", "trophy"] }) {
  // Accordion — one request expanded at a time so the whole queue stays scannable.
  const [openKey, setOpenKey] = useKept("ClothingRefillsTab.openKey", null);
  // Open = the working queue (only unresolved requests); History = resolved ones
  // (24h window upstream). Resolved requests LEAVE the main page entirely.
  const [view, setView] = useKept("ClothingRefillsTab.view", "open");
  useOpenAtTop(view);
  // Store filter — PE and Trophy requests are separate cards (grouping key
  // includes destShop) and this filter lets staff work ONE store's pile at a
  // time, so pickers always know exactly which store they're fulfilling.
  const [storeFilter, setStoreFilter] = useKept("ClothingRefillsTab.storeFilter", "all");
  const forStore = (arr) => storeFilter === "all" ? arr : arr.filter(b => (b.destShop || "") === storeFilter);
  const storeCount = (arr, s) => arr.filter(b => (b.destShop || "") === s).length;
  const shownActive = forStore(activeBatches);
  const shownCompleted = forStore(completedBatches);
  // THE OPEN LIST DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026). The order is frozen while the list is
  // open; a card that leaves it (Send, Reject — or resolved elsewhere) stays in its place, greyed, with what
  // happened ("Sent ✓", "Out of stock ✓") and the History card's own Undo, until the tab, the store or the
  // Open/History switch is changed, or Refresh is tapped. A card that would land ABOVE the ones shown waits
  // behind the floating "N new, tap to show" bar (shared/useStableList.js). Presentation only.
  // (Recomputed from the props it is built from — shownActive is a new array every render.)
  const sortedActive = useMemo(
    () => [...(storeFilter === "all" ? activeBatches : activeBatches.filter(b => (b.destShop || "") === storeFilter))]
      .sort((a, b) => String(a.createdAt || "").localeCompare(String(b.createdAt || ""))),
    [activeBatches, storeFilter]);
  // Shown in a kept-alive pane and then hidden (KeepAlivePanes) = he left: the frozen order starts again.
  const crPaneShown = usePaneShown();
  const crList = useStableList(view === "open" ? sortedActive : [], { getKey: (b) => b.batchKey, resetKey: `${hubLabel}|${storeFilter}|${view}|${crPaneShown ? "shown" : "hidden"}` });
  // A line's History record, by the line's own order id + request date (order ids are a daily counter).
  const resolvedByLine = useMemo(() => {
    const m = new Map();
    for (const b of completedBatches || []) for (const it of b.items || []) m.set(`${it.orderId}|${it.createdAt || b.createdAt}`, b);
    return m;
  }, [completedBatches]);
  const leftAs = (batch) => {
    const recs = [...new Set((batch.items || []).map((it) => resolvedByLine.get(`${it.orderId}|${it.createdAt || batch.createdAt}`)).filter(Boolean))];
    if (!recs.length) return { label: null, recs };
    const sts = new Set(recs.map((r) => r.status));
    const label = sts.size === 1 && sts.has("available") ? "Sent ✓" : sts.size === 1 && sts.has("rejected") ? "Out of stock ✓" : "Part sent ✓";
    return { label, recs };
  };
  const fmtTime = (iso) => {
    if (!iso) return "—";
    return new Date(iso).toLocaleTimeString([], { hour:"2-digit", minute:"2-digit" });
  };

  const pill = (on) => ({
    padding:"7px 16px", borderRadius:999, fontSize:12, fontWeight:700, cursor:"pointer",
    border: on ? "1px solid rgba(60,110,255,.5)" : "1px solid rgba(255,255,255,.1)",
    background: on ? "var(--sky-fill)" : "rgba(255,255,255,.03)",
    color: on ? BLUE_L : "rgba(255,255,255,.45)",
  });

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:12, paddingTop:12 }}>
      {/* Open / History pills (+ Refresh: the Open list as it is now — greyed cards go, waiting ones join) */}
      <div className="id-row">
        <button onClick={() => setView("open")} className="id-chip" aria-pressed={view === "open"}>Open{shownActive.length ? ` (${shownActive.length})` : ""}</button>
        <button onClick={() => setView("history")} className="id-chip" aria-pressed={view === "history"}>History{shownCompleted.length ? ` (${shownCompleted.length})` : ""}</button>
        {view === "open" && <button onClick={crList.refresh} className="id-chip" style={{ marginLeft:"auto" }}>Refresh</button>}
      </div>
      {view === "open" && <NewRowsBar count={crList.newCount} onShow={crList.showNew} style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 90px)" }} />}
      {/* Store pills — Marathon PE / Trophy refills never mix */}
      <div className="id-row">
        {[["all", "All stores"], ...shops.map((s) => [s, SHOP_LABELS[s] || s])].map(([val, label]) => (
          <button key={val} onClick={() => setStoreFilter(val)} className="id-chip" aria-pressed={storeFilter === val}>
            {label}{val !== "all" && storeCount(activeBatches, val) ? ` (${storeCount(activeBatches, val)})` : ""}
          </button>
        ))}
      </div>

      {/* OPEN — the working queue, ONE flat list (owner directive 2026-07-13):
          this is operational work, not a history view. Every unfulfilled
          request stays visible until fulfilled, withdrawn, or cancelled —
          sorted oldest-first so nothing rots at the bottom of a collapsed
          "yesterday" section. Age shows on each card; day-grouping lives only
          in History below. */}
      {view === "open" && (activeBatches.length > 0 || crList.rows.length > 0 ? (
        <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
          {crList.rows.map(({ item: batch, ...row }) => {
            const left = row.gone ? leftAs(batch) : { label: null, recs: [] };
            return (
              <StableRow key={batch.batchKey} row={{ ...row, done: left.label }} goneText="No longer open"
                         undo={left.recs.length ? <span style={{ display:"flex", gap:6 }}>{left.recs.map((rec) => <UndoCRButton key={rec.batchKey} batch={rec} onUndo={onUndo} />)}</span> : null}>
                <CRFulfillCard batch={batch} hubCells={hubCells} hubLabel={hubLabel} canFulfil={canFulfil}
                               onFulfill={onFulfill} onViewPhoto={onViewPhoto} products={products} fmtTime={fmtTime}
                               focusOrderKey={focusOrderKey}
                               open={openKey === batch.batchKey}
                               onToggle={() => setOpenKey(k => k === batch.batchKey ? null : batch.batchKey)} />
              </StableRow>
            );
          })}
        </div>
      ) : (
        <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem" }}>
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4ADE80" strokeOpacity="0.6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
          <div style={{ fontSize:"0.95rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No open CR requests.</div>
          <div style={{ fontSize:"0.8rem", color:"#333", marginTop:"0.4rem" }}>Shop refill requests appear here; resolved ones move to History.</div>
        </div>
      ))}

      {/* HISTORY — resolved requests (fulfilled / partial / rejected), day-grouped. */}
      {view === "history" && (completedBatches.length === 0 ? (
        <div style={{ textAlign:"center", color:"#444", padding:"3rem 1rem", fontSize:"0.9rem" }}>Nothing resolved recently.</div>
      ) : (
        <DayCollapsible
          sectionKey="clothing-done"
          items={shownCompleted}
          dateOf={(b) => b.resolvedAt || b.createdAt}
          keyOf={(b) => b.batchKey}
          hold={storeFilter}
          emptyMessage="No completed clothing refills."
          renderItem={(batch) => {
            const st = batch.status;                         // "available" | "partial" | "rejected"
            const accent = st === "rejected" ? "rgba(248,113,113,.5)" : st === "partial" ? "rgba(245,166,35,.5)" : "rgba(74,222,128,.5)";
            const tint   = st === "rejected" ? "rgba(248,113,113,.1)"  : st === "partial" ? "rgba(245,166,35,.1)"  : "rgba(74,222,128,.1)";
            const text   = st === "rejected" ? "#F87171"              : st === "partial" ? "#F5A623"              : "#4ADE80";
            const label  = st === "rejected" ? "Rejected" : st === "partial" ? "Partial" : "Fulfilled";
            return (
              <div style={{ background:CARD, border:`1px solid ${accent}`, borderLeft:`3px solid ${accent}`, borderRadius:RADIUS, padding:14, opacity:0.85 }}>
                <div style={{ display:"flex", alignItems:"flex-start", gap:12, marginBottom:8 }}>
                  <ProductPhoto productId={batch.productId} product={liveProductOf(products, batch.productId)} url={batch.productPhotoUrl} photo={batch.productPhoto} size={48} radius={10}/>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                      <span style={{ fontWeight:700, color:"rgba(255,255,255,.85)", fontSize:13 }}>{batch.productName}</span>
                      <span style={{ display:"inline-flex", alignItems:"center", gap:4, background:tint, color:text, border:`1px solid ${accent}`, borderRadius:999, padding:"1px 7px", fontSize:9, fontWeight:700, textTransform:"uppercase", letterSpacing:".5px" }}>
                        {label}
                      </span>
                    </div>
                    <div style={{ color:"rgba(255,255,255,.4)", fontSize:10 }}>
                      Submitted {fmtTime(batch.createdAt)}{batch.destShop ? ` · → ${labelFor(batch.destShop)}` : ""}
                    </div>
                    <SizeStatusChips items={batch.items} />
                  </div>
                </div>
                <div style={{ display:"flex", justifyContent:"flex-end" }}>
                  <UndoCRButton batch={batch} onUndo={onUndo} />
                </div>
              </div>
            );
          }}
        />
      ))}
    </div>
  );
}
