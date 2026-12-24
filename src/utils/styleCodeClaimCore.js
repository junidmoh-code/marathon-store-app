// The style-code claim's shape, with no firebase import: shared by the client
// claim (styleCodeClaim.js) and the server-side product save
// (functions/createProduct, through its generated bundle).

export const STYLE_CODE_INDEX_PATH = "style_code_index";

/** Outcome kinds — exhaustive, so callers can switch without a default case. */
export const CLAIM_OK = "claimed";
export const CLAIM_TAKEN = "taken";
export const CLAIM_FAILED = "failed";

/**
 * EXACTLY the three permitted fields, built one at a time.
 * `claimedBy` must equal auth.uid or the rules reject the write.
 */
export function buildClaim({ productId, uid, nowMs }) {
  const claim = { productId: String(productId), claimedAt: Number(nowMs) };
  if (uid) claim.claimedBy = String(uid);
  return claim;
}
