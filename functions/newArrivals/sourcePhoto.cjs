// ─── NEW ARRIVALS — THE PRODUCT'S CURRENT SOURCE PHOTO (one rule, one copy) ──
// The "original" a New Arrivals item shows, and the photo Gemini is given, is
// the product's photo AS IT IS NOW — read from the product every time, never a
// copy kept on the queue item. (Until 4 Oct the item pinned products/{pid}/
// photoUrl at the moment it entered New; a photo replaced in admin afterwards
// was never seen by the card, the generator or the approval chain.)
//
// A staff photo always lives at products/{pid}/photo.jpg (productPhotoPaths:
// a re-shoot overwrites that object and gets a new download token, so the URL
// changes). An APPROVED generated photo replaces products/{pid}/photoUrl and
// sets photoUrlOriginal to the staff photo it replaced. So:
//   photoUrl is the staff photo        → that is the source (a re-shoot after
//                                        an approval lands here too);
//   photoUrl is an approved generated  → the source is photoUrlOriginal;
//   neither (an older record)          → photoUrl, else the item's old pin.
//
// Dependency-free CommonJS: required by core.cjs (the callables) and imported
// by studio/studio.mjs (the generator) and scripts/newArrivals/chainCore.mjs
// (the approval chain on the Mac mini).
"use strict";

const CLOCK_SLACK_MS = 60_000;

/** The Storage object path inside a Firebase download URL, or null. Pure. */
function objectPath(url) {
  try {
    const m = /\/o\/([^?]+)/.exec(new URL(String(url)).pathname);
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
}

/** Is this URL the product's own staff photo (products/{pid}/photo.jpg)? Pure. */
function isStaffPhoto(pid, url) {
  return !!pid && !!url && objectPath(url) === `products/${pid}/photo.jpg`;
}

/**
 * The product's CURRENT source photo — what the card shows as "Original" and
 * what a generation starts from. `item` is only the last resort (an older
 * record with no photo on the product). Pure.
 */
function currentSourceUrl(pid, product, item = null) {
  const p = product || {};
  if (isStaffPhoto(pid, p.photoUrl)) return String(p.photoUrl);
  if (p.photoUrlOriginal && !isAiMadePhoto(p.photoUrlOriginal)) return String(p.photoUrlOriginal);
  // An older record's photo, stored elsewhere — but NEVER an AI-made photo: that is not a source.
  if (p.photoUrl && !isAiMadePhoto(p.photoUrl)) return String(p.photoUrl);
  return item && item.originalUrl && !isAiMadePhoto(item.originalUrl) ? String(item.originalUrl) : null;
}

/**
 * Is this URL a photo an AI made, by ANY of the app's generators? (Junid, 29 Nov 2026: Regenerate always starts
 * from the ORIGINAL photo, never a previous AI generation.) Until 29 Nov only New Arrivals' own folder was known
 * here, so a product whose photo had been replaced by an approved AI Studio photo (products/{pid}/photo_proposal_…)
 * or a Shopify publishing photo (products/{pid}/shopify/…), with no photoUrlOriginal kept, would have been
 * regenerated FROM that AI photo. Pure.
 */
function isAiMadePhoto(url) {
  const p = objectPath(url);
  // Black Friday's own generations and stage photos too (3 Dec 2026) — but never his own upload kept beside them
  // (products/{pid}/black_friday/src_…), which IS a source.
  return !!p && (/^products\/[^/]+\/(new_arrivals|shopify|concrete)\//.test(p) || /^products\/[^/]+\/photo_proposal_/.test(p) || /^products\/[^/]+\/black_friday\/(gen_|g\d+-s\d)/.test(p));
}

/** Is this URL one of the New Arrivals GENERATED photos (products/{pid}/new_arrivals/…)? Pure. */
function isGeneratedPhoto(url) {
  const p = objectPath(url);
  return !!p && /^products\/[^/]+\/new_arrivals\//.test(p);
}

/**
 * Was this generation made from a photo the product no longer shows?
 * By the source it recorded (a different address now), or by time — the
 * product's photo was replaced (photoUpdatedAt, stamped by human uploads
 * only) after the generation was made. Pure.
 */
function generationIsStale(gen, { sourceUrl = null, photoUpdatedAt = null } = {}) {
  if (!gen || typeof gen !== "object") return false;
  // EITHER sign is enough: a different source address, or a replacement stamped
  // after it was made (an overwrite can keep the same address).
  if (gen.sourceUrl && sourceUrl && String(gen.sourceUrl) !== String(sourceUrl)) return true;
  // A minute's slack: the two stamps come from different clocks (the function's
  // and the uploading device's estimate of server time) — the same slack the
  // generator's own freshness rule uses. A real replacement comes minutes later.
  const at = Number(gen.at) || 0, changed = Number(photoUpdatedAt) || 0;
  return at > 0 && changed > at + CLOCK_SLACK_MS;
}


/**
 * The product's ORIGINAL photo for cards that show "Original" beside a generation (S65-PHOTOSYNC, Junid
 * 10 Dec 2026): once an approval made the approved photo the display photo (photoSource.from "approved",
 * src/utils/approvedPhoto.js), the original is photoUrlOriginal; otherwise photoUrl as before. Pure.
 * Keep in step with approvedPhoto.originalPhotoOf (approvedPhotoParity.test.js).
 */
// src/utils/aiPhoto.js AI_PATH_RE, copied: the one "generated photo" path rule the store app uses.
const AI_PATH_RE = /^products\/[^/]+\/(new_arrivals\/|black_friday\/(?!src_)|concrete\/|shopify\/gen_|shopify\/photo_proposal|photo_proposal|studio\.(jpe?g|png|webp)$|studio-wall\.|cutout-)/i;
function originalPhotoOf(product) {
  const p = product || {};
  const s = p.photoSource;
  const pathOrUrl = (u) => objectPath(u) || u;
  const switched = !!s && s.from === "approved" && !!s.url && !!p.photoUrl && pathOrUrl(s.url) === pathOrUrl(p.photoUrl);
  if ((switched || AI_PATH_RE.test(objectPath(p.photoUrl) || "")) && typeof p.photoUrlOriginal === "string" && /^https:\/\//.test(p.photoUrlOriginal)) return String(p.photoUrlOriginal);
  return typeof p.photoUrl === "string" && p.photoUrl ? p.photoUrl : null;
}

module.exports = { originalPhotoOf, CLOCK_SLACK_MS, objectPath, isStaffPhoto, isGeneratedPhoto, isAiMadePhoto, currentSourceUrl, generationIsStale };
