// ─── PRICE LOOKS WRONG (Junid, 3 Dec 2026) ───────────────────────────────────
// Nine shirts arrived at R650/R750 instead of R300/R350 and went to the groups
// and the website. A price is always SAVED, but a product whose price looks
// wrong cannot be approved, posted to the groups or published to Shopify until
// the price (or its category) is fixed.
//
// The flag is WORKED OUT from the live product every time, never stored: every
// way a price can be saved is covered, and fixing the price clears it at once.
//
// The per-category retail ceilings live at /settings/priceCeilings
// ({ categoryKey: rands }) and change without a deploy. 0 or false there = no
// ceiling for that category. A category not in the node uses the seed below.
//
// The app, the Cloud Functions and the Shopify scripts import this file. The group
// poster (marathon-group-poster src/price-sanity.mjs) carries a copy: change both.
export const PRICE_CEILINGS_PATH = "settings/priceCeilings";
export const DEFAULT_PRICE_CEILINGS = Object.freeze({ "t-shirts": 500, "golf-t-shirts": 500 });

const price = (v) => (Number(v) > 0 && Number.isFinite(Number(v)) ? Number(v) : null);

/** The retail ceiling for a category, or null when it has none. */
export function ceilingFor(categoryKey, ceilings) {
  const own = ceilings && typeof ceilings === "object" ? ceilings[categoryKey] : undefined;
  if (own === undefined || own === null) return Object.hasOwn(DEFAULT_PRICE_CEILINGS, categoryKey) ? DEFAULT_PRICE_CEILINGS[categoryKey] : null;
  return price(own);
}

/**
 * Why this product's price looks wrong, in words for staff, or null. Pure.
 * wasPrice: on special, retailPrice IS the special price; the normal one is at /specials/{pid}/wasPrice and is judged.
 */
export function priceLooksWrong(product, ceilings = null, wasPrice = null) {
  if (!product) return null;
  const stock = price(product.stockPrice), retail = price(wasPrice) ?? price(product.retailPrice);
  if (stock !== null && retail !== null && stock > retail) return `price looks wrong: stock price R${stock} is above retail price R${retail}`;
  const max = ceilingFor(product.categoryKey, ceilings);
  if (max !== null && retail !== null && retail > max) return `price looks wrong: retail price R${retail} is above the R${max} limit for this category`;
  return null;
}

/**
 * The same answer read live: keyed scalars and the small ceilings node. `read(path)` → value.
 * product: the record the caller is about to post or publish from, so the price judged IS the price used.
 */
export async function readPriceLooksWrong(read, pid, product = null) {
  const field = (f) => (product ? product[f] : read(`products/${pid}/${f}`));
  const [stockPrice, retailPrice, categoryKey, ceilings, wasPrice] = await Promise.all([
    field("stockPrice"), field("retailPrice"), field("categoryKey"), read(PRICE_CEILINGS_PATH), read(`specials/${pid}/wasPrice`),
  ]);
  return priceLooksWrong({ stockPrice, retailPrice, categoryKey }, ceilings, wasPrice);
}
