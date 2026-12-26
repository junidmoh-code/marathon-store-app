// The list of small card photos served with the sky preview (cardPhotoPath.js).
// Loaded once, after the page is up, at low priority. Nothing waits for it, and
// without it (live site, local, offline) every card works on the tills' thumbnail.
//
// Only a file that is IN the list is ever asked for: the preview answers a path
// it does not have with the app's own page.
//
// The list is always the app's own /cards/index.json. VITE_CARDS_BASE, a build
// setting, moves only the PHOTOS: empty = this same site. The phone apps pack the
// list (small) and give the preview's full address for the photos. A packed list
// that has grown old is harmless: a changed photo has another tag.
import { cardFileName, cardPhotoTag, readCardList, tagHint } from "./cardPhotoPath.js";
import { photosLoading } from "./photoQueue.js";

export const CARD_LIST_URL = "/cards/index.json";
export const CARDS_BASE = `${String(import.meta.env?.VITE_CARDS_BASE || "").replace(/\/+$/, "")}/cards/`;
let cards = null;
let asked = null;

/** The preview's small copy of exactly this photo, or null. */
export function listedCardUrl(productId, photoUrl) {
  if (!cards || typeof photoUrl !== "string" || !Object.hasOwn(cards, String(productId))) return null;
  if (tagHint(cards[productId]) !== tagHint(cardPhotoTag(photoUrl))) return null;
  const name = cardFileName(productId, photoUrl);
  return name && CARDS_BASE + name;
}

export function setCardList(json) {
  cards = readCardList(json);
}

/** Never throws, never asks twice. A page that is not the list counts as no list. */
export function loadCardList(get = globalThis.fetch) {
  asked ||= (async () => {
    try {
      const r = await get(CARD_LIST_URL, { cache: "no-cache", credentials: "omit", priority: "low" });
      if (r.ok) setCardList(await r.json());
    } catch { /* no list: the tills' thumbnail */ }
  })();
  return asked;
}

/** The list this phone kept from last time: no network at all. An old one is harmless. */
export async function readKeptList(get = globalThis.fetch) {
  try {
    const r = await get(CARD_LIST_URL, { cache: "only-if-cached", mode: "same-origin" });
    if (!r.ok) return;
    const json = await r.json();
    if (!cards) setCardList(json);
  } catch { /* none kept */ }
}

/**
 * Called when the app's code loads. After the page itself has finished: the kept list
 * at once, then one question to the network whether it changed (a few bytes if not).
 * That question waits while photos are loading, so it never shares the line with them.
 */
export function startCardList() {
  if (typeof window === "undefined" || typeof document === "undefined" || import.meta.env?.MODE === "test") return;
  let waits = 0;
  const ask = () => { if (photosLoading() && waits++ < 60) setTimeout(ask, 500); else loadCardList(); };
  const go = () => { readKeptList(); setTimeout(ask, 500); };
  if (document.readyState === "complete") go(); else window.addEventListener("load", go, { once: true });
}
export function _resetCardListForTests() { cards = null; asked = null; }
