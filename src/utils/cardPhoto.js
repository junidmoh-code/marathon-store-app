// ─── WHICH FILE A LIST OR CARD DRAWS (S161 round three, 26 Dec 2026) ─────────
//
// Junid, 26 Dec 2026: lists and cards load a small photo; the full photo loads
// only when one product is opened or zoomed. (Replaces "tiles are full
// resolution" for lists and cards in the sky app. TV screens and printed labels
// do not use this file.)
//
// A photo is tried in this order, each address at most ONCE:
//   1. card_{tag}.webp  this photo's own small copy, kept by the browser for a
//                       year (cardPhotoPath.js says why the name holds the tag)
//   2. thumb_300.webp   the tills' thumbnail, when it is provably of this photo
//   3. the full photo
// What was found missing is remembered for the session, so the next card of that
// product goes straight to the file that works. It is remembered only once a
// LATER address has loaded: on a dead line everything fails, and that says
// nothing about which files exist.
//
// Plain <img> addresses only. The page never reads the bytes: Storage lets it do
// that on the live address but not on a preview one, and the browser's own cache
// needs no permission. No database read, no IndexedDB, no blob URLs.
import { cardPhotoPath } from "./cardPhotoPath.js";
import { primaryPhotoUrl, primaryThumbUrl, storageObjectUrl, storagePathOfUrl, STORAGE_BUCKET } from "./primaryPhoto.js";

const missing = new Set();        // small addresses this session proved absent
const shown = new Set();          // addresses that have loaded this session
const smallOf = new Map();        // full photo address → the small one that loaded

/** The small copy's address, or null when the photo is not in our bucket. */
export function cardPhotoUrl(productId, photoUrl) {
  if (typeof photoUrl !== "string" || !photoUrl.includes(`/b/${STORAGE_BUCKET}/o/`)) return null;
  const path = cardPhotoPath(productId, photoUrl);
  return path && storageObjectUrl(path);
}

/** For a screen that holds only the address: the product whose folder the photo is in. */
export function productOfPhotoUrl(url) {
  const m = /^products\/([A-Za-z0-9_-]{1,64})\//.exec(storagePathOfUrl(url) || "");
  return m ? m[1] : null;
}

/**
 * The addresses to try, best first; [] when there is no photo.
 * `product` live, or null with `snapshot` = an address saved on an order. With
 * only an address, thumb_300 is left out: the product may have been re-shot.
 */
export function cardPhotoSteps(product, { productId = product?.id, snapshot = null } = {}) {
  const live = primaryPhotoUrl(product);
  const full = live || (typeof snapshot === "string" && snapshot ? snapshot : null);
  if (!full) return [];
  const pid = productId ?? productOfPhotoUrl(full);
  const small = [cardPhotoUrl(pid, full), live ? primaryThumbUrl(product, pid) : null];
  return [...small.filter((u) => u && !missing.has(u)), full];
}

/** `url` is on screen; `failed` are the addresses tried before it for this photo. */
export function noteShown(url, full, failed = []) {
  shown.add(url);
  if (url !== full) smallOf.set(full, url);
  for (const u of failed) if (u !== full) missing.add(u);
}
export const wasShown = (url) => shown.has(url);
/** A small copy of this full photo that is already on the device, or null. */
export const shownSmallOf = (full) => smallOf.get(full) || null;

export function _resetCardPhotoForTests() { missing.clear(); shown.clear(); smallOf.clear(); }
