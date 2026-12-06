// ─── IMAGE GUARD — is this answer a real photo? (S38-BOXFIX, Junid 6 Dec 2026) ─────────────────────────────────
// "Nike Air Max 90 Michigan" showed Gemini's WORDS ("**Verifying Instruction Compliance** I've confirmed…") where its
// photo belongs. Anything an image model hands back is checked here before it is stored, shown or counted as a paid
// photo: the bytes must start like a real image (magic bytes), the declared type must be an image type, the image
// must decode, and its size must be sane. A failure is a REFUSAL (err.notAnImage) — nothing is saved, and the tap is
// not counted as a photo. Text dressed as an image (a page of words) is also refused when it can be told: almost
// every pixel is one flat background colour, the rest is ink of one other colour, and there is no colour at all.
"use strict";

const MIN_BYTES = 2_000;            // a real generated photo is far larger; a few hundred bytes is an error page
const MAX_BYTES = 40 * 1024 * 1024;
const MIN_SIDE = 256;
const MAX_SIDE = 12_000;

/** The image type the bytes themselves say, or null. Pure. */
function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.slice(0, 4).toString("latin1") === "RIFF" && buf.slice(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (buf.slice(0, 6).toString("latin1") === "GIF87a" || buf.slice(0, 6).toString("latin1") === "GIF89a") return "image/gif";
  // HEIC / AVIF: ....ftypheic / ftypavif / ftypmif1
  if (buf.slice(4, 8).toString("latin1") === "ftyp" && /^(heic|heix|hevc|mif1|msf1|avif)$/.test(buf.slice(8, 12).toString("latin1"))) return "image/heic";
  return null;
}

/** Do the first bytes look like text (JSON, markdown, HTML, plain words)? Pure. */
function looksLikeText(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) return true;
  const head = buf.slice(0, 512);
  let printable = 0;
  for (const c of head) if (c === 9 || c === 10 || c === 13 || (c >= 32 && c < 127)) printable++;
  return printable / head.length > 0.95;
}

function refusal(why) { const e = new Error(`the image model's answer was not a photo (${why}) — nothing was saved and it is not counted`); e.notAnImage = true; e.refusal = true; e.why = why; return e; }

/**
 * Checks the bytes (no decode). Throws a refusal or returns the sniffed type. Pure.
 * mime: the type the model declared (optional — when given it must be an image type).
 */
function assertImageBytes(buf, mime = null) {
  if (!Buffer.isBuffer(buf)) throw refusal("no bytes");
  if (mime && !/^image\//i.test(String(mime))) throw refusal(`declared as ${String(mime).slice(0, 40)}`);
  if (buf.length < MIN_BYTES) throw refusal(`only ${buf.length} bytes`);
  if (buf.length > MAX_BYTES) throw refusal("too large");
  const type = sniff(buf);
  if (!type) throw refusal(looksLikeText(buf) ? "it is text" : "not an image file");
  return type;
}

/**
 * The light check for the streaming layer (no decode; the full check runs where the photo is finished): refused when
 * the declared type is not an image, or when the bytes are plainly words (text, JSON, HTML) with no image signature.
 * Pure.
 */
function assertNotText(buf, mime = null) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw refusal("no bytes");
  if (mime && !/^image\//i.test(String(mime))) throw refusal(`declared as ${String(mime).slice(0, 40)}`);
  if (buf.length >= 32 && !sniff(buf) && looksLikeText(buf)) throw refusal("it is text");
}

/**
 * Text rendered as an image: from a small grey copy — the share of pixels at the most common level, the share far
 * from it (ink), and how much colour there is. A page of words: ≥ 55% one flat level, ink 3–35%, and no colour at
 * all. A photo of a shoe on a plate is never like that. Pure on the stats.
 */
function textPageVerdict(stats) {
  if (!stats) return false;
  const { flat, ink, chroma } = stats;
  // (At this small size anti-aliased letters smear into many grey levels, so the level count is not used; a real
  // photo — even a black-and-white shoe on white — always carries some colour, a rendered page has none.)
  return flat >= 0.55 && ink >= 0.03 && ink <= 0.35 && chroma < 2;
}

/** The stats textPageVerdict reads, from raw RGB pixels. Pure. */
function pageStats(data, channels = 3) {
  const n = Math.floor(data.length / channels);
  if (!n) return null;
  const hist = new Array(32).fill(0);
  let chroma = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * channels], g = data[i * channels + 1], b = data[i * channels + 2];
    hist[Math.min(31, Math.floor(((r + g + b) / 3) / 8))]++;
    chroma += Math.max(r, g, b) - Math.min(r, g, b);
  }
  let top = 0; for (let i = 1; i < 32; i++) if (hist[i] > hist[top]) top = i;
  const near = (hist[top] + (hist[top - 1] || 0) + (hist[top + 1] || 0)) / n;
  let ink = 0; for (let i = 0; i < 32; i++) if (Math.abs(i - top) >= 8) ink += hist[i];
  const levels = hist.filter((h) => h / n > 0.005).length;
  return { flat: near, ink: ink / n, chroma: chroma / n, levels };
}

/**
 * The whole check, with a decode (sharp is passed in, so the pure parts test without it).
 * → { type, width, height } or throws a refusal.
 */
const PIXEL_LIMIT = 50e6; // a decode never reads more (a crafted file declaring a huge size is refused, not decoded)

async function assertRealImage(buf, { mime = null, sharp, textPage = "log", log = null } = {}) {
  const type = assertImageBytes(buf, mime);
  if (!sharp) return { type, width: null, height: null };
  let meta;
  try { meta = await sharp(buf, { limitInputPixels: PIXEL_LIMIT }).metadata(); } catch { throw refusal("it does not decode"); }
  if (!meta || !meta.width || !meta.height) throw refusal("it does not decode");
  if (Math.min(meta.width, meta.height) < MIN_SIDE) throw refusal(`only ${meta.width}x${meta.height}`);
  if (Math.max(meta.width, meta.height) > MAX_SIDE) throw refusal(`${meta.width}x${meta.height} is not a sane size`);
  if (meta.width * meta.height > PIXEL_LIMIT) throw refusal(`${meta.width}x${meta.height} is not a sane size`);
  // THE TEXT-PAGE LOOK is ADVISORY by default (architect review, PR #1131): a black-and-white shoe on a near-white
  // plate can look like a page of text to these stats, and refusing a paid photo on a guess wastes it. It is logged
  // (and returned as textLike); only a caller that asks for textPage: "refuse" refuses on it. The hard checks —
  // bytes, declared type, decode, size — always refuse.
  let textLike = false;
  try {
    const { data, info } = await sharp(buf, { limitInputPixels: PIXEL_LIMIT }).rotate().flatten({ background: "#ffffff" }).resize(96, 96, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    textLike = textPageVerdict(pageStats(data, info.channels));
  } catch { throw refusal("it does not decode"); }
  if (textLike && textPage === "refuse") throw refusal("it is a picture of text");
  if (textLike && log) { try { log("the image looks like a page of text (kept — advisory check)"); } catch { /* never costs the photo */ } }
  return { type, width: meta.width, height: meta.height, textLike };
}

module.exports = { sniff, looksLikeText, assertNotText, assertImageBytes, assertRealImage, textPageVerdict, pageStats, MIN_BYTES, MIN_SIDE, PIXEL_LIMIT };
