// ─── THE NAME OF A SMALL CARD PHOTO (S161 round three, 26 Dec 2026) ──────────
//
// Most products have the tills' thumbnail (thumb_300.webp). For those without a
// right one, a small copy is served with the sky preview, never from Storage:
//     /cards/{pid}.{tag}.webp       tag = a hash of the photoUrl text
//     /cards/index.json             {"v":1,"cards":{"{pid}":"{tag}"}}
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

/** "{pid}.{tag}.webp", or null (unsafe or missing id, no http photo). */
export function cardFileName(productId, photoUrl) {
  if (!PID_RE.test(String(productId ?? ""))) return null;
  if (typeof photoUrl !== "string" || !/^https?:/.test(photoUrl)) return null;
  return `${productId}.${cardPhotoTag(photoUrl)}.webp`;
}
