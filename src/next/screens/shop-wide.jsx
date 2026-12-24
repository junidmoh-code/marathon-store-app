// ─── TAKING AN ORDER ON A COMPUTER (S145-REDESIGN, A048 A050 C178 C179-C181 C184) ───
// The list with every size on it, and the order beside it: one tap on a size
// adds a pair, as today. The size gate (quickAddSizeState), the order's lines
// (groupOrderLines) and every change to the cart are the ones today's wide
// screen uses. Nothing here writes to the database: Place Order opens the same
// checkout as on a phone.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { productPhotos } from "../../engine/core";
import { TilePhoto } from "../../components/assistant/SneakerWall.jsx";
import { withStudioFirst } from "../../components/assistant/StudioPhoto.jsx";
import { wallPhotoList } from "../../components/assistant/wallTiles.js";
import { groupOrderLines, orderLinesTotal, quickAddSizeState, sizesOf } from "../../components/assistant/assistantOrderModel";
import { ProductActionSheet, useCanRetireProducts } from "../../components/stock/ProductActions.jsx";
import { labelFor } from "../../components/stock/locations";
import { isDeactivated } from "../../utils/deactivation";
import { kidsBothLabel } from "../../utils/kidsSizeChart";
import { retailPriceOf } from "../../utils/retailPrice";
import { formatSize } from "../../utils/sizeLabel";
import { Button, Icon, IconButton, Segmented, Stepper, cx, showToast } from "../kit";
import { topOverlay, useOverlayCount } from "../overlays";
import { ProductPic } from "./shared";
import { mayWrite } from "./shop";

const money = (n) => `R${n.toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const sizeWord = (s, p) => kidsBothLabel(s, p) ?? (s === "Free Size" ? "One Size" : formatSize(s, p));

/** A computer (the engine decides, as today) AND this screen passed its same-writes test. Until then a computer has the phone's layout. */
export const isWide = (S) => !!S.isDesktop && mayWrite("orderWide");
/** The photo wall instead of the list: only where today's preview is on, and only for sneakers. */
export const onWall = (S) => !!(isWide(S) && S.wallPreview && S.mode === "sneaker");
/** Which of today's lists of alternatives this is: its name in /alternatives_log, and how many it shows. */
export const altPlace = (S) => (onWall(S) ? ["wall", 18] : isWide(S) ? ["quickview", null] : ["sheet", null]);

/** The second half of a double click on Add must not fall on the size behind the window that just closed. Goes on a box as onClickCapture. */
export const SETTLE = 400;
export function useAfterWindow() {
  const n = useOverlayCount(), was = useRef(n), until = useRef(0);
  // performance.now: a tablet whose clock is set back must not leave the list and the order dead until then.
  useLayoutEffect(() => { if (n < was.current) until.current = performance.now() + SETTLE; was.current = n; }, [n]);
  return (e) => { if (performance.now() < until.current) { e.preventDefault(); e.stopPropagation(); } };
}
const spent = new WeakSet();
/** A closing window still shows its last button, with what it knew when it was open. The browser moves the focus off it only at the next frame,
 *  so a second Enter can come through although the window is inert. One state of the order (S) answers such a button once. */
export const once = (S, f) => { if (spent.has(S)) return; spent.add(S); f(); };

export const sizeGate = (S) => ({ clothingOrder: S.mode === "clothing", hubQty: S.hubQty, sneakerOut: S.sneakerOut, sneakerOutWhy: S.sneakerOutWhy, sneakerDisplayInfo: S.sneakerDisplayInfo, deadForOrder: S.deadForOrder, hubLabelFor: S.clothingHubLabelOf, sneakerLoading: S.sneakerLoading });
const openWhy = (S, p, note) => { S.resetSheet(); S.setSelected(p); S.setNaNote(note); };
/** One tap on a size. The order of the checks is today's (App.jsx, .ad-sz). A size that is out adds nothing: it opens the sheet that says why. */
export function tapToAdd(S, p, size, st) {
  if (st.loading || S.submitting) return 0;   // a pair added while an order is being placed would be emptied with it
  if (st.tappable) {
    const why = () => openWhy(S, p, { size, left: 0, snk: true });
    if (!(st.dInfo && S.askAgedDisplay(p, size, why))) why();
    return 0;
  }
  if (st.out) { openWhy(S, p, { size, left: 0 }); return 0; }
  const added = S.quickAdd(p, size, 1);
  if (!added && S.mode === "clothing") showToast({ icon: "info", text: `The order already has every size ${formatSize(size, p)} that ${S.clothingHubLabelOf(p.id)} holds.` });
  return added;
}
/** Add in the product's own window, as today's window does it (App.jsx doAdd): clothing adds what the hub still has and stays open to say
 *  so when that is less than asked; a size that ran out meanwhile does not close the window as if it was added. The line takes the
 *  product as the catalogue has it now, with today's price. */
export function addFromWindow(S, products) {
  const p = S.selected, size = S.pendingSize, clothing = S.mode === "clothing"; if (!p || S.submitting || spent.has(S)) return;
  const close = () => { spent.add(S); S.resetSheet(); };
  if (!clothing && S.pendingDisplayPartner) { S.addDisplayPartner(p, size || null); close(); return; }
  if (!size) return;
  const added = S.quickAdd(products.find((x) => x && x.id === p.id) || p, size, S.pendingQty);
  if (clothing && added < S.pendingQty) { S.setNaNote({ size, left: 0 }); return; }
  if (added) close();
}
/** product|size → pairs in the order. */
export function inOrder(cart) { const m = new Map(); for (const g of groupOrderLines(cart)) if (!g.dp && !g.pull) { const k = `${g.product?.id}|${g.size}`; m.set(k, (m.get(k) || 0) + g.qty); } return m; }

/** "/" goes to the search box and Escape closes what is open, as on today's wide screen. */
export function useWideKeys(on, search) {
  useEffect(() => {
    if (!on) return undefined;
    const h = (e) => {
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || "");
      if (e.key === "/" && !typing && !topOverlay()) { e.preventDefault(); search.current?.focus(); }
      if (e.key === "Escape") topOverlay()?.close();
    };
    window.addEventListener("keydown", h); return () => window.removeEventListener("keydown", h);
  }, [on, search]);
}

/** Every shop one tap away, as today; the question before it changes is the phone's (ShopAlerts). */
export const ShopChoice = ({ S }) => (S.singleShop ? null : <Segmented label="Order for" value={S.effectiveShop} onChange={(id) => S.requestShopSwitch(id)} options={S.availableShops.map((s) => [s.id, labelFor(s.id, S.shopRegistry)])} />);

/** The product whose Product Actions are open: always the live one, never a copy from when it was opened, so after Deactivate the
 *  sheet says Reactivate. S.base is all this store's wall can show; when the product leaves it (deactivated at a store that hides
 *  those, or merged away) the sheet closes, as today's does together with its card. */
export function useActionsProduct(S, onGone) {
  const [id, setId] = useState(null);
  const live = (id && S.base?.find((x) => x.id === id)) || null, gone = !!id && !live;
  useEffect(() => { if (gone) { setId(null); onGone?.(); } }, [gone]);   // eslint-disable-line react-hooks/exhaustive-deps
  return [live, (p) => setId(p?.id ?? null)];
}

export function WideList({ S, list, products }) {
  const [admin, setAdmin] = useActionsProduct(S); const canRetire = useCanRetireProducts() && mayWrite("productActions"), settle = useAfterWindow();
  const cart = useMemo(() => inOrder(S.cart), [S.cart]), gate = sizeGate(S);
  return (
    <>
      <div role="list" onClickCapture={settle}>{list.map((p) => <WideRow key={p.id} p={p} S={S} gate={gate} cart={cart} onAdmin={canRetire ? () => setAdmin(p) : null} />)}</div>
      {canRetire && admin && mayWrite("productActions") && createPortal(<ProductActionSheet product={admin} products={products} onClose={() => setAdmin(null)} />, document.body)}
    </>
  );
}
function WideRow({ p, S, gate, cart, onAdmin }) {
  const out = S.unavailableIds.has(p.id), dead = S.deadForOrder(p), price = retailPriceOf(p), shots = productPhotos(p);
  const say = dead ? "Deactivated, no sizes on offer" : out ? "No sizes right now" : S.splitShown.lastPairIds.has(p.id) ? "Display pair only" : null;
  return (
    <div role="listitem" className="nx-item nx-prow nx-wrow" style={{ "--nx-ph": "76px" }} data-product={p.id}>
      <button type="button" className="nx-item__tap" aria-label={p.name} onClick={() => { S.resetSheet(); S.setSelected(p); }} />
      <ProductPic product={p} size={76} dim={out} />
      <div className="nx-wrow__t">
        <div className="nx-wrow__h"><span className="nx-clip" style={{ minWidth: 0 }}>{p.name}</span>
          {isDeactivated(p) && !dead && <span className="nx-t-fn nx-l3">Deactivated</span>}{say && <span className={cx("nx-t-fn", dead ? "nx-l3" : "nx-yellow")} style={{ whiteSpace: "nowrap" }}>{say}</span>}
          <span className={cx("nx-num", price === null && "nx-l3 nx-t-fn")} style={{ marginLeft: "auto", fontWeight: 600, whiteSpace: "nowrap" }}>{price !== null ? money(price) : "No price set"}</span></div>
        <div className="nx-wsizes">{sizesOf(p).map((s) => {
          const st = quickAddSizeState(p, s, gate), n = cart.get(`${p.id}|${s}`) || 0;
          return <button type="button" key={s} className="nx-wsz" data-size={s} data-out={st.out ? "" : undefined} data-in={n ? "" : undefined} aria-disabled={st.out || undefined} aria-busy={st.loading || undefined} title={st.title}
            aria-label={`Size ${formatSize(s, p)}${st.out ? ", not available" : ""}${st.dInfo ? ", on display" : ""}${n ? `, ${n} in the order` : ""}`} onClick={() => tapToAdd(S, p, s, st)}>
            {sizeWord(s, p)}{st.dInfo && <i><Icon name="screen" size={11} /></i>}{n > 0 && <small className="nx-num">{n}</small>}</button>;
        })}</div>
      </div>
      {p.photoUrl && <IconButton icon={shots.length > 1 ? "photos" : "expand"} size={20} label={shots.length > 1 ? `View ${shots.length} photos` : "View full photo"} style={{ color: "var(--m-l3)" }} onClick={() => S.setFullPhoto(withStudioFirst(p, shots))} />}
      {onAdmin && <IconButton icon="more" size={20} label={`Product actions, ${p.name}`} style={{ color: "var(--m-l3)", marginLeft: -12 }} onClick={onAdmin} />}
    </div>
  );
}
/** What the viewer shows, the studio photo first: on the wall the wall's own tile, elsewhere the approved photo, as today. */
export const viewList = (S, p) => (onWall(S) ? wallPhotoList(p, productPhotos(p)) : withStudioFirst(p, productPhotos(p)));
/** Today's photo wall: the photo and nothing else (today's TilePhoto: studio tile, else the full photo, else the name); a tap opens the sizes. */
export const PhotoWall = ({ S, list }) => (
  <div className="nx-wall" onClickCapture={useAfterWindow()}>{list.map((p) => (
    <button type="button" key={p.id} className="nx-wall__b" data-product={p.id} aria-label={p.name} onClick={() => { S.resetSheet(); S.setSelected(p); }}>
      <TilePhoto key={p.photoUrl || ""} p={p} />
    </button>))}</div>
);

// ── The order beside the list ──
/** Lines keep the place they have. While a finger is busy here (`busy`), a line that went to none stays, at 0, so the next line does not move under it. */
export function keepLines(was, live, busy) {
  const by = new Map(live.map((g) => [g.key, g])), seen = new Set(was.map((g) => g.key));
  return [...was.map((g) => by.get(g.key) || (busy ? { ...g, qty: 0 } : null)).filter(Boolean), ...live.filter((g) => !seen.has(g.key))];
}
export const REST = 2000;
export function OrderSide({ S }) {
  const [busy, setBusy] = useState(false); const timer = useRef(0), held = useRef([]), settle = useAfterWindow();   // under 1212px a window lies over this panel
  useEffect(() => () => clearTimeout(timer.current), []);
  const lines = useMemo(() => { held.current = keepLines(held.current, groupOrderLines(S.cart), busy); return held.current; }, [S.cart, busy]);
  const touch = (f) => () => { clearTimeout(timer.current); setBusy(true); timer.current = setTimeout(() => setBusy(false), REST); f(); };
  const units = lines.reduce((n, g) => n + g.qty, 0), kinds = lines.filter((g) => g.qty).length;
  const more = (g) => { if (g.dp) S.addDisplayPartner(g.product, g.size); else if (!S.quickAdd(g.product, g.size, 1) && g.product?.productType === "clothing") showToast({ icon: "info", text: `${S.clothingHubLabelOf(g.product.id)} has no more of this size.` }); };
  return (
    <aside className="nx-oside" aria-label="Order" data-testid="order-side" onClickCapture={settle}>
      <div className="nx-oside__h"><span className="nx-t-t3">Order</span><span className="nx-l2 nx-num" data-testid="order-count">{units}</span>{onWall(S) && <span className="nx-num nx-l2" data-testid="order-total" style={{ marginLeft: "auto" }}>{money(orderLinesTotal(lines))}</span>}</div>
      <div className="nx-oside__b">
        {!lines.length && <div className="nx-oside__e"><Icon name="bag" size={40} /><span className="nx-t-h">Order Is Empty</span><span className="nx-t-fn nx-l2">{onWall(S) ? "Tap a photo to pick a size." : "Tap a size to add it."}</span></div>}
        {lines.map((g) => {
          const price = g.dp ? null : retailPriceOf(g.product), size = g.size ? sizeWord(g.size, g.product) : null;
          return (
            <div key={g.key} className="nx-oline" data-line={g.key} style={g.qty ? undefined : { opacity: .5 }}>
              <ProductPic product={g.product} size={48} radius={8} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="nx-t-sub nx-clip2">{g.product?.name}</div>
                <div className="nx-t-fn nx-l2 nx-num">{g.dp ? <span className="nx-amber">Display Partner{size && <>, Size {size}</>}</span> : <>Size {size}</>}</div>
                <div className="nx-oline__f"><Stepper label={`${g.product?.name}, size ${g.size || "any"}`} minusOff={!g.qty || S.submitting} plusOff={g.pull || S.submitting} onMinus={touch(() => S.removeOneLine(g.product.id, g.size, g.dp, g.pull))} onPlus={touch(() => more(g))} />
                  <span className="nx-num nx-t-h" data-testid="line-qty" style={{ minWidth: 24, textAlign: "center" }}>{g.qty}</span>
                  <span className="nx-num nx-t-sub nx-l2" style={{ marginLeft: "auto" }}>{price !== null ? money(price * g.qty) : "—"}</span></div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="nx-oside__f">
        {/* An ordering system, not a till: no total in money, as today. Only today's photo wall shows one (on its order button), so it stands at the top there. */}
        <div className="nx-t-fn nx-l2 nx-num" style={{ display: "flex", justifyContent: "space-between" }}><span>{plural(units, "item")}</span><span>{plural(kinds, "line")}</span></div>
        <Button data-testid="wide-checkout" disabled={!units || S.submitting} onClick={S.openCheckout}>{S.submitting ? "Placing orders…" : "Place Order"}</Button>
      </div>
    </aside>
  );
}
