// AssistantView and everything only it uses, fetched when it is opened (utils/lazyScreen.jsx). Moved out of App.jsx by scripts/split/split-app.mjs.
import { SheetBack } from "../components/sky/innerBack.js";
import { goHome, useKept, useOnChange } from "../components/sky/wayBack.js";
import { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from "react";
import { ref, onValue, set, push, runTransaction, get } from "firebase/database";
import { useActiveStore, requestSwitch as requestActiveStoreSwitch, activeStoreStamp } from "../utils/activeStore";
import { database } from "../firebase";
import { isDeactivated, orderSizeOut, browsableProducts } from "../utils/deactivation";
import { ProductActionsButton, DeactivatedChip } from "../components/stock/ProductActions.jsx";
import { showsDeactivated } from "../config/assistantVisibility";
import { useAssistantVisibility } from "../config/useAssistantVisibility";
import { assistantCatalogue } from "../components/assistant/assistantCatalogue";
import { heldProductKey, heldPredicate, stockedHerePredicate, hubReadState, unavailableProductIds, unavailableHint, unavailableLast } from "../components/assistant/divisionAvailability";
import { isMergedAway } from "../utils/mergedProducts";
import { stockCellPath, decodedCellKey } from "../utils/sizeKey";
import { serverNowMs, serverNowIso } from "../utils/serverTime";
import { getNextOrderNumber, getNextRefillNumber } from "../utils/orderCounter";
import { AssistantEmptyNote } from "../components/assistant/AssistantEmptyNote";
import { bounceSocket } from "../offline/resumeReconnect.js";
import { PrimaryPhoto } from "../components/shared/PrimaryPhoto.jsx";
import { useStableList } from "../components/shared/useStableList";
import { StableRow, NewRowsBar } from "../components/shared/StableRow.jsx";
import { stockSizeKey } from "../utils/sizeKey";
import { notePendingUpdate } from "../offline/pendingWrites";
import { buildCustomerIndex, byMostRecentOrder } from "../insights/customerIndex";
import { setUpdateBusy } from "../update/updateChecker";
import { usePermissions } from "../components/PermissionsContext";
import { normalizeSAPhone, isValidLocalSAPhone, toLocalSA, saSignificantDigits } from "../utils/phone";
import { resolveOrderCustomer } from "../utils/orderCustomer";
import { formatSize } from "../utils/sizeLabel";
import { SizeTag } from "../components/SizeTag";
import { kidsBothLabel } from "../utils/kidsSizeChart";
import { setDisplaySlot, clearDisplaySlot } from "../components/stock/displaySlots";
import { divisionSlotShops, divisionSlotPath, combineDivisionSlots } from "../components/stock/divisionSlotsFeed";
import { stampRecord } from "../device/deviceStamp";
import { assistantTextSearch, buildAssistantFuse } from "../components/assistant/assistantTextSearch";
import AssistantLabelFinder from "../components/assistant/AssistantLabelFinder";
import OrderLinesPanel from "../components/assistant/OrderLinesPanel.jsx";
import { nameSuggestionsAllowed } from "../components/assistant/nameSuggestionRule";
import { SplitBar, DisplayOnlyBadge, toggledSplit } from "../components/assistant/SplitSearch";
import { applySplit, emptySplit, sameSplitResult, isSplitActive, warmBrands } from "../components/assistant/splitSearchCore";
import AssistantPhone from "../components/sky/AssistantPhone.jsx";
import TopFade from "../components/sky/TopFade.jsx";
import { brandOptions, filterByBrand, reconcileBrand } from "../components/assistant/brandFilter.js";
import DragSheet from "../components/sky/DragSheet.jsx";
import { useCheckoutDetails } from "../components/assistant/checkoutDetails.js";
import { SkySheet, SkySheetHead, SkyStepperRow } from "../components/sky/SkySheet.jsx";
import { SkyConfirm } from "../components/sky/SkyOverlay.jsx";
import ShopSwitchConfirm from "../components/sky/ShopSwitchConfirm.jsx";
import { SkyLogo, SkyRound, SkySearch, SkyPopover, SkyStorePill, ProductStage, SkyBottomBar, BrandMark } from "../components/sky/Sky.jsx";
import { IconCart, IconBox, IconBag, IconLayers, IconClose as SkyIconClose } from "../components/sky/SkyIcons.jsx";
import LookSwitch from "../components/sky/LookSwitch.jsx";
import SneakerWall from "../components/assistant/SneakerWall.jsx";
import { WallPair } from "../components/assistant/WallPair.jsx";
import { generatedTileSrc, useWallManifest, wallPhotoList } from "../components/assistant/wallTiles.js";
import { isWallPreviewOn, isWallPreviewFromUrl, canTogglePreview, setWallPreview } from "../components/assistant/orderViewPreview";
import WallAlternatives, { quietBlockLine, ALT_PANEL_MAX } from "../components/assistant/WallAlternatives.jsx";
import { buildBrandIndex } from "../components/assistant/brandSearch";
import { useAssistantOrderModel, quickAddSizeState, sizeOrderState, sneakerBlockNoteText, sizesOf, fmtR, AD_PAGE } from "../components/assistant/assistantOrderModel";
import { retailPriceOf } from "../utils/retailPrice";
import { usePriceRecheck } from "../components/assistant/usePriceRecheck";
import { popularTopIds, popularFirst, nameMatchesFirst } from "../components/assistant/popularSneakers";
import { StudioPhoto, withStudioFirst } from "../components/assistant/StudioPhoto.jsx";
import { usePopularSneakers } from "../components/assistant/usePopularSneakers";
import { rememberTop, rememberedTop } from "../components/assistant/wallOrder";
import { readyPromisedByCell, cellAvailability, cellBlockInfo, isFootwearProduct, promisedKey, availableUnits, gatedSneakerHub, resolveSneakerSourcing, allocateSneakerCart, GATED_SNEAKER_HUBS, DISPLAY_PAIR_HUB, sneakerAlternates } from "../components/stock/availabilityCore";
import { alternativesForSize, alternativeSelection, clothingSizeKey, MAX_ALTERNATIVES_SHOWN } from "../components/stock/alternativesCore";
import { otherDivisionOf } from "../components/stock/otherDivision";
import AvailableAt from "../components/assistant/AvailableAt.jsx";
import { NEIGHBOURS_FIELD } from "../utils/productNeighbours";
import { phoneSizeChipStyle, quickViewSizeChipStyle, hoverGridSizeChipStyle } from "../components/stock/sizeChipTheme";
import AlternativesStrip from "../components/stock/AlternativesStrip.jsx";
import { shownEntry, pickedEntry, ALTERNATIVES_LOG_PATH } from "../components/stock/alternativesTelemetry";
import { sellableLocations, labelFor, withSeedGaps } from "../components/stock/locations";
import { storesOf, backStockHubsOf, sectionOf as registrySectionOf } from "../utils/networkRegistry";
import { useMySections } from "../utils/useMySections";
import { placementHub, servingHubFor, usesSection2Hubs, orderPlacementCheck, sectionStamp } from "../utils/sectionRouting";
import { useStockCells, useStockCellsState, useDisplaySlotsState, useLocations, usePathState } from "../components/stock/useStock";
import { DisplaySellPrompt, DisplaySellCounter } from "../components/assistant/DisplaySell";
import { withIndexedRequests } from "../components/stock/displayRequestCore";
import { isPullLine, refusedDisplayLines, refusedLinesMessage } from "../components/stock/partnerCheckout";
import { useOpenDisplayIndex, readOpenIndexSoon } from "../components/stock/displayOpenIndexStore";
import { agedDisplayPair, displayPullLine, displaySaleEntryPath, displaySaleEntry, displaySellDayPath, countDisplaySales } from "../components/stock/displaySellCore";
import { displayUnitsByCell, slotsAfterOrderExits, displaySlotRepairs, displayRepairKey, pendingDisplayPullsByCell, mergePromised, displaySlotStoreFor } from "../components/stock/displayPairCore";
import { closeDisplayRowForPartnerSale } from "../components/stock/displayRowStore";
import { hasOpenDisplayRequest } from "../components/stock/displayRowCore";
import { DISPLAY_SENT_ROOT, oneDisplayPerDivision, sectionMarkerUnits, divisionSentUnits, displayMarkerFor, lastPairDisplay } from "../components/stock/displayMarkerCore";
import { shopUniverse } from "../utils/stores";
import { sizeRank as hubSizeRankOf } from "../components/stock/hubSizeRank";
import { printOrderSlips } from "../print/orderSlip";
import { effectiveCategoryKey } from "../utils/productTaxonomy";
import { orderSizesForDisplay } from "../utils/sizeDisplayOrder";
import { findSubmitShortfall, submitShortfallMessage, reservedUnitsAt } from "../components/stock/orderSubmitGuard";
import { mergeReservedPromised, reservedCellInfo } from "../components/stock/reservedSizes";
import { useReservedSizes } from "../components/stock/useReservedSizes";
import { sectionSneakerHubs, sneakerPlacementHub, clothingHubFor, extraClothingHub, shopShelfFor, readsShopShelf, shopHeldView, shopHeldBookings } from "../utils/sectionSneakerHubs";
import { productIsFootwear } from "../utils/footwearLine";
import { btHandoff } from "../btHandoff/handoff.js";
import BtHandoffStatus from "../btHandoff/BtHandoffStatus.jsx";
import { sendWhatsAppTemplate, productPhotos, GalleryLightbox, BLUE_L, bBlue, bGray, inputStyle, HUB_LABELS, getProductHubs, logInsight, useCustomersDb, useIsNarrow } from "./shared.jsx";
import { ProductPhoto, STATUS, FONT, BG, CARD, BLUE, BORDER, RADIUS, resolveProductById } from "./base.jsx";

const bGhost    = { background:"transparent",          border:`1px solid rgba(60,110,255,.25)`, color:BLUE,       borderRadius:RADIUS, fontWeight:"600", cursor:"pointer", fontSize:"0.85rem" };
// CR (Shop Refill) routing — THE single map from a store universe to the hub that
// fulfils its clothing refills: PE/Trophy (central) → hub2, Pine → hub3. The
// warehouse "CR Orders" tab exists on exactly these hubs (CR_HUBS), each
// fulfilling from its OWN stock. Adding a future store/hub is one line here
// (shopUniverse(shop) → universe → hub); everything downstream derives from it.
const CR_HUB_BY_UNIVERSE = { central: "hub2", pine: "hub3" };
// "No product is unavailable" — one shared empty set, so the Marathon PE /
// Trophy screen hands its cards the same object on every render.
const NO_UNAVAILABLE = new Set();
const NO_LAST_PAIR = new Set();

// The submit-time stock guard's refusal on the checkout sheet — the same red
// family as the sheet's other blocking notes.
const SUBMIT_REFUSAL_STYLE = { background: "rgba(255,80,80,.1)", border: "1px solid rgba(255,80,80,.4)", color: "#FF8A8A", borderRadius: 10, padding: "9px 12px", fontSize: 12.5, fontWeight: 600, marginBottom: 10 };

// Write a brand-new order. Used by AssistantView.
function writeOrder(order) {
  // Firebase set() THROWS synchronously on any undefined value (an argument-
  // validation error, e.g. a photoless perfume left productPhoto undefined —
  // #perfume-order). Upstream then reports it as a generic "connection issue",
  // masking the real cause. Catch it here first and throw a precise, logged
  // error naming the offending field(s), so a future missing-field on any
  // product category is instantly findable instead of looking like bad wifi.
  const undefinedFields = Object.keys(order).filter((k) => order[k] === undefined);
  if (undefinedFields.length) {
    const err = new Error(
      `Order ${order.id} not written — missing field(s): ${undefinedFields.join(", ")}. ` +
      `Likely a product record without these fields.`
    );
    // Log only the id + offending fields — never the whole order (it carries
    // customer PII: name, phone, identity).
    console.error("writeOrder rejected:", err.message, { orderId: order.id ?? null, undefinedFields });
    throw err;
  }
  // Who placed it, on which device (src/device/deviceStamp.js).
  order = stampRecord(order, "placed");
  return set(ref(database, `orders/${order.id}`), order).then((ok) => {
    // THE OFFLINE MIRROR. A person who has just placed an order must see it,
    // not the shelf as it was a moment ago. Echoed AFTER the write resolves,
    // so it only ever echoes what RTDB accepted. No-op with the flag off —
    // src/offline/pendingWrites.js.
    notePendingUpdate({ [`orders/${order.id}`]: order });
    return ok;
  }).catch((err) => {
    // Propagate (don't swallow) so placeOrders / placeRefillRequests surface the
    // real reason AND don't false-clear the cart. Both callers await this inside
    // a try/catch and writeOrder has no other callers. Previously an async
    // rejection here (permission-denied, offline, server error) resolved as
    // success — a failed write reported as placed, i.e. silent order loss.
    console.error("Firebase writeOrder failed:", err);
    throw err;
  });
}

// Customer index for the Assistant order-entry autocomplete — one entry per
// distinct phone, built from /customers (1.12 MB).
//
// It used to be derived from /insights_log, which meant downloading 18.73 MB on
// every Store Assistant mount to extract names and phone numbers. The comment
// that justified it ("/customers only stores opt-in flags") was simply wrong:
// live /customers carries `phone` on 100% of its 6,523 records, `name` on 99.9%
// and `lastOrderAt` on 97.2%, and covers 6,363 of the 6,379 pairs the log-derived
// index produced — 99.7%. The 16 it does not cover are documented in the PR:
// 8 numbers last seen on or before 2026-05-07, 6 where a NAME was typed into the
// phone field, and 2 junk 2-3 digit values.
//
// FIELDS: `phone` and `name` only. `lastOrderAt` is carried for ORDERING ONLY —
// matchCustomers sorts newest-first on it, so dropping it would silently reorder
// the five suggestions staff see. `orderCount` is deliberately NOT derived here:
// nothing in the dropdown reads it.
//
// DUPLICATES: the same number is stored under two keys for 34 customers (local
// "06…" and international "276…" forms). One winner per normalised number:
// non-empty name first, then most recent lastOrderAt, then the international key
// form. The index is keyed by normalised phone, so it cannot contain duplicates.
function useCustomerIndex() {
  const customersDb = useCustomersDb();
  return useMemo(() => buildCustomerIndex(customersDb), [customersDb]);
}

// Match against the customer index. `mode` picks the field to prefix-match.
// Returns up to 5 hits, newest first. Empty query → empty list.
function matchCustomers(customers, query, mode) {
  const q = (query || "").trim();
  if (!q) return [];
  const hits = [];
  if (mode === "phone") {
    // Match on national significant digits so a typed local "0…" query finds
    // customers stored in international "+27…" form (and vice-versa).
    const needle = saSignificantDigits(q);
    if (!needle) return [];
    for (const c of customers) {
      if (saSignificantDigits(c.phone).startsWith(needle)) hits.push(c);
    }
  } else {
    const needle = q.toLowerCase();
    for (const c of customers) {
      if ((c.name || "").toLowerCase().startsWith(needle)) hits.push(c);
    }
  }
  // Shared comparator (src/insights/customerIndex.js) so the ordering staff see
  // is asserted by unit test in the layer that owns it. Same contract as before:
  // most recent first, missing dates last.
  hits.sort(byMostRecentOrder);
  return hits.slice(0, 5);
}

// Floating dropdown rendered absolutely under an input. `onPick` receives
// the chosen customer; `onAddNew` is the manual-entry escape hatch.
export function CustomerSuggestionDropdown({ query, mode, customers, onPick, onAddNew, phone = "" }) {
  // S97: a name box beside a filled phone box suggests nothing (shared rule).
  if (mode === "name" && !nameSuggestionsAllowed(phone)) return null;
  const matches = matchCustomers(customers, query, mode);
  if (!query || query.trim().length === 0) return null;
  return (
    <div style={{
      position:"absolute", left:0, right:0, top:"calc(100% + 4px)",
      background:"var(--r3-box, #11162A)", border:"1px solid rgba(60,110,255,.25)",
      borderRadius:12, boxShadow:"0 6px 24px rgba(0,0,0,.45)",
      zIndex:1100, overflow:"hidden",
    }}>
      {matches.map((c, i) => (
        <div key={c.phone}
             onMouseDown={(e) => { e.preventDefault(); onPick(c); }}
             style={{
               padding:"10px 14px", cursor:"pointer",
               borderBottom:"1px solid rgba(255,255,255,.05)",
               background: "transparent",
             }}>
          <div style={{ fontSize:14, fontWeight:500, color:"#fff" }}>{c.name}</div>
          <div style={{ fontSize:12, color:"rgba(255,255,255,.5)", marginTop:2 }}>
            {c.phone} · {c.orderCount} past order{c.orderCount === 1 ? "" : "s"}
          </div>
        </div>
      ))}
      <div onMouseDown={(e) => { e.preventDefault(); onAddNew(); }}
           style={{
             padding:"10px 14px", cursor:"pointer",
             fontSize:13, color:"#4A7FFF", fontWeight:500,
             background: matches.length > 0 ? "rgba(60,110,255,.04)" : "transparent",
           }}>
        + Add new customer "{query.trim()}"
      </div>
    </div>
  );
}

// Matches the sidebar breakpoint: true below `px` wide (tablet and down).
//
// A COMPUTER HOLDS THE DESKTOP LAYOUT MUCH FURTHER DOWN — but not forever.
// Every caller uses this to choose between the desktop workspace and the
// phone/tablet UI, so the breakpoint is per-PLATFORM (see src/device/platform.js):
//
//   phone / tablet → the caller's own breakpoint (1024 / 980), unchanged
//   computer       → DESKTOP_NARROW_FLOOR (760), so it still stacks when a window
//                    really is too small, but a normal till never does
//
// The shops' Proline tills are Windows x64 POS terminals with a touchscreen on a
// 1024x600 panel: innerWidth is exactly 1024, `(max-width: 1024px)` MATCHES at
// 1024, and the desktop workspaces promised "≥1024px" were handing a real
// computer the phone layout. Windows display scaling made it worse (a 1366px
// panel reports 1092px at 125% scale, 910px at 150%). Touch and panel size
// describe how a device is used, not what it is — but a 500px-wide browser
// window on a laptop IS genuinely better stacked, which is what the floor is for.
// A plain viewport-width query, re-measured on resize (the phone brand strip's
// 767px line, which must match the CSS media query that draws it).
function useMaxWidth(px) {
  const q = `(max-width: ${px}px)`;
  const [hit, setHit] = useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(q).matches);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(q);
    const on = () => setHit(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on); else mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", on); else mq.removeListener(on); };
  }, [q]);
  return hit;
}

// ─── ASSISTANT VIEW ───────────────────────────────────────────────────────────
// Multi-item cart flow:
//   1. Tap product → size picker sheet → "Add to Cart"
//   2. Repeat for more items, or tap "Checkout"
//   3. Checkout sheet: review cart, enter customer details once, Place Order
//   4. One Firebase order per cart item, own order number + WA message each.
// ─── ASSISTANT: CLOTHING PRODUCT CARD (Phase 12B) ─────────────────────────────
// Renders one clothing product with per-size qty steppers. Each card owns its
// own draft qty state. Tapping "Add to Cart" reports cart lines back to the
// parent (one per non-zero size) and resets the draft to zeros.
function ClothingCard({ product, onAdd, onViewPhoto, allProducts = [] }) {
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  // Initial state: every available size starts at 0.
  const [qty, setQty] = useState(() => sizes.reduce((m, s) => (m[s] = 0, m), {}));
  // If the product's size list changes (admin edit), preserve any existing
  // counts for sizes that remain and zero out the rest.
  useEffect(() => {
    setQty(prev => sizes.reduce((m, s) => (m[s] = prev[s] || 0, m), {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes.join("|")]);

  const total = Object.values(qty).reduce((n, v) => n + (v || 0), 0);
  const bump = (sz, delta) => setQty(prev => ({ ...prev, [sz]: Math.max(0, (prev[sz] || 0) + delta) }));
  const handleAdd = () => {
    const lines = Object.entries(qty)
      .filter(([, n]) => n > 0)
      .map(([size, n]) => ({ product, size, qty: n, productType: "clothing" }));
    if (lines.length === 0) return;
    onAdd(lines);
    setQty(sizes.reduce((m, s) => (m[s] = 0, m), {}));
  };

  return (
    <div style={{ background:"rgba(255,255,255,.03)", border:"1px solid rgba(255,255,255,.06)", borderRadius:12, overflow:"hidden" }}>
      <div style={{ display:"flex", gap:12, padding:"12px 13px 0" }}>
        <div onClick={product.photoUrl && onViewPhoto ? () => onViewPhoto(productPhotos(product)) : undefined}
             title={product.photoUrl ? (product.gallery?.length ? `View ${productPhotos(product).length} photos` : "View full photo") : undefined}
             style={{ position:"relative", width:96, height:96, flexShrink:0, background:"rgba(255,255,255,.05)", borderRadius:10, overflow:"hidden", display:"flex", alignItems:"center", justifyContent:"center", cursor: product.photoUrl && onViewPhoto ? "zoom-in" : "default" }}>
          {product.photoUrl
            ? <PrimaryPhoto product={product} alt={product.name} style={{ width:"100%", height:"100%", objectFit:"cover" }}/>
            : <span style={{ fontSize:36 }}>{product.photo}</span>}
          {product.gallery?.length > 0 && (
            <span style={{ position:"absolute", bottom:5, left:5, display:"inline-flex", alignItems:"center", gap:3, background:"rgba(0,0,0,.6)", color:"#fff", fontSize:10, fontWeight:600, padding:"2px 6px", borderRadius:999 }}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
              {productPhotos(product).length}
            </span>
          )}
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ display:"flex", alignItems:"flex-start", gap:8, marginBottom:8 }}>
            <div style={{ flex:1, minWidth:0, fontSize:15, fontWeight:700, color:"#fff" }}>
              {product.name}{isDeactivated(product) && <DeactivatedChip small />}
            </div>
            <ProductActionsButton product={product} products={allProducts} style={{ flexShrink:0 }} />
          </div>
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            {sizes.map(sz => {
              const n = qty[sz] || 0;
              return (
                <div key={sz} style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <div style={{ minWidth:42, padding:"3px 8px", borderRadius:7, background:"rgba(60,110,255,.1)", border:"1px solid rgba(60,110,255,.25)", color:BLUE_L, fontSize:12, fontWeight:700, textAlign:"center" }}><SizeTag size={sz} item={product} /></div>
                  <button onClick={() => bump(sz, -1)} disabled={n === 0}
                    style={{ width:28, height:28, borderRadius:7, border:"1px solid rgba(255,255,255,.12)", background: n === 0 ? "rgba(255,255,255,.02)" : "rgba(60,110,255,.08)", color: n === 0 ? "rgba(255,255,255,.25)" : BLUE_L, fontSize:16, fontWeight:700, cursor: n === 0 ? "not-allowed" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>
                    −
                  </button>
                  <div style={{ minWidth:24, textAlign:"center", fontSize:14, fontWeight:700, color: n > 0 ? "#fff" : "rgba(255,255,255,.4)" }}>{n}</div>
                  <button onClick={() => bump(sz, 1)}
                    style={{ width:28, height:28, borderRadius:7, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.12)", color:BLUE_L, fontSize:16, fontWeight:700, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", lineHeight:1 }}>
                    +
                  </button>
                </div>
              );
            })}
            {sizes.length === 0 && (
              <div style={{ color:"rgba(255,255,255,.4)", fontSize:12, fontStyle:"italic" }}>No sizes set up for this product yet.</div>
            )}
          </div>
        </div>
      </div>
      <div style={{ padding:"10px 13px 12px" }}>
        <button onClick={handleAdd} disabled={total === 0}
          style={{ width:"100%", padding:"9px 12px", borderRadius:10, fontSize:13, fontWeight:700, cursor: total === 0 ? "not-allowed" : "pointer",
                   background: total === 0 ? "rgba(255,255,255,.03)" : "rgba(0,150,70,.2)",
                   border: total === 0 ? "1px solid rgba(255,255,255,.06)" : "1px solid rgba(0,180,80,.4)",
                   color: total === 0 ? "rgba(255,255,255,.3)" : "#4ADE80",
                   display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          {total === 0 ? "Add quantities to add" : `Add ${total} item${total !== 1 ? "s" : ""} to cart`}
        </button>
      </div>
    </div>
  );
}

// ── REFILL TRACKING CARD ──────────────────────────────────────────────────────
// Read-only status view for the requesting shop. After a store places a CR
// (Clothing Refill) request the staff were "blind" — the confirmation banner is
// transient and gone on reload, and all live status lived on the warehouse side.
// This card reads the SAME /orders the warehouse resolves (customerName ===
// "Shop Refill", scoped to this shop) and surfaces each line's status so staff can
// see what's ready, what's still pending, and what the warehouse couldn't fill.
//   clothingRefillStatus:  null → Pending  ·  "available" → Ready  ·  "outOfStock" → Out of stock
const REFILL_STATUS = {
  pending: { label: "Pending",      fg: "#F5C451", bg: "rgba(245,196,81,.12)",  bd: "rgba(245,196,81,.35)" },
  ready:   { label: "Ready",        fg: "#4ADE80", bg: "rgba(74,222,128,.12)",  bd: "rgba(74,222,128,.4)"  },
  oos:     { label: "Rejected",     fg: "#FF8B8B", bg: "rgba(255,90,90,.12)",   bd: "rgba(255,90,90,.4)"   },
};
const refillStatusOf = (o) => {
  const st = o.clothingRefillStatus;
  return st === "available" ? "ready" : (st === "rejected" || st === "outOfStock") ? "oos" : "pending";
};

// One collapsible card per product (Marathon Glass, matching Source/Clothing-Sold):
// photo (tap → shared lightbox) + name + status-count chips; expand for per-size
// status rows. Waiting-on (pending) sizes first.
function RefillTrackingProductCard({ group, onViewPhoto }) {
  // Auto-open while the shop has pending lines; a manual toggle overrides until
  // the pending state CHANGES (new request / resolution), which resets the
  // override so fresh activity is never hidden behind a stale collapse.
  const [userOpen, setUserOpen] = useState(null);
  const hasPending = group.counts.pending > 0;
  useEffect(() => { setUserOpen(null); }, [hasPending]);
  const open = userOpen ?? hasPending;
  const setOpen = (fn) => setUserOpen(prev => fn(prev ?? hasPending));
  const hasPhotos = onViewPhoto && group.photos.length > 0;

  // Combine identical (size, status) lines — a shop that re-requested the same
  // size across days shows as ONE chip with the summed qty — then lay them out
  // sideways (wrap) instead of a long vertical run. Pending first, then ready,
  // then rejected.
  const combined = useMemo(() => {
    const map = new Map();
    for (const r of group.lines) {
      const key = `${r.size}__${r.status}`;
      if (!map.has(key)) map.set(key, { key, size: r.size, status: r.status, qty: 0, sent: 0, sentUnknown: false });
      const c = map.get(key);
      c.qty += r.qty;
      if (r.status === "ready") { if (r.sentQty == null) c.sentUnknown = true; else c.sent += r.sentQty; }
    }
    const rank = { pending: 0, ready: 1, oos: 2 };
    // Within a status, sizes read in run order (S, M, L… / footwear numeric),
    // never in request-arrival or lexical order — same rule as the hub queues.
    return [...map.values()].sort((a, b) =>
      (rank[a.status] - rank[b.status]) || (hubSizeRankOf(a.size) - hubSizeRankOf(b.size)));
  }, [group.lines]);
  return (
    <div style={{ background:CARD, border:"1px solid rgba(60,110,255,.45)", borderRadius:RADIUS, boxShadow:"0 0 10px rgba(60,110,255,.12)", overflow:"hidden" }}>
      <div style={{ display:"flex", alignItems:"center", gap:11, padding:11 }}>
        <div onClick={hasPhotos ? (e) => { e.stopPropagation(); onViewPhoto(group.photos); } : undefined}
             title={hasPhotos ? "Tap to enlarge" : undefined}
             style={{ position:"relative", flexShrink:0, cursor: hasPhotos ? "zoom-in" : "default", borderRadius:10 }}>
          <ProductPhoto productId={group.productId} url={group.photoUrl} photo={group.photo} size={48} radius={10}/>
          {hasPhotos && (
            <div style={{ position:"absolute", right:-4, bottom:-4, width:18, height:18, borderRadius:9, background:"rgba(4,5,10,.9)", border:"1px solid rgba(60,110,255,.5)", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="var(--id-spark)" strokeWidth="2.5" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            </div>
          )}
        </div>
        <div onClick={() => setOpen(o => !o)} style={{ flex:1, minWidth:0, cursor:"pointer" }}>
          <div style={{ fontSize:14, fontWeight:700, color:"#fff", whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{group.name}</div>
          <div style={{ display:"flex", gap:5, marginTop:5, flexWrap:"wrap" }}>
            {(["pending","ready","oos"]).filter(k => group.counts[k] > 0).map(k => (
              <span key={k} style={{ fontSize:10.5, fontWeight:700, color:REFILL_STATUS[k].fg, background:REFILL_STATUS[k].bg, border:`1px solid ${REFILL_STATUS[k].bd}`, borderRadius:999, padding:"2px 8px" }}>
                {group.counts[k]} {REFILL_STATUS[k].label}
              </span>
            ))}
          </div>
        </div>
        <span onClick={() => setOpen(o => !o)} style={{ color:"#4A7FFF", transform: open ? "rotate(90deg)" : "none", transition:"transform .15s", fontSize:14, cursor:"pointer", padding:"0 4px" }}>▸</span>
      </div>
      {open && (
        <div style={{ padding:"2px 11px 10px", display:"flex", flexWrap:"wrap", gap:6, borderTop:"1px solid rgba(255,255,255,.06)" }}>
          {combined.map(c => {
            const s = REFILL_STATUS[c.status];
            const qtyText = c.status === "ready"
              ? (c.sentUnknown || c.sent >= c.qty ? `✓${c.qty}` : `✓${c.sent}/${c.qty}`)
              : c.status === "oos" ? `✕${c.qty}` : `×${c.qty}`;
            return (
              <span key={c.key} title={s.label}
                    style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:12, fontWeight:700, color:s.fg, background:s.bg, border:`1px solid ${s.bd}`, borderRadius:8, padding:"4px 9px" }}>
                <SizeTag size={c.size} item={group} /><span style={{ fontSize:10.5 }}>{qtyText}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RefillTrackingCard({ orders = [], shop, registry, products = [], onViewPhoto, showEmpty = false }) {
  const groups = useMemo(() => {
    const rank = { pending: 0, oos: 1, ready: 2 };
    const byProduct = new Map();
    (orders || [])
      .filter(o => o && o.customerName === "Shop Refill" && o.destShop === shop)
      .forEach(o => {
        const status = refillStatusOf(o);
        const ts = (status === "ready" ? o.clothingRefilledAt : status === "oos" ? o.clothingOutOfStockAt : o.createdAt) || o.createdAt;
        if (!byProduct.has(o.productId)) {
          const product = (products || []).find(p => p.id === o.productId);
          byProduct.set(o.productId, {
            productId: o.productId, name: o.productName,
            photoUrl: o.productPhotoUrl, photo: o.productPhoto,
            photos: product ? productPhotos(product) : (o.productPhotoUrl ? [o.productPhotoUrl] : []),
            lines: [], counts: { pending: 0, ready: 0, oos: 0 }, latestTs: ts,
          });
        }
        const g = byProduct.get(o.productId);
        g.lines.push({ id: o.id, size: o.size, qty: o.qty || 1, sentQty: o.clothingRefilledQty ?? null, status, ts });
        g.counts[status]++;
        if (String(ts) > String(g.latestTs)) g.latestTs = ts;
      });
    const list = [...byProduct.values()];
    list.forEach(g => g.lines.sort((a, b) => (rank[a.status] - rank[b.status]) || String(b.ts).localeCompare(String(a.ts))));
    // Products with pending lines first (what the shop is waiting on), then recent.
    list.sort((a, b) => (Number(b.counts.pending > 0) - Number(a.counts.pending > 0)) || String(b.latestTs).localeCompare(String(a.latestTs)));
    return list.slice(0, 30);
  }, [orders, shop, products]);
  // THE ORDER IS FROZEN WHILE THE PAGE IS OPEN (Junid, 6 Dec 2026): a line turning Ready no longer re-sorts the
  // cards under his finger. A product that newly appears waits behind the floating "N new, tap to show" bar
  // when it would land above the cards shown; one that drops off stays, greyed, until then.
  const tracked = useStableList(groups, { getKey: (g) => g.productId, resetKey: shop });

  if (groups.length === 0 && tracked.rows.length === 0) {
    if (!showEmpty) return null;
    return (
      <div style={{ textAlign:"center", padding:"3rem 1rem" }}>
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#4A7FFF" strokeOpacity="0.4" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4l-4 4-4-4M3 7l5-3h8l5 3M3 7v13a1 1 0 001 1h16a1 1 0 001-1V7M3 7l4 4M21 7l-4 4"/></svg>
        <div style={{ fontSize:"0.95rem", marginTop:"0.75rem", color:"rgba(255,255,255,.55)" }}>No refill requests yet.</div>
        <div style={{ fontSize:"0.8rem", color:"#333", marginTop:"0.4rem" }}>Placed refills will show their live status here.</div>
      </div>
    );
  }

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
      {/* Refresh: the cards as they are now (greyed ones go, waiting ones join). The bar floats at the bottom. */}
      <div style={{ display:"flex", justifyContent:"flex-end" }}>
        <button onClick={tracked.refresh} style={{ minHeight:36, padding:"0 14px", borderRadius:999, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.1)", color:"#9CB8FF", fontWeight:700, fontSize:12, cursor:"pointer" }}>Refresh</button>
      </div>
      <NewRowsBar count={tracked.newCount} onShow={tracked.showNew} />
      {tracked.rows.map(({ item: g, ...row }) => (
        <StableRow key={g.productId} row={row} goneText="No longer listed">
          <RefillTrackingProductCard group={g} onViewPhoto={onViewPhoto} />
        </StableRow>
      ))}
    </div>
  );
}

// Full-screen TRACKING PAGE (shop side) — reached via the "Track requests" button
// in the CR tab, not inlined there. Header + back, then the per-product status
// cards. Sits under the GalleryLightbox (z 2000) so photo taps still enlarge.
function RefillTrackingPage({ orders, shop, registry, products, onViewPhoto, onClose }) {
  return (
    <div style={{ position:"fixed", inset:0, zIndex:1500, background:BG, overflowY:"auto", fontFamily:FONT, paddingTop:"env(safe-area-inset-top, 0px)", paddingBottom:"env(safe-area-inset-bottom, 0px)" }}><SheetBack onClose={onClose} />
      <div style={{ position:"sticky", top:"env(safe-area-inset-top, 0px)", zIndex:1, background:"rgba(0,0,0,.85)", borderBottom:"1px solid rgba(60,110,255,.2)", display:"flex", alignItems:"center", gap:10, padding:"14px 14px" }}>
        <button onClick={onClose} aria-label="Back"
                style={{ width:34, height:34, borderRadius:10, border:"1px solid rgba(60,110,255,.35)", background:"rgba(60,110,255,.1)", color:"#9CB8FF", fontSize:16, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
          ←
        </button>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:14, fontWeight:800, color:"#fff", letterSpacing:".02em" }}>Refill tracking</div>
          <div style={{ fontSize:10.5, color:"rgba(255,255,255,.45)" }}>{labelFor(shop, registry)} · live status &amp; availability</div>
        </div>
      </div>
      <div style={{ padding:"12px 13px 40px" }}>
        <RefillTrackingCard orders={orders} shop={shop} registry={registry} products={products} onViewPhoto={onViewPhoto} showEmpty />
      </div>
    </div>
  );
}

// ─── ASSISTANT · DESKTOP WORKSPACE ────────────────────────────────────────────
// Full-screen laptop layout (AI Studio shell): sidebar (shop + flow) · sneaker
// catalog (search · brand-from-data · sort · hover quick-add) · live order drawer
// · quick-view stage. Rendered by AssistantView only when NOT narrow; phone/iPad
// keep the existing tap→sheet flow. Reuses AssistantView's cart + checkout via
// props (onQuickAdd/onRemoveOne/onCheckout); clothing is CR-only, so the catalog
// is sneakers only. Committed dark — the POS's world.
// AD_PAGE, sneakerBlockNoteText and the cart grouping live in
// components/assistant/assistantOrderModel.js (shared with the sneaker wall).

// S70: a size whose stock has not loaded yet — dimmed and pulsing, never ✕.
const SIZE_LOADING_STYLE = { opacity: 0.45, cursor: "progress", animation: "mcSizeLoading 1.1s ease-in-out infinite" };
const SIZE_LOADING_NOTE_STYLE = { color: "rgba(255,255,255,.6)", fontSize: "0.8rem", fontWeight: 600, marginBottom: "0.5rem" };
if (typeof document !== "undefined" && !document.getElementById("mc-size-loading-kf")) {
  const st = document.createElement("style");
  st.id = "mc-size-loading-kf";
  st.textContent = "@keyframes mcSizeLoading{0%,100%{opacity:.35}50%{opacity:.7}}";
  document.head.appendChild(st);
}

// Exported for orderViewRestore.render.test.jsx only.
export function AssistantDesktop({ products, searchResults, effectiveShop, availableShops, onSelectShop, confirmShopLocally = true, shopRegistry,
                            search, setSearch, onLabelFind, cart, onQuickAdd, onRemoveOne, onAddDisplayPartner,
                            onViewPhoto, onSwitchView, userEmail, mode, setMode,
                            customerName, setCustomerName, customerPhone, setCustomerPhone,
                            marketingOptIn, setMarketingOptIn, submitting, onPlaceOrder, submitRefusal = "",
                            customerIndex, onPickCustomer,
                            onAddClothing, onPlaceRefill, onOpenTracking, trackingPending, onAgedDisplay = null, displaySoldToday = null, splitUi = null,
                            hubQty, servingHubLabel, clothingHubLabelOf = null, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, sneakerLoading = null,
                            onQuickViewProduct = null,
                            alternativesFor, otherDivision = null, onAlternativesShown, onAlternativePicked,
                            unavailableIds = null, unavailableHintFor = null,
                            deadForOrder = isDeactivated, sizeOnHand = null, hubLabelForSize = null,
                            brand: brandProp, setBrand: setBrandProp, wallPreview = false }) {
  const flow = mode === "cr" ? "refill" : "order";   // the two workspace flows
  // The hub a clothing note names: the product's own back-stock hub when the
  // caller can say (a shop with a category flipped to a second hub), else the
  // serving hub's label — which is all Marathon PE / Trophy ever get.
  const hubLabelFor = (pid) => (clothingHubLabelOf ? clothingHubLabelOf(pid) : servingHubLabel);
  // Clothing customer mode: same "order" flow as sneakers, but browsing the
  // clothing catalog with live per-size availability at the serving CR hub
  // (hubQty/servingHubLabel from AssistantView) greying out zero-stock sizes.
  const clothingOrder = mode === "clothing";
  // The sneaker wall (a trial view of today's app): only with its preview on (?view=wall, or the switch in the
  // account menu that Junid and MC see). Everyone else gets the grid.
  const wall = wallPreview && mode === "sneaker";
  const previewToggle = canTogglePreview(userEmail);
  const wallManifest = useWallManifest(wall);   // off the wall: no fetch, no timer
  // The classic grid's size gate (quickAddSizeState), memoised.
  const sizeGate = useMemo(
    () => ({ clothingOrder, hubQty, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, deadForOrder, hubLabelFor, sneakerLoading }),
    // hubLabelFor is derived from the last two.
    [clothingOrder, hubQty, sneakerOut, sneakerOutWhy, sneakerDisplayInfo, deadForOrder, clothingHubLabelOf, servingHubLabel, sneakerLoading]);
  // Cart units of a clothing product+size — mirrors AssistantView's helper so
  // the quick-view can explain adds blocked by cart-vs-hub availability.
  const clothingInCart = (pid, size) =>
    (cart || []).filter(l => l.productType === "clothing" && l.product?.id === pid && l.size === size).length;
  // The brand filter is AssistantView's (shared with the phone strip); a
  // standalone mount (tests, the dev harness) keeps its own.
  const [ownBrand, setOwnBrand] = useKept("AssistantDesktop.ownBrand", "All");
  const brand = brandProp ?? ownBrand;
  const setBrand = setBrandProp ?? setOwnBrand;
  const [sort, setSort]   = useKept("AssistantDesktop.sort", "feat");
  const [qv, setQv]       = useState(null);   // quick-view product
  // S115: tell the owner which product's size sheet is open so it can read that
  // product's reservations (and no other).
  useEffect(() => { onQuickViewProduct?.(qv || null); return () => onQuickViewProduct?.(null); }, [qv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // The quick view holds the product as it was when opened. Its PRICE is read
  // from the current catalogue, so a price that lands while it is open (the
  // change feed, or the one-row recheck) shows at once. If the product has
  // left the catalogue, the opened copy stands. docs/ASSISTANT-NO-PRICE-SET.md
  // `qvLive` is that current record, and it is also what an order add from the
  // quick view hands on, so the order line carries the price on screen.
  const qvLive = useMemo(() => {
    if (!qv) return null;
    return (products || []).find((x) => x && x.id === qv.id) || qv;
  }, [qv, products]);
  const qvPrice = qvLive ? retailPriceOf(qvLive) : null;
  const [qvSize, setQvSize] = useState(null);
  const [qvQty, setQvQty] = useState(1);
  const [qvDP, setQvDP]   = useState(false);  // request Display Partner (sneakers)
  const [coOpen, setCoOpen] = useState(false); // desktop checkout modal
  // THE SKY LAYOUT (design/assistant-desktop.png): the sidebar and the
  // right-hand drawer became the nav pill. One of these is open at a time —
  // the Order panel ("orders"), the store list ("stores"), the filter popover
  // (Sneakers/Clothing + sort), the account popover, or the rest of the brands.
  const [panel, setPanel] = useState(null);
  const togglePanel = (k) => setPanel((p) => (p === k ? null : k));
  const closePanel = useCallback(() => setPanel(null), []);
  // Popover anchors (the popovers render in a portal at <body>: SkyPopover).
  const storesRef = useRef(null), meRef = useRef(null), filterRef = useRef(null);
  // A stock-guard refusal always lands on an OPEN panel. The destination-
  // confirm path closes it before the guard runs (placeOrders returns
  // undefined to the button, then the modal re-invokes it), so the refusal
  // reopens it rather than being set on a panel nobody can see.
  useEffect(() => { if (submitRefusal) setCoOpen(true); }, [submitRefusal]);
  const [nameDD, setNameDD] = useState(false);
  const [phoneDD, setPhoneDD] = useState(false);
  const [pendingShop, setPendingShop] = useState(null); // shop-switch confirm
  // ONE confirmation per switch: an account with a home shop gets the app-wide
  // full-screen modal (onSelectShop opens it), so this screen's own confirm is
  // only for accounts with no home shop.
  const pickShop = (id) => { if (!id || id === effectiveShop) return; if (confirmShopLocally) setPendingShop(id); else onSelectShop(id); };
  const searchRef = useRef(null);

  // Catalog by MODE — the mode/hub-filtered candidate set, computed ONCE by
  // AssistantView and passed in as `catalog`. It used to be re-derived here from
  // the raw product list, which (a) skipped AssistantView's hub filter and (b)
  // re-filtered the whole ~3.9k catalog on every keystroke, twice per render.
  const catalog = products || [];

  // Brand options FROM the data (product.brand), counted, most-stocked first;
  // unbranded/code-only (brand == null) collapse into "Other". Products whose
  // brand was NOT recognised (brandFlag) get their own "Needs brand" entry —
  // the list someone works through to set the missing brands. The first few
  // are logo chips; the rest live behind the "…" chip.
  const brandOpts = useMemo(() => brandOptions(catalog), [catalog]);
  // Every brand is its own chip in ONE row that slides sideways (Junid, 6 Nov:
  // no "…" chip, no popover).
  const chipBrands = brandOpts.slice(1);

  // SEARCH RESULTS come from AssistantView's `searchResults` — the ONE search
  // implementation, shared with the phone layout: barcode + SKU + per-size code
  // matching (a scan jumps straight to the product) then Fuse fuzzy name/category
  // matching. The desktop grid used to do its own `p.name.includes(query)`, which
  // is why SCANNING A BARCODE FOUND NOTHING here while it worked on the phone.
  // Everything below is just the workspace's own brand filter + sort on top.
  const shown = useMemo(() => {
    const results = searchResults || catalog;   // defensive: never render undefined
    let list = filterByBrand(results, brand);
    if (sort === "ph") list = [...list].sort((a, b) => (retailPriceOf(b) || 0) - (retailPriceOf(a) || 0));
    else if (sort === "pl") list = [...list].sort((a, b) => (retailPriceOf(a) || 0) - (retailPriceOf(b) || 0));
    else if (sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    // UNAVAILABLE LAST (Junid, 27 Nov 2026), after the chosen sort so each
    // group keeps it. Same Set as the card badge; the wall shares this list.
    // S104: with a price in the second bar the order is nearest price first, kept as is.
    return splitUi?.priceOrder && sort === "feat" ? list : unavailableLast(list, unavailableIds);
  }, [searchResults, catalog, brand, sort, unavailableIds, splitUi?.priceOrder]);

  // Switching store or Sneakers / Clothing recomputes the options: the brand
  // stays chosen while it is still one of them, else back to All.
  useEffect(() => {
    const next = reconcileBrand(brand, brandOpts);
    if (next !== brand) setBrand(next);
  }, [brandOpts]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cart grouping, the running total and the render cap
  // (components/assistant/assistantOrderModel.js).
  const { grouped, groupedRefill, units, refillUnits, total, visible, showMore } =
    useAssistantOrderModel({ cart, shown, resetKeys: [searchResults, brand, sort, mode] });

  useEffect(() => {
    const h = e => {
      if (e.key === "/" && document.activeElement !== searchRef.current) { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "Escape") { setQv(null); setPanel(null); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const [qvRefill, setQvRefill] = useState({});   // { size: qty } for refill quick-view
  // Quick-view availability note — { size, left } (mirrors the mobile sheet's
  // naNote; live via hubQty/cart every render).
  const [qvNa, setQvNa] = useState(null);
  const [qvFrom, setQvFrom] = useState(null);   // the wall: the shoe an alternative was picked from
  useEffect(() => { if (!qv) setQvFrom(null); }, [qv]);
  const openQv = (p) => {
    setQvFrom(null);
    setQv(p); setQvSize(null); setQvQty(1); setQvDP(false); setQvNa(null);
    setQvRefill((Array.isArray(p.sizes) ? p.sizes : []).reduce((m, s) => (m[s] = 0, m), {}));
  };
  // Taking an alternative from the ✕ sheet. The quick-view SWAPS to the chosen
  // shoe rather than closing — the assistant is mid-sentence with a customer,
  // and sending them back to the catalogue to find it again is how the
  // suggestion stops being used. openQv already clears every piece of state
  // that belonged to the previous shoe (the display-pair claim, the partner
  // toggle, the quantity), so the size is set AFTER it.
  const pickQvAlternative = (row, requestedSize) => {
    const pick = alternativeSelection(row, requestedSize);
    if (!pick) return;
    openQv(pick.product);
    if (pick.size) setQvSize(pick.size);
  };
  // The wall has neither sort nor a second search bar: entering it drops both, so neither filters it unseen.
  useEffect(() => { if (wall) { setBrand("All"); setSort("feat"); } }, [wall]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (wall && splitUi && (splitUi.split.open || isSplitActive(splitUi.split))) splitUi.setSplit(emptySplit()); }, [wall, splitUi?.split]);   // eslint-disable-line react-hooks/exhaustive-deps
  // An alternative tapped in the wall popup swaps the popup to that shoe and remembers where it came from. One level.
  const pickWallAlternative = (row, size) => {
    if (!alternativeSelection(row, size)) return;
    const from = { p: qv, size };
    pickQvAlternative(row, size);
    setQvFrom(from);
  };
  const backToQvFrom = () => {
    const f = qvFrom;
    if (!f) return;
    openQv(f.p);
    setQvNa({ size: f.size, left: 0, snk: true });
  };
  // The popup takes focus when it opens, and Tab / Shift-Tab cycle inside it.
  const qvCloseRef = useRef(null);
  useEffect(() => { if (qv) qvCloseRef.current?.focus?.(); }, [qv]);
  const trapQvTab = (e) => {
    if (e.key !== "Tab") return;
    const els = [...e.currentTarget.querySelectorAll('button:not([disabled]),input:not([disabled]),[tabindex]:not([tabindex="-1"])')]
      .filter(el => el.offsetParent !== null);
    if (!els.length) return;
    const first = els[0], last = els[els.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const who = (userEmail || "").split("@")[0] || "assistant";
  const storeName = labelFor(effectiveShop, shopRegistry);
  const cartCount = flow === "refill" ? refillUnits : units;

  return (
    <div className={wall ? "ad-root ad-root--wall" : "ad-root"} data-flow={flow}>
      <style>{AD_SKY_CSS}</style>
      {wall ? (
        <SneakerWall
          availableShops={availableShops} effectiveShop={effectiveShop} shopRegistry={shopRegistry}
          onPickShop={pickShop}
          mode={mode} setMode={setMode} onSwitchView={onSwitchView} userEmail={userEmail}
          // Anyone who arrived by a ?view=wall link can leave it too.
          onLeavePreview={previewToggle || isWallPreviewFromUrl() ? () => setWallPreview(false) : null}
          search={search} setSearch={setSearch} searchRef={searchRef} onLabelFind={onLabelFind}
          shownCount={shown.length} visible={visible} onShowMore={showMore}
          modalOpen={!!qv || coOpen || !!pendingShop} popupOpen={!!qv}
          onQuickAdd={onQuickAdd} onOpenDetails={openQv}
          grouped={grouped} units={units} total={total}
          onRemoveOne={onRemoveOne} onAddDisplayPartner={onAddDisplayPartner}
          onCheckout={() => setCoOpen(true)} />
      ) : (<>

      {/* ── HEADER — nav pill · wordmark · search + account ── */}
      <header className="ad-hd">
        <nav className="ad-navpill sky-glass sky-glass--soft" aria-label="Order screen">
          <button type="button" className="ad-navi" aria-current={panel !== "orders" && panel !== "stores"} onClick={() => setPanel(null)}>
            <IconBox /> Products
          </button>
          <button type="button" className="ad-navi" aria-current={panel === "orders"} onClick={() => togglePanel("orders")} data-testid="nav-orders">
            <IconBag /> Orders{cartCount > 0 && <span className="ad-navn" data-testid="nav-orders-count">{cartCount}</span>}
          </button>
          <button type="button" ref={storesRef} className="ad-navi" aria-current={panel === "stores"} aria-expanded={panel === "stores"} onClick={() => togglePanel("stores")} data-testid="nav-stores">
            <IconLayers /> Stores
          </button>
        </nav>
        <SkyPopover anchorRef={storesRef} open={panel === "stores"} onClose={closePanel} label="Order for" width={240}>
          <div className="sky-pop__lab">Order for</div>
          {(availableShops || []).map(s => (
            <button key={s.id} type="button" role="menuitemradio" className="sky-pop__i" aria-checked={effectiveShop === s.id}
                    onClick={() => { setPanel(null); pickShop(s.id); }}>
              {labelFor(s.id, shopRegistry)}
            </button>
          ))}
        </SkyPopover>
        <div className="ad-hc">
          <button type="button" className="ad-logo" onClick={onSwitchView} aria-label="Marathon Club — switch view" title="Switch view">
            <SkyLogo />
          </button>
          {/* THE STORE PILL (compact top band, Junid 5 Nov) — the store every
              order goes to, under the wordmark. A different store still goes
              through the red switch-confirm (setPendingShop), exactly as the
              Stores tab's list does; the two share one panel slot, so only
              one store list is ever open. */}

        </div>
        <div className="ad-hr" data-contrast-exempt="">
          {/* ONE small picker beside the account (Junid, 6 Nov): store · product
              type, in place of the two big pills and the search round. A
              different store still goes through the red switch-confirm. */}
          <SkyStorePill value={effectiveShop} stores={availableShops || []} labelOf={(id) => labelFor(id, shopRegistry)}
                        onPick={pickShop}
                        open={panel === "storepill"} onOpenChange={(v) => setPanel(v ? "storepill" : null)}
                        mode={mode === "clothing" ? "clothing" : "sneaker"}
                        modes={[["sneaker", "Sneakers"], ["clothing", "Clothing"]]} onMode={(v) => setMode(v)}
                        className="ad-storepill ad-pill--store" testId="store-tag" />
          <SkyRound label="Account" className="ad-round ad-me" buttonRef={meRef} onClick={() => togglePanel("me")}>{who[0].toUpperCase()}</SkyRound>
          <SkyPopover anchorRef={meRef} open={panel === "me"} onClose={closePanel} align="end" width={320} label="Account">
            <div className="sky-pop__who">{who}</div>
            <div className="sky-pop__sub">Store assistant · {storeName}</div>
            {/* Identity only — the ONE logout lives in the home page's account
                sheet; Switch view goes there. */}
            <div className="sky-pop__lab sky-pop__lab--gap">Look</div>
            <LookSwitch />
            <button type="button" className="sky-pop__i" onClick={onSwitchView}>Switch view</button>
            {previewToggle && <button type="button" className="sky-pop__i" data-testid="preview-toggle" onClick={() => setWallPreview(true)}>Preview the sneaker wall</button>}
          </SkyPopover>
        </div>
      </header>

      <main className="ad-main">
        {/* No Sneakers / Clothing toggle on the page (Junid 5 Nov): the
            product type is chosen in the store pill under the wordmark. */}
        <div className="ad-searchwrap">
          {/* Filter and the label scan sit INSIDE the pill, behind one divider
              (assistant-desktop.png). */}
          <SkySearch large value={search} onChange={setSearch} inputRef={searchRef}
                     placeholder={clothingOrder ? "Search clothing..." : "Search products..."}
                     actions={[
                       // S104/S105: the size and price bar's button; while it is offered the
                       // camera lives at the right end of that bar, as in today's app.
                       ...(splitUi && flow !== "refill" ? [{ icon: "split", label: splitUi.split.open ? "Hide the brand, size and price search" : "Show the brand, size and price search",
                         onClick: () => splitUi.setSplit(toggledSplit(splitUi.split)), pressed: splitUi.split.open, testId: "filter-button" }] : []),
                       ...(onLabelFind ? [{ icon: "camera", label: "Find by the tongue label", onClick: onLabelFind }] : []),
                       { icon: "filter", label: "Filter and sort", onClick: () => togglePanel("filter"), ref: filterRef, expanded: panel === "filter" },
                     ]} />
          <SkyPopover anchorRef={filterRef} open={panel === "filter"} onClose={closePanel} align="end" width={270} role="dialog" label="Filter and sort">
            <div className="sky-pop__lab">Sort</div>
            {[["feat", "Featured"], ["ph", "Price · high"], ["pl", "Price · low"], ["az", "Name · A–Z"]].map(([v, l]) => (
              <button key={v} type="button" className="sky-pop__i" aria-checked={sort === v} role="menuitemradio" onClick={() => setSort(v)}>{l}</button>
            ))}
          </SkyPopover>
          {splitUi && flow !== "refill" && <SplitBar split={splitUi.split} setSplit={splitUi.setSplit} onLabelFind={onLabelFind} variant="desktop" style={{ marginTop: 8 }} />}
          <DisplaySellCounter sold={displaySoldToday} style={{ margin: "8px auto 0" }} />
        </div>

        {/* BRAND CHIPS — logos, "All" first, every brand in its own light box;
            the row slides left (trackpad, drag, or the mouse wheel). */}
        <div className="sky-chips ad-chips" role="group" aria-label="Brand" data-contrast-exempt=""
             onWheel={(e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.currentTarget.scrollWidth > e.currentTarget.clientWidth) e.currentTarget.scrollLeft += e.deltaY; }}>
          <button type="button" className="sky-chip sky-glass" aria-pressed={brand === "All"} onClick={() => setBrand("All")}>All</button>
          {chipBrands.map(([b, n]) => (
            <button key={b} type="button" className="sky-chip sky-glass" aria-pressed={brand === b}
                    title={`${b} (${n})`} aria-label={`${b} (${n})`} onClick={() => setBrand(brand === b ? "All" : b)}>
              <BrandMark brand={b} />
            </button>
          ))}
        </div>

        {flow === "refill" && (
          <button className="ad-trackbar sky-glass sky-glass--soft" onClick={onOpenTracking}>
            <span style={{ flex: 1, textAlign: "left" }}>Track requests</span>
            {trackingPending > 0 && <span className="ad-trackn">{trackingPending} pending</span>}
            <span aria-hidden="true">→</span>
          </button>
        )}

        {/* Only the sneakers scroll (Junid, 6 Nov): the wordmark, pills,
            search and brand row stay put above this. */}
        {/* Not in the refill flow: there a bar stands where the strip would be, and it must stay whole. */}
        {flow !== "refill" && <TopFade className="ad-fade" />}
        <div className="ad-scroll" data-testid="ad-scroll">
        {shown.length === 0 ? (
          <div className="ad-none sky-glass sky-glass--soft">{flow === "refill" ? "No clothing products yet." : splitUi?.loading ? "Checking stock…" : "No products match."}</div>
        ) : (
          <div className="ad-grid">
            {visible.map(p => {
              const price = retailPriceOf(p);   // docs/ASSISTANT-NO-PRICE-SET.md
              const priced = price !== null;
              const szs = sizesOf(p);
              return (
                <article key={p.id} className="sky-card sky-glass ad-card" tabIndex={0}
                         onClick={() => openQv(p)} onKeyDown={e => { if (e.key === "Enter" && e.target === e.currentTarget) openQv(p); }}>
                  {/* Cut-out on the podium when tools/cutouts has made one;
                      otherwise the product's small photo (CardPhoto) in a
                      white frame; the popup and the viewer open the full one. */}
                  <ProductStage p={p} height="var(--ad-stage)" emoji={p.photo || "👟"} />
                  {/* No magnifier on the cards (Junid, 25 Dec 2026): the photos open from the photo inside the popup. */}
                  {/* No three-dot on the cards (Junid, 6 Nov): deactivate /
                      reactivate / merge live in the product popup's header. */}
                  {/* Every size out at this shop's own hub — Pine and Concrete
                      only (#878 on main; empty for Marathon PE and Trophy). The
                      card still opens: the sizes inside say why. */}
                  {splitUi?.lastPairIds?.has(p.id) && <DisplayOnlyBadge style={{ top: 8, left: 8 }} />}
                  {unavailableIds?.has(p.id) && <span className="sky-unavail" data-testid="card-unavailable">UNAVAILABLE</span>}
                  <div className="ad-body">
                    <div className="sky-name ad-name" data-contrast-exempt>{p.name}
                      {isDeactivated(p) && <span className="ad-deact">DEACTIVATED</span>}
                    </div>
                    {priced ? <span className="sky-price ad-price" data-contrast-exempt>{fmtR(price)}</span> : <span className="ad-price no" data-contrast-exempt>No price set</span>}
                  </div>
                  {/* Order flow: hover reveals per-size quick-add. Refill flow:
                      multi-size qty is set in the quick-view (tap the card). */}
                  {flow === "order" ? (
                    <div className="ad-quick" aria-label={`${szs.length} size${szs.length !== 1 ? "s" : ""}`}><div>
                      <div className="ad-qlab">Add a size</div>
                      <div className="ad-szrow">
                        {szs.map(sz => {
                          // The one quick-add size gate (assistantOrderModel):
                          // clothing greys a zero-at-hub size; sneakers (Hub 1
                          // and Hub 2) take the shared resolver's ✕, composed
                          // with the deactivation rule (#445). THE GLYPH IS
                          // INFORMATIONAL AND NOTHING ELSE. THE THIRD
                          // SIZE-CHIP SURFACE: an out sneaker chip stays
                          // tappable and opens the quick-view's note with the
                          // alternatives already up (#456's route).
                          const { out, tappable: snkTappable, dInfo, title, loading: szLoading } = quickAddSizeState(p, sz, sizeGate);
                          return (
                            <button key={sz} className="ad-sz" disabled={out && !snkTappable}
                              // No tooltip on a no-stock pill (Junid,
                              // 2026-10-20): the strike-through says it,
                              // and a tap on a sneaker opens the reason.
                              title={out ? undefined : title}
                              // Struck through again since 2026-10-20
                              // (sizeChipTheme's header). And the same
                              // FOUR-AXIS container difference the
                              // other two surfaces use — opacity alone left
                              // this tile reading as an ordinary blue chip
                              // at 32%, a fifth of a signal (CodeRabbit).
                              style={out ? { ...hoverGridSizeChipStyle({ out: true, tappable: snkTappable }), ...(dInfo ? { position:"relative" } : null) }
                                : szLoading ? SIZE_LOADING_STYLE
                                : dInfo ? { position:"relative" } : undefined}
                              data-out={out ? "1" : undefined}
                              aria-busy={szLoading || undefined}
                              onClick={e => {
                                e.stopPropagation();
                                if (szLoading) return;   // S70: stock still loading
                                // The unavailable tap OPENS the quick-view's
                                // note. It still selects nothing and still
                                // cannot raise a request — openQv clears
                                // qvSize, and the note is raised through the
                                // same qvNa the quick-view's own out-tap uses.
                                if (snkTappable && dInfo && onAgedDisplay?.(p, sz, () => { openQv(p); setQvNa({ size: sz, left: 0, snk: true }); })) return;   // S95: out size with the sign
                                if (snkTappable) { openQv(p); setQvNa({ size: sz, left: 0, snk: true }); return; }
                                if (out) return;
                                // quickAdd returns 0 when the cart already
                                // holds everything the hub has — no ✓ flash
                                // for an add that didn't happen.
                                if (!onQuickAdd(p, sz, 1)) return;
                                // Class-only flash for EVERY tile: the old
                                // textContent swap destroyed any child
                                // span (glyph, ✕) that mounted during the
                                // 430 ms window — React never repaints a
                                // manually-mutated node. .flash's solid
                                // fill is the feedback.
                                const b = e.currentTarget;
                                b.classList.add("flash");
                                setTimeout(() => b.classList.remove("flash"), 430);
                              }}>{kidsBothLabel(sz, p) ?? (sz === "Free Size" ? "OS" : sz)}{dInfo ? <span aria-hidden="true" style={{ position:"absolute", top:0, right:1, lineHeight:1 }}><svg width="7" height="7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg></span> : null}</button>
                          );
                        })}
                      </div>
                    </div></div>
                  ) : (
                    <div className="ad-hint2">Set quantities →</div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {visible.length < shown.length && (
          <button className="ad-more sky-glass sky-glass--soft" onClick={showMore}>
            Show {Math.min(AD_PAGE, shown.length - visible.length)} more
            <span className="ad-more-n">{shown.length - visible.length} left</span>
          </button>
        )}
        </div>
      </main>

      {/* ORDER PANEL — the order cart (→ checkout) or the refill cart (→ place
          refill request). Opened from "Orders" or the bottom bar. */}
      {panel === "orders" && <SheetBack onClose={() => setPanel(null)} can={!submitting} />}
      {panel === "orders" && (
        <aside className="ad-drawer sky-glass" aria-label={flow === "refill" ? "Refill request" : "Order"}>
          <div className="ad-dhead">
            <h2>{flow === "refill" ? "Refill request" : "Order"}</h2>
            <span className="ad-dn">{cartCount}</span>
            <button type="button" className="ad-dx" aria-label="Close order" onClick={() => setPanel(null)}><SkyIconClose width={16} height={16} /></button>
          </div>
          <div className="ad-dbody" key={flow}>
            {flow === "order" ? (
              <OrderLinesPanel grouped={grouped} units={units} onRemoveOne={onRemoveOne} onQuickAdd={onQuickAdd}
                               onAddDisplayPartner={onAddDisplayPartner} onCheckout={() => setCoOpen(true)} />
            ) : (
              <>
                <div className="ad-dlist">
                  {groupedRefill.length === 0 ? (
                    <div className="ad-empty">
                      <div style={{ fontWeight: 600 }}>No refills yet</div>
                      <div style={{ marginTop: 4, fontSize: 11 }}>Open a product and set per-size quantities.</div>
                    </div>
                  ) : groupedRefill.map(g => (
                    <div key={g.key} className="ad-line">
                      <div className="ad-li">{g.product?.photoUrl ? <StudioPhoto product={g.product} style={{ width: "100%", height: "100%", objectFit: "cover" }} fallback={<PrimaryPhoto product={g.product} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />} /> : (g.product?.photo || "👕")}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="ad-ln">{g.product?.name}</div>
                        <div className="ad-lm">Size {formatSize(g.size, g.product)}</div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span style={{ fontSize: 13, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>×{g.qty}</span>
                        <button onClick={() => onRemoveOne(g.product.id, g.size)} aria-label="Remove" style={{ background: "transparent", border: 0, color: "inherit", cursor: "pointer", fontSize: 14 }}>✕</button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="ad-dfoot">
                  <div className="ad-trow"><span>{refillUnits} unit{refillUnits !== 1 ? "s" : ""}</span><span>{groupedRefill.length} line{groupedRefill.length !== 1 ? "s" : ""}</span></div>
                  <button className="ad-place" disabled={!refillUnits || submitting} onClick={() => onPlaceRefill()}>{submitting ? "Placing…" : "Place refill request"}</button>
                </div>
              </>
            )}
          </div>
        </aside>
      )}

      {/* GLASS BOTTOM BAR — the order at a glance whenever it holds anything. */}
      {cartCount > 0 && panel !== "orders" && !qv && !coOpen && (
        <div className="ad-cartbar">
          <SkyBottomBar count={cartCount} onOpen={() => setPanel("orders")} />
        </div>
      )}


      </>)}
      {/* QUICK-VIEW — the product popup */}
      {qv && <SheetBack onClose={() => setQv(null)} />}
      {qv && (
        <div className="ad-stage" onClick={e => { if (e.currentTarget === e.target) setQv(null); }}>
          <div className="ad-sv sky-glass sky-sheen" role="dialog" aria-modal="true" aria-label={qv.name} onKeyDown={trapQvTab} data-testid="product-popup">
            <button className="ad-svclose" ref={qvCloseRef} onClick={() => setQv(null)} aria-label="Close"><SkyIconClose width={16} height={16} /></button>
            {/* Deactivate / reactivate / merge (owner spec 2026-08-31), in the
                popup header. Renders nothing for a non-admin. */}
            <div className="ad-svacts"><ProductActionsButton product={qv} products={products} /></div>
            <div className="ad-svimg" onClick={() => { const ph = wall ? wallPhotoList(qv, productPhotos(qv), wallManifest) : qv.photoUrl ? withStudioFirst(qv, productPhotos(qv)) : []; if (ph.length) onViewPhoto(ph); }} style={{ cursor: qv.photoUrl || (wall && generatedTileSrc(qv, wallManifest)) ? "zoom-in" : "default" }}>
              {wall
                ? <WallPair key={qv.id} p={qv} gen={generatedTileSrc(qv, wallManifest)}
                            // the large view opens on the slide on screen: studio first, or the original first
                            onOpen={(i, genOk) => {
                              const orig = productPhotos(qv);
                              const ph = genOk ? wallPhotoList(qv, orig, wallManifest) : orig;   // a tile that failed to load stays out
                              if (ph.length) onViewPhoto(genOk && i === 1 && ph.length > 1 ? [ph[1], ph[0], ...ph.slice(2)] : ph);
                            }}
                            fallback={<span style={{ fontSize: 110 }}>{qv.photo || "👟"}</span>} />
                : <ProductStage p={qv} height="100%" emoji={qv.photo || "👟"} priority full cutoutHeight="70%" podiumWidth="76%" />}
            </div>
            <div className="ad-svbody">
              <div>
                {wall && qvFrom && <button type="button" className="id-chip id-chip--sm ad-svback" onClick={backToQvFrom}>← back to {qvFrom.p.name}</button>}
                <div className="ad-svname">{qv.name}
                  {isDeactivated(qv) && <span className="ad-deact" style={{ marginLeft: 8 }}>DEACTIVATED</span>}
                </div>
                <div className="ad-svmeta">
                  {qv.styleCode ? <span data-testid="popup-stylecode">{qv.styleCode}</span> : null}
                  {(() => {
                    const hub = clothingOrder ? hubLabelFor(qv.id) : hubLabelForSize?.(qv, qvSize);
                    return hub ? <span data-testid="popup-hub">{hub}</span> : null;
                  })()}
                </div>
                {qvPrice !== null
                  ? <div className="ad-svprice">{fmtR(qvPrice)}</div>
                  : <div className="ad-noprice">No price set</div>}
              </div>
              {flow === "order" ? (
                <>
                  <div>
                    <div className="ad-qlab">Select a size</div>
                    {/* Inline availability note — above the size row, shown when
                        a greyed (zero-at-hub) size is tapped or an add asked for
                        more than the hub can still cover. Live: recomputes
                        remaining (hub minus cart) every render and hides once
                        more is addable than when it was raised. */}
                    {qvNa && (clothingOrder || deadForOrder(qv) || qvNa.snk) && (() => {
                      // Sneaker ✕ note (2026-09-01): raised by tapping a ✕
                      // tile; says WHY (empty vs reserved vs already-in-cart)
                      // instead of leaving "reserved" indistinguishable from
                      // "doesn't exist". Self-hides once the size frees up.
                      if (qvNa.snk && !deadForOrder(qv)) {
                        if (wall) return null;   // the wall's own strip under the sizes says it
                        // Belt on the toggle's clear: partner mode lifts the
                        // grey-out, so the note must never outlive it either way.
                        if (qvDP || !sneakerOut?.(qv, qvNa.size)) return null;
                        return (
                          <>
                            <div className="ad-note">
                              {sneakerBlockNoteText(qvNa.size, sneakerOutWhy?.(qv, qvNa.size))}
                            </div>
                            {/* The desktop twin of the phone sheet's strip. The
                                reason above is unchanged; this only adds what
                                can be sold instead. */}
                            {(() => {
                              const full = alternativesFor?.(qv, qvNa.size) ?? null;
                              const alt = full && { ...full, rows: full.rows.slice(0, MAX_ALTERNATIVES_SHOWN) };
                              return (
                                <AlternativesStrip compact key={`${qv.id}|${qvNa.size}`} rows={alt ? alt.rows : null}
                                                   requestedSize={qvNa.size}
                                                   onShown={() => onAlternativesShown?.("quickview", qv, qvNa.size, alt)}
                                                   onPick={(row) => { onAlternativePicked?.("quickview", qv, qvNa.size, row); pickQvAlternative(row, qvNa.size); }} />
                              );
                            })()}
                            <AvailableAt division={otherDivision} product={qv} size={qvNa.size} />
                          </>
                        );
                      }
                      const have = hubQty(qv.id, qvNa.size);
                      const rem = have - clothingInCart(qv.id, qvNa.size);
                      // Deactivation is not a stock condition — its note never
                      // self-hides on availability.
                      if (!deadForOrder(qv) && rem > qvNa.left) return null;
                      const text = deadForOrder(qv)
                        ? `${qv.name} is deactivated — a finished line. Its sizes can't be ordered.`
                        : have <= 0
                        ? `Size ${formatSize(qvNa.size, qv)} isn't available at ${hubLabelFor(qv.id)} right now — it can't be ordered.`
                        : rem <= 0
                          ? `Your cart already has all ${have} of size ${formatSize(qvNa.size, qv)} that ${hubLabelFor(qv.id)} holds.`
                          : `Only ${rem} more of size ${formatSize(qvNa.size, qv)} can be added — ${hubLabelFor(qv.id)} holds ${have}.`;
                      return (
                        <>
                          <div className="ad-note">{text}</div>
                          {!deadForOrder(qv) && rem <= 0 && <>
                            <AlternativesStrip compact key={`${qv.id}|${qvNa.size}`} rows={alternativesFor?.(qv, qvNa.size)?.rows ?? null}
                                               requestedSize={qvNa.size} onPick={(row) => pickQvAlternative(row, qvNa.size)} />
                            <AvailableAt division={otherDivision} product={qv} size={qvNa.size} />
                          </>}
                        </>
                      );
                    })()}
                    {!qvNa && !qvDP && unavailableIds?.has(qv.id) && (
                      <div data-testid="qv-unavailable" style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:12.5, fontWeight:600, marginBottom:8 }}>
                        {unavailableHintFor?.(qv)}
                      </div>
                    )}
                    <div className="ad-svsz">
                      {sizesOf(qv).map(sz => {
                        // Clothing (and a deactivated line, #445) keeps its
                        // note-raising tap; a sneaker size its serving hub has
                        // none available of (Hub 1 or Hub 2) is simply not
                        // tappable (✕). The Display Partner toggle lifts the
                        // ✕ — a partner request exists to ask for what Hub 1
                        // lacks, and that lane stays Hub 1's.
                        // S70: still loading → never ✕, and the tap waits.
                        const szLoading = !clothingOrder && !qvDP && !deadForOrder(qv) && !!sneakerLoading?.(qv, sz);
                        const snkOut = !clothingOrder && !qvDP && !deadForOrder(qv) && !szLoading && !!sneakerOut?.(qv, sz);
                        const out = orderSizeOut(qv, { clothingOrder, hubQty: hubQty(qv.id, sz), deactivated: deadForOrder(qv) }) || snkOut;
                        // The glyph gates nothing. S95 (Junid, 17 Dec 2026):
                        // it IS drawn on a ✕ size (never a deactivated one), and
                        // a tap on that size opens the display pop-up.
                        // S95: drawn on an out size too (Junid, 17 Dec 2026).
                        const dInfo = !clothingOrder && !deadForOrder(qv)
                          ? sneakerDisplayInfo?.(qv, sz, out) : null;
                        // On-hand at the serving hub — read off the cells this
                        // screen already streams; null when nobody can say.
                        const onHand = sizeOnHand ? sizeOnHand(qv, sz, clothingOrder) : null;
                        return (
                          <button key={sz} aria-pressed={qvSize === sz} aria-disabled={out}
                            // sizeChipTheme carries the four-axis container
                            // difference and the strike-through on a no-stock size.
                            style={szLoading ? { ...quickViewSizeChipStyle({ out: false }), ...SIZE_LOADING_STYLE } : quickViewSizeChipStyle({ out })}
                            aria-busy={szLoading || undefined} title={szLoading ? "Checking stock…" : undefined}
                            onClick={() => {
                              if (szLoading) return;
                              // Deselect FIRST — before the out gate — so a
                              // size that went ✕ while selected can still be
                              // un-stuck.
                              if (qvSize === sz) {
                                setQvNa(null); setQvSize(null);
                                return;
                              }
                              // A sneaker ✕ tap raises the why-note (snk flag)
                              // instead of dying silently — reserved stock
                              // otherwise reads as "size doesn't exist".
                              if (out && snkOut && dInfo && onAgedDisplay?.(qv, sz, () => { setQv((cur) => cur || qv); setQvNa({ size: sz, left: 0, snk: true }); })) { setQvNa(null); return; }
                              if (out) {
                                const snk = !(clothingOrder || deadForOrder(qv));
                                setQvNa(snk ? { size: sz, left: 0, snk: true } : { size: sz, left: 0 });
                                return;
                              }
                              if (!qvDP && onAgedDisplay?.(qv, sz)) { setQvNa(null); return; }
                              setQvNa(null); setQvSize(sz);
                            }}>
                            <span className="ad-szv">{kidsBothLabel(sz, qv) ?? (sz === "Free Size" ? "One size" : formatSize(sz, qv))}{snkOut && sneakerOutWhy?.(qv, sz)?.reservedHolders?.length ? <span style={{ display:"block", fontSize:"0.55rem", fontWeight:700, lineHeight:1.1, opacity:.85 }}>Reserved</span> : null}</span>
                            {Number.isFinite(onHand) ? <span className="ad-szn" data-testid="size-onhand" data-contrast-check="">{Math.max(0, onHand)}</span> : null}
                            {snkOut ? <span style={{ position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", whiteSpace:"nowrap" }}>not available</span> : null}
                            {dInfo ? (
                              <span aria-label="this size is on a display" style={{ position:"absolute", top:3, right:4, lineHeight:1 }}>
                                <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                    {/* THESE HAVE IT: on the wall, what can be sold instead of a ✕ size, inside the popup. Hidden, not
                        unmounted, under Display Partner: a remount would log "shown" again. */}
                    {wall && qvNa?.snk && !clothingOrder && !deadForOrder(qv) && (() => {
                      const alt = alternativesFor?.(qv, qvNa.size) ?? null;
                      const stillOut = !!sneakerOut?.(qv, qvNa.size);
                      return (
                        <WallAlternatives key={`${qv.id}|${qvNa.size}`} hidden={qvDP} rows={alt ? alt.rows : null} requestedSize={qvNa.size}
                          line={quietBlockLine(qvNa.size, sneakerOutWhy?.(qv, qvNa.size), stillOut)}
                          onShown={() => onAlternativesShown?.("wall", qv, qvNa.size, alt)}
                          onPicked={(row) => { if (!alternativeSelection(row, qvNa.size)) return; onAlternativePicked?.("wall", qv, qvNa.size, row); pickWallAlternative(row, qvNa.size); }} />
                      );
                    })()}
                    {wall && qvNa?.snk && !qvDP && !clothingOrder && !deadForOrder(qv) && <AvailableAt division={otherDivision} product={qv} size={qvNa.size} />}
                  </div>
                  {/* Display Partner request — sneakers only; one line, size optional. */}
                  {!clothingOrder && (
                  <div>
                    {/* The toggle drops any sneaker ✕ note: partner mode lifts
                        every ✕, and a note still saying "can't be ordered"
                        above a now-selectable size contradicts the screen
                        (adversarial review). */}
                    <button className="ad-dp" aria-pressed={qvDP} onClick={() => { setQvDP(v => !v); setQvNa(null); }}>
                      <span className="ad-dpbox">{qvDP ? "✓" : ""}</span>
                      Request Display Partner
                    </button>
                  </div>
                  )}
                  {(() => {
                    // Clothing: size mandatory, no Display Partner (its UI is
                    // hidden above; ignore any lingering qvDP from sneaker mode).
                    const dp = !clothingOrder && qvDP;
                    const canAdd = clothingOrder ? !!qvSize : (!!qvSize || dp);
                    const doAdd = () => {
                      if (!canAdd) return;
                      if (dp) { onAddDisplayPartner(qv, qvSize || null); setQv(null); return; }
                      // Clothing: quickAdd caps at hub-minus-cart availability
                      // and returns what it actually added — a short add keeps
                      // the quick-view open with the explanatory note.
                      const added = onQuickAdd(qvLive, qvSize, qvQty);
                      if (clothingOrder && added < qvQty) { setQvNa({ size: qvSize, left: 0 }); return; }
                      // A ZERO add (a sneaker size that went ✕ while the panel
                      // was open) must not close the panel as if it succeeded.
                      if (!added) return;
                      setQv(null);
                    };
                    const label = dp
                      ? (qvSize ? `Add size ${formatSize(qvSize, qv)} + Display Partner` : "Add Display Partner request")
                      : (qvSize ? `Add ${qvQty} × ${qvSize === "Free Size" ? "OS" : formatSize(qvSize, qv)} to order` : (clothingOrder ? "Select a size" : "Select a size or Display Partner"));
                    return (
                      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: "auto" }}>
                        <div className="ad-step ad-step--qv" style={{ opacity: dp ? .4 : 1 }}>
                          <button disabled={dp} onClick={() => setQvQty(q => Math.max(1, q - 1))} aria-label="One fewer">−</button>
                          <span>{qvQty}</span>
                          <button disabled={dp} onClick={() => setQvQty(q => Math.min(10, q + 1))} aria-label="One more">+</button>
                        </div>
                        <button className="ad-svadd" disabled={!canAdd} onClick={doAdd}>{label}</button>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <>
                  {/* Refill: multi-size quantity grid (mirrors ClothingCard). */}
                  <div>
                    <div className="ad-qlab">Quantities per size</div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(118px,1fr))", gap: 8 }}>
                      {sizesOf(qv).map(sz => {
                        const n = qvRefill[sz] || 0;
                        const setN = v => setQvRefill(q => ({ ...q, [sz]: Math.max(0, Math.min(99, Math.floor(Number(v) || 0))) }));
                        return (
                          <div key={sz} className="ad-rrow" data-on={n ? "1" : undefined}>
                            <span style={{ fontSize: 12.5, fontWeight: 700 }}>{sz === "Free Size" ? "OS" : formatSize(sz, qv)}</span>
                            <div className="ad-rqty">
                              <button onClick={() => setN(n - 1)}>−</button>
                              <input value={n || ""} placeholder="0" inputMode="numeric" onChange={e => setN(e.target.value)} />
                              <button onClick={() => setN(n + 1)}>+</button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  {(() => {
                    const totalR = Object.values(qvRefill).reduce((s, v) => s + (v || 0), 0);
                    const doAddR = () => {
                      const lines = Object.entries(qvRefill).filter(([, n]) => n > 0).map(([size, n]) => ({ product: qv, size, qty: n, productType: "clothing" }));
                      if (!lines.length) return;
                      onAddClothing(lines); setQv(null);
                    };
                    return (
                      <button className="ad-svadd" style={{ marginTop: "auto" }} disabled={!totalR} onClick={doAddR}>
                        {totalR ? `Add ${totalR} unit${totalR !== 1 ? "s" : ""} to refill` : "Set a quantity"}
                      </button>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CHECKOUT — ordering system (NO money total). Summary + customer + place. */}
      {coOpen && <SheetBack onClose={() => setCoOpen(false)} can={!submitting} />}
      {coOpen && (
        <div className="ad-stage" style={{ overflow: "auto" }} onClick={e => { if (e.currentTarget === e.target && !submitting) setCoOpen(false); }}>
          {/* FIXED SIZE, NO REFLOW (2026-10-20). The panel's size never
              depends on what is typed or how many lines the cart has: the
              summary box is a fixed height (it scrolls inside), the phone hint
              has its line reserved, and the panel does not clip — so a
              customer dropdown floats over it instead of pushing in a
              scrollbar that shifted every field sideways. No max-height
              either: on a short screen the STAGE scrolls (the grid row grows
              with the panel), so nothing spills out of reach. */}
          <div className="ad-sv sky-glass sky-sheen" data-testid="confirm-order" style={{ gridTemplateColumns: "1fr", width: "min(460px,100%)", overflow: "visible", maxHeight: "none" }}>
            <button className="ad-svclose" onClick={() => !submitting && setCoOpen(false)} aria-label="Close"><SkyIconClose width={16} height={16} /></button>
            <div className="ad-svbody" style={{ gap: 13 }}>
              <div className="ad-svname" style={{ fontSize: 21 }}>Confirm order</div>
              <div data-testid="confirm-summary" className="ad-sum" style={{ height: 172, boxSizing: "border-box", overflow: "auto" }}>
                <div className="ad-qlab" style={{ margin: "0 0 6px" }}>Order · {units} item{units !== 1 ? "s" : ""}</div>
                {grouped.map(g => (
                  <div key={g.key} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, padding: "4px 0" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.product?.name}</span>
                    <span style={{ fontWeight: 800, flexShrink: 0 }}>{g.dp ? "Display" : `Sz ${formatSize(g.size, g.product)}`}{g.qty > 1 ? ` ×${g.qty}` : ""}</span>
                  </div>
                ))}
              </div>
              <div style={{ position: "relative" }}>
                <div className="ad-qlab">Customer name *</div>
                <input className="ad-in" value={customerName} placeholder="e.g. Ahmed" style={{ width: "100%", boxSizing: "border-box" }}
                       onChange={e => { setCustomerName(e.target.value); setNameDD(true); }}
                       onFocus={() => setNameDD(true)} onBlur={() => setTimeout(() => setNameDD(false), 150)} />
                {nameDD && <CustomerSuggestionDropdown query={customerName} mode="name" phone={customerPhone} customers={customerIndex} onPick={p => { onPickCustomer(p); setNameDD(false); }} onAddNew={() => setNameDD(false)} />}
              </div>
              <div style={{ position: "relative" }}>
                <div className="ad-qlab">Phone *</div>
                <input className="ad-in" value={customerPhone} placeholder="0712345678" inputMode="numeric" maxLength={10} style={{ width: "100%", boxSizing: "border-box" }}
                       onChange={e => { setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10)); setPhoneDD(true); }}
                       onFocus={() => setPhoneDD(true)} onBlur={() => setTimeout(() => setPhoneDD(false), 150)} />
                {phoneDD && <CustomerSuggestionDropdown query={customerPhone} mode="phone" customers={customerIndex} onPick={p => { onPickCustomer(p); setPhoneDD(false); }} onAddNew={() => setPhoneDD(false)} />}
                <div data-testid="phone-hint" className="ad-hintline" style={{ fontSize: 11.5, marginTop: 5, minHeight: 15, lineHeight: "15px" }}>
                  {customerPhone && !isValidLocalSAPhone(customerPhone) ? "Enter a 10-digit number starting with 0." : null}
                </div>
              </div>
              <label className="ad-check">
                <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)} />
                Customer wants Marathon Club deals
              </label>
              {(() => {
                const phoneOk = isValidLocalSAPhone(customerPhone);
                const canPlace = customerName && phoneOk && units && !submitting;
                const label = !customerName ? "Enter customer name" : !phoneOk ? "Enter a valid phone" : `Place ${grouped.length} order${grouped.length > 1 ? "s" : ""}`;
                // A stock-guard refusal returns false and KEEPS the panel open,
                // so the reason stays on screen beside the cart it names.
                return <>
                  {submitRefusal && <div role="alert" style={SUBMIT_REFUSAL_STYLE}>{submitRefusal}</div>}
                  <button className="ad-svadd" disabled={!canPlace} onClick={async () => { if ((await onPlaceOrder()) !== false) setCoOpen(false); }}>{submitting ? "Placing…" : label}</button>
                </>;
              })()}
            </div>
          </div>
        </div>
      )}

      {/* SHOP SWITCH — a deliberately ALARMING confirm: changing shop re-routes
          every order to a different physical store. The red stays: it is the
          one colour on this screen that means something. */}
      {pendingShop && (
        // On THE ONE OVERLAY (Junid, 6 Nov): navy on strong glass, no red —
        // the same copy and the same two actions.
        <SkyConfirm title={`Change shop to ${labelFor(pendingShop, shopRegistry)}?`} eyebrow="Warning · this re-routes orders"
                    confirmLabel="Yes, switch" onCancel={() => setPendingShop(null)} testId="shop-switch-confirm"
                    onConfirm={() => { onSelectShop(pendingShop); setPendingShop(null); }}>
          You're ordering for <b>{labelFor(effectiveShop, shopRegistry)}</b> right now. Every order you place next goes to <b style={{ textDecoration: "underline" }}>{labelFor(pendingShop, shopRegistry)}</b> — <b>if this is a mistake, the wrong store gets the stock.</b>{units ? ` Your ${units} unplaced item${units !== 1 ? "s" : ""} will be removed from the cart.` : ""}
        </SkyConfirm>
      )}
    </div>
  );
}

// How many brand logo chips fit on the row before "…" (assistant-desktop.png
// shows seven at 1672px). Read once per resize, never per render.
// ─── THE DESKTOP ORDER SCREEN ON THE SKY DNA (design/assistant-desktop.png) ──
// Measured off the 1672px reference and expressed in vw with px clamps, so a
// 1280–1680 Mac and an iPad in landscape keep the reference's proportions.
const AD_SKY_CSS = `
.ad-root{position:fixed;inset:0;z-index:50;overflow:auto;color:var(--sky-ink);font-family:var(--sky-font);--ad-w:min(81.5vw,1362px);
  /* Compact top band (Junid, 5 Nov): three full card rows under the brand
     chips at 1440x900 — the stage gives way to the viewport height (the band
     above the grid + three card bodies + two gaps + 12px air = 530px). */
  --ad-stage:clamp(104px,min(10.4vw,calc((100vh - 530px) / 3)),176px)}
.ad-root *{box-sizing:border-box}
.ad-hd{position:relative;display:grid;grid-template-columns:1fr auto 1fr;align-items:start;padding:clamp(16px,1.5vw,26px) clamp(28px,5.1vw,85px) 0}
.ad-navpill{justify-self:start;display:flex;align-items:center;gap:2px;padding:3px;border-radius:999px;height:clamp(46px,3.2vw,54px)}
.ad-navi{display:inline-flex;align-items:center;gap:10px;height:100%;padding:0 clamp(14px,1.25vw,22px);border:0;border-radius:999px;background:transparent;color:var(--sky-ink);
  font:600 clamp(14px,1.02vw,17px)/1 var(--sky-font);cursor:pointer;position:relative;white-space:nowrap}
.ad-navi svg{width:22px;height:22px}
.ad-navi[aria-current="true"]{background:var(--sky-glass-solid);color:var(--sky-navy);font-weight:800;box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * 1)),0 4px 12px -6px rgba(10,60,140,.35)}
.ad-navi:focus-visible{outline:2px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));outline-offset:2px}
.ad-navn{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--sky-fill);color:var(--sky-on-fill);font-size:11.5px;font-weight:800;display:inline-grid;place-items:center;font-variant-numeric:tabular-nums}
.ad-hc{display:flex;flex-direction:column;align-items:center;gap:8px;margin-top:clamp(-10px,-.6vw,-4px)}
.ad-logo{border:0;background:transparent;padding:0;cursor:pointer;color:#fff}
.ad-logo .sky-logo__m{font-size:clamp(40px,3.2vw,54px)}
.ad-logo .sky-logo__c{font-size:clamp(13px,1.05vw,18px);margin-top:clamp(8px,.7vw,12px)}
.ad-hc{position:relative}
.ad-storepill{height:28px;font-size:12px;padding:0 13px 0 15px}
.ad-hr{justify-self:end;display:flex;align-items:center;gap:clamp(16px,1.5vw,25px);position:relative}
.ad-round{width:clamp(50px,3.8vw,64px)!important;height:clamp(50px,3.8vw,64px)!important}
.ad-round svg{width:clamp(22px,1.6vw,27px);height:clamp(22px,1.6vw,27px)}
.ad-me{font-size:clamp(19px,1.4vw,24px);font-weight:800;color:var(--sky-ink)!important;background:var(--sky-glass-strong)!important}
.ad-main{width:var(--ad-w);margin:0 auto;padding:10px 0 120px}
.ad-searchwrap{position:relative;width:min(48.4vw,809px);margin:12px auto 0;display:flex;align-items:center;gap:12px}
.ad-searchwrap .sky-search{flex:1;height:clamp(50px,3.6vw,60px);padding-left:clamp(26px,2.4vw,40px)}
.ad-searchwrap .sky-search input{font-size:clamp(18px,1.44vw,24px)}
.ad-label-unused{position:absolute;right:calc(-1 * clamp(58px,4.2vw,70px));width:clamp(46px,3.3vw,56px);height:clamp(46px,3.3vw,56px);border-radius:50%;
  display:grid;place-items:center;color:var(--sky-ink);cursor:pointer;background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .16));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .4))}
.ad-label svg{width:22px;height:22px}
.ad-chips{margin:12px auto 0;gap:clamp(12px,1.2vw,20px);flex-wrap:nowrap}
.ad-chips .sky-chip{height:clamp(34px,2.4vw,40px);min-width:clamp(78px,5.6vw,95px);padding:0 16px}
.ad-chips .sky-chip svg{height:clamp(20px,1.5vw,25px)}
.ad-more-chip{min-width:clamp(50px,3.1vw,52px)!important;padding:0 12px!important}
.ad-grid{margin-top:clamp(14px,1.2vw,20px);display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(12px,.9vw,16px)}
.ad-card{border-radius:clamp(18px,1.35vw,23px);min-height:0}
.ad-card .sky-stage{padding-top:12px}
.ad-card .sky-podium{bottom:12px}
.ad-card .sky-cutout{max-width:80%}
.ad-card .sky-frame{inset:12px 12px 2px}
.ad-body{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .2));border-radius:0 0 clamp(18px,1.35vw,23px) clamp(18px,1.35vw,23px);display:flex;align-items:center;justify-content:space-between;gap:12px;padding:clamp(10px,.8vw,14px) clamp(18px,1.7vw,28px) clamp(14px,1.2vw,20px)}
.ad-name{font-size:clamp(13.5px,1.02vw,17px);font-weight:700;color:var(--sky-ink);line-height:1.12;min-height:2.24em}
.ad-price{font-size:clamp(17px,1.35vw,22.5px);font-weight:800;color:var(--sky-navy)}
.ad-price.no{font-size:12px;font-weight:700;color:var(--sky-ink-2)}
.ad-deact{margin-left:6px;font-size:10px;font-weight:800;letter-spacing:.06em;padding:2px 6px;border-radius:6px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .75));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));color:var(--sky-ink);vertical-align:middle}
/* Hover quick-add: a glass strip that slides over the name row. */
.ad-quick{position:absolute;left:8px;right:8px;bottom:8px;z-index:3;border-radius:16px;padding:9px 10px 10px;
  background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .96));color:var(--sky-ink);box-shadow:0 10px 24px -10px rgba(0,50,140,.55);
  opacity:0;transform:translateY(6px);pointer-events:none;transition:opacity .16s,transform .16s}
.ad-card:hover .ad-quick,.ad-card:focus-within .ad-quick{opacity:1;transform:none;pointer-events:auto}
.ad-qlab{font-size:10px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--sky-ink);margin:0 0 7px}
.ad-quick .ad-qlab{color:var(--sky-ink)}
.ad-szrow{display:flex;flex-wrap:wrap;gap:5px}
.ad-sz{position:relative;font:700 12px/1 var(--sky-font);font-variant-numeric:tabular-nums;padding:7px 8px;min-width:34px;text-align:center;border-radius:10px;cursor:pointer;
  color:var(--sky-navy);background:var(--sky-solid);border:1px solid rgb(var(--sky-n) / .22);transition:background .12s,color .12s}
.ad-sz:hover{background:var(--sky-fill);color:var(--sky-on-fill)}
.ad-sz.flash{background:var(--sky-fill);color:var(--sky-on-fill);border-color:var(--sky-fill)}
.ad-hint2{padding:0 20px 14px;font-size:12px;font-weight:700}
.ad-none{color:var(--sky-ink);text-align:center;padding:42px 20px;border-radius:22px;margin-top:40px;font-weight:600}
.ad-more{color:var(--sky-ink);display:flex;align-items:center;justify-content:center;gap:10px;width:min(420px,100%);margin:22px auto 0;height:48px;border-radius:999px;color:var(--sky-ink);cursor:pointer;font:700 14px/1 var(--sky-font)}
.ad-more-n{font-size:12px;font-weight:600;color:var(--sky-ink-2)}
.ad-trackbar{color:var(--sky-ink);display:flex;align-items:center;gap:10px;width:100%;margin-top:22px;padding:13px 18px;border-radius:999px;color:var(--sky-ink);cursor:pointer;font:700 14px/1 var(--sky-font)}
.ad-trackn{background:var(--sky-fill);color:var(--sky-on-fill)!important;color:var(--sky-navy);border-radius:999px;padding:3px 10px;font-size:11.5px;font-weight:800}
/* Popovers */
.ad-scrim{position:fixed;inset:0;z-index:55}
.ad-pop{position:absolute;z-index:56;border-radius:20px;padding:12px;min-width:220px;color:var(--sky-ink);background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .34))!important}
.ad-pop--stores{left:clamp(28px,5.1vw,85px);top:calc(clamp(28px,2.8vw,47px) + clamp(46px,3.2vw,54px) + 10px)}
.ad-pop--me{right:0;top:calc(100% + 10px)}
.ad-pop--filter{right:0;top:calc(100% + 10px);width:260px}
.ad-pop--brands{left:50%;transform:translateX(-50%);top:calc(100% + 10px);max-height:340px;overflow:auto;width:260px}
.ad-poplab{font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;margin:2px 6px 8px}
.ad-popi{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;padding:10px 12px;border-radius:12px;border:0;background:transparent;color:var(--sky-ink);
  font:600 14px/1.2 var(--sky-font);cursor:pointer}
.ad-popi:hover{background:rgb(var(--sky-h) / calc(var(--sky-h1) * .22))}
.ad-popi[aria-checked="true"]{background:var(--sky-pick);color:var(--sky-on-pick);font-weight:800}
.ad-popn{font-size:12px;opacity:.8;font-variant-numeric:tabular-nums}
.ad-pop .sky-seg{width:100%}
.ad-mewho{font-size:16px;font-weight:800;padding:2px 6px 0}
.ad-mesub{font-size:12px;opacity:.9;padding:2px 6px 10px}
/* Order drawer */
.ad-drawer{position:fixed;z-index:58;color:var(--sky-ink);top:clamp(16px,1.5vw,24px);right:clamp(16px,1.5vw,24px);bottom:clamp(16px,1.5vw,24px);width:min(360px,calc(100vw - 32px));
  border-radius:26px;display:flex;flex-direction:column;overflow:hidden;color:var(--sky-ink);background:var(--sky-glass-strong)!important}
.ad-dhead{padding:18px 16px 12px 20px;display:flex;align-items:center;gap:10px;border-bottom:1px solid rgb(var(--sky-i) / .12)}
.ad-dhead h2{margin:0;font-size:18px;font-weight:800}
.ad-dn{font-size:12px;font-weight:800;background:var(--sky-fill);color:var(--sky-on-fill);border-radius:999px;padding:2px 9px;font-variant-numeric:tabular-nums}
.ad-dx{margin-left:auto;width:32px;height:32px;border-radius:50%;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .7));color:var(--sky-ink);display:grid;place-items:center;cursor:pointer}
.ad-dbody{display:flex;flex-direction:column;flex:1;overflow:hidden}
.ad-dlist{flex:1;overflow:auto;padding:12px 13px;display:flex;flex-direction:column;gap:9px}
.ad-empty{margin:auto;text-align:center;padding:36px 16px;font-size:13px}
.ad-line{display:flex;gap:10px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .82));color:var(--sky-ink);border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));border-radius:16px;padding:8px}
.ad-li{width:46px;height:46px;border-radius:11px;background:var(--sky-solid);display:grid;place-items:center;font-size:20px;flex:0 0 auto;overflow:hidden}
.ad-ln{font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ad-lm{font-size:11px;opacity:.75;margin-top:1px}
.ad-lm span{color:var(--sky-navy)!important}
.ad-step{display:inline-flex;align-items:center;border:1px solid rgb(var(--sky-n) / .25);border-radius:999px;overflow:hidden;margin-top:5px;background:var(--sky-solid)}
.ad-step button{width:24px;height:24px;border:0;background:transparent;color:var(--sky-ink);cursor:pointer;font-size:14px;font-weight:800}
.ad-step span{min-width:24px;text-align:center;font-size:12px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--sky-ink)}
.ad-step--qv{height:50px;margin-top:0}
.ad-step--qv button{width:38px;height:48px;font-size:19px}
.ad-step--qv span{min-width:30px;font-size:15px}
.ad-lp{font-size:12.5px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--sky-navy);text-align:right}
.ad-dfoot{border-top:1px solid rgb(var(--sky-i) / .12);padding:15px 16px 16px;display:flex;flex-direction:column;gap:11px}
.ad-trow{display:flex;justify-content:space-between;font-size:13px}
.ad-trow.tot{font-size:15px;font-weight:800}
.ad-place,.ad-svadd{width:100%;padding:14px;border:0;border-radius:999px;font:800 14.5px/1 var(--sky-font);color:var(--sky-on-fill);background:var(--sky-fill);cursor:pointer;
  box-shadow:0 10px 24px -10px rgba(0,40,170,.8),inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .3))}
.ad-place:hover,.ad-svadd:hover{background:var(--sky-fill-press)}
.ad-place:disabled,.ad-svadd:disabled{background:rgb(var(--sky-n) / .38);color:#fff;box-shadow:none;cursor:not-allowed}
.ad-svadd{flex:1;padding:17px}
.ad-cartbar .sky-bottombar{left:50%;right:auto;transform:translateX(-50%);width:min(560px,calc(100vw - 32px));bottom:24px}
/* The popup */
.ad-stage{position:fixed;inset:0;z-index:60;display:grid;place-items:center;padding:26px}
.ad-sv{width:min(880px,100%);max-height:88vh;overflow:auto;border-radius:30px;display:grid;grid-template-columns:1fr 1fr;position:relative;color:var(--sky-ink);
  background:linear-gradient(180deg,rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .62)),rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .84)))!important;box-shadow:var(--sky-highlight),var(--sky-shadow-lg)!important}
@media(max-width:760px){.ad-sv{grid-template-columns:1fr}}
.ad-svimg{position:relative;min-height:340px;margin:16px 0 16px 16px;border-radius:24px;background:linear-gradient(180deg,var(--sky-img-bg),rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .5)));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));overflow:hidden}
.ad-svimg .sky-stage{height:100%;min-height:340px}
.ad-svimg .sky-podium{bottom:40px;height:44px}
.ad-svimg .sky-podium::after{height:26px}
.ad-svimg .sky-podium::before{top:12px}
.ad-svimg .sky-cutout{margin-bottom:58px!important;max-width:84%}
.ad-svimg .sky-frame{inset:14px}
.ad-svbody{padding:30px 28px 26px;display:flex;flex-direction:column;gap:16px}
.ad-svname{font-size:24px;font-weight:800;letter-spacing:-.02em;line-height:1.15;padding-right:44px}
.ad-svmeta{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.ad-svmeta span{font-size:11.5px;font-weight:800;letter-spacing:.05em;padding:4px 10px;border-radius:999px;background:var(--sky-solid);border:1px solid rgb(var(--sky-n) / .18);color:var(--sky-navy)}
.ad-svprice{margin-top:12px;color:var(--sky-navy);font-size:32px;font-weight:800;font-variant-numeric:tabular-nums;letter-spacing:-.02em}
.ad-noprice{margin-top:12px;font-weight:700;opacity:.85}
.ad-svsz{display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:8px}
.ad-svsz button{position:relative;aspect-ratio:1/1;border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;cursor:pointer;
  font-family:inherit;color:var(--sky-navy);background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .75));border:1px solid rgb(var(--sky-n) / .18);box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * 1)),0 4px 10px -6px rgba(0,50,140,.4);transition:background .12s}
.ad-svsz button:hover{background:var(--sky-solid)}
.ad-szv{font-size:16px;font-weight:800;font-variant-numeric:tabular-nums}
.ad-szn{font-size:11px;font-weight:700;opacity:.9;font-variant-numeric:tabular-nums}
.ad-svsz button[aria-pressed="true"]{background:var(--sky-fill)!important;border-color:var(--sky-fill)!important;color:var(--sky-on-fill)!important;box-shadow:0 10px 22px -10px rgba(0,40,170,.9)}
.ad-note{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .88));color:var(--sky-ink);border-radius:14px;padding:10px 13px;font-size:12.5px;font-weight:600;margin-bottom:9px}
.ad-dp{display:inline-flex;align-items:center;gap:9px;padding:11px 16px;border-radius:999px;font:700 13px/1 var(--sky-font);cursor:pointer;
  color:var(--sky-navy);background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .6));border:1px solid rgb(var(--sky-n) / .25)}
.ad-dp[aria-pressed="true"]{background:var(--sky-fill);color:var(--sky-on-fill)}
.ad-dpbox{width:16px;height:16px;border-radius:5px;border:1.5px solid currentColor;display:grid;place-items:center;font-size:11px;font-weight:900}
.ad-svclose{position:absolute;top:16px;right:16px;width:38px;height:38px;border-radius:50%;border:1px solid rgb(var(--sky-n) / .2);background:var(--sky-solid);color:var(--sky-navy);display:grid;place-items:center;cursor:pointer;z-index:3}
.ad-svacts{position:absolute;top:16px;left:30px;z-index:3}
.ad-sum{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .6));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));border-radius:16px;padding:10px 13px}
.ad-in{background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .9));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));border-radius:14px;color:var(--sky-ink);font:600 15px/1 var(--sky-font);padding:13px 14px;outline:none}
.ad-in:focus{box-shadow:0 0 0 3px rgb(var(--sky-r) / calc(var(--sky-r1) * .55))}
.ad-in::placeholder{color:rgb(var(--sky-i) / .45)}
.ad-hintline{color:var(--sky-bad-2);font-weight:700}
.ad-check{display:flex;align-items:center;gap:10px;cursor:pointer;font-size:13.5px;font-weight:600}
.ad-check input{width:18px;height:18px;accent-color:var(--sky-navy)}
.ad-btn2{padding:13px;border-radius:999px;border:1px solid rgb(var(--sky-n) / .25);background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .7));color:var(--sky-navy);font-weight:800;cursor:pointer;font-family:inherit}
.ad-danger{border:2px solid rgba(225,40,40,.85)!important;animation:adShake .5s cubic-bezier(.36,.07,.19,.97)}
@keyframes adShake{10%,90%{transform:translateX(-1px)}20%,80%{transform:translateX(2px)}30%,50%,70%{transform:translateX(-5px)}40%,60%{transform:translateX(5px)}}
.ad-warnpulse{animation:adPulse 1.3s ease-in-out infinite}
@keyframes adPulse{50%{opacity:.72}}
.ad-rrow{display:flex;align-items:center;justify-content:space-between;gap:6px;background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .6));border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * 1));border-radius:12px;padding:6px 8px}
.ad-rrow[data-on]{background:var(--sky-pick);color:var(--sky-on-pick)}
.ad-rqty{display:inline-flex;align-items:center;border:1px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .6));border-radius:999px;overflow:hidden;background:var(--sky-solid)}
.ad-rqty button{width:28px;height:32px;border:0;background:transparent;color:var(--sky-navy);cursor:pointer;font-size:15px;font-weight:800}
.ad-rqty input{width:38px;height:32px;text-align:center;border:0;background:transparent;color:var(--sky-ink);font-size:13px;font-weight:800;outline:none;font-family:inherit}
@media (max-width:1180px){.ad-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.ad-root{--ad-w:min(88vw,1362px)}.ad-searchwrap{width:min(62vw,809px)}}
/* ─── JUNID'S LAPTOP MOCK-UP (6 Nov) — measured on the 1585-wide frame ─────
   One screen: the header, pills, search and brand row are fixed; only the
   sneakers scroll (.ad-scroll). Cards are landscape: photo left, name and
   price right, white on ice glass. Everything is vw so a smaller laptop is
   the same picture, scaled. */
.ad-root{overflow:hidden;display:flex;flex-direction:column;--ad-w:87.07vw}
.ad-hd{flex:0 0 auto;padding:.75vw 7.5vw 0}
.ad-navpill{display:none}
.ad-hc{margin-top:0;gap:0;grid-column:2;grid-row:1}
.ad-logo .sky-logo__c{margin-top:.15vw}
html[data-sky="on"] #root .ad-root .ad-storepill,.ad-root .ad-storepill{height:2.3vw;min-height:32px;padding:0 1vw;gap:.6vw;border-radius:999px;
  font:700 max(11px,.8vw)/1 var(--sky-font);letter-spacing:.01em;text-transform:uppercase;color:#fff!important;
  background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .13))!important;border:1.5px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .62))!important;
  box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .3)),0 6px 18px -8px rgba(0,40,120,.35)!important;text-shadow:0 1px 4px rgba(0,40,110,.25)}
.ad-storepill .sky-storepill__chev{width:max(11px,.9vw);height:max(11px,.9vw);stroke-width:2.6}
.ad-pill--store::before{content:"";width:max(13px,1vw);height:max(13px,1vw);flex:0 0 auto;background:var(--sky-white);
  -webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.9'%3E%3Cpath d='M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z'/%3E%3Ccircle cx='12' cy='9.5' r='2.6'/%3E%3C/svg%3E") center/contain no-repeat;
          mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23000' stroke-width='1.9'%3E%3Cpath d='M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z'/%3E%3Ccircle cx='12' cy='9.5' r='2.6'/%3E%3C/svg%3E") center/contain no-repeat}
.ad-root .sky-modepill__ic{width:max(15px,1.3vw);height:max(15px,1.3vw)}
.ad-hr{grid-column:3;grid-row:1;align-self:center;margin-top:0;gap:1vw}
html[data-sky="on"] #root .ad-root .ad-round,.ad-root .ad-round{width:3.3vw!important;height:3.3vw!important;min-width:40px;min-height:40px;color:#fff!important;
  background:rgb(var(--sky-b) / calc(var(--sky-b0) + var(--sky-b1) * .13))!important;border:1.5px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .62))!important;box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .3))!important}
.ad-round svg{width:1.4vw;height:1.4vw;min-width:17px;min-height:17px;color:#fff;stroke:#fff}
html[data-sky="on"] #root .ad-root .ad-me,.ad-root .ad-me{font:600 max(15px,1.3vw)/1 var(--sky-font);color:#fff!important}
.ad-main{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:0;width:var(--ad-w)}
.ad-searchwrap{flex:0 0 auto;width:82.4vw;margin:1vw auto 0}
html[data-sky="on"] #root .ad-root .ad-searchwrap .sky-search{height:2.97vw;min-height:38px;padding:0 1.1vw 0 1.64vw;gap:1.9vw;
  background:rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .15))!important;border:1.5px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .62))!important;box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .3)),0 8px 22px -12px rgba(0,40,120,.35)!important}
.ad-searchwrap .sky-search > svg{width:1.5vw;height:1.5vw;min-width:18px;min-height:18px;color:#fff;stroke:#fff}
html[data-sky="on"] #root .ad-root .ad-searchwrap .sky-search input:not([type="checkbox"]):not([type="radio"]){font:400 max(14px,1.07vw)/1 var(--sky-font);color:#fff!important;caret-color:#fff;background:transparent!important;border:0!important}
html[data-sky="on"] #root .ad-root .ad-searchwrap .sky-search input::placeholder{color:rgba(255,255,255,.95)!important}
.ad-searchwrap .sky-search__div{display:none}
.ad-searchwrap .sky-search__btn{color:#fff}
.ad-searchwrap .sky-search__btn svg{width:1.5vw;height:1.5vw;min-width:18px;min-height:18px;color:#fff;stroke:#fff}
/* THE BRAND ROW FLOATS (Junid, 6 Nov): bare white logos, no boxes, on no
   background — the sneakers scroll up UNDER them (the scroller starts behind
   the row; see .ad-scroll). The row still slides left. */
.ad-chips{position:relative;z-index:3;flex:0 0 auto;width:100%;height:3.4vw;min-height:40px;margin:1vw 0 0;padding:0 .2vw;gap:1.6vw;justify-content:flex-start;align-items:center;flex-wrap:nowrap;
  overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x proximity;scrollbar-width:none;pointer-events:auto;
  -webkit-mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 4vw),transparent);mask-image:linear-gradient(90deg,#000 0,#000 calc(100% - 4vw),transparent)}
.ad-chips::-webkit-scrollbar{display:none}
html[data-sky="on"] #root .ad-root .ad-chips .sky-chip{flex:0 0 auto;scroll-snap-align:start;height:2.4vw;min-height:30px;min-width:0;padding:0 .9vw;border-radius:999px;
  color:#fff!important;background:none!important;border:0!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;
  filter:drop-shadow(0 1px 3px rgba(0,30,90,.55)) drop-shadow(0 0 8px rgba(0,30,90,.25))}
html[data-sky="on"] #root .ad-root .ad-chips .sky-chip:hover{opacity:.85}
html[data-sky="on"] #root .ad-root .ad-chips .sky-chip:first-child{min-width:4.7vw;font:700 max(13px,1.07vw)/1 var(--sky-font)}
html[data-sky="on"] #root .ad-root .ad-chips .sky-chip[aria-pressed="true"]{background:var(--sky-pick)!important;color:var(--sky-on-pick)!important;filter:none;box-shadow:0 3px 10px rgba(0,40,120,.25)!important}
.ad-chips .sky-chip svg{height:1.6vw;min-height:18px;max-width:4.6vw;fill:currentColor}
.ad-chips .sky-chip .sky-chip__txt{font-size:max(12px,1.05vw);font-weight:700}
.ad-trackbar{flex:0 0 auto}
/* The one scroller: the grid passes under the fixed band. No fade: a mask over a whole list is redrawn at every step. */
.ad-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;margin-top:calc(-1 * max(40px,3.4vw));padding:calc(max(40px,3.4vw) + 1vw) 0 120px;scrollbar-width:none;position:relative;z-index:1}
.ad-scroll::-webkit-scrollbar{display:none}
/* The soft edge (TopFade): at the list's own top, behind the chips and over the cards. Its margins add up to nothing. */
.ad-fade{--band:max(40px,3.4vw);height:1.1vw;margin-top:calc(-1 * var(--band));margin-bottom:calc(var(--band) - 1.1vw);z-index:2}
.ad-grid{margin-top:0;gap:1.26vw 1.33vw}
html[data-sky="on"] #root .ad-root .ad-card,.ad-root .ad-card{display:grid;grid-template-columns:7.76vw minmax(0,1fr);align-items:stretch;height:11.1vw;min-height:140px;padding:1.45vw 0 1.39vw 1.2vw;border-radius:1.39vw;color:#fff;
  background:linear-gradient(180deg,rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .2)),rgb(var(--sky-g) / calc(var(--sky-g0) + var(--sky-g1) * .12)))!important;border:1.5px solid rgb(var(--sky-r) / calc(var(--sky-r1) * .6))!important;
  box-shadow:inset 0 1px 0 rgb(var(--sky-r) / calc(var(--sky-r1) * .45)),inset 0 0 24px rgb(var(--sky-r) / calc(var(--sky-r1) * .08)),0 10px 24px -12px rgba(0,40,120,.45)!important;
}
.ad-root .ad-card .sky-stage{height:100%!important;padding:0;border-radius:0;overflow:visible;background:none!important}
.ad-root .ad-card .sky-frame{inset:0;border-radius:0;background:none!important;border:0!important;box-shadow:none!important;display:flex;align-items:center;justify-content:center}
.ad-root .ad-card .sky-frame img{max-width:100%;max-height:100%;object-fit:contain;border-radius:.88vw}
.ad-root .ad-card .sky-podium{width:80%;bottom:6%}
.ad-root .ad-card .sky-cutout{max-width:88%}
.ad-body{background:none!important;border-radius:0;display:flex;flex-direction:column;align-items:stretch;justify-content:space-between;gap:.4vw;padding:.3vw 1.32vw .35vw 1.26vw;min-width:0}
.ad-name{font-size:max(12.5px,1.01vw);font-weight:500;line-height:1.38;color:#fff;min-height:0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;text-shadow:0 1px 4px rgba(0,40,110,.25)}
.ad-price{align-self:flex-end;display:flex;align-items:center;font-size:max(18px,1.7vw);font-weight:700;color:#fff;letter-spacing:-.01em;text-shadow:0 1px 4px rgba(0,40,110,.25)}
.ad-price::before{content:"";width:1px;height:1.6vw;margin-right:1.26vw;background:rgb(var(--sky-r) / calc(var(--sky-r1) * .45))}
.ad-price.no{font-size:max(11px,.8vw);font-weight:600;color:rgba(255,255,255,.92)}
.ad-price.no::before{display:none}
@media (max-width:1180px){.ad-root{--ad-w:92vw}.ad-searchwrap{width:88vw}
  html[data-sky="on"] #root .ad-root .ad-card,.ad-root .ad-card{grid-template-columns:10.2vw minmax(0,1fr);height:14.6vw}}
@media (prefers-reduced-motion:reduce){.ad-quick{transition:none}.ad-danger,.ad-warnpulse{animation:none}}
`;

// ─── ASSISTANT LABEL FINDER — lives in components/assistant/AssistantLabelFinder.jsx
// (lifted out 2026-08-23 so it renders in a test like every other label surface).

// Exported for assistantView.allStores.render.test.jsx only.
export function AssistantView({ products, onExit, orders = [] }) {
  // The tongue-label finder (owner fix 4): a small overlay, visually secondary
  // to search — a shortcut, not the main path.
  const [labelFinderOpen, setLabelFinderOpen] = useState(false);
  const [search, setSearch]                             = useKept("AssistantView.search", "");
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
  const [mode, setMode]                                 = useKept("AssistantView.mode", "sneaker");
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
  // The other division, for the "Available at …" box: names and places from the registry, no read here.
  const otherDivision = useMemo(() => otherDivisionOf(sectionNet, effectiveShop), [sectionNet, effectiveShop]);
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
  // No back-to-top button (Junid, 6 Nov): the header is sticky now, so the
  // search is always on screen.
  // Long-press a size in the sheet: its on-hand count, for 2s. Never selects.
  const [peekSize, setPeekSize]                         = useState(null);
  const sizePeekTimer = useRef(null);
  const sizePeekFired = useRef(false);
  const startSizePeek = (s) => {
    clearTimeout(sizePeekTimer.current);
    sizePeekFired.current = false;
    sizePeekTimer.current = setTimeout(() => {
      sizePeekFired.current = true;
      setPeekSize({ size: s });
      setTimeout(() => setPeekSize((p) => (p && p.size === s ? null : p)), 2000);
    }, 450);
  };
  const endSizePeek = () => clearTimeout(sizePeekTimer.current);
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
  const [split, setSplit]                                 = useKept("AssistantView.split", emptySplit);
  // Units of a clothing product+size already in the cart — availability checks
  // compare against hubQty MINUS these, so stacked adds (stepper, repeated
  // quick-adds) can never order more than the hub actually holds.
  const clothingInCart = (pid, size) =>
    cart.filter(l => l.productType === "clothing" && l.product?.id === pid && l.size === size).length;
  const [lastOrders, setLastOrders]                     = useState([]);
  const [submitting, setSubmitting]                     = useState(false);
  // A line for a customer (it goes through Checkout): a sneaker, or clothing tagged "customer".
  const isCustomerLine    = (it) => (it.productType || "sneaker") === "sneaker"
                                 || (it.productType === "clothing" && it.intent === "customer");
  // The checkout's open state and what is typed in it: closing keeps it, a placed order empties it (checkoutDetails.js).
  const { checkoutOpen, showCheckout, hideCheckout, finishCheckout, customerName, setCustomerName, customerPhone, setCustomerPhone, marketingOptIn, setMarketingOptIn }
    = useCheckoutDetails({ hasCustomer: cart.some(isCustomerLine), submitting });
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
  // The sneaker wall preview (orderViewPreview.js). Its switch reloads the page. The stored switch counts only for the
  // accounts that may set it, so a flag left in a shared till's browser never reaches staff.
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

  // THE BRAND FILTER — one value for both layouts: the desktop chip row and
  // the phone brand strip (below 768px) read and set the same `brand`, over
  // the same options (components/assistant/brandFilter.js). Switching store
  // or Sneakers / Clothing recomputes the options; the brand stays chosen
  // while it is still one of them, else back to All. iPad portrait has no
  // picker, so the phone grid only narrows where the strip is drawn.
  const [brand, setBrand] = useKept("AssistantView.brand", "All");
  const brandOpts = useMemo(() => brandOptions(browse), [browse]);
  useEffect(() => {
    const next = reconcileBrand(brand, brandOpts);
    if (next !== brand) setBrand(next);
  }, [brandOpts]); // eslint-disable-line react-hooks/exhaustive-deps
  const phoneStrip = useMaxWidth(767);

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
  // THE POPUP'S PER-SIZE COUNT (sky redesign, 2026-11-02): what the serving
  // hub can still give for this size — clothing off the CR hub's cells, a
  // gated sneaker off the same resolver the ✕ reads. Display only: it gates
  // nothing, and null (an unread or ungated hub) shows no number at all.
  const sizeOnHand = (p, s, clothing) => {
    if (clothing) return hubQty(p.id, s);
    const { hub, available } = sneakerSourcing(p, s);
    return sneakerGateReady(hub) && Number.isFinite(available) ? available : null;
  };
  const hubLabelForSize = (p, s) => {
    const hub = sneakerHubOf(p, s || sizesOf(p)[0]);
    return hub ? (HUB_LABELS[hub] || hub) : null;
  };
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
  useOnChange(() => { setSplit(emptySplit()); }, [effectiveShop, mode, wantsClothing]);
  // Only coming Back brings it again, and only for the same shop: the shop may have been changed on another screen.
  const [splitShop, setSplitShop] = useKept("AssistantView.splitShop", null);
  useEffect(() => { if (splitShop && splitShop !== effectiveShop) setSplit(emptySplit()); setSplitShop(effectiveShop); }, [effectiveShop]);   // eslint-disable-line react-hooks/exhaustive-deps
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
  const topFound = mode === "sneaker" && !/^\d{3,}$/.test(deferredSearch.trim())
    ? popularTopIds({ items: popularItems, list: filtered, isOut: outHere, query: deferredSearch }).join(",")
    : "";
  // Until the week's list and the hubs' stock are both in, the last settled order (wallOrder.js), so the wall does not re-shuffle.
  const topSettled = popularItems !== null && (onSection2Hubs ? ["hub1", "hub2"] : sectionHubIds).every((hub) => sneakerCellsOf(hub).settled);
  const plainWall = mode === "sneaker" && !deferredSearch.trim() && !splitOn;
  const lastTop = useMemo(() => rememberedTop(effectiveShop), [effectiveShop]);
  const topKey = plainWall && !topSettled && lastTop ? lastTop : topFound;
  useEffect(() => { if (plainWall && topSettled && filtered.length) rememberTop(effectiveShop, topFound); }, [plainWall, topSettled, effectiveShop, topFound, filtered.length]);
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
  const photoGridAll = useMemo(() => (splitShown.priceOrder ? photoGridBase : nameMatchesFirst(photoGridBase, deferredSearch)), [photoGridBase, splitShown.priceOrder, deferredSearch]);
  // Sky: the phone's brand strip narrows that list last, so its order is today's app's.
  const photoGrid = useMemo(() => (phoneStrip ? filterByBrand(photoGridAll, brand) : photoGridAll), [phoneStrip, photoGridAll, brand]);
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
      sectionNet, effectiveStoreMode, servingHubCells, extraHubCells, shopHeld, cart];
    const m = altMemo.current;
    if (m.deps && m.deps.length === deps.length && m.deps.every((d, i) => d === deps[i])) return m.out;
    const out = computeAlternatives(product, size);
    altMemo.current = { deps, out };
    return out;
  };
  // ── CLOTHING, THE SAME WAY (Junid, 25 Dec 2026) ───────────────────────────
  // Same matching (alternativesForSize), same catalogue in memory, and the cells the clothing tiles already read:
  // no new read. A size is offered only while its own tile would be open: units at its hub (or on the shop's own
  // shelf) less what this cart holds. One-size items are only offered against their own category: a perfume is no
  // answer to a cap.
  const isClothing = (p) => (p?.productType || "sneaker") === "clothing";
  const clothingStateOf = (p) => (shopShelfAnswers(p) ? shopHeld
    : onSection2Hubs && servingHub === "hub2" ? hub2CellsState
    : sectionSneaker[clothingHubOf(p.id)]?.state);
  const clothingReady = (p) => { const st = clothingStateOf(p); return !!st && hubReadState(st).ready; };
  const clothingAlternatives = (product, size) => {
    if (!clothingReady(product)) return null;
    // One size, and a bare number (a waist, an age, a belt), mean something only within the same kind of thing.
    const ownKind = clothingSizeKey(size) === "one" || /^\s*\d/.test(String(size));
    const category = effectiveCategoryKey(product);
    const result = alternativesForSize({
      sourceProduct: product,
      neighbours: product[NEIGHBOURS_FIELD],
      requestedSize: size,
      candidates: products,
      sizeKey: clothingSizeKey,
      resolveProduct: (pid) => resolveProductById(pid),
      sizesOf: (p) => (Array.isArray(p.sizes) ? p.sizes : []).filter((x) => x && String(x).trim()).map((x) => (x === "_" ? "Free Size" : x)),
      availabilityKnown: (p) => isClothing(p) && clothingReady(p) && (!ownKind || effectiveCategoryKey(p) === category),
      sizeAvailable: (p, sz) => hubQty(p.id, sz) - clothingInCart(p.id, sz) > 0,
      isSellable: (p) => !isDeactivated(p) && !isMergedAway(p) && Number(p.retailPrice) > 0 && !!String(p.photoUrl || "").trim(),
    });
    // Shoe words ("same shape") are not said about a shirt.
    const why = { b: "Same brand", c: "Same colour", d: "Also in this size" };
    return { ...result, rows: result.rows.map((r) => ({ ...r, why: why[r.tier] || r.why, hubLabel: clothingHubLabelOf(r.product.id) || "" })) };
  };
  const computeAlternatives = (product, size) => {
    if (!product || !size) return null;
    // Clothing reads its cells by its own rule (the clothing lane), so it has its own answer.
    if (isClothing(product)) return clothingAlternatives(product, size);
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
      // The eight the phone sheet and the desktop popup have always shown.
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
  const hasCustomerInCart = cart.some(isCustomerLine);
  // Counts for the action labels: a mixed cart (customer + refill, reachable by
  // switching modes mid-cart) is placed in two steps, so each label should show
  // only the lines its action will actually submit.
  const customerCount     = cart.filter(isCustomerLine).length;
  const refillCount       = cart.length - customerCount;

  const resetSheet = () => { setSelected(null); setPeekSize(null); setPendingSize(""); setNaNote(null); setPendingQty(1); setPendingDisplay(false); setPendingDisplayPartner(false); };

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

  const openCheckout = () => { resetSheet(); showCheckout(); };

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
      finishCheckout();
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
  };

  // The phone's sheets on the sky DNA: white glass inside its own box, a
  // bright rim, the blur inside the sheet — nothing over the photo outside it.
  const sheetStyle = {
    background:"var(--sky-glass-strong)", border:"1px solid var(--sky-rim)",
    borderTopLeftRadius:28, borderTopRightRadius:28, color:"var(--sky-ink)", fontFamily:"var(--sky-font)",
    padding:"1.6rem 1.4rem 1.4rem", width:"100%", maxWidth:"520px", maxHeight:"85vh", overflowY:"auto",
    boxShadow: "inset 0 1px 0 rgba(255,255,255,.9), 0 -12px 24px -6px rgba(0,52,150,.45)",
  };

  // Phase 15: a user assigned to zero stores can't place orders anywhere. Block
  // the whole order surface with a clear message rather than showing an empty
  // store toggle + product grid that would route nowhere.
  if (noStoreAccess) {
    return (
      <div style={{ minHeight:"100vh", background:"#000", color:"#fff", fontFamily:FONT, maxWidth:430, margin:"0 auto",
                    display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:18, padding:"0 28px", textAlign:"center" }}>
        <div style={{ fontSize:40 }}>🔒</div>
        <div style={{ fontSize:18, fontWeight:700 }}>No store assigned</div>
        <div style={{ fontSize:14, color:"rgba(255,255,255,.5)", lineHeight:1.5, maxWidth:300 }}>
          Your account isn't assigned to any store yet, so you can't place orders. Contact an admin to get access.
        </div>
        <button onClick={onExit}
                style={{ marginTop:6, background:"rgba(255,255,255,.06)", border:"1px solid rgba(255,255,255,.15)",
                         borderRadius:10, padding:"10px 18px", color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:FONT }}>
          ← Switch View
        </button>
      </div>
    );
  }

  // The "order placed" card. On the phone it stands in the order view; on a computer that view is not drawn, so the
  // card floats above the workspace (with Reprint slip, the only way to print a slip again).
  const placedBanner = lastOrders.length > 0 && (() => {
    // Clothing now appears in both flows, so key the headline off the
    // refill marker rather than productType (customer clothing → Hub C
    // reads as a normal customer order).
    const isRefill = lastOrders[0].customerName === "Shop Refill";
    const headline = isRefill
      ? `Refill request placed — ${lastOrders.length} line${lastOrders.length > 1 ? "s" : ""}`
      : `${lastOrders.length} order${lastOrders.length > 1 ? "s" : ""} placed for ${lastOrders[0].customerName}`;
    return (
      <div data-testid="orders-placed" className="id-card" style={{ marginBottom:"1.5rem", display:"flex", alignItems:"flex-start", gap:"1rem" }}>
        <div style={{ flex:1 }}>
          <div style={{ color:"var(--sky-good, #4ADE80)", fontWeight:500, marginBottom:"0.3rem", fontSize:"0.9rem" }}>
            {headline}
          </div>
          {lastOrders.map(o => (
            <div key={o.id} style={{ color:"var(--id-quiet, #888)", fontSize:"0.82rem" }}>
              <strong style={{ color:"var(--sky-ink-deep, #ccc)", fontWeight:500 }}>#{o.id}</strong> — {o.productName}{o.size ? ` Sz ${formatSize(o.size, o)}` : ""}{o.qty && o.qty > 1 ? ` × ${o.qty}` : ""}
            </div>
          ))}
        </div>
        <div style={{ display:"flex", flexDirection:"column", alignItems:"flex-end", gap:8 }}>
          <button className="id-chip id-chip--icon id-chip--sm" aria-label="Close" onClick={() => setLastOrders([])}>✕</button>
          {/* Reprint the slip if the auto-print was dismissed or failed — the
              only recovery path for a physical hand-to-customer receipt.
              Desktop-only, matching the auto-print: no thermal printer on phones. */}
          {isDesktop && !isRefill && (
            <button onClick={() => printOrderSlips(lastOrders).catch(err => console.warn("reprint slip failed:", err))}
                    title="Reprint the order slip" className="id-chip id-chip--sm">
              Reprint slip
            </button>
          )}
        </div>
      </div>
    );
  })();
  return (
    <div style={{ minHeight:"100vh", color:"#fff", fontFamily:"var(--sky-font)", maxWidth:880, margin:"0 auto", overflowX:"hidden", paddingBottom: 40 }}>
      {/* Desktop workspace (≥1024px, sneaker + clothing customer orders) —
          full-screen overlay reusing this view's cart + checkout. Phone/iPad
          + CR fall through to the existing layout below. The shared Checkout
          sheet and photo lightbox (rendered later) surface over it. */}
      {/* The tongue-label finder overlay — surfaces over BOTH layouts. */}
      <BtHandoffStatus />
      <DisplaySellPrompt prompt={displaySellPrompt} onOrder={orderDisplayPair} onClose={() => setDisplaySellPrompt(null)}
        onShowAlternatives={() => { const pr = displaySellPrompt; setDisplaySellPrompt(null); pr?.showAlternatives?.(); }} />
      {labelFinderOpen && (
        <AssistantLabelFinder products={base}
          onFound={(p) => { setLabelFinderOpen(false); resetSheet(); setSelected(p); }}
          onClose={() => setLabelFinderOpen(false)} />
      )}
      {isDesktop && !noStoreAccess && (
        <AssistantDesktop
          products={browse} searchResults={ordered} effectiveShop={effectiveShop} availableShops={availableShops}
          brand={brand} setBrand={setBrand}
          deadForOrder={deadForOrder}
          onSelectShop={homeShop ? requestShopSwitch : commitShopDirect} confirmShopLocally={!homeShop} shopRegistry={shopRegistry}
          search={search} setSearch={setSearch} onLabelFind={() => setLabelFinderOpen(true)}
          cart={cart} onQuickAdd={quickAdd} onRemoveOne={removeOneLine} onAddDisplayPartner={addDisplayPartner}
          onAgedDisplay={askAgedDisplay} displaySoldToday={displaySoldToday}
          splitUi={{ split, setSplit, priceOrder: splitShown.priceOrder, loading: splitShown.loading && filtered.length === 0,
                     lastPairIds: splitShown.lastPairIds }}
          onViewPhoto={setFullPhoto} onSwitchView={goHome}
          userEmail={assistantUser?.email || ""} mode={mode} setMode={setMode} wallPreview={wallPreview}
          sizeOnHand={sizeOnHand} hubLabelForSize={hubLabelForSize}
          customerName={customerName} setCustomerName={setCustomerName}
          customerPhone={customerPhone} setCustomerPhone={setCustomerPhone}
          marketingOptIn={marketingOptIn} setMarketingOptIn={setMarketingOptIn}
          submitting={submitting} onPlaceOrder={placeOrders} submitRefusal={submitRefusal}
          customerIndex={customerIndex} onPickCustomer={pickCustomer}
          onAddClothing={addClothingLines} onPlaceRefill={placeRefillRequests}
          onOpenTracking={() => setTrackingOpen(true)} trackingPending={trackingPending}
          hubQty={hubQty} servingHubLabel={HUB_LABELS[servingHub] || servingHub} clothingHubLabelOf={clothingHubLabelOf} sneakerOut={sneakerOut} sneakerOutWhy={sneakerOutWhy} sneakerDisplayInfo={sneakerDisplayInfo} sneakerLoading={sneakerLoading} onQuickViewProduct={setQvSheetProduct}
          alternativesFor={alternativesFor} otherDivision={otherDivision}
          unavailableIds={unavailableIds} unavailableHintFor={unavailableHintFor}
          onAlternativesShown={logAlternativesShown} onAlternativePicked={logAlternativePicked} />
      )}
      {/* Responsive product-grid columns: phone stays 2-up (photo) / 1-up (refill);
          iPad (≥768px) goes 5-up (photo) / 2-up (refill). Fixed counts (not auto-fill)
          so it's exactly 5 across on tablet regardless of orientation. */}
      <style>{`
        .mc-grid-photo  { grid-template-columns: repeat(2, 1fr); }
        .mc-grid-refill { grid-template-columns: 1fr; }
        @media (min-width: 768px) {
          .mc-grid-photo  { grid-template-columns: repeat(5, 1fr); }
          .mc-grid-refill { grid-template-columns: repeat(2, 1fr); }
        }
        /* Siri-style price: all 4 candidate hues mixed into one animated,
           iridescent gradient that drifts across the text. */
        .mc-price-siri {
          background: linear-gradient(90deg, #6E7BFF, #5D8BFF, #8A6DFF, #7F5AF0, #8A6DFF, #5D8BFF, #6E7BFF);
          background-size: 300% 100%;
          -webkit-background-clip: text; background-clip: text;
          -webkit-text-fill-color: transparent; color: transparent;
          animation: mcPriceSiri 4s linear infinite;
        }
        @keyframes mcPriceSiri { from { background-position: 0% 0; } to { background-position: 300% 0; } }
        @media (prefers-reduced-motion: reduce) { .mc-price-siri { animation: none; } }
      `}</style>
      {/* Product mode — Sneakers / Clothing, both CUSTOMER order flows.
          Clothing was restored 2026-07-16, now routed to the universe's CR hub
          (hub2/hub3) with live per-size availability. The CR (manual Clothing
          Refill) option stays RETIRED (owner decision 2026-07-12, engine
          go-live) — the auto-refill engine detects sales and creates refill
          requests itself; the CR plumbing (ClothingCard / addClothingLines /
          placeRefillRequests) is kept intact behind mode==="cr" as the manual
          fallback if automation ever needs bypassing. */}
      {/* THE PHONE ORDER VIEW (design/assistant-phone.png) — header with the
          ASSISTANT pill, Sneakers / Clothing, the store chips, Place order,
          search + camera (the tongue-label scan), two-up podium cards and
          the glass cart bar. Same handlers as before, one component. The
          desktop workspace above is a full-screen overlay and skips it. */}
      {!isDesktop && (
        <AssistantPhone
          mode={mode} onMode={(val) => { setMode(val); resetSheet(); }}
          shops={singleShop ? [] : availableShops} effectiveShop={effectiveShop}
          shopLabel={(id) => labelFor(id, shopRegistry)} onShop={requestShopSwitch}
          search={search} onSearch={setSearch} onScan={() => setLabelFinderOpen(true)}
          products={isRefillMode ? [] : photoGrid} showGrid={!isRefillMode}
          brands={isRefillMode ? null : brandOpts} brand={brand} onBrand={setBrand}
          emptyText={<AssistantEmptyNote poolEmpty={products.length === 0} stockLoading={!!splitShown.loading} splitOn={splitOn}
            searchTyped={!!deferredSearch.trim()} wantsClothing={wantsClothing} />}
          split={isRefillMode ? null : { split, setSplit }} lastPairIds={splitShown.lastPairIds}
          // Its room is kept (nothing to see or read out) until the number is in: a pill that came late pushed every shoe down.
          counter={!isRefillMode && onSection2Hubs ? <DisplaySellCounter sold={displaySoldToday ?? 0} style={displaySoldToday === null ? { visibility: "hidden" } : null} /> : null}
          selectedId={selected?.id || null}
          onOpen={(p) => { resetSheet(); setSelected(p); }}
          // No three-dot on the tiles (Junid, 6 Nov): the admin actions
          // (deactivate / reactivate / merge) moved into the size sheet's header.
          renderDeactivated={(p) => (isDeactivated(p) ? <DeactivatedChip small />
            : unavailableIds.has(p.id) ? <span className="sky-unavail sky-unavail--inline" data-testid="card-unavailable">UNAVAILABLE</span> : null)}
          isDead={deadForOrder}
          who={(assistantUser?.email || "").split("@")[0]}
          onExit={onExit}
          showBar={false}>
          {/* ── Confirmation banner ── */}
          {placedBanner}

          {mode === "cr" && (
            <div style={{ textAlign:"center", fontSize:11, color:"#fff", letterSpacing:"0.3px", padding:"10px 14px 0" }}>
              Store refill — set quantities per size
            </div>
          )}
        </AssistantPhone>
      )}

      {isDesktop && placedBanner && (
        <div role="status" className="orders-placed-desk" style={{ position:"fixed", left:28, bottom:28, zIndex:99970, width:"min(420px, calc(100vw - 56px))" }}>{placedBanner}</div>
      )}

      {cartClearedNote && (
        <div role="status" data-testid="cart-cleared-note"
             style={{ position:"fixed", left:"50%", transform:"translateX(-50%)", bottom:96, zIndex:99980, width:"min(560px, calc(100vw - 28px))", boxSizing:"border-box",
                      padding:"12px 14px", borderRadius:12, display:"flex", gap:10, alignItems:"center",
                      background:"var(--r3-box, rgba(40,26,4,.96))", border:"1px solid rgba(255,159,10,.7)", color:"#fff", fontSize:13.5, boxShadow:"0 10px 24px rgba(0,0,0,.6)" }}>
          <span style={{ flex:1 }}>
            Shop changed to {labelFor(cartClearedNote.to, shopRegistry)} — the {cartClearedNote.n} item{cartClearedNote.n > 1 ? "s" : ""} in the cart for {labelFor(cartClearedNote.from, shopRegistry)} were removed. Add them again if they are for {labelFor(cartClearedNote.to, shopRegistry)}.
          </span>
          <button onClick={() => setCartClearedNote(null)} aria-label="Dismiss"
                  style={{ background:"transparent", border:"none", color:"#fff", cursor:"pointer", fontSize:16 }}>✕</button>
        </div>
      )}
      {/* ── SHOP-SWITCH WARNING MODAL ──────────────────────────────────────────
          Red, blocking, deliberately alarming. Fires when the assistant taps a
          DIFFERENT shop on the toggle. Names the from/to shops in plain words,
          spells out that every future order routes to the new store, and flags
          any cart lines that would go with it. Only "Yes, switch" commits. */}
      {pendingShopSwitch && (
        <ShopSwitchConfirm fromLabel={labelFor(effectiveShop, shopRegistry)} toLabel={labelFor(pendingShopSwitch, shopRegistry)}
                           cartCount={cart.length} onCancel={() => setPendingShopSwitch(null)} onConfirm={confirmShopSwitch} />
      )}

      {/* ── Placement destination confirm ── fires on the FIRST order of a shop-
          session for multi-shop users (see PLACEMENT DESTINATION GUARD). Calmer
          than the red switch modal — it's a routine "confirm where this ships",
          the backstop for a device left on the wrong shop that never switched. */}
      {destConfirm && (
        // On THE ONE OVERLAY (Junid, 6 Nov): readable navy on strong glass, the
        // same copy and the same two actions.
        <SkyConfirm title="Confirm store" confirmLabel={`Send to ${labelFor(effectiveShop, shopRegistry)}`} cancelLabel="Wrong store"
                    icon="pin" testId="dest-confirm" onConfirm={runDestConfirm}
                    onCancel={() => { setDestConfirm(null); hideCheckout(); }}>
          <div>This order ships to <b>{labelFor(effectiveShop, shopRegistry)}</b>.</div>
          <div style={{ marginTop: 8 }}>If the customer is at a different branch, tap <b>Wrong store</b> and switch stores first — otherwise the stock ships to the wrong shop.</div>
        </SkyConfirm>
      )}

      {/* "Track requests" (refill tracking) button REMOVED from the assistant
          view (owner decision 2026-07-16) — the engine's refill requests are
          the warehouse's concern; shop staff don't need the card. The tracking
          page (RefillTrackingPage / trackingOpen) is kept intact below in case
          an entry point ever returns. */}


      {/* Inline cart summary removed (Phase 12B) — the floating bottom bar
          below the screen is now the single cart trigger. Sneaker users still
          see the cart review inside the Checkout sheet. */}

      {/* PRODUCT GRID — Sneakers AND clothing-for-customer use the 2-col
          tappable photo grid + size-picker sheet. CR (Clothing Refill) uses the
          1-col bulk list with inline qty steppers per size.
          SKIPPED ON DESKTOP: AssistantDesktop is a full-screen overlay drawn OVER
          this layout, so both grids used to build on every render — thousands of
          invisible cards re-rendering behind the workspace on each keystroke.
          The sheets below (size picker, checkout, lightbox) are shared and still
          render for both. */}
      {isDesktop || !isRefillMode ? null : filtered.length === 0 ? (
        <div className="sky-panel sky-glass sky-glass--soft" style={{ textAlign:"center", margin:"18px 13px 0", fontSize:14, fontWeight:600 }}>
          No clothing products yet. Add one from Admin.
        </div>
      ) : (
        // Responsive: 1 column on a phone, 2 on iPad (see .mc-grid-refill above).
        <div className="mc-grid-refill" style={{ display:"grid", gap:10, padding:"18px 13px 0" }}>
          {filtered.map(p => (
            <ClothingCard key={p.id} product={p} onAdd={addClothingLines} onViewPhoto={setFullPhoto} allProducts={products} />
          ))}
        </div>
      )}

      {/* ── Size picker: THE BOTTOM SHEET (Junid, 6 Nov — SkySheet) ──
          The grid dims and blurs behind; a solid glass sheet slides up with a
          handle and a close button; drag down, close, Escape or a tap on the
          dimmed area all call resetSheet — the same reset as before. */}
      {selected && (
        <SkySheet onClose={resetSheet} label={selected.name} testId="phone-popup">
            {/* The shoe floating on the left; name, W-code and hub chips, price
                on the right; the admin actions (moved off the tiles) by close. */}
            <SkySheetHead p={selected} onClose={resetSheet}
              onPhoto={selected.photoUrl ? () => setFullPhoto(withStudioFirst(selected, productPhotos(selected))) : null}
              photoTitle={selected.gallery?.length ? `View ${productPhotos(selected).length} photos` : "View full photo"}
              photoCount={selected.gallery?.length > 0 ? productPhotos(selected).length : 0}
              badge={isDeactivated(selected) ? <span className="sky-sheet__dead">DEACTIVATED</span> : null}
              chips={[
                selected.styleCode || null,
                (() => {
                  const clothing = (selected.productType || "sneaker") === "clothing";
                  return (clothing ? clothingHubLabelOf(selected.id) : hubLabelForSize(selected, pendingSize)) || null;
                })(),
                !selected.styleCode && selected.category ? selected.category : null,
              ]}
              price={retailPriceOf(selected) !== null
                ? fmtR(retailPriceOf(selected))
                : <span className="sky-sheet__noprice">No price set</span>}
              actions={<ProductActionsButton product={selected} products={products} />} />

            <div className="sky-sheet__lab">Size</div>
            {/* Long-press a size: its on-hand count (counts are hidden on the pills). */}
            {peekSize && (() => {
              const n = sizeOnHand(selected, peekSize.size, (selected.productType || "sneaker") === "clothing");
              return Number.isFinite(n)
                ? <div className="sky-sheet__peek" role="status" data-testid="size-peek">Size {formatSize(peekSize.size)} · {Math.max(0, n)} available</div>
                : null;
            })()}
            {/* Inline availability note — shows ABOVE the size row when a
                greyed (zero-at-hub) size is tapped or an Add asks for more
                than the hub can still cover. Live: it recomputes remaining
                (hub qty minus cart) every render and hides the moment more
                stock is actually addable than when it was raised. */}
            {naNote && ((selected.productType || "sneaker") === "clothing" || deadForOrder(selected) || naNote.snk) && (() => {
              // Sneaker ✕ note (2026-09-01) — the phone-sheet twin of the
              // quick-view's: tapping a ✕ tile says WHY (empty vs reserved
              // vs already-in-cart). Self-hides once the size frees up.
              if (naNote.snk && !deadForOrder(selected)) {
                // Belt on the toggle's clear: partner mode lifts the grey-out,
                // so the note must never outlive it either way.
                if (pendingDisplayPartner || !sneakerOut(selected, naNote.size)) return null;
                return (
                  <>
                    <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                      {sneakerBlockNoteText(naNote.size, sneakerOutWhy(selected, naNote.size))}
                    </div>
                    {/* THE REASON IS UNCHANGED. This sits BELOW it and adds
                        nothing to what the refusal says — the X gate blocks
                        exactly what it blocked yesterday, and the only new
                        action on this sheet is choosing a different shoe. */}
                    {(() => {
                      // The phone sheet shows eight; log exactly what it shows.
                      const full = alternativesFor(selected, naNote.size);
                      const alt = full && { ...full, rows: full.rows.slice(0, MAX_ALTERNATIVES_SHOWN) };
                      return (
                        <AlternativesStrip key={`${selected.id}|${naNote.size}`} rows={alt ? alt.rows : null}
                                           requestedSize={naNote.size}
                                           onShown={() => logAlternativesShown("sheet", selected, naNote.size, alt)}
                                           onPick={(row) => { logAlternativePicked("sheet", selected, naNote.size, row); pickAlternative(row); }} />
                      );
                    })()}
                    <AvailableAt division={otherDivision} product={selected} size={naNote.size} />
                  </>
                );
              }
              const have = hubQty(selected.id, naNote.size);
              const rem = have - clothingInCart(selected.id, naNote.size);
              // A deactivated product's note never self-hides on stock — stock
              // is not the reason its sizes are blocked.
              if (!deadForOrder(selected) && rem > naNote.left) return null;
              const label = clothingHubLabelOf(selected.id);
              const text = deadForOrder(selected)
                ? `${selected.name} is deactivated — a finished line. Its sizes can't be ordered.`
                : have <= 0
                ? `Size ${formatSize(naNote.size, selected)} isn't available at ${label} right now — it can't be ordered.`
                : rem <= 0
                  ? `Your cart already has all ${have} of size ${formatSize(naNote.size, selected)} that ${label} holds.`
                  : `Only ${rem} more of size ${formatSize(naNote.size, selected)} can be added — ${label} holds ${have}.`;
              return (
                <>
                  <div style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                    {text}
                  </div>
                  {!deadForOrder(selected) && rem <= 0 && <>
                    <AlternativesStrip key={`${selected.id}|${naNote.size}`} rows={alternativesFor(selected, naNote.size)?.rows ?? null}
                                       requestedSize={naNote.size} onPick={pickAlternative} />
                    <AvailableAt division={otherDivision} product={selected} size={naNote.size} />
                  </>}
                </>
              );
            })()}
            {/* An unavailable product (every size out at this shop's own hub):
                say so before a size is tapped, and say what a tap will do. */}
            {!pendingDisplayPartner && (selected.productType || "sneaker") !== "clothing" && !deadForOrder(selected)
              && selectedSizes.some((sz) => sneakerLoading(selected, sz)) && (
              <div data-testid="sheet-stock-loading" style={SIZE_LOADING_NOTE_STYLE}>Checking stock…</div>
            )}
            {!naNote && !pendingDisplayPartner && unavailableIds.has(selected.id) && (
              <div data-testid="sheet-unavailable" style={{ background:"rgba(255,170,40,.1)", border:"1px solid rgba(255,170,40,.35)", color:"#FFC46B", borderRadius:10, padding:"9px 12px", fontSize:"0.82rem", fontWeight:600, marginBottom:"0.65rem" }}>
                {unavailableHintFor(selected)}
              </div>
            )}
            <div className="sky-szgrid" style={{ display:"flex", gap:"0.5rem", flexWrap:"wrap", marginBottom:"1.25rem" }}>
              {selectedSizes.map(s => {
                // Clothing sizes the serving hub has ZERO of are greyed out and
                // not selectable — tapping one raises the note above instead of
                // silently ordering into nothing. Hub 1 sneakers get the same
                // treatment from the shared availability resolver (✕, truly
                // not tappable) — Hub 1 and, since 2026-09-05, Hub 2; hub3
                // sneakers stay untouched, and the deactivation rule (#445)
                // disables everywhere. A Display
                // Partner request EXISTS to ask for what Hub 1 lacks (it
                // becomes a request, not a pull), so the partner toggle lifts
                // the ✕ — the addToCart belt has the same exemption.
                const clothing = (selected.productType || "sneaker") === "clothing";
                // S70: a size still loading is never drawn ✕ ("no size").
                const sizeLoading = !clothing && !pendingDisplayPartner && !deadForOrder(selected) && sneakerLoading(selected, s);
                const snkOut = !clothing && !pendingDisplayPartner && !deadForOrder(selected) && !sizeLoading && sneakerOut(selected, s);
                const out = orderSizeOut(selected, { clothingOrder: clothing, hubQty: hubQty(selected.id, s), deactivated: deadForOrder(selected) }) || snkOut;
                // ── THE MARKER IS INFORMATIONAL, FULL STOP ──────────────
                // Any AVAILABLE size that has a unit standing on a floor
                // carries the corner glyph. It says so and nothing else: the
                // tile selects, adds and steps exactly like an unmarked one,
                // and availability is governed by quantity through sneakerOut
                // alone. A display pair IS hub stock (#324), so one pair out
                // on a wall must never cost the shop the other three in the
                // box — which is precisely what the old divert did.
                // S95 (Junid, 17 Dec 2026) REVERSES the old "never on a ✕ tile"
                // rule: a size with no stock but a LIVE display pair on a wall
                // keeps its dashed ✕ look AND carries the glyph, because the
                // pair is standing in a shop and may be sold. The ✕ still wins
                // for ordering: the size can never be added as a plain order.
                // Do not put the old rule back.
                // S95: the sign IS drawn on an out size (Junid, 17 Dec 2026).
                const dispInfo = !clothing && !deadForOrder(selected)
                  ? sneakerDisplayInfo(selected, s, out) : null;
                return (
                  // No `disabled` on a ✕ tile: the tap must land so it can
                  // raise the why-note below (selection is still blocked by
                  // the `out` guard in the handler). aria keeps the truth.
                  <button key={s} aria-disabled={out && pendingSize !== s} aria-pressed={pendingSize === s} className="sky-szq"
                    onPointerDown={() => startSizePeek(s)} onPointerUp={endSizePeek} onPointerLeave={endSizePeek} onPointerCancel={endSizePeek}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      // A long press only shows the count; it never selects.
                      if (sizePeekFired.current) { sizePeekFired.current = false; return; }
                      // Tapping the ALREADY-SELECTED size deselects it — a
                      // mis-tapped size was otherwise stuck (owner bug report
                      // 2026-08-26; it matters most on a size-optional Display
                      // Partner request). It stays tappable even when the size
                      // went ✕ while selected (the disabled attr exempts the
                      // selected size for exactly this escape).
                      if (pendingSize === s) {
                        setNaNote(null); setPendingSize("");
                        return;
                      }
                      // A sneaker ✕ tap raises the why-note (snk flag) —
                      // reserved stock must not read as "size doesn't exist".
                      if (sizeLoading) return;   // stock still loading: no order on a guess
                      if (out && snkOut && dispInfo && askAgedDisplay(selected, s, () => setNaNote({ size: s, left: 0, snk: true }))) { setNaNote(null); return; }
                      if (out) { setNaNote(clothing || deadForOrder(selected) ? { size: s, left: 0 } : { size: s, left: 0, snk: true }); return; }
                      if (!pendingDisplayPartner && askAgedDisplay(selected, s)) { setNaNote(null); return; }
                      setNaNote(null); setPendingSize(s);
                    }}
                    style={out
                      // THE GLYPH IS GONE (owner spec 2026-09-06). The
                      // container alone carries the signal now, and it was
                      // widened to carry it: dashed instead of solid, grey
                      // instead of blue, faintly filled instead of transparent,
                      // and dimmer text — four independent differences, pinned
                      // by sizeChipTheme.test.js so a later edit cannot quietly
                      // converge them. The size number reads clearly, which is
                      // the whole reason the glyph could go.
                      ? phoneSizeChipStyle({ out: true, selected: pendingSize === s })
                      // ONE STYLE FOR EVERY AVAILABLE CHIP — marked or not.
                      // The glyph is the whole difference.
                      : sizeLoading ? { ...phoneSizeChipStyle({ out: false, selected: false }), ...SIZE_LOADING_STYLE }
                      : phoneSizeChipStyle({ out: false, selected: pendingSize === s })}
                    aria-busy={sizeLoading || undefined} title={sizeLoading ? "Checking stock…" : undefined}>
                    {kidsBothLabel(s, selected) ?? <SizeTag size={s} item={selected} />}{snkOut && sneakerOutWhy(selected, s).reservedHolders?.length ? <span style={{ display:"block", fontSize:"0.58rem", fontWeight:700, letterSpacing:".04em", lineHeight:1.1, marginTop:2, opacity:.85 }}>Reserved</span> : null}{(() => {
                      // On-hand at the serving hub, read off the cells this
                      // screen already streams. Display only; gates nothing.
                      const n = sizeOnHand(selected, s, clothing);
                      return Number.isFinite(n) ? <span className="sky-szq__n" data-contrast-check="">{Math.max(0, n)}</span> : null;
                    })()}{snkOut ? <span className="sr-only" style={{ position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)", whiteSpace:"nowrap" }}>not available</span> : null}
                    {dispInfo ? (
                      <span aria-label="this size is on a display" style={{ position:"absolute", top:2, right:3, lineHeight:1 }}>
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.75)" strokeWidth="3"><rect x="3" y="5" width="18" height="12" rx="2"/><line x1="12" y1="17" x2="12" y2="21"/><line x1="8" y1="21" x2="16" y2="21"/></svg>
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Quantity stepper — same-size, multiple-pair shortcut. Pushes
                N identical cart lines on Add to Cart (one box per pair). */}
            <SkyStepperRow value={pendingQty}
              onDec={() => setPendingQty(q => Math.max(1, q - 1))} decDisabled={pendingQty <= 1}
              onInc={() => setPendingQty(q => Math.min(10, q + 1))} incDisabled={pendingQty >= 10} />

            {/* Display Partner request — sneakers only (it routes to Hub 1, which
                clothing can't use). Hidden for clothing customer orders. */}
            {(selected.productType || "sneaker") !== "clothing" && (
            // The Display Partner (Optional) ROW with a chevron (Junid, 6 Nov) —
            // the same toggle, the same flag; pressed, it reads "Requested ✓".
            <button type="button" className="sky-sheet__dp" aria-pressed={pendingDisplayPartner} data-contrast-exempt=""
              onClick={() => {
                  setPendingDisplayPartner(v => !v);
                  // Partner mode lifts every ✕ — a lingering "can't be
                  // ordered" note would contradict the now-selectable tiles.
                  setNaNote(null);
                }}>
              <span className="sky-sheet__dpt">Display Partner <em>(Optional)</em>
                <small>{pendingDisplayPartner ? "Requested — tap to cancel" : "Request Display Partner"}</small></span>
              {pendingDisplayPartner
                ? <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                : <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>}
            </button>
            )}

            {(() => {
              const canAdd = !!(pendingSize || pendingDisplayPartner);
              const qtyOnly = pendingSize && !pendingDisplayPartner;
              // Display Partner adds exactly one cart line regardless of pendingQty
              // (addToCart forces reps=1 — one-off by nature). Drop the "N ×"
              // prefix so the CTA doesn't promise a quantity the cart will ignore.
              const btnLabel = pendingDisplayPartner
                ? (pendingSize
                    ? `Add Size ${formatSize(pendingSize, selected)} + Display Partner to Cart`
                    : "Add Display Partner Request to Cart")
                : pendingSize
                  ? (qtyOnly && pendingQty > 1
                      ? `Add ${pendingQty} × Size ${formatSize(pendingSize, selected)} to Cart`
                      : `Add Size ${formatSize(pendingSize, selected)} to Cart`)
                  : ((selected.productType || "sneaker") === "clothing" ? "Select a size" : "Select a size or display option");
              return (
                <button onClick={addToCart} disabled={!canAdd} className="sky-primary sky-sheet__add"
                  style={{ width:"100%", ...bBlue, borderRadius:"10px", padding:"0.9rem", fontSize:"1rem", marginBottom:"0.65rem", opacity:canAdd?1:0.4, cursor:canAdd?"pointer":"not-allowed" }}>
                  {btnLabel}
                </button>
              );
            })()}

            {cart.length > 0 && (
              <button onClick={() => { resetSheet(); (hasCustomerInCart ? openCheckout() : placeRefillRequests()); }}
                className="sky-secondary"
                style={{ width:"100%", ...bGhost, borderRadius:"10px", padding:"0.75rem", fontSize:"0.95rem" }}>
                {hasCustomerInCart
                  ? `Checkout (${customerCount} item${customerCount > 1 ? "s" : ""}) →`
                  : `Place Refill Request (${refillCount} item${refillCount > 1 ? "s" : ""}) →`}
              </button>
            )}
        </SkySheet>
      )}

      {/* ── Checkout bottom sheet ── */}
      {checkoutOpen && (
        /* A swipe or flick down, a tap outside and the ✕ all just hide it: nothing typed is lost, nothing is written. */
        <DragSheet zIndex={1000} onDim={hideCheckout} canClose={!submitting} style={sheetStyle}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"1.25rem" }}>
              <span style={{ fontWeight:"800", fontSize:"1.2rem" }}>Checkout</span>
              <button onClick={hideCheckout} aria-label="Close" style={{ ...bGray, borderRadius:"50%", width:"32px", height:"32px", padding:0, display:"flex", alignItems:"center", justifyContent:"center" }}>✕</button>
            </div>

            {/* Cart review */}
            <div style={{ background:"rgba(60,110,255,.04)", borderRadius:"12px", padding:"0.85rem 1rem", marginBottom:"1.25rem", border:BORDER }}>
              <div style={{ color:"#555", fontSize:"0.72rem", marginBottom:"0.5rem", textTransform:"uppercase", letterSpacing:"0.08em" }}>Order Summary</div>
              {/* Only the lines this Checkout will place (sneakers + clothing
                  customer). Clothing refill lines stay in the cart for the
                  Place Refill Request bar, so they're not listed here. Remove
                  by index against the full cart to delete the right line. */}
              {cart.map((item, idx) => ({ item, idx })).filter(({ item }) => isCustomerLine(item)).map(({ item, idx }, i, arr) => (
                <div key={idx} style={{ display:"flex", alignItems:"center", gap:"0.75rem", padding:"0.45rem 0", borderBottom: i < arr.length-1 ? "1px solid rgba(60,110,255,.06)" : "none" }}>
                  {item.product.photoUrl
                    ? <StudioPhoto product={item.product} style={{ width:34, height:34, objectFit:"cover", borderRadius:6, flexShrink:0 }}
                        fallback={<PrimaryPhoto product={item.product} alt="" style={{ width:34, height:34, objectFit:"cover", borderRadius:6, flexShrink:0 }} />} />
                    : <span style={{ fontSize:"1.3rem", flexShrink:0 }}>{item.product.photo}</span>}
                  <span style={{ flex:1, color:"#ccc", fontSize:"0.87rem" }}>{item.product.name}</span>
                  <span style={{ color:BLUE_L, fontWeight:"700", fontSize:"0.87rem", flexShrink:0 }}>{item.size ? `Sz ${kidsBothLabel(item.size, item.product) ?? item.size}` : "Display"}{item.qty > 1 ? ` × ${item.qty}` : ""}</span>
                  <button onClick={() => removeFromCart(idx)} style={{ background:"transparent", border:"none", color:"#444", cursor:"pointer", fontSize:"0.9rem", flexShrink:0 }}>✕</button>
                </div>
              ))}
            </div>

            <div style={{ marginBottom:"1rem", position:"relative" }}>
              <div style={{ color:"#888", fontSize:"0.78rem", marginBottom:"0.4rem" }}>Customer Name *</div>
              <input placeholder="e.g. Ahmed" value={customerName}
                     onChange={e => { setCustomerName(e.target.value); setNameDropdownOpen(true); }}
                     onFocus={() => setNameDropdownOpen(true)}
                     onBlur={() => setTimeout(() => setNameDropdownOpen(false), 150)}
                     style={inputStyle} />
              {nameDropdownOpen && (
                <CustomerSuggestionDropdown
                  query={customerName} mode="name" phone={customerPhone} customers={customerIndex}
                  onPick={pickCustomer}
                  onAddNew={() => setNameDropdownOpen(false)}
                />
              )}
            </div>
            <div style={{ marginBottom:"1rem", position:"relative" }}>
              <div style={{ color:"#888", fontSize:"0.78rem", marginBottom:"0.4rem" }}>Phone *</div>
              {/* Required for customer orders. Input is restricted to digits and
                  capped at 10 so a short/overlong number can't be entered; it
                  must be the standard 10-digit SA mobile starting with 0. */}
              <input placeholder="0712345678" inputMode="numeric" maxLength={10} value={customerPhone}
                     onChange={e => { setCustomerPhone(e.target.value.replace(/\D/g, "").slice(0, 10)); setPhoneDropdownOpen(true); }}
                     onFocus={() => setPhoneDropdownOpen(true)}
                     onBlur={() => setTimeout(() => setPhoneDropdownOpen(false), 150)}
                     style={inputStyle} />
              {phoneDropdownOpen && (
                <CustomerSuggestionDropdown
                  query={customerPhone} mode="phone" customers={customerIndex}
                  onPick={pickCustomer}
                  onAddNew={() => setPhoneDropdownOpen(false)}
                />
              )}
              {customerPhone && !isValidLocalSAPhone(customerPhone) && (
                <div style={{ color:"#FF6B6B", fontSize:"0.72rem", marginTop:"0.35rem" }}>
                  Enter a 10-digit number starting with 0 (e.g. 0712345678).
                </div>
              )}
            </div>
            <label className="ck-deals" style={{ display:"flex", alignItems:"center", gap:"0.6rem", marginBottom:"1.5rem", cursor:"pointer", padding:"0.75rem 1rem", background:"rgba(60,110,255,.04)", borderRadius:"10px", border:BORDER }}>
              <input type="checkbox" checked={marketingOptIn} onChange={e => setMarketingOptIn(e.target.checked)}
                style={{ width:18, height:18, accentColor:BLUE, cursor:"pointer" }} />
              <span style={{ color:"#ccc", fontSize:"0.88rem" }}>Customer wants to receive Marathon Club deals?</span>
            </label>

            {(() => {
              // Button label reflects the qty shortcut: if every cart line
              // is the same product + size (the "3 pairs of size 8" case),
              // show "Place order — size 8 × 3". Mixed carts fall back to
              // the count.
              // Count only the lines this Checkout places (sneakers + clothing
              // customer); clothing refill lines are placed separately.
              const customerLines = cart.filter(isCustomerLine);
              const sample = customerLines[0];
              const singleSku = sample && customerLines.every(it =>
                it.product?.id === sample.product?.id &&
                it.size === sample.size &&
                !it.requestDisplay && !it.requestDisplayPartner
              );
              const n = customerLines.length;
              const phoneOk = isValidLocalSAPhone(customerPhone);
              const canPlace = customerName && phoneOk && customerLines.length && !submitting;
              // Multi-shop users see the destination shop on the button itself —
              // a persistent, un-missable reminder of where this order ships.
              const shopTag = singleShop ? "" : ` · ${labelFor(effectiveShop, shopRegistry)}`;
              const placeLabel = !customerName
                ? "Enter customer name"
                : !phoneOk
                  ? "Enter a valid phone number"
                  : singleSku && sample.size
                    ? (n > 1 ? `Place order${shopTag} — size ${formatSize(sample.size, sample.product)} × ${n}` : `Place order${shopTag} — size ${formatSize(sample.size, sample.product)}`)
                    : `Place ${n} Order${n > 1 ? "s" : ""}${shopTag} →`;
              return (<>
                {submitRefusal && <div role="alert" style={SUBMIT_REFUSAL_STYLE}>{submitRefusal}</div>}
                <button onClick={() => placeOrders()} disabled={!canPlace}
                  style={{ ...bBlue, borderRadius:"10px", padding:"0.9rem 2rem", fontSize:"1rem", width:"100%", opacity:canPlace?1:0.4, cursor:canPlace?"pointer":"not-allowed" }}>
                  {submitting ? "Placing orders…" : placeLabel}
                </button>
              </>);
            })()}
        </DragSheet>
      )}

      {/* ── Refill tracking page ── full-screen, opened from the CR tab button.
          Rendered below the lightbox so photo taps inside it still enlarge. */}
      {trackingOpen && (
        <RefillTrackingPage orders={orders} shop={effectiveShop} registry={shopRegistry}
                            products={products} onViewPhoto={setFullPhoto} onClose={() => setTrackingOpen(false)} />
      )}

      {/* ── Full-photo lightbox ── tap a product photo to see the complete,
          uncropped image; tap anywhere (or ✕) to dismiss. */}
      {fullPhoto && <GalleryLightbox photos={fullPhoto} onClose={() => setFullPhoto(null)} />}

      {/* ── Phase 12B: Floating cart trigger ── (desktop has its own drawer) */}
      {/* THE GLASS CART BAR (design/assistant-phone.png): cart icon, item count
          and the order button — a slim bar that appears only once something
          is in the cart (Junid 5 Nov). Same button, same handler as the old
          floating bar: checkout, or (a refill-only cart) place the refill request. */}
      {!checkoutOpen && !selected && !isDesktop && cart.length > 0 && (
        <div className="sky-bottombar sky-glass sky-sheen" data-testid="sky-cartbar">
          <IconCart width={22} height={22} />
          <span className="sky-bottombar__div" aria-hidden="true" />
          <span style={{ fontSize:14, fontWeight:800 }}>{hasCustomerInCart ? customerCount : cart.length} item{(hasCustomerInCart ? customerCount : cart.length) === 1 ? "" : "s"}</span>
            <button
              onClick={hasCustomerInCart ? openCheckout : () => placeRefillRequests()}
              disabled={submitting || cart.length === 0}
              className="sky-bottombar__cta sky-solid">
              <span>
                {submitting
                  ? (hasCustomerInCart ? "Placing orders…" : "Placing refill…")
                  : (hasCustomerInCart || cart.length === 0
                      ? "View order"
                      : `Place Refill Request (${refillCount})${singleShop ? "" : ` · ${labelFor(effectiveShop, shopRegistry)}`}`)
                }
              </span>
            </button>
        </div>
      )}

    </div>
  );
}
export default AssistantView;
