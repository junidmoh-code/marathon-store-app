// ── THE PRODUCT NUMBER ON A POSTED PHOTO (Junid, 17 Dec 2026) ───────────────────────────────────────────────────────
// A black rounded pill in the top right corner with the product's own label number, zeros removed (00041487 → 41487).
// Drawn by code on a COPY, at posting time only: free, no AI, no font needed (interDigits.mjs). The photo in the app, the
// approved generated photo and the original are never written to.
//
// Every size follows the photo's width W (Junid's approved design):
//   text 0.036 W · side padding 0.9 × digit height · top/bottom padding 0.5 × digit height · corner radius 0.36 × pill
//   height · outline 0.0017 W · 0.018 W from the right edge · 0.02 W from the top.
//
// This file does no I/O. sharp is handed in, so the poster and the store app use their own.
// marathon-group-poster carries a byte-for-byte copy (src/photonumber/): change both together.
import { DIGITS, DIGIT_HEIGHT, UPM } from "./interDigits.mjs";

export const DESIGN = Object.freeze({
  text: 0.036, padX: 0.9, padY: 0.5, radius: 0.36, outline: 0.0017, right: 0.018, top: 0.02,
  fill: "rgb(10,10,11)", fillOpacity: 0.93, stroke: "rgb(205,205,208)",
});
/** The orange WhatsApp frame (marathon-photo-service src/waframe2.ts V2): border 2.5% in, 1.2% glow. The pill starts inside it. */
export const FRAME_INSET = Object.freeze({ right: 0.052, top: 0.052 });
/** More of the product than this under the pill = the product reaches that corner. */
export const CORNER_LIMIT = 0.04;
const MARK = "marathon-photo-number:";

/** "00041487" → "41487". Only a real 8-digit label number; anything else → null. Pure. */
export function numberText(code) {
  if (typeof code !== "string" || !/^\d{8}$/.test(code)) return null;
  const t = code.replace(/^0+/, "");
  return t || null;
}

/** The pill's size for a photo W pixels wide. Pure. */
export function pillSize(W, text) {
  const font = DESIGN.text * W, k = font / UPM, digit = DIGIT_HEIGHT * k;
  const textW = [...text].reduce((s, c) => s + DIGITS[c].adv, 0) * k;
  const w = textW + 2 * DESIGN.padX * digit, h = digit * (1 + 2 * DESIGN.padY);
  return { w, h, r: DESIGN.radius * h, digit, textW, k, stroke: Math.max(1, DESIGN.outline * W) };
}

/**
 * The part of a photo the WhatsApp frame keeps: its card is 3:4, and a photo within 10% of that is cut to it around the
 * centre (waframe2.ts fitMode/fullBleed); any other shape is shown whole. null = all of it. Pure.
 */
export function framedRegion(width, height) {
  const ratio = 3 / 4, off = Math.abs(width / height - ratio) / ratio;
  if (off > 0.1) return null;
  const w = Math.min(width, height * ratio), h = Math.min(height, width / ratio);
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

/**
 * Where the pill goes. region: the part of the picture that is the photo (a story has blurred bands above and below it);
 * side "right" | "left"; framed: the WhatsApp frame is drawn over this photo afterwards. Pure.
 */
export function pillBox({ width, height, region = null, side = "right", framed = false, text }) {
  const a = region || (framed && framedRegion(width, height)) || { x: 0, y: 0, w: width, h: height };
  const s = pillSize(a.w, text), inset = framed ? FRAME_INSET : DESIGN;
  const dx = inset.right * a.w, y = a.y + inset.top * a.w;
  const x = side === "left" ? a.x + dx : a.x + a.w - dx - s.w;
  return { x, y, ...s };
}

/** The pill as an SVG the size of the picture. Pure. */
export function pillSvg(width, height, box, text) {
  const f = (n) => n.toFixed(2), o = box.stroke / 2;
  let x = box.x + (box.w - box.textW) / 2;
  const base = box.y + box.h / 2 + box.digit / 2;
  const glyphs = [...text].map((c) => {
    const g = `<path transform="translate(${f(x)} ${f(base)}) scale(${box.k.toFixed(6)} ${(-box.k).toFixed(6)})" d="${DIGITS[c].d}"/>`;
    x += DIGITS[c].adv * box.k;
    return g;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`
    + `<rect x="${f(box.x + o)}" y="${f(box.y + o)}" width="${f(box.w - box.stroke)}" height="${f(box.h - box.stroke)}" rx="${f(box.r - o)}" fill="${DESIGN.fill}" fill-opacity="${DESIGN.fillOpacity}" stroke="${DESIGN.stroke}" stroke-width="${f(box.stroke)}"/>`
    + `<g fill="#fff">${glyphs}</g></svg>`;
}

/** How much of the box (a little wider all round) is product, 0..1. mask: { data, width, height }, 255 = product. Pure. */
export function coverUnder(mask, box, width, height, threshold = 128) {
  const pad = box.h * 0.15, sx = mask.width / width, sy = mask.height / height;
  const x0 = Math.max(0, Math.floor((box.x - pad) * sx)), x1 = Math.min(mask.width, Math.ceil((box.x + box.w + pad) * sx));
  const y0 = Math.max(0, Math.floor((box.y - pad) * sy)), y1 = Math.min(mask.height, Math.ceil((box.y + box.h + pad) * sy));
  let n = 0, hit = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (mask.data[y * mask.width + x] >= threshold) hit++; }
  return n ? hit / n : 0;
}

/** Right, unless the product reaches it and the left corner is clearer. cover: { right, left } or null (not known). Pure. */
export function chooseSide(cover) {
  if (!cover || !(cover.right > CORNER_LIMIT)) return "right";
  return cover.left < cover.right ? "left" : "right";
}

/** The number already on this picture (its mark), or null. */
export async function numberOn(sharp, bytes) {
  const { exif } = await sharp(bytes).metadata();
  const m = exif && new RegExp(`${MARK}(\\d{1,8})`).exec(exif.toString("latin1"));
  return m ? m[1] : null;
}

/** The EXIF that marks a picture as carrying this number, for sharp's withExif ({} = no mark). Pure. */
export const numberExif = (number) => (number ? { IFD0: { Software: `${MARK}${number}` } } : {});

/**
 * A stamped JPEG copy. → { bytes, width, height, number, side, already }. Already stamped: the same bytes come back.
 * Throws when it cannot be drawn (stamp.mjs turns that into "post it without").
 */
export async function stampPhoto(sharp, bytes, { code, region = null, side = "right", framed = false, quality = 92, mozjpeg = false }) {
  const text = numberText(code);
  if (!text) throw new Error(`not a label number: ${String(code).slice(0, 20)}`);
  const on = await numberOn(sharp, bytes);
  if (on) return { bytes, number: on, side: null, already: true };
  const exif = (await sharp(bytes).metadata()).exif;
  const { data, info } = await sharp(bytes).rotate().flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const box = pillBox({ width, height, region, side, framed, text });
  if (box.x < 0 || box.y < 0 || box.x + box.w > width || box.y + box.h > height) throw new Error(`no room for the number on ${width}×${height}`);
  // The generators' own mark (functions/lib/frame-headroom.mjs) is carried over; nothing else from the photo's EXIF is.
  const crisp = exif && /msa-crisp\/\d+/.exec(exif.toString("latin1"));
  const out = await sharp(data, { raw: { width, height, channels: info.channels } })
    .composite([{ input: Buffer.from(pillSvg(width, height, box, text)), left: 0, top: 0 }])
    .withExif({ IFD0: { ...numberExif(text).IFD0, ...(crisp ? { ImageDescription: crisp[0] } : {}) } })
    .jpeg({ quality, mozjpeg, ...(mozjpeg ? { progressive: true } : {}), chromaSubsampling: mozjpeg ? "4:2:0" : "4:4:4" }).toBuffer();
  return { bytes: out, width, height, number: text, side, already: false };
}
