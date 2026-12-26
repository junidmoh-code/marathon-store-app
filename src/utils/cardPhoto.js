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
import { PHOTO_HISTORY_KEY, primaryPhotoUrl, primaryThumbUrl, storagePathOfUrl } from "./primaryPhoto.js";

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

// ── A CARD NEVER OUTLIVES ITS PHOTO ──────────────────────────────────────────
// A card belongs to an ADDRESS. A re-shoot writes over products/{id}/photo.jpg and
// gives the product a new address (&v=), so the old card is no longer asked for.
// Two ways the OLD address can still be drawn, with another picture behind it:
//   * it is put back: the kept original (photoUrlOriginal) of before the re-shoot
//   * an order or a row still carries it
let liveById = null;
/** The products the app already holds, by id (App.jsx useProducts). Only a pointer: nothing is read or copied. */
export function noteLiveProducts(byId) { liveById = byId || null; }

/** Was photo.jpg written over after `url` was made? Each time it is, the old picture is kept as history/{at}.jpg. */
export function photoWrittenOver(product, url) {
  const own = /^products\/[^/]+\/photo\.jpg$/;
  const kept = product?.[PHOTO_HISTORY_KEY];
  if (!kept || typeof kept !== "object" || !own.test(storagePathOfUrl(url) || "")) return false;
  const made = Number(/[?&]v=(\d+)/.exec(url)?.[1]) || 0;
  return Object.values(kept).some((e) => {
    const at = /^products\/[^/]+\/history\/(\d+)\.jpg$/.exec(storagePathOfUrl(e?.url) || "")?.[1];
    return !!at && Number(at) > made && kept[at]?.replacedWith !== url;     // …unless that very re-shoot made it
  });
}
function cardOutlived(product, pid, url) {
  const now = liveById && pid != null && Object.hasOwn(liveById, String(pid)) ? liveById[pid] : null;
  if (now && primaryPhotoUrl(now) !== url) return true;
  return photoWrittenOver(now || product, url);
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
  const small = [cardOutlived(product, pid, full) ? null : listedCardUrl(pid, full), live ? primaryThumbUrl(product, pid) : null];
  return [...small.filter((u) => u && !missing.has(u)), full];
}

/** What makes it another photo: the full address, a repaired thumbnail's new marker, or a card found to be of an older picture. */
export function cardPhotoIdentity(product, { productId = product?.id, snapshot = null } = {}) {
  const live = primaryPhotoUrl(product);
  const full = live || snapshot || "";
  const old = full && cardOutlived(product, productId ?? productOfPhotoUrl(full), full) ? "|old card" : "";
  return (live ? `${live}|${primaryThumbUrl(product, productId) || ""}` : full) + old;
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

export function _resetCardPhotoForTests() { liveById = null; missing.clear(); shown.clear(); smallOf.clear(); holding.clear(); }
