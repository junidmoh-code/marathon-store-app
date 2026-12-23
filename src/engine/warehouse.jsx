// ─── ENGINE: the hub's work (order queue, refills, clothing requests) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo } from "react";
import { ref, update, get } from "firebase/database";
import { database, auth } from "../firebase";
import { stockCellPath } from "../utils/sizeKey";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { runPerCell } from "../utils/perCellParallel";
import { stockSizeKey } from "../utils/sizeKey";
import { usePermissions } from "../components/PermissionsContext";
import { formatSize } from "../utils/sizeLabel";
import { setDisplaySlot } from "../components/stock/displaySlots";
import { compareHubQueue } from "../utils/hubQueueOrder.js";
import { allowPageZoom } from "../pageZoom.js";
import { countByDest } from "../components/stock/hub3PullCore";
import { concreteCount } from "../components/stock/pineDesignerCore";
import { stampPatch } from "../device/deviceStamp";
import { countReject, thisDevicePaused } from "../device/rejectCount";
import { PAUSED_MESSAGE } from "../device/deviceRejects";
import { useFocusOrder } from "../push/useFocusOrder";
import { sendFlowInit, sendFlowReduce } from "../utils/sendConfirm";
import { applyMovement } from "../components/stock/applyMovement";
import { readyPromisedByCell, promisedKey } from "../components/stock/availabilityCore";
import { useNetwork } from "../utils/useNetwork";
import { currentNetwork } from "../utils/networkStore";
import { listLocations as registryListLocations } from "../utils/networkRegistry";
import { divisionSendShop } from "../components/stock/displayDivisions";
import { useMySections } from "../utils/useMySections";
import { fallbackHub, hubOfRecord, stockHubIds, warehouseHubGroups, hubAllowedForViewer, orderIsAtHub, storedHubVerdict, warehouseTabKeys } from "../utils/sectionRouting";
import { useStockCells, useDisplayRowsState, usePathState } from "../components/stock/useStock";
import { withIndexedRequests } from "../components/stock/displayRequestCore";
import { useAllOpenDisplayIndex, readOpenIndexSoon } from "../components/stock/displayOpenIndexStore";
import { displaySaleEntryPath } from "../components/stock/displaySellCore";
import { displaySlotStoreFor, depletedTaskRevivable } from "../components/stock/displayPairCore";
import { sendDisplayRow, closeDisplayRow } from "../components/stock/displayRowStore";
import { hasOpenDisplayRequest, otherOpenDisplayRequests, requestStoreFor, openRowsFor, displayRowHubs, awaitsDisplaySale, isDivisionDisplayRequest } from "../components/stock/displayRowCore";
import { recordDivisionSend, clearDivisionSend } from "../components/stock/displaySentStore";
import { printDispatchLabel, SEND_PRINTS_LABEL } from "../components/stock/printDispatch";
import { useLaybys, useLaybyPulls } from "../components/layby/useLayby";
import { dispatchSkipsStock } from "../utils/dispatchStockPolicy";
import { storageHubOf, LAYBY_STATUS, laybyQueueRow } from "../components/layby/contract";
import { holdReleaseUpdate } from "../components/stock/onHoldRefill";
import { crLineCreatedAt, mergeActiveCRBatches } from "../components/stock/crQueueGrouping";
import { sizeRank as hubSizeRankOf } from "../components/stock/hubSizeRank";
import { isFootwearLine, productIsFootwear } from "../utils/footwearLine";
import { dispatchAllowsNegative } from "../utils/dispatchNegativeGate";
import {
  sendWhatsAppTemplate, STATUS, FONT, BG, CARD, BLUE, BORDER, RADIUS, GLOW, usePersistedTab, resolveProductById, HUB_LABELS, SHOP_LABELS, crHubsNow,
  getProductHubs, useHubOrders, updateOrder, logInsight, fireCRRefill, reverseCRRefill, fireCRUncounted, reverseCRUncounted, settleOrderWrite,
  runCRLeg, tsMs, HUB2_DISPATCH_HOLD_MS, HELD_DISPATCH_HUBS, useIsNarrow, SEND_CONFIRM_MS,
} from "./core";

export function useWarehouseEngine({ products = [], onExit }) {/*@lift useWarehouseEngine*/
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
  const [filter, setFilter] = useState("incoming");
  const [onHoldExpanded, setOnHoldExpanded] = useState(false);
  // THE HUB THIS DEVICE WORKS AS is whatever localStorage.warehouseHub says —
  // staff pick it, and a push deep link can write it. It is only HONOURED when
  // it is a hub this viewer's sections allow: anything else (the other
  // section's hub, a stale or made-up id) reads as "no hub picked" and the
  // picker below, which only offers allowed hubs, is shown instead.
  const { canSee: canSeeHub, registry: whNet } = useMySections();
  const [storedHub, setSelectedHub] = useState(() => localStorage.getItem("warehouseHub") || null);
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
  const [laybySub, setLaybySub] = useState("receiving");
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
  const [showRefilledCompleted, setShowRefilledCompleted] = useState(false);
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
      <div style={{ minHeight:"100vh", background:BG, color:"#fff", fontFamily:FONT, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", padding:"2rem" }}>
        <div style={{ fontWeight:"800", fontSize:"1.5rem", letterSpacing:"0.06em", marginBottom:"0.5rem", color:"#fff" }}>WAREHOUSE</div>
        <p style={{ color:"#555", marginBottom:"2.5rem", fontSize:"0.9rem" }}>Select your hub to continue</p>
        {/* Sections: the hubs come from the network registry, grouped by section
            and limited to the sections this viewer may work in. */}
        {warehouseHubGroups(whNet, canSeeHub).map((group, gi, groups) => (
        <div key={group.section} style={{ width:"100%", maxWidth:"520px", marginBottom:"1.25rem" }}>
        {groups.length > 1 && <div style={{ color:"#555", fontSize:"0.8rem", fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", marginBottom:"0.5rem" }}>{group.name}</div>}
        <div style={{ display:"flex", gap:"1rem", width:"100%", maxWidth:"520px" }}>
          {group.items.map(({ id: val, label }) => (
            <button key={val} onClick={() => selectHub(val)}
              style={{ flex:1, background:CARD, border:BORDER, borderRadius:RADIUS, padding:"2.2rem 0.75rem", cursor:"pointer", color:"#fff", textAlign:"center", boxShadow:GLOW, transition:"border-color 0.15s" }}
              onMouseEnter={e => { e.currentTarget.style.borderColor=`rgba(60,110,255,.5)`; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor=`rgba(60,110,255,.12)`; }}>
              <div style={{ fontWeight:"800", fontSize:"2rem", color:BLUE, marginBottom:"0.3rem" }}>{label}</div>
              <div style={{ color:"#555", fontSize:"0.85rem" }}>Tap to select</div>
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
  const tabDefs = warehouseTabKeys(whNet, selectedHub).map((key) => [key, ...tabMeta[key]]);/*@end useWarehouseEngine*/
  return {
    mainTab, setMainTab, displayRowsState, displayRows, filter, setFilter, onHoldExpanded, setOnHoldExpanded, canSeeHub, whNet, storedHub,
    setSelectedHub, selectedHub, liveOrders, openDisplayIndex, optimisticSent, setOptimisticSent, liveOrdersRef, sendingRef, orders, guardOrders,
    whNetSettled, whNetError, storedHubFate, orderInHub, selectHub, pickerOpenId, setPickerOpenId, hub3PullOpen, pineDesignerOpen, sendFlows,
    setSendFlows, sentBanner, setSentBanner, sendFlowKey, sendFlowDispatch, menuOpenId, setMenuOpenId, focusOrderKey, printToast, setPrintToast,
    showPausedToast, nowTick, setNowTick, laybys, laybyPulls, laybySub, setLaybySub, laybyPhoto, setLaybyPhoto, DISPLAY_REFILL_DELAY_MS,
    RESOLVED_VISIBLE_MS, DEPLETED_VISIBLE_MS, dueRefills, completedRefills, whProductsById, whPromised, depletedCards, depletedIdsKey, reviveTick,
    revivalBlockedIds, revivalBlockedKey, revivedIds, setRevivedIds, dismissedRevived, setDismissedRevived, dueWithRevived, completedSansRevived,
    showRefilledCompleted, setShowRefilledCompleted, sizeRank, clothingActiveBatches, clothingCompletedBatches, whStockPerm, whStockSuper, crActorRole,
    canFulfilCR, crHubCells, crPhoto, setCrPhoto, isWide, laybyNowIso, hubLaybyOrders, hubOrders, updateStatus, markSentWithTransfer, markSentAndPrint,
    sendTimeLabel, reprintDispatchLabel, recordDispatchTransfer, setDisplayRefillStatus, undoDisplayRefill, refillsBadge, clothingBadge, laybyHubOf,
    laybyBadge, fulfillCRBatch, undoClothingRefill, onHoldOrders, queueFilters, queueDateOf, webWaitingPick, filtered, incomingCount, tabMeta, tabDefs,
  };
}
