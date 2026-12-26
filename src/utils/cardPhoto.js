// ─── WHICH FILE A LIST OR CARD DRAWS (S161 round three, 26 Dec 2026) ─────────
//
// Junid, 26 Dec 2026: lists and cards load a small photo; the full photo loads
// only when one product is opened or zoomed. (Replaces "tiles are full
// resolution" for lists and cards in the sky app. TV screens and printed labels
// do not use this file.)
//
// A photo is tried in this order, each address at most ONCE:
//   1. the preview's small copy, only when its list has it for THIS photo (cardList.js)
//   2. thumb_300.webp, the tills' thumbnail, when it is provably of this photo
//   3. the full photo
// What was found missing is remembered for the session, so the next card of that
// product goes straight to the file that works. It is remembered only once a
// LATER address has loaded: on a dead line everything fails, and that says
// nothing about which files exist.
//
// Plain <img> addresses only. The page never reads the bytes: Storage lets it do
// that on the live address but not on a preview one. No database read, no
// IndexedDB, no blob URLs.
import { listedCardUrl } from "./cardList.js";
import { primaryPhotoUrl, primaryThumbUrl, storagePathOfUrl } from "./primaryPhoto.js";

const missing = new Set();        // small addresses this session proved absent
const shown = new Set();          // addresses that have loaded this session
const smallOf = new Map();        // full photo address → the small one that loaded

// thumb_300 answers "max-age=0": the browser asks the network again each time,
// unless this page still holds the picture. So the page holds on to the <img> of
// the last small photos shown, and a card that comes back has its photo at once.
export const HOLD_MAX = 300;
const holding = new Map();        // small address → <img>, oldest first
function hold(url, el) {
  holding.delete(url); holding.set(url, el);
  if (holding.size <= HOLD_MAX) return;
  const oldest = holding.keys().next().value;
  holding.delete(oldest); shown.delete(oldest);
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
  const small = [listedCardUrl(pid, full), live ? primaryThumbUrl(product, pid) : null];
  return [...small.filter((u) => u && !missing.has(u)), full];
}

/** What makes it another photo: the full address, or a repaired thumbnail's new marker. */
export function cardPhotoIdentity(product, { productId = product?.id, snapshot = null } = {}) {
  const live = primaryPhotoUrl(product);
  return live ? `${live}|${primaryThumbUrl(product, productId) || ""}` : (snapshot || "");
}

/** `url` is on screen in `el`; `failed` are the addresses tried before it for this photo. */
export function noteShown(url, full, failed = [], el = null) {
  shown.add(url);
  if (url !== full) { smallOf.set(full, url); if (el) hold(url, el); }
  for (const u of failed) if (u !== full) missing.add(u);
}
/** A small photo fetched ahead (firstScreen.js) has loaded in `el`. */
export function noteReady(url, el) { shown.add(url); hold(url, el); }
export const wasShown = (url) => shown.has(url);
/** A small copy of this full photo that is already on the device, or null. */
export const shownSmallOf = (full) => smallOf.get(full) || null;

export function _resetCardPhotoForTests() { missing.clear(); shown.clear(); smallOf.clear(); holding.clear(); }
