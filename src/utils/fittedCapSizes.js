// A FITTED CAP IS SAVED ONLY WITH 55–63 (Junid, 15 Dec 2026).
// Many old fitted caps carry letter sizes (S/M/L...), which are trouser waist
// sizes on a cap. New sizes on a fitted cap must come from the real run. Old
// letters already on a product stay visible and removable (never stranded), and
// selling, returning, counting and transferring them is not touched: this only
// gates ADDING a size in the product screen.
import { SIZES_FITTED_CAP } from "./productTaxonomy";

export const FITTED_CAP_KEY = "fitted-caps";
const OK = new Set(SIZES_FITTED_CAP);

export const isFittedCap = (p) => String(p?.categoryKey || "").trim() === FITTED_CAP_KEY;

/** Buttons to offer: the real run, plus any size the product already has. */
export function fittedCapChoices(current) {
  const extra = (Array.isArray(current) ? current : []).map(String).filter((s) => s && !OK.has(s));
  return [...SIZES_FITTED_CAP, ...extra];
}

/** May this size be ADDED to a fitted cap? Removing is always allowed. */
export const canAddFittedCapSize = (size) => OK.has(String(size));

/** Add-form check: every size to save on a fitted cap must be 55–63. */
export const fittedCapSizesValid = (sizes) =>
  Array.isArray(sizes) && sizes.length > 0 && sizes.every((s) => OK.has(String(s)));
