// ─── ENGINE: taking an order (Store Assistant) ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from "react";
import { ref, onValue, push, runTransaction, get } from "firebase/database";
import { useActiveStore, requestSwitch as requestActiveStoreSwitch, activeStoreStamp } from "../utils/activeStore";
import { database } from "../firebase";
import { isDeactivated, browsableProducts } from "../utils/deactivation";
import { showsDeactivated } from "../config/assistantVisibility";
import { useAssistantVisibility } from "../config/useAssistantVisibility";
import { assistantCatalogue } from "../components/assistant/assistantCatalogue";
import { heldProductKey, heldPredicate, stockedHerePredicate, hubReadState, unavailableProductIds, unavailableHint, unavailableLast } from "../components/assistant/divisionAvailability";
import { isMergedAway } from "../utils/mergedProducts";
import { stockCellPath, decodedCellKey } from "../utils/sizeKey";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { getNextOrderNumber, getNextRefillNumber } from "../utils/orderCounter";
import { bounceSocket } from "../offline/resumeReconnect.js";
import { stockSizeKey } from "../utils/sizeKey";
import { setUpdateBusy } from "../update/updateChecker";
import { usePermissions } from "../components/PermissionsContext";
import { normalizeSAPhone, isValidLocalSAPhone, toLocalSA } from "../utils/phone";
import { resolveOrderCustomer } from "../utils/orderCustomer";
import { formatSize } from "../utils/sizeLabel";
import { kidsBothLabel } from "../utils/kidsSizeChart";
import { setDisplaySlot, clearDisplaySlot } from "../components/stock/displaySlots";
import { divisionSlotShops, divisionSlotPath, combineDivisionSlots } from "../components/stock/divisionSlotsFeed";
import { assistantTextSearch, buildAssistantFuse } from "../components/assistant/assistantTextSearch";
import { applySplit, emptySplit, sameSplitResult, isSplitActive, warmBrands } from "../components/assistant/splitSearchCore";
import { isWallPreviewOn } from "../components/assistant/orderViewPreview";
import { ALT_PANEL_MAX } from "../components/assistant/WallAlternatives.jsx";
import { buildBrandIndex } from "../components/assistant/brandSearch";
import { sizeOrderState, sizesOf } from "../components/assistant/assistantOrderModel";
import { retailPriceOf } from "../utils/retailPrice";
import { usePriceRecheck } from "../components/assistant/usePriceRecheck";
import { popularTopIds, popularFirst, nameMatchesFirst } from "../components/assistant/popularSneakers";
import { usePopularSneakers } from "../components/assistant/usePopularSneakers";
import { readyPromisedByCell, cellAvailability, cellBlockInfo, isFootwearProduct, promisedKey, availableUnits, gatedSneakerHub, resolveSneakerSourcing, allocateSneakerCart, GATED_SNEAKER_HUBS, DISPLAY_PAIR_HUB, sneakerAlternates } from "../components/stock/availabilityCore";
import { alternativesForSize, alternativeSelection, MAX_ALTERNATIVES_SHOWN } from "../components/stock/alternativesCore";
import { NEIGHBOURS_FIELD } from "../utils/productNeighbours";
import { shownEntry, pickedEntry, ALTERNATIVES_LOG_PATH } from "../components/stock/alternativesTelemetry";
import { sellableLocations, labelFor, withSeedGaps } from "../components/stock/locations";
import { storesOf, backStockHubsOf, sectionOf as registrySectionOf } from "../utils/networkRegistry";
import { useMySections } from "../utils/useMySections";
import { placementHub, servingHubFor, usesSection2Hubs, orderPlacementCheck, sectionStamp } from "../utils/sectionRouting";
import { useStockCells, useStockCellsState, useDisplaySlotsState, useLocations, usePathState } from "../components/stock/useStock";
import { withIndexedRequests } from "../components/stock/displayRequestCore";
import { isPullLine, refusedDisplayLines, refusedLinesMessage } from "../components/stock/partnerCheckout";
import { useOpenDisplayIndex, readOpenIndexSoon } from "../components/stock/displayOpenIndexStore";
import { agedDisplayPair, displayPullLine, displaySaleEntryPath, displaySaleEntry, displaySellDayPath, countDisplaySales } from "../components/stock/displaySellCore";
import { displayUnitsByCell, slotsAfterOrderExits, displaySlotRepairs, displayRepairKey, pendingDisplayPullsByCell, mergePromised, displaySlotStoreFor } from "../components/stock/displayPairCore";
import { closeDisplayRowForPartnerSale } from "../components/stock/displayRowStore";
import { hasOpenDisplayRequest } from "../components/stock/displayRowCore";
import { DISPLAY_SENT_ROOT, oneDisplayPerDivision, sectionMarkerUnits, divisionSentUnits, displayMarkerFor, lastPairDisplay } from "../components/stock/displayMarkerCore";
import { shopUniverse } from "../utils/stores";
import { printOrderSlips } from "../print/orderSlip";
import { orderSizesForDisplay } from "../utils/sizeDisplayOrder";
import { findSubmitShortfall, submitShortfallMessage, reservedUnitsAt } from "../components/stock/orderSubmitGuard";
import { mergeReservedPromised, reservedCellInfo } from "../components/stock/reservedSizes";
import { useReservedSizes } from "../components/stock/useReservedSizes";
import { sectionSneakerHubs, sneakerPlacementHub, clothingHubFor, extraClothingHub, shopShelfFor, readsShopShelf, shopHeldView, shopHeldBookings } from "../utils/sectionSneakerHubs";
import { productIsFootwear } from "../utils/footwearLine";
import { btHandoff } from "../btHandoff/handoff.js";
import {
  sendWhatsAppTemplate, STATUS, resolveProductById, HUB_LABELS, CR_HUB_BY_UNIVERSE, NO_UNAVAILABLE, NO_LAST_PAIR, getProductHubs, writeOrder,
  logInsight, useCustomerIndex, useIsNarrow,
} from "./core";

export function useAssistantEngine({ products, onExit, orders = [] }) {/*@lift useAssistantEngine*/
  // The tongue-label finder (owner fix 4): a small overlay, visually secondary
  // to search — a shortcut, not the main path.
  const [labelFinderOpen, setLabelFinderOpen] = useState(false);
  const [search, setSearch]                             = useState("");
  // Mode selector — a 2-way toggle (Sneakers / Clothing), both CUSTOMER flows:
  //   "sneaker"  → sneakers, customer order (photo grid + size sheet)
  //   "clothing" → clothing, customer order (same grid + size sheet UX),
  //                RESTORED 2026-07-16: now routed to the universe's CR hub
  //                (hub2/hub3 — real stock, real transfer on Send) instead of
  //                the retired hubC trial, with live per-size hub availability
  //                greying out sizes the hub has zero of.
  //   "cr"       → Clothing Refill (bulk multi-size qty list → hub2/hub3) —
  //                RETIRED from the toggle (engine go-live 2026-07-12): the
  //                auto-refill engine owns shop refills. Its plumbing stays
  //                intact behind mode==="cr" as the manual fallback.
  // Helpers below derive product-type filtering, the card layout, and the
  // per-line intent from this one value.
  const [mode, setMode]                                 = useState("sneaker");
  const wantsClothing = mode === "clothing" || mode === "cr"; // product-type filter
  const isRefillMode  = mode === "cr";                        // bulk refill card UX
  // SHOP toggle (was the Central/Pine universe toggle). The assistant now picks a
  // physical SHOP — Marathon PE / Trophy / Pine — so each order records WHICH shop
  // it's for (order.destShop), which is what lets dispatch record a real
  // warehouse→shop stock transfer. The central/pine ROUTING universe is derived
  // from the chosen shop via shopUniverse(), so every downstream consumer (product
  // filter, computeHubForItem, placedHub/placedStore) is unchanged. Persists per
  // device so the Pine iPad stays Pine across reloads.
  const shopRegistry = useLocations();
  // withSeedGaps: a device whose stored copy of /locations predates a shop's
  // record (Concrete, 30 Oct 2026 — the Transfer screen's bug) would otherwise
  // offer that shop's assistants no shop at all. Stored records always win.
  const allShops = sellableLocations(withSeedGaps(shopRegistry));  // marathon-pe, trophy, marathon-pine, concrete
  const [selectedShop, setSelectedShop] = useState(() => {
    const saved = localStorage.getItem("storeAssistantShop");
    if (saved) return saved;
    // One-time migration from the old central/pine universe key.
    return localStorage.getItem("storeAssistantMode") === "pine" ? "marathon-pine" : "marathon-pe";
  });
  const selectShop = (next) => {
    localStorage.setItem("storeAssistantShop", next);
    setSelectedShop(next);
  };
  // Phase 15: per-user store assignment stays at central/pine granularity
  // (STORE_IDS / storeIds / UserManagement / POS posAccess are untouched).
  // `availableShops` expands that assignment into the physical shops the user may
  // pick: a "central" user → Marathon PE + Trophy; "pine" → Pine. Drives the
  // toggle below: 0 → block screen, 1 → auto-select + hide toggle, ≥2 → show.
  // (isSuperAdmin/hasPermission no longer destructured here — their only
  // consumer, the "Shop stock · view only" card's canAccessStock gate, was
  // removed with the card. Owner decision 2026-07-16.)
  const { user: assistantUser, permRecord: stockPermRecord } = usePermissions();
  // Desktop workspace kicks in at ≥1024px (laptop); phone + iPad keep tap→sheet.
  const isDesktop = !useIsNarrow(1024);
  // ALL-STORE ACCESS (Junid, 20 Nov 2026). Every account may order for every
  // shop. The shop shown here is THE active shop (src/utils/activeStore.js),
  // shared with every other screen: a destShop account starts at its HOME shop
  // and leaves it only through the full-screen confirmation; an account with no
  // home keeps its per-device choice (selectedShop) until it picks one here.
  // Before: destShop locked the picker to that one shop, otherwise the storeIds
  // universes and the viewer's sections narrowed it.
  const homeShop = stockPermRecord?.destShop || null;
  const activeStoreNow = useActiveStore();
  const activeShopMine = activeStoreNow.uid === assistantUser?.uid ? activeStoreNow.activeShop : null;
  const chosenShop = homeShop ? (activeShopMine || homeShop) : (activeShopMine || selectedShop);
  // `sectionNet` is the registry every hub question below is asked of. Hubs
  // stay behind the sections exactly as before; only the SHOP list is open.
  const { registry: sectionNet } = useMySections();
  const availableShops = allShops;
  const noStoreAccess = availableShops.length === 0;
  const singleShop    = availableShops.length === 1;
  useEffect(() => {
    if (availableShops.length === 0 || homeShop) return; // block screen / active store handle these
    if (!availableShops.some(s => s.id === selectedShop)) selectShop(availableShops[0].id);
  }, [availableShops, selectedShop, homeShop]);
  // Clamp at RENDER too: the effect above persists the correction but only runs
  // after commit, so the first paint (and the product filtering / order routing it
  // drives) must use this derived value — never a stale per-device shop.
  const effectiveShop = availableShops.some(s => s.id === chosenShop)
    ? chosenShop
    : (availableShops[0]?.id || chosenShop);
  // Routing universe derived from the chosen shop. THIS keeps every downstream
  // consumer keyed on central/pine unchanged.
  const effectiveStoreMode = shopUniverse(effectiveShop, sectionNet);
  // Is this shop one of the Section 2 pair (Marathon PE / Trophy)? This is the
  // question `effectiveStoreMode === "pine"` used to ask in the negative: with
  // Concrete, "not Pine" no longer means "central", so the Hub 1 / Hub 2
  // subscriptions and the display slots key on this instead.
  const onSection2Hubs = usesSection2Hubs(sectionNet, effectiveShop);
  // Live per-size availability at the SERVING CR hub (hub2 for PE/Trophy,
  // hub3 for Pine — CR_HUB_BY_UNIVERSE). Drives the clothing size grey-out:
  // a size the hub shows zero of can't be added (tap → inline "not available"
  // note), so staff learn on the spot instead of ordering into nothing. Live
  // RTDB subscription — one hub subtree only; /stock is readable by any
  // signed-in (non-anonymous) staff account, no stockRole needed for reads.
  // Marathon PE / Trophy: the literal map, as ever. Any other shop: its default
  // back-stock hub in the registry (Pine and Concrete → Hub 3). A shop with no
  // hub subscribes to nothing — NEVER null, which would stream all of /stock.
  const servingHub = servingHubFor(sectionNet, effectiveShop, CR_HUB_BY_UNIVERSE[effectiveStoreMode] || "hub2") || "__off__";
  const servingHubCells = useStockCells(servingHub);   // { pid: { size: cell } }
  // A shop outside Section 2 can keep one category (or one product) at a
  // SECOND hub — Concrete's flip to the Concrete Stockroom on the Network card.
  // That product's sizes must grey out on the hub that will actually send it,
  // not on the shop's default hub. One more hub subtree, and only while the
  // registry names a second hub for this shop: Marathon PE / Trophy, Pine, and
  // Concrete before any flip, read no hub here (the hook is pointed at the
  // empty `__off__` key, as the other optional hub reads in this file are).
  const extraHub = extraClothingHub(sectionNet, effectiveShop, servingHub);
  const extraHubCells = useStockCells(extraHub || "__off__");
  // ── WHAT PINE AND CONCRETE HOLD THEMSELVES (Junid, 9 Nov 2026) ────────────
  // A Pine or Concrete assistant reads Hub 3 for sneakers and the shop's OWN
  // cell for everything else, the same split the till deducts by. null for
  // Marathon PE / Trophy, so this subscribes to nothing and their screen reads
  // exactly what it read before. One location's subtree.
  const shopShelf = shopShelfFor(sectionNet, effectiveShop);
  const shopShelfState = useStockCellsState(shopShelf);
  const shopShelfAnswers = (p) => readsShopShelf(sectionNet, effectiveShop, p);
  // ONE DEFINITION OF "AVAILABLE" (2026-09-05). The zero-test below used to be
  // its own `Number(qty) || 0`; it now runs through availabilityCore's
  // availableUnits — the same arithmetic the sneaker lane uses at Hub 1 and
  // (from this change) Hub 2. Clothing nets no promises: readyPromisedByCell is
  // footwear-only, so the promised term is structurally 0 here.
  //
  // BYTE-IDENTICAL, and proved: for every value a cell can hold, availableUnits
  // agrees with the old expression on the OUT/IN test, on the add clamp, and on
  // the note's self-hide. The only difference is that a NEGATIVE cell now
  // reports 0 instead of its negative — and every consumer of this number
  // already floors at 0 (hub2SneakerAvailability.test.js exhausts it).
  //
  // CELL KEY (owner decision 2026-09-10). This lookup used to index the hub
  // subtree by the RAW declared size. Real /stock cells are keyed by
  // stockSizeKey — the one-size "Free Size" chip the order screen shows for a
  // sunglass / perfume / bag lives in the "_" cell, and a half-size in "5_5".
  // The raw lookup found no "Free Size" cell, read 0, and greyed every one-size
  // accessory out as "not available at Hub 2" while Hub 2 held units. Reading
  // through decodedCellKey makes this lane read the SAME cell that Send deducts
  // (stockCellPath) — the number shown and the number moved can't disagree.
  // decodedCellKey, NOT stockSizeKey: useStockCells hands back a DECODED map
  // ("5_5" → "5.5"), so the encoded key would miss every half size; the
  // decoded cell key matches one-size ("_"), half sizes and S/M/L/XL alike —
  // the same lookup the sneaker lane already uses (availabilityCore).
  // WHICH HUB, PER PRODUCT. Marathon PE / Trophy: the serving hub, always
  // (clothingHubFor hands `servingHub` straight back). Any other shop: the
  // product's back-stock hub in the registry. A hub this screen is not
  // streaming (a third one) falls back to the serving hub's cells — the
  // behaviour before this lookup existed.
  const clothingHubOf = (pid) => clothingHubFor(sectionNet, effectiveShop, productsById[pid], servingHub);
  const clothingCellsOf = (pid) => (shopShelfAnswers(productsById[pid]) ? shopHeld.cells
    : extraHub && clothingHubOf(pid) === extraHub ? extraHubCells : servingHubCells);
  const clothingHubLabelOf = (pid) => {
    if (shopShelfAnswers(productsById[pid])) return shopHeldLabels().join(" or ");
    const h = extraHub && clothingHubOf(pid) === extraHub ? extraHub : servingHub;
    return HUB_LABELS[h] || h;
  };
  const hubQty = (pid, size) => availableUnits(clothingCellsOf(pid)?.[pid]?.[decodedCellKey(size)]?.qty);
  // ── HUB 1 SNEAKER AVAILABILITY (2026-08-25) ───────────────────────────────
  // The sneaker mirror of the clothing subscription above: sneaker orders
  // sourcing from Hub 1 grey out (✕) sizes Hub 1 cannot supply, through the
  // shared resolver (availabilityCore.js — clamped cell quantity minus the
  // ready-order promises this device can see; displays count as stock). Same
  // one-hub-subtree pattern and cost as servingHubCells (~474 KB at build
  // time, noise against the ~3 TB/month total). `settled` gates the ✕ so a
  // still-loading subtree can never blank a grid; store-scoped devices see
  // only their own shop's /orders (rule-enforced), so the promised map is
  // partial there — that errs toward showing availability, never a false ✕.
  // Pine devices never source from Hub 1 (computeHubForItem returns hub3
  // there), so they skip the subscription entirely — no ~474 KB stream that
  // can never gate anything. A null location leaves settled=false, which the
  // gate already reads as "no ✕".
  const hub1CellsState = useStockCellsState(!onSection2Hubs ? null : "hub1");
  // ── HUB 2 SNEAKER AVAILABILITY (2026-09-05) ───────────────────────────────
  // The gap this closes: Hub 1 sneakers got the ✕ in August and Hub 2 clothing
  // has had its own since long before, but a HUB 2 SNEAKER — a shoe whose
  // product record routes to hub2 — was still orderable into nothing. Same
  // resolver, same gate, same tile; the ONLY new thing is the second hub's
  // data. No third code path (see sneakerHubOf below).
  //
  // COSTS NOTHING EXTRA ON THE WIRE. `stock/hub2` is ALREADY streamed on every
  // non-Pine device — servingHubCells subscribes to exactly this path for the
  // clothing grey-out (CR_HUB_BY_UNIVERSE.central === "hub2"). Two listeners
  // on one path share a single server subscription in the RTDB SDK's sync
  // tree, so this hook re-reads the cache, not the network. Pine skips it for
  // the same reason it skips hub1: computeHubForItem returns hub3 there, so
  // the gate could never fire and the stream would be pure cost.
  const hub2CellsState = useStockCellsState(!onSection2Hubs ? null : "hub2");
  const productsById = useMemo(() => {
    const m = {};
    for (const p of products || []) if (p?.id) m[p.id] = p;
    return m;
  }, [products]);
  // Ready promises PLUS pending display pulls: an incoming displayPairRequest
  // order claims a known unit whose slot is already tombstoned, so the tile
  // must not read as plain shelf stock during that window.
  // The MINUTE tick keeps the collection deadline honest on an idle device:
  // promiseFresh reads the clock inside the memo, so without a time term in
  // the deps a promise crossing the 20-minute deadline (owner directive
  // 2026-09-01) would only be re-judged when some unrelated /orders write
  // fired the listener — a quiet screen would hold the ✕ past the deadline.
  // 60s granularity means a size frees at most a minute late; the recompute
  // is one pass over the in-memory orders array, no read.
  const [promiseTick, setPromiseTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPromiseTick(v => v + 1), 60 * 1000);
    return () => clearInterval(t);
  }, []);
  // The two maps stay reachable SEPARATELY: the ✕ note names the 20-minute
  // collection hold only when a ready promise is involved — a pull claim
  // lives 48h and must not be miscalled a 20-minute hold (CodeRabbit, #546).
  const hub1ReadyPromised = useMemo(
    () => readyPromisedByCell(orders, "hub1", productsById),
    [orders, productsById, promiseTick]
  );
  const hub1PullPromised = useMemo(
    () => pendingDisplayPullsByCell(orders, productsById),
    [orders, productsById, promiseTick]
  );
  const hub1Promised = useMemo(
    () => mergePromised(hub1ReadyPromised, hub1PullPromised),
    [hub1ReadyPromised, hub1PullPromised]
  );
  // Hub 2's promises: READY ORDERS ONLY, and deliberately so. The display-pair
  // PULL lane (pendingDisplayPullsByCell) is a HUB 1 build — it is charged,
  // verified and netted at hub1 — and that map is NOT hub-scoped, so folding it
  // in here would let a Hub 1 pull claim ✕ an unrelated Hub 2 cell.
  //
  // This used to end "same reason the display marker below stays Hub 1 only",
  // and that sentence is now wrong twice over: the MARKER reads the serving
  // hub's slots (2026-09-08), and the slots node it reads was never hub1-scoped
  // — every hub's shops book rows in it. Only the pull is Hub 1's, and it is
  // the pull this paragraph is about.
  const hub2ReadyPromised = useMemo(
    () => readyPromisedByCell(orders, "hub2", productsById),
    [orders, productsById, promiseTick]
  );
  // ── A SECTION 1 SHOP'S SNEAKER HUBS (registry) ────────────────────────────
  // Marathon PE / Trophy use the Hub 1 / Hub 2 pair above and get an EMPTY
  // list here, so every hook below is handed null and reads nothing. Pine and
  // Concrete get the gated (live) hubs of their own section that serve them —
  // Hub 3 (utils/sectionSneakerHubs.js). A hub switched out of service on the
  // Network card leaves the list empty: no ✕, no extra stream.
  // One hook per slot, because a hook count cannot follow the registry.
  // Ready orders only — the display-pair pull lane is Hub 1's (see above).
  const sectionHubIds = useMemo(() => sectionSneakerHubs(sectionNet, effectiveShop), [sectionNet, effectiveShop]);
  const sectionHubA = sectionHubIds[0] || null;
  const sectionHubB = sectionHubIds[1] || null;
  const sectionCellsA = useStockCellsState(sectionHubA);
  const sectionCellsB = useStockCellsState(sectionHubB);
  // A shop-held item is offered from the shelf and the shop's hubs together;
  // shopHeldBookings says which of them each line is booked against.
  const shopHeld = useMemo(
    () => shopHeldView(shopShelfState, [sectionHubA && sectionCellsA, sectionHubB && sectionCellsB].filter(Boolean)),
    [shopShelfState, sectionHubA, sectionHubB, sectionCellsA, sectionCellsB]
  );
  const shopHeldLabels = () => [shopShelf, ...sectionHubIds].map((h) => HUB_LABELS[h] || h);
  const sectionPromisedA = useMemo(
    () => (sectionHubA ? readyPromisedByCell(orders, sectionHubA, productsById) : {}),
    [orders, productsById, promiseTick, sectionHubA]
  );
  const sectionPromisedB = useMemo(
    () => (sectionHubB ? readyPromisedByCell(orders, sectionHubB, productsById) : {}),
    [orders, productsById, promiseTick, sectionHubB]
  );
  // Which products this shop's own hubs hold a unit of — read off the cells
  // already streamed above, no extra read. undefined for Marathon PE / Trophy
  // (no section hubs), which is "no such rule" to the catalogue.
  // Keyed on the id list, so a sale at Hub 3 does not rebuild the catalogue
  // and its search index — only a product gaining its first cell there does.
  const sectionHeldKey = useMemo(
    () => (sectionHubA ? heldProductKey([sectionCellsA, sectionCellsB].map(hubReadState)) : null),
    [sectionHubA, sectionCellsA, sectionCellsB]
  );
  // What the shop itself holds lists too, but only what it may answer for: a
  // shoe's cell on a shop's own shelf says nothing (footwear sells from Hub 3).
  const shopHeldKey = useMemo(
    () => (shopShelf ? heldProductKey([hubReadState(shopShelfState)]) : ""),
    [shopShelf, shopShelfState.cells, shopShelfState.settled, shopShelfState.error]
  );
  const sectionStockedHere = useMemo(
    () => (sectionHeldKey === null ? undefined : stockedHerePredicate(heldPredicate(sectionHeldKey), heldPredicate(shopHeldKey), shopShelfAnswers)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sectionHeldKey, shopHeldKey, sectionNet, effectiveShop]
  );
  // ── DISPLAY-PAIR MARKER DATA (2026-08-26) ─────────────────────────────────
  // The live display slots — one ~60 KB listener (the marker cannot be
  // derived from stock cells; cost stated in useDisplaySlots). Skipped on
  // Pine, like the hub1 stock subscription above.
  const displaySlotsState = useDisplaySlotsState(onSection2Hubs);
  const displaySlots = displaySlotsState.value;
  // THE DISPLAY REGISTER USED TO JOIN HERE AS A SECOND SOURCE AND IT WAS THE
  // BUG. That node is write-only-upward history keyed pid__sizeKey (its one
  // reader is now the Display Registration card and the hub count's
  // offShelf.js); a display that changes size leaves its old row standing, so
  // one display drew two glyphs (51 products live, 2026-09-07 census —
  // docs/display-marker-findings.md). The slot is one record per product per
  // store: a replacement OVERWRITES it and a sale CLEARS it, so accumulation is
  // impossible by construction. One source, and this screen no longer streams
  // the ~172 KB register node at all.
  // Has the display lane actually ANSWERED? The one source, no read error. The
  // tile marker does not need this (a marker that arrives late is harmless);
  // the alternatives strip does, because an empty display map before the
  // subscription answers looks exactly like "nothing is on a floor", and the
  // display-only exclusion would fail open precisely when its evidence is
  // missing (independent review). A read ERROR makes it permanent.
  const displayLaneReady = displaySlotsState.settled && !displaySlotsState.error;
  // Has /orders answered at all? See useOrders — the flag rides on the array.
  // ANSWERED, AND STILL TRUSTWORTHY. An error after a first successful snapshot
  // leaves `settled` true with the last array in place, so every order-derived
  // gate went on treating retained evidence as current. Folding the error in
  // here reaches all three at once — the alternatives strip, the display-pair
  // pre-flight and the self-heal — and each already means "cannot verify" by
  // this flag being false. (CodeRabbit + final gate review.)
  const ordersSettled = orders?.settled === true && orders?.error !== true;
  // The projection derives from the same evidence, so it uses it only while it
  // is trustworthy; without it the marker falls back to the durable slot, which
  // is exactly the behaviour before any of this.
  const ordersForExits = ordersSettled ? orders : null;
  // THE EXITS ARE REPLAYED OFF THE ORDERS, not merely written. Every exit —
  // sale, replacement, retire, failed pull — already writes the slot, but all
  // four are best-effort (the ORDER is the fact that must never be lost), so a
  // dropped write would leave a marker standing on a shoe that has left the
  // floor with nothing to retry it. slotsAfterOrderExits replays the same
  // events from the orders this screen already streams and lets the newer of
  // the two win, so the marker clears at the sale and moves at the replacement
  // whether or not the slot write landed. No listener, no write, no cleanup.
  // ── S99: PINE AND CONCRETE READ THEIR OWN DIVISION'S SLOTS ────────────────
  // Two shared per-shop listeners (settings/displaySlots/<shop>), never the
  // whole node, and never started on a Marathon PE / Trophy device (their
  // shops list is empty there, so both paths are null and nothing opens).
  // usePathState keeps ONE listener per path for the whole app, so this is not
  // opened again per shoe or screen, and it closes when the device leaves.
  const slotShops = useMemo(
    () => divisionSlotShops(
      (registrySectionOf(sectionNet, effectiveShop) == null ? [] : storesOf(sectionNet, { section: registrySectionOf(sectionNet, effectiveShop) }).map((l) => l.id)),
      { onSection2Hubs, ownShop: effectiveShop }),
    [sectionNet, effectiveShop, onSection2Hubs]);
  const divSlotsA = usePathState(divisionSlotPath(slotShops[0]));
  const divSlotsB = usePathState(divisionSlotPath(slotShops[1]));
  const divisionSlotsState = useMemo(
    () => combineDivisionSlots(slotShops, [divSlotsA, divSlotsB]),
    [slotShops, divSlotsA, divSlotsB]);
  const displaySlotsLive = useMemo(
    () => oneDisplayPerDivision(
      slotsAfterOrderExits(onSection2Hubs ? displaySlots : divisionSlotsState.value, ordersForExits),
      (s) => registrySectionOf(sectionNet, s)),
    [onSection2Hubs, displaySlots, divisionSlotsState.value, ordersForExits, sectionNet]
  );
  // ── TWO LANES, TWO MAPS, AND THE NAMES SAY WHICH IS WHICH ─────────────────
  // A display slot answers two different questions and they must not be
  // conflated, because one of them can refuse a sale and the other cannot:
  //
  //   THE MARKER (informational). "Is a unit of this size standing on a shop
  //   floor?" Any hub CAN answer it — every hub's shops have walls — and it
  //   draws a glyph and nothing else: it nets nothing, gates nothing and blocks
  //   nothing (#576).
  //
  //   THE PULL (contractual). "May this order name an identified physical pair
  //   and instruct the warehouse to take it off a wall?" That is HUB 1 ONLY,
  //   by construction: the pull is charged to hub1 in the allocation, the
  //   checkout pre-flight verifies it against hub1, and pendingDisplayPullsByCell
  //   is keyed pid::sizeKey with NO hub term — so it may only ever be netted
  //   against a hub whose lane actually raises those claims. Netting it
  //   anywhere else imports a Hub 1 claim's ✕ onto an unrelated cell.
  //
  // Before this the marker rode the pull lane's map and the pull lane's
  // predicate, so it inherited hub1 scope it never needed — and Trophy's 113
  // hub2-booked displays drew nothing at all, though each names a real shop and
  // a real size (live census 2026-09-08). They are separate names now so that
  // widening one can never quietly widen the other.
  //
  // ── ONE MAP PER MARATHON HUB, AND HUB 3 IS NOT ONE OF THEM ────────────────
  // The glyph asks the SERVING hub. The whole-node feed (displaySlotsState)
  // is Section 2 only: it carries every division's walls and arrives with a
  // repair effect that writes it. A Pine or Concrete device (S99, 17 Dec 2026)
  // gets its glyph from the per-shop division feed instead (divisionSlotsFeed),
  // through the section map below, so hub3 needs no map of its own here.
  const displayUnitsByHub = useMemo(() => Object.fromEntries(
    GATED_SNEAKER_HUBS.map((h) => [h, displayUnitsByCell(displaySlotsLive, h)])
  ), [displaySlotsLive]);
  // THE PULL LANE'S MAP. Hub 1, and it stays Hub 1 — the checkout pre-flight is
  // its only reader. If the pull lane is ever extended to another hub, that
  // change has to give pendingDisplayPullsByCell a real hub filter FIRST
  // (displayPairCore's own header says so); widening the marker did not and
  // must not be read as having done so.
  const hub1DisplayUnits = displayUnitsByHub.hub1;
  // ── S70: THE MARKER'S TWO EXTRA SOURCES (displayMarkerCore.js) ────────────
  // Registered walls of THIS side booked at no hub / another hub, and division
  // sends no shop has registered yet. Marker-only: nothing below gates a size
  // or feeds the pull lane, which keep reading the serving hub's map above.
  const mySection = (onSection2Hubs || slotShops.length) ? registrySectionOf(sectionNet, effectiveShop) : null;
  const mySectionStores = useMemo(
    () => (mySection == null ? [] : storesOf(sectionNet, { section: mySection }).map((l) => l.id)),
    [sectionNet, mySection]);
  const sectionDisplayUnits = useMemo(
    () => sectionMarkerUnits(displaySlotsLive, mySectionStores),
    [displaySlotsLive, mySectionStores]);
  // A small node (one entry per product per division); read live, whole.
  const displaySentState = usePathState(onSection2Hubs ? DISPLAY_SENT_ROOT : null);
  const sentDisplayUnits = useMemo(
    () => divisionSentUnits(displaySentState.value, {
      division: mySection, slots: displaySlotsLive, divisionStores: mySectionStores, nowMs: serverNowMs(),
    }),
    // promiseTick: the screen's periodic tick, so a sent marker past its two
    // weeks drops while the screen stays open (CodeRabbit).
    [displaySentState.value, mySection, displaySlotsLive, mySectionStores, promiseTick]);
  // ── AND THE REPAIR IS PERSISTED, because the projection alone cannot hold ──
  // Two reasons a derived-only fix un-fixes itself, both found in review:
  //   • /orders IS EPHEMERAL — ids recycle daily. When the order that proves
  //     the exit is overwritten, the projection reverts and the ghost is back.
  //   • THE ORDER FEED IS STORE-SCOPED (useOrders(myShop), rules-enforced).
  //     When Trophy pulls a pair standing on Marathon PE's floor, PE's own
  //     device never receives that order and would keep the ghost for ever.
  // So the device that CAN see the evidence writes the durable record for
  // every device that cannot, through the ordinary fenced writers, stamped
  // with the EVENT's instant — which makes the repair indistinguishable from
  // the write that was dropped, so it can never win over a real transition
  // that landed in between. Idempotent, once per repair per session; a repair
  // that fails is found again on the next load. Nothing here runs until
  // the slots subscription has actually answered — an empty map before it
  // lands would otherwise read as "no slot" and mint a create.
  const repairedRef = useRef(new Set());
  useEffect(() => {
    if (!displaySlotsState.settled || displaySlotsState.error || !ordersSettled) return;
    const repairs = displaySlotRepairs(displaySlots, ordersForExits);
    for (const r of repairs) {
      const k = displayRepairKey(r);
      if (repairedRef.current.has(k)) continue;
      repairedRef.current.add(k);
      // ONE ATTEMPT PER REPAIR PER SESSION, and the key is remembered whatever
      // the outcome. An earlier cut un-remembered a FAILED repair so it would
      // "retry" — but the effect re-runs on every /orders snapshot, so a repair
      // that fails persistently was resubmitted on every unrelated till
      // transaction, from every device at once (reviewer's case). A failure now
      // simply waits for the next load, which is when the divergence is found
      // again. Nothing user-facing waits on this write.
      // loseTies: a repair decided what to write against a SNAPSHOT, and a real
      // write stamped the same instant may have landed since. Its own fence is
      // strict; the transaction's must be too, or the repair could still clear
      // a replacement that had just arrived.
      const done = r.op === "clear"
        ? clearDisplaySlot({ store: r.store, productId: r.productId, source: r.source, orderId: r.orderId, at: r.at, loseTies: true })
        : setDisplaySlot({ store: r.store, productId: r.productId, productName: r.productName,
                           size: r.size, bookedHub: r.bookedHub, source: r.source, orderId: r.orderId, at: r.at, loseTies: true });
      // The writers resolve { ok: true, superseded } / { ok: true, noop } when a
      // transaction legitimately aborts, which is indistinguishable from "wrote
      // fine" to a bare .catch(). A repair is the one write here nobody is
      // watching, so it says what happened. `superseded`/`noop` are EXPECTED —
      // a real transition beat it, which is the fence working — and are logged
      // as information, not failure.
      done.then((res) => {
        if (res && res.ok && (res.superseded || res.noop)) {
          console.info("[displaySlot] repair skipped — a newer transition stands:", k);
        } else if (!res || res.ok !== true) {
          console.warn("[displaySlot] repair FAILED, retrying on next load:", k, res && res.message);
        }
      }).catch((err) => {
        console.warn("[displaySlot] repair threw, retrying on next load:", k, String(err?.message || err));
      });
    }
  }, [displaySlots, ordersForExits, displaySlotsState.settled, displaySlotsState.error, ordersSettled]);
  // ── SHOP-SWITCH GUARD ─────────────────────────────────────────────────────
  // The SHOP toggle silently re-routes EVERY order placed afterwards to that
  // store's warehouse→shop transfer (order.destShop). A single mis-tap here
  // (Trophy → Marathon PE, etc.) sends real stock to the wrong branch with no
  // undo. So the toggle no longer switches on tap — it stages the target shop
  // and a hard, red confirm modal stands between the tap and the switch.
  // `pendingShopSwitch` holds the target shop id awaiting confirmation (null =
  // no prompt showing).
  // A destShop account goes through the app-wide switch instead (its full-screen
  // modal, banner and audit line — src/components/ActiveStoreLayer.jsx); this
  // local modal stays for accounts with no home shop.
  const [pendingShopSwitch, setPendingShopSwitch] = useState(null);
  const requestShopSwitch = (next) => {
    if (!next || next === effectiveShop) return;   // tapping the current shop is a no-op
    if (homeShop) { requestActiveStoreSwitch(next); return; }
    setPendingShopSwitch(next);
  };
  // No home shop, already confirmed on the desktop's own sheet: commit.
  const commitShopDirect = (next) => {
    if (!next || next === effectiveShop) return;
    selectShop(next); setAffirmedShop(next); requestActiveStoreSwitch(next);
  };
  const confirmShopSwitch = () => {
    // An explicit, confirmed switch IS an affirmation of the destination, so the
    // placement guard below won't prompt again for the shop they just chose.
    if (pendingShopSwitch) {
      selectShop(pendingShopSwitch);
      setAffirmedShop(pendingShopSwitch);
      requestActiveStoreSwitch(pendingShopSwitch); // no home: switches at once, logged
    }
    setPendingShopSwitch(null);
  };
  // ── PLACEMENT DESTINATION GUARD ────────────────────────────────────────────
  // The shop-switch modal above only fires when the toggle is TAPPED. It does
  // nothing for a device left on the wrong shop from an earlier session that is
  // never switched — the exact hole behind the cross-shop mis-routes (a device
  // serving Marathon PE but stuck on "Trophy" silently shipped PE orders into
  // Trophy's stock cell; PE then sold from a cell that never received the +1 and
  // went negative). So for multi-shop users, the FIRST placement after load or a
  // shop change must AFFIRM the destination shop before any order is written.
  // Single-shop-locked users can't mis-route, so they are never prompted.
  const [affirmedShop, setAffirmedShop] = useState(null);
  const [destConfirm,  setDestConfirm]  = useState(null);   // { run } — a placement awaiting affirmation
  // A destShop account confirmed any shop other than its own in the app-wide
  // modal already, and its own shop needs no affirming — so it is never asked.
  const needsDestConfirm = !homeShop && !singleShop && !noStoreAccess && affirmedShop !== effectiveShop;
  const runDestConfirm = () => {
    setAffirmedShop(effectiveShop);
    const pending = destConfirm;
    setDestConfirm(null);
    pending?.run?.();
  };
  const [selected, setSelected]                         = useState(null);   // product in size picker
  const [qvSheetProduct, setQvSheetProduct]             = useState(null);   // S115: desktop quick-view product (reported by the child)
  // Tapping a product photo opens a full-screen lightbox so staff can see the
  // complete (uncropped) image. Holds the photo URL to show, or null.
  const [fullPhoto, setFullPhoto]                       = useState(null);
  // Refill tracking page (CR tab) — opened via the "Track requests" button.
  const [trackingOpen, setTrackingOpen]                 = useState(false);
  const trackingPending = useMemo(
    () => (orders || []).filter(o => o && o.customerName === "Shop Refill" && o.destShop === effectiveShop && !o.clothingRefillStatus).length,
    [orders, effectiveShop]
  );
  // Scroll-to-top FAB: appears once the user has scrolled past the search box so
  // a single tap returns to the top (the search bar) after browsing the grid.
  const [showScrollTop, setShowScrollTop]               = useState(false);
  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 400);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const scrollToTop = () => window.scrollTo({ top: 0, behavior: "smooth" });
  const [pendingSize, setPendingSize]                   = useState("");
  // Clothing availability note — { size, left } for the size the assistant
  // tapped/added that the serving hub can't (fully) cover; `left` is how many
  // more units could still be added when it was raised (0 = none). Renders
  // the inline note above the size row. Self-clears live: it only shows while
  // remaining-at-hub (hub qty minus units already in the cart) is still ≤
  // `left`, so arriving stock or a shrinking cart drops it on the next
  // snapshot.
  const [naNote, setNaNote]                             = useState(null);
  // No-size products (bags, accessories, perfume, one-size) order as "Free Size" —
  // "_"/blank placeholders aren't real sizes. Keeps the size sheet from dead-ending.
  const selectedSizes = useMemo(() => {
    // Same ascending order as the desktop grid's sizesOf.
    const real = orderSizesForDisplay((selected?.sizes || []).filter(s => s && String(s).trim() && s !== "_"));
    return real.length ? real : ["Free Size"];
  }, [selected]);
  const [pendingQty,  setPendingQty]                    = useState(1);
  const [pendingDisplayRequest, setPendingDisplay]      = useState(false);
  const [pendingDisplayPartner, setPendingDisplayPartner] = useState(false);
  // Cart line shape:
  //   sneaker: { product, size, requestDisplay, requestDisplayPartner }
  //   clothing: { product, size, qty, productType:"clothing" }
  const [cart, setCart]                                 = useState([]);
  // S104-SPLITSEARCH: the second search bar (left brand + size, right price).
  // Lives here (not in a layout) so the phone grid and the desktop overlay read
  // the same list.
  const [split, setSplit]                                 = useState(emptySplit);
  // Units of a clothing product+size already in the cart — availability checks
  // compare against hubQty MINUS these, so stacked adds (stepper, repeated
  // quick-adds) can never order more than the hub actually holds.
  const clothingInCart = (pid, size) =>
    cart.filter(l => l.productType === "clothing" && l.product?.id === pid && l.size === size).length;
  const [checkoutOpen, setCheckoutOpen]                 = useState(false);
  const [customerName, setCustomerName]                 = useState("");
  const [customerPhone, setCustomerPhone]               = useState("");
  // Ticked by default (Junid, 2026-10-20) — staff untick it for a customer
  // who says no. closeCheckout resets it to ticked as well.
  const [marketingOptIn, setMarketingOptIn]             = useState(true);
  const [lastOrders, setLastOrders]                     = useState([]);
  const [submitting, setSubmitting]                     = useState(false);
  // ── CART BELONGS TO ONE SHOP ──────────────────────────────────────────────
  // All-store access (20 Nov 2026): the active shop can change under a full
  // cart — a confirmed switch, the banner's "Back to …", or the automatic
  // return home at SA midnight. Lines were priced, routed and stock-checked
  // for the shop they were added under, so a shop change EMPTIES the cart and
  // says so, rather than silently placing them for another shop.
  const cartShopRef = useRef(effectiveShop);
  const [cartClearedNote, setCartClearedNote] = useState(null);
  // A checkout in flight finishes for the shop it started in (its lines are
  // already captured); the cart is emptied once it is done. A destination
  // confirmation waiting for the old shop is dropped — the next placement asks
  // again for the current shop.
  useEffect(() => {
    if (submitting) return;
    const prev = cartShopRef.current;
    if (prev === effectiveShop) return;
    cartShopRef.current = effectiveShop;
    setDestConfirm(null);
    setCart((c) => {
      if (c.length > 0) setCartClearedNote({ from: prev, to: effectiveShop, n: c.length });
      return c.length > 0 ? [] : c;
    });
  }, [effectiveShop, submitting]);
  // The submit-time stock guard's refusal, shown ON the checkout sheet (both
  // the phone sheet and the desktop panel) rather than in an alert that a tap
  // dismisses. Any cart change clears it: the assistant's next move is to drop
  // the line it names, and the stale sentence must not outlive that.
  const [submitRefusal, setSubmitRefusal]               = useState("");
  useEffect(() => { setSubmitRefusal(""); }, [cart]);
  // Autocomplete dropdown open-state per input. Tap a suggestion or the
  // "+ Add new" row to dismiss; typing in the input reopens.
  const [nameDropdownOpen, setNameDropdownOpen]   = useState(false);
  const [phoneDropdownOpen, setPhoneDropdownOpen] = useState(false);
  const customerIndex = useCustomerIndex();
  const pickCustomer = (c) => {
    setCustomerName(c.name || "");
    // Existing customers are stored normalised (+27…); show the strict local
    // 0XXXXXXXXX form so the required-phone validation passes.
    setCustomerPhone(toLocalSA(c.phone || ""));
    setNameDropdownOpen(false);
    setPhoneDropdownOpen(false);
  };

  // Filter products by the active mode (sneaker vs clothing) + search box.
  // Existing products without productType are treated as sneakers.
  // SNEAKERS stay store-gated: Phase 14B Central shows hub1/hub2 products, Pine
  // shows hub3. CLOTHING (both customer + refill) is visible to ALL stores — no
  // hub gating — so every assistant can order/refill clothing regardless of
  // which store they're on.
  // Products matching the active mode (sneaker/clothing) + store universe,
  // BEFORE any text search. The fuzzy search runs over this candidate set so a
  // typo can never pull in products from the wrong mode/hub.
  // ── THE DEACTIVATION GATE (owner spec 2026-09-05, BUG 1 + 1b) ──────────────
  // A deactivated product is COMPLETELY ABSENT from this screen — not greyed,
  // not badged, not showing zero sizes. It was badged before, and that cost
  // real sales: the assistant found the deactivated duplicate, saw no sizes,
  // and told the customer there was no stock while the sizes sat under the
  // other copy. The exemption is Marathon Pine (uncounted Hub 3, manual floor),
  // and it lives in /config/assistantView so it can be switched off without a
  // deploy — see src/config/assistantVisibility.js for the whole contract.
  //
  // THE GATE IS APPLIED IN `base`, DELIBERATELY. `base` is the ONE pool this
  // screen derives everything from: the browse grid, the Fuse index, the
  // barcode/SKU code-hit branch, the 1-char substring branch, the desktop
  // overlay's catalog, and the tongue-label finder. Filtering here is what
  // makes "not findable by search either" structurally true instead of a rule
  // four call sites have to remember.
  const { deactivatedShops } = useAssistantVisibility();
  const showDeactivated = showsDeactivated(deactivatedShops, effectiveShop);

  const base = useMemo(
    () => assistantCatalogue({
      products, wantsClothing, storeMode: effectiveStoreMode, showDeactivated, isDeactivated,
      // Marathon PE / Trophy: null → the hub1/hub2 tag rule, unchanged. Any
      // other shop: the hubs the registry says hold ITS back stock.
      servedHubs: onSection2Hubs ? null : backStockHubsOf(sectionNet, effectiveShop),
      // A TAG IS AN INTENTION; A CELL IS A FACT (availabilityCore). A shoe one
      // of this shop's own hubs holds is this shop's to sell whatever its tag
      // says — 9 Nov 2026: nine shoes, 109 units, counted at Hub 3 and tagged
      // Hub 1 / Hub 2, were on no Pine or Concrete grid. Marathon PE / Trophy
      // pass nothing and keep the tag rule exactly.
      stockedHere: sectionStockedHere,
    }),
    [products, wantsClothing, effectiveStoreMode, showDeactivated, onSection2Hubs, sectionNet, effectiveShop, sectionStockedHere]);

  // `browse` is what the GRID renders with no query. For every strict store it
  // is already identical to `base` (the gate above removed them); for an EXEMPT
  // store it must NOT drop them — Pine's assistant view shows everything —
  // so browsableProducts runs only when the gate is off. One pair of memos
  // feeds BOTH the phone grid (`filtered` below) and the desktop overlay (which
  // takes `products={browse}` + `searchResults={filtered}`), so neither can drift.
  const browse = useMemo(() => (showDeactivated ? base : browsableProducts(base)), [base, showDeactivated]);
  // A card about to say "No price set" while this device serves /products from
  // its mirror: that one row is re-read once against the server, and patched if
  // the mirror missed the price (docs/ASSISTANT-NO-PRICE-SET.md).
  usePriceRecheck(base);

  // THE ORDERING PREDICATE, once. At a strict store `base` no longer contains a
  // deactivated product at all, so this can only ever fire on a cart line added
  // before someone tapped Deactivate (the stale-cart window the submit guard
  // closes). At an EXEMPT store it is permanently false — Pine sees the card
  // AND may order it, because the shoe may be on Pine's uncounted shelf. It is
  // passed into AssistantDesktop so the two layouts cannot disagree.
  const deadForOrder = useCallback(
    (p) => !showDeactivated && isDeactivated(p),
    [showDeactivated]);

  // Fuzzy search (Fuse.js): typo- and case-tolerant matching over name +
  // category. Rebuilt only when `base` changes (memoised — fine for ~1.2k
  // products). Tuned to surface close matches ("avryn"/"avrn"/"avryen" →
  // "Adidas Avryn") without going so loose it returns everything:
  //   threshold 0.4  → moderate fuzziness
  //   ignoreLocation → match anywhere in the string (partial matches)
  //   minMatchCharLength 2 → ignore 1-char noise (1-char queries handled below)
  const fuse = useMemo(() => buildAssistantFuse(base), [base]);

  // Searching runs against a DEFERRED copy of the query: React paints the
  // keystroke in the input first, then re-runs this filter at lower priority.
  // Without it, every character waited on a Fuse pass over the whole catalog
  // plus a full grid re-render before it appeared — which is why typing into
  // the search box on the till lagged behind the keyboard.
  const deferredSearch = useDeferredValue(search);
  // The sneaker-wall preview (orderViewPreview.js). The toggle reloads the
  // page, so it changes only when the signed-in account does.
  // The stored switch counts only for the accounts that may set it, so a flag
  // left in a shared till's browser never reaches staff (architect review).
  const wallPreview = useMemo(() => isWallPreviewOn({ email: assistantUser?.email }), [assistantUser?.email]);
  // The brands in the pool, for "typing a brand name filters by brand" — the
  // sneaker wall has no brand dropdown (components/assistant/brandSearch.js).
  const brandIndex = useMemo(() => buildBrandIndex(base), [base]);
  const textFiltered = useMemo(() => {
    const q = deferredSearch.trim();
    if (!q) return browse;   // no query = browsing: deactivated products are not on offer
    // Code hits first (barcode / SKU / per-size code / label number), then brand, then the fuzzy name match: all of it in
    // components/assistant/assistantTextSearch.js, shared with the Display Registration card (20 Dec 2026).
    return assistantTextSearch({ base, fuse, brandIndex, q });
  }, [deferredSearch, base, browse, fuse, brandIndex]);

  // Compute the hub an order placed right now should land in. Single source
  // of truth used for both `hub` (legacy field) and `placedAtHub` (Phase 14B).
  const computeHubForItem = (item) => {
    // Not Marathon PE / Trophy: the shop's back-stock hub for this product,
    // from the registry — Pine → Hub 3; Concrete → Hub 3 or its Stockroom.
    if (!onSection2Hubs) return placementHub(sectionNet, effectiveShop, item.product, () => null);
    // Display (partner) requests route to the hub where the PRODUCT actually
    // lives — not a forced global default. (Previously partner requests always
    // returned "hub1"; now they resolve to the product's own hub like every
    // other line, so a hub2 product's display request lands in hub2, etc.)
    return getProductHubs(item.product).find(h => h === "hub1" || h === "hub2") || "hub1";
  };

  // ── THE SNEAKER GRID GATE (2026-08-25; Hub 2 joined 2026-09-05) ───────────
  // A sneaker size the serving hub has none available of renders as ✕ — not
  // tappable, no order line, a note on tap saying why. HUB 1 AND HUB 2: the
  // shoe's own product record decides which hub answers (computeHubForItem, the
  // same routing the order itself will take), so the tile is always gated by
  // the hub that would actually have to supply it. Pine/hub3 keeps exactly
  // yesterday's behaviour — computeHubForItem returns hub3 there and
  // sneakerHubOf refuses it — as do the shops, which never run this screen's
  // gate at all. Pinned by hubIsolation.test.js.
  //
  // ONE PATH, TWO HUBS. Hub 2 did NOT get its own predicate, its own
  // arithmetic or its own tile: sneakerHubOf names the hub and every helper
  // below indexes its data by that name. A second, hub-named copy of sneakerOut
  // sitting beside this one is exactly the drift this file's availability work
  // exists to prevent — hubIsolation.test.js refuses to let one appear.
  //
  // The gate opens only once THAT hub's subtree has settled, and never on a
  // read error. isFootwearProduct, not merely "not clothing": the sneaker
  // browse grid also carries perfumes, bags and one-size accessories (no
  // productType), whose availability promises this gate does not model — they
  // keep yesterday's behaviour. (Adversarial review, PR #446.)
  // gatedSneakerHub lives in availabilityCore next to the resolver it feeds, so
  // "which hub answers" is testable without mounting the screen (hubIsolation).
  const sneakerCellsState = (hub) => (hub === "hub2" ? hub2CellsState : hub1CellsState);
  const sneakerPromisedMap = (hub) => (hub === "hub2" ? hub2ReadyPromised : hub1Promised);
  // A Section 1 shop's own hubs, by id. EMPTY for Marathon PE / Trophy, so the
  // two lookups below fall straight through to the pair above for them.
  const sectionSneaker = {
    ...(sectionHubA ? { [sectionHubA]: { state: sectionCellsA, promised: sectionPromisedA } } : {}),
    ...(sectionHubB ? { [sectionHubB]: { state: sectionCellsB, promised: sectionPromisedB } } : {}),
    // The shop's own shelf, so the gate can read it by name. No resolver ever
    // chooses it: alternates come from the gated hubs only.
    ...(shopShelf ? { [shopShelf]: { state: shopHeld, promised: {} } } : {}),
  };
  const sneakerCellsOf = (hub) => sectionSneaker[hub]?.state || sneakerCellsState(hub);
  const basePromisedOf = (hub) => sectionSneaker[hub]?.promised || sneakerPromisedMap(hub);
  // S115-RESERVED: the grid nets units reserved for website / other shop orders
  // for the product whose size sheet (phone sheet or desktop quick-view) is open.
  // Same rule as checkout's heldFor: held + max(promised, readyHeld). The merged
  // maps feed ONLY the grid (sneakerOut / sourcing / why / cart allocation);
  // checkout's promisedFor below stays on the un-merged maps (heldFor nets holds).
  const reservedSheetEntries = useMemo(() => {
    const out = [];
    for (const p of [selected, qvSheetProduct]) {
      if (p && p.id && isFootwearProduct(p) && !out.some((e) => e.pid === p.id)) out.push({ pid: p.id, sizes: sizesOf(p) });
    }
    return out;
  }, [selected, qvSheetProduct]);
  const reservedByHub = useReservedSizes(reservedSheetEntries);
  const reservedPromisedMaps = useMemo(() => ({
    hub1: mergeReservedPromised(hub1Promised, reservedByHub.hub1),
    hub2: mergeReservedPromised(hub2ReadyPromised, reservedByHub.hub2),
    ...(sectionHubA ? { [sectionHubA]: mergeReservedPromised(sectionPromisedA, reservedByHub[sectionHubA]) } : {}),
    ...(sectionHubB ? { [sectionHubB]: mergeReservedPromised(sectionPromisedB, reservedByHub[sectionHubB]) } : {}),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [reservedByHub, hub1Promised, hub2ReadyPromised, sectionHubA, sectionHubB, sectionPromisedA, sectionPromisedB]);
  const sneakerPromisedOf = (hub) => reservedPromisedMaps[hub] || basePromisedOf(hub);
  const sneakerGateReady = (hub) => {
    const st = sneakerCellsOf(hub);
    return !!hub && st.settled && !st.error;
  };
  // ── THE SOURCING HUB IS A STOCK QUESTION, NOT ONLY A TAG (2026-09-06) ─────
  // computeHubForItem answers from the product record's `hubs` tag alone, and
  // a tag does not move when stock does. On 2026-09-06 that refused every size
  // of a shoe whose eleven units had been transferred to Hub 2 while its tag
  // still read hub1 — the gate was right, the hub it asked was wrong.
  // resolveSneakerSourcingHub keeps the tag whenever the tagged hub can supply
  // the size and only reroutes a ZERO to a gated hub that actually holds it;
  // the rule, its narrowness and the census behind it live in availabilityCore
  // next to the resolver it feeds. Both hub subtrees are already streamed on
  // every non-Pine device (hub1CellsState / hub2CellsState), so this reads
  // cache and costs nothing on the wire.
  //
  // Per SIZE: the routing question and the ✕ question are now the same
  // question, so a tile and the order line placed from it cannot disagree
  // about which hub picks. Passing no size yields the tag, unchanged.
  const sneakerHubData = () => ({
    hub1: { cells: hub1CellsState.cells, promised: reservedPromisedMaps.hub1, ready: sneakerGateReady("hub1") },
    hub2: { cells: hub2CellsState.cells, promised: reservedPromisedMaps.hub2, ready: sneakerGateReady("hub2") },
    // Section 1: ONLY the hubs that serve this shop are present, and a hub
    // that is absent can never be chosen (the resolver treats it as unread).
    // That is what keeps Pine off the Concrete Stockroom and every Section 1
    // shop off Hub 1 / Hub 2, whose entries above are never ready for them.
    ...Object.fromEntries(Object.keys(sectionSneaker).map((h) => [h, {
      cells: sectionSneaker[h].state.cells, promised: reservedPromisedMaps[h] || sectionSneaker[h].promised, ready: sneakerGateReady(h),
    }])),
  });
  // Units of this product+size already in the cart. Classic partner rows are
  // excluded (they become requests, not pulls) — but a display-pair PULL line
  // IS a pull of a known unit and counts, so the same single pair can never
  // be pulled twice within one cart session (the tile flips ✕ the moment the
  // first pull line is in the cart). Mirrors clothingInCart otherwise.
  const sneakerInCart = (pid, size) =>
    cart.filter(l => (l.productType || "sneaker") !== "clothing"
      && l.product?.id === pid && l.size === size
      && (!l.requestDisplayPartner || l.displayPairRequest === true)).length;

  // ── THE CART IS ALLOCATED ONCE, LINE BY LINE, HUB BY HUB ─────────────────
  // Every question the screen asks about a sneaker size depends on what THIS
  // DEVICE'S CART has already claimed and, crucially, FROM WHICH HUB. Two
  // earlier attempts got this wrong in ways that routed real orders to empty
  // shelves:
  //
  //   • a scalar "the cart holds N of this size" drained the tagged hub first
  //     and spilled the rest — which charges a Hub 1 display pull against a
  //     Hub 2 tag, and then routes the NEXT line to the Hub 1 whose only unit
  //     is that same display pair, allocating it twice;
  //   • counting every non-clothing line charged CLASSIC Display Partner
  //     requests, which are requests for what a hub does NOT have and consume
  //     nothing (sneakerInCart excludes them, and this must agree).
  //
  // So the cart is walked ONCE, in order, and each line is charged to the hub
  // it is actually allocated to. Both the tile ("can I add one more?") and the
  // checkout ("where does THIS line come from?") read the same walk — they ask
  // different questions of one allocation rather than each keeping a count.
  //
  // Cart order is the allocation order, which is stable and is what the
  // assistant sees; a line added first keeps its hub when a later one is added.
  const cartAllocation = useMemo(() => allocateSneakerCart({
    lines: cart,
    hubData: sneakerHubData(),
    taggedHubFor: (p) => gatedSneakerHub(p, computeHubForItem({ product: p })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [cart, hub1CellsState, hub2CellsState, hub1Promised, hub2ReadyPromised, reservedPromisedMaps, effectiveStoreMode,
       effectiveShop, sectionNet, sectionCellsA, sectionCellsB, sectionPromisedA, sectionPromisedB]);

  // ── ROUTING AND AVAILABILITY ARE ONE ANSWER ──────────────────────────────
  // They were two, and they disagreed. The resolver decided the hub from stock
  // alone while sneakerOut subtracted the CART afterwards against whatever hub
  // it had already picked — so a cart holding the tagged hub's last unit made
  // the tile ✕ without the alternate ever being consulted, however much it
  // held. Measured on live stock: 14 cells at cart depth 1, 46 at depth 2.
  // One call now returns both, and the cart goes IN rather than being applied
  // after the fact.
  // A Pine or Concrete item its own shop holds answers from that shelf, cart
  // taken off. With no size it says nothing, so the alternatives pool (which
  // asks size-less "is this a gated sneaker?") never takes in a perfume.
  const shopShelfLine = (p, s) => {
    if (!s || !shopShelfAnswers(p)) return null;
    const inCart = (p.productType || "sneaker") === "clothing" ? clothingInCart(p.id, s) : sneakerInCart(p.id, s);
    return { hub: shopShelf, available: Math.max(hubQty(p.id, s) - inCart, 0) };
  };
  const sneakerSourcing = (p, s) => resolveSneakerSourcing({
    shelf: shopShelfLine(p, s),
    product: p, taggedHub: gatedSneakerHub(p, computeHubForItem({ product: p })),
    size: s, hubData: sneakerHubData(),
    // What the cart has already taken FROM EACH HUB — the allocation above,
    // not a recount. Nothing server-side knows about the cart, which is why the
    // resolver could not see it before.
    consumedByHub: cartAllocation.consumed.get(`${p?.id}::${s}`) || null,
  });
  const sneakerHubOf = (p, s) => sneakerSourcing(p, s).hub;
  // THE PULL LANE'S PREDICATE, and it is still only the pull lane's. A Hub 2
  // shoe must never be offered a HUB 1 display pair: the pull is charged at
  // hub1, verified at hub1 and netted at hub1. It takes the size because after
  // 2026-09-06 the serving hub is a per-size answer, and a lane that asked the
  // product-level question would offer a Hub 1 pair for a size Hub 1 is no
  // longer picking.
  //
  // The MARKER used to ride this too and no longer does — see
  // sneakerDisplayInfo. Nothing about a glyph needs to be Hub 1's.
  const sneakerServedByHub1 = (p, s) => sneakerHubOf(p, s) === "hub1";
  const sneakerAvail = (pid, size, hub = "hub1") =>
    cellAvailability({ cells: sneakerCellsOf(hub).cells, promised: sneakerPromisedOf(hub), productId: pid, size });
  const sneakerOut = (p, s) => {
    if (!s) return false;
    const { hub, available } = sneakerSourcing(p, s);
    // Number.isFinite, not `available <= 0`: `available` is NULL when the rule
    // does not answer for this product (Pine, clothing, an unread hub), and
    // `null <= 0` is TRUE in JavaScript — which would turn "not our business"
    // into "out of stock" for every one of them.
    return sneakerGateReady(hub) && Number.isFinite(available) && available <= 0;
  };
  // ── S70: "NO SIZE" IS NEVER SHOWN WHILE STOCK IS STILL LOADING ────────────
  // The resolver reads silence as "not our business" for the TAGGED hub (no ✕),
  // but once the tagged hub says 0 it skips an alternate hub that has not
  // answered yet and returns 0 — a ✕ on a size the other hub may well hold.
  // Staff read that ✕ as out of stock and moved on. A size is LOADING while
  // its tagged hub, or (when the tagged hub has none) any alternate that could
  // still supply it, has not answered. Tiles draw a loading state then, and
  // the ✕ only once every hub that could answer has answered. Appearance and
  // tap only: sneakerOut, the cart belt and checkout's pre-flight are unchanged.
  const sneakerLoading = (p, s) => {
    if (!p || !s || (p.productType || "sneaker") === "clothing") return false;
    if (shopShelfLine(p, s)) return false;
    const tagged = gatedSneakerHub(p, computeHubForItem({ product: p }));
    if (!tagged) return false;
    // The last-pair rule needs the display slots: until they answer, a size
    // could be the display and must not be ordered as a plain size. A read
    // ERROR settles (no display known) so it can never stick.
    if (onSection2Hubs && !displaySlotsState.settled) return true;
    const st = sneakerCellsOf(tagged);
    if (st.error) return false;
    if (!st.settled) return true;
    const { available } = sneakerSourcing(p, s);
    if (!(Number.isFinite(available) && available <= 0)) return false;
    const data = sneakerHubData();
    return sneakerAlternates(tagged).some((h) => data[h] && !sneakerCellsOf(h).settled);
  };
  // WHY that ✕ — booked vs reserved vs in-cart, for the explanatory note. An
  // ✕ whose cell holds real stock reserved for an uncollected order looked
  // identical to "this size doesn't exist", and staff read it exactly that
  // way (owner report 2026-09-01: Lacoste Powercourt size 8, counted at Hub 1
  // that morning, ✕ on the picker — the one unit was promised to a ready
  // order placed minutes earlier). Same inputs as sneakerOut, kept apart.
  // pullOnly: the block is explained ENTIRELY by a pending display-pair
  // pull claim (48h lane) — the note must not call that a 20-minute hold.
  // hubLabel travels WITH the split: the note names the hub that refused, and
  // a Hub 2 shoe blamed on "Hub 1" would send staff to the wrong shelf.
  // pullOnly is a Hub 1 fact only — Hub 2 nets no pull claims (see
  // hub2ReadyPromised), so it can never be true there.
  const sneakerHubsOfShop = onSection2Hubs ? GATED_SNEAKER_HUBS : sectionHubIds;
  const sneakerOutWhy = (p, s) => {
    const hub = sneakerHubOf(p, s) || (onSection2Hubs ? "hub1" : (sectionHubIds[0] || "hub1"));
    return {
      ...cellBlockInfo({ cells: sneakerCellsOf(hub).cells, promised: sneakerPromisedOf(hub), productId: p.id, size: s }),
      pullOnly: hub === "hub1"
        && !(hub1ReadyPromised[promisedKey(p.id, s)] > 0) && hub1PullPromised[promisedKey(p.id, s)] > 0,
      hubLabel: HUB_LABELS[hub] || hub,
      // S115: who holds the units (website / shop order), when every unit here is held.
      ...(() => {
        const r = reservedCellInfo(reservedByHub[hub], p.id, s, sneakerCellsOf(hub).cells?.[p.id]?.[decodedCellKey(String(s))]?.qty);
        return r && r.allHeld ? { reservedHolders: r.holders, reservedUnits: r.units } : {};
      })(),
      // Did the sourcing resolver actually READ both gated hubs and find
      // nothing at either? Only then may the note say so. `hub` is the
      // RESOLVED hub, so it staying put while the other hub is settled and
      // empty is exactly that case; an unsettled alternate is silence, not
      // evidence, and keeps the single-hub wording.
      // A Section 1 shop asks the same of its OWN hubs — and with a single
      // hub (Pine) there is no "both" to claim, so the single-hub wording stays.
      checkedBoth: onSection2Hubs
        ? (GATED_SNEAKER_HUBS.includes(hub)
        && GATED_SNEAKER_HUBS.every(h => sneakerGateReady(h))
        && GATED_SNEAKER_HUBS.every(h => sneakerAvail(p.id, s, h) <= 0))
        : (sectionHubIds.length > 1 && sectionHubIds.includes(hub)
        && sectionHubIds.every(h => sneakerGateReady(h))
        && sectionHubIds.every(h => sneakerAvail(p.id, s, h) <= 0)),
    };
  };
  // ── THE MARKER, AND THE WHOLE OF WHAT IT DOES ────────────────────────────
  // A size that has a unit on a display shows the small glyph — informational,
  // no tint, no prompt, no gate — so staff can see at a glance which size is
  // out on a floor. That is the entire feature.
  //
  // It used to escalate: when the display pair was the LAST availability the
  // tile went amber and the tap was intercepted into a "Request display pair"
  // panel instead of selecting. That divert is deleted (owner spec,
  // 2026-09-07). It confused a marker with a gate, and the two are not the
  // same thing.
  //
  // THE RULE, STATED HONESTLY, because a loose version of it went into the
  // first draft of this comment and an independent review caught it: the old
  // predicate was `0 < available <= displayUnits`, so four units against one
  // slot did NOT divert. What DID divert was every case where the display
  // units covered the whole remaining count — one unit with one slot, two
  // units with two slots — and, because `available` is the RESOLVER's live
  // remaining number rather than the shelf count, a cell physically holding
  // four also diverted the moment three of them were promised or in a cart.
  // The size then offered nothing at all, though a pair was standing right
  // there. Availability is now governed by quantity alone, through
  // sneakerOut, exactly as it is for an unmarked size; a display pair is hub
  // stock (#324) and always was.
  //
  // A display-pair PULL — the flagged line that tells the warehouse to take
  // the shoe off the wall — is no longer minted from this screen at all. The
  // "Request Display Partner" button is the one request path, and it is
  // untouched.
  //
  // Same slots data the screen already streams; needs no availability read,
  // so no settled gate.
  // THE SERVING HUB'S WALLS, not just Hub 1's. The glyph answers "is a unit of
  // this size standing on a shop floor", and the slot that answers it is the
  // one booked at the hub THIS SIZE resolves to — Trophy's displays are booked
  // hub2 and are as real as PE's hub1 ones. Reading the
  // serving hub's own map is what keeps that honest: a Hub 2 size is marked by
  // a Hub 2 slot, never by a Hub 1 one, so the marker cannot claim a wall that
  // has nothing to do with the shelf the pair would come off.
  //
  // Still appearance-only. It nets nothing into availability. An unresolved
  // hub simply means no serving-hub map; a Hub 3 shoe (Pine / Concrete, S99)
  // is marked by the division's own slots through the section map instead.
  const sneakerDisplayInfo = (p, s, outSize = false) => {
    if (!s) return null;
    const hub = sneakerHubOf(p, s);
    // S70: the serving hub's own slots first (unchanged), then this side's
    // registered walls whatever hub they name, then a sent division display.
    return displayMarkerFor(promisedKey(p.id, s), {
      servingMap: hub ? displayUnitsByHub[hub] : null,
      sectionMap: sectionDisplayUnits,
      sentMap: sentDisplayUnits,
      outSize,
    });
  };

  // ── DISPLAY PAIR SELLING (Junid, 10 Dec 2026) ────────────────────────────
  // A size whose display pair has stood on THIS shop's wall 14+ days opens
  // "Display is the last size X available" with one button, even when a hub
  // holds the same size. See components/stock/displaySellCore.js for why it is
  // this shop's own Hub 1 wall only. Partner mode and ✕ sizes never prompt.
  const [displaySellPrompt, setDisplaySellPrompt] = useState(null);
  // S68: open display requests this shop's feed cannot hold (new-stock requests
  // name no shop) — for the one-open-request guard here and at checkout.
  const openDisplayIndex = useOpenDisplayIndex(effectiveShop, sectionNet);
  const agedDisplayFor = (p, s) => {
    if (!p || !s || !onSection2Hubs || !effectiveShop) return null;
    if ((p.productType || "sneaker") === "clothing" || !productIsFootwear(p) || deadForOrder(p)) return null;
    if (sneakerOut(p, s)) return null;
    // Only what checkout's pre-flight will accept: Hub 1 read and still holding
    // the pair, this shop's wall listed for that cell, and no display request
    // already open for this product here (placement would drop the line).
    if (!sneakerGateReady(DISPLAY_PAIR_HUB) || !(sneakerAvail(p.id, s, DISPLAY_PAIR_HUB) > 0)) return null;
    const unitsHere = hub1DisplayUnits?.[promisedKey(p.id, s)];
    if (!unitsHere || !(unitsHere.units > 0) || !(unitsHere.stores || []).includes(effectiveShop)) return null;
    if (hasOpenDisplayRequest(withIndexedRequests(orders, openDisplayIndex), { store: effectiveShop, productId: p.id, network: sectionNet })) return null;
    return agedDisplayPair(displaySlotsLive, { store: effectiveShop, productId: p.id, size: s, nowMs: serverNowMs() });
  };
  // ── S70: THE LAST PAIR IS THE DISPLAY (Junid, 12 Dec 2026) ──────────────
  // The hub serving this shop holds exactly ONE of this size and this shop's
  // registered display IS this size: that one unit is the pair on the wall.
  // Same pop-up as the 14-day rule, new trigger (real stock, not the timer),
  // and the order can only go as a DISPLAY PARTNER request: the
  // classic Display Partner line — the same line the Request Display Partner
  // button makes — at every hub. Never a plain size order.
  // Sizes with more than one unit are untouched (marker informational only).
  const lastPairFor = (p, s) => {
    if (!p || !s || !onSection2Hubs || !effectiveShop || !displayLaneReady) return null;
    if ((p.productType || "sneaker") === "clothing" || !productIsFootwear(p) || deadForOrder(p)) return null;
    const hub = sneakerHubOf(p, s);
    if (!hub || !sneakerGateReady(hub)) return null;
    const { booked } = cellBlockInfo({ cells: sneakerCellsOf(hub).cells, promised: sneakerPromisedOf(hub), productId: p.id, size: s });
    return lastPairDisplay({ slots: displaySlotsLive, store: effectiveShop, productId: p.id, size: s, hub, cellQty: booked });
  };
  // true when the prompt opened — the caller then does NOT select/add the size.
  const askAgedDisplay = (p, s, showAlternatives = null) => {
    // ── S95 (Junid, 17 Dec 2026): AN OUT SIZE THAT CARRIES THE SIGN ─────────
    // The display pair is standing in a shop, so "out of stock" is wrong for
    // the customer. Tapping it opens the last-pair pop-up; its button adds the
    // classic Display Partner line with this size. Never a plain order, and a
    // request already open for the shoe is said, not raised again. A size with
    // no live display sign returns false and the caller's note/alternatives
    // run exactly as before.
    if (p && s && sneakerOut(p, s)) {
      if ((p.productType || "sneaker") === "clothing" || !productIsFootwear(p) || deadForOrder(p)) return false;
      const sign = sneakerDisplayInfo(p, s, true);
      if (!sign) return false;
      const open = !!effectiveShop
        && hasOpenDisplayRequest(withIndexedRequests(orders, openDisplayIndex), { store: effectiveShop, productId: p.id, network: sectionNet });
      setDisplaySellPrompt({
        product: p, size: s, lastPair: true, outSize: true,
        stores: (sign.stores || []).map((st) => labelFor(st)),
        openRequest: open,
        // S108-DISPLAYCHOICE (Junid, 18 Dec 2026): the out-size pop-up offers Show alternatives too; the caller supplies its own alternatives action, nothing is written.
        showAlternatives,
      });
      return true;
    }
    const last = lastPairFor(p, s);
    if (last) {
      setDisplaySellPrompt({ product: p, size: s, store: last.store, hub: last.hub, lastPair: true });
      return true;
    }
    const aged = agedDisplayFor(p, s);
    if (!aged) return false;
    setDisplaySellPrompt({ product: p, size: s, store: aged.store, days: aged.days });
    return true;
  };
  const orderDisplayPair = () => {
    const pr = displaySellPrompt;
    setDisplaySellPrompt(null);
    if (!pr) return;
    // S95: a display request for this shoe is already open — say so (the
    // pop-up did), raise nothing.
    if (pr.openRequest) return;
    // A LAST PAIR goes as the classic Display Partner line — byte-for-byte the
    // line the Request Display Partner button makes — at every hub. Not the
    // pull line: a pull schedules its display refill at READY, while a partner
    // order raises the replacement only when the till actually sells the
    // display (the 9 Dec rule, awaitsDisplaySale). CodeRabbit, PR #1193.
    const line = pr.lastPair
      ? { product: pr.product, size: pr.size, requestDisplay: false, requestDisplayPartner: true }
      : displayPullLine(pr.product, pr.size, pr.store);
    setCart(c => c.some(l => l.requestDisplayPartner === true && l.product?.id === pr.product.id && l.size === pr.size)
      ? c : [...c, line]);
    resetSheet();
  };
  // Display pairs sold today vs the target — one tiny node per SAST day.
  const [displaySoldToday, setDisplaySoldToday] = useState(null);
  const displaySellDay = displaySellDayPath(serverNowMs());
  useEffect(() => {
    if (!onSection2Hubs) { setDisplaySoldToday(null); return undefined; }
    return onValue(ref(database, displaySellDay),
      (snap) => setDisplaySoldToday(countDisplaySales(snap.val())),
      () => setDisplaySoldToday(null));
  }, [onSection2Hubs, displaySellDay]);

  // ── THE CARD SAYS SO TOO, FOR A SHOP READING ITS OWN HUB (9 Nov 2026) ─────
  // Junid: when every size of a product is at zero in the assistant's own
  // division, the product card itself reads "Unavailable" — the assistant
  // should not have to open a shoe to learn Hub 3 has none of it.
  //
  // THE HUB'S ANSWER, NOT THE CART'S: the size chips' own arithmetic (booked
  // minus promised, per size; hubQty for clothing) without this device's cart.
  // A pair in the cart is still at Hub 3, and "no size of this is at Hub 3"
  // would be false. Nothing is "unavailable" before the hub answers (`known`).
  //
  // PINE AND CONCRETE ONLY. Marathon PE and Trophy get the empty set and their
  // cards render exactly as they did: Junid asked for their screen unchanged.
  // Giving them the same card state is one line (drop the first test) and is
  // his call, not this change's.
  //
  // ONE WALK PER CHANGE, NOT PER RENDER: the answer depends only on the inputs
  // listed, and typing in the search box changes none of them.
  const unavailableIds = useMemo(() => {
    if (onSection2Hubs || !sectionHubIds.length) return NO_UNAVAILABLE;
    return unavailableProductIds(base, (p) => {
      if (deadForOrder(p)) return null;                    // says "Deactivated" itself
      const sizes = sizesOf(p);
      if (shopShelfAnswers(p)) {
        return { sizes, known: hubReadState(shopHeld).ready, sizeOut: (sz) => hubQty(p.id, sz) <= 0 };
      }
      if ((p.productType || "sneaker") === "clothing") {
        const lane = sectionSneaker[clothingHubOf(p.id)];
        return {
          sizes, known: !!lane && hubReadState(lane.state).ready,
          sizeOut: (sz) => hubQty(p.id, sz) <= 0,
        };
      }
      const hub = sneakerHubOf(p);
      return { sizes, known: !!hub && sneakerGateReady(hub), sizeOut: (sz) => sneakerAvail(p.id, sz, hub) <= 0 };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, onSection2Hubs, sectionHubIds, sectionCellsA, sectionCellsB, sectionPromisedA, sectionPromisedB,
      servingHubCells, extraHubCells, shopHeld, sectionNet, effectiveShop, deadForOrder]);
  // ── S104-SPLITSEARCH (Junid, 18 Dec 2026) ────────────────────────────────
  // The second bar on top of the typed search. Everything here reads data the
  // screen already holds — no listener, no read. With both halves empty (and
  // always in Clothing Refill) `filtered` IS `textFiltered`: same list, same
  // order, same reference. The size test is the size sheet's own gate
  // (sizeOrderState): orderable now, OR out but carrying the live display sign.
  const splitOn = !isRefillMode && isSplitActive(split);
  const splitSizeState = (p, sz) => {
    const clothing = (p.productType || "sneaker") === "clothing";
    // A clothing size reads 0 until its hub's cells land, which would look like
    // "out". No cells at all yet = still loading ("Checking stock…"), never a miss.
    if (clothing && !deadForOrder(p) && !Object.keys(clothingCellsOf(p.id) || {}).length) {
      return { dead: false, loading: true, snk: false, out: false, dInfo: null };
    }
    return sizeOrderState(p, sz, { clothingOrder: clothing, hubQty, sneakerOut, sneakerDisplayInfo, deadForOrder, sneakerLoading });
  };
  const splitLabelOf = (p, sz) => kidsBothLabel(sz, p) ?? (sz === "Free Size" ? "One size" : formatSize(sz, p));
  const splitResult = useMemo(
    () => (splitOn
      ? applySplit(textFiltered, split, { retailPriceOf, sizesOf, labelOf: splitLabelOf, sizeState: splitSizeState })
      : { list: textFiltered, lastPairIds: NO_LAST_PAIR, loading: false, active: false, priceOrder: false }),
    // The size gate reads exactly what cartAllocation and the sign read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [splitOn, split, textFiltered, cart, hub1CellsState, hub2CellsState, hub1Promised, hub2ReadyPromised, reservedPromisedMaps,
     sectionCellsA, sectionCellsB, sectionPromisedA, sectionPromisedB, servingHubCells, extraHubCells, shopHeld,
     displaySlotsLive, displaySlotsState.settled, sentDisplayUnits, sectionDisplayUnits, displayUnitsByHub, products,
     sectionNet, effectiveShop, onSection2Hubs, deadForOrder]);
  // A stock tick or a cart change that moves nothing must not hand the grid a new
  // list (it would send the scroll back to page one): keep the last one if the
  // same products came back in the same order.
  const splitStableRef = useRef(null);
  const splitShown = (splitOn && splitStableRef.current && sameSplitResult(splitStableRef.current, splitResult))
    ? splitStableRef.current : splitResult;
  splitStableRef.current = splitShown;
  const filtered = splitShown.list;
  // A new shop or category starts clean; so does a placed order (placeOrders).
  useEffect(() => { setSplit(emptySplit()); }, [effectiveShop, mode, wantsClothing]);
  // Warm the brand cache while the bar is open (a slice at a time) so typing never stalls.
  useEffect(() => (split.open ? warmBrands(browse) : undefined), [split.open, browse]);
  // The alternatives sheet is footwear's (computeAlternatives), so only a shoe
  // is promised "similar shoes"; clothing is told where it is not.
  // UNAVAILABLE LAST on the phone / iPad photo grid (Junid, 27 Nov 2026):
  // browse and search results alike, sorted by the same Set the badge reads.
  // The desktop overlay does the same to its own list (after its sort), so it
  // is handed the unsorted `filtered`. The refill list has no badge and is
  // left alone. Recomputes when stock lands, so a card moves up live.
  // THE WEEK'S POPULAR SNEAKERS FIRST, then the newest (Junid, 10 Dec 2026),
  // for both layouts. A shoe this shop has none of never takes a top place:
  // Marathon PE / Trophy ask the size resolver (their unavailable set is empty).
  const popularItems = usePopularSneakers();
  const outHere = (p) => unavailableIds.has(p.id) || deadForOrder(p)
    || (onSection2Hubs && sizesOf(p).length > 0 && sizesOf(p).every((sz) => sneakerOut(p, sz)));
  // A typed or scanned code (digits only) keeps the search's order: the code hit leads.
  const topKey = mode === "sneaker" && !/^\d{3,}$/.test(deferredSearch.trim())
    ? popularTopIds({ items: popularItems, list: filtered, isOut: outHere, query: deferredSearch }).join(",")
    : "";
  // Keyed on the ids, not on stock: a stock tick that moves nothing must not
  // hand the grid a new list (that resets how far it has been scrolled open).
  const ordered = useMemo(
    () => (mode === "sneaker" && !splitShown.priceOrder
      ? popularFirst(filtered, topKey ? topKey.split(",") : [], { newestNext: !deferredSearch.trim() })
      : filtered),
    [mode, filtered, topKey, deferredSearch, splitShown.priceOrder]);
  // A price in the second bar means "nearest price first": that order is kept (no
  // popular-first, no unavailable-last re-sort on top of it).
  const photoGridBase = useMemo(() => (splitShown.priceOrder ? filtered : unavailableLast(ordered, unavailableIds)), [ordered, unavailableIds, splitShown.priceOrder, filtered]);
  // What was typed leads: the exact name, then every name holding all the words (popularSneakers.nameMatchesFirst).
  const photoGrid = useMemo(() => (splitShown.priceOrder ? photoGridBase : nameMatchesFirst(photoGridBase, deferredSearch)), [photoGridBase, splitShown.priceOrder, deferredSearch]);
  const unavailableHintFor = (p) => unavailableHint(
    shopShelfAnswers(p) ? shopHeldLabels() : sectionHubIds.map((h) => HUB_LABELS[h] || h),
    { similar: !shopShelfAnswers(p) && (p?.productType || "sneaker") !== "clothing" });

  // ── "NOT AVAILABLE — BUT THESE ARE, RIGHT NOW" (2026-09-06) ───────────────
  // The greyed size chip used to be a dead end: a reason, and the sale walks
  // out. It now opens a sheet that keeps the reason UNCHANGED and adds, below
  // it, the alternatives that can actually be sold this minute.
  //
  // THE POOL IS EVERYTHING SELLABLE IN THAT SIZE, RIGHT NOW (2026-10-09).
  // It used to be the twelve neighbours the offline build stored on the
  // product, filtered by size at tap time — and a colourful shoe's twelve were
  // other colourful shoes, none in an 8, so Junid's Ducks of a Feather said "No
  // similar styles in size 8" with thirty Air Force 1s on the Hub 1 shelf in an
  // 8. Now the whole catalogue THIS SCREEN ALREADY HOLDS (`products`, streamed
  // for the grid) is walked against the hub cells it ALREADY HOLDS — no read,
  // no subscription — and ranked in tiers: same model family, same brand and
  // shape, same colour, then anything (alternativesCore.js). The stored list
  // only breaks ties. The facts the ranking needs ride on each product as one
  // short `altProfile` string kept current by a trigger (altProfile.js).
  //
  // EVERY GATE FAILS CLOSED. A suggestion an assistant reads out that turns out
  // not to exist is worse than the bare refusal it replaced — it costs the
  // customer twice and teaches the assistant not to trust the screen. So:
  //   • availabilityKnown is FALSE for a shoe at a hub out of service and for a hub whose
  //     cells have not settled. sneakerOut returns false there meaning "no
  //     gate", NOT "in stock", and reading it the other way is exactly how an
  //     unverified shoe reaches a customer.
  //   • a deactivated line (#445/#532/#566), a priceless one and a photoless
  //     one are all out — the row has nothing to show and nothing to sell.
  //   • sneakerOut, not a second availability test. One definition of
  //     "available" on this screen, the same one that drew the chip.
  //
  // RETURNS { rows, candidates, inSize, sizeGateRemoved, tiers }, or NULL for
  // "not answered yet". Every row is sellable in the tapped size; an empty
  // `rows` now means NOTHING in that size is sellable from this shop's hubs,
  // and the strip says so. NULL renders nothing — before /orders and the gated
  // hubs have answered, that would be a claim this screen cannot yet make.
  // ONE WALK PER CHANGE, NOT PER RENDER. The pool is the whole catalogue, and
  // this is called from render while the note is open — every /orders or hub
  // cell update re-renders the screen. The answer depends only on the inputs
  // below, so it is kept until one of them changes (architect review).
  const altMemo = useRef({ deps: null, out: null });
  const alternativesFor = (product, size) => {
    const deps = [product, size, products, ordersSettled, cartAllocation, hub1CellsState, hub2CellsState,
      hub1Promised, hub2ReadyPromised, sectionCellsA, sectionCellsB, sectionPromisedA, sectionPromisedB, effectiveShop,
      sectionNet, effectiveStoreMode];
    const m = altMemo.current;
    if (m.deps && m.deps.length === deps.length && m.deps.every((d, i) => d === deps[i])) return m.out;
    const out = computeAlternatives(product, size);
    altMemo.current = { deps, out };
    return out;
  };
  const computeAlternatives = (product, size) => {
    if (!product || !size) return null;
    // Sneakers only. Clothing and perfume are out of scope for this build, and
    // a clothing tile's grey-out reads its cell by a different rule
    // (availabilityCore's header, the deliberately-unmerged clothing lane).
    if ((product.productType || "sneaker") === "clothing") return null;
    // A perfume or bag the shop holds has no similar shoes to offer.
    if (shopShelfAnswers(product)) return null;
    if (!ordersSettled) return null;
    const result = alternativesForSize({
      sourceProduct: product,
      neighbours: product[NEIGHBOURS_FIELD],
      requestedSize: size,
      // THE POOL: the catalogue this screen already holds. useProducts has
      // dropped merged-away records; availabilityKnown below drops everything
      // that is not a gated sneaker.
      candidates: products,
      // Eighteen, best first, for the wall preview's strip; the phone sheet
      // and the classic strip draw the first MAX_ALTERNATIVES_SHOWN (8) —
      // the same eight the ranking always put first.
      // The classic layout asks for the eight it has always shown.
      limit: wallPreview ? ALT_PANEL_MAX : MAX_ALTERNATIVES_SHOWN,
      // FOLLOWS MERGES. A pid in a list written last week may since have been
      // merged away; resolveProductById lands on the survivor, and
      // alternativesForSize de-duplicates when two entries land on the same
      // shoe.
      resolveProduct: (pid) => resolveProductById(pid),
      sizesOf: (p) => (Array.isArray(p.sizes) ? p.sizes : []).filter(x => x && String(x).trim() && x !== "_"),
      // PRODUCT-LEVEL: is this shoe gated AT ALL? With no size,
      // resolveSneakerSourcingHub yields the TAG, which is null for a Pine/hub3
      // shoe — exactly the "this screen cannot answer for it" case. The
      // per-size readiness check moved into sizeAvailable below, because after
      // #568 the serving hub is a per-size answer and a product-level gate
      // would vouch for sizes routed to a hub that has not settled.
      availabilityKnown: (p) => !!sneakerHubOf(p),
      // ONE DEFINITION OF AVAILABLE, AND IT IS sneakerOut.
      //
      // A display-marked size used to be excluded from this sheet outright:
      // selling it required the display-pair request flow, which this sheet has
      // no prompt for, so recommending it would have created a plain cart line
      // for a pair standing on a wall. That reasoning went with the divert. A
      // marked size is now sold on the ordinary path like any other — the
      // marker asserts nothing about availability — so there is nothing left
      // for this sheet to exclude, and a shoe that can be sold this minute is
      // no longer hidden from a customer standing in front of one.
      //
      // PER SIZE, and every input must have ANSWERED — not merely be empty.
      //
      // sneakerOut returns false for an unready hub meaning "no gate", NOT "in
      // stock", so the stock gate is explicit. After #568 each size resolves
      // its own hub, so one size of a shoe can be answerable while another is
      // not.
      //
      // ordersSettled is the same mistake in the other input, and an
      // independent review found it (2026-09-06). Before /orders answers, the
      // ready-promise map is EMPTY — identical to "nothing is promised" — so a
      // pair already spoken for reads as free. That does not matter for a TILE
      // (a marker that arrives late is harmless); it matters for a
      // RECOMMENDATION, which asserts availability rather than merely failing
      // to deny it.
      //
      // The display lane is NOT waited on any more: nothing here reads it.
      sizeAvailable: (p, sz) => {
        const hub = sneakerHubOf(p, sz);
        if (!sneakerGateReady(hub)) return false;
        if (!ordersSettled) return false;
        return !sneakerOut(p, sz);
      },
      // ── SUGGESTING IS NOT THE SAME AS PERMITTING ──────────────────────
      // isDeactivated, NOT deadForOrder. deadForOrder is Pine-exempt (#566:
      // `/config/assistantView/showDeactivatedShops/marathon-pine` lets Pine
      // still see and order a deactivated line, because Pine works an
      // uncounted manual floor). That exemption is about not HIDING what Pine
      // staff go looking for. It is not a licence for the app to go and
      // RECOMMEND a line the owner has retired — nobody asked for that, and a
      // suggestion is the app's own initiative in a way a search result is not
      // (CodeRabbit).
      //
      // isMergedAway too: followMerge returns the LAST resolved record on a
      // dangling pointer or a cycle, and that record is still merged-away. A
      // priced, photographed, live-looking corpse would pass every other gate.
      isSellable: (p) => !isDeactivated(p) && !isMergedAway(p)
        && Number(p.retailPrice) > 0 && !!String(p.photoUrl || "").trim(),
    // WHICH SHELF IT COMES OFF. The refusal note names the hub that refused,
    // and an alternative may be supplied by the OTHER one — a Hub 1 assistant
    // offered a Hub 2 shoe with no signal is being asked to promise a
    // collection time they cannot know (spec-conformance review). The hub is
    // already computed to decide availability; it just was not carried.
    // ── THE ONE RESIDUAL, STATED ─────────────────────────────────────────
    // A store-assigned device can only read ITS OWN shop's /orders (rule-
    // enforced, useOrders(scopeShop)), so a pair promised to a ready order at
    // another shop is invisible to it and reads as free. That is inherited
    // from the resolver and is exactly the blind spot the ✕ this sheet sits
    // under already has — the note above and the row below are computed from
    // the same data, so they cannot disagree with each other. It cannot be
    // closed on the client without giving every shop device read access to
    // every other shop's orders, which is a rules decision, not a code one.
    // Recorded rather than hidden (independent review, 2026-09-06).
    //
    // WHICH SHELF, for the size the assistant will actually take. After #568
    // that is a per-size answer, so asking it product-level could name Hub 1 on
    // a card whose only available size is picked by Hub 2. The requested size
    // when the shoe has it, otherwise the first size actually on offer.
    });
    // AN EMPTY ANSWER IS ONLY CLAIMED ONCE BOTH GATED HUBS HAVE ANSWERED. While
    // one is still loading, its candidates were dropped as "unknown", so
    // "nothing in this size" would be premature. A hub that ERRORED has answered, so
    // it cannot hold the sheet hostage for good (architect review, PR #660);
    // the other hub's shoes still show.
    // "Both" = this shop's own gated hubs (Hub 1 / Hub 2, or a Section 1 shop's).
    const hubLoading = sneakerHubsOfShop.some((h) => { const st = sneakerCellsOf(h); return !st.settled && !st.error; });
    // A shop with no gated hub at all (Section 1 before it is live) has nothing
    // that could answer — still "not answered", as it was when this line only
    // ever looked at Hub 1 / Hub 2, which such a device never reads.
    if (!result.rows.length && (hubLoading || !sneakerHubsOfShop.length)) return null;
    // The requested size's own label on that shoe — every row has one now.
    return {
      ...result,
      rows: result.rows.map((row) => ({
        ...row,
        hubLabel: HUB_LABELS[sneakerHubOf(row.product, row.matchedSize)] || "",
      })),
    };
  };

  // ── TELEMETRY, LOG ONLY (alternativesTelemetry.js) ─────────────────────────
  // One row per sheet open and one per alternative taken, to /alternatives_log
  // for Junid's monthly review. NOTHING READS IT BACK INTO THE RANKING.
  // `ts` is serverNowMs(), never Date.now(): the rule validates it against
  // `now`. Fire-and-forget: a refused write costs a console line, never a sale.
  const logAlternatives = (entry) => {
    if (!entry) return;
    push(ref(database, ALTERNATIVES_LOG_PATH), entry)
      .catch((err) => console.warn("alternatives telemetry write failed:", err?.message || err));
  };
  const logAlternativesShown = (surface, product, size, result) =>
    logAlternatives(shownEntry({ ts: serverNowMs(), shop: effectiveShop, surface, product, size, result }));
  const logAlternativePicked = (surface, product, size, row) =>
    logAlternatives(pickedEntry({ ts: serverNowMs(), shop: effectiveShop, surface, product, size, row }));

  const hasClothingInCart = cart.some(it => it.productType === "clothing");
  // Cart-driven submit decision: a line needs the customer Checkout
  // (name/phone/WhatsApp) when it's a sneaker OR a clothing line tagged
  // "customer" (trial). Any such line forces the Checkout flow; an all-refill
  // clothing cart skips the sheet and goes straight through placeRefillRequests.
  const isCustomerLine    = (it) => (it.productType || "sneaker") === "sneaker"
                                 || (it.productType === "clothing" && it.intent === "customer");
  const hasCustomerInCart = cart.some(isCustomerLine);
  // Counts for the action labels: a mixed cart (customer + refill, reachable by
  // switching modes mid-cart) is placed in two steps, so each label should show
  // only the lines its action will actually submit.
  const customerCount     = cart.filter(isCustomerLine).length;
  const refillCount       = cart.length - customerCount;

  const resetSheet = () => { setSelected(null); setPendingSize(""); setNaNote(null); setPendingQty(1); setPendingDisplay(false); setPendingDisplayPartner(false); };

  // ── TAKING AN ALTERNATIVE ─────────────────────────────────────────────────
  // The sheet STAYS OPEN and swaps to the chosen shoe. Never a bounce back to
  // the catalogue: the assistant is mid-sentence with a customer, and making
  // them find the shoe again is how the suggestion stops being used.
  //
  // The customer's original size travels with them ONLY when that shoe has it
  // available (alternativeSelection decides, and it decides from the sizes the
  // availability join already verified). Otherwise the shoe opens on its own
  // grid with nothing chosen — pre-selecting a size nobody asked for is how a
  // wrong pair gets ordered.
  //
  // Every other piece of sheet state is cleared, exactly as resetSheet would:
  // a display-pair claim, a partner toggle and a quantity all belong to the
  // shoe that was on screen a moment ago, and carrying any of them across
  // would attach them to a different product.
  const pickAlternative = (row) => {
    const pick = alternativeSelection(row, naNote?.size || pendingSize || "");
    if (!pick) return;
    setNaNote(null);
    setPendingDisplay(false);
    setPendingDisplayPartner(false);
    setPendingQty(1);
    setPendingSize(pick.size);
    setSelected(pick.product);
  };

  const addToCart = () => {
    if (!selected) return;
    // Clothing customer orders use the SAME size-sheet UX as sneakers, but a
    // size is mandatory (no Display Partner for clothing) and each line is
    // tagged clothing/customer so it routes to Hub C via Checkout.
    const isClothingCustomer = (selected.productType || "sneaker") === "clothing";
    if (isClothingCustomer) {
      if (!pendingSize) return;
      // Availability check at Add time, net of units already in the cart —
      // covers both the sold-out-since-tap race AND a quantity larger than
      // the hub can supply (a 10-qty add into a hub holding 1). Blocks with
      // the explanatory note rather than silently clamping; the dispatch-side
      // negative guard stays the concurrency backstop.
      const reps = Math.max(1, Math.min(10, pendingQty));
      const remaining = hubQty(selected.id, pendingSize) - clothingInCart(selected.id, pendingSize);
      if (reps > remaining) {
        setNaNote({ size: pendingSize, left: Math.max(0, remaining) });
        if (remaining <= 0) setPendingSize("");
        return;
      }
      setNaNote(null);
      const line = { product: selected, size: pendingSize, productType: "clothing", intent: "customer" };
      setCart(c => [...c, ...Array.from({ length: reps }, () => ({ ...line }))]);
      resetSheet();
      return;
    }
    // Sneakers: size is optional when a Display Partner request is set.
    if (!pendingSize && !pendingDisplayPartner) return;
    // The availability belt (Hub 1 and Hub 2 alike): the grid already renders an
    // unavailable size as a disabled ✕, but a size selected BEFORE the stock
    // moved (sheet left open) must not order into nothing either — and a
    // quantity larger than the serving hub can still give out (net of cart
    // lines) is clamped down, the same promise the clothing path makes.
    if (pendingSize && !pendingDisplayPartner && sneakerOut(selected, pendingSize)) { setPendingSize(""); return; }
    // S70: a size that became the last (display) pair while selected goes
    // through the display pop-up, never as a plain size line.
    if (pendingSize && !pendingDisplayPartner && sneakerLoading(selected, pendingSize)) return;
    if (pendingSize && !pendingDisplayPartner && lastPairFor(selected, pendingSize)) { askAgedDisplay(selected, pendingSize); setPendingSize(""); return; }
    // Quantity expansion: pendingQty > 1 → push N identical cart lines so the
    // warehouse fulfils one box per pair (no "qty" multiplier on a single
    // line). Display Partner rows ignore qty (one-off by nature).
    let reps = (pendingSize && !pendingDisplayPartner)
      ? Math.max(1, Math.min(10, pendingQty))
      : 1;
    // The quantity clamp half of the belt above: with 2 available a 10-pair
    // add lands 2 lines, never 10. Only where the gate has real data.
    // The quantity clamp reads the resolver's OWN remaining count. It used to
    // recompute one — sneakerAvail(clampHub) minus the whole cart — which
    // double-counted the cart the moment the resolver had already accounted for
    // it: Hub 1 with 1, Hub 2 with 3 and one pair in the cart offers three
    // more, and a request for three silently landed two (independent review).
    const { hub: clampHub, available: clampLeft } =
      pendingSize && !pendingDisplayPartner ? sneakerSourcing(selected, pendingSize) : { hub: null, available: null };
    if (sneakerGateReady(clampHub) && Number.isFinite(clampLeft)) {
      reps = Math.min(reps, Math.max(1, clampLeft));
    }
    // ── NO DISPLAY-PAIR PULL IS MINTED HERE ANY MORE ────────────────────────
    // A pull — `displayPairRequest: true` plus the store whose floor the pair
    // stands on — used to be stamped here whenever the "on display" prompt had
    // taken a claim. That prompt is deleted (owner spec 2026-09-07: the marker
    // is informational), and it was the claim's only minter, so the branch
    // that read it went with the state. Cart state is in memory and never
    // persisted, so nothing survives that could still carry the flag.
    //
    // The ORDER-side readers of `displayPairRequest` are untouched and must
    // stay: the warehouse "take it off the display" banner, the slot clear at
    // placement, the refill replay and the out-of-stock reinstate all read it
    // off records in RTDB, and orders placed before this shipped still carry
    // it. Re-attaching a minter is the separate display source-of-truth job.
    const line = { product: selected, size: pendingSize || null, requestDisplay: false, requestDisplayPartner: pendingDisplayPartner };
    setCart(c => [...c, ...Array.from({ length: reps }, () => ({ ...line }))]);
    resetSheet();
  };

  // The bulk ClothingCard (CR / refill mode only) reports a batch of cart lines
  // at once (one per non-zero size). Each line is tagged intent:"refill" so the
  // submit decision sends them through placeRefillRequests (hub2/hub3), never
  // the customer Checkout.
  const addClothingLines = (lines) =>
    setCart(c => [...c, ...lines.map(l => ({ ...l, intent: "refill" }))]);

  // Desktop quick-add: add a size straight to the cart (qty lines) — the pointer
  // shortcut past the bottom sheet. Same line shapes as addToCart (clothing→
  // customer order, else sneaker); the sheet stays available on mobile.
  // Returns the number of units actually added — clothing adds are capped at
  // what the hub can still cover beyond the cart (repeated quick-adds can't
  // stack past availability); desktop uses the return value to explain a
  // blocked/partial add. Sneakers always add the full amount.
  const quickAdd = (p, size, qty = 1) => {
    let reps = Math.max(1, Math.min(10, qty | 0 || 1));
    const isClothingCustomer = (p.productType || "sneaker") === "clothing";
    if (isClothingCustomer) {
      reps = Math.min(reps, Math.max(0, hubQty(p.id, size) - clothingInCart(p.id, size)));
      if (reps <= 0) return 0;
    } else if (size && sneakerLoading(p, size)) {
      // S70: stock or display data still loading — no add on a guess.
      return 0;
    } else if (size && !sneakerOut(p, size) && askAgedDisplay(p, size)) {
      // Display pair selling: the 14-day prompt takes the tap instead.
      return 0;
    } else if (size && sneakerOut(p, size)) {
      // A sneaker its hub has none available of — same refusal the grid's ✕
      // makes, enforced here too so a stale hover panel can't add past it.
      return 0;
    } else if (size) {
      // ── THE QUANTITY CLAMP, WHICH THIS PATH WAS MISSING ──────────────────
      // The check above is a ZERO check. Without a clamp beside it, a stepper
      // set to 5 against a cell holding 1 added FIVE lines: five boxes asked
      // of a hub that has one pair, on the desktop path only, while the phone
      // sheet's addToCart has clamped all along.
      //
      // It was left standing on 2026-09-05 as a pre-existing gap the sourcing
      // change had not widened. This change widens it: a size whose only unit
      // is the display pair used to divert into a request that forced qty 1,
      // and now takes the ordinary path with the stepper live — so the worst
      // case is five orders against one pair standing on a shop floor
      // (independent review, 2026-09-07). Closing it here is the smaller edit
      // by far, and it makes the two surfaces agree.
      //
      // The SAME belt addToCart uses, deliberately: the resolver's own
      // remaining count (which already has the cart in it — recomputing one
      // double-counts, the defect #570 closed), applied only where the gate
      // has real data, and never below 1 for a size the zero check already
      // let through.
      const { hub: clampHub, available: clampLeft } = sneakerSourcing(p, size);
      if (sneakerGateReady(clampHub) && Number.isFinite(clampLeft)) {
        reps = Math.min(reps, Math.max(1, clampLeft));
      }
    }
    const line = isClothingCustomer
      ? { product: p, size, productType: "clothing", intent: "customer" }
      : { product: p, size, requestDisplay: false, requestDisplayPartner: false };
    setCart(c => [...c, ...Array.from({ length: reps }, () => ({ ...line }))]);
    return reps;
  };
  // Remove one cart line matching a product+size (+ display-partner flag) — the
  // desktop drawer − / remove.
  const removeOneLine = (productId, size, dp = false, pull = false) => setCart(c => {
    const i = c.findIndex(l => l.product?.id === productId && l.size === size
      && !!l.requestDisplayPartner === !!dp && !!l.displayPairRequest === !!pull);
    return i < 0 ? c : [...c.slice(0, i), ...c.slice(i + 1)];
  });
  // Desktop Display-Partner request — ONE line, size optional (sneakers only),
  // mirroring addToCart's requestDisplayPartner branch. It took a third
  // `displayPair` argument that stamped a PULL of the display pair itself;
  // that argument could only ever come from the quick-view's "on display"
  // prompt, which is deleted, so it is gone too rather than left as a live
  // parameter with a dead caller.
  const addDisplayPartner = (p, size) =>
    setCart(c => [...c, {
      product: p, size: size || null, requestDisplay: false, requestDisplayPartner: true,
    }]);

  const removeFromCart = idx => setCart(c => c.filter((_, i) => i !== idx));

  const openCheckout = () => { resetSheet(); setCheckoutOpen(true); };
  const closeCheckout = () => { setCheckoutOpen(false); setCustomerName(""); setCustomerPhone(""); setMarketingOptIn(true); };

  // ─── NEVER MID-ORDER ──────────────────────────────────────────────────
  // The update checker refuses to reload while anything is registered busy,
  // and on a mirrored device that reload is FORCED. A cart with lines in it is
  // exactly the thing "never mid-order" means, and nothing in this file was
  // registering it — only the two count screens were. (Fable-vs-spec review,
  // PR #618.) Registered while the cart has lines, and cleared when it is
  // empty or this view goes away, so a forgotten flag can never wedge updates.
  useEffect(() => {
    setUpdateBusy("assistant-cart", cart.length > 0);
    return () => setUpdateBusy("assistant-cart", false);
  }, [cart.length]);

  // The hub a customer line is placed against. Clothing → the universe's CR
  // hub; a sneaker → THE SAME ALLOCATION THE TILE WAS GATED ON, keyed by the
  // line itself so no index can drift out of step with it. A line the walk
  // skipped (a classic partner request, an ungated shoe) falls back to the tag
  // router, exactly as it did before any of this.
  // Sections: Marathon PE and Trophy keep exactly that computation. Every
  // other shop's CLOTHING goes to its back-stock hub (placementHub); its
  // SNEAKERS go to the hub the allocation chose among the shop's own gated
  // hubs, else to the back-stock hub (sneakerPlacementHub) — so the cell the
  // tile was gated on, the cell the submit guard re-reads and the hub the
  // order is booked against are one and the same there too.
  // A shop-held line: the shop, or the hub once the shop is out (Junid, 9 Nov 2026).
  // Marathon PE / Trophy have no shelf here, so every line falls through.
  const shopHeldBooking = shopHeldBookings(cart, {
    shelf: shopShelf, shelfCells: shopShelfState.cells,
    hubs: [{ id: sectionHubA, cells: sectionCellsA.cells }, { id: sectionHubB, cells: sectionCellsB.cells }].filter((h) => h.id),
    isShopHeld: (l) => isCustomerLine(l) && shopShelfAnswers(l.product),
  });
  const placedHubFor = (item) => shopHeldBooking.get(item) || (item.productType === "clothing"
    ? placementHub(sectionNet, effectiveShop, item.product, () => CR_HUB_BY_UNIVERSE[effectiveStoreMode] || "hub2")
    : sneakerPlacementHub(sectionNet, effectiveShop, item.product, cartAllocation.hubOf.get(item), () => (cartAllocation.hubOf.get(item) || computeHubForItem(item))));
  // Which customer lines draw a unit off a hub shelf, and so must pass the
  // submit-time stock guard (orderSubmitGuard.js):
  //   • clothing customer lines, and footwear (isFootwearProduct) lines;
  //   • NOT a classic Display Partner request — it exists to ask for what the
  //     hub does NOT have and is a request, never a pull (the grid lifts the ✕
  //     for it on purpose);
  //   • NOT a display-pair pull — the checkout pre-flight above verifies that
  //     one against the named pair, a stricter test than the cell;
  //   • NOT an UNTYPED perfume, bag or one-size accessory on the sneaker lane
  //     (no productType, not Footwear) — its hub availability is not modelled
  //     on that lane. A CLOTHING-typed accessory IS guarded, like all clothing:
  //     its grid already greys on the same "_" cell (stockCellPath folds
  //     "Free Size" to "_", the cell hubQty reads);
  //   • footwear ONLY where the grid gates it — Hub 1 and Hub 2, through
  //     gatedSneakerHub, the same predicate the ✕ uses — so the sheet and the
  //     tile can never disagree. NOT PINE'S HUB 3: on 2026-10-03 Hub 3's cells
  //     held 7 footwear units across 343 products, while 94 of the 119 Pine
  //     orders on /orders had been filled (ready or collected). Pine's
  //     sneakers are picked from stock those cells do not record, so a Hub 3
  //     cell check would refuse most of Pine's real sales. Which stock Pine
  //     orders should be judged against is Junid's open question
  //     (docs/ORDER-GRID-ZERO-STOCK.md), not something to guess here.
  //     THAT QUESTION CLOSED ON 9 NOV 2026: Hub 3 is counted, gatedSneakerHub
  //     answers for every hub in service, and a Pine or Concrete sneaker is
  //     guarded here and on the grid alike, on Hub 3's own cells.
  const stockGuardedLine = (item) => {
    if (item.requestDisplayPartner || item.displayPairRequest === true) return false;
    if (shopShelfAnswers(item.product)) return true;
    if (item.productType === "clothing") return true;
    return !!gatedSneakerHub(item.product, placedHubFor(item));
  };
  const placeOrders = async (bypassDestConfirm = false) => {
    if (!cart.length || !customerName || submitting) return;
    // Phone is required for customer orders and must be a valid 10-digit SA
    // number starting with 0 (the Place button enforces this too).
    if (!isValidLocalSAPhone(customerPhone)) return;
    if (noStoreAccess) { alert("No store assigned — contact admin."); return; }
    // Affirm the destination shop once per shop-session (see PLACEMENT
    // DESTINATION GUARD). The modal's confirm re-invokes with bypass=true.
    if (!bypassDestConfirm && needsDestConfirm) { setDestConfirm({ run: () => placeOrders(true) }); return; }
    // Submit-time deactivation guard — the stale-cart window: the size chips
    // grey out live, but a line added BEFORE someone tapped Deactivate would
    // otherwise place. The freshest record wins (the live /products
    // subscription), falling back to the cart's own copy.
    {
      const dead = cart.filter(isCustomerLine)
        .find((item) => deadForOrder(resolveProductById(item.product.id) || item.product));
      if (dead) {
        alert(`${dead.product.name} was deactivated — a finished line. Remove it from the cart to place the rest.`);
        return;
      }
    }
    // ── A DISPLAY-PAIR CLAIM THAT NO LONGER STANDS UP ────────────────────────
    // The same stale-cart window as the deactivation guard above, for the one
    // line type that names an IDENTIFIED PHYSICAL PAIR rather than "a unit of
    // this size". The claim was minted when Hub 1 could still supply it; if it
    // cannot now, somebody else has taken that pair.
    //
    // NOTHING MINTS SUCH A LINE TODAY (owner spec 2026-09-07): the "on display"
    // prompt that stamped it is deleted along with its claim state, and cart
    // state is in memory only, so this block cannot currently fire. It is kept
    // rather than deleted because it only ever REFUSES — it can neither write
    // nor re-arm anything — and because the display source-of-truth job that
    // re-attaches a minter will need exactly this check standing on the day it
    // does. The composer state was deleted for the opposite reason: it was on
    // the WRITE side, where a dormant copy re-arms silently.
    //
    // FAIL, NEVER REDIRECT. Hub 2 has no display register and no slot for it —
    // an order sent there carries an instruction it cannot act on. Refusing
    // leaves the cart intact so the assistant can drop the line or ask again.
    {
      // IT CHECKS THE NAMED PAIR, NOT THE SHELF TOTAL. Hub 1 availability being
      // positive says nothing about whether THIS display pair still stands: a
      // fresh ordinary pair arriving after somebody else pulled the display one
      // would let the claim through, and the warehouse would be told to take a
      // shoe off a floor it has already left (independent review, 2026-09-06).
      // So the register/slot record is the evidence, and the claimed store must
      // still be among the floors holding one.
      //
      // AND IT FAILS CLOSED. Unreadable display data, an unsettled Hub 1 or an
      // unanswered /orders map all mean "cannot verify", and a claim on a named
      // physical unit is exactly the thing not to place on a guess.
      const gone = cart.filter(isCustomerLine).find((item) => {
        if (item.displayPairRequest !== true) return false;
        if (!displayLaneReady || !ordersSettled) return true;      // cannot verify
        if (!sneakerGateReady(DISPLAY_PAIR_HUB)) return true;
        const d = hub1DisplayUnits[promisedKey(item.product.id, item.size)];
        // The cart's own pulls of this cell already exceed Hub 1 — infeasible
        // whatever the shelf says, and recorded by the allocation rather than
        // discovered at the warehouse.
        if (cartAllocation.overAllocated.has(`${item.product.id}::${item.size}`)) return true;
        if (!d || !(d.units > 0)) return true;                     // no display left at all
        // A store was recorded only when the claim was UNAMBIGUOUS; when one
        // was, that floor must still be listed.
        if (item.displayPairStore && !(d.stores || []).includes(item.displayPairStore)) return true;
        // ── THE RESIDUAL, STATED ────────────────────────────────────────────
        // A STORE-LESS claim cannot be verified any further here, and this does
        // not pretend otherwise. Such a claim is minted when the prompt found
        // TWO floors showing the same pid+size and refused to guess between
        // them (displaySlotStoreFor's rule) — so the units are real and named,
        // but which floor this one is on is not decided.
        //
        // THIS USED TO SAY the residual came from the display REGISTER's
        // never-decremented rows, and that was true until 2026-09-07: the
        // register is no longer an input to hub1DisplayUnits at all, every
        // marked unit now names its store, and `unverified` is always 0
        // (displayPairCore.js). What is left is genuine two-floor ambiguity,
        // not drift, and it is NOT closed here on purpose — refusing an
        // ambiguous claim would block a live flow nobody asked this to change,
        // and the failure it prevents is the visible one: the warehouse looks,
        // does not find the pair, and marks it out of stock.
        return sneakerAvail(item.product.id, item.size, DISPLAY_PAIR_HUB) <= 0;
      });
      if (gone) {
        alert(`The display pair of ${gone.product.name} size ${formatSize(gone.size, gone.product)} can no longer be confirmed at ${HUB_LABELS[DISPLAY_PAIR_HUB] || DISPLAY_PAIR_HUB} — somebody else may have taken it. Remove that line to place the rest.`);
        return;
      }
    }
    // Bluetooth hand-off to Till 1 (src/btHandoff): Chrome opens its device
    // chooser only inside a tap, so the one-time "which till?" rides THIS tap,
    // before the first await. No-op on an unpaired tablet or once the till is
    // known; never blocks or fails the order.
    btHandoff().prepareFromGesture();
    setSubmitting(true);
    setSubmitRefusal("");
    try {
      // ── THE SUBMIT-TIME STOCK GUARD (2026-10-03) ──────────────────────────
      // Order #148 (Diesel slide black, size 10) went to Hub 1 with size 10
      // at 0 there and at Hub 2: the grid's ✕ is open while a hub read is
      // unsettled, and nothing after the tap checked again. Every
      // stock-drawing line now re-reads the ONE cell it will draw from — the
      // hub placedHubFor gives the write below — and the whole checkout is
      // refused, cart intact, unless each cell covers what the cart takes from
      // it. An unreadable cell refuses too. Single-cell reads only, never a
      // hub subtree. Rules and reasoning: components/stock/orderSubmitGuard.js.
      {
        const refusal = await findSubmitShortfall({
          lines: cart.filter(isCustomerLine).filter(stockGuardedLine).map((item) => ({
            hub: placedHubFor(item), productId: item.product.id, size: item.size, label: item.product.name,
          })),
          readCell: (hub, pid, size) => get(ref(database, stockCellPath(hub, pid, String(size)))).then((snap) => snap.val()),
          // Net the same promises the ✕ nets — footwear at a gated hub only
          // (clothing nets none: readyPromisedByCell is footwear-only).
          // A Section 1 shop's own hub nets its own ready orders the same way.
          promisedFor: (hub, pid, size) => (sectionSneaker[hub]
            ? (sectionSneaker[hub].promised[promisedKey(pid, size)] || 0)   // un-merged: heldFor nets holds
            : GATED_SNEAKER_HUBS.includes(hub)
            ? (sneakerPromisedMap(hub)[promisedKey(pid, size)] || 0) : 0),
          // S76-WEBSTOCK: a unit reserved for a website order or another
          // customer order can't fill this one. Two single-cell reads.
          heldFor: (hub, pid, size) => {
            const sk = stockSizeKey(String(size));
            const one = (path) => get(ref(database, path)).then((snap) => snap.val()).catch(() => null);
            return Promise.all([one(`online_reservations/${pid}/${sk}`), one(`customer_order_holds/${pid}/${sk}`)])
              .then(([web, store]) => reservedUnitsAt(web, store, hub));
          },
          // Offline, `get` answers from cache — refuse rather than trust it.
          // onValue on .info/connected: the SDK answers it from its own
          // connection state, never the network. It waits for TRUE (a phone
          // back from the background reports false while it reconnects); the
          // guard's timeout turns a connection that never comes into a refusal.
          isOnline: () => new Promise((resolve) => {
            let unsub = null, done = false;
            const finish = (v) => { if (done) return; done = true; resolve(v); setTimeout(() => unsub?.(), 0); };
            unsub = onValue(ref(database, ".info/connected"), (snap) => { if (snap.val() === true) finish(true); }, () => finish(false));
            setTimeout(() => finish(false), 11_000);   // never leave the listener open
          }),
          // S117-CHECKOUTBLOCK: a half-open socket (LTE, back from the
          // background) answers nothing. Before refusing, drop and reopen the
          // connection once and check again. Listeners re-sync by themselves.
          // bounceSocket never undoes an idle suspend and is rate-limited
          // with the resume bounce (offline/resumeReconnect.js).
          reconnect: () => { bounceSocket(); },
        });
        if (refusal) {
          setSubmitRefusal(submitShortfallMessage(refusal, (h) => HUB_LABELS[h] || h, formatSize));
          return false;
        }
      }
      const normalizedPhone = normalizeSAPhone(customerPhone);
      const now = serverNowIso();
      // Resolve the customer identity ONCE per checkout (all lines share it):
      // canonical 0… customerId + C-number, claimed race-safely at order time
      // so the POS loads the customer instead of re-resolving by phone.
      // NEVER blocks placement — on failure the orders go out with
      // customerPending: true and the POS falls back to its own phone-key
      // resolution. (Also replaces the old post-placement upsertCustomer:
      // the record's order bookkeeping is upserted inside.)
      const identity = await resolveOrderCustomer(normalizedPhone, customerName, now, marketingOptIn);
      const placed = [];
      // The checkout flow handles every line that needs customer info: sneakers
      // (always) plus clothing tagged "customer" (trial). Clothing "refill"
      // lines stay in the cart and get placed via the floating Place Refill
      // Request bar (different shape, no customer info).
      const customerCart = cart.filter(isCustomerLine);
      // ── A CUSTOMER'S PARTNER ORDER IS NEVER REFUSED FOR AN OPEN REQUEST ──
      // (S86, Junid 16 Dec 2026.) Another customer's partner order, a new-stock
      // refill or a sold display's refill used to drop this customer's line.
      // Only a display-pair PULL is still held to one open request per wall;
      // the rule and its reasons: components/stock/partnerCheckout.js.
      // A refused line is SKIPPED, not the checkout REFUSED, and named after.
      const pullStoreOf = (item) => item.displayPairStore || effectiveShop;
      // S68: the mirror read NOW — a request raised while this checkout was
      // waiting on its checks above is not in what the screen last rendered.
      let guardOrders = withIndexedRequests(orders, openDisplayIndex);
      for (const item of customerCart) {
        if (!item.requestDisplayPartner || !isPullLine(item)) continue;
        guardOrders = withIndexedRequests(guardOrders, await readOpenIndexSoon({ store: pullStoreOf(item) }, item.product.id, sectionNet));
      }
      // ── WHY THIS GUARD IS NOT BLIND, AND WHAT WOULD MAKE IT SO ────────────
      // /orders is store-scoped at the rule layer (useOrders(myShop)), so a
      // guard that reads it can only fence a store the feed can SEE. The wall
      // walk hits this and refuses (UnregisteredDisplaysTab's `canRequest`).
      // Here it cannot arise, for two reasons that are worth naming because
      // both are load-bearing and neither is local to this line:
      //
      //   • a scoped user's `effectiveShop` and the root feed's `myShop` are
      //     BOTH the active shop (src/utils/activeStore.js — one singleton,
      //     all-store access 20 Nov 2026), so `effectiveShop` IS the feed's
      //     scope; an unscoped
      //     user (super-admin, warehouse) has myShop null and sees every order.
      //     Either way the feed covers the store this guard asks about.
      //   • the other branch — `displayPairStore`, a CROSS-store target — has
      //     had no minter on this screen since #576 deleted the divert.
      //
      // If a display-pull minter ever comes back (the display source-of-truth
      // job is expected to re-attach one), that second reason goes with it and
      // this guard starts passing silently on a wall it cannot read. Pinned by
      // displaySizeNeverPreselected.test.js so the reintroduction is a red test
      // rather than two pairs walked to one wall. (Spec-conformance review.)
      const { refused } = refusedDisplayLines(customerCart, {
        storeOf: pullStoreOf,
        hasOpen: (item) => hasOpenDisplayRequest(guardOrders, { store: pullStoreOf(item), productId: item.product.id, network: sectionNet }),
      });
      for (const item of customerCart) {
        if (refused.has(item)) {
          setCart(prev => prev.filter(it => it !== item));
          continue;
        }
        // Customer clothing orders route to the universe's CR hub (hub2 for
        // PE/Trophy, hub3 for Pine — CR_HUB_BY_UNIVERSE), where the clothing
        // stock actually lives. Unlike the retired hubC trial (not a stock
        // location, so dispatch never moved stock), a CR-hub order rides the
        // normal dispatch path: Send fires the real hub→destShop transfer.
        // Sneakers keep their existing hub routing.
        const isClothingCustomer = item.productType === "clothing";
        // SNEAKERS: the SAME stock-aware answer the tile was gated on
        // (sneakerHubOf — see it and availabilityCore.resolveSneakerSourcingHub
        // for the rule). Before 2026-09-06 this was the raw tag, so an order
        // for a shoe whose stock had moved hubs was placed against the hub that
        // no longer had it — the sheet could not offer that size at all, and
        // for the 2026-09-06 report it could not offer any of six. Falls back
        // to computeHubForItem for everything the sneaker gate does not cover
        // (Pine, perfume/bags/one-size accessories, a null size), so their
        // routing is byte-for-byte what it was.
        // ── A DISPLAY-PAIR LINE'S HUB IS FIXED, NOT RESOLVED ──────────────
        // A displayPairRequest names an IDENTIFIED PHYSICAL PAIR standing on a
        // named shop's floor, booked against Hub 1. "Which hub can supply this
        // size" is not a question that applies to it: there is exactly one such
        // pair and it is where it is.
        //
        // The PULL is what is Hub 1's — it is charged at hub1, verified against
        // hub1 in the checkout pre-flight, and netted through a claim map with
        // no hub term in its key. This used to say "the whole display lane is
        // hub1-scoped — slots, register, sneakerServedByHub1", and none of that
        // premise survives: the register stopped feeding the grid in #574, and
        // the slots node holds every hub's rows and is read per serving hub by
        // the marker since 2026-09-08. The conclusion is unchanged and it never
        // rested on the premise.
        //
        // Sending it through the stock-aware resolver did apply that question,
        // and if Hub 1's availability hit zero between the request and
        // checkout the order went to HUB 2 still carrying "take it off the
        // display" and the Hub 1 store name — instructing a hub that has no
        // display register to pull a pair it has never seen (independent
        // review, 2026-09-06). The pre-flight above refuses that line rather
        // than redirecting it; this is the second lock.
        // placedHubFor — ONE function, read by this write AND by the
        // submit-time stock guard above, so the cell the guard checked is the
        // cell the order is booked against.
        const placedHub = placedHubFor(item);
        // THE WALL. An order whose hub and shop are on opposite sides (or that
        // has no hub at all) is refused BEFORE a number is drawn or anything is
        // written — dispatch could never send it. Placed by hand, so the shop
        // need not be live.
        const wall = orderPlacementCheck(sectionNet, { hub: placedHub, destShop: effectiveShop });
        if (!wall.ok) throw new Error(wall.message);
        // The shop's own sequence when it has one (Pine "P001"); the shared
        // 001–999 for Marathon PE / Trophy, unchanged.
        const orderNum = await getNextOrderNumber(effectiveShop);
        const order = {
          id: orderNum,
          productId: item.product.id,
          productName: item.product.name,
          productPhoto: item.product.photo ?? null,
          productPhotoUrl: item.product.photoUrl ?? null,
          size: item.size,
          sentSize: null,
          // Explicit type so the warehouse/inference treats a clothing customer
          // order as clothing (size letters already imply it, but be explicit).
          productType: isClothingCustomer ? "clothing" : (item.product.productType || "sneaker"),
          customerName,
          customerPhone: normalizedPhone,
          // Customer identity resolved at order time (utils/orderCustomer).
          // customerPending: true means resolution failed and the POS must
          // fall back to its own phone-key lookup for this order.
          customerId: identity?.customerId ?? null,
          customerCode: identity?.customerCode ?? null,
          customerPending: identity?.customerPending === true,
          // Phase 14B: hub mirrors placedAtHub (Central pine routing) — Display
          // Partner stays hub1 in Central; Pine always routes to hub3. Clothing
          // customer orders land in the universe's CR hub (hub2/hub3).
          hub: placedHub,
          placedAtHub: placedHub,
          // Record which operational store (central/pine) the order was placed
          // from. The hub usually implies it, but persist the store explicitly
          // for tracking.
          placedStore: effectiveStoreMode,
          // The physical shop the order is for (marathon-pe / trophy / marathon-pine).
          // Drives the warehouse→shop stock transfer recorded on dispatch.
          destShop: effectiveShop,
          // The shop's section, stamped on NEW orders only. An order without
          // it is read as "derive from destShop" (utils/sectionRouting.js).
          section: sectionStamp(sectionNet, effectiveShop),
          // All-store access: the shop this order counts for, the placer's own
          // shop, and whether they were working away from it.
          ...activeStoreStamp({ activeShop: effectiveShop, homeShop }),
          requestDisplay: item.requestDisplay || false,
          requestDisplayPartner: item.requestDisplayPartner || false,
          // Display-pair PULL (2026-08-26): the pair to send IS the display
          // pair — the warehouse card tells the picker to take it off the
          // display instead of marking it out of stock. displayPairStore is
          // whose floor it is on (from the live slot; can differ from
          // destShop when one shop pulls another's display).
          displayPairRequest: item.displayPairRequest === true,
          displayPairStore: item.displayPairRequest === true ? (item.displayPairStore || null) : null,
          // S34: a customer partner order waits for the till's sale before the
          // wall is cleared or a replacement raised (displayOnSale.js).
          displayAwaitsSale: (item.requestDisplayPartner === true && item.displayPairRequest !== true && productIsFootwear(item.product)) || null,
          status: STATUS.INCOMING,
          createdAt: now,
          updatedAt: now,
          readyAt: null,
          outOfStockAt: null,
          comingTomorrowAt: null,
          collectedAt: null,
          // Display partner refill tracking (Phase 9 / 9.5). Populated by Warehouse
          // updateStatus when a partner order transitions to READY; cleared on
          // any revert. Resolved from the product's stocking hub (which the order
          // is now also placed into — display requests route to the product's hub).
          // displayRefillStatus enum: null = active task, 'refilled' = display
          // replenished, 'stockDepleted' = no inventory left to refill (feeds
          // Phase 11 Insights via order filter, no separate log).
          displayRefillScheduledAt:    null,
          displayRefillHub:            null,
          displayRefillStatus:         null,
          displayRefilledAt:           null,
          displayRefillStockDepletedAt:null,
          displayRefilledBy:           null,
        };
        await writeOrder(order);
        // Push it to Till 1 over Bluetooth the moment it exists, so the till can
        // sell it by number with no internet. Queued + retried in the background
        // until the till acks; only orders for the paired till's shop.
        btHandoff().handOff([order]);
        // Display pair selling (Junid, 10 Dec): a display-pair PULL is a display
        // pair sold — one entry in today's counter, keyed by the order so a
        // replay never counts twice. Best-effort: the order is the fact.
        if (order.displayPairRequest === true) {
          const at = Date.parse(order.createdAt) || serverNowMs();
          const path = displaySaleEntryPath(at, order.id);
          // Create-only: a replay must never wipe a later `cancelled`.
          const entry = displaySaleEntry({ store: order.displayPairStore, productId: order.productId, size: order.size, at: order.createdAt });
          if (path) runTransaction(ref(database, path), (cur) => (cur == null ? entry : undefined)).catch(() => {});
        }
        // A display-partner order means the DISPLAYED pair is being sold — the
        // display is leaving the shop floor, so its slot clears now (the
        // replacement send sets the new size later via setDisplayRefillStatus).
        // Best-effort: the order is the fact that must never be lost.
        // displaySlotStoreFor: a display-pair PULL clears the slot of the
        // store whose floor the pair is on (the order's displayPairStore) —
        // clearing the ORDERING shop's slot there would tombstone an
        // unrelated live display.
        {
          const slotStore = displaySlotStoreFor(order);
          // S34: a customer partner order no longer closes the wall's record
          // here — the pair may not sell. The record closes when the till
          // sells it (displayOnSale.js). A display-pair PULL still does.
          if (order.requestDisplayPartner && slotStore && order.displayAwaitsSale !== true) {
            // THE LEDGER FOLLOWS THE SLOT. A Display Partner request means the
            // pair on that wall is being sold right now — which is exactly why
            // the slot is tombstoned here — so the display ROW it describes has
            // to close too, or the two records disagree from the first sale
            // onward. It does its own small keyed read (this is the ordering
            // screen; a whole-node listener here would be mounted for every
            // assistant all day) and closes ONE row or none.
            closeDisplayRowForPartnerSale({
              store: slotStore, productId: order.productId,
              // `?? null`, NOT `|| null`: an empty-string size is MALFORMED and
              // must reach the refusal inside, where it stops a row of some
              // other size being closed. `||` collapsed it to "no size on the
              // order", which is a different and permissive case.
              // (Adversarial review of the fix round.)
              size: order.size ?? null, orderId: order.id, at: order.createdAt,
            }).then((r) => { if (r && r.ok === false) console.warn(`Display row not closed for #${order.id}: ${r.message}`); })
              .catch(() => {});
            clearDisplaySlot({
              store: slotStore, productId: order.productId,
              source: "display_sold", orderId: order.id,
              // The sale's instant is the ORDER's, not this call's — the write
              // happens after `await writeOrder` and could otherwise stamp
              // minutes late, overwriting a registration that landed in
              // between. It also makes this write and displayPairCore's replay
              // of the same event identical. (Independent review, PR #574.)
              at: order.createdAt,
            }).catch(() => {});
          }
        }
        logInsight({
          timestamp: now,
          // productId (p{timestamp}) is the durable product key. Logging it on
          // every event lets analytics join on id instead of name-matching,
          // which only resolves ~55-66% of historical events. Consumers still
          // fall back to productName for events written before this field.
          productId: item.product.id,
          productName: item.product.name,
          productCategory: item.product.category || "",
          productType: item.product.productType || "sneaker",
          size: item.size,
          customerName,
          customerPhone: normalizedPhone,
          orderNumber: orderNum,
          action: "placed",
          placedAtHub: placedHub,
          // Stamp the destination store so Insights' PE/Trophy/Pine filter works
          // (placedAtHub can't distinguish PE vs Trophy — both are central hubs).
          destShop: effectiveShop,
        });
        sendWhatsAppTemplate(normalizedPhone, "order_placed", [customerName, orderNum, item.product.name, item.size]);
        placed.push(order);
        // Drop THIS line from the cart the instant it's written. writeOrder now
        // rethrows async failures, so if a LATER line in the batch throws the
        // catch preserves the (remaining) cart — pruning per-line here means a
        // retry re-places only the unplaced remainder instead of duplicating
        // already-written lines with fresh order numbers. Object identity (not a
        // productId/size key) so qty>1 duplicate lines prune individually.
        setCart(prev => prev.filter(it => it !== item));
      }
      const refusedNote = refusedLinesMessage(refused);
      if (refusedNote) alert(refusedNote);
      setLastOrders(placed);
      // Print the customer order slip(s) — one per order, in a single 80mm print
      // job (thermal via the browser dialog, same as the POS). Fire-and-forget so
      // a print hiccup never blocks the placement; WhatsApp still goes out above.
      // DESKTOP ONLY: the thermal printer lives at the assistant desk. On phones/
      // tablets (narrow) this would just pop the mobile browser's print dialog with
      // no printer attached, so suppress it there.
      if (isDesktop && placed.length) printOrderSlips(placed).catch(err => console.warn("order slip print failed:", err));
      // Keep clothing REFILL items in the cart so the user can place them next
      // via the floating Place Refill Request bar. Just-placed customer lines
      // (sneakers + clothing-customer) drop out.
      setCart(prev => prev.filter(it => !isCustomerLine(it)));
      closeCheckout();
      setSplit(emptySplit());   // S104: the second bar clears after an order
    } catch (e) {
      console.error("Failed to place orders:", e);
      // Surface the REAL reason instead of always blaming the connection — a
      // write rejected for a data problem (e.g. a missing product field) is not
      // a network fault, and mislabelling it as one hid this bug for weeks.
      alert(
        `Couldn't place the order.\n\nReason: ${e?.message || "unknown error"}\n\n` +
        `If this keeps happening it may not be your internet — tell a manager and mention this message.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  // Phase 12B: places one Firebase order per clothing cart line. No customer
  // info, no WhatsApp send, hub forced to hub2, qty stored on the order.
  // Clothing items are removed from the cart on success; any sneaker items
  // remain (rare — usually clothing-only cart triggers this path).
  const placeRefillRequests = async (bypassDestConfirm = false) => {
    // Refills are clothing lines NOT tagged "customer" (those go through
    // Checkout → Hub C). Call sites already gate on hasCustomerInCart, but
    // keep the filter intent-aware so it stays correct if that ever changes.
    const isRefillLine = (it) => it.productType === "clothing" && it.intent !== "customer";
    const clothingCart = cart.filter(isRefillLine);
    if (!clothingCart.length || submitting) return;
    if (noStoreAccess) { alert("No store assigned — contact admin."); return; }
    // CR refill orders also carry destShop:effectiveShop and ship on fulfil, so
    // they mis-route the same way — affirm the destination shop here too.
    if (!bypassDestConfirm && needsDestConfirm) { setDestConfirm({ run: () => placeRefillRequests(true) }); return; }
    setSubmitting(true);
    try {
      const now = serverNowIso();
      const placed = [];
      // ONE refill number for the WHOLE cart (not per line) — clothing refills
      // must not consume the sneaker sequence one-per-size. Each line still needs
      // its own /orders node (per-size CR fulfilment + insights key off it), so
      // the line id is R{n}-{i} — a unique node key under the single cart number.
      // CR routing: Marathon PE / Trophy → hub2 (the one map, as ever); any
      // other shop → the registry's back-stock hub for that product. THE WALL
      // is checked for every line BEFORE the cart's number is drawn, so a
      // refused cart writes nothing and burns no number.
      const refillHubFor = (item) => placementHub(sectionNet, effectiveShop, item.product, () => CR_HUB_BY_UNIVERSE[effectiveStoreMode] || "hub2");
      for (const item of clothingCart) {
        const wall = orderPlacementCheck(sectionNet, { hub: refillHubFor(item), destShop: effectiveShop });
        if (!wall.ok) throw new Error(wall.message);
      }
      // The shop's own refill sequence when it has one ("RP001"); the shared
      // /refillCounter for Marathon PE / Trophy, unchanged.
      const refillNum = await getNextRefillNumber(effectiveShop);
      let lineIdx = 0;
      for (const item of clothingCart) {
        lineIdx += 1;
        const orderNum = `${refillNum}-${lineIdx}`;
        const placedHub = refillHubFor(item);
        const order = {
          id: orderNum,
          productId: item.product.id,
          productName: item.product.name,
          productPhoto: item.product.photo ?? null,
          productPhotoUrl: item.product.photoUrl ?? null,
          size: item.size,
          sentSize: null,
          qty: item.qty || 1,
          customerName: "Shop Refill",
          customerPhone: null,
          hub: placedHub,
          placedAtHub: placedHub,
          placedStore: effectiveStoreMode,
          // Physical shop this refill is for — drives the warehouse→shop transfer
          // recorded on dispatch.
          destShop: effectiveShop,
          // The shop's section — new records only; see placeOrders.
          section: sectionStamp(sectionNet, effectiveShop),
          productType: "clothing",
          requestDisplay: false,
          requestDisplayPartner: false,
          status: STATUS.INCOMING,
          createdAt: now,
          updatedAt: now,
          readyAt: null,
          outOfStockAt: null,
          comingTomorrowAt: null,
          collectedAt: null,
          // Display refill fields kept null for shape consistency — clothing
          // never participates in the partner display flow.
          displayRefillScheduledAt:    null,
          displayRefillHub:            null,
          displayRefillStatus:         null,
          displayRefilledAt:           null,
          displayRefillStockDepletedAt:null,
          displayRefilledBy:           null,
          // Phase 12C: clothing-refill resolution fields. Set by Hub 2
          // Warehouse staff via the new Clothing tab.
          clothingRefillStatus:        null,
          clothingRefilledAt:          null,
          clothingOutOfStockAt:        null,
          clothingRefilledBy:          null,
        };
        await writeOrder(order);
        logInsight({
          timestamp: now,
          // productId joins analytics on the durable key; see the note at the
          // checkout logInsight site. Older events fall back to productName.
          productId: item.product.id,
          productName: item.product.name,
          productCategory: item.product.category || "",
          productType: "clothing",
          size: item.size,
          // qty on the event so the Clothing Refills tab can sum UNITS from the
          // log for past windows (a refill line is one event with qty>1, unlike
          // sneaker checkout which expands qty into one event per unit). Legacy
          // events predate this field — readers fall back to 1.
          qty: item.qty || 1,
          customerName: "Shop Refill",
          customerPhone: null,
          orderNumber: orderNum,
          action: "placed",
          placedAtHub: placedHub,
          // Stamp the destination store so Insights' PE/Trophy/Pine filter works
          // (placedAtHub can't distinguish PE vs Trophy — both are central hubs).
          destShop: effectiveShop,
        });
        placed.push(order);
        // Per-line prune — same rationale as placeOrders: a later throw must not
        // let a retry duplicate the refill lines already written.
        setCart(prev => prev.filter(it => it !== item));
      }
      setLastOrders(placed);
      // Drop the placed refill lines; leave sneakers and any clothing-customer
      // lines in place (the latter still need to go through Checkout).
      setCart(prev => prev.filter(it => !(it.productType === "clothing" && it.intent !== "customer")));
    } catch (e) {
      console.error("Failed to place refill requests:", e);
      // Same as placeOrders: report the real reason, don't default to blaming
      // the connection for what is often a data-shaped write rejection.
      alert(
        `Couldn't place the refill request.\n\nReason: ${e?.message || "unknown error"}\n\n` +
        `If this keeps happening it may not be your internet — tell a manager and mention this message.`
      );
    } finally {
      setSubmitting(false);
    }
  };/*@end useAssistantEngine*/
  return {
    labelFinderOpen, setLabelFinderOpen, search, setSearch, mode, setMode, wantsClothing, isRefillMode, shopRegistry, allShops, selectedShop,
    setSelectedShop, selectShop, assistantUser, stockPermRecord, isDesktop, homeShop, activeStoreNow, activeShopMine, chosenShop, sectionNet,
    availableShops, noStoreAccess, singleShop, effectiveShop, effectiveStoreMode, onSection2Hubs, servingHub, servingHubCells, extraHub, extraHubCells,
    shopShelf, shopShelfState, shopShelfAnswers, clothingHubOf, clothingCellsOf, clothingHubLabelOf, hubQty, hub1CellsState, hub2CellsState,
    productsById, promiseTick, setPromiseTick, hub1ReadyPromised, hub1PullPromised, hub1Promised, hub2ReadyPromised, sectionHubIds, sectionHubA,
    sectionHubB, sectionCellsA, sectionCellsB, shopHeld, shopHeldLabels, sectionPromisedA, sectionPromisedB, sectionHeldKey, shopHeldKey,
    sectionStockedHere, displaySlotsState, displaySlots, displayLaneReady, ordersSettled, ordersForExits, slotShops, divSlotsA, divSlotsB,
    divisionSlotsState, displaySlotsLive, displayUnitsByHub, hub1DisplayUnits, mySection, mySectionStores, sectionDisplayUnits, displaySentState,
    sentDisplayUnits, repairedRef, pendingShopSwitch, setPendingShopSwitch, requestShopSwitch, commitShopDirect, confirmShopSwitch, affirmedShop,
    setAffirmedShop, destConfirm, setDestConfirm, needsDestConfirm, runDestConfirm, selected, setSelected, qvSheetProduct, setQvSheetProduct, fullPhoto,
    setFullPhoto, trackingOpen, setTrackingOpen, trackingPending, showScrollTop, setShowScrollTop, scrollToTop, pendingSize, setPendingSize, naNote,
    setNaNote, selectedSizes, pendingQty, setPendingQty, pendingDisplayRequest, setPendingDisplay, pendingDisplayPartner, setPendingDisplayPartner, cart,
    setCart, split, setSplit, clothingInCart, checkoutOpen, setCheckoutOpen, customerName, setCustomerName, customerPhone, setCustomerPhone,
    marketingOptIn, setMarketingOptIn, lastOrders, setLastOrders, submitting, setSubmitting, cartShopRef, cartClearedNote, setCartClearedNote,
    submitRefusal, setSubmitRefusal, nameDropdownOpen, setNameDropdownOpen, phoneDropdownOpen, setPhoneDropdownOpen, customerIndex, pickCustomer,
    deactivatedShops, showDeactivated, base, browse, deadForOrder, fuse, deferredSearch, wallPreview, brandIndex, textFiltered, computeHubForItem,
    sneakerCellsState, sneakerPromisedMap, sectionSneaker, sneakerCellsOf, basePromisedOf, reservedSheetEntries, reservedByHub, reservedPromisedMaps,
    sneakerPromisedOf, sneakerGateReady, sneakerHubData, sneakerInCart, cartAllocation, shopShelfLine, sneakerSourcing, sneakerHubOf,
    sneakerServedByHub1, sneakerAvail, sneakerOut, sneakerLoading, sneakerHubsOfShop, sneakerOutWhy, sneakerDisplayInfo, displaySellPrompt,
    setDisplaySellPrompt, openDisplayIndex, agedDisplayFor, lastPairFor, askAgedDisplay, orderDisplayPair, displaySoldToday, setDisplaySoldToday,
    displaySellDay, unavailableIds, splitOn, splitSizeState, splitLabelOf, splitResult, splitStableRef, splitShown, filtered, popularItems, outHere,
    topKey, ordered, photoGridBase, photoGrid, unavailableHintFor, altMemo, alternativesFor, computeAlternatives, logAlternatives, logAlternativesShown,
    logAlternativePicked, hasClothingInCart, isCustomerLine, hasCustomerInCart, customerCount, refillCount, resetSheet, pickAlternative, addToCart,
    addClothingLines, quickAdd, removeOneLine, addDisplayPartner, removeFromCart, openCheckout, closeCheckout, shopHeldBooking, placedHubFor,
    stockGuardedLine, placeOrders, placeRefillRequests,
  };
}
