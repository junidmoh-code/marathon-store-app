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
  // FINAL photos only: no "-product"/"-steamed-white"/"-uncorrected" intermediates, no Black Friday stage files.
  return (
    /^products\/[^/]+\/new_arrivals\/gen_\d+(_[a-z0-9]+)?\.(jpe?g|png|webp)$/i.test(p) ||
    /^products\/[^/]+\/shopify\/gen_\d+_[a-z0-9]+\.(jpe?g|png|webp)$/i.test(p) ||
    /^products\/[^/]+\/black_friday\/gen_\d+\.(jpe?g|png|webp)$/i.test(p)
  );
}

export const pidOfPath = (p) => (/^products\/([^/_][^/]*)\//.exec(String(p || "")) || [])[1] || null;

/** Newest eligible generated object for a product, from [{name, updated}] ; null if none. Pure. */
export function newestGenerated(objects) {
  const g = (objects || []).filter((o) => isGeneratedStudioPath(o.name));
  g.sort((a, b) => String(b.created).localeCompare(String(a.created)));
  return g[0] || null;
}

/** Is the product's current primary ALREADY a generated studio photo? Pure. */
export function primaryIsGenerated(product) {
  return isGeneratedStudioPath(storagePathOfUrl(primaryPhotoUrl(product)));
}

/** Was this generated photo ever the main one and then moved off by someone? (a human "no") */
function wasMovedOff(product, genPath) {
  for (const h of Object.values(product?.photoHistory || {})) {
    if (!h || typeof h !== "object") continue;
    if (storagePathOfUrl(h.url) === genPath || storagePathOfUrl(h.replacedWith) === genPath) return true;
  }
  return false;
}

/**
 * What one product needs. → { action, ... } with action one of
 *   "no-product" "already-main" "keep-original" "moved-off" (a person undid it) "stale" (re-shot later) "promote"
 * genUrl may be a function (called only when promoting). `created` = the generated file's creation time. Pure.
 */
export function planProduct({ pid, product, genPath, genUrl, created, keep = {}, at }) {
  if (!product?.name && !product?.styleCodeNormalised) return { action: "no-product" };
  if (keep[pid]) return { action: "keep-original", reason: keep[pid] };
  if (primaryIsGenerated(product)) return { action: "already-main" };
  const made = Date.parse(created);
  if (Number.isFinite(made) && (Number(product?.photoUpdatedAt) > made || Number(product?.photoSource?.at) > made)) return { action: "stale" };
  if (wasMovedOff(product, genPath)) return { action: "moved-off" };
  const url = typeof genUrl === "function" ? genUrl() : genUrl;
  const cur = primaryPhotoUrl(product);
  // Keep the pointer to the TRUE original (Regenerate starts from it): same rule as the publisher's appPhotoPatch.
  const extra = {};
  if (cur && !product.photoUrlOriginal && storagePathOfUrl(cur) === `products/${pid}/photo.jpg`) extra.photoUrlOriginal = cur;
  const patch = primaryPhotoPatch(pid, product, url, { at, by: PROMOTE_BY, source: PROMOTE_SOURCE, extra });
  if (!patch) return { action: "already-main" };
  return { action: "promote", patch, url };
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

// ─── WEBSITE: lead with the studio photo, the old photo second (Junid 5 Dec 13:43) ───
import { resolveMediaList, lazyPhotoItem, photoUrlsOf, mediaPushSig, APP_STORAGE_PREFIX } from "../../src/components/shopify/publishShared.js";

/**
 * The website photo list for one product: the studio photo first, the photo
 * that led before SECOND, everything else after in its old order, videos kept.
 * node = the product's /shopify_publish/{pid} (child fields media/photos only needed).
 * → { action, items?, before? } with action one of
 *   "no-node"      no /shopify_publish record at all: nothing to write (a first publish reads the app photo)
 *   "no-list"      a record without its own list: the website follows the app photo at (re)publish — report only
 *   "already-first" the list already leads with the studio photo
 *   "reorder"      the studio photo is in the list: moved to the front
 *   "insert"       the studio photo is not in the list: put in front, old first photo second
 * Pure.
 */
export function planWebsite(node, studioUrl, { oldUrls = [], live = false } = {}) {
  if (!node || typeof node !== "object") return { action: "no-node" };
  if (node.media == null && node.photos == null) {
    // A LIVE product with no list of its own shows its old photo(s) on the website and would never change by itself:
    // give it a list, studio first, the old photo(s) after. A product not live yet follows the app photo at first publish.
    const olds = oldUrls.filter((u) => u && u !== studioUrl && u.startsWith(APP_STORAGE_PREFIX));
    if (live && olds.length) return { action: "create", before: olds.map((u) => lazyPhotoItem(u, "record")), items: [lazyPhotoItem(studioUrl, "app"), ...olds.map((u) => lazyPhotoItem(u, "record"))] };
    return { action: "no-list" };
  }
  const { items } = resolveMediaList(node, null);
  const first = items.findIndex((m) => m.type === "photo");
  if (first < 0) return { action: "no-list" };
  const at = items.findIndex((m) => m.type === "photo" && m.url === studioUrl);
  // Junid 5 Dec 14:54: the website shows the studio photo ONLY. The old photos stay in the app, POS, Jamie and the
  // catalogue; they only leave the website listing (nothing is deleted from Storage).
  // Only where the studio photo is NOT already the lead: older multi-photo listings are left alone (counted, not changed).
  if (at === 0) return { action: "already-first", before: items, multi: items.length > 1 };
  if (at > 0) return { action: "reorder", before: items, items: [items[at]] };
  return { action: "insert", before: items, items: [lazyPhotoItem(studioUrl, "app")] };
}
export { photoUrlsOf, mediaPushSig };
