// The order wall's first photos, asked for before anyone opens the wall.
//
// thumb_300 may be kept by the phone but never shown without asking the network
// first. So as soon as the page is up the app asks about the photos that were on
// the wall's first screen last time: the answers (a few bytes each when nothing
// changed) are in by the time the wall is opened.
//
// Only ADDRESSES are remembered, never pictures, and a card still works out its
// own. A changed photo has another address, so an old hint is simply not used.
import { CARDS_BASE } from "./cardList.js";
import { noteReady, wasShown } from "./cardPhoto.js";
import { STORAGE_BUCKET } from "./primaryPhoto.js";

export const FIRST_KEY = "mc.wallFirstPhotos";
export const FIRST_MAX = 8;
const THUMB = new RegExp(`^https://firebasestorage\\.googleapis\\.com/v0/b/${STORAGE_BUCKET.replace(/\./g, "\\.")}/o/products%2F[A-Za-z0-9_-]{1,64}%2Fthumb_300\\.webp\\?alt=media&v=[0-9a-z]+$`);
// Small files only: a full photo is too much to fetch on a guess.
const isSmall = (u) => typeof u === "string" && (THUMB.test(u) || (u.startsWith(CARDS_BASE) && /^[A-Za-z0-9_-]+\.[0-9a-z]+\.webp$/.test(u.slice(CARDS_BASE.length))));

let last = [];
let saving = null;

/** A photo of the wall's first screen has loaded. */
export function noteFirstScreen(url) {
  if (!isSmall(url)) return;
  last = [...last.filter((u) => u !== url), url].slice(-FIRST_MAX);
  if (saving) return;
  saving = setTimeout(() => { saving = null; try { localStorage.setItem(FIRST_KEY, JSON.stringify(last)); } catch { /* full or refused: no hint next time */ } }, 1000);
}

/** Ask for last time's first screen. Quiet: nothing waits for it and a failure says nothing. */
export function warmFirstScreen(make = () => new Image()) {
  let urls;
  try { urls = JSON.parse(localStorage.getItem(FIRST_KEY)); } catch { return; }
  if (!Array.isArray(urls)) return;
  for (const url of urls.filter(isSmall).slice(0, FIRST_MAX)) {
    if (wasShown(url)) continue;
    const im = make();
    im.decoding = "async"; im.fetchPriority = "low";
    im.onload = () => { im.onload = null; noteReady(url, im); };
    im.src = url;
  }
}

/** Called when the app's code loads: right after the page itself has finished. */
export function startFirstScreen() {
  if (typeof window === "undefined" || typeof document === "undefined" || import.meta.env?.MODE === "test") return;
  if (navigator.connection?.saveData) return;
  const go = () => setTimeout(() => warmFirstScreen(), 0);
  if (document.readyState === "complete") go(); else window.addEventListener("load", go, { once: true });
}
export function _resetFirstScreenForTests() { last = []; clearTimeout(saving); saving = null; }
