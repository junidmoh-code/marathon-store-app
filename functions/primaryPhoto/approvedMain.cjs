"use strict";
// ─── AN APPROVED GENERATED PHOTO IS THE APP'S MAIN PHOTO (S33-PHOTOMAIN, Junid 8 Dec 2026) ──
// THE STANDING RULE: when Junid approves a photo, (1) it is queued for the WhatsApp
// group poster, (2) it is published to Shopify — both as before — and (3) it becomes
// the product's MAIN photo everywhere in the app (store app and POS), with the
// ORIGINAL kept as the second photo. This reverses, for APPROVED photos only, the
// 6 Dec S36-PHOTOKEEP rule that kept every generated photo out of photoUrl.
//
// THE FIELDS BOTH APPS READ (nothing new is invented):
//   photoUrl           THE main photo (store app primaryPhotoUrl, POS readPhotoUrl)
//   gallery            the photos after it (store app productPhotos, POS readPhotos)
//   products/{pid}/thumb_300.webp   the till/list thumbnail of photoUrl (rebuilt by the trigger)
//   photoUrlOriginal   the real staff photo (already used by the studio and photoKeep)
//   studioPhotoUrl     the website + poster photo — set to the same approved photo
//   photoHistory/{ms}  the photo replaced, as every primary-photo change records
//
// THE ORIGINAL IS NEVER DELETED OR OVERWRITTEN: it moves to photoUrlOriginal and
// gallery[0]. A later approved generation replaces the earlier GENERATED main
// (which goes to history only); the original stays where it is.
//
// Pure: no Firebase. The trigger (approvedMain.js) and the backfill script
// (scripts/photoMainApproved/) run this exact code.

// Same generated-photo paths as src/utils/aiPhoto.js AI_PATH_RE (pinned by functions/test/approved-main.test.cjs).
const AI_PATH_RE = /^products\/[^/]+\/(new_arrivals\/|black_friday\/(?!src_)|concrete\/|shopify\/gen_|shopify\/photo_proposal|photo_proposal|studio\.(jpe?g|png|webp)$|studio-wall\.|cutout-)/i;
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SOURCE = "approved_generated";

function pathOf(url) {
  try {
    const m = /\/o\/([^?]+)/.exec(new URL(String(url)).pathname);
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
}
const isAiPhotoUrl = (u) => typeof u === "string" && AI_PATH_RE.test(String(pathOf(u) || ""));
const isImageUrl = (v) => typeof v === "string" && /^https?:/.test(v);
const primaryOf = (p) => (p && typeof p.photoUrl === "string" && p.photoUrl) ? p.photoUrl : (p && isImageUrl(p.photo) ? p.photo : null);

/** Is `url` a generated photo stored in THIS product's own folder? Pure. */
function isOwnGenerated(pid, url) {
  if (!isAiPhotoUrl(url)) return false;
  const path = pathOf(url);
  // Concrete plates / cut-outs are Concrete's house style, never a Marathon approval.
  return !!path && path.startsWith(`products/${pid}/`) && !path.includes("..") && !/\/(concrete\/|cutout-)/.test(path);
}

/**
 * The real staff photo behind the product: the current main when it is not generated, else
 * photoUrlOriginal, else the newest history entry that is not a generated photo. null when none. Pure.
 */
function originalOf(product) {
  const p = product || {};
  const cur = primaryOf(p);
  if (cur && !isAiPhotoUrl(cur)) return cur;
  if (isImageUrl(p.photoUrlOriginal) && !isAiPhotoUrl(p.photoUrlOriginal)) return p.photoUrlOriginal;
  const h = p.photoHistory && typeof p.photoHistory === "object" ? p.photoHistory : {};
  const keys = Object.keys(h).filter((k) => /^\d+$/.test(k)).sort((a, b) => Number(b) - Number(a));
  for (const k of keys) { const u = h[k] && h[k].url; if (isImageUrl(u) && !isAiPhotoUrl(u)) return u; }
  return null;
}

/**
 * The /products/{pid} child-key patch that makes the approved generated `url` the main photo,
 * the original second. null when there is nothing to change (already so) or the photo is not
 * a generated photo of this product (the app's own photo approved: nothing moves). Pure.
 *   at   server time (ms) — the history key and the source stamps
 *   by   who approved (uid / "script:…")
 */
function approvedMainPatch(pid, product, url, { at, by = null, from = SOURCE } = {}) {
  if (!PID_RE.test(String(pid || "")) || !(Number.isFinite(at) && at > 0)) return null;
  if (!isOwnGenerated(pid, url)) return null;
  const p = product || {};
  const cur = primaryOf(p);
  const keptOriginal = isImageUrl(p.photoUrlOriginal) && !isAiPhotoUrl(p.photoUrlOriginal) ? p.photoUrlOriginal : null;
  // The photos after the main: the photo that was main (when it is a real photo), then the recorded staff
  // original when that is a different photo — neither is ever dropped — then the rest as they were, minus the
  // new main and minus the generated photo it replaces (that one goes to history, never into the list).
  const second = originalOf(p);
  const keep = [second, keptOriginal].filter((u, i, a) => u && a.indexOf(u) === i);
  const gallery = Array.isArray(p.gallery) ? p.gallery.filter((u) => typeof u === "string" && u) : [];
  const dropOld = cur && cur !== url && isAiPhotoUrl(cur) ? cur : null;
  const rest = gallery.filter((u) => u !== url && !keep.includes(u) && u !== dropOld);
  const nextGallery = [...keep, ...rest];
  const sameGallery = nextGallery.length === gallery.length && nextGallery.every((u, i) => u === gallery[i]);
  // photoUrlOriginal (the source "regenerate from the original" reads) is only ever FILLED, never replaced.
  const setOriginal = !keptOriginal && second ? second : null;
  if (cur === url && sameGallery && !setOriginal && p.studioPhotoUrl === url) return null;
  const patch = {};
  if (cur !== url) {
    patch.photoUrl = url;
    patch.photoSource = { from, at };
    if (cur) patch[`photoHistory/${at}`] = { url: cur, at, by: by ?? null, source: from, replacedWith: url };
  }
  if (!sameGallery) patch.gallery = nextGallery.length ? nextGallery : null;
  if (setOriginal) patch.photoUrlOriginal = setOriginal;
  // The website and the poster keep the same approved photo (studioPhotoOf reads this first).
  if (p.studioPhotoUrl !== url) { patch.studioPhotoUrl = url; patch.studioPhotoSource = { from, at }; }
  return patch;
}

/**
 * What one pick write means for the main photo. Pure.
 * → { url } (an approval of a generated photo, new or with a new photo) | null
 */
function pickChange(before, after) {
  const ok = (p) => !!p && p.state === "approved" && typeof p.shown === "string";
  if (!ok(after)) return null;
  if (ok(before) && before.shown === after.shown && Number(before.at) === Number(after.at)) return null;
  return { url: after.shown };
}

/** The keyed fields the patch needs (never the whole product). */
const FIELDS = ["name", "photoUrl", "photo", "photoUrlOriginal", "gallery", "studioPhotoUrl", "mergedInto", "deleted"];

module.exports = { SOURCE, FIELDS, AI_PATH_RE, isAiPhotoUrl, isOwnGenerated, originalOf, approvedMainPatch, pickChange, pathOf };
