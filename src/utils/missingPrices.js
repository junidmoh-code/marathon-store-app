// Logic for the Missing Prices admin card — testable, pure.

import { topCategory } from "./productCategory";

// The category filter chip a product falls under. Delegates to the shared
// display-only classifier so it is driven off the real `category` field (and
// mirrors the admin Products tabs) rather than the unreliable productType — a
// perfume with productType "sneaker" no longer mis-buckets as shoes, and the 329
// accessories that carry productType "clothing" no longer hide under Clothing.
// Returns a TOP_CATEGORIES value or "Uncategorized".
export const typeOf = (p) => topCategory(p);

export const needsCost = (p) => p.stockPrice == null || p.stockPrice === "" || p.stockPrice === 0;
export const needsRetail = (p) => p.retailPrice == null || p.retailPrice === "" || p.retailPrice === 0;
export const needsAny = (p) => needsCost(p) || needsRetail(p);

export const createdAt = (p) => {
  const m = /^p(\d+)$/.exec(p.id || "");
  return m ? Number(m[1]) : 0;
};

export const updatedAt = (p) => p.photoUpdatedAt || createdAt(p);

function parseDrafts(costDraft, retailDraft) {
  const costTrim = String(costDraft).trim();
  const retailTrim = String(retailDraft).trim();
  return {
    costNum: costTrim ? Number(costTrim) : null,
    retailNum: retailTrim ? Number(retailTrim) : null,
  };
}

export function buildUpdates(editProduct, costDraft, retailDraft) {
  const updates = {};
  const { costNum, retailNum } = parseDrafts(costDraft, retailDraft);

  if (needsCost(editProduct) && costNum != null && Number.isFinite(costNum) && costNum > 0) {
    updates.stockPrice = costNum;
  }
  if (needsRetail(editProduct) && retailNum != null && Number.isFinite(retailNum) && retailNum > 0) {
    updates.retailPrice = retailNum;
  }
  return updates;
}

// costOnly: only the stock price is being set (New Arrivals) — a missing
// retail price is not demanded.
export function validatePrices(editProduct, costDraft, retailDraft, { costOnly = false } = {}) {
  const { costNum, retailNum } = parseDrafts(costDraft, retailDraft);

  if (needsCost(editProduct) && (costNum == null || !Number.isFinite(costNum) || costNum <= 0)) {
    return { ok: false, error: "Enter a valid Stock Price greater than 0." };
  }
  if (!costOnly && needsRetail(editProduct) && (retailNum == null || !Number.isFinite(retailNum) || retailNum <= 0)) {
    return { ok: false, error: "Enter a valid Retail Price greater than 0." };
  }
  if (retailNum != null && costNum != null && retailNum < costNum) {
    return { ok: false, needsConfirm: true, error: `Retail Price (R${retailNum}) is lower than Stock Price (R${costNum}). Continue?` };
  }
  return { ok: true };
}

/**
 * What the Missing Prices list says when it has no rows. The catalogue is never really empty: no products at all
 * means it is still on its way to the phone (Junid, 15 Dec 2026: after a refresh the screen said "All products have
 * prices" until it arrived). Pure. → "loading" | "noMatch" | "allPriced" | null (there are rows)
 */
export function emptyKind({ productCount, rowCount, missingCount }) {
  if (rowCount > 0) return null;
  if (!(productCount > 0)) return "loading";
  return missingCount > 0 ? "noMatch" : "allPriced";
}

/** The page to draw: never past the last one (a list that got shorter would show a blank page). Pure. */
export const clampPage = (page, totalPages) => Math.min(Math.max(1, Number(page) || 1), Math.max(1, totalPages));
