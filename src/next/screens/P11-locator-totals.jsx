// ─── TOTAL STOCK (S145-REDESIGN, package P11-locator) ────────────────────────
// Today's screen: src/components/stock/NetworkTotals.jsx (line C131). Read-only, end to end.
// The same reads as today: /locations, and one-shot reads of stock/{loc}/{pid} for the
// counted locations, only for the rows on screen, a page of 25 at a time, through
// today's own store (loadTotals and its cache, which this screen shares with the old one).
// The sums, the sort, the page and the locations counted are today's functions
// (networkTotalsCore, onlinePool). Reads start only while the Stock tab is in front.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { usePathState } from "../../components/stock/useStock";
import { DEFAULT_LOCATIONS, labelFor } from "../../components/stock/locations";
import { countedLocations, sortRows, visibleProducts } from "../../components/stock/networkTotalsCore";
import { cachedTotals, forgetTotals, loadTotals, totalsFailed, totalsReadAt } from "../../components/stock/networkTotalsStore";
import { searchProducts } from "../../utils/productSearch";
import { onlineUnits } from "../../utils/onlinePool";
import { useRoot } from "../engine";
import { Page, Search, Segmented, SkeletonRows, State, cx } from "../kit";
import { useNav } from "../nav";
import { ProductPic } from "./shared";

// NetworkTotals.jsx line 41. The page decides how many products are read at once, so it
// must stay the same number: the hand-in asks for it to be exported.
const PAGE = 25;

export function TotalStock() {
  const app = useRoot(), front = useNav().tab === "stock";
  // As today when no registry is handed down (App.jsx gives none): its own /locations read.
  const own = usePathState("locations", front);
  const reg = own.value || null;
  const registryReady = own.settled;
  const locationIds = useMemo(() => {
    const seed = Object.fromEntries(DEFAULT_LOCATIONS.map((l) => [l.id, l]));
    const map = reg && Object.keys(reg).length ? reg : seed;
    return countedLocations(Object.keys(map), map);
  }, [reg]);

  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("desc");
  const [pageSize, setPageSize] = useState(PAGE);
  const [tick, forceRender] = useState(0);
  const [reload, setReload] = useState(0);   // only Try Again and Refresh (see NetworkTotals.jsx 69-77)
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const products = app?.products;
  const catalogue = useMemo(() => (products || []).filter((p) => p && p.id && p.name), [products]);
  const matches = useMemo(() => searchProducts(catalogue, query, { limit: catalogue.length }), [catalogue, query]);
  const shown = useMemo(() => visibleProducts(catalogue, matches, query, pageSize), [catalogue, matches, query, pageSize]);

  // Totals for exactly the rows on screen, and nothing else; not while another tab is in front.
  useEffect(() => {
    if (!registryReady || !front) return;
    const missing = shown.filter((p) => !cachedTotals(p.id, locationIds) && !totalsFailed(p.id, locationIds)).map((p) => p.id);
    if (!missing.length) return;
    setLoading(true);
    loadTotals(missing, locationIds, () => { if (mounted.current) forceRender((n) => n + 1); })
      .finally(() => { if (mounted.current) { setLoading(false); forceRender((n) => n + 1); } });
  }, [shown, locationIds, registryReady, reload, front]);

  const rows = useMemo(
    () => sortRows(shown.map((p) => ({ id: p.id, name: p.name, product: p, totals: cachedTotals(p.id, locationIds), failed: totalsFailed(p.id, locationIds) })), direction),
    [shown, direction, locationIds, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pool = query.trim() ? matches.length : catalogue.length;
  const more = pageSize < pool;
  const retry = (productId) => { forgetTotals(productId, locationIds); setReload((n) => n + 1); };
  const refresh = () => { forgetTotals(); setReload((n) => n + 1); };
  const counted = locationIds.map((id) => labelFor(id, reg)).join(", ");
  const readAt = totalsReadAt();

  // The next page comes as the list nears its end, as today; the scroller of this screen is the root.
  const sentinel = useRef(null);
  const hasObserver = typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    if (!hasObserver || !more || loading || !front) return undefined;
    const node = sentinel.current;
    if (!node) return undefined;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setPageSize((n) => n + PAGE); }, { root: node.closest(".nx-scroll"), rootMargin: "600px 0px" });
    io.observe(node);
    return () => io.disconnect();
  }, [hasObserver, more, loading, pageSize, query, front]);

  const under = <>
    <Search value={query} onChange={(v) => { setQuery(v); setPageSize(PAGE); }} placeholder="Search a product" />
    <Segmented label="Order" value={direction} onChange={setDirection} options={[["desc", "Most First"], ["asc", "Least First"]]} />
  </>;
  const trail = <button type="button" className="nx-back" data-act="refresh" disabled={loading} onClick={refresh} style={{ paddingRight: 12 }}>Refresh</button>;
  return (
    <Page title="Total Stock" trail={trail} under={under}>
      {/* The scope of the number, never absent (NetworkTotals.jsx 170-175). */}
      <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 8px" }} data-testid="totals-scope">
        All sizes at {counted}. Online is what the website may sell: the exact number sent to Shopify, the sizes the product lists, never In Transit.
        <span className="nx-num" style={{ visibility: readAt && !loading ? "visible" : "hidden" }}> Counted at {readAt ? readAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "00:00"}.</span>
      </p>
      {!app ? <SkeletonRows n={8} photo={56} />
        : rows.length === 0 ? <State icon="search" title={query.trim() ? "No Results" : "No Products"} text={query.trim() ? "No products match." : undefined} />
        : <div role="list">{rows.map((r) => <TotalRow key={r.id} row={r} onRetry={retry} />)}</div>}
      {more && <div ref={sentinel} style={{ padding: "12px var(--m-side) 24px", textAlign: "center" }}>
        {hasObserver ? <span className="nx-t-fn nx-l2 nx-num">{shown.length} of {pool}</span>
          : <button type="button" className="nx-btn" onClick={() => setPageSize((n) => n + PAGE)}>Show More, {shown.length} of {pool}</button>}
      </div>}
    </Page>
  );
}

function TotalRow({ row, onRetry }) {
  const t = row.totals, total = t ? t.total : null;
  // The Shopify push's rule (onlinePool.js), from the same reads.
  const online = t?.cells ? onlineUnits(t.cells, row.product?.sizes) : null;
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-product={row.id}>
      <ProductPic product={row.product} size={56} />
      <span className="nx-row__t"><span className="nx-clip2">{row.name}</span></span>
      <span className="nx-live" style={{ display: "grid", justifyItems: "end", minWidth: 64, textAlign: "right" }}>
        {/* A read that failed is never shown as 0. */}
        {row.failed && total == null
          ? <button type="button" className="nx-cap nx-cap--grey" data-act="retry" onClick={() => onRetry(row.id)}>Try Again</button>
          : total == null ? <span className="nx-skel" style={{ width: 36, height: 26 }} role="status" aria-label="Counting" />
          : <span className={cx("nx-t-t2 nx-num", total === 0 && "nx-l3")} style={{ fontWeight: 700 }} data-total>{total}</span>}
        {online != null && <span className={cx("nx-t-c1 nx-num", online === 0 ? "nx-l3" : "nx-l2")} data-online>Online {online}</span>}
      </span>
    </div>
  );
}
