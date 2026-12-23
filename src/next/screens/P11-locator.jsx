// ─── STOCK LOCATOR (S145-REDESIGN, package P11-locator) ──────────────────────
// Today's screen: src/components/stockLocator/StockLocator.jsx (lines C341, C342, C343).
// All logic is today's, lifted word for word into StockLocator.engine.jsx: the search, the
// recent list on this device, which product is open (useStockLocatorEngine, run by the host
// while a locator screen is in the Stock tab in front), and one product in every location
// (useLocatorResultEngine, mounted only while that product is drawn). Here: drawing only.
import React, { useEffect, useMemo } from "react";
import { labelNumberOf, locationKind } from "../../components/stockLocator/locatorCore";
import { STOCK_LOCATOR_NAME } from "../../components/stockLocator/locatorName";
import { priceText, useLocatorResultEngine } from "../../components/stockLocator/StockLocator.engine.jsx";
import { SizeTag } from "../../components/SizeTag";
import { useLocator } from "../hosts/P11-locator.jsx";
import { Group, Icon, Page, Search, SkeletonRows, State, cx } from "../kit";
import { NavProvider, useNav, useScreen } from "../nav";
import { useOverlay } from "../overlays";
import { ProductPic } from "./shared";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ICON = { Shop: "shop", Hub: "building", Warehouse: "box", "On the road": "truck" };   // C343: today's location icons, from this app's set
const Live = ({ online }) => <span className={cx("nx-dot nx-t-fn", online ? "nx-green" : "nx-l2")} data-testid="locator-live" style={{ padding: "0 12px" }}>{online ? "Live" : "Offline"}</span>;

// ── stock.locator ──────────────────────────────────────────────────────────────
/** productId: opened from another screen (find.jsx) on one product, which then shows at once. */
export function StockLocator({ productId }) {
  if (productId) return <LocatorProduct productId={productId} />;
  return <LocatorSearch />;
}

function LocatorSearch() {
  const L = useLocator(), nav = useNav(), scr = useScreen();
  // The page opens on today's own trigger only: the engine's open() (a row tapped, or Enter through openFirst)
  // sets openId. A typed exact code shows its product here at once, with no tap, as today, and the person can
  // keep typing: a longer code passing through another product's number never opens a page.
  const openId = L?.openId ?? null;
  useEffect(() => { if (openId && scr.top) nav.push("stock.locator.product", { productId: openId }); }, [openId]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Back from that page (arrow, phone back, edge swipe) is today's goBack: opened from the list -> the list;
  // opened by Enter on an exact code -> an empty, focused search.
  useEffect(() => { if (scr.top && L?.openId) L.goBack(); }, [scr.top]);   // eslint-disable-line react-hooks/exhaustive-deps
  // A product shown by its exact code, in place: the phone's back button is today's goBack (empty, focused search).
  const inPlace = !!(L?.product && !openId);
  useOverlay(inPlace, () => L?.goBack());
  // ... and so is this page's back arrow (the arrow calls nav.pop of its screen; here pop is the engine's goBack).
  const navHere = useMemo(() => (inPlace ? { ...nav, pop: () => { L?.goBack(); return true; } } : nav), [nav, inPlace, L]);

  if (!L) return <Page title={STOCK_LOCATOR_NAME} under={<Search value="" onChange={() => {}} placeholder="Name, brand or code" />}><SkeletonRows n={6} photo={56} /></Page>;
  const field = <Search value={L.query} onChange={L.change} placeholder="Name, brand or code" inputRef={L.inputRef} autoFocus
    onFocus={() => L.setTyping(true)} onBlur={() => L.setTyping(false)}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); L.openFirst(); } }} />;
  const { search, q } = L;
  let body;
  if (L.product && !openId) body = <ProductStock key={`${L.product.id}:${L.nonce}`} product={L.product} L={L} />;
  else if (search.kind === "empty") body = L.recentProducts.length
    ? <><p className="nx-t-sub nx-l2" style={{ margin: "4px var(--m-side) 12px" }}>Type a product name, a brand, or a code.</p>
      <div className="nx-group__h nx-t-fn" style={{ paddingLeft: "calc(var(--m-side) + 16px)" }}>Recent</div>
      <div role="list" data-testid="locator-recent">{L.recentProducts.map((p) => <ProductRow key={p.id} product={p} onOpen={L.open} />)}</div></>
    : <State icon="search" title="Find Any Product" text="Type a product name, a brand, or a code." />;
  else if (search.kind === "none") body = <State icon="search" title="No Results" text={`Nothing matches “${q}”. Check the spelling or try the code on the label.`} />;
  else body = <>
    {search.kind === "suggest" && <p className="nx-t-sub nx-l2" style={{ margin: "4px var(--m-side) 8px" }}>No exact match for “{q}”. Did you mean:</p>}
    <div role="list">{search.items.map((p) => <ProductRow key={p.id} product={p} onOpen={L.open} />)}</div>
    {search.total > search.items.length && <p className="nx-t-fn nx-l2 nx-num" style={{ textAlign: "center", margin: "12px var(--m-side) 24px" }}>Showing {search.items.length} of {search.total}. Keep typing to narrow.</p>}
  </>;
  // Today's line under the name (StockLocator.jsx header), over the large title as the shop's name is on Order.
  const sub = <span className="nx-context nx-l2" style={{ color: "var(--m-l2)" }}>Find and track stock across all locations</span>;
  return <NavProvider nav={navHere}><Page title={STOCK_LOCATOR_NAME} context={sub} trail={<Live online={L.online} />} under={field}>{body}</Page></NavProvider>;
}

function ProductRow({ product: p, onOpen }) {
  const num = labelNumberOf(p);
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-product={p.id}>
      <button type="button" className="nx-item__tap" aria-label={p.name} onClick={() => onOpen(p.id)} />
      <ProductPic product={p} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{p.name}</span><span className="nx-t-sub nx-l2 nx-num nx-clip">{num ? `#${num} · ` : ""}{priceText(p)}</span></span>
      <Icon name="chevron" size={15} className="nx-l3" />
    </div>
  );
}

// ── stock.locator.product ─────────────────────────────────────────────────────
export function LocatorProduct({ productId }) {
  const L = useLocator();
  // Today's lookup of the product on screen (useStockLocatorEngine: byId, or the exact code's own record).
  const product = L ? L.byId.get(productId) || (L.search.exact?.id === productId ? L.search.exact : null) : null;
  return (
    <Page title="Product" large={false} trail={L ? <Live online={L.online} /> : null}>
      {!L ? <SkeletonRows n={4} photo={76} />
        : !product ? <State icon="search" title="Product Not Found" text="It is not in the product list on this device." />
        : <ProductStock key={`${product.id}:${L.nonce}`} product={product} L={L} />}
    </Page>
  );
}

/** One product in every location (today's ProductResult). Try Again is today's Retry: a fresh start of its reads. */
function ProductStock({ product, L }) {
  const R = useLocatorResultEngine({ product, registry: L.registry, online: L.online, onRetry: () => L.setNonce((n) => n + 1) });
  const { view, settled, settledIds, errorIds, sel, failed, nothingAnswered, list, meta, brand } = R;
  const size = (s) => (s.label == null ? "One size" : <SizeTag size={s.label} item={product} />);
  const retry = () => L.setNonce((n) => n + 1);

  return (
    <div data-testid="locator-product" data-settled={settled ? "" : undefined}>
      <div className="nx-item" style={{ "--nx-ph": "76px", minHeight: 96 }}>
        <ProductPic product={product} size={76} />
        <span className="nx-row__t" style={{ gap: 2 }}>
          {brand && <span className="nx-t-fn nx-l2 nx-clip">{brand}</span>}
          <span className="nx-t-h nx-clip2">{product.name}</span>
          <span className="nx-t-fn nx-l2 nx-num nx-clip">{meta}</span>
        </span>
        <span style={{ display: "grid", justifyItems: "end", minWidth: 72, textAlign: "right" }} data-testid="locator-total">
          <span className="nx-t-t2 nx-num" style={{ fontWeight: 700 }}>{!settled ? "…" : errorIds.length ? `${view.total}+` : view.total}</span>
          <span className="nx-t-c1 nx-l2">in stock</span>
          <span className={cx("nx-t-c1", errorIds.length ? "nx-yellow" : "nx-l2")} style={{ visibility: settled ? "visible" : "hidden" }}>{errorIds.length ? "incomplete" : `at ${plural(view.inStockCount, "location")}`}</span>
        </span>
      </div>

      {errorIds.length > 0 && <div className="nx-note" role="status"><Icon name="warning" size={20} className="nx-yellow" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>Couldn't reach {plural(errorIds.length, "location")}.</div><button type="button" className="nx-cap nx-cap--tint" data-act="retry" onClick={retry}>Try Again</button></div>}
      {!L.online && <div className="nx-note" role="status"><Icon name="info" size={20} className="nx-l2" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{nothingAnswered ? "No connection. Stock can't be checked right now. It will load when you're back online." : "Offline. Showing the copy on this phone."}</div></div>}

      {settled && view.bySize.length > 0 && <section className="nx-group">
        <div className="nx-group__h nx-t-fn">Sizes</div>
        <div className="nx-sizes" role="group" aria-label="Show one size">
          {view.bySize.map((s) => <button type="button" key={s.key} className="nx-sz" data-size={s.key} aria-pressed={sel === s.key} onClick={() => R.setSel((cur) => (cur === s.key ? null : s.key))}><b>{size(s)}</b><small className="nx-num">{s.qty}</small></button>)}
        </div>
      </section>}

      <Group header="Locations" inset={58}>
        {list.map((r, idx) => {
          const answered = settledIds.has(r.id), bad = failed.has(r.id);
          const zero = answered && !bad && r.total <= 0;
          const top = settled && idx === 0 && r.total > 0;
          const lacks = sel != null && answered && !bad && !r.sizes.some((s) => s.key === sel);
          return (
            <div key={r.id} className="nx-row nx-row--2" data-loc={r.id} data-top={top ? "" : undefined} style={{ opacity: zero || lacks ? 0.5 : 1 }}>
              <span className="nx-row__ic"><Icon name={ICON[locationKind(r.id)] || "pin"} size={18} /></span>
              <span className="nx-row__t">
                <span className={top ? "nx-amber" : undefined} style={top ? { fontWeight: 600 } : undefined}>{r.label}</span>
                <span className="nx-t-fn nx-l2">{locationKind(r.id)}</span>
                <span style={{ display: "flex", flexWrap: "wrap", gap: 4, paddingTop: 4, minHeight: 24 }}>
                  {!answered && !bad ? <span className="nx-skel" style={{ width: "60%", height: 20 }} />
                    : bad ? <span className="nx-t-fn nx-red">Couldn't load</span>
                    : zero ? <span className="nx-t-fn nx-l3">None</span>
                    : r.sizes.map((s) => <span key={s.key} className={cx("nx-tag", sel != null && s.key === sel && "nx-amber")} style={sel != null && s.key !== sel ? { opacity: 0.4 } : undefined}>{size(s)}<span className="nx-l3" style={{ marginLeft: 3 }}>×{s.qty}</span></span>)}
                </span>
              </span>
              <span className="nx-t-h nx-num" style={{ minWidth: 32, textAlign: "right" }}>{answered && !bad ? r.total : bad ? "–" : ""}</span>
            </div>
          );
        })}
      </Group>
    </div>
  );
}
