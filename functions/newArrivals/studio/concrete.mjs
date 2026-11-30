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
import { kindFor, UNKNOWN_FRAMING, inputOf } from "./compose.mjs";
import { cutOut, greyMatte } from "./cutout.mjs";
import { composeOnPlate, trimPng } from "./place.mjs";
import { imagePart, textPart } from "./gemini-stream.mjs";
import { cutProblem } from "./split.mjs";
import { sourceFor, refuseEcho, withRetries, originalUrlOf, StudioRefusal } from "./studio.mjs";
import sourcePhoto from "../sourcePhoto.cjs";

export const STYLES = Object.freeze(["marathon", "concrete"]);
/** "concrete" or "marathon" (anything else, or nothing, is Marathon — the house style as it is now). Pure. */
export const styleOf = (s) => (s === "concrete" ? "concrete" : "marathon");

export const CONFIG_PATH = "config/concrete_plates";
export const PLATE_STORAGE = "products/concrete-plates";
export const CONCRETE_VERSION = "concrete-plate-2026-11-30.1";
export const PLATE_PROMPT_VERSION = "concrete-plate-make-2026-11-30.1";

export const PLATES = Object.freeze({
  single: { label: "PLATE-SINGLE", what: "the single vertical post with one wooden hanger", pieces: 1, from: "the pink pants photo" },
  set: { label: "PLATE-SET", what: "the T-bar with two wooden hangers", pieces: 2, from: "the black tracksuit photo" },
});
export const PLATE_KEYS = Object.freeze(Object.keys(PLATES));
/** The plate for a framing kind: a two-piece set → "set", everything else → "single". Pure. */
export const plateFor = (kind) => (kind === "twopiece" ? "set" : "single");

// ── MAKING A PLATE (one Gemini call, once) ───────────────────────────────────
export function platePrompt(which) {
  const p = PLATES[which];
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
  return { box: { left: 0.24, right: 0.76, top: 0.14, bottom: 0.9 } };
}

/**
 * WHERE THE GARMENT HUNG: the reference photo and its plate are the same photograph with and without the clothing,
 * so the clothing is where they differ. → { spec, source: "measured" | "default", boxes } (fractions of the plate).
 * The garment box's TOP is where the reference garment met its hanger: a new garment is hung from there.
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
  const sane = (bx) => bx.right - bx.left >= 0.12 && bx.bottom - bx.top >= 0.25 && bx.right - bx.left <= 0.95;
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

/** The one prompt: the live steam prompt word for word, then where the garment goes. Pure. */
export function concretePrompt(which, productName = "") {
  return [GARMENT_STEAM, WHITE_PRESENTATION[which], productName ? `The product is: ${productName}.` : "", WHITE_RESULT].filter(Boolean).join("\n\n");
}
export const ASPECT = Object.freeze({ single: "3:4", set: "4:3" });

/** Plate spec → the shape composeOnPlate places by (single: box; set: two item boxes). Pure. */
export function composeSpec(which, spec) {
  if (which !== "set") return { box: spec.box };
  // (The set's overall box — the two hang boxes together — is what composeOnPlate logs the placement against.)
  const it = spec.items;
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
  const kind = kindFor(product || { categoryKey: item.categoryKey });
  // A garment with no category cannot be told a set from a single item — a set hung as one piece would merge.
  if (kind === UNKNOWN_FRAMING) throw new StudioRefusal("set this product's category first — Concrete needs to know if it is one piece or a set");
  if (kind === "footwear") throw new StudioRefusal("Concrete has clothing plates only — choose Marathon for this product");
  if (kind !== "single" && kind !== "twopiece") throw new StudioRefusal("this category has no Concrete plate (one-piece clothing and sets only) — choose Marathon for this product");
  const which = plateFor(kind);
  if (!deps.loadConcretePlate) throw new StudioRefusal("the Concrete plates are not installed");
  const plate = await deps.loadConcretePlate(which);
  if (!plate?.buffer) throw new StudioRefusal(`Concrete's ${PLATES[which].label} is not approved yet — make and approve it on House Style (Shopify → Concrete → House Style)`);
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  const { generation } = deps;
  const model = generation.imageModel;

  say({ type: "status", text: "Reading the original photo… (Concrete)" });
  // The garment as its cut-out on plain white, as the Marathon garment path sends it; the staff photo if none.
  const src = await sourceFor({ deps, originalUrl, input: "photo", say, preferCutout: true });
  const promptText = concretePrompt(which, product?.name || item.name || "");
  const parts = [textPart(promptText), textPart(CONCRETE_PHOTO_LABEL), imagePart(src.orig)];
  const imageConfig = { aspectRatio: ASPECT[which], imageSize: generation.imageSize };
  const inputs = [await inputOf("source", src.orig, { url: originalUrl }), await inputOf("plate", plate.buffer, { url: plate.url || null })];

  say({ type: "status", text: "Gemini is steaming the garment…" });
  const gen = await deps.image(model, parts, imageConfig, { onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  // The staff photo handed back is never a photo (the cut-out on white is close to a good answer by design, so
  // only the staff photo is compared).
  await refuseEcho({ out: gen.buffer, raw: src.raw, sent: null, plate: null, usage: gen.usage });

  // ── THE PHOTO IS PAID FOR: a failure below is marked `paid` for the caller. Gemini's white photo is never
  // stored as the product photo — a Concrete photo is the plate with the garment on it, or nothing.
  say({ type: "status", text: "Hanging it on the Concrete plate…" });
  let generated, composed, white = null;
  try {
    const gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    const pieces = PLATES[which].pieces;
    // Gemini's photo is on plain white: the white is flooded away from the edges at FULL resolution first. When
    // that finds no clean garment (a white garment on the white), the background-removal matte's own cut-out is
    // used instead (it is cropped and at most 2048 px, so it is split into pieces as it is — never stretched back
    // over the frame).
    let cut = await cutOut(gen.buffer, { pieces, matte: greyMatte }).catch(() => null);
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
    if (!cut) throw new Error("the steamed garment could not be cut out — the cut-out failed");
    const why = (cut.method !== "matte" && cutProblem(cut)) || (cut.pieces.length < pieces ? "the top and the bottom came back touching, so they could not be hung apart" : null);
    if (why) throw new Error(`the steamed garment could not be cut out — ${why}`);
    // Left to right = top, bottom (the prompt's order); each cropped to its solid outline.
    const ordered = [...cut.pieces].sort((p, q) => p.left - q.left);
    const pngs = await Promise.all(ordered.map(trimPng));
    composed = await composeOnPlate({
      kind: which === "set" ? "twopiece" : "single", plate: { buffer: plate.buffer }, spec: composeSpec(which, plate.spec),
      parts: which === "set" ? { pieces: pngs } : { garment: pngs[0] }, jpegQuality: 95,
    });
    const stamp = deps.now();
    // Gemini's own steamed garment on white is kept beside it (a thumbnail for the record), never as the photo.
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
    placed: composed.placed,
    trace: {
      promptText, inputs, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null,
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
