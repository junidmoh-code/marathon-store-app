// ─── THE WEBSITE PRICE RULE — the one place (moved here from scripts/shopify/priceSync.mjs, 17 Dec 2026) ─────
// What the website adds to an app (store) price, and the price a website customer pays. Shared by:
//   • scripts/shopify/priceSync.mjs   — the Shopify price push (re-exports these three, unchanged)
//   • scripts/lib/swap-line.mjs       — a swap's price: what the customer paid vs what ships (Jamie's swaps and the POS Replace)
//   • functions/webPriceFor           — the POS Replace screen reads the live price when an item is picked
// Pure: no Firebase here. `get(path)` is injected so the same answer is worked out on the Mac mini and in a function.
// Never edit one of these in a copy: change it here.

export const WEB_UPLIFT = "shopify_web_uplift";
/** Each store has its own uplift node (scripts/shopify/storeConfig.mjs storeNode): an order says which store it came from. */
export const upliftPathFor = (sourceStore) => (sourceStore === "concrete" ? `${WEB_UPLIFT}_concrete` : WEB_UPLIFT);

/**
 * The uplift in rands, or 0 for anything that is not a sensible one. An uplift
 * never lowers a price and is never more than the app price itself (a typo).
 */
export function webUpliftOf(value, retail) {
  const u = typeof value === "number" ? value : NaN;
  return Number.isFinite(u) && u > 0 && u <= Number(retail) ? u : 0;
}

const rand = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/** A rule usable as it stands, or null (then the stored uplifts stand). */
export function validRule(rule) {
  const ok = rule && rand(rule.roundTo) && Number(rule.base) >= 0 && Number(rule.share) >= 0 && Number(rule.feePct) >= 0 && Number(rule.feePct) < 0.5 && Number(rule.noStockPct) >= 0;
  return ok ? rule : null;
}

/**
 * PURE: what the website adds to the app price, in rands. The website price must
 * cover the stock price plus the cost of selling it online:
 *   (stock + base + share x stock) / (1 - fees), rounded up, never below the app price.
 * No stock price: the average increase (noStockPct). `hold`: an advertised deal, nothing added.
 * On special, the app price IS the special price: the uplift is the one the normal price (`was`) earns.
 */
export function ruleUplift(rule, { pid, retail, stock, was }) {
  const r = rand(was) ?? rand(retail);
  if (!r || rule.hold?.[pid]) return 0;
  const s = rand(stock);
  const want = s ? (s * (1 + Number(rule.share)) + Number(rule.base)) / (1 - Number(rule.feePct)) : r * (1 + Number(rule.noStockPct));
  const to = Math.ceil((want - 1e-6) / Number(rule.roundTo)) * Number(rule.roundTo);
  return Math.max(0, Math.round((to - r) * 100) / 100);
}

/**
 * The price a WEBSITE customer pays for this product today, in cents — the same answer settleUplift gives the
 * Shopify push: the rule when one is in force (listed or not), else the stored uplift, else nothing added.
 * `get(path)` reads one RTDB path; a failed read THROWS (never "no uplift": that would be the store price).
 * → { cents, retailCents, upliftRands, source: "rule" | "stored" | "none" }, or null when the product has no usable retail price.
 */
export async function websitePriceFor(get, pid, { uplift = WEB_UPLIFT, product = null } = {}) {
  const p = product || { retailPrice: await get(`products/${pid}/retailPrice`), stockPrice: await get(`products/${pid}/stockPrice`) };
  const retail = rand(p?.retailPrice);
  if (!retail) return null;
  const [stored, rawRule, was] = await Promise.all([get(`${uplift}/${pid}`), get(`${uplift}/_rule`), get(`specials/${pid}/wasPrice`)]);
  const rule = validRule(rawRule);
  // settleUplift's answer (the rule's, else the stored one), then shopifyPriceFor's webUpliftOf: exactly what Shopify is set to.
  const applied = webUpliftOf(rule ? ruleUplift(rule, { pid, retail: p.retailPrice, stock: p.stockPrice, was }) : stored, retail);
  return { cents: Math.round((retail + applied) * 100), retailCents: Math.round(retail * 100), upliftRands: applied, source: rule ? "rule" : applied > 0 ? "stored" : "none" };
}
