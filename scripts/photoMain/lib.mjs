// ─── GENERATED PHOTO BECOMES THE MAIN PHOTO — shared logic (S12-PHOTO, 4 Dec 2026) ──
// Junid: "For every product that has a generated photo, make it the primary
// photo shown first everywhere. The old photos are NOT deleted and NOT changed."
//
// THERE IS NO NEW FIELD. /products/{pid}/photoUrl already is the one primary
// photo every screen reads (src/utils/primaryPhoto.js), and every change of it
// is recorded in /products/{pid}/photoHistory/{ms} with the replaced photo.
// Promoting a generated photo is therefore ONE ordinary primary-photo change,
// made with the app's own primaryPhotoPatch — screens that work today keep
// working, and the old primary is never deleted or rewritten.
//
// Pure: no Firebase, no Storage. The scripts inject those.
import { primaryPhotoPatch, primaryPhotoUrl, storagePathOfUrl } from "../../src/utils/primaryPhoto.js";

export const PROMOTE_SOURCE = "generated_main";
export const PROMOTE_BY = "script:s12-photo-main";

/**
 * Is this Storage object path a GENERATED STUDIO/MODEL PHOTO of a product?
 *   products/{pid}/new_arrivals/gen_*         New Arrivals studio (not "-uncorrected")
 *   products/{pid}/shopify/gen_*              Shopify publisher generation
 *   products/{pid}/black_friday/gen_* | g<n>-s<n>*   Black Friday generation
 * Staff uploads (shopify/upload_*, black_friday/src_*), AI Studio proposals
 * (photo_proposal_*: staff review each one), thumbnails, boxes and genlogs are
 * NOT eligible. Social posters (aiStudio/social/**) are not under products/ and
 * all have the price drawn in, so they can never match. Pure.
 */
export function isGeneratedStudioPath(path) {
  const p = String(path || "");
  if (/-uncorrected\./.test(p)) return false;
  if (!/\.(jpe?g|png|webp)$/i.test(p)) return false;
  return (
    /^products\/[^/]+\/new_arrivals\/gen_[^/]*$/.test(p) ||
    /^products\/[^/]+\/shopify\/gen_[^/]*$/.test(p) ||
    /^products\/[^/]+\/black_friday\/(gen_\d+|g\d+-s\d+[^/]*)\.\w+$/.test(p)
  );
}

export const pidOfPath = (p) => (/^products\/([^/_][^/]*)\//.exec(String(p || "")) || [])[1] || null;

/** Newest eligible generated object for a product, from [{name, updated}] ; null if none. Pure. */
export function newestGenerated(objects) {
  const g = (objects || []).filter((o) => isGeneratedStudioPath(o.name));
  g.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  return g[0] || null;
}

/** Is the product's current primary ALREADY a generated studio photo? Pure. */
export function primaryIsGenerated(product) {
  return isGeneratedStudioPath(storagePathOfUrl(primaryPhotoUrl(product)));
}

/**
 * What one product needs. → { action, ... } with action one of
 *   "already-main"  the primary already is a generated photo
 *   "keep-original" on the keep list (not recognisable) — never promoted
 *   "stale"         the product's photo was re-shot by a human after the generation
 *   "promote"       { patch } — the primaryPhotoPatch that makes it main
 * `at` is serverNowMs. Pure.
 */
export function planProduct({ pid, product, gen, genUrl, keep = {}, at }) {
  if (keep[pid]) return { action: "keep-original", reason: keep[pid] };
  if (primaryIsGenerated(product)) return { action: "already-main" };
  const upd = Date.parse(gen?.updated);
  if (Number(product?.photoUpdatedAt) > 0 && Number.isFinite(upd) && Number(product.photoUpdatedAt) > upd) {
    return { action: "stale" };
  }
  const patch = primaryPhotoPatch(pid, product, genUrl, { at, by: PROMOTE_BY, source: PROMOTE_SOURCE });
  if (!patch) return { action: "already-main" };
  return { action: "promote", patch };
}

/** The rollback record for one promoted product. Pure. */
export function rollbackEntry({ pid, product, genUrl, at }) {
  return {
    pid,
    at,                                   // the photoHistory key this change wrote
    setUrl: genUrl,
    prevPhotoUrl: primaryPhotoUrl(product) ?? null,
    prevPhotoSource: product?.photoSource ?? null,
  };
}

/**
 * The patch that puts one product's old primary back — only while the primary
 * is still the one WE set (a later human change is never undone). Pure.
 */
export function rollbackPatch(entry, product, { at }) {
  if (primaryPhotoUrl(product) !== entry.setUrl) return { skip: "primary changed since" };
  if (!entry.prevPhotoUrl) return { skip: "no previous primary recorded" };
  const patch = primaryPhotoPatch(entry.pid, product, entry.prevPhotoUrl, { at, by: PROMOTE_BY, source: "undo" });
  if (!patch) return { skip: "nothing to change" };
  patch.photoSource = entry.prevPhotoSource ?? null;
  patch[`photoHistory/${entry.at}/undoneAt`] = at;
  return { patch };
}

/**
 * Colour-agreement guard for the AUTOMATIC rule (the "can Yusuf recognise it"
 * exception, as far as code can judge it). Both images are reduced to a
 * hue histogram of their saturated pixels (the product's colours; the grey
 * studio wall is ignored). Low agreement = the generated photo changed the
 * product's colour or showed something else → hold, keep the original, list it.
 * Calibrated on the 141 pairs of 4 Dec (scripts/photoMain/README.md).
 * Pure: takes the two normalised histograms (12 bins, each summing to 1).
 */
export function hueAgreement(a, b) {
  return a.reduce((s, x, k) => s + Math.min(x, b[k] ?? 0), 0);
}
