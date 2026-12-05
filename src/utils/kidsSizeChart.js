// ─── KIDS' SNEAKER SIZE CHART — EU = UK ("size by age" / "kiddy size") ───────
// Junid's chart, 4 Dec 2026. ONE table, used by every staff screen so they all
// agree. The same file (identical rows) lives in marathon-pos-app at
// src/utils/kidsSizeChart.js; each repo's test pins every row.
//
// DISPLAY ONLY. Nothing here is ever written, keyed, sent or stored: the stored
// size stays the stored size, and the other system is only shown beside it.
// No formula, no other conversion — a size not in this table gets no pair.
//
// THE TRAP: UK 1, 2 and 2.5 here are KIDS sizes (EU 33–35). An adult UK size
// must never be read through this table, so it is only consulted for a product
// that isKidsSneaker() says is a kids' sneaker. UK values stay TEXT ("2.5").
export const KIDS_EU_TO_UK = Object.freeze({
  "24": "5",
  "25": "6",
  "26": "7",
  "27": "8",
  "28": "9",
  "29": "10",
  "30": "11",
  "31": "12",
  "32": "13",
  "33": "1",
  "34": "2",
  "35": "2.5",
});

const UK_TO_EU = Object.freeze(
  Object.fromEntries(Object.entries(KIDS_EU_TO_UK).map(([eu, uk]) => [uk, eu])),
);

const realSizeList = (product) =>
  (Array.isArray(product?.sizes) ? product.sizes : [])
    .map((s) => String(s ?? "").trim())
    .filter((s) => s && s !== "_" && s !== "Free Size");

const KIDS_WORD = /\bkids?\b/i;

/**
 * Is this product a kids' sneaker? Uses the real fields:
 *  - the product's categoryKey is "kids-shoes" (the taxonomy's kids category), or
 *  - a clearly-footwear product (category "Footwear" or productType "sneaker",
 *    never Clothing/Accessories/Perfume) that either has the word "Kids" in its
 *    name (Junid, 5 Dec 2026: every kids product carries it, soccer boots
 *    included) or whose real sizes are ALL numbers in the kids EU run 24-35.
 * Adult sneakers are stored UK 3-13 and adult EU starts at 36, so the size-run
 * test never meets an adult shoe. Clothing is never kids' sneakers (kids waist
 * sizes 28-35 look the same).
 */
export function isKidsSneaker(product) {
  if (!product) return false;
  if (product.productType === "clothing" || product.category === "Clothing") return false;
  if (String(product.categoryKey || "").trim() === "kids-shoes") return true;
  if (product.category === "Accessories" || product.category === "Perfume") return false;
  if (!(product.category === "Footwear" || product.productType === "sneaker")) return false;
  if (KIDS_WORD.test(String(product.name || ""))) return true;
  const sizes = realSizeList(product);
  return sizes.length > 0 && sizes.every((s) => Object.prototype.hasOwnProperty.call(KIDS_EU_TO_UK, s));
}

/**
 * Which scale a kids' product is stored in, decided ONCE per product (never per
 * size): "eu" if any size is a chart EU value; "uk" if every real size is a chart
 * UK value, or (a product with "Kids" in its name, no EU size on it) at least one
 * is, and the rest (3, 4, 5.5 ...) simply stay alone; otherwise null (no pairs).
 */
function storedScale(product) {
  const sizes = realSizeList(product);
  if (sizes.some((s) => Object.prototype.hasOwnProperty.call(KIDS_EU_TO_UK, s))) return "eu";
  const ukHits = sizes.filter((s) => Object.prototype.hasOwnProperty.call(UK_TO_EU, s)).length;
  if (sizes.length && ukHits === sizes.length) return "uk";
  // Soccer boots stored UK 3-11 (Junid, 5 Dec): needs a UK 8-13 size too, so an older-kid run (3-6) is never read as toddler sizes.
  const bigUk = sizes.some((s) => ["8", "9", "10", "11", "12", "13"].includes(s));
  if (ukHits > 0 && bigUk && KIDS_WORD.test(String(product?.name || ""))) return "uk";
  return null;
}

/** The matched pair for a stored size on a kids' sneaker, or null. */
export function kidsSizePair(size, product) {
  if (!isKidsSneaker(product)) return null;
  const s = String(size ?? "").trim();
  const scale = storedScale(product);
  if (scale === "eu" && Object.prototype.hasOwnProperty.call(KIDS_EU_TO_UK, s)) return { eu: s, uk: KIDS_EU_TO_UK[s] };
  if (scale === "uk" && Object.prototype.hasOwnProperty.call(UK_TO_EU, s)) return { eu: UK_TO_EU[s], uk: s };
  return null;
}

/** "30 / UK 11" for a kids' sneaker size on the chart; null otherwise (show stored size alone). */
export function kidsBothLabel(size, product) {
  const p = kidsSizePair(size, product);
  return p ? `${p.eu} / UK ${p.uk}` : null;
}

/** Stored sizes of a kids' sneaker that are not on the chart (to list for Junid). */
export function kidsSizesOutsideChart(product) {
  if (!isKidsSneaker(product)) return [];
  return realSizeList(product).filter((s) => !kidsSizePair(s, product));
}
