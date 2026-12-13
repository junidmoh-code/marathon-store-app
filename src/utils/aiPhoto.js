// ─── IS THIS A GENERATED (AI) PHOTO? (S36-PHOTOKEEP, Junid 6 Dec 2026) ──────
// ⚠ REPLACED IN PART (Junid, 10 Dec 2026 — S65-PHOTOSYNC, src/utils/approvedPhoto.js): once a photo is
// APPROVED it IS the display photo (photoUrl) everywhere; the original stays in photoUrlOriginal. What below
// still stands: an UNAPPROVED generated photo never becomes photoUrl, and the original is never deleted.
// THE STANDING RULE: "The ORIGINAL photo in the app is never deleted or
// overwritten by anything. It stays the product's app photo. The generated
// photo is stored separately and goes only to the website (as its only photo)
// and to the WhatsApp/social poster once approved."
//
// REVERSED FOR APPROVED PHOTOS (S33-PHOTOMAIN, Junid 8 Dec 2026): a photo Junid
// APPROVES on the Black Friday card becomes the app's main photo (photoUrl +
// thumbnail), the original kept second (photoUrlOriginal, gallery[0]). That one
// write is functions/primaryPhoto/approvedMain.cjs, run by the bfApprovedPhotoMain
// trigger on the approval itself. WHY IT WASN'T SWITCHING: approval only writes
// bf_campaign_2026/picks/{pid} (→ bfWebQueue → Shopify, → the poster), and every
// photoUrl writer below routes a generated photo to studioPhotoUrl, so photoUrl
// (all the store app and POS read) kept the old photo. Everything below still
// holds for every OTHER writer: they never move photoUrl to a generated photo.
//
// So /products/{pid}/photoUrl (the app photo every screen reads) is never set
// to a generated photo by those writers. A generated photo that is approved for the website goes
// to /products/{pid}/studioPhotoUrl instead. Every automatic writer of photoUrl
// (primaryPhotoCore.appPhotoPatch, primaryPhoto.primaryPhotoPatch) asks
// isAiPhotoUrl first.
//
// Generated objects in the products bucket, by path (see the Storage census of
// 6 Dec 2026): New Arrivals studio (new_arrivals/**), Black Friday generations
// (black_friday/** except Junid's own src_* photos), the Shopify publisher's
// generations (shopify/gen_*), AI Studio proposals (photo_proposal*), the
// studio wall/tile renders (studio.jpg, studio-wall.*), Concrete plates and cut-outs.
// Pure: no Firebase import.

const AI_PATH_RE = /^products\/[^/]+\/(new_arrivals\/|black_friday\/(?!src_)|concrete\/|shopify\/gen_|shopify\/photo_proposal|photo_proposal|studio\.(jpe?g|png|webp)$|studio-wall\.|cutout-)/i;

/** The Storage object path inside a Firebase download URL, or null. */
function pathOf(url) {
  try {
    const m = /\/o\/([^?]+)/.exec(new URL(String(url)).pathname);
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
}

/** Is this Storage object path a generated photo of a product? Pure. */
export function isAiPhotoPath(path) {
  return AI_PATH_RE.test(String(path || ""));
}

/** Is this download URL a generated photo of a product? Pure. */
export function isAiPhotoUrl(url) {
  return typeof url === "string" && isAiPhotoPath(pathOf(url));
}

/**
 * The product's generated photo for the WEBSITE and the POSTER, or null:
 * studioPhotoUrl (where every writer now puts it) unless staff re-shot the
 * product after it was recorded, else a photoUrl that is still a generated
 * photo (a record from before the rule). Pure.
 */
export function studioPhotoOf(product) {
  const p = product || {};
  if (isAiPhotoUrl(p.studioPhotoUrl) && !studioIsStale(p)) return String(p.studioPhotoUrl);
  if (isAiPhotoUrl(p.photoUrl)) return String(p.photoUrl);
  return null;
}

/**
 * The /products/{pid} patch for a generated photo that a writer wanted to make
 * the app photo: it goes to studioPhotoUrl, and photoUrl stays. null when it is
 * already there. Pure.
 */
export function studioPhotoPatch(product, url, { at = null, source = null } = {}) {
  if (!isAiPhotoUrl(url)) return null;
  // The same photo again is no change — unless it went stale (re-shot since): then its time is refreshed.
  if (product && product.studioPhotoUrl === url && !studioIsStale(product)) return null;
  const patch = { studioPhotoUrl: String(url) };
  if (Number.isFinite(at) && at > 0) patch.studioPhotoSource = { from: String(source || "edit"), at };
  return patch;
}

/**
 * Was the product re-shot (photoUpdatedAt, stamped by human uploads only) after its studio photo was recorded
 * (studioPhotoSource.at)? A studio photo with no recorded time is not judged stale. Pure.
 */
export function studioIsStale(product) {
  const at = Number(product?.studioPhotoSource?.at) || 0;
  return at > 0 && Number(product?.photoUpdatedAt) > at;
}
