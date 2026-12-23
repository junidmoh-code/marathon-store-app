// ─── STOCK LOCATOR (S145-REDESIGN, package P11-locator) ──────────────────────
// Today's screen: src/components/stockLocator/StockLocator.jsx (lines C341, C342, C343).
// The same reads as today and nothing else: /locations for the names, and ONE product
// at the nine locator locations (useLocatorStock), only while that product is on
// screen and the Stock tab is in front. The search, the per-location rows and the
// size totals are today's own functions (locatorSearch, locatorView). The one thing
// stored is today's "recent products" list on this device, under its own key.
import React, { useDeferredValue, useMemo, useRef, useState } from "react";
import { usePathState } from "../../components/stock/useStock";
import { locatorSearch } from "../../components/stockLocator/locatorSearch";
import { READ_LOCATION_IDS, labelNumberOf, locationKind, locatorView } from "../../components/stockLocator/locatorCore";
import { useLocatorStock, useOnline } from "../../components/stockLocator/useLocatorStock";
import { STOCK_LOCATOR_NAME } from "../../components/stockLocator/locatorName";
import { SizeTag } from "../../components/SizeTag";
import { retailPriceOf } from "../../utils/retailPrice";
import { brandInfo } from "../../utils/brands";
import { useRoot } from "../engine";
import { Group, Icon, Page, Search, SkeletonRows, State, cx } from "../kit";
import { useNav } from "../nav";
import { ProductPic } from "./shared";

// ── This device's recent list: today's key and today's shape (StockLocator.jsx 30-40) ──
// Re-stated here because StockLocator.jsx does not export it; the hand-in asks for a
// helpers lift so this can call the original instead.
const RECENT_KEY = "marathon.stockLocator.recent";
const readRecent = () => {
  try { const v = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch { return []; }
};
const pushRecent = (id) => {
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((x) => x !== id)].slice(0, 12))); }
  catch { /* storage unavailable: the recent list is a convenience only */ }
};

// Text put together from values (as today's ProductRow and ProductResult do).
const priceText = (p) => { const n = retailPriceOf(p); return n == null ? "No price" : `R${n.toLocaleString("en-ZA")}`; };
const brandOf = (p) => (typeof p?.brand === "string" && p.brand.trim() ? p.brand.trim() : brandInfo(p?.name || "").brand || null);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ICON = { Shop: "shop", Hub: "building", Warehouse: "box", "On the road": "truck" };   // C343: today's location icons, from this app's set

/** /locations, as today: a denied or empty read falls back to the built-in names. */
function useRegistry(front) {
  const locs = usePathState("locations", front);
  return locs.value && Object.keys(locs.value).length ? locs.value : undefined;
}
const Live = ({ online }) => <span className={cx("nx-dot nx-t-fn", online ? "nx-green" : "nx-l2")} data-testid="locator-live" style={{ padding: "0 12px" }}>{online ? "Live" : "Offline"}</span>;

// ── stock.locator ──────────────────────────────────────────────────────────────
/** productId: opened from another screen (find.jsx) on one product, which then shows at once. */
export function StockLocator({ productId }) {
  if (productId) return <LocatorProduct productId={productId} />;
  return <LocatorSearch />;
}

function LocatorSearch() {
  const app = useRoot(), nav = useNav(), front = nav.tab === "stock";
  const registry = useRegistry(front), online = useOnline();
  const products = app?.products;
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState(readRecent);
  const input = useRef(null);
  const deferred = useDeferredValue(query);
  const search = useMemo(() => locatorSearch(products || [], deferred), [products, deferred]);
  const byId = useMemo(() => new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p])), [products]);
  const q = query.replace(/\s+/g, " ").trim();

  const open = (id) => { input.current?.blur?.(); pushRecent(id); setRecent(readRecent()); nav.push("stock.locator.product", { productId: id }); };
  // Enter opens the code's product, else the first in the list (today's openFirst).
  const openFirst = () => { if (search.exact) open(search.exact.id); else if (search.items.length) open(search.items[0].id); };
  const recentProducts = recent.map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
  // An exact code shows its product at once, with no tap, and is not added to Recent (as today).
  const exact = search.exact ? byId.get(search.exact.id) || search.exact : null;

  const field = <Search value={query} onChange={setQuery} placeholder="Name, brand or code" inputRef={input} autoFocus
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); openFirst(); } }} />;
  let body;
  if (!app) body = <SkeletonRows n={6} photo={56} />;
  else if (exact) body = <ProductStock key={exact.id} product={exact} registry={registry} online={online} front={front} />;
  else if (search.kind === "empty") body = recentProducts.length
    ? <><p className="nx-t-sub nx-l2" style={{ margin: "4px var(--m-side) 12px" }}>Type a product name, a brand, or a code.</p>
      <div className="nx-group__h nx-t-fn" style={{ paddingLeft: "calc(var(--m-side) + 16px)" }}>Recent</div>
      <div role="list" data-testid="locator-recent">{recentProducts.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}</div></>
    : <State icon="search" title="Find Any Product" text="Type a product name, a brand, or a code." />;
  else if (search.kind === "none") body = <State icon="search" title="No Results" text={`Nothing matches “${q}”. Check the spelling or try the code on the label.`} />;
  else body = <>
    {search.kind === "suggest" && <p className="nx-t-sub nx-l2" style={{ margin: "4px var(--m-side) 8px" }}>No exact match for “{q}”. Did you mean:</p>}
    <div role="list">{search.items.map((p) => <ProductRow key={p.id} product={p} onOpen={open} />)}</div>
    {search.total > search.items.length && <p className="nx-t-fn nx-l2 nx-num" style={{ textAlign: "center", margin: "12px var(--m-side) 24px" }}>Showing {search.items.length} of {search.total}. Keep typing to narrow.</p>}
  </>;
  return <Page title={STOCK_LOCATOR_NAME} trail={<Live online={online} />} under={field}>{body}</Page>;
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
  const app = useRoot(), front = useNav().tab === "stock";
  const registry = useRegistry(front), online = useOnline();
  const product = useMemo(() => (app?.products || []).find((p) => p && p.id === productId) || null, [app?.products, productId]);
  return (
    <Page title="Product" large={false} trail={<Live online={online} />}>
      {!app ? <SkeletonRows n={4} photo={76} />
        : !product ? <State icon="search" title="Product Not Found" text="It is not in the product list on this device." />
        : <ProductStock key={product.id} product={product} registry={registry} online={online} front={front} />}
    </Page>
  );
}

/** One product in every location (today's ProductResult). Try Again starts its reads afresh, as today's Retry. */
function ProductStock(props) {
  const [nonce, setNonce] = useState(0);
  return <Stock key={nonce} {...props} onRetry={() => setNonce((n) => n + 1)} />;
}

const order = (id) => READ_LOCATION_IDS.indexOf(id);

function Stock({ product, registry, online, front, onRetry }) {
  const { cellsByLoc, settled, settledIds, errorIds } = useLocatorStock(front ? product.id : null);
  const view = useMemo(() => locatorView(product, cellsByLoc, registry), [product, cellsByLoc, registry]);
  const [selRaw, setSel] = useState(null);   // the chosen size: drawing only
  // A chosen size that sells out while on screen drops out of the strip: forget it then.
  const sel = selRaw != null && view.bySize.some((s) => s.key === selRaw) ? selRaw : null;
  const num = labelNumberOf(product), brand = brandOf(product);
  const meta = [num ? `#${num}` : null, product.sku ? String(product.sku) : null, priceText(product)].filter(Boolean).join(" · ");
  const failed = new Set(errorIds), nothingAnswered = settledIds.size === 0;
  // The fixed location order until every location has answered, so rows do not jump as reads land; then in stock first.
  const list = settled ? view.rows : [...view.rows].sort((a, b) => order(a.id) - order(b.id));
  const size = (s) => (s.label == null ? "One size" : <SizeTag size={s.label} item={product} />);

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

      {errorIds.length > 0 && <div className="nx-note" role="status"><Icon name="warning" size={20} className="nx-yellow" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>Couldn't reach {plural(errorIds.length, "location")}.</div><button type="button" className="nx-cap nx-cap--tint" data-act="retry" onClick={onRetry}>Try Again</button></div>}
      {!online && <div className="nx-note" role="status"><Icon name="info" size={20} className="nx-l2" /><div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{nothingAnswered ? "No connection. Stock can't be checked right now. It will load when you're back online." : "Offline. Showing the copy on this phone."}</div></div>}

      {settled && view.bySize.length > 0 && <section className="nx-group">
        <div className="nx-group__h nx-t-fn">Sizes</div>
        <div className="nx-sizes" role="group" aria-label="Show one size">
          {view.bySize.map((s) => <button type="button" key={s.key} className="nx-sz" data-size={s.key} aria-pressed={sel === s.key} onClick={() => setSel((cur) => (cur === s.key ? null : s.key))}><b>{size(s)}</b><small className="nx-num">{s.qty}</small></button>)}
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
