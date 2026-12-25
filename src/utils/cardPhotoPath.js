// ─── THE CARD PHOTO'S ADDRESS (S161 round three, 26 Dec 2026) ────────────────
//
// A small copy of ONE photo, for lists and cards in the sky app:
//     products/{pid}/card_{tag}.webp        tag = a hash of the photoUrl text
//
// WHY THE PHOTO IS IN THE FILE NAME. thumb_300.webp (the tills' file) is one
// name for every photo a product ever has, so it must answer "max-age=0,
// must-revalidate" and a phone asks the network again on every visit. A name
// that belongs to one photo can be kept for a year: a changed photo has a new
// photoUrl (new token or new file), so a new name, and until that file exists
// the answer is 404 and the card falls back. An old picture can never be served
// under the new name — which a "?v=" on a fixed name could not promise, because
// the phone may ask before the file has been replaced.
//
// It needs only the product id and photoUrl, both already on the product: no
// database field and no extra read. The Mac job that writes the files uses THIS
// function. Never change the hash or the name: every file made would be orphaned.
//
// Pure: no imports with side effects, runs in the browser and in Node.
export const CARD_PHOTO_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// FNV-1a, 32 bit, over the UTF-16 units of the text, base 36.
export function cardPhotoTag(photoUrl) {
  let h = 2166136261;
  for (let i = 0; i < photoUrl.length; i++) { h ^= photoUrl.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

/** The object path of the small copy of `photoUrl`, or null (no id, no http photo). */
export function cardPhotoPath(productId, photoUrl) {
  if (!PID_RE.test(String(productId ?? ""))) return null;
  if (typeof photoUrl !== "string" || !/^https?:/.test(photoUrl)) return null;
  return `products/${productId}/card_${cardPhotoTag(photoUrl)}.webp`;
}
