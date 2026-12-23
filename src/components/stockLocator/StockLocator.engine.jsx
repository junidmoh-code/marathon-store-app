// ─── ENGINE of StockLocator.jsx ───
// Moved out of StockLocator.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useStockLocatorEngine: the Stock Locator search: query, results, recent list, which product is open
// useLocatorResultEngine: one product in every location: reads, rows, sizes, the chosen size
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathState } from "../stock/useStock";
import { retailPriceOf } from "../../utils/retailPrice";
import { brandInfo } from "../../utils/brands";
import { locatorSearch } from "./locatorSearch";
import { locatorView, labelNumberOf, READ_LOCATION_IDS } from "./locatorCore";
import { useLocatorStock, useOnline } from "./useLocatorStock";

/*@lift core1*/

const order = (id) => READ_LOCATION_IDS.indexOf(id);
const RECENT_KEY = "marathon.stockLocator.recent";
const readRecent = () => {
  try { const v = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; }
  catch { return []; }
};
const pushRecent = (id) => {
  try {
    const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, 12);
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch { /* storage unavailable — the recent list is a convenience only */ }
};

const priceText = (p) => { const n = retailPriceOf(p); return n == null ? "No price" : `R${n.toLocaleString("en-ZA")}`; };/*@end core1*/
/*@lift core2*/

const brandOf = (p) => {
  if (typeof p?.brand === "string" && p.brand.trim()) return p.brand.trim();
  return brandInfo(p?.name || "").brand || null;
};/*@end core2*/
/*@lift core3*/

// The part of the screen the user can actually see: it shrinks when the phone's
// own keyboard opens (iPhone Safari and Android Chrome shrink the VISUAL viewport,
// not the layout one). Null where unsupported — CSS then falls back to 100dvh.
function useVisibleViewport(active) {
  const [vp, setVp] = useState(null);
  useEffect(() => {
    const v = typeof window !== "undefined" ? window.visualViewport : null;
    if (!active || !v) { setVp(null); return undefined; }
    const on = () => setVp({ h: Math.round(v.height), top: Math.round(v.offsetTop) });
    on();
    v.addEventListener("resize", on);
    v.addEventListener("scroll", on);
    return () => { v.removeEventListener("resize", on); v.removeEventListener("scroll", on); };
  }, [active]);
  return vp;
}/*@end core3*/

export {
  order, RECENT_KEY, readRecent, pushRecent, priceText, brandOf, useVisibleViewport,
};

export function useStockLocatorEngine({ products = [], onExit }) {/*@lift useStockLocatorEngine*/
  // Read through usePathState (not a bare null) so a denied /locations read just
  // falls back to the seed labels instead of blocking the screen.
  const locs = usePathState("locations");
  const registry = locs.value && Object.keys(locs.value).length ? locs.value : undefined;
  const online = useOnline();

  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState(null);
  const [nonce, setNonce] = useState(0);
  const [recent, setRecent] = useState(readRecent);
  const inputRef = useRef(null);
  const bodyRef = useRef(null);
  const nearBottom = useRef(true);
  const [typing, setTyping] = useState(false); // the phone keyboard is up (input focused)

  useEffect(() => { inputRef.current?.focus?.(); }, []);

  const deferred = useDeferredValue(query);
  const search = useMemo(() => locatorSearch(products, deferred), [products, deferred]);
  const byId = useMemo(() => new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p])), [products]);

  const shownId = openId || search.exact?.id || null;
  const product = shownId ? byId.get(shownId) || (search.exact?.id === shownId ? search.exact : null) : null;
  // The search step fills the VISIBLE screen (above the phone's own keyboard)
  // and stacks its list from the bottom. The product screen scrolls as before.
  const fit = !product;
  const vp = useVisibleViewport(fit);

  // Keep the best match (the lowest row) in view as the list changes.
  const pin = () => { const el = bodyRef.current; if (el) el.scrollTop = el.scrollHeight; };
  useLayoutEffect(() => { if (fit) { nearBottom.current = true; pin(); } }, [fit, search, recent]);
  // The keyboard opening or closing re-pins only if the user had not scrolled up.
  useLayoutEffect(() => { if (fit && nearBottom.current) pin(); }, [fit, vp?.h]);
  const onBodyScroll = (e) => { const el = e.currentTarget; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };

  const open = (id) => { inputRef.current?.blur?.(); setOpenId(id); pushRecent(id); setRecent(readRecent()); };
  // An exact code shows its product at once, with no tap. It is NOT added to
  // Recent here: a longer code typed digit by digit passes through other
  // products' exact numbers on the way, and those were never looked at.

  const change = (v) => { setQuery(v); setOpenId(null); };
  // Back: a product opened from the list → back to the list. A product shown
  // because its exact code was typed → back to an empty search. Otherwise leave.
  const goBack = () => {
    if (openId && openId !== search.exact?.id) setOpenId(null);
    else if (product) { change(""); inputRef.current?.focus?.(); }
    else onExit?.();
  };
  const openFirst = () => { if (search.exact) open(search.exact.id); else if (search.items.length) open(search.items[0].id); };
  const recentProducts = recent.map((id) => byId.get(id)).filter(Boolean).slice(0, 6);
  const q = query.replace(/\s+/g, " ").trim();/*@end useStockLocatorEngine*/
  return {
    locs, registry, online, query, setQuery, openId, setOpenId, nonce, setNonce, recent, setRecent, inputRef, bodyRef, nearBottom, typing, setTyping,
    deferred, search, byId, shownId, product, fit, vp, pin, onBodyScroll, open, change, goBack, openFirst, recentProducts, q,
  };
}

export function useLocatorResultEngine({ product, registry, online, onRetry }) {/*@lift useLocatorResultEngine*/
  const { cellsByLoc, settled, settledIds, errorIds } = useLocatorStock(product.id);
  const view = useMemo(() => locatorView(product, cellsByLoc, registry), [product, cellsByLoc, registry]);
  const [selRaw, setSel] = useState(null); // selected size key — pure UI state
  // A selected size that sells out while on screen drops out of the strip: forget it then.
  const sel = selRaw != null && view.bySize.some((s) => s.key === selRaw) ? selRaw : null;
  useEffect(() => { if (selRaw != null && sel == null) setSel(null); }, [selRaw, sel]);
  const num = labelNumberOf(product);
  const meta = [num ? `#${num}` : null, product.sku ? String(product.sku) : null, priceText(product)].filter(Boolean).join(" · ");
  const brand = brandOf(product);
  const failed = new Set(errorIds);
  const nothingAnswered = settledIds.size === 0;
  const list = settled ? view.rows : [...view.rows].sort((a, b) => order(a.id) - order(b.id));/*@end useLocatorResultEngine*/
  return {
    cellsByLoc, settled, settledIds, errorIds, view, selRaw, setSel, sel, num, meta, brand, failed, nothingAnswered, list,
  };
}
