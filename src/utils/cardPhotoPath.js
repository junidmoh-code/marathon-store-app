// ─── THE NAME OF A SMALL CARD PHOTO (S161 round three, 26 Dec 2026) ──────────
//
// Most products have the tills' thumbnail (thumb_300.webp). For those without a
// right one, a small copy is served with the sky preview, never from Storage:
//     /cards/{pid}.{tag}.webp       tag = a hash of the photoUrl text
//     /cards/index.json             {"v":1,"cards":{"{pid}":"{tag}"}}, or packed (packCardList)
//
// The tag ties the file to ONE photo. A changed photo has a new photoUrl (new
// token or new file), so another tag, and the old small copy is never used for it.
//
// The script that makes the files uses THIS function. Never change the hash:
// every file made would stop matching.
//
// Pure: no imports, runs in the browser and in Node.
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// FNV-1a, 32 bit, over the UTF-16 units of the text, base 36.
export function cardPhotoTag(photoUrl) {
  let h = 2166136261;
  for (let i = 0; i < photoUrl.length; i++) { h ^= photoUrl.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/**
 * The same list, less than half the size on the line: ids as the step from the one
 * before (base 36), and only the last 3 letters of each tag. That is enough to see
 * that a photo was changed (wrong once in 46,656, and then the file asked for does
 * not exist and the card takes its next address, never another photo: the file's
 * name always holds the whole tag).
 */
export const HINT = 3;
export const tagHint = (tag) => String(tag).slice(-HINT).padStart(HINT, "0");
export function packCardList(cards) {
  const ids = [], tags = [], odd = {}, plain = [];
  for (const [id, tag] of Object.entries(cards)) { if (/^p[1-9]\d{12}$/.test(id)) plain.push(+id.slice(1)); else odd[id] = tagHint(tag); }
  let last = 0;
  for (const n of plain.sort((a, b) => a - b)) { ids.push((n - last).toString(36)); tags.push(tagHint(cards[`p${n}`])); last = n; }
  return { v: 2, ids: ids.join(" "), tags: tags.join(""), odd };
}
/** { pid: last letters of its tag } from either form; null for anything else. */
export function readCardList(json) {
  const obj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  if (json?.v === 1 && obj(json.cards)) return json.cards;
  if (json?.v !== 2 || typeof json.ids !== "string" || typeof json.tags !== "string") return null;
  const steps = json.ids ? json.ids.split(" ") : [];
  if (json.tags.length !== steps.length * HINT) return null;
  const out = obj(json.odd) ? { ...json.odd } : {};
  let n = 0;
  for (let i = 0; i < steps.length; i++) { n += parseInt(steps[i], 36); out[`p${n}`] = json.tags.slice(i * HINT, i * HINT + HINT); }
  return out;
}

/** "{pid}.{tag}.webp", or null (unsafe or missing id, no http photo). */
export function cardFileName(productId, photoUrl) {
  if (!PID_RE.test(String(productId ?? ""))) return null;
  if (typeof photoUrl !== "string" || !/^https?:/.test(photoUrl)) return null;
  return `${productId}.${cardPhotoTag(photoUrl)}.webp`;
}
