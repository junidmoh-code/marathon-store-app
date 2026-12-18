// ── SECOND SOURCE FOR THE CHECK: Shopify's own record of the same product (S102, 18 Dec 2026) ─────────────────────
// The website's /products/<handle>.js is rate-limited per IP (Shopify answers 429 "local_rate_limited" for tens of minutes
// after a burst, and the Mac is shared). When the storefront cannot be read, the check reads the SAME product from
// Shopify's Admin API (read-only query, the credentials the Shopify reconciler and the social publisher already use):
// published on the Online Store, active, per-size availableForSale and price. Same answer shape as fetchProduct, so
// evaluate() does not know the difference. If this cannot be read either, the check could not run: nothing is posted.
import { CheckUnavailable } from "./tiktokCheck.mjs";

const QUERY = `query ($h: String!) { productByIdentifier(identifier: { handle: $h }) {
  handle title status onlineStoreUrl
  variants(first: 250) { pageInfo { hasNextPage } nodes { price availableForSale } }
} }`;

/** Admin product -> the storefront-shaped body evaluate() reads, or null (not on the Online Store: the website does not have it). */
export function shapeAdmin(p) {
  if (!p) return null;
  if (p.status !== "ACTIVE" || !p.onlineStoreUrl) return null;
  if (p.variants?.pageInfo?.hasNextPage) throw new CheckUnavailable("Shopify admin: a product has more than 250 sizes");
  const vs = (p.variants?.nodes || []).map((v) => ({ price: Math.round(Number(v.price) * 100), available: v.availableForSale === true }));
  if (!vs.length || vs.some((v) => !Number.isFinite(v.price))) throw new CheckUnavailable("Shopify admin reply for a product was unreadable");
  return { handle: p.handle, title: p.title, available: vs.some((v) => v.available), variants: vs };
}

let gql = null;
export async function adminProduct(handle) {
  try {
    const { STORE } = await import("../shopify/storeConfig.mjs");
    if (STORE.key !== "marathon") throw new CheckUnavailable("Shopify admin is not pointed at the Marathon store");
    gql ||= (await import("../shopify/client.mjs")).graphql;
    const data = await Promise.race([gql(QUERY, { h: handle }), new Promise((_, no) => setTimeout(() => no(new Error("timeout after 30 s")), 30000).unref())]);
    const body = shapeAdmin(data?.productByIdentifier);
    return body ? { state: "ok", body } : { state: "gone" };
  } catch (e) {
    if (e instanceof CheckUnavailable) throw e;
    throw new CheckUnavailable(`Shopify admin read failed (${String(e?.message || e).replace(/\s+/g, " ").slice(0, 120)})`);
  }
}
