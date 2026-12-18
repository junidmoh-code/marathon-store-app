// Pure admin product-search filters. Every admin list ranks the product whose
// photo "pill" (label number, barcodes._) was typed first, via the shared
// matcher in utils/productSearch.js (do not write a second matcher here).
import { labelNumberFirst, numberRank, productMatchesQuery } from "../../utils/productSearch";
import { topCategory } from "../../utils/productCategory";
import { createdAt } from "../../utils/missingPrices";

/** AdminView product list: the active tab's products (fuzzy search), plus any other-tab product whose label number was typed. */
export function adminListFilter(products, query, typeFilter) {
  const q = String(query ?? "").trim();
  return labelNumberFirst((products || []).filter((p) => {
    // The whole number on a posted photo is that product, in whichever tab it is.
    if (topCategory(p) !== typeFilter) return numberRank(p, q) === 2;
    if (q && !productMatchesQuery(p, q)) return false;
    return true;
  }), q);
}

/** Missing-prices search + order. `items` is already pre-filtered (needsAny / type). */
export function missingPricesFilter(items, query, sort = "newest") {
  const q = String(query ?? "").trim().toLowerCase();
  let out = items;
  if (q) {
    out = out.filter((p) =>
      (p.name || "").toLowerCase().includes(q) ||
      (p.sku || "").toLowerCase().includes(q) ||
      (p.barcode || "").toLowerCase().includes(q) ||
      numberRank(p, q));
  }
  out.sort((a, b) => sort === "newest" ? createdAt(b) - createdAt(a) : createdAt(a) - createdAt(b));
  return labelNumberFirst(out, q);
}

/** Review-categories list: name substring or label number, name-sorted, pill product first. */
export function reviewCategoriesFilter(allUncat, rawQuery) {
  const query = String(rawQuery ?? "").trim().toLowerCase();
  const filtered = query ? allUncat.filter((p) => numberRank(p, query) || (p.name || "").toLowerCase().includes(query)) : allUncat;
  return labelNumberFirst([...filtered].sort((a, b) => (a.name || "").localeCompare(b.name || "")), query);
}

/** Review-photos pick list (search + order part). `avail` is already pre-filtered (photo, handled, category). */
export function reviewPhotosPick(avail, rawQuery, { recent = false, cutoff = 0, uploadTs = () => 0, cap = Infinity } = {}) {
  const q = String(rawQuery ?? "").trim();
  let list = avail;
  if (q) list = list.filter((p) => productMatchesQuery(p, q));
  if (recent) {
    // Rank before slicing so the exact pill product is never sliced away.
    return labelNumberFirst(list.filter((p) => uploadTs(p) >= cutoff).sort((a, b) => uploadTs(b) - uploadTs(a)), q).slice(0, cap);
  }
  return labelNumberFirst(list.sort((a, b) => a.name.localeCompare(b.name)), q);
}

/** Bulk-pricing search (the list is already pre-filtered by type). */
export function bulkPricingSearch(items, rawQuery) {
  const q = String(rawQuery ?? "").trim().toLowerCase();
  if (!q) return items;
  return labelNumberFirst(items.filter((p) =>
    (p.name || "").toLowerCase().includes(q) ||
    (p.sku || "").toLowerCase().includes(q) ||
    (p.barcode || "").toLowerCase().includes(q) ||
    numberRank(p, q)), q);
}

/** Specials start-flow candidates: catalogue minus active specials, searched; empty query gives none. */
export function specialsCandidates(products, specials, rawQuery, limit = 30) {
  const q = String(rawQuery ?? "").trim().toLowerCase();
  if (!q) return [];
  return labelNumberFirst((products || [])
    .filter((p) => p && p.id && !(specials || {})[p.id])
    .filter((p) => (p.name || "").toLowerCase().includes(q) || (p.sku || "").toLowerCase().includes(q) || (p.barcode || "").toLowerCase().includes(q) || numberRank(p, q)), q)
    .slice(0, limit);
}

/** Assign-categories list: queue filtered by brand/legacy category + search (text or label number), name-sorted, pill first. */
export function assignCategoriesFilter(queue, { query = "", brandFilter = "", legacyFilter = "" } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  return labelNumberFirst(queue
    .filter((p) => {
      if (brandFilter && p.brand !== brandFilter) return false;
      if (legacyFilter) {
        if (legacyFilter.startsWith("sub:")) {
          const want = legacyFilter.slice(4);
          if ((p.subcategory || "— no subcategory —") !== want) return false;
        } else if ((p.category || "— no category —") !== legacyFilter) return false;
      }
      if (q) {
        const hay = `${p.name || ""} ${p.brand || ""} ${p.sku || ""} ${p.barcode || ""}`.toLowerCase();
        if (!hay.includes(q) && !numberRank(p, q)) return false;
      }
      return true;
    })
    .sort((a, b) => (a.name || "").localeCompare(b.name || "")), q);
}
