// ─── S100-FILTER (Junid, 17 Dec 2026): brand, price and size filter ─────────
// Staff find shoes by brand, price and size — any one alone or any mix, with
// the typed search on top ("Jordan" + size 8 + R450). Pure: no firebase, no
// react. Everything here runs on data the device already holds.
//
// PRICE is retailPriceOf(product) — the very price the assistant cards and the
// quick view print — so what staff filter by is what they see. A product with
// no price is left out whenever a price is set.
//   • one box filled (from OR to)  → that exact price ("450" works alone)
//   • both boxes filled            → from..to, inclusive
//   • a tapped quick range         → that range (open ends allowed)
// SIZE matches when the shop can ORDER that size right now by the size sheet's
// own rule (not out, not still loading) OR the size is out but carries the live
// display sign (then the product is a "display only" match: the last pair).
// A size still loading is never a miss and never a match: it makes the
// answer "Checking stock…", never an empty list.
// BRAND is product.brand (the list in utils/brands.js writes it).

export const PRICE_RANGES = Object.freeze([
  { id: "u300", label: "Under R300", min: 0, max: 299.99 },
  { id: "300-500", label: "R300–R500", min: 300, max: 500 },
  { id: "500-800", label: "R500–R800", min: 500.01, max: 800 },
  { id: "800-1200", label: "R800–R1200", min: 800.01, max: 1200 },
  { id: "1200+", label: "R1200 and up", min: 1200.01, max: Infinity },
]);

export const emptyFilter = () => ({ brands: [], sizes: [], price: { from: "", to: "", range: null } });

const num = (v) => {
  const s = String(v ?? "").trim();
  if (!/^\d+([.,]\d+)?$/.test(s)) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** The price bounds a price filter means, or null when no price is set. */
export function priceBounds(price) {
  if (!price) return null;
  if (price.range) {
    const r = PRICE_RANGES.find((x) => x.id === price.range);
    return r ? { min: r.min, max: r.max, exact: false, label: r.label } : null;
  }
  const a = num(price.from), b = num(price.to);
  if (a === null && b === null) return null;
  if (a !== null && b !== null) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    return { min: lo, max: hi, exact: false, label: `R${lo}–R${hi}` };
  }
  const v = a !== null ? a : b;
  return { min: v, max: v, exact: true, label: `R${v}` };
}

export function priceMatches(price, bounds) {
  if (!bounds) return true;
  if (price === null || price === undefined) return false;
  if (bounds.exact) return Math.abs(price - bounds.min) < 0.005;
  return price >= bounds.min && price <= bounds.max;
}

/** How many options are set (the button's badge). */
export function activeCount(f) {
  if (!f) return 0;
  return (f.brands?.length || 0) + (f.sizes?.length || 0) + (priceBounds(f.price) ? 1 : 0);
}
export const isActive = (f) => activeCount(f) > 0;

const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
export const toggleBrand = (f, b) => ({ ...f, brands: toggle(f.brands, b) });
export const toggleSize = (f, s) => ({ ...f, sizes: toggle(f.sizes, s) });
export const setRange = (f, id) => ({ ...f, price: f.price.range === id ? { from: "", to: "", range: null } : { from: "", to: "", range: id } });
// A comma before one or two final digits is a decimal ("449,99"); any other comma is a thousands mark ("1,200").
const cleanPrice = (v) => String(v ?? "").replace(/,(\d{1,2})$/, ".$1").replace(/[^\d.]/g, "").slice(0, 8);
export const setPriceBox = (f, which, value) => ({ ...f, price: { ...f.price, range: null, [which]: cleanPrice(value) } });
export const clearPrice = (f) => ({ ...f, price: { from: "", to: "", range: null } });

/** Brands with products in `list`, most common first. Products with no brand are not options. */
export function brandOptions(list) {
  const m = new Map();
  for (const p of list || []) if (p && p.brand) m.set(p.brand, (m.get(p.brand) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/** The size labels staff see for the products in `list`: [{ label, count }], in size order. */
export function sizeOptions(list, { sizesOf, labelOf, order }) {
  const m = new Map();
  for (const p of list || []) {
    const seen = new Set();
    for (const sz of sizesOf(p)) {
      const label = labelOf(p, sz);
      if (!label || seen.has(label)) continue;
      seen.add(label);
      m.set(label, (m.get(label) || 0) + 1);
    }
  }
  const labels = [...m.keys()];
  const ordered = (order || defaultSizeOrder)(labels);
  return ordered.map((label) => ({ label, count: m.get(label) }));
}

const LETTER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "ONE SIZE"];
/** Size labels in the order staff expect: numbers ascending (a kids "30 / UK 11" by its first number), then letter sizes S..XXXL, then the rest. */
export function defaultSizeOrder(labels) {
  const key = (l) => {
    const m = /^\s*(\d+(?:[.,]\d+)?)/.exec(l);
    if (m) return [0, Number(m[1].replace(",", ".")), l];
    const i = LETTER.indexOf(String(l).trim().toUpperCase().split("-")[0]);   // "M-32" ranks as M
    if (i >= 0) return [1, i, l];
    return [2, 0, l];
  };
  return [...labels].sort((a, b) => {
    const A = key(a), B = key(b);
    return A[0] - B[0] || A[1] - B[1] || String(A[2]).localeCompare(String(B[2]));
  });
}

/** Same products in the same order? (A stock tick must not hand the grid a new list.) */
export function sameFilterResult(a, b) {
  if (!a || !b || a.loading !== b.loading || a.list.length !== b.list.length || a.lastPairIds.size !== b.lastPairIds.size) return false;
  for (let i = 0; i < a.list.length; i++) if (a.list[i] !== b.list[i]) return false;
  for (const id of a.lastPairIds) if (!b.lastPairIds.has(id)) return false;
  return true;
}

const NONE = Object.freeze({ list: null, lastPairIds: new Set(), loading: false, active: false });

/**
 * Narrow `list` by the filter. With no filter set it returns the SAME list
 * (same reference, same order) — typed search results stay exactly as before.
 * → { list, lastPairIds:Set<productId>, loading:boolean, active:boolean }
 *   loading: some product's wanted size is still loading, so `list` may grow.
 * `sizeState(p, sz)` → { out, loading, dInfo } is the size sheet's own answer.
 */
export function applyProductFilter(list, filter, { retailPriceOf, sizesOf, labelOf, sizeState }) {
  if (!isActive(filter)) return { ...NONE, list };
  const brands = filter.brands?.length ? new Set(filter.brands) : null;
  const sizes = filter.sizes?.length ? new Set(filter.sizes) : null;
  const bounds = priceBounds(filter.price);
  const lastPairIds = new Set();
  let loading = false;
  const out = [];
  for (const p of list || []) {
    if (brands && !brands.has(p.brand)) continue;
    if (bounds && !priceMatches(retailPriceOf(p), bounds)) continue;
    if (sizes) {
      let orderable = false, onDisplay = false, pending = false;
      for (const sz of sizesOf(p)) {
        if (!sizes.has(labelOf(p, sz))) continue;
        const st = sizeState(p, sz);
        if (st.loading) pending = true;
        else if (!st.out) orderable = true;
        else if (st.dInfo) onDisplay = true;
        if (orderable) break;
      }
      if (pending && !orderable) loading = true;
      if (!orderable && !onDisplay) continue;
      if (!orderable && onDisplay) lastPairIds.add(p.id);
    }
    out.push(p);
  }
  return { list: out, lastPairIds, loading, active: true };
}
