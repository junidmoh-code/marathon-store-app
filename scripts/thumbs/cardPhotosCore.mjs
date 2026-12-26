// ─── CARD PHOTOS, the pure parts (scripts/thumbs/card-photos.mjs) ────────────
// Small copies of product photos, kept on this Mac and served as files of the
// sky preview: cards/<id>.<tag>.webp and cards/index.json. Nothing is written
// to live Storage or the database.
import { cardFileName } from "../../src/utils/cardPhotoPath.js";
export { cardFileName };                                 // the app's own name for the file

export const BOX = { width: 540, height: 400 };          // the order card at 3x
export const QUALITY = 80;
export const MAX_DIFF = 10;                              // mean difference, 0-255, at 64x64
const FILE_RE = /^([A-Za-z0-9_-]{1,64})\.([0-9a-z]{1,7})\.webp$/;

/** index.json from the file names present: ids and tags only, sorted. */
export function cardIndex(names) {
  const cards = {};
  for (const name of [...names].sort()) {
    const m = FILE_RE.exec(name);
    if (m) cards[m[1]] = m[2];
  }
  return { v: 1, cards };
}

/** Is `out` the size the box allows for `src` (both {width,height}): never larger, same shape? */
export function sizeIsRight(src, out) {
  const scale = Math.min(1, BOX.width / src.width, BOX.height / src.height);
  return Math.abs(out.width - src.width * scale) <= 1 && Math.abs(out.height - src.height * scale) <= 1;
}

export function meanDiff(a, b) {
  if (!a.length || a.length !== b.length) return 255;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}
