// ─── ASSISTANT CODE LOOKUP ────────────────────────────────────────────────────
// Shared by the Store Assistant search (App.jsx AssistantView) and the Stock
// Locator, so a code typed or scanned finds the same products on both screens.
import { labelNumberFirst, numberRank } from "../../utils/productSearch";

// BARCODE / SKU match — typing or SCANNING a product code finds the product
// directly, not just its name. Matches the product-level barcode + sku and any
// per-size code (products/{id}/barcodes/{sizeKey}, carried on the product). Exact
// match for a full scan; 3+ digit substring for partial typing. Code hits come
// first so a scan jumps straight to the product.
// The number on a posted photo (41487 = label 00041487) is first of all (Junid, 17 Dec 2026).
export function assistantCodeHits(base, q) {
  return /\d/.test(q) ? labelNumberFirst(base.filter(p => {
    if (numberRank(p, q)) return true;
    const codes = [];
    if (p.barcode != null) codes.push(String(p.barcode));
    if (p.sku != null) codes.push(String(p.sku));
    if (p.barcodes && typeof p.barcodes === "object")
      for (const c of Object.values(p.barcodes)) if (c != null) codes.push(String(c));
    return codes.some(c => c === q || (q.length >= 3 && c.includes(q)));
  }), q) : [];
}
