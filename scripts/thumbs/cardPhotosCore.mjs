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

/** The same product's files for an earlier photo: they go when `name` is made, or the list could keep one. */
export function olderFiles(names, name) {
  const pid = FILE_RE.exec(name)?.[1];
  return names.filter((n) => n !== name && FILE_RE.exec(n)?.[1] === pid);
}

/** index.json: ids and tags only, sorted. `current` = {id: file name of the CURRENT photo, "" = no photo}:
 *  such a product is listed with that file or not at all. An id it does not name, with two files, is not listed. */
export function cardIndex(names, current = {}) {
  const files = new Map();
  for (const name of [...names].sort()) {
    const m = FILE_RE.exec(name);
    if (m) files.set(m[1], [...(files.get(m[1]) || []), name]);
  }
  const cards = {};
  for (const [pid, own] of files) {
    const name = Object.hasOwn(current, pid) ? own.find((n) => n === current[pid]) : own.length === 1 && own[0];
    if (name) cards[pid] = FILE_RE.exec(name)[2];
  }
  return { v: 1, cards };
}

/** One download limit shared by all workers: a body is counted by its stated size BEFORE it is read.
 *  Gives null, reading nothing, when that would pass `max` or the size is not stated. */
export async function readWithin(run, max, res, expected = 0) {
  const size = Math.max(Number(res.headers.get("content-length")) || 0, expected);
  if (!size || run.downloaded + size > max) { await res.body?.cancel(); return null; }
  run.downloaded += size;                                // a read that breaks off stays counted
  const body = Buffer.from(await res.arrayBuffer());
  run.downloaded += body.length - size;
  return body;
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
