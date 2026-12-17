// ── CONCRETE: THE FIXED BACKGROUND PLATES (Junid, 30 Nov 2026) ───────────────
// "The background is never touched or regenerated. Only the product changes."
//
// Two fixed plates, made ONCE from Junid's Concrete reference photos with the garment removed (one Gemini call
// each, on the House Style page, approved by Junid there):
//   PLATE-SINGLE — the single vertical post with one wooden hanger (from the pink pants photo): one-piece items;
//   PLATE-SET    — the T-bar with two wooden hangers (from the black tracksuit photo): two-piece sets, the top on
//                  the left hanger and the bottom on the right.
//
// A Concrete photo is then ONE Gemini call that only steams / cleans the garment onto plain white (the live
// garment steam prompt, GARMENT_STEAM, word for word — nothing added to it but where to put the garment), and
// CODE does the rest: cuts the garment out, scales it UNIFORMLY (never stretched — its width:length ratio is
// kept), hangs it from the plate's hanger at the place the reference garment hung, adds a soft shadow. Every
// background pixel is the approved plate's own pixel (only the soft shadow next to the garment darkens it).
//
// No automatic check, no retry: Junid approves every photo himself, exactly as for Marathon photos.
import sharp from "sharp";
import { GARMENT_STEAM } from "../../lib/style-kit-catalogue.mjs";
import { STUDIO_GREY, SPLIT_TEXT } from "./split-prompts.mjs";
import { BASELINE_TEXT } from "./baseline-prompts.mjs";
import photoPrompt from "../../lib/photo-prompt.cjs";
const { CONDITION_CLAUSE } = photoPrompt;
import { kindFor, UNKNOWN_FRAMING, inputOf } from "./compose.mjs";
import { cutOut, greyMatte } from "./cutout.mjs";
import { composeOnPlate, trimPng } from "./place.mjs";
import { imagePart, textPart } from "./gemini-stream.mjs";
import { cutProblem } from "./split.mjs";
import { sourceFor, refuseEcho, withRetries, originalUrlOf, StudioRefusal } from "./studio.mjs";
import sourcePhoto from "../sourcePhoto.cjs";
import { CRISP_PROMPT_LINE, CRISP_EXIF, crisp, fitBoxToHeadroom, safeBottomFor } from "../../lib/frame-headroom.mjs";
import { GLOVE_PROMPT_LINE } from "../../lib/glove-rule.mjs";

export const STYLES = Object.freeze(["marathon", "concrete"]);
/** "concrete" or "marathon" (anything else, or nothing, is Marathon — the house style as it is now). Pure. */
export const styleOf = (s) => (s === "concrete" ? "concrete" : "marathon");

export const CONFIG_PATH = "config/concrete_plates";
export const PLATE_STORAGE = "products/concrete-plates";
export const CONCRETE_VERSION = "concrete-plate-2026-11-30.1";
export const PLATE_PROMPT_VERSION = "concrete-plate-make-2026-11-30.1";

export const PLATES = Object.freeze({
  single: { label: "PLATE-SINGLE", what: "the single vertical post with one wooden hanger", pieces: 1, from: "the pink pants photo", groups: ["clothing"] },
  set: { label: "PLATE-SET", what: "the T-bar with two wooden hangers", pieces: 2, from: "the black tracksuit photo", groups: ["clothing"] },
  // PLATE-BAG (Junid, 30 Nov 2026): the bag stands centred on a raw concrete cube plinth in front of the same grey
  // concrete wall. Caps, beanies and every other accessory stand on it too until their own plate exists.
  bag: { label: "PLATE-BAG", what: "the raw concrete cube plinth in front of the grey concrete wall", pieces: 1, from: "the bag on the plinth photo", stand: true, groups: ["bags", "caps", "accessories"] },
  // A future own plate for a group is one more entry here, e.g.
  //   caps: { label: "PLATE-CAPS", …, pieces: 1, stand: true, groups: ["caps"] }
  // and the products of that group use it as soon as it is approved (plateCandidates), else PLATE-BAG.
});
export const PLATE_KEYS = Object.freeze(Object.keys(PLATES));
/** The plate for a framing kind: a two-piece set → "set", everything else → "single". Pure. */
export const plateFor = (kind) => (kind === "twopiece" ? "set" : "single");

// ── WHICH PLATE A PRODUCT STANDS ON ─────────────────────────────────────────
// The app's accessory category keys (src/utils/productTaxonomy.js; visors, wallets and "accessories" kept for the
// records that carry them) → the House Styles group whose plate they would have of their own.
export const STANDING_GROUP = Object.freeze({
  bags: "bags",
  "caps-beanies": "caps", "fitted-caps": "caps", visors: "caps",
  sunglasses: "accessories", belts: "accessories", wallets: "accessories", perfumes: "accessories", watches: "accessories",
  "chains-bracelets": "accessories", gloves: "accessories", accessories: "accessories",
});
export const STANDING_KEYS = Object.freeze(Object.keys(STANDING_GROUP));
// The plate a group would use of its own (only bags' exists today), else PLATE-BAG.
const OWN_PLATE = Object.freeze({ bags: "bag", caps: "caps", accessories: "accessories" });

/**
 * The Concrete plate for a product: "single" | "set" | "bag", or a refusal { refused: "footwear" | "unknown" | "none",
 * message } (nothing is generated). Clothing as before; accessories stand on PLATE-BAG. Pure.
 */
export function concretePlateFor(product) {
  const key = String(product?.categoryKey || "").trim();
  if (key && STANDING_GROUP[key]) return "bag";
  const kind = kindFor(product || {});
  if (kind === "single") return "single";
  if (kind === "twopiece") return "set";
  if (kind === UNKNOWN_FRAMING) return { refused: "unknown", message: "set this product's category first — Concrete needs to know if it is one piece or a set" };
  if (kind === "footwear") return { refused: "footwear", message: "Concrete has no footwear plate — choose Marathon for this product" };
  return { refused: "none", message: "this category has no Concrete plate (clothing, bags, caps and accessories only) — choose Marathon for this product" };
}
/** The House Styles group of a standing product ("bags" | "caps" | "accessories"), or null. Pure. */
export const standingGroupFor = (product) => STANDING_GROUP[String(product?.categoryKey || "").trim()] || null;
/**
 * The plates to try, in order, for a product routed to `which`: a standing product's own group plate first (when
 * that plate exists in PLATES), then PLATE-BAG. Clothing: just its plate. Pure.
 */
export function plateCandidates(which, product) {
  if (which !== "bag") return [which];
  const own = OWN_PLATE[standingGroupFor(product)];
  return own && own !== "bag" && PLATES[own] ? [own, "bag"] : ["bag"];
}

// ── MAKING A PLATE (one Gemini call, once) ───────────────────────────────────
export function platePrompt(which) {
  const p = PLATES[which];
  if (p.stand) {
    return [
      `This is a photograph of a bag (a product) standing on a display plinth: ${p.what}. Make the SAME photograph with the bag removed — the empty plinth.`,
      `Remove the bag completely, with its straps, handles, tag, label and anything else that belongs to it, and its shadow on the plinth. Keep the plinth exactly as it is: the same position, size, angle, edges, colour and concrete texture, its top empty and flat.`,
      `Where the bag was, continue the empty plinth top and the concrete wall behind it naturally — the same texture, light and shadows as around it.`,
      `Change nothing else: the same camera position, framing, crop, perspective, lighting, colours and grain. Nothing new: no new objects, no people, no text, no border.`,
    ].join(" ");
  }
  const hangers = which === "set" ? "both wooden hangers" : "the wooden hanger";
  return [
    `This is a photograph of clothing hanging on a display stand: ${p.what}. Make the SAME photograph with the clothing removed — the empty stand.`,
    `Remove every garment completely (and any tag, label or clip that belongs to the garment). Keep the stand and ${hangers} exactly as they are: the same position, size, angle, colour, wood grain and metal, ${which === "set" ? "each hanger hanging empty from its end of the T-bar" : "the hanger hanging empty from the post"}, its whole bar and hook visible.`,
    `Where the clothing was, continue the wall, the floor and the stand naturally — the same texture, light and shadows as around it.`,
    `Change nothing else: the same camera position, framing, crop, perspective, lighting, colours and grain. No new objects, no people, no text, no border.`,
  ].join(" ");
}

/** The reference's frame, as a Gemini aspect ratio. Pure. */
export function plateAspect(width, height, closest) { return closest(width, height); }

/** Gemini's empty-stand photo cropped (centred, never stretched) to the reference photo's exact shape, as PNG. */
export async function plateFromModel(genBuf, ref) {
  const m = await sharp(genBuf).metadata();
  const r = ref.width / ref.height;
  let w = m.width, h = Math.round(m.width / r);
  if (h > m.height) { h = m.height; w = Math.round(m.height * r); }
  const buffer = await sharp(genBuf).resize(w, h, { fit: "cover", position: "centre" }).png().toBuffer();
  return { buffer, width: w, height: h };
}

/** Where garments hang when the reference cannot be measured (fractions of the plate). Pure. */
export function defaultSpec(which) {
  if (which === "set") {
    return {
      items: [
        { left: 0.08, right: 0.48, top: 0.16, bottom: 0.9, centreX: 0.28 },
        { left: 0.52, right: 0.92, top: 0.16, bottom: 0.9, centreX: 0.72 },
      ],
    };
  }
  // The bag photo (1189×1323): the bag centred above the plinth, whose top is at about 69% of the height.
  if (which === "bag") return { box: { left: 0.27, right: 0.73, top: 0.33, bottom: 0.69 } };
  return { box: { left: 0.24, right: 0.76, top: 0.14, bottom: 0.9 } };
}

/**
 * WHERE THE GARMENT HUNG: the reference photo and its plate are the same photograph with and without the clothing,
 * so the clothing is where they differ. → { spec, source: "measured" | "default", boxes } (fractions of the plate).
 * The garment box's TOP is where the reference garment met its hanger: a new garment is hung from there.
 * PLATE-BAG: the box is where the bag stood, and its BOTTOM is the plinth top — a new product stands there.
 */
export async function measureSpec(refBuf, plate, which, { W = 192 } = {}) {
  const H = Math.max(8, Math.round((W * plate.height) / plate.width));
  const grab = (b) => sharp(b).rotate().resize(W, H, { fit: "cover", position: "centre" }).blur(1.2).removeAlpha().raw().toBuffer();
  let a, b;
  try { [a, b] = await Promise.all([grab(refBuf), grab(plate.buffer)]); } catch { return { spec: defaultSpec(which), source: "default", boxes: [] }; }
  const N = W * H, diff = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const d = Math.abs(a[i * 3] - b[i * 3]) + Math.abs(a[i * 3 + 1] - b[i * 3 + 1]) + Math.abs(a[i * 3 + 2] - b[i * 3 + 2]);
    diff[i] = d > 60 ? 1 : 0;
  }
  // Close small gaps (a print, a dark seam that matched the wall): one dilation, then the connected regions.
  const dil = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let on = 0;
    for (let dy = -2; dy <= 2 && !on; dy++) for (let dx = -2; dx <= 2 && !on; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < H && xx >= 0 && xx < W && diff[yy * W + xx]) on = 1;
    }
    dil[y * W + x] = on;
  }
  const label = new Int32Array(N), comps = [];
  for (let s = 0; s < N; s++) {
    if (!dil[s] || label[s]) continue;
    const id = comps.length + 1, st = [s]; label[s] = id;
    let l = W, r = -1, t = H, btm = -1, area = 0;
    while (st.length) {
      const i = st.pop(), x = i % W, y = (i - x) / W; area++;
      if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > btm) btm = y;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && dil[j] && !label[j]) { label[j] = id; st.push(j); }
    }
    comps.push({ l, r, t, b: btm, area });
  }
  const n = PLATES[which].pieces;
  const big = comps.filter((c) => c.area >= 0.02 * N).sort((p, q) => q.area - p.area).slice(0, n).sort((p, q) => p.l - q.l);
  const fr = (c) => ({ left: c.l / W, right: (c.r + 1) / W, top: c.t / H, bottom: (c.b + 1) / H });
  const boxes = big.map(fr);
  const sane = PLATES[which].stand
    // A standing product: a real size, above the bottom of the frame (the plinth is below it), not the whole frame.
    ? (bx) => bx.right - bx.left >= 0.1 && bx.bottom - bx.top >= 0.1 && bx.right - bx.left <= 0.9 && bx.bottom - bx.top <= 0.85 && bx.bottom <= 0.95 && bx.bottom >= 0.3
    : (bx) => bx.right - bx.left >= 0.12 && bx.bottom - bx.top >= 0.25 && bx.right - bx.left <= 0.95;
  if (boxes.length !== n || !boxes.every(sane)) return { spec: defaultSpec(which), source: "default", boxes };
  const r3 = (x) => Math.round(x * 1000) / 1000;
  if (which === "set") {
    return { spec: { items: boxes.map((bx) => ({ left: r3(bx.left), right: r3(bx.right), top: r3(bx.top), bottom: r3(bx.bottom), centreX: r3((bx.left + bx.right) / 2) })) }, source: "measured", boxes };
  }
  const bx = boxes[0];
  return { spec: { box: { left: r3(bx.left), right: r3(bx.right), top: r3(bx.top), bottom: r3(bx.bottom) } }, source: "measured", boxes };
}

// ── A CONCRETE PHOTO ─────────────────────────────────────────────────────────
// What the garment comes back on. The steam prompt itself is GARMENT_STEAM, unchanged; this only says where.
export const WHITE_PRESENTATION = Object.freeze({
  single: "3. Presentation: the garment alone, front facing, full length and centred, on a plain pure white (#FFFFFF) background with white space all round it. Nothing else in the picture: no hanger, hook, clip, stand, mannequin, person, wall, floor, props or text.",
  set: "3. Presentation: the two pieces of the set side by side on a plain pure white (#FFFFFF) background — the TOP on the LEFT and the BOTTOM on the RIGHT, both front facing and full length, at the same scale, with clear white space between them and all round (they never touch or overlap). Nothing else in the picture: no hanger, hook, clip, stand, mannequin, person, wall, floor, props or text.",
});
export const WHITE_RESULT = "4. Result: the exact same physical product after professional steaming, photorealistic.";
export const CONCRETE_PHOTO_LABEL = "GARMENT PHOTO — the real garment, CREASED FROM HANDLING: take its design, colour, fit, proportions and details from it, NEVER its wrinkles, folds or creases:";

// A product that STANDS (PLATE-BAG: bags, caps, beanies, accessories): cleaned onto white, in the garment prompt's style.
// Built on the Marathon split method's proven product-only wording (split-prompts.mjs: plain light-grey studio
// background, ENHANCE's tack-sharp studio brief, the locked NEVER CHANGE and the condition clause). Live test
// 30 Nov 2026: a "clean onto white" brief returned the bag blurred, with the shop's mesh wall ghosted behind it;
// this wording returned it sharp on clean grey, which code cuts out exactly as the garment's white.
export const PRODUCT_CLEAN = [
  "Make ONE professional studio product photograph of the real product from the PRODUCT PHOTO, alone on a",
  `${STUDIO_GREY}: standing upright on its base as it would on a shelf, front facing, the whole product visible (a bag with its base level and its handles or strap up, resting naturally; never hanging).`,
  "One product only. Never mirror or flip it: every logo and letter reads exactly as in the photo.",
  "Nothing else in the picture: no hook, hanger, stand, wall, rail, mesh, shelf, floor, props, hands or other objects.",
].join(" ");
export const PRODUCT_PHOTO_LABEL = "PRODUCT PHOTO — the real product:";

/** The one prompt: the live steam prompt word for word, then where the garment goes (a standing product: PRODUCT_CLEAN). Pure. */
export function concretePrompt(which, productName = "") {
  if (PLATES[which]?.stand) return [PRODUCT_CLEAN, productName ? `This product is: ${String(productName).slice(0, 160)}.` : "", SPLIT_TEXT.ENHANCE, BASELINE_TEXT.NEVER_CHANGE, CONDITION_CLAUSE].filter(Boolean).join("\n\n");
  return [GARMENT_STEAM, WHITE_PRESENTATION[which], productName ? `The product is: ${productName}.` : "", WHITE_RESULT].filter(Boolean).join("\n\n");
}
export const ASPECT = Object.freeze({ single: "3:4", set: "4:3", bag: "1:1" });
const aspectOf = (which) => ASPECT[which] || (PLATES[which]?.stand ? "1:1" : "3:4");

/**
 * Plate spec → the shape composeOnPlate places by (single: box; set: two item boxes). Pure.
 * FRAME HEADROOM (Junid, 1 Dec 2026): with the plate's size (w×h), every HANGING box is held above the WhatsApp
 * frame's safe line (frame-headroom.mjs), scaled about its top centre — the garment hangs from the same hanger and
 * only gets smaller, never stretched. A standing product's box is not moved (its bottom is the plinth top).
 */
export function composeSpec(which, spec, w = 0, h = 0) {
  const hang = w > 0 && h > 0 && !PLATES[which]?.stand;
  const fit = (b) => (hang ? fitBoxToHeadroom(b, w, h) : b);
  if (which !== "set") return { box: fit(spec.box) };
  // (The set's overall box — the two hang boxes together — is what composeOnPlate logs the placement against.)
  const it = spec.items.map(fit);
  return { items: it, box: { left: Math.min(it[0].left, it[1].left), right: Math.max(it[0].right, it[1].right), top: Math.min(it[0].top, it[1].top), bottom: Math.max(it[0].bottom, it[1].bottom) } };
}

/**
 * One Concrete photo for one product.
 * deps: { fetchBytes, cutout? (the background-removal matte: buf → { png }), image(model, parts, imageConfig, opts),
 *         upload(path, buf, mime) → { path, url }, now(), generation, loadConcretePlate(which) →
 *         { buffer, width, height, spec, version, url } | null, log? }
 * → the same shape generateOne returns (kind single | twopiece), with style "concrete".
 */
export async function concreteGenerate({ item, product, genId, deps, emit = () => {} }) {
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  const prod = product || { categoryKey: item.categoryKey };
  const route = concretePlateFor(prod);
  if (typeof route !== "string") throw new StudioRefusal(route.message);
  const stand = route === "bag";
  const kind = stand ? "standing" : kindFor(prod);
  if (!deps.loadConcretePlate) throw new StudioRefusal("the Concrete plates are not installed");
  // A standing product: its own group's plate when one is approved, else PLATE-BAG.
  let which = route, plate = null;
  for (const w of plateCandidates(route, prod)) { plate = await deps.loadConcretePlate(w); if (plate?.buffer) { which = w; break; } }
  if (!plate?.buffer) throw new StudioRefusal(`Concrete's ${PLATES[route].label} is not approved yet — make and approve it on House Styles (#house-styles/concrete${stand ? ", Bags" : ""})`);
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  const { generation } = deps;
  const model = generation.imageModel;

  say({ type: "status", text: "Reading the original photo… (Concrete)" });
  // The garment as its cut-out on plain white, as the Marathon garment path sends it; the staff photo if none.
  // A garment goes as its cut-out on white (as the Marathon garment path sends it); a standing product as the staff
  // photo itself (live test 30 Nov: the matte of a bag on the mesh wall made Gemini return a blur).
  const src = await sourceFor({ deps, originalUrl, input: "photo", say, preferCutout: !stand });
  const promptText = concretePrompt(which, product?.name || item.name || "");
  // The crisp line (Junid, 1 Dec 2026) as its own text — the steam prompt above stays word for word. (No headroom
  // line: code places the product on the plate, held above the frame's safe line by composeSpec.)
  const parts = [textPart(promptText), textPart(CRISP_PROMPT_LINE), textPart(GLOVE_PROMPT_LINE), textPart(stand ? PRODUCT_PHOTO_LABEL : CONCRETE_PHOTO_LABEL), imagePart(src.orig)];
  const imageConfig = { aspectRatio: aspectOf(which), imageSize: generation.imageSize };
  const inputs = [await inputOf("source", src.orig, { url: originalUrl }), await inputOf("plate", plate.buffer, { url: plate.url || null })];

  say({ type: "status", text: stand ? "Gemini is cleaning the product…" : "Gemini is steaming the garment…" });
  const gen = await deps.image(model, parts, imageConfig, { onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  // The staff photo handed back is never a photo (the cut-out on white is close to a good answer by design, so
  // only the staff photo is compared).
  await refuseEcho({ out: gen.buffer, raw: src.raw, sent: null, plate: null, usage: gen.usage });

  // ── THE PHOTO IS PAID FOR: a failure below is marked `paid` for the caller. Gemini's white photo is never
  // stored as the product photo — a Concrete photo is the plate with the garment on it, or nothing.
  say({ type: "status", text: stand ? "Standing it on the Concrete plinth…" : "Hanging it on the Concrete plate…" });
  let generated, composed, white = null, headroom = null;
  try {
    const gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    const pieces = PLATES[which].pieces;
    // Gemini's photo is on plain white: the white is flooded away from the edges at FULL resolution first. When
    // that finds no clean garment (a white garment on the white), the background-removal matte's own cut-out is
    // used instead (it is cropped and at most 2048 px, so it is split into pieces as it is — never stretched back
    // over the frame).
    // A standing product (a bag): enclosed gaps in the background's own colour range go too (its handle loop).
    let cut = await cutOut(gen.buffer, { pieces, matte: stand ? (b) => greyMatte(b, { range: true }) : greyMatte }).catch(() => null);
    if ((!cut || cutProblem(cut) || cut.pieces.length < pieces) && deps.cutout) {
      try {
        const m = await deps.cutout(gen.buffer);
        if (m?.png) {
          const flat = await sharp(m.png).flatten({ background: "#ffffff" }).png().toBuffer();
          const alt = await cutOut(flat, { pieces, matte: async () => m.png });
          // (Cropped to the garment, so it covers most of its own frame: only "nothing found" is a problem here.)
          if (alt.pieces.length >= pieces && alt.coverage >= 0.04) cut = { ...alt, method: "matte" };
        }
      } catch { /* the flood's answer stands */ }
    }
    const what = stand ? "the cleaned product" : "the steamed garment";
    if (!cut) throw new Error(`${what} could not be cut out — the cut-out failed`);
    const why = (cut.method !== "matte" && cutProblem(cut)) || (cut.pieces.length < pieces ? "the top and the bottom came back touching, so they could not be hung apart" : null);
    if (why) throw new Error(`${what} could not be cut out — ${why}`);
    // Left to right = top, bottom (the prompt's order); each cropped to its solid outline.
    const ordered = [...cut.pieces].sort((p, q) => p.left - q.left);
    const pngs = await Promise.all(ordered.map(trimPng));
    const pm = await sharp(plate.buffer).metadata();
    composed = await composeOnPlate({
      kind: stand ? "standing" : which === "set" ? "twopiece" : "single", plate: { buffer: plate.buffer }, spec: composeSpec(which, plate.spec, pm.width, pm.height),
      parts: which === "set" ? { pieces: pngs } : stand ? { product: pngs[0] } : { garment: pngs[0] }, lossless: true,
    });
    // FRAME HEADROOM (1 Dec 2026): where code put the product is known exactly. A hanging garment is held above the
    // safe line by composeSpec. The plate is never resampled or extended (30 Nov: every background pixel is the
    // plate's own): a standing product whose plinth top is below the line is recorded and left to the frame.
    const line = safeBottomFor(pm.width, pm.height), pb = composed.productBox;
    headroom = { checked: !!pb, from: "placed", line: Math.round(line * 1000) / 1000, bottom: pb ? pb.bottom : null, fixed: false, added: 0 };
    if (pb && pb.bottom > line) { headroom.why = "the product stands below the line on this plate — the plate is never extended; the frame makes room"; deps.log?.(`frame headroom: ${headroom.why} (${(pb.bottom * 100).toFixed(1)}%)`); }
    // CRISP (1 Dec 2026), on the product only: the shared enhancement is computed on the whole photo, and kept only
    // where the photo differs from the plate (the garment and its soft shadow) — the plate's own pixels stay its own.
    let finalPng = composed.buffer;
    try {
      const [c, p0, k] = await Promise.all([
        sharp(composed.buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true }),
        sharp(plate.buffer).removeAlpha().raw().toBuffer(),
        (await crisp(composed.buffer, pm.width, pm.height)).removeAlpha().raw().toBuffer(),
      ]);
      const out = Buffer.from(c.data);
      if (p0.length === out.length && k.length === out.length) {
        for (let i = 0; i < out.length; i += 3) {
          if (Math.abs(out[i] - p0[i]) + Math.abs(out[i + 1] - p0[i + 1]) + Math.abs(out[i + 2] - p0[i + 2]) > 6) { out[i] = k[i]; out[i + 1] = k[i + 1]; out[i + 2] = k[i + 2]; }
        }
        finalPng = await sharp(out, { raw: { width: c.info.width, height: c.info.height, channels: 3 } }).png({ compressionLevel: 1 }).toBuffer();
        headroom.crisp = "product";
      }
    } catch (e) { headroom.crisp = `skipped (${String(e?.message ?? e).slice(0, 60)})`; }
    composed = { ...composed, buffer: await sharp(finalPng).withExif(CRISP_EXIF).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer() };
    const stamp = deps.now();
    // Gemini's own steamed garment (cleaned product) on white is kept beside it (a thumbnail for the record), never as the photo.
    try { white = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}-steamed-white.jpg`, gen.buffer, gen.mime || "image/png")); } catch { white = null; }
    generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.jpg`, composed.buffer, "image/jpeg"));
  } catch (e) {
    e.paid = true;
    e.concrete = true; // the card says what went wrong in these words (a cut-out that failed, not "could not be stored")
    e.usage = gen.usage || null;
    if (!e.studioRefusal && !/could not be cut out/.test(e.message)) e.message = `the Concrete photo could not be finished — ${e.message}`;
    throw e;
  }
  return {
    generated, kind, style: "concrete", plate: which, plateVersion: plate.version || null, plateFile: `${PLATES[which].label} ${plate.version || ""}`.trim(),
    method: "full", provider: "gemini", model, input: src.cutout ? "cutout" : "photo",
    ...(white ? { uncorrected: { url: white.url, path: white.path || null } } : {}),
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: CONCRETE_VERSION, layersUsed: [], box: null, draftFiles: [], usage: gen.usage || null, measurements: null,
    placed: composed.placed, ...(headroom ? { frameHeadroom: headroom } : {}),
    trace: {
      promptText, framingText: `${CRISP_PROMPT_LINE} ${GLOVE_PROMPT_LINE}`, inputs, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null,
      thoughts: gen.thoughts ?? null, concrete: { plate: which, plateVersion: plate.version || null, placed: composed.placed, specSource: plate.specSource || null },
    },
  };
}

// ── IO: the approved plate, from /config/concrete_plates/{which}/approved ────
const plateCache = new Map();
/** The APPROVED plate for `which`, or null. Cached per version. db: admin.database(); bucket: the app's bucket. */
export async function loadApprovedPlate(db, bucket, which) {
  if (!PLATES[which]) return null;
  const rec = (await db.ref(`${CONFIG_PATH}/${which}/approved`).once("value")).val();
  if (!rec?.path || !rec?.spec) return null;
  const key = `${which}:${rec.version || rec.path}`;
  if (!plateCache.has(key)) {
    plateCache.set(key, (async () => {
      const [buffer] = await bucket.file(rec.path).download();
      const m = await sharp(buffer).metadata();
      return { buffer, width: m.width, height: m.height, spec: rec.spec, specSource: rec.specSource || null, version: rec.version || null, url: rec.url || null };
    })().catch((e) => { plateCache.delete(key); throw e; }));
  }
  return plateCache.get(key);
}
