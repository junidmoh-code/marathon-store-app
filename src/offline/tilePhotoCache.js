// ─── THE OLD FULL-PHOTO CACHE OF THE ORDER WALL: ONLY ITS REMOVAL IS LEFT ────
// Until 26 Dec 2026 the order wall kept every FULL photo in Cache Storage (up to
// 300 MB), with an index in IndexedDB. Cards now draw a small file that the
// browser itself keeps (utils/cardPhoto.js), so nothing fills this any more. A
// phone that ran the old app still holds it: this gives that room back.
import { getMirrorDbHandle } from "./mirrorDbHandle";

export const TILE_CACHE_NAME = "marathon-store-tile-photos-v1";
export const TILE_INDEX_META_KEY = "photoCache.tiles";

/** Drop the old cache and its index. True when there was one. */
export async function clearTileCache() {
  try {
    if (typeof caches === "undefined" || (await caches.delete(TILE_CACHE_NAME)) !== true) return false;
    const db = await getMirrorDbHandle();
    await db.setMeta(TILE_INDEX_META_KEY, {});
    return true;
  } catch { return false; }
}
