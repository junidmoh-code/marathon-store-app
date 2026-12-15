// ─── CLOTHING SIZE DISPLAY LABELS ────────────────────────────────────────────
// Clothing tops are stored as letters (S, M, L, XL, XXL, XXXL, 4XL). This maps
// each to a lowercase "letter-number" DISPLAY label (s-30, m-32, …, 4xl-42).
//
// DISPLAY ONLY. The raw stored value ("M") still flows into every stock cell,
// barcode, order and insights key — call formatSize() only at render leaves,
// never on a value used as an object key, a write, or a lookup.
//
// Footwear (numeric shoe sizes) and any bottoms/waist numbers pass through
// unchanged; unknown tokens pass through untouched so nothing ever renders blank.
const CLOTHING_SIZE_LABELS = {
  XS:   "XS-28",
  S:    "S-30",
  M:    "M-32",
  L:    "L-34",
  XL:   "XL-36",
  XXL:  "XXL-38",
  XXXL: "XXXL-40",
  "4XL": "4XL-42",
};

// ─── HEADWEAR HAS NO WAIST NUMBER ────────────────────────────────────────────
// A cap's letter is not a trouser size. isHeadwear() says yes ONLY on a positive
// signal; with no information it says no, so clothing keeps S-30, M-32, L-34.
// MIRROR: marathon-store-app/src/utils/sizeLabel.js — KEEP THE TWO IN SYNC.
const HEADWEAR_KEYS = new Set(["fitted-caps", "caps-beanies", "visors", "bucket-hats", "beanies", "caps", "hats"]);
const HEADWEAR_TEXT = new Set(["caps & hats", "caps & beanies", "caps", "hats", "beanies", "headwear", "fitted caps", "bucket hats", "visors"]);
const HEADWEAR_NAME = /\b(59fifty|9fifty|9forty|39thirty|fitted cap|snapback|beanie|bucket hat|trucker cap|visor)\b/i;
const low = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");

export function isHeadwear(item) {
  if (!item || typeof item !== "object") return false;
  const key = low(item.categoryKey);
  if (key) return HEADWEAR_KEYS.has(key);          // a known category decides alone
  if (HEADWEAR_TEXT.has(low(item.subcategory))) return true;
  if (HEADWEAR_TEXT.has(low(item.category))) return true;
  // No category signal at all (old slips, loose lines): fall back to the name.
  if (!low(item.subcategory) && (!low(item.category) || low(item.category) === "clothing")) {
    return HEADWEAR_NAME.test(String(item.name ?? item.productName ?? ""));
  }
  return false;
}

// `item` (optional): the product or cart/sale line the size belongs to. For
// headwear the letter is shown as stored, with no waist number.
export function formatSize(size, item) {
  if (size == null || size === "") return size;
  if (item && isHeadwear(item)) return size;
  const key = String(size).trim().toUpperCase();
  return CLOTHING_SIZE_LABELS[key] || size;
}
