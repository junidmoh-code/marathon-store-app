// Missing Prices: drafts belong to the product being edited only, and a typed
// stock price far from the product's own kind (same brand + category, same
// upload) is questioned before it is saved. Pure, no database reads.

const isPos = (v) => typeof v === "number" ? Number.isFinite(v) && v > 0 : (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) > 0);

const draftOf = (v) => (isPos(v) ? String(v) : "");

// Drafts for the edit card: the product's own price, or "" when missing.
export const draftsFor = (product) => ({
  cost: draftOf(product?.stockPrice),
  retail: draftOf(product?.retailPrice),
});

const brandOrWord = (p) => {
  const brand = typeof p?.brand === "string" ? p.brand.trim() : "";
  if (brand) return brand;
  const name = typeof p?.name === "string" ? p.name.trim() : "";
  return name.split(/\s+/)[0] || "";
};

export const kindOf = (p) => `${brandOrWord(p).toLowerCase()}|${p?.categoryKey || ""}`;

const timeOf = (p) => {
  if (typeof p?.createdAt === "number" && Number.isFinite(p.createdAt)) return p.createdAt;
  const m = /^p(\d+)$/.exec(p?.id || "");
  return m ? Number(m[1]) : null;
};

const medianOf = (nums) => {
  const s = [...nums].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function outOfLineWithKind({ product, stockPrice, products, ratio = 2, windowMs = 24 * 3600 * 1000 }) {
  const stock = Number(stockPrice);
  if (!product || !Number.isFinite(stock) || stock <= 0) return null;
  const kind = kindOf(product);
  const t = timeOf(product);
  const prices = [];
  for (const o of products || []) {
    if (!o || o.id === product.id || kindOf(o) !== kind) continue;
    const sp = Number(o.stockPrice);
    if (!(sp > 0)) continue;
    if (t != null) {
      const ot = timeOf(o);
      if (ot == null || Math.abs(ot - t) > windowMs) continue;
    }
    prices.push(sp);
  }
  if (prices.length < 2) return null;
  const median = medianOf(prices);
  if (stock * ratio <= median || stock >= median * ratio) {
    return { median, count: prices.length, kindLabel: `${brandOrWord(product)} ${product.categoryKey || ""}`.trim() };
  }
  return null;
}
