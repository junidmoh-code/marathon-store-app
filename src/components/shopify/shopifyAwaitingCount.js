import { useEffect, useMemo, useState } from "react";
import { isConcreteProduct } from "../../utils/concreteListing";
import { isPublishableProduct } from "./shopifyPublishCore";
import { loadPublishKeys, loadReviewHidden } from "./shopifyPublishStore";

// In a file of its own (S161 round three): Home needs this one number, and importing it from ShopifyPublishView
// put the whole publishing screen into the app's first download.
// Home-badge hook: how many products have never been seen by the review flow.
// One shallow KEY read (session-cached in the store) against the in-memory
// catalogue — no bodies, no extra catalogue read. null until known (the row
// simply shows no badge while loading, matching the other home badges' "no
// count, no badge" behaviour).
export function useShopifyAwaitingCount(products, enabled) {
  const [keys, setKeys] = useState(null);
  const [hidden, setHidden] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let on = true;
    loadPublishKeys().then((k) => { if (on) setKeys(k); }).catch(() => {});
    // Never rejects (fail-open to an empty set), so the badge always arrives.
    loadReviewHidden().then((h) => { if (on) setHidden(h); });
    return () => { on = false; };
  }, [enabled]);
  return useMemo(() => {
    if (!enabled || !keys || !hidden) return null;
    let n = 0;
    // Price records are not merchandise and never enter the review flow, so
    // counting them would leave the home badge permanently 35 too high with
    // nothing on the page to work off.
    // A product with no sellable stock online is not on the page to work off
    // either (docs/SHOPIFY-REVIEW-INSTOCK.md), so it is not counted.
    // Concrete-only products (Junid, 20 Nov 2026) are not Marathon's to publish.
    for (const p of products || []) if (p?.id && isPublishableProduct(p) && !isConcreteProduct(p) && !keys.has(p.id) && !hidden.has(p.id)) n += 1;
    return n;
  }, [enabled, keys, hidden, products]);
}
