// S104-SPLITSEARCH (Junid, 18 Dec 2026) — the second, split search bar.
// LEFT half is typed brand + size ("Nike size 6", "Adidas 6", "size 6", "Nike");
// RIGHT half is a price. Pure: no React, no reads. The screen hands it the data
// it already holds (sizeState is the size sheet's own answer).
import { brandInfo, BRANDS, isCanonicalBrand } from "../../utils/brands";

export const emptySplit = () => ({ open: false, left: "", right: "" });

const fold = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’'`]/g, "").replace(/[^a-z0-9&~]+/g, " ").trim();
const NO_LAST_PAIR = new Set();
const LETTER_SIZES = new Set(["xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "xxxl", "3xl", "4xl"]);
const LETTER_NORM = { "2xl": "xxl", "3xl": "xxxl" };
const SIZE_WORDS = new Set(["size", "sizes", "sz", "siz"]);

// Canonical brand for a typed phrase, or null. Exact alias or brand name first,
// then a name inside the phrase, then a unique prefix (3+ letters) of one brand
// while it is still being typed. Anything else ("Trust", "Yellow", "Vests",
// "Yishanhou1261") is NOT a brand.
export function brandFromTyped(phrase) {
  const t = fold(phrase);
  if (!t) return null;
  for (const b of BRANDS) if (fold(b.brand) === t || b.aliases.some((a) => fold(a) === t)) return b.brand;
  const inside = brandInfo(phrase).brand;
  if (inside) return inside;
  if (t.length >= 3) {
    const hits = new Set();
    for (const b of BRANDS) if (fold(b.brand).startsWith(t) || b.aliases.some((a) => fold(a).startsWith(t))) hits.add(b.brand);
    if (hits.size === 1) return [...hits][0];
  }
  return null;
}

/** Read the left half → { brand, size, text } (brand canonical or null; size normalised or null). */
export function parseLeft(text) {
  let words = fold(String(text ?? "").replace(/(\d)[.,](\d)/g, "$1~$2")).split(" ").filter(Boolean).map((w) => w.replace("~", "."));
  // "Nike6" → "nike 6" (only when the letters are a brand, so "Yishanhou1261" stays one junk word)
  words = words.flatMap((w) => {
    const m = /^([a-z]{3,})(\d{1,2}(?:\.\d)?)$/.exec(w);
    return m && !brandFromTyped(w) && brandFromTyped(m[1]) ? [m[1], m[2]] : [w];
  });
  let size = null;
  const rest = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (SIZE_WORDS.has(w)) {
      const nxt = words[i + 1];
      if (nxt && (/^\d+(\.\d)?$/.test(nxt) || LETTER_SIZES.has(nxt))) { size = LETTER_NORM[nxt] || nxt; i++; }
      else if (nxt === "free" || nxt === "one") { size = "free"; i++; if (words[i + 1] === "size") i++; }
      continue;
    }
    if ((w === "free" || w === "one") && words[i + 1] === "size") { size = "free"; i++; continue; }
    if (/^\d+(\.\d)?$/.test(w)) { size = w; continue; }
    if (LETTER_SIZES.has(w)) { size = LETTER_NORM[w] || w; continue; }
    rest.push(w);
  }
  const phrase = rest.join(" ");
  return { brand: phrase ? brandFromTyped(phrase) : null, size, text: phrase };
}

/** The right half → a price number, or null. */
export function parsePrice(text) {
  const s = String(text ?? "").trim().replace(/,(\d{1,2})$/, ".$1").replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export const isSplitActive = (s) => !!s && (parseLeft(s.left).brand !== null || parseLeft(s.left).size !== null || parsePrice(s.right) !== null);

const normSize = (v) => String(v ?? "").toLowerCase().replace(",", ".").replace(/^0+(?=\d)/, "").replace(/\.0+$/, "").trim();
// Does a typed size name this product size? Compared with the raw stored size and
// every number / letter word of the label staff see ("M-32", "36 / UK 6").
export function sizeMatches(typed, sz, label) {
  const t = normSize(typed);
  if (!t) return false;
  if (normSize(sz) === t) return true;
  if (t === "free") return /^(free|one) ?size$|^onesize$/.test(normSize(sz)) || /^(free|one) ?size$/.test(String(label ?? "").toLowerCase().trim());
  if (LETTER_NORM[normSize(sz)] === t) return true;
  return String(label ?? "").toLowerCase().split(/[^a-z0-9.]+/).filter(Boolean).some((w) => normSize(w) === t);
}

const brandCache = new WeakMap();
// A product's canonical brands: its stored brand if canonical, and the brand its
// NAME starts with / contains (brands.js). Junk stored brands never count.
export function productBrands(p) {
  let s = brandCache.get(p);
  if (s && s.n === p.name && s.b === p.brand) return s.set;
  const set = new Set();
  if (p.brand && isCanonicalBrand(p.brand)) set.add(p.brand);
  const fromName = brandInfo(p.name).brand;
  if (fromName) set.add(fromName);
  brandCache.set(p, { n: p.name, b: p.brand, set });
  return set;
}

/**
 * Apply both halves to `list` (the main search's results).
 * Nothing set → the SAME list reference (grid unchanged).
 * → { list, lastPairIds:Set, loading, active, priceOrder }
 * sizeState(p, sz) → { out, loading, dInfo } is the size sheet's own answer.
 */
export function applySplit(list, split, { retailPriceOf, sizesOf, labelOf, sizeState }) {
  const L = parseLeft(split?.left);
  const price = parsePrice(split?.right);
  if (!L.brand && !L.size && price === null) return { list, lastPairIds: NO_LAST_PAIR, loading: false, active: false, priceOrder: false };
  const lastPairIds = new Set();
  let loading = false;
  let rows = [];
  for (let i = 0; i < (list || []).length; i++) {
    const p = list[i];
    if (L.brand && !productBrands(p).has(L.brand)) continue;
    let dist = 0;
    if (price !== null) {
      const v = retailPriceOf(p);
      if (v === null || v === undefined || !Number.isFinite(Number(v))) continue;
      dist = Math.abs(Number(v) - price);
      if (dist > 100) continue;
    }
    if (L.size) {
      let orderable = false, onDisplay = false, pending = false;
      for (const sz of sizesOf(p)) {
        if (!sizeMatches(L.size, sz, labelOf(p, sz))) continue;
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
    rows.push({ p, dist, i });
  }
  if (price !== null) rows.sort((a, b) => a.dist - b.dist || a.i - b.i);
  return { list: rows.map((r) => r.p), lastPairIds, loading, active: true, priceOrder: price !== null };
}

/** Same products, same order, same signs → the previous result (a stock tick must not reset the grid). */
export function sameSplitResult(a, b) {
  if (!a || !b || a.loading !== b.loading || a.priceOrder !== b.priceOrder || a.list.length !== b.list.length || a.lastPairIds.size !== b.lastPairIds.size) return false;
  for (let i = 0; i < a.list.length; i++) if (a.list[i] !== b.list[i]) return false;
  for (const id of a.lastPairIds) if (!b.lastPairIds.has(id)) return false;
  return true;
}

/** Fill the brand cache a slice at a time while the bar is open, so the first keystroke is not the one that pays. Returns a cancel function. */
export function warmBrands(list, { chunk = 250, schedule = (f) => setTimeout(f, 0), cancel = clearTimeout } = {}) {
  let i = 0, h = null, stopped = false;
  const step = () => {
    if (stopped) return;
    for (const end = Math.min(i + chunk, list.length); i < end; i++) productBrands(list[i]);
    if (i < list.length) h = schedule(step);
  };
  h = schedule(step);
  return () => { stopped = true; if (h !== null) cancel(h); };
}
