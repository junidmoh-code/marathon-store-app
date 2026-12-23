// ─── ENGINE of NetworkTotals.jsx ───
// Moved out of NetworkTotals.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useNetworkTotalsEngine: Total Stock: counted locations, search, page, the totals reads, retry and refresh
// useTotalsRowEngine: one Total Stock row: its total and online figure
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathState } from "./useStock";
import { DEFAULT_LOCATIONS, labelFor } from "./locations";
import { searchProducts } from "../../utils/productSearch";
import { sortRows, visibleProducts, countedLocations } from "./networkTotalsCore";
import { loadTotals, cachedTotals, totalsFailed, totalsReadAt, forgetTotals } from "./networkTotalsStore";
import { onlineUnits } from "../../utils/onlinePool";

/*@lift core1*/

const PAGE = 25;/*@end core1*/

export {
  PAGE,
};

export function useNetworkTotalsEngine({ products = [], registry, onExit }) {/*@lift useNetworkTotalsEngine*/
  // StockView used to hand the registry down; as a home module there is no
  // parent subscription, so read it here — through usePathState, because a bare
  // null cannot tell "not answered yet" from "empty" from "denied", and gating
  // on null would leave a user whose rules deny /locations counting forever.
  const havePropRegistry = !!(registry && Object.keys(registry).length);
  const own = usePathState("locations", !havePropRegistry);
  const reg = havePropRegistry ? registry : (own.value || null);
  const registryReady = havePropRegistry || own.settled;

  const locationIds = useMemo(() => {
    const seed = Object.fromEntries(DEFAULT_LOCATIONS.map(l => [l.id, l]));
    const map = reg && Object.keys(reg).length ? reg : seed;
    return countedLocations(Object.keys(map), map);
  }, [reg]);

  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("desc");
  const [pageSize, setPageSize] = useState(PAGE);
  const [tick, forceRender] = useState(0);
  // Bumped ONLY by Retry and Refresh. Deliberately separate from `tick`: `tick`
  // fires once per row that lands, and if the fetch effect depended on it, every
  // arriving row would re-enter the effect while its siblings were still in
  // flight — cachedTotals is still null for those, so they look "missing" again
  // and a fresh loadTotals chain is spawned per row. The reads themselves are
  // deduped by the store's inflight map, so nothing extra is DOWNLOADED, but the
  // promise chains multiply quadratically. It showed up as a test worker running
  // out of heap; on a tablet it would show up as the page locking under a thumb.
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  // Set on EVERY mount, not declared true once: StrictMode mounts, tears down
  // and remounts in development, and a flag only ever cleared would stay false
  // for the life of the instance — totals would load while the page rendered
  // nothing, in the one environment this gets iterated in.
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const catalogue = useMemo(() => (products || []).filter(p => p && p.id && p.name), [products]);

  // The SAME matcher every other product search box in this app uses. No cap:
  // a cap would silently truncate the match set and then print its own truncated
  // size as the denominator. The page size is what bounds the cost.
  const matches = useMemo(
    () => searchProducts(catalogue, query, { limit: catalogue.length }),
    [catalogue, query],
  );

  const shown = useMemo(
    () => visibleProducts(catalogue, matches, query, pageSize),
    [catalogue, matches, query, pageSize],
  );

  // Fetch totals for exactly the rows on screen, and nothing else.
  useEffect(() => {
    if (!registryReady) return;
    const missing = shown.filter(p => !cachedTotals(p.id, locationIds) && !totalsFailed(p.id, locationIds)).map(p => p.id);
    if (!missing.length) return;
    setLoading(true);
    loadTotals(missing, locationIds, () => { if (mounted.current) forceRender(n => n + 1); })
      .finally(() => { if (mounted.current) { setLoading(false); forceRender(n => n + 1); } });
  }, [shown, locationIds, registryReady, reload]);

  const rows = useMemo(
    () => sortRows(shown.map(p => ({ id: p.id, name: p.name, product: p, totals: cachedTotals(p.id, locationIds), failed: totalsFailed(p.id, locationIds) })), direction),
    // `tick` is the signal that the totals cache changed under us; shown and
    // direction alone cannot observe a Map mutation.
    [shown, direction, locationIds, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const pool = query.trim() ? matches.length : catalogue.length;
  const more = pageSize < pool;
  const retry = (productId) => { forgetTotals(productId, locationIds); setReload(n => n + 1); };
  const refresh = () => { forgetTotals(); setReload(n => n + 1); };

  const counted = locationIds.map(id => labelFor(id, reg)).join(", ");
  const readAt = totalsReadAt();

  // ── SCROLL, DON'T PRESS ─────────────────────────────────────────────────────
  // The next page loads on its own as he gets near the bottom. An observer on a
  // sentinel, not a scroll handler: it fires when the sentinel actually comes
  // into view, so pages arrive one at a time as he scrolls and the bytes still
  // track what he has actually looked at — the whole reason this screen does not
  // read /stock outright. rootMargin buys a page of runway so the numbers are
  // usually there by the time he reaches them.
  //
  // The button stays as a fallback for a browser with no IntersectionObserver
  // (and for the tests, which run without one). It is not the primary path.
  const sentinel = useRef(null);
  const hasObserver = typeof IntersectionObserver !== "undefined";/*@end useNetworkTotalsEngine*/
  return {
    havePropRegistry, own, reg, registryReady, locationIds, query, setQuery, direction, setDirection, pageSize, setPageSize, tick, forceRender, reload,
    setReload, loading, setLoading, mounted, catalogue, matches, shown, rows, pool, more, retry, refresh, counted, readAt, sentinel, hasObserver,
  };
}

export function useTotalsRowEngine({ row, onRetry }) {/*@lift useTotalsRowEngine*/
  const t = row.totals;
  const total = t ? t.total : null;
  // The same reads, the Shopify push's rule (onlinePool.js). Only the counted
  // locations were read; every one the online pool excludes is skipped by name.
  const online = t?.cells ? onlineUnits(t.cells, row.product?.sizes) : null;/*@end useTotalsRowEngine*/
  return {
    t, total, online,
  };
}
