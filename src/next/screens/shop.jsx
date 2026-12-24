// ─── TAKING AN ORDER (S145-REDESIGN) ─────────────────────────────────────────
// Product, size, Add, Checkout, name and phone, Place: the same taps as today.
// Every rule and every write is the engine's (engine/assistant.jsx); this file
// only draws it and calls the same functions the old screen calls.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { matchCustomers, productPhotos } from "../../engine/core";
import { DISPLAY_SELL_TARGET } from "../../components/stock/displaySellCore";
import { MAX_ALTERNATIVES_SHOWN } from "../../components/stock/alternativesCore";
import { ProductActionSheet, useCanRetireProducts } from "../../components/stock/ProductActions.jsx";
import { labelFor } from "../../components/stock/locations";
import { AssistantEmptyNote } from "../../components/assistant/AssistantEmptyNote";
import { emptySplit, isSplitActive } from "../../components/assistant/splitSearchCore";
import { hasSlipScope } from "../../components/cardrecon/slipScope";
import { usePrefetchSlipTerminals } from "../../components/cardrecon/slipTerminals";
import { nameSuggestionsAllowed } from "../../components/assistant/nameSuggestionRule";
import { sneakerBlockNoteText } from "../../components/assistant/assistantOrderModel";
import { withStudioFirst } from "../../components/assistant/StudioPhoto.jsx";
import { SizeTag } from "../../components/SizeTag";
import BtHandoffStatus from "../../btHandoff/BtHandoffStatus.jsx";
import { printOrderSlips } from "../../print/orderSlip";
import { isDeactivated, orderSizeOut } from "../../utils/deactivation";
import { kidsBothLabel } from "../../utils/kidsSizeChart";
import { isValidLocalSAPhone } from "../../utils/phone";
import { retailPriceOf } from "../../utils/retailPrice";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot, useShop } from "../engine";
import { ActionSheet, Alert, Button, Icon, IconButton, Menu, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, Stepper, Switch, cx } from "../kit";
import { useNav, useScreen } from "../nav";
import { canTogglePreview, isWallPreviewFromUrl, setWallPreview } from "../../components/assistant/orderViewPreview";
import { useWallManifest } from "../../components/assistant/wallTiles.js";
import { alternativeSelection } from "../../components/stock/alternativesCore";
import { Avatar, Photos, ProductPic, useGrow } from "./shared";
import { OrderSide, PhotoWall, ShopChoice, WideList, addFromWindow, altPlace, isWide, onWall, once, useActionsProduct, useWideKeys, viewList } from "./shop-wide";
import { BrandAndSort, useWideList } from "./shop-wide-list";
import { useHeldOrder, useOrderAnswered } from "./shoplist";
import { mayPair } from "../till";
import { writeSwitch } from "../writes";

// What this screen can do that is switched on for live data one by one: a key is true only with a passed same-writes
// test AND a review. Not in the list = off: productActions, slipAgain, refillRequest, orderWide.
// displayPairSell: slice-off.mjs, 24 Dec; review a0b2, 24 Dec.
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);   // shop-wide.jsx asks it too: "orderWide" is the whole wide screen

const isClothing = (p) => (p?.productType || "sneaker") === "clothing";
const money = (n) => `R${n.toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const sizeText = (s, p) => kidsBothLabel(s, p) ?? <SizeTag size={s} item={p} />;

export function ShopBrowse() {
  const S = useShop();
  if (!S) return <Page title="Order" trail={<Avatar />}><SkeletonRows n={8} photo={76} /></Page>;
  if (S.noStoreAccess) return <Page title="Order" trail={<Avatar />}><State icon="shop" title="No store assigned" text="Your account isn't assigned to any store yet, so you can't place orders. Contact an admin to get access." /></Page>;
  return <Browse S={S} />;
}

function Browse({ S }) {
  const app = useRoot(), nav = useNav(), scr = useScreen();
  // Card Slip: today's home starts its small read before the tap; so does this one, for the same people.
  usePrefetchSlipTerminals(scr.active && !!app?.access.canOpen("shop.cardslip") && hasSlipScope(app.permRecord), app?.authUser?.uid);
  const [shops, setShops] = useState(false);
  const shopName = labelFor(S.effectiveShop, S.shopRegistry);
  const answered = useOrderAnswered(S), w = useWideList(S, useHeldOrder(S, answered, scr.active), answered), list = w.list;
  const [n, end] = useGrow(list.length, `${S.mode}|${S.deferredSearch}|${w.brand}|${w.sort}`);
  const top = useRef(null);
  useEffect(() => { top.current?.closest(".nx-scroll")?.scrollTo(0, 0); }, [S.deferredSearch, S.mode, S.lastOrders, w.brand, w.sort]);
  const open = S.split?.open, splitOn = open || isSplitActive(S.split);
  // Which of the open photos is the product's own: the viewer then says Studio or Original, as today's pair does.
  const original = useMemo(() => S.fullPhoto?.find((u) => (app?.products || []).some((p) => p.photoUrl === u)) || null, [S.fullPhoto]);   // eslint-disable-line react-hooks/exhaustive-deps
  // What Merge may offer, as today: on a computer only what this wall can show (App.jsx, AssistantDesktop products={browse}), on a phone everything.
  const mergeList = (S.isDesktop ? S.browse : app?.products) || [];
  const wide = isWide(S), wall = onWall(S), searchBox = useRef(null); useWideKeys(wide && scr.active, searchBox);
  // The photo wall has no brand, size and price search: one left open on the list is not carried onto it unseen, as today.
  useEffect(() => { if (wall && splitOn) S.setSplit(emptySplit()); }, [wall, splitOn]);   // eslint-disable-line react-hooks/exhaustive-deps
  const kinds = <Segmented label="What to show" value={S.mode} onChange={(v) => { S.setMode(v); S.resetSheet(); }} options={[["sneaker", "Sneakers"], ["clothing", "Clothing"]]} />;
  return (
    <>
      <Page title="Order" stick={1} side={wide && <OrderSide S={S} />}
        context={S.singleShop || wide ? <span className="nx-context nx-l2" style={{ color: "var(--m-l2)" }}>{shopName}</span>
          : <button type="button" className="nx-context" onClick={() => setShops(true)} aria-label={`Ordering for ${shopName}. Change shop`}>{shopName}<Icon name="down" size={15} /></button>}
        trail={<>
          <IconButton icon="camera" label="Find by the tongue label" onClick={() => nav.push("shop.label")} />
          <Menu items={[
            { text: "Sale Re-tag List", icon: "tag", onClick: () => nav.push("shop.retag") },
            app?.access.canOpen("shop.checks") && { text: "Display Checks", icon: "check", onClick: () => nav.push("shop.checks") },
            app?.access.canOpen("shop.cardslip") && { text: "Card Slip", icon: "card", onClick: () => nav.push("shop.cardslip") },
            // It loads the page again, and the cart is only in this one: so not while there is something in it.
            wide && (canTogglePreview(S.assistantUser?.email) || (S.wallPreview && isWallPreviewFromUrl())) && { text: S.wallPreview ? "Back to the List" : "Photo Wall", icon: "grid", disabled: S.cart.length > 0, onClick: () => setWallPreview(!S.wallPreview) },
            { text: "Shop Settings", icon: "gear", gap: true, onClick: () => nav.push("shop.settings") },
          ]} />
          <Avatar />
        </>}
        under={<>
          {/* On a computer the search stands last, so the Tab key goes from it to brand, sort and the first product. */}
          {wide && <><ShopChoice S={S} />{kinds}</>}
          <div className={wide ? "nx-wtools" : undefined}><Search inputRef={searchBox} value={S.search} onChange={S.setSearch} placeholder={S.wantsClothing ? "Search clothing" : "Search sneakers"}>
            {!wall && <IconButton icon="sliders" size={20} label={open ? "Hide the brand, size and price search" : "Show the brand, size and price search"} aria-pressed={open} data-on={splitOn ? "" : undefined} data-testid="filter-button" onClick={() => S.setSplit(open ? emptySplit() : { ...emptySplit(), open: true })} />}
          </Search>{w.on && <BrandAndSort w={w} />}</div>
          {!wide && kinds}
          {open && !wall && <div className="nx-search" data-testid="split-bar" style={{ gap: 8 }}>
            <label className="nx-search__f" style={{ flex: 1.5 }}><input data-testid="split-left" aria-label="Brand and size" placeholder="Brand, size" autoComplete="off" autoCorrect="off" value={S.split.left} onChange={(e) => S.setSplit({ ...S.split, left: e.target.value })} /></label>
            <label className="nx-search__f"><span className="nx-l3">R</span><input data-testid="split-right" aria-label="Price" placeholder="Price" inputMode="decimal" pattern="[0-9]*" autoComplete="off" value={S.split.right} onChange={(e) => S.setSplit({ ...S.split, right: e.target.value })} /></label>
          </div>}
        </>}>
        <div ref={top} />
        {mayPair() && <BtHandoffStatus />}
        {S.cartClearedNote && <Note icon="info" onClose={() => S.setCartClearedNote(null)}>Shop changed to {labelFor(S.cartClearedNote.to, S.shopRegistry)}. The {plural(S.cartClearedNote.n, "item")} in the cart for {labelFor(S.cartClearedNote.from, S.shopRegistry)} were removed. Add them again if they are for {labelFor(S.cartClearedNote.to, S.shopRegistry)}.</Note>}
        <Placed S={S} />
        {/* its height is there before the number is, so the list never steps down */}
        {!!list.length && <div className={cx("nx-t-fn", S.displaySoldToday >= DISPLAY_SELL_TARGET ? "nx-green" : "nx-l2")} style={{ minHeight: 24, padding: "0 var(--m-side) 6px" }}>{Number.isFinite(S.displaySoldToday) && <span data-testid="display-sell-counter">Display pairs today {S.displaySoldToday} of {DISPLAY_SELL_TARGET}</span>}{wide && <span className="nx-l2 nx-num" data-testid="product-count" style={{ float: "right" }}>{plural(list.length, "product")}{n < list.length ? `, showing ${n}` : ""}</span>}</div>}
        {S.filtered.length === 0
          ? (S.products?.length === 0 || app?.products?.length === 0 || S.splitShown.loading ? <><SkeletonRows n={8} photo={76} /><p className="nx-t-fn nx-l2" style={{ textAlign: "center" }}><EmptyNote S={S} app={app} /></p></>
            : <State icon="search" title={<EmptyNote S={S} app={app} />} action={S.search || splitOn ? { text: "Clear Search", onClick: () => { S.setSearch(""); S.setSplit(emptySplit()); } } : null} />)
          : !answered ? <SkeletonRows n={8} photo={76} />
          : !list.length ? <State icon="search" title="No products match." action={{ text: "Show All Brands", onClick: () => w.setBrand("All") }} />
          : wall ? <><PhotoWall S={S} list={list.slice(0, n)} />{end}</>
          : wide ? <><WideList S={S} list={list.slice(0, n)} products={mergeList} />{end}</>
          : <div role="list">{list.slice(0, n).map((p) => <ProductRow key={p.id} p={p} S={S} />)}{end}</div>}
      </Page>
      <ActionSheet open={shops} onClose={() => setShops(false)} title="Which shop is this order for?" items={S.availableShops.map((s) => ({ key: s.id, text: labelFor(s.id, S.shopRegistry), check: s.id === S.effectiveShop, onClick: () => S.requestShopSwitch(s.id) }))} />
      <SizeSheet S={S} products={mergeList} catalogue={app?.products || []} />
      <Checkout S={S} />
      <ShopAlerts S={S} />
      <Photos photos={S.fullPhoto} original={original} onClose={() => S.setFullPhoto(null)} />
      {scr.active && !(wide && !S.refillCount) && <CartBar S={S} shopName={shopName} />}
    </>
  );
}
const EmptyNote = ({ S, app }) => <AssistantEmptyNote poolEmpty={!app?.products?.length} stockLoading={!!S.splitShown.loading} splitOn={S.splitOn} searchTyped={!!S.deferredSearch.trim()} wantsClothing={S.wantsClothing} />;
const Note = ({ icon, onClose, children, tone }) => <div className="nx-note" role="status"><Icon name={icon} size={20} className={tone || "nx-l2"} /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{children}</div>{onClose && <IconButton icon="close" size={16} label="Dismiss" onClick={onClose} style={{ margin: "-12px -12px -12px 0", color: "var(--m-l2)" }} />}</div>;

/** What was just placed, with its numbers: staff read them to the customer. */
function Placed({ S }) {
  const o = S.lastOrders; if (!o.length) return null;
  const refill = o[0].customerName === "Shop Refill";
  return (
    <div data-testid="order-placed">
      <Note icon="check" tone="nx-green" onClose={() => S.setLastOrders([])}>
        <div className="nx-t-h">{refill ? `Refill request placed, ${plural(o.length, "line")}` : `${plural(o.length, "order")} placed for ${o[0].customerName}`}</div>
        {o.map((x) => <div key={x.id} className="nx-l2 nx-t-fn" style={{ paddingTop: 2 }}><b style={{ color: "var(--m-l1)" }}>{x.id}</b>  {x.productName}{x.size ? `, size ${formatSize(x.size, x)}` : ""}{x.qty > 1 ? ` × ${x.qty}` : ""}</div>)}
        {S.isDesktop && !refill && mayWrite("slipAgain") && <button type="button" className="nx-amber" style={{ minHeight: 44, font: "inherit", background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={() => { if (mayWrite("slipAgain")) printOrderSlips(o).catch((e) => console.warn("reprint slip failed:", e)); }}>Print the Slip Again</button>}
      </Note>
    </div>
  );
}

const ProductRow = ({ p, S }) => {
  const out = S.unavailableIds.has(p.id), dead = S.deadForOrder(p), price = retailPriceOf(p), shots = productPhotos(p);
  const say = dead ? "Deactivated, no sizes on offer" : out ? (isClothing(p) ? "No sizes right now" : "Tap for similar") : S.splitShown.lastPairIds.has(p.id) ? "Display pair only" : null;
  return (
    <div role="listitem" className="nx-item nx-prow" style={{ "--nx-ph": "76px" }} data-product={p.id}>
      <button type="button" className="nx-item__tap" aria-label={p.name} onClick={() => { S.resetSheet(); S.setSelected(p); }} />
      <ProductPic product={p} size={76} dim={out} />
      <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <span className="nx-clip2" style={{ lineHeight: "1.3125rem" }}>{p.name}</span>
        <span className="nx-t-sub nx-num" style={{ fontWeight: 600 }}>{price !== null ? money(price) : <span className="nx-l3" style={{ fontWeight: 400 }}>No price set</span>}{isDeactivated(p) && !dead ? <span className="nx-l3" style={{ fontWeight: 400 }}>  Deactivated</span> : null}</span>
        {say && <span className={cx("nx-t-fn", dead ? "nx-l3" : "nx-yellow")} data-testid={out ? "card-unavailable" : undefined}>{say}</span>}
      </span>
      {p.photoUrl && <button type="button" className="nx-ib" style={{ color: "var(--m-l3)", marginRight: -12 }} aria-label={shots.length > 1 ? `View ${shots.length} photos` : "View full photo"} onClick={() => S.setFullPhoto(withStudioFirst(p, shots))}><Icon name={shots.length > 1 ? "photos" : "expand"} size={20} /></button>}
    </div>
  );
};

function CartBar({ S, shopName }) {
  const el = document.getElementById("nx-float");
  if (!el || !S.cart.length || S.checkoutOpen || S.selected) return null;
  const text = S.submitting ? (S.hasCustomerInCart ? "Placing orders…" : "Placing refill…") : S.hasCustomerInCart ? "Checkout" : `Place Refill Request${S.singleShop ? "" : `, ${shopName}`}`;
  const count = S.hasCustomerInCart ? S.customerCount : S.refillCount;
  return createPortal(
    <div className="nx-float"><button type="button" className="nx-cart" data-testid="cart-bar" disabled={S.submitting || (!S.hasCustomerInCart && !mayWrite("refillRequest"))} onClick={() => { if (S.hasCustomerInCart) S.openCheckout(); else if (mayWrite("refillRequest")) S.placeRefillRequests(); }}>
      <span className="nx-cart__ph">{S.cart.slice(-3).map((l, i) => <ProductPic key={i} product={l.product} size={38} />)}</span>
      <span style={{ flex: 1, textAlign: "left" }}>{text}</span>
      <span className="nx-num" style={{ minWidth: 28, height: 28, borderRadius: 14, background: "rgba(23,11,0,.16)", textAlign: "center", lineHeight: "28px", padding: "0 6px" }}>{count}</span>
      <Icon name="chevron" size={15} />
    </button></div>, el);
}

// ── Choosing a size ──
/** What a tap on a size does. The order of these checks is the old screen's, line for line. */
export function tapSize(S, s, { clothing, sizeLoading, snkOut, out, dispInfo }) {
  const p = S.selected;
  if (S.pendingSize === s) { S.setNaNote(null); S.setPendingSize(""); return; }
  if (sizeLoading) return;
  if (out && snkOut && dispInfo && S.askAgedDisplay(p, s, () => S.setNaNote({ size: s, left: 0, snk: true }))) { S.setNaNote(null); return; }
  if (out) { S.setNaNote(clothing || S.deadForOrder(p) ? { size: s, left: 0 } : { size: s, left: 0, snk: true }); return; }
  if (!S.pendingDisplayPartner && S.askAgedDisplay(p, s)) { S.setNaNote(null); return; }
  S.setNaNote(null); S.setPendingSize(s);
}
export function sizeState(S, p, s) {
  const clothing = isClothing(p), dead = S.deadForOrder(p);
  const sizeLoading = !clothing && !S.pendingDisplayPartner && !dead && S.sneakerLoading(p, s);
  const snkOut = !clothing && !S.pendingDisplayPartner && !dead && !sizeLoading && S.sneakerOut(p, s);
  const out = orderSizeOut(p, { clothingOrder: clothing, hubQty: S.hubQty(p.id, s), deactivated: dead }) || snkOut;
  const dispInfo = !clothing && !dead ? S.sneakerDisplayInfo(p, s, out) : null;
  return { clothing, sizeLoading, snkOut, out, dispInfo };
}

function SizeSheet({ S, products, catalogue }) {
  const p = S.selected; const canRetire = useCanRetireProducts();
  const [admin, setAdmin] = useActionsProduct(S, S.resetSheet);   // gone from the wall: the sizes under it close too, or a retired shoe could still be added
  // The photo wall: its own photos (viewList; useWallManifest draws again when they arrive), and the way back to the shoe an alternative was picked from.
  const wall = onWall(S), [from, setFrom] = useState(null); useWallManifest(wall); useEffect(() => { if (!p) setFrom(null); }, [p]);
  const photos = p ? viewList(S, p) : [];
  const goBack = () => { S.resetSheet(); S.setSelected(from.p); S.setNaNote({ size: from.size, left: 0, snk: true }); setFrom(null); };
  return (
    <>
      <Sheet open={!!p} onClose={S.resetSheet} scrimCloses={false} detent="content" label={p?.name} title=" " footer={p && <SizeFooter S={S} p={p} products={catalogue} onSwap={(size) => { if (wall) setFrom({ p, size }); }} />}
        lead={p && <><button type="button" className="nx-ph" style={{ width: 64, height: 64, padding: 0, border: 0 }} aria-label="View full photo" disabled={!photos.length} onClick={() => S.setFullPhoto(photos)}><ProductPic product={p} size={64} /></button>
          <span style={{ flex: "1 1 60%", minWidth: 0, display: "grid", gap: 1 }}><span className="nx-t-h nx-clip2">{p.name}</span><span className="nx-t-sub nx-l2 nx-num">{[retailPriceOf(p) !== null ? money(retailPriceOf(p)) : "No price set", isDeactivated(p) ? "Deactivated" : p.category].filter(Boolean).join(" · ")}</span></span></>}>
        {p && wall && from && <button type="button" className="nx-wback" data-testid="wall-back" onClick={goBack}><Icon name="back" size={18} /><span className="nx-clip">Back to {from.p.name}</span></button>}
        {p && <SizeBody S={S} p={p} admin={canRetire ? () => setAdmin(p) : null} />}
      </Sheet>
      {canRetire && admin && mayWrite("productActions") && createPortal(<ProductActionSheet product={admin} products={products} onClose={() => setAdmin(null)} />, document.body)}
    </>
  );
}

function SizeBody({ S, p, admin }) {
  const clothing = isClothing(p), dead = S.deadForOrder(p);
  const checking = !S.pendingDisplayPartner && !clothing && !dead && S.selectedSizes.some((s) => S.sneakerLoading(p, s));
  return (
    <>
      <div className="nx-t-fn nx-l2" style={{ display: "flex", justifyContent: "space-between", padding: "8px 0 6px", height: 32 }}><span>SIZE</span>{checking && <span data-testid="sheet-stock-loading">Checking stock…</span>}</div>
      <div className="nx-sizes">
        {S.selectedSizes.map((s) => {
          const st = sizeState(S, p, s), on = S.pendingSize === s;
          const held = st.snkOut && S.sneakerOutWhy(p, s).reservedHolders?.length;
          return (
            <button type="button" key={s} className="nx-sz" data-size={s} aria-pressed={on} aria-disabled={(st.out && !on) || undefined} data-out={st.out && !on ? "" : undefined} aria-busy={st.sizeLoading || undefined} onClick={() => tapSize(S, s, st)}>
              <b style={st.sizeLoading ? { opacity: .45 } : undefined}>{sizeText(s, p)}</b>
              <small>{held ? "Reserved" : st.dispInfo ? "On display" : ""}</small>
              {st.snkOut && <span className="nx-sr">not available</span>}
            </button>
          );
        })}
      </div>
      <div className="nx-group nx-sheetgroup" style={{ marginTop: 16, marginBottom: 0 }}><div className="nx-group__b">
        <Row title="Quantity" right={<><span className="nx-num nx-t-h" data-testid="qty" style={{ minWidth: 24, textAlign: "right" }}>{S.pendingQty}</span><Stepper label="pairs" minusOff={S.pendingQty <= 1} plusOff={S.pendingQty >= 10} onMinus={() => S.setPendingQty((q) => Math.max(1, q - 1))} onPlus={() => S.setPendingQty((q) => Math.min(10, q + 1))} /></>} />
        {!clothing && <Row title="Ask for a Display Partner" right={<Switch label="Ask for a Display Partner" on={S.pendingDisplayPartner} onChange={() => { S.setPendingDisplayPartner((v) => !v); S.setNaNote(null); }} />} />}
        {admin && (mayWrite("productActions") ? <Row title="Product Actions" chevron onClick={admin} /> : <Row title="Product Actions" sub="Not tested yet. Use the current app." />)}
      </div></div>
    </>
  );
}

/** Stands on the sheet's foot: it covers what is above it and moves nothing under the thumb. */
function SizeNote({ S, p, onSwap }) {
  const note = S.naNote, clothing = isClothing(p), dead = S.deadForOrder(p);
  let text = null, extra = null;
  if (note && (clothing || dead || note.snk)) {
    if (note.snk && !dead) {
      if (!S.pendingDisplayPartner && S.sneakerOut(p, note.size)) {
        text = sneakerBlockNoteText(note.size, S.sneakerOutWhy(p, note.size));
        const full = S.alternativesFor(p, note.size); const alt = full && (onWall(S) ? full : { ...full, rows: full.rows.slice(0, MAX_ALTERNATIVES_SHOWN) });
        extra = <Alternatives key={`${p.id}|${note.size}`} S={S} p={p} size={note.size} alt={alt} onSwap={onSwap} />;
      }
    } else {
      const have = S.hubQty(p.id, note.size), rem = have - S.clothingInCart(p.id, note.size), at = S.clothingHubLabelOf(p.id), sz = formatSize(note.size, p);
      if (dead || rem <= note.left) text = dead ? `${p.name} is deactivated, a finished line. Its sizes can't be ordered.`
        : have <= 0 ? `Size ${sz} isn't available at ${at} right now, so it can't be ordered.`
          : rem <= 0 ? `Your cart already has all ${have} of size ${sz} that ${at} holds.` : `Only ${rem} more of size ${sz} can be added. ${at} holds ${have}.`;
    }
  }
  if (!note && !S.pendingDisplayPartner && S.unavailableIds.has(p.id)) text = S.unavailableHintFor(p);
  if (!text) return null;
  return <div className="nx-outnote" style={{ minWidth: 0 }}><div className="nx-t-fn nx-yellow" role="status" style={{ display: "flex", gap: 6 }}><Icon name="warning" size={14} style={{ flex: "none", marginTop: 2 }} /><span data-testid="size-note">{text}</span></div>{extra}</div>;
}

function Alternatives({ S, p, size, alt, onSwap }) {
  const [place, most] = altPlace(S), told = useRef(false), rows = alt?.rows && (most ? alt.rows.slice(0, most) : alt.rows);
  useEffect(() => { if (rows && !told.current) { told.current = true; S.logAlternativesShown(place, p, size, alt); } });
  if (!rows) return null;
  if (!rows.length) return <div className="nx-t-fn nx-l2" style={{ paddingTop: 6 }}>Nothing in size {formatSize(size)} is available anywhere right now</div>;
  return (
    <>
      <div className="nx-t-fn nx-l2" style={{ padding: "8px 0 6px" }}>AVAILABLE NOW INSTEAD</div>
      <div style={{ display: "flex", gap: 8, overflowX: "auto", margin: "0 -20px", padding: "0 20px 2px", scrollbarWidth: "none" }}>
        {rows.map((r) => <button type="button" key={r.product.id} className="nx-alt" onClick={() => { if (onWall(S) && !alternativeSelection(r, size)) return; S.logAlternativePicked(place, p, size, r); S.pickAlternative(r); onSwap(size); }}>
          <ProductPic product={r.product} size={72} /><span className="nx-clip">{r.product.name}</span><span className="nx-num">{retailPriceOf(r.product) !== null ? money(retailPriceOf(r.product)) : ""}</span></button>)}
      </div>
    </>
  );
}

function SizeFooter({ S, p, products, onSwap }) {
  const sz = S.pendingSize, partner = S.pendingDisplayPartner, q = S.pendingQty;
  const text = partner ? (sz ? `Add Size ${formatSize(sz, p)} + Display Partner` : "Add Display Partner Request") : sz ? (q > 1 ? `Add ${q} × Size ${formatSize(sz, p)}` : `Add Size ${formatSize(sz, p)}`) : isClothing(p) ? "Select a Size" : "Select a Size or Display Option";
  return <>
    <SizeNote S={S} p={p} onSwap={onSwap} />
    <Button data-testid="add-to-cart" disabled={!(sz || partner)} onClick={() => (isWide(S) ? addFromWindow(S, products) : S.addToCart())}>{text}</Button>
    {S.cart.length > 0 && <Button kind="grey" data-testid="sheet-checkout" disabled={!S.hasCustomerInCart && !mayWrite("refillRequest")} onClick={() => { S.resetSheet(); if (S.hasCustomerInCart) S.openCheckout(); else if (mayWrite("refillRequest")) S.placeRefillRequests(); }}>{S.hasCustomerInCart ? `Checkout (${plural(S.customerCount, "item")})` : `Place Refill Request (${plural(S.refillCount, "item")})`}</Button>}
  </>;
}

// ── Checkout ──
function Checkout({ S }) {
  const lines = S.cart.map((item, idx) => ({ item, idx })).filter(({ item }) => S.isCustomerLine(item));
  const first = lines[0]?.item, n = lines.length;
  const one = first && lines.every(({ item: i }) => i.product?.id === first.product?.id && i.size === first.size && !i.requestDisplay && !i.requestDisplayPartner);
  const phoneOk = isValidLocalSAPhone(S.customerPhone);
  const can = S.customerName && phoneOk && n && !S.submitting;
  const at = S.singleShop ? "" : ` · ${labelFor(S.effectiveShop, S.shopRegistry)}`;
  const text = S.submitting ? "Placing orders…" : !S.customerName ? "Enter customer name" : !phoneOk ? "Enter a valid phone number"
    : one && first.size ? `Place order${at}, size ${formatSize(first.size, first.product)}${n > 1 ? ` × ${n}` : ""}` : `Place ${plural(n, "Order")}${at}`;
  return (
    // On a computer it stays while the order is being placed, as today: the end of placing empties the cart, also of a line added meanwhile.
    // The wide screen keeps the name and phone that were typed when it is closed, also as today; the phone's layout empties them.
    <Sheet open={S.checkoutOpen} onClose={() => { if (S.isDesktop && S.submitting) return; if (isWide(S)) S.setCheckoutOpen(false); else S.closeCheckout(); }} scrimCloses={false} sticky title="Checkout" footer={<>
      {S.submitRefusal && <div role="alert" className="nx-t-sub nx-red">{S.submitRefusal}</div>}
      <Button data-testid="place-order" disabled={!can} onClick={() => S.placeOrders()}>{text}</Button></>}>
      <div className="nx-group"><div className="nx-group__h nx-t-fn">Customer</div><div className="nx-form">
        <Field S={S} mode="name" label="Name" value={S.customerName} open={S.nameDropdownOpen} setOpen={S.setNameDropdownOpen} onText={S.setCustomerName} placeholder="Required" autoCapitalize="words" />
        <Field S={S} mode="phone" label="Phone" value={S.customerPhone} open={S.phoneDropdownOpen} setOpen={S.setPhoneDropdownOpen} onText={(v) => S.setCustomerPhone(v.replace(/\D/g, "").slice(0, 10))} placeholder="0712345678" inputMode="numeric" maxLength={10} />
      </div><div className="nx-group__f nx-t-fn" style={{ minHeight: 42 }}>{S.customerPhone && !phoneOk ? <span className="nx-red">Enter a 10-digit number starting with 0 (e.g. 0712345678).</span> : null}</div></div>
      <div className="nx-group"><div className="nx-group__h nx-t-fn">Order</div><div className="nx-group__b" style={{ "--nx-inset": "72px" }}>
        {lines.map(({ item, idx }) => <div key={idx} className="nx-row" style={{ minHeight: 60, padding: "8px 4px 8px 16px" }}>
          <ProductPic product={item.product} size={44} radius={8} />
          <span className="nx-clip2 nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{item.product.name}</span>
          <span className="nx-size">{item.size ? <>{kidsBothLabel(item.size, item.product) ?? item.size}</> : "Display"}{item.qty > 1 ? ` × ${item.qty}` : ""}</span>
          <IconButton icon="clear" size={20} label={`Remove ${item.product.name}`} style={{ color: "var(--m-l3)" }} disabled={S.isDesktop && S.submitting} onClick={() => S.removeFromCart(idx)} /></div>)}
      </div></div>
      <div className="nx-group"><div className="nx-group__b"><Row title="Send Marathon Club Deals" sub="The customer wants to receive them" right={<Switch label="Customer wants to receive Marathon Club deals" on={S.marketingOptIn} onChange={S.setMarketingOptIn} />} /></div></div>
    </Sheet>
  );
}
function Field({ S, mode, label, value, open, setOpen, onText, ...p }) {
  const q = (value || "").trim();
  const offer = open && q && (mode !== "name" || nameSuggestionsAllowed(S.customerPhone));
  const hits = offer ? matchCustomers(S.customerIndex, value, mode) : [];
  return (
    <div className="nx-field">
      <span>{label}</span>
      <input value={value} aria-label={`Customer ${label.toLowerCase()}`} data-testid={`customer-${mode}`} autoComplete="off" onChange={(e) => { onText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} {...p} />
      {offer && <div className="nx-suggest" data-past={mode === "name" ? "" : undefined} data-testid="suggestions">
        {hits.map((c) => <button type="button" key={c.phone} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); S.pickCustomer(c); }}><span className="nx-clip">{c.name}</span><span className="nx-l2 nx-t-fn nx-num">{c.phone} · {plural(c.orderCount, "order")}</span></button>)}
        <button type="button" tabIndex={-1} className="nx-amber" onMouseDown={(e) => { e.preventDefault(); setOpen(false); }}><span className="nx-clip">Add new customer “{q}”</span></button>
      </div>}
    </div>
  );
}

function ShopAlerts({ S }) {
  const name = (id) => labelFor(id, S.shopRegistry); const to = S.pendingShopSwitch, from = S.effectiveShop, c = S.cart.length;
  const d = S.displaySellPrompt; const sellOff = !!d && !d.outSize && !mayWrite("displayPairSell"); const close = () => S.setDisplaySellPrompt(null);
  const what = d && `${d.product?.name ? `${d.product.name}, ` : ""}`;
  return (
    <>
      <Alert open={!!to} title={`Switch from ${name(from)} to ${name(to)}?`} message={`Every order you place will now go to ${name(to)}. If this is the wrong store, the stock ships to the wrong branch.${c ? ` You have ${plural(c, "item")} in the cart. Switching empties it.` : ""}`}
        buttons={[{ text: "Cancel", onClick: () => S.setPendingShopSwitch(null) }, { text: `Switch to ${name(to)}`, bold: true, onClick: S.confirmShopSwitch }]} />
      <Alert open={!!S.destConfirm} title={`This order ships to ${name(from)}`} message="If the customer is at a different branch, tap Wrong Store and switch stores first."
        buttons={[{ text: "Wrong Store", onClick: () => { S.setDestConfirm(null); S.setCheckoutOpen(false); } }, { text: `Send to ${name(from)}`, bold: true, onClick: () => once(S, S.runDestConfirm) }]} />
      <Alert open={!!d} title={d && (d.lastPair ? "Display is the last pair. Tell the customer." : `Display is the last size ${formatSize(d.size)} available`)}
        message={d && (d.lastPair ? `${what}size ${formatSize(d.size)}.${d.outSize && d.stores?.length ? ` On display at ${d.stores.join(" and ")}.` : ""} ${d.outSize && d.openRequest ? "A display partner request for this shoe is already open." : sellOff ? "" : "It goes to the warehouse as a display partner request."}` : `${what}on display ${d.days} days.`) + (sellOff ? " Not tested yet here: order this one in the current app." : "")}
        buttons={d ? [
          { text: d.outSize && d.openRequest ? "OK" : "Close", onClick: close },
          d.outSize && d.showAlternatives && { text: "Show Alternatives", onClick: () => { close(); d.showAlternatives(); } },
          !sellOff && !(d.outSize && d.openRequest) && { text: d.outSize ? "Request Display" : d.lastPair ? "Request Display Partner" : "Order Display Pair", bold: true, onClick: () => { if (!sellOff) S.orderDisplayPair(); } },
        ].filter(Boolean) : []} />
    </>
  );
}
