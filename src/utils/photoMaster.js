// ─── THE PHOTO MASTER — the camera file, kept whole (Junid, 29 Nov 2026) ─────
// "Every replacement keeps a FULL-RESOLUTION original so Junid can later
// regenerate studio-style photos with Gemini from it."
//
// Every product photo upload now stores TWO things:
//   • the DISPLAY copy — exactly what the app already made (photo.jpg, 800px /
//     200 KB, + thumb_300.webp + the ≤2400px source copy). Unchanged.
//   • the MASTER — the file the camera produced, byte for byte. No canvas, no
//     resize, no re-encode. Its EXIF (orientation included) rides along
//     untouched, so any EXIF-aware reader (browsers, sharp().rotate(), the
//     Gemini step) shows it the right way up; the orientation is also recorded
//     on the product so a reader that ignores EXIF can rotate it itself.
//     The ONE exception is HEIC/HEIF: converted to a q0.95 JPEG at its full
//     pixel size (no resize hint) — and only when the file IS one.
//
// WHERE: products/{pid}/master/{at}-{nonce}.{ext}  (at = serverNowMs at upload)
//   Unique per upload and never overwritten, so it is cached immutable and a
//   later re-shoot can never destroy an earlier master. products/** is the
//   Storage prefix staff may already write (live rules, 29 Nov) — no rule.
//
// ON THE PRODUCT: /products/{pid}/photoMaster =
//   { path, contentType, bytes, width, height, orientation, converted,
//     at, by, forUrl }
//   forUrl is the photoUrl this master backs. When photoUrl later moves to a
//   photo with no master (AI Studio, Shopify), forUrl no longer matches and
//   masterBacksCurrentPhoto() says so — the record is never wrong about which
//   picture it is the original of. A replaced master's path is kept in that
//   swap's photoHistory entry (`master`), so no master is ever orphaned.
//
// THE MASTER IS NEVER LOADED by a list, a till or the mirror: nothing reads
// photoMaster except the Gemini step and the Photo Replacement "Use this one"
// check (which reads the RECORD, not the file).
//
// Pure: no Firebase, no canvas. The decoder for HEIC is injected.

export const MASTER_DIR = "master";
export const MASTER_CACHE_CONTROL = "public, max-age=31536000, immutable";
export const MASTER_HEIC_JPEG_QUALITY = 0.95;
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** products/{pid}/master/{at}.{ext} — or null for a bad id / stamp. */
// `nonce` makes two uploads in the same millisecond for the same product two
// objects (CodeRabbit #1034); `at` stays first so the folder lists in order.
export function photoMasterPath(pid, at, ext = "jpg", nonce = "") {
  if (!PID_RE.test(String(pid ?? ""))) return null;
  if (!(Number.isFinite(at) && at > 0)) return null;
  const e = /^[a-z0-9]{1,5}$/.test(String(ext)) ? ext : "jpg";
  const n = /^[a-z0-9]{1,16}$/.test(String(nonce)) ? `-${nonce}` : "";
  return `products/${pid}/${MASTER_DIR}/${Math.round(at)}${n}.${e}`;
}

const ascii = (b, i, n) => String.fromCharCode(...b.slice(i, i + n));
// HEVC-coded HEIF only. mif1/msf1 are GENERIC (AVIF files carry them too),
// so they never decide on their own, and any avif/avis brand means AVIF —
// kept as given, never sent to the HEIC converter (CodeRabbit #1034).
const HEIF_BRANDS = /^(heic|heix|heim|heis|hevc|hevx|hevm|hevs)$/;
const AVIF_BRANDS = /^(avif|avis)$/;

/**
 * What the file IS, from its own first bytes (never the name or type — iOS
 * hands over blank and wrong types):
 *   { kind: "jpeg"|"png"|"webp"|"heif"|"other", ext, contentType }
 */
export function masterFormat(head, file = null) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head || []);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: "jpeg", ext: "jpg", contentType: "image/jpeg" };
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return { kind: "png", ext: "png", contentType: "image/png" };
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return { kind: "webp", ext: "webp", contentType: "image/webp" };
  if (b.length >= 12 && ascii(b, 4, 4) === "ftyp") {
    const boxLen = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0;
    const brands = [ascii(b, 8, 4)];
    for (let i = 16; i + 4 <= Math.min(boxLen, b.length); i += 4) brands.push(ascii(b, i, 4));
    if (brands.some((x) => AVIF_BRANDS.test(x))) return { kind: "other", ext: "avif", contentType: "image/avif" };
    if (brands.some((x) => HEIF_BRANDS.test(x))) return { kind: "heif", ext: "jpg", contentType: "image/jpeg" };
  }
  // Anything else (AVIF, DNG, JPEG-XL …) is kept exactly as given.
  const type = String(file?.type || "");
  const m = /\.([a-z0-9]{1,5})$/i.exec(String(file?.name || ""));
  return { kind: "other", ext: m ? m[1].toLowerCase() : "img", contentType: type.startsWith("image/") ? type : "application/octet-stream" };
}

/**
 * The EXIF orientation (1–8) of a JPEG, from its APP1 segment — 1 when absent
 * or unreadable. Read only; nothing here changes the bytes.
 */
export function exifOrientation(head) {
  const b = head instanceof Uint8Array ? head : new Uint8Array(head || []);
  if (!(b[0] === 0xff && b[1] === 0xd8)) return 1;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return 1;
    const marker = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (marker === 0xda || len < 2) return 1; // start of scan: no EXIF before the pixels
    if (marker === 0xe1 && i + 10 <= b.length && ascii(b, i + 4, 4) === "Exif") {
      const t = i + 10; // TIFF header
      if (t + 8 > b.length) return 1;
      const le = b[t] === 0x49; // "II" little-endian, "MM" big
      const u16 = (o) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
      const u32 = (o) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0
                             : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
      const ifd = t + u32(t + 4);
      if (ifd + 2 > b.length) return 1;
      const n = u16(ifd);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (e + 10 > b.length) return 1;
        if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
      }
      return 1;
    }
    i += 2 + len;
  }
  return 1;
}

async function headOf(file, n = 128 * 1024) {
  try {
    const s = file.slice(0, n);
    return new Uint8Array(await s.arrayBuffer());
  } catch { return new Uint8Array(0); }
}

/**
 * The master to upload for `file` (a File or Blob straight from the camera or
 * the photo library).
 *   deps.heicToJpeg(file, quality) → Blob   (only called for HEIC/HEIF)
 *   deps.pixelSize(file) → { width, height } | null   (header read, no decode)
 * → { blob, contentType, ext, bytes, width, height, orientation, converted }
 *
 * THE GUARANTEE (tested, mutation-proofed): for every non-HEIF file the
 * returned blob IS the input — the same object, so the same bytes and pixel
 * size. Nothing here can resize it, because nothing here draws it.
 */
export async function prepareMaster(file, deps = {}) {
  if (!file || typeof file.slice !== "function") throw new Error("No photo was given.");
  const head = await headOf(file);
  const fmt = masterFormat(head, file);
  let blob = file;
  let converted = null;
  if (fmt.kind === "heif") {
    if (typeof deps.heicToJpeg !== "function") throw new Error("This phone's photo format needs converting, and the converter is not available.");
    blob = await deps.heicToJpeg(file, MASTER_HEIC_JPEG_QUALITY);
    if (!blob || typeof blob.size !== "number" || blob.size <= 0) throw new Error("The Apple photo could not be converted.");
    converted = "heic";
  }
  const outHead = blob === file ? head : await headOf(blob);
  let size = null;
  if (typeof deps.pixelSize === "function") { try { size = await deps.pixelSize(blob); } catch { size = null; } }
  return {
    blob,
    contentType: fmt.contentType,
    ext: fmt.ext,
    bytes: blob.size,
    width: size?.width ?? null,
    height: size?.height ?? null,
    orientation: fmt.kind === "jpeg" || converted ? exifOrientation(outHead) : 1,
    converted,
  };
}

/** The /products/{pid}/photoMaster record (no undefined values — RTDB refuses them). */
export function photoMasterRecord(prepared, { path, at, by = null, forUrl = null }) {
  return {
    path,
    contentType: prepared.contentType,
    bytes: prepared.bytes,
    width: prepared.width ?? null,
    height: prepared.height ?? null,
    orientation: prepared.orientation ?? 1,
    converted: prepared.converted ?? null,
    at,
    by: by ?? null,
    forUrl: forUrl ?? null,
  };
}

/** Does this product's recorded master back the photo it shows NOW? */
export function masterBacksCurrentPhoto(product, currentUrl) {
  const m = product?.photoMaster;
  return !!(m && typeof m.path === "string" && m.path && typeof currentUrl === "string" && currentUrl && m.forUrl === currentUrl);
}

/**
 * The fields a photo swap's history entry carries so the master being
 * replaced is never orphaned: { master, masterForUrl } — or null when the
 * product has no master yet.
 */
export function masterHistoryExtra(product) {
  const m = product?.photoMaster;
  if (!m || typeof m.path !== "string" || !m.path) return null;
  return { master: m.path, masterForUrl: m.forUrl ?? null };
}
