// ─── STORE ASSISTANT ORDER VIEW, PHONE (design/assistant-phone.png) ─────────
//
// The phone/iPad-portrait breakpoint of the order screen, on the sky DNA.
// Compact top band (Junid, 5 Nov): header with the STORE pill under the
// wordmark (tap → store popover), a compact Sneakers / Clothing toggle, the
// search pill with the camera (the tongue-label scan), the brand strip, two-up
// cards with a plus, and the glass cart bar. No store row, no "Place order"
// heading — the first card row sits above the fold on a phone.
//
// Presentation only. Every handler is AssistantView's own, passed straight
// through: a card or its plus opens the existing size sheet, the camera opens
// the existing label finder, a store pick asks the existing red switch-confirm,
// the bar opens the existing checkout. Nothing here reads or writes data.

import { back, goHome, cameFrom } from "./wayBack.js";
import { placeName } from "./skyNav.js";
import { useOpenAtTop } from "./openAtTop.js";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SkyRound, SkyBackGrid, SkySearch, SkyBrandStrip, SkyStorePill, SkyPopover, ProductStage, SkyPlus, SkyBottomBar } from "./Sky.jsx";
import { IconUser } from "./SkyIcons.jsx";
import LookSwitch from "./LookSwitch.jsx";
import { SplitBar, DisplayOnlyBadge, toggledSplit } from "../assistant/SplitSearch";
import { fmtR } from "../assistant/assistantOrderModel.js";
import { retailPriceOf } from "../../utils/retailPrice";
import NearRows from "../shared/NearRows.jsx";
import { slowConnection } from "../../offline/tilePrefetch";
import { keepSeen, seenCount } from "../assistant/wallOrder";
import { isSplitActive } from "../assistant/splitSearchCore.js";

export default function AssistantPhone({
  mode, onMode,
  shops, effectiveShop, shopLabel, onShop,
  search, onSearch, onScan,
  products: found, selectedId, onOpen, renderActions, renderDeactivated, isDead,
  cartCount, cartLabel = "View order", onCart, cartDisabled = false,
  brands = null, brand = "All", onBrand = null,
  onExit, who = "", children = null, emptyText = "No products match your search.", showGrid = true, showBar = true,
  split = null, lastPairIds = null, counter = null,
}) {
  const [me, setMe] = useState(false);
  // LIKE THE LAPTOP (Junid, 6 Nov): the header and the search are FIXED at the
  // top on no background; the brand logos sit on the sky with nothing
  // behind them; only the shoes scroll — in their own area (.ap-scroll) that
  // starts under the search, so nothing ever slides behind the header or the
  // search box. (A sticky band was cancelled by AssistantView's
  // overflow-x:hidden wrapper and scrolled away on real phones.)
  const topRef = useRef(null), brandsRef = useRef(null), scrollRef = useRef(null);
  const [topH, setTopH] = useState(0);
  const products = useSteadyOrder(found, search?.trim() || isSplitActive(split?.split) ? null : `${mode}|${effectiveShop}|${brand}`, scrollRef);
  // A brand counts when a person taps it, not when live stock drops the last item of a brand and it falls back to All.
  const [brandTap, setBrandTap] = useState(0);
  useOpenAtTop(`${mode}|${effectiveShop}|${brandTap}`);
  const [brandsH, setBrandsH] = useState(0);
  useLayoutEffect(() => {
    // The brand row can go (refill mode, one brand): its height goes with it,
    // or the scroller would keep a gap where it was (CodeRabbit).
    if (!brandsRef.current) setBrandsH(0);
    const els = [[topRef.current, setTopH], [brandsRef.current, setBrandsH]].filter(([el]) => el);
    const set = () => els.forEach(([el, f]) => f(Math.round(el.getBoundingClientRect().height)));
    set();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(set);
    els.forEach(([el]) => ro.observe(el));
    return () => ro.disconnect();
  }, [brands && brands.length > 1 && onBrand ? 1 : 0]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ap-root" data-testid="assistant-phone">
      <style>{AP_CSS}</style>
      <div className="ap-top" ref={topRef} data-testid="ap-top">
      {/* The store pill replaces the old ASSISTANT tag and the store row.
          Only the shops this account is assigned to; with one (auto-selected)
          it is a plain pill, so nobody can mis-pick a store that is not theirs. */}
      <header className="sky-header id-head">
        <SkyBackGrid back onBack={back} onLongPress={goHome} label={`Back to ${placeName(cameFrom())}`} />
        <span className="ap-store id-head__title"><SkyStorePill value={effectiveShop} stores={shops} labelOf={shopLabel}
                onPick={(id) => { if (id !== effectiveShop) onShop(id); }}
                mode={mode === "clothing" ? "clothing" : mode === "cr" ? "cr" : "sneaker"}
                modes={onMode ? [["sneaker", "Sneakers"], ["clothing", "Clothing"]] : null} onMode={onMode} /></span>
        <SkyRound label="Account" onClick={() => setMe((v) => !v)} className="id-head__act"><IconUser /></SkyRound>
      </header>
      {/* The account menu, on THE ONE OVERLAY (a bottom sheet on a phone). */}
      <SkyPopover open={me} onClose={() => setMe(false)} label="Account" testId="account-popover">
        <div className="sky-pop__who">{who || "Store assistant"}</div>
        <div className="sky-pop__sub">Store assistant{effectiveShop ? ` · ${shopLabel(effectiveShop)}` : ""}</div>
        <div className="sky-pop__lab sky-pop__lab--gap">Look</div>
        <LookSwitch />
        <button type="button" className="sky-pop__i" onClick={() => { setMe(false); goHome(); }}>Switch view</button>
      </SkyPopover>

      <div className="ap-search">
        {/* S104/S105 as today: with the size and price bar on offer, its button
            sits in the pill beside the camera; the bar opens underneath. */}
        <SkySearch value={search} onChange={onSearch} actions={[
          ...(split ? [{ icon: "split", label: split.split.open ? "Hide the brand, size and price search" : "Show the brand, size and price search",
            onClick: () => split.setSplit(toggledSplit(split.split)), pressed: split.split.open, testId: "filter-button" }] : []),
          { icon: "camera", label: "Find by the tongue label", onClick: onScan },
        ]} />
        {split ? <SplitBar split={split.split} setSplit={split.setSplit} onLabelFind={onScan} variant="phone" style={{ marginTop: 8 }} /> : null}
      </div>

      </div>

      {/* The brand strip — phones only (below 768px; the CSS hides it above).
          The same brand value as the desktop chip row (AssistantView). It
          sits on the sky with no background; since 27 Nov the cards no longer
          scroll under it (the scroller starts below it). */}
      {brands && brands.length > 1 && onBrand ? (
        <div className="ap-brandsfloat" ref={brandsRef} data-contrast-exempt="" data-testid="ap-brands-float" style={{ top: topH }}>
          <SkyBrandStrip className="ap-brands" brands={brands} value={brand} onChange={(b) => { setBrandTap((n) => n + 1); onBrand(b); }} />
        </div>
      ) : null}

      {/* THE ONLY SCROLLER: everything from here down. Its top is the bottom of
          the BRAND ROW (Junid's recording, 27 Nov: cards slid under and over
          the logos and the search) — so the header block, logos included,
          stays put and the cards clip cleanly at its edge. At rest the first
          row sits exactly where it did (the 11px gap is unchanged). */}
      <div className="ap-scroll" ref={scrollRef} data-scroll="" data-testid="ap-scroll" style={{ top: topH + brandsH, paddingTop: 11 }}>

      {children}
      {counter ? <div className="ap-counter">{counter}</div> : null}

      {showGrid && (products.length === 0 ? (
        <div className="ap-empty sky-glass">{emptyText}</div>
      ) : (
        <ApGrid products={products} scrollRef={scrollRef} selectedId={selectedId}
                handlers={{ onOpen, renderActions, renderDeactivated, isDead, lastPairIds }} />
      ))}

      {/* Bottom room for the cart bar + safe area, so the last row is never under it. */}
      <div style={{ height: "var(--sky-bar-space)" }} />
      </div>
      {/* The soft edge under the chips: the app's own background once more, in a window 10px high over the list's top. */}
      <div className="ap-fade" aria-hidden="true" data-testid="ap-fade" style={{ top: topH + brandsH }}><div className="sky-bg" style={{ top: -(topH + brandsH) }} /></div>
      {showBar && cartCount > 0 ? <SkyBottomBar count={cartCount} onOpen={onCart} label={cartLabel} disabled={cartDisabled} /> : null}
    </div>
  );
}

// ─── THE GRID: ONLY THE CARDS NEAR THE SCREEN (Junid, 26 Dec 2026) ───────────
// It used to build all 1,500 cards and window only their photos. Now NearRows builds the cards within 3.5 screens above
// and below, each with its photo; any other group is one empty box of the same height. That wide margin is kept from his
// recording of 27 Nov (a fast flick must not show bare cards), and so is `content-visibility: visible` on the cards:
// WebKit filled a skipped card in a second late.
export const CHUNK_ROWS = 4;
export const WINDOW_MARGIN = "350% 0px";
// save-data / 2g / slow-2g: what is on screen and one screen on, nothing more.
export const WINDOW_MARGIN_SLOW = "100% 0px";
const CARD_H = 272;                                        // a card and its gap, until the real height is known

// Columns as the CSS grid lays them out (the same breakpoints as .ap-grid).
export function apColumns(width) { return width >= 820 ? 4 : width >= 600 ? 3 : 2; }
function useColumns() {
  const get = () => (typeof window === "undefined" ? 2 : apColumns(window.innerWidth || 390));
  const [cols, setCols] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.addEventListener) return undefined;
    const on = () => setCols(get());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return cols;
}

const idOf = (p) => p.id;
// `place` names the wall: shop, sneakers or clothing, brand; null while the person searches or sorts by price. Only the
// wall as it OPENED holds its cards. Once the person asks for another one, its order is taken as it comes, from then on.
function useSteadyOrder(products, place, scrollRef) {
  const w = useRef({ place, from: products, list: products, asked: !place }).current;
  if (w.place !== place) { w.asked = true; w.place = place; }
  if (w.from !== products || w.asked) {
    w.list = w.asked ? products : keepSeen(w.list, products, seenCount(scrollRef.current));
    w.from = products;
  }
  return w.list;
}
function ApGrid({ products, scrollRef, selectedId, handlers }) {
  const cols = useColumns();
  // The handlers change identity on every parent render: the cards read them through this ref, so a tap in the cart
  // redraws no card. A new list or another chosen card does redraw the few that are built.
  const h = useRef(handlers);
  h.current = handlers;
  const render = useCallback((p, i) => <ApCard p={p} h={h.current} selected={selectedId === p.id} n={i} priority={i < cols * CHUNK_ROWS} />,
    [products, selectedId, cols]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ap-grid-wrap">
      <NearRows items={products} keyOf={idOf} render={render} scroller={scrollRef} columns={cols} group={CHUNK_ROWS} estimate={CARD_H}
                margin={slowConnection() ? WINDOW_MARGIN_SLOW : WINDOW_MARGIN} className="ap-grid ap-chunk" />
    </div>
  );
}

function ApCard({ p, h, selected, priority, n }) {
  const { onOpen, renderActions, renderDeactivated, isDead, lastPairIds } = h;
  const price = retailPriceOf(p);   // docs/ASSISTANT-NO-PRICE-SET.md
  const priced = price !== null;
  const dead = isDead ? isDead(p) : false;
  return (
    <article className="sky-card ap-card" data-n={n} data-place-key={p.id} tabIndex={0}
             aria-current={selected ? "true" : undefined}
             onClick={() => onOpen(p)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) onOpen(p); }}>
      {/* The photo (or its 👟 stand-in) is a picture, not text. The first cards are the first screen: theirs are asked for first. */}
      <div data-contrast-exempt="" style={{ display: "contents" }}><ProductStage p={p} height="var(--ap-stage)" emoji={p.photo || "👟"} tile priority={priority} /></div>
      {renderActions ? renderActions(p) : null}
      {lastPairIds?.has(p.id) ? <DisplayOnlyBadge style={{ top: 10, left: 10 }} /> : null}
      <div className="ap-body">
        <div className="sky-name ap-name">{p.name}{renderDeactivated ? renderDeactivated(p) : null}</div>
        {dead ? <div className="ap-dead">Deactivated — no sizes on offer</div> : null}
        <div className="ap-row">
          {priced
            ? <span className="sky-price ap-price">{fmtR(price)}</span>
            : <span className="ap-noprice">No price set</span>}
          <SkyPlus label={`Add ${p.name}`} onClick={(e) => { e.stopPropagation(); onOpen(p); }} />
        </div>
      </div>
    </article>
  );
}

// THE IDENTITY (Junid, 24 Dec 2026; replaces his 5 Nov mock-up): round back
// button, the store and product type as the title, one round action; a full
// pill search; brand pills with only the chosen one filled; soft two-up cards,
// the photo first, a light price and a round plus. No blur in the list (it is
// slow on cheap Android phones); text is ink on glass, never white on the sky.
const R = 'html[data-sky="on"] #root .ap-root';
const AP_CSS = `
.ap-root{max-width:880px;margin:0 auto;color:var(--sky-ink-deep);font-family:var(--sky-font);position:relative;padding-left:var(--sky-sal);padding-right:var(--sky-sar)}
/* The header and search stay put; only the shoes scroll (.ap-scroll). */
.ap-top{position:fixed;top:0;left:0;right:0;z-index:40;max-width:880px;margin:0 auto;padding-left:var(--sky-sal);padding-right:var(--sky-sar)}
.ap-brandsfloat{position:fixed;left:0;right:0;z-index:39;max-width:880px;margin:0 auto;padding:10px var(--sky-sar) 2px var(--sky-sal);background:none;pointer-events:none}
.ap-brandsfloat .sky-brandstrip{pointer-events:auto}
.ap-scroll{position:fixed;left:0;right:0;bottom:0;max-width:880px;margin:0 auto;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
  padding-left:var(--sky-sal);padding-right:var(--sky-sar);scrollbar-width:none}
.ap-scroll::-webkit-scrollbar{display:none}
/* Cards go out softly under the chips. Never a mask on the list: that is worked out again at every step of a scroll. This strip
   stands still and shows the background exactly where it is (.sky-bg, day and night, by its own rules). It ends inside the
   list's 11px of top room, so at rest nothing is under it, and it takes no touch. */
.ap-fade{position:fixed;left:0;right:0;height:10px;overflow:hidden;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent)}
.ap-fade > .sky-bg{position:absolute;bottom:auto;height:100vh;height:var(--bg-h,100lvh)}
/* The title: "Marathon PE · Sneakers", a tap opens the store and product list. */
${R} .ap-store{flex:1 1 auto}
${R} .ap-store .sky-storepill{max-width:100%;height:44px;min-width:0;padding:0;justify-content:flex-start;background:none!important;border:0!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;
  color:var(--sky-ink-deep)!important;font:500 21px/1.15 var(--sky-font);letter-spacing:-.012em;text-transform:none;text-shadow:none;gap:7px}
.ap-store .sky-storepill > span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-store .sky-storepill__chev{flex:0 0 auto;width:15px;height:15px;stroke-width:2.2;opacity:.8}
.ap-search{padding:2px var(--id-edge) 0;max-width:620px;margin:0 auto}
${R} .ap-search .sky-search{height:48px;padding:0 6px 0 17px;gap:11px;border-radius:999px;background:var(--id-card)!important;border:1px solid var(--id-line)!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
.ap-root .ap-search .sky-search > svg{width:19px;height:19px;color:var(--id-quiet)}
${R} .ap-search .sky-search input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]){color:var(--sky-ink-deep)!important;font:400 16px/1.2 var(--sky-font)!important;background:transparent!important}
${R} .ap-search .sky-search input::placeholder{color:var(--id-quiet)!important;opacity:.85}
.ap-root .ap-search .sky-search__div{display:none}
.ap-root .ap-search .sky-search__btn{width:38px;height:38px;color:var(--sky-ink-deep)}
.ap-root .ap-search .sky-search__btn svg{width:20px;height:20px;color:currentColor;stroke:currentColor}
.ap-brands{margin:0}
.ap-root .sky-brandstrip{gap:var(--id-chipgap);padding:0 var(--id-edge);scroll-padding-inline:var(--id-edge);align-items:center;height:44px}
${R} .sky-brandchip{height:40px;min-width:54px;padding:0 15px;border-radius:999px!important;background:var(--id-ctl-bg)!important;border:1px solid var(--id-line)!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important;filter:none!important;color:var(--sky-ink-deep)!important}
${R} .sky-brandchip[aria-pressed="true"]{background:var(--sky-fill)!important;color:var(--sky-on-fill)!important;border-color:transparent!important}
${R} .sky-brandchip--all{font:500 14.5px/1 var(--sky-font)}
.ap-root .sky-brandchip svg{height:20px;max-width:34px;fill:currentColor}
.ap-root .sky-brandchip .sky-chip__txt{display:inline-block;font:500 14.5px/1 var(--sky-font);letter-spacing:0;text-transform:lowercase}
.ap-root .sky-brandchip .sky-chip__txt::first-letter{text-transform:uppercase}
@media (min-width:768px){.ap-brands{display:none}}
.ap-counter{padding:2px var(--id-edge) 0}
.ap-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--pc-row) var(--pc-gap);padding:12px max(var(--id-edge),calc(var(--pc-gap) - 2px)) 0}
/* Chunks of the one grid (ApGrid): the same columns and gaps. */
.ap-chunk{padding-top:0}
.ap-grid-wrap > .ap-chunk:first-child{padding-top:8px}
.ap-chunk + .ap-chunk{margin-top:var(--pc-row)}
@media (min-width:600px){.ap-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (min-width:820px){.ap-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
/* The product: by day a photo cut to a soft square, straight on the picture, its name and price under it, no box. By night the
   same photo in a dark lit card. Every difference is a --pc- value (identity.css). */
${R} .ap-card{position:relative;display:flex;flex-direction:column;overflow:visible;padding:var(--pc-pad);border-radius:var(--id-r-card);color:var(--sky-ink-deep);background:var(--pc-bg)!important;border:1px solid var(--pc-line)!important;box-shadow:none!important;-webkit-backdrop-filter:none;backdrop-filter:none;transition:transform .13s ease-out}
${R} .ap-card:active{transform:scale(.975)}
${R} .ap-card[aria-current="true"] .sky-stage{box-shadow:0 0 0 3px var(--sky-fill)!important;border-radius:var(--pc-r)}
/* Windowed grid (ApGrid): never skip a card's insides. */
.ap-root .ap-card{content-visibility:visible}
.ap-root .ap-card .sky-stage{height:auto!important;aspect-ratio:1;padding:0;flex:0 0 auto}
.ap-root .ap-card .sky-frame{inset:0;background:none;border-radius:0;align-items:stretch}
.ap-root .ap-card .sky-frame img{width:100%;height:100%;max-width:none;max-height:none;object-fit:cover;object-position:50% 58%;border-radius:var(--pc-r)}
/* TilePhoto: placeholder and full photo stacked in one cell, the photo fading
   in over it, so nothing moves. The soft block shows only while nothing at all
   is known yet. */
.ap-root .tile{display:grid;width:100%;height:100%;border-radius:var(--pc-r);overflow:hidden}
.ap-root .tile > *{grid-area:1/1;min-width:0;min-height:0}
.ap-root .tile__shim{width:100%;height:100%;border-radius:var(--pc-r);background:var(--id-ctl-bg);pointer-events:none}
.ap-root .tile__full:not([data-ph="wait"]) ~ .tile__shim{opacity:0;transition:opacity .18s ease-out}
@media (prefers-reduced-motion:reduce){.ap-root .tile__full ~ .tile__shim,${R} .ap-card{transition:none}}
.ap-root .ap-card .sky-podium{width:70%;bottom:2px}
.ap-root .ap-card .sky-cutout{max-width:80%}
.ap-body{padding:10px 1px 0 2px;display:flex;flex-direction:column;gap:6px;flex:1}
${R} .ap-name{font:500 15px/1.25 var(--sky-font);color:var(--sky-ink-deep);-webkit-line-clamp:2;min-height:2.5em;text-shadow:var(--pc-shadow)}
.ap-row{display:flex;align-items:center;justify-content:space-between;margin-top:auto}
${R} .ap-price{font:700 20px/1 var(--sky-font);color:var(--sky-navy);letter-spacing:-.01em;text-shadow:var(--pc-shadow);font-variant-numeric:tabular-nums}
${R} :is(.ap-dead,.ap-noprice){font:400 13px/1.2 var(--sky-font);color:var(--id-quiet)}
${R} .ap-card .sky-plus{width:36px;height:36px;border-radius:50%;background:var(--sky-fill)!important;border:0!important;box-shadow:none!important;color:var(--sky-on-plus);position:relative}
.ap-root .ap-card .sky-plus::before{content:"";position:absolute;inset:-4px}
.ap-root .ap-card .sky-plus svg{width:16px;height:16px;stroke:currentColor;stroke-width:2}
.ap-empty{margin:24px var(--id-edge) 0;border-radius:var(--id-r-card);padding:30px 16px;text-align:center;font-weight:500;background:var(--id-card)}
.ap-root .sky-bottombar{max-width:820px;margin:0 auto}
@media (min-width:880px){.ap-root .sky-bottombar{left:50%;right:auto;transform:translateX(-50%);width:820px}}
`;
