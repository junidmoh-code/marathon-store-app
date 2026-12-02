// ── FRAME HEADROOM + CRISP: ONE FILE, TWO REPOS (Junid, 1 Dec 2026) ─────────────────────────────────────────────
// "Every Gemini-generated product photo must leave clear space at the bottom for the WhatsApp group frame (the
//  AVAILABLE SIZES row, or the FREE SIZE pill, plus the dark shade), so the frame never covers the product."
// "Every generated photo must also come out crisp like my two reference examples."
//
// THIS FILE IS SHARED, BYTE FOR BYTE: marathon-store-app functions/lib/frame-headroom.mjs (the generators) and
// marathon-photo-service src/frame-headroom.mjs (the frame renderer). A test on each side pins its sha256 to the
// same value, so the generator and the frame can never disagree on the safe line or the enhancement. Change both
// copies and both pins together. Plain JavaScript, only `sharp` imported, so both repos load it as it is.
//
// MEASURED from Junid's two approved examples (docs/frame-refs/ref-sizes-*.png, 1086×1448, 3:4):
//   • Adidas boot on the plinth: the boot's lowest point (its studs) at 63.9% of the height, the plinth to ~78%;
//     the size block ("AVAILABLE SIZES") starts at 84.6%.
//   • Nike tracksuit on the T-bar: the garments' lowest point (the trouser cuffs, IS-Net outline) at 75.6%, the
//     stand's foot ~84%; the size block starts at 86.3%.
//   • (The cap, FREE SIZE: the pill block starts at ~87%.)
// The earliest size block is at 84.6%. The product must end above 78% — the deepest reference product (75.6%) sits
// inside that, and it leaves ~6.6% of the height (~96 px on a 1448 card) between the product and the size row.
// So FRAME_SAFE_BOTTOM = 0.22: the bottom 22% of a 3:4 photo is kept free of product.
import sharp from "sharp";

export const FRAME_HEADROOM_VERSION = "frame-headroom-2026-12-01.1";
/** The share of a 3:4 photo's height, at the bottom, kept free of product (see the measurements above). */
export const FRAME_SAFE_BOTTOM = 0.22;
/** The frame's card: 3:4 portrait. A photo within 10% of that is cover-fitted; any other shape is shown whole. */
export const FRAME_RATIO = 3 / 4;
export const FRAME_COVER_TOLERANCE = 0.1;
export const FRAME_REFS = Object.freeze({
  boot: { productBottom: 0.639, standBottom: 0.784, sizeBlockTop: 0.846 },
  tracksuit: { productBottom: 0.756, standBottom: 0.84, sizeBlockTop: 0.863 },
  cap: { sizeBlockTop: 0.872 },
});

/** How the frame shows a w×h photo on its 3:4 card. Pure. */
export function frameFit(w, h) {
  return Math.abs(w / h - FRAME_RATIO) / FRAME_RATIO <= FRAME_COVER_TOLERANCE ? "cover" : "contain";
}

/**
 * The lowest the product may reach in a w×h photo, as a fraction of THAT photo's height, so that once the frame
 * shows it on the 3:4 card the product ends above the card's safe line. 3:4 (cover) → 0.78. A wider photo is shown
 * whole and centred (contain), so less of it is at risk: 1:1 → 0.873, 4:3 → ~1 (nothing to keep free). Pure.
 */
export function safeBottomFor(w, h) {
  const line = 1 - FRAME_SAFE_BOTTOM;
  if (!(w > 0 && h > 0)) return line;
  if (frameFit(w, h) === "cover") return line;
  const r = w / h;
  if (r <= FRAME_RATIO) return line; // taller than 3:4: shown at the card's full height
  const shown = FRAME_RATIO / r;     // the photo's height as a share of the card's height
  const top = (1 - shown) / 2;
  return Math.min(1, (line - top) / shown);
}

/** The share of a w×h photo's height to keep free at the bottom, in whole percent (0 when none is needed). Pure. */
export const headroomPercent = (w, h) => Math.max(0, Math.round((1 - safeBottomFor(w, h)) * 100));

/** The composition line for the Gemini prompt, for a photo of w×h; "" when that shape needs no headroom. Pure. */
export function headroomPromptLine(w, h) {
  const pc = headroomPercent(w, h);
  if (pc < 2) return "";
  return `Frame the product slightly higher and a little smaller in the shot, leaving clear empty floor/background across the bottom ~${pc}% of the image. Nothing of the product may enter that bottom area. Keep the same background, stand, lighting and style.`;
}

/** The crispness line for the Gemini prompt (Junid, 1 Dec 2026). */
export const CRISP_PROMPT_LINE = "Sharp, high-detail commercial studio photo: crisp fabric and material texture, deep clean blacks, strong contrast, clean whites, no haze, no softness.";

// ── CRISP: THE ONE LOCAL ENHANCEMENT (frame v2.1's, moved here so the generator and the frame are identical) ─────
// A black and white point, local contrast (CLAHE), a gentle contrast lift with deeper blacks, slightly richer colour
// (+8% saturation, no hue change), and an unsharp mask kept small so it leaves no halos.
// THE BLACK AND WHITE POINT IS BOUNDED (1 Dec 2026): v2.1's normalise stretched the photo's own 0.5% / 99.6% tones to
// pure black / white. On a photo with real shadows that is a mild lift, but a lone garment on white (a Concrete steam
// photo, a white catalogue photo) had its own darkest tone pulled to black — magenta 200,40,120 came out 129,1,56. So
// the points move at most to CRISP_LEVELS (the darkest tone is taken to black only when it is already near black),
// and a product's colour stays its colour with only a natural contrast boost.
export const CRISP_LEVELS = Object.freeze({ lowPct: 0.5, highPct: 99.6, maxLow: 24, minHigh: 232 });
/** The bounded black and white point of an image (luminance percentiles at 256 px). Pure-ish (sharp). */
export async function crispLevels(input) {
  const { data } = await sharp(input).resize(256, 256, { fit: "inside" }).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true });
  const hist = new Array(256).fill(0);
  for (const v of data) hist[v]++;
  const at = (pct) => { const want = (pct / 100) * data.length; let n = 0; for (let i = 0; i < 256; i++) { n += hist[i]; if (n >= want) return i; } return 255; };
  const lo = Math.min(at(CRISP_LEVELS.lowPct), CRISP_LEVELS.maxLow), hi = Math.max(at(CRISP_LEVELS.highPct), CRISP_LEVELS.minHigh);
  return { lo, hi };
}
/** The largest photo, in pixels, that still gets CLAHE (see crisp): 2048×2731, a 2K photo at 3:4. */
export const CLAHE_MAX_PIXELS = 2048 * 2731;
/** The crisp operations on an image (buffer) of W×H → a sharp pipeline (the caller picks the output). */
export async function crisp(input, W, H) {
  const { lo, hi } = await crispLevels(input);
  const k = 255 / Math.max(1, hi - lo);
  // One linear: the black/white point, then the gentle lift with deeper blacks (×1.06, −9).
  // THE LOCAL CONTRAST STOPS AT 2K (2 Dec 2026). Measured on real generated photos: with its window an eighth of
  // the image, CLAHE changes fewer and fewer pixels as the photo grows (at most 1 level at 1792 wide) and at
  // Gemini's 4K (3584×4800) it changes NONE — while taking over a minute on a fast machine and 8–9 minutes on the
  // function's two CPUs, so every Generate ran into the 9-minute limit at "Finishing the photo…". Past
  // CLAHE_MAX_PIXELS (its cost grows with the pixel count) it is left out: the same pixels, without the wait. At or under it, exactly as before.
  const img = W * H > CLAHE_MAX_PIXELS ? sharp(input) : sharp(input).clahe({ width: Math.max(32, Math.round(W / 8)), height: Math.max(32, Math.round(H / 8)), maxSlope: 2 });
  return img
    .linear(1.06 * k, -1.06 * k * lo - 9)
    .modulate({ saturation: 1.08 })
    .sharpen({ sigma: 0.9, m1: 0.5, m2: 1.4, x1: 2, y2: 8, y3: 16 });
}
/** crisp → PNG (the frame renderer's form). */
export const crispEnhance = async (input, W, H) => (await crisp(input, W, H)).png().toBuffer();

// A generated photo that has had crisp is marked in its EXIF (ImageDescription), so the frame does not apply it a
// second time to the same photo.
export const CRISP_MARK = "msa-crisp/1";
/** Whether these image bytes carry the crisp mark. Never throws. */
export async function isCrisp(input) {
  try { const m = await sharp(input).metadata(); return !!m.exif && m.exif.includes(Buffer.from(CRISP_MARK)); } catch { return false; }
}
/** The EXIF that marks a photo as crisp, for sharp's withExif. */
export const CRISP_EXIF = Object.freeze({ IFD0: { ImageDescription: CRISP_MARK } });

// ── THE PRODUCT'S LOWEST POINT, FROM ITS OUTLINE ─────────────────────────────────────────────────────────────────
/**
 * The product's box from a 0..255 mask ({ data, width, height }, 255 = product): the rows with a real run of product
 * (≥ 0.4% of the width, at least 3 px, at or above the threshold), ignoring specks. → { top, bottom, left, right }
 * in mask pixels, or null when nothing is product. Pure.
 */
export function productBox(mask, threshold = 128) {
  const { data, width: w, height: h } = mask;
  const minRun = Math.max(3, Math.round(w * 0.004));
  let top = -1, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) {
    let n = 0, l = -1, r = -1;
    for (let x = 0; x < w; x++) if (data[y * w + x] >= threshold) { n++; if (l < 0) l = x; r = x; }
    if (n >= minRun) { if (top < 0) top = y; bottom = y; if (l < left) left = l; if (r > right) right = r; }
  }
  if (bottom < 0) return null;
  // A thin part hanging from the product (a strap, a drawstring) still counts: rows below the last solid one are
  // followed down while they touch the row above (specks on their own are still ignored).
  for (let y = bottom + 1; y < h; y++) {
    let touch = false;
    for (let x = 0; x < w && !touch; x++) {
      if (data[y * w + x] < threshold) continue;
      for (let dx = -1; dx <= 1 && !touch; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && data[(y - 1) * w + xx] >= threshold) touch = true; }
    }
    if (!touch) break;
    bottom = y;
  }
  return { top, bottom, left, right };
}

/** A mask box scaled to a W×H image (its own fractions × W, H). Pure. */
export function boxToImage(box, mask, W, H) {
  const sx = W / mask.width, sy = H / mask.height;
  return { top: Math.floor(box.top * sy), bottom: Math.min(H - 1, Math.ceil((box.bottom + 1) * sy) - 1), left: Math.floor(box.left * sx), right: Math.min(W - 1, Math.ceil((box.right + 1) * sx) - 1) };
}

// ── THE LOCAL FIX: MORE BACKGROUND BELOW, NEVER ANOTHER GEMINI CALL ─────────────────────────────────────────────
const fastPng = (img) => img.png({ compressionLevel: 1 }).toBuffer();
/**
 * When the product's lowest point (box.bottom, px of the W×H image) is below the safe line, the photo is EXTENDED:
 * rows are added at the bottom made ONLY from background, the sides get the few columns needed to stay the same
 * shape, and the whole is scaled back to W×H uniformly. The product is never stretched, cropped or retouched — it
 * only gets a little smaller and sits a little higher.
 *  • Below: the background rows under the product, mirrored downward (the floor continues); when there are too few
 *    of them (the product reaches the bottom), the bottom row with the product's columns replaced by the background
 *    either side of it, repeated — product pixels are never copied. Past a short seam the added rows are softened
 *    and a little darker (a floor, not a copy — the frame's shade lies over them).
 *  • Sides: on the side(s) clear of the product (mirrored). A product filling the width is not extended (said).
 * → { buffer (PNG, W×H) | null, added, before, after, sides?, why? } (bottom before/after as fractions of the height).
 */
export async function extendForHeadroom(input, W, H, box, { line = safeBottomFor(W, H), margin = 0.005 } = {}) {
  const lowest = box.bottom + 1;
  // Fixed only when the product crosses the line itself; a fixed photo is then brought a hair above it (margin).
  if (lowest <= line * H) return { buffer: null, added: 0, before: lowest / H, after: lowest / H };
  const limit = (line - margin) * H;
  const Hn = Math.ceil((lowest * H) / limit);
  const E = Hn - H;
  const Wn = Math.round((Hn * W) / H);
  const extra = Wn - W, near = Math.ceil(0.01 * W);
  // Where the side columns can go without copying the product.
  const roomL = box.left - near, roomR = W - 1 - box.right - near;
  // The side columns: mirrored on the side(s) clear of the product; when the product comes close to both sides,
  // made from the wall ABOVE the product at each edge (background only), tiled down.
  const topBand = box.top - near;
  let sx, fromAbove = false;
  if (roomL >= Math.floor(extra / 2) && roomR >= extra - Math.floor(extra / 2)) sx = Math.floor(extra / 2);
  else if (roomR >= extra) sx = 0;
  else if (roomL >= extra) sx = extra;
  else if (topBand >= Math.max(8, Math.round(0.03 * H)) && extra <= W / 2) { sx = Math.floor(extra / 2); fromAbove = true; }
  else return { buffer: null, added: 0, before: lowest / H, after: lowest / H, why: "the product fills the width and the height — not extended here" };
  const sx2 = extra - sx;
  const src = sharp(input).removeAlpha();
  const bandTop = Math.min(H, lowest + Math.ceil(0.01 * H));
  const band = H - bandTop;
  let below;
  if (band >= Math.max(8, Math.round(0.02 * H))) {
    // Mirror the band downward, then the band again, … until E rows: the floor continues with no seam.
    const strip = await fastPng(src.clone().extract({ left: 0, top: bandTop, width: W, height: band }));
    const flipped = await fastPng(sharp(strip).flip());
    const tiles = [];
    for (let y = 0, i = 0; y < E; y += band, i++) tiles.push({ input: i % 2 === 0 ? flipped : strip, left: 0, top: y });
    const tall = await fastPng(sharp({ create: { width: W, height: Math.ceil(E / band) * band, channels: 3, background: "#000" } }).composite(tiles));
    below = await fastPng(sharp(tall).extract({ left: 0, top: 0, width: W, height: E }));
  } else {
    // The product reaches the bottom: the bottom row, its product columns replaced by the background either side.
    const { data: row } = await src.clone().extract({ left: 0, top: H - 1, width: W, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    const a = Math.max(0, box.left - near), b = Math.min(W - 1, box.right + near);
    const L = a > 0 ? a - 1 : null, R = b < W - 1 ? b + 1 : null;
    if (L == null && R == null) return { buffer: null, added: 0, before: lowest / H, after: lowest / H, why: "no background under or beside the product — not extended here" };
    for (let x = a; x <= b; x++) for (let c = 0; c < 3; c++) {
      const lv = L == null ? null : row[L * 3 + c], rv = R == null ? null : row[R * 3 + c];
      row[x * 3 + c] = lv == null ? rv : rv == null ? lv : Math.round(lv + ((rv - lv) * (x - a + 1)) / (b - a + 2));
    }
    below = await fastPng(sharp(row, { raw: { width: W, height: 1, channels: 3 } }).resize(W, E, { fit: "fill", kernel: "nearest" }));
  }
  // Soft past the seam: blurred and ~15% darker, feathered in over the first rows so the join cannot be seen.
  const soft = await fastPng(sharp(below).blur(Math.max(2, W / 150)).modulate({ brightness: 0.85 }).ensureAlpha());
  const fade = Math.max(1, Math.min(E, Math.round(0.04 * H)));
  const feather = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${E}"><defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${Math.min(1, fade / E).toFixed(4)}" stop-color="#fff" stop-opacity="1"/></linearGradient></defs><rect width="${W}" height="${E}" fill="url(#f)"/></svg>`);
  const softened = await fastPng(sharp(below).composite([{ input: await fastPng(sharp(soft).composite([{ input: feather, blend: "dest-in" }])), left: 0, top: 0 }]));
  const tall = await fastPng(sharp({ create: { width: W, height: Hn, channels: 3, background: "#000" } })
    .composite([{ input: await fastPng(src.clone()), left: 0, top: 0 }, { input: softened, left: 0, top: H }]));
  let wide = tall;
  if (extra > 0 && !fromAbove) wide = await fastPng(sharp(tall).extend({ left: sx, right: sx2, extendWith: "mirror" }));
  else if (extra > 0) {
    // Each side strip: that edge's columns of the wall above the product, mirrored outward and tiled down the
    // whole height (alternately flipped, so it has no seams), softened like the floor below.
    const strip = async (left, width) => {
      if (width <= 0) return null;
      const piece = await fastPng(sharp(tall).extract({ left, top: 0, width, height: topBand }).flop());
      const flipped = await fastPng(sharp(piece).flip());
      const tiles = [];
      for (let y = 0, i = 0; y < Hn; y += topBand, i++) tiles.push({ input: i % 2 === 0 ? piece : flipped, left: 0, top: y });
      const col = await fastPng(sharp({ create: { width, height: Math.ceil(Hn / topBand) * topBand, channels: 3, background: "#000" } }).composite(tiles));
      return fastPng(sharp(col).extract({ left: 0, top: 0, width, height: Hn }).blur(Math.max(2, W / 150)).modulate({ brightness: 0.85 }));
    };
    const [ls, rs] = await Promise.all([strip(0, sx), strip(W - sx2, sx2)]);
    wide = await fastPng(sharp({ create: { width: Wn, height: Hn, channels: 3, background: "#000" } })
      .composite([...(ls ? [{ input: ls, left: 0, top: 0 }] : []), { input: tall, left: sx, top: 0 }, ...(rs ? [{ input: rs, left: sx + W, top: 0 }] : [])]));
  }
  const buffer = await fastPng(sharp(wide).resize(W, H, { fit: "fill" }));
  return { buffer, added: E, before: lowest / H, after: (lowest * (H / Hn)) / H, sides: fromAbove ? "from the wall above" : sx && sx2 ? "both" : sx ? "left" : sx2 ? "right" : "none" };
}

// ── PRODUCT ONLY: THE STAND, PLINTH AND RAILS ARE NOT THE PRODUCT ────────────────────────────────────────────────
// A background-removal outline keeps everything in front of the wall — the plinth, the rails, the T-bar — so on its
// own it would put "the product's lowest point" at the foot of the stand. When the photo was made on a known
// background plate, the stand is IN the plate (Gemini redraws it closely), so the product is what is inside the
// outline AND visibly different from the plate. With no plate, the outline is trusted only when it ends above the
// bottom edge (an outline running into the bottom edge is a stand or the floor, and is not judged).
export const MASK_W = 384;
const morph = (d, w, h, r, grow) => {
  const a = new Uint8Array(w * h), b = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = grow ? 0 : 255;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) { const q = d[y * w + k]; v = grow ? (q > v ? q : v) : (q < v ? q : v); }
    a[y * w + x] = v;
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    let v = grow ? 0 : 255;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) { const q = a[k * w + x]; v = grow ? (q > v ? q : v) : (q < v ? q : v); }
    b[y * w + x] = v;
  }
  return b;
};
export const OUTLINE_TIMEOUT_MS = 45_000;
/**
 * With no plate: does the outline END in a stand — a solid slab clearly wider than the product above it (a plinth,
 * a stand's foot)? The bottom 6% of the outline's rows against the rows above. Pure.
 */
export function standAtBottom(mask, box) {
  const { data, width: w } = mask;
  const span = box.bottom - box.top + 1;
  const widthAt = (y) => { let l = -1, r = -1; for (let x = 0; x < w; x++) if (data[y * w + x] >= 128) { if (l < 0) l = x; r = x; } return l < 0 ? 0 : r - l + 1; };
  const foot = [], body = [];
  const cut = box.bottom - Math.max(2, Math.round(span * 0.06));
  for (let y = box.top; y <= box.bottom; y++) (y > cut ? foot : body).push(widthAt(y));
  if (!foot.length || body.length < 4) return false;
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  return med(foot) >= 0.4 * w && med(foot) >= 1.25 * med(body);
}

/**
 * The product's mask at MASK_W wide (the image's own shape): outline(png, w, h) → 0..255 mask (Uint8Array/Buffer,
 * w×h) or null; plate (optional): the background plate the photo was made on. → { data, width, height, from }.
 */
export async function productOnly(input, { outline, plate = null }) {
  const meta = await sharp(input).metadata();
  const w = MASK_W, h = Math.max(1, Math.round((MASK_W * meta.height) / meta.width));
  const small = await sharp(input).resize(w, h, { fit: "fill" }).removeAlpha().png().toBuffer();
  const m = await outline(small, w, h);
  if (!m) return null;
  if (!plate) return { data: m, width: w, height: h, from: "outline" };
  const px = (b) => sharp(b).resize(w, h, { fit: "fill" }).blur(1.5).removeAlpha().raw().toBuffer();
  const [g, p] = await Promise.all([px(small), px(plate)]);
  // Gemini redraws the plate closely but not exactly (a plinth drawn a little to one side, a little smaller): a pixel
  // is the plate's when the plate has that colour within 3% of the width of it. (Wider would also eat a white
  // shoe's own sole, which sits right on the white plinth: measured on real photos, 3% under-reads a white sole by
  // ~1.6% of the height at most — well inside the 6.6% between the line and the size row.)
  const R = Math.max(2, Math.round(w * 0.03));
  let d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (m[i] < 128) continue;
    let best = Infinity;
    for (let dy = -R; dy <= R && best > 60; dy += 2) for (let dx = -R; dx <= R && best > 60; dx += 2) {
      const yy = y + dy, xx = x + dx;
      if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
      const j = (yy * w + xx) * 3;
      const dd = Math.abs(g[i * 3] - p[j]) + Math.abs(g[i * 3 + 1] - p[j + 1]) + Math.abs(g[i * 3 + 2] - p[j + 2]);
      if (dd < best) best = dd;
    }
    d[i] = best > 60 ? 255 : 0;
  }
  d = morph(morph(d, w, h, 4, false), w, h, 4, true); // an opening: the thin edges of a slightly moved stand go
  // A product the plate cannot be told from (a dark garment on the dark wall) leaves almost nothing: not judged.
  let inOutline = 0, kept = 0;
  for (let i = 0; i < w * h; i++) { if (m[i] >= 128) inOutline++; if (d[i]) kept++; }
  if (inOutline && kept < 0.04 * inOutline) return { data: d, width: w, height: h, from: "outline-minus-plate", unsure: "the product could hardly be told from the plate" };
  return { data: d, width: w, height: h, from: "outline-minus-plate" };
}

/**
 * THE GENERATOR'S FINISH, after the photo is cut to its final shape: find the product (productOnly — or `placed`,
 * its box in fractions when code placed it), extend the
 * background when the product reaches into the safe area, then crisp — ONE JPEG at the same W×H, marked crisp.
 * The outline can never cost the photo: when it is missing or fails, the photo is only made crisp and the result
 * says the headroom was not checked, and why.
 * → { buffer (JPEG), width, height, headroom: { checked, line, bottom, fixed, added, after?, why?, from? }, crisp }
 */
export async function finishForFrame(input, { outline = null, plate = null, placed = null, quality = 92, log = () => {} } = {}) {
  const meta = await sharp(input).metadata();
  const W = meta.width, H = meta.height;
  if (!W || !H) throw new Error("the photo could not be read");
  const line = safeBottomFor(W, H);
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const headroom = { checked: false, line: r3(line), bottom: null, fixed: false, added: 0, version: FRAME_HEADROOM_VERSION };
  let base = input;
  if (placed && line < 1) {
    // Placed by code (a Concrete plate): where the product is, is known exactly — no outline needed.
    const box = { top: Math.floor(placed.top * H), bottom: Math.min(H - 1, Math.ceil(placed.bottom * H) - 1), left: Math.floor(placed.left * W), right: Math.min(W - 1, Math.ceil(placed.right * W) - 1) };
    Object.assign(headroom, { checked: true, from: "placed", bottom: r3((box.bottom + 1) / H) });
    const ext = await extendForHeadroom(input, W, H, box, { line });
    if (ext.buffer) {
      base = ext.buffer;
      Object.assign(headroom, { fixed: true, added: ext.added, after: r3(ext.after), sides: ext.sides });
      log(`frame headroom: the placed product reached ${(headroom.bottom * 100).toFixed(1)}% (safe line ${(line * 100).toFixed(1)}%) — background extended ${ext.added} rows`);
    } else if (ext.why) headroom.why = ext.why;
  } else if (!outline) headroom.why = "no outline model";
  else if (line >= 1) headroom.why = "this shape needs no headroom";
  else {
    try {
      // Bounded: a model that hangs never holds up the paid photo (it is then only made crisp).
      let timer;
      const m = await Promise.race([
        productOnly(input, { outline, plate }),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error("the outline took over 45 s")), OUTLINE_TIMEOUT_MS); }),
      ]).finally(() => clearTimeout(timer));
      const b = m ? productBox(m) : null;
      if (!m) headroom.why = "no outline";
      else if (m.unsure) { headroom.why = `${m.unsure} — not judged`; headroom.from = m.from; }
      else if (!b) { headroom.why = "no product in the outline"; headroom.from = m.from; }
      else if (!plate && b.bottom + 1 >= 0.98 * m.height) { headroom.why = "the outline runs into the bottom edge (a stand or the floor) — not judged"; headroom.from = m.from; }
      else if (!plate && standAtBottom(m, b)) { headroom.why = "the outline ends in a wide stand or plinth — not judged"; headroom.from = m.from; }
      else {
        const box = boxToImage(b, m, W, H);
        Object.assign(headroom, { checked: true, from: m.from, bottom: r3((box.bottom + 1) / H) });
        const ext = await extendForHeadroom(input, W, H, box, { line });
        if (ext.buffer) {
          base = ext.buffer;
          Object.assign(headroom, { fixed: true, added: ext.added, after: r3(ext.after), sides: ext.sides });
          log(`frame headroom: the product reached ${(headroom.bottom * 100).toFixed(1)}% (safe line ${(line * 100).toFixed(1)}%) — background extended ${ext.added} rows, now ${(ext.after * 100).toFixed(1)}%`);
        } else if (ext.why) { headroom.why = ext.why; log(`frame headroom: the product reached ${(headroom.bottom * 100).toFixed(1)}% — ${ext.why}`); }
      }
    } catch (e) { headroom.checked = false; headroom.why = `outline failed (${String(e?.message ?? e).slice(0, 80)})`; }
  }
  const buffer = await (await crisp(base, W, H)).withExif(CRISP_EXIF).jpeg({ quality, chromaSubsampling: "4:4:4" }).toBuffer();
  return { buffer, width: W, height: H, headroom, crisp: true };
}

/**
 * A garment's placement box fitted into the safe area (fractions of a w×h canvas): when its hem is below the safe
 * line, the whole layout is scaled down uniformly about the garment's top centre (the hanger stays where it is), so
 * the hem lands on the line. Footwear and any spec without a garment come back unchanged. Pure.
 */
export function fitSpecToHeadroom(spec, w, h) {
  if (!spec?.garment) return spec;
  const line = safeBottomFor(w, h);
  const g = spec.garment;
  if (!(g.hemY > line) || !(g.topY < line)) return spec;
  const k = (line - g.topY) / (g.hemY - g.topY);
  const cx = g.centreX ?? (g.left + g.right) / 2, ty = g.topY;
  const X = (x) => Math.round((cx + (x - cx) * k) * 1000) / 1000;
  const Y = (y) => (y <= ty ? y : Math.round((ty + (y - ty) * k) * 1000) / 1000);
  const rect = (b) => (b ? { ...b, left: X(b.left), right: X(b.right), top: Y(b.top), bottom: Y(b.bottom), ...(b.centreX !== undefined ? { centreX: X(b.centreX) } : {}) } : b);
  return {
    ...spec,
    garment: { ...g, left: X(g.left), right: X(g.right), hemY: Y(g.hemY), centreX: X(cx), ...(g.width !== undefined ? { width: Math.round(g.width * k * 1000) / 1000 } : {}), ...(g.centreY !== undefined ? { centreY: Y(g.centreY) } : {}) },
    ...(spec.box ? { box: rect(spec.box) } : {}),
    ...(spec.items ? { items: spec.items.map(rect) } : {}),
    headroom: { scaled: Math.round(k * 1000) / 1000, line: Math.round(line * 1000) / 1000 },
  };
}

/** A plate box (fractions) whose bottom is held at the safe line of a w×h plate, scaled about its top centre. Pure. */
export function fitBoxToHeadroom(box, w, h) {
  const line = safeBottomFor(w, h);
  if (!box || !(box.bottom > line) || !(box.top < line)) return box;
  const k = (line - box.top) / (box.bottom - box.top);
  const cx = box.centreX ?? (box.left + box.right) / 2;
  const X = (x) => cx + (x - cx) * k;
  return { ...box, left: X(box.left), right: X(box.right), bottom: line, ...(box.centreX !== undefined ? { centreX: cx } : {}) };
}
