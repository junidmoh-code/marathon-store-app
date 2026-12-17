// ── ONE GENERATION, START TO FINISH ─────────────────────────────────────────
// Junid taps Generate; this makes ONE photo from the ORIGINAL staff photo —
// never from an earlier generation — and reports what Gemini is doing while it
// works. No source check, no checker, no measuring call, no retry: the only
// Gemini call is the image call (EVERYTHING IS MANUAL, 4 Oct).
//
// Every side effect is injected (deps), so the whole path runs in tests with
// no network, no Storage and no key.
import { safeBottomBlur, blurFields } from "../../lib/bottom-blur.mjs";
import sharp from "sharp";
import {
  kindFor, UNKNOWN_FRAMING, brandKey, placementText, garmentPlacementText, layoutGuideImage, genFrameOf,
  RATIOS, closestAspect, toMaster, toFramedMaster, forModel, inputOf,
} from "./compose.mjs";
import { headroomPromptLine, CRISP_PROMPT_LINE, fitSpecToHeadroom } from "../../lib/frame-headroom.mjs";
import { GLOVE_PROMPT_LINE } from "../../lib/glove-rule.mjs";
import { studioPrompt, setupName } from "./prompt.mjs";
import { imagePart, textPart } from "./gemini-stream.mjs";
import { objectiveMeasurements } from "./measure.mjs";
import { correctFootwear } from "./correct.mjs";
import sourcePhoto from "../sourcePhoto.cjs";
import staging from "./staging.cjs";
import imageGuard from "../../lib/image-guard.cjs";
import { isGarment, GARMENT_STEAM, GARMENT_KEEP } from "../../lib/style-kit-catalogue.mjs";
import { concreteGenerate, styleOf } from "./concrete.mjs";

export const METHODS = Object.freeze(["full", "split"]);
export const PROVIDERS = Object.freeze(["gemini", "openai"]);
const PROVIDER_NAME = { gemini: "Gemini", openai: "OpenAI" };

/**
 * THE FRAME + CRISP LINES (Junid, 1 Dec 2026), sent as their own text right after the prompt on every shared
 * generation: leave the bottom of the photo clear for the WhatsApp group frame (the share for this photo's shape,
 * frame-headroom.mjs), and come out sharp. Composition and finish only — the product, steam and fit wording are
 * not touched. Pure.
 */
export const framingNote = (w, h) => [headroomPromptLine(w, h), CRISP_PROMPT_LINE, GLOVE_PROMPT_LINE].filter(Boolean).join(" ");

/** The engine for this generation: the tap's choice, else the item's, else the default (Gemini). Pure. */
export function providerFor(item, { asked = null, defaultProvider = "gemini" } = {}) {
  if (PROVIDERS.includes(asked)) return asked;
  if (PROVIDERS.includes(item?.provider)) return item.provider;
  return PROVIDERS.includes(defaultProvider) ? defaultProvider : "gemini";
}

/** The method for this generation: the tap's choice, else the item's, else the default. Pure. */
export function methodFor(item, { asked = null, defaultMethod = "full" } = {}) {
  if (METHODS.includes(asked)) return asked;
  if (METHODS.includes(item?.method)) return item.method;
  return METHODS.includes(defaultMethod) ? defaultMethod : "full";
}

/** Is the hi-res source still the photo the product shows? Pure. */
export function sourceFresh(product) {
  if (!product?.photoSourceUrl) return false;
  const made = Number(product.photoSourceUpdatedAt || product.newArrivalAt || product.createdBy?.at) || 0;
  return !(Number(product.photoUpdatedAt) > made + 60_000);
}

/**
 * The photo to generate from: the product's CURRENT staff photo (its hi-res
 * upload copy while that is still the photo staff took) — read from the
 * product now, never a copy pinned on the item, never a generated photo. Pure.
 */
export function originalUrlOf(item, product) {
  // EVERY generation and regeneration starts from the ORIGINAL photo (Junid, 29 Nov 2026) — never an AI photo,
  // whichever generator made it (sourcePhoto.isAiMadePhoto), and never the item's last generation.
  const hiRes = sourceFresh(product) && product.photoSourceUrl && !sourcePhoto.isAiMadePhoto(product.photoSourceUrl) ? product.photoSourceUrl : null;
  return hiRes || sourcePhoto.currentSourceUrl(item?.pid, product, item);
}

// What the extra example photos are — and are not — to the model.
export const EXAMPLES_LABEL = "MORE EXAMPLES OF THE SAME COMPOSITION — finished photos of OTHER products on this same backdrop: one shoe side-on on the white pedestal, toe to the right. Take nothing from them but the layout: the shoe in the result comes only from the SHOE PHOTO, and a box only as THE BOX rule above says — never a shoe, box or logo copied from these examples:";

/** A plain-words refusal: nothing was generated, nothing was paid. */
// The garment photo's label (29 Nov 2026): what to take from it — and what not.
export const GARMENT_PHOTO_LABEL = "GARMENT PHOTO — the real garment, CREASED FROM HANDLING: take its design, colour, fit, proportions and details from it, NEVER its wrinkles, folds or creases:";

export class StudioRefusal extends Error {
  constructor(message) { super(message); this.studioRefusal = true; }
}

const draftJpeg = (buf) => sharp(buf).rotate().resize(1280, 1280, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();

/**
 * deps: {
 *   fetchBytes(url) → { buffer }, loadPlate(kind), loadReference(kind) → { buffer, width, height, file } | null,
 *   libraryBox(brandKey) → { buffer, kind } | null, spec, generation ({ imageModel, imageSize, layers }),
 *   correct? (the footwear correction — correct.mjs by default),
 *   conditionClause, image(model, parts, imageConfig, { onEvent }) (gemini-stream.streamImage with the key bound),
 *   upload(path, buffer, mime) → { path, url }, now(), log?(text), split? (the split method)
 * }
 * emit({ type, … }) — progress for the card; never throws.
 * → { generated, kind, method, promptVersion, layersUsed, box, trace, draftFiles, usage }
 */
export async function generateOne({ item, product, genId, method = "full", provider = "gemini", input: inputAsked = "photo", placeNote: placeAsked = false, secondRef = null, brandBox = null, deps, emit = () => {} }) {
  // The engine: its model and its name for the card's progress line. Everything else is the same for both.
  const model = provider === "openai" ? deps.generation.openaiModel : deps.generation.imageModel;
  const engine = PROVIDER_NAME[provider] || "Gemini";
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  let kind = kindFor(product || { categoryKey: item.categoryKey });
  // A clothing item with no category key: one garment on the single fence (a set has its own category).
  if (kind === UNKNOWN_FRAMING) kind = "single";
  if (!kind) throw new StudioRefusal(`there is no background for "${product?.categoryKey || item.categoryKey || "this category"}" — only footwear and clothing have Junid's plates`);
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  const categoryKey = product?.categoryKey || item.categoryKey || null;
  const { generation } = deps;
  const layers = generation.layers || {};

  say({ type: "status", text: "Reading the original photo…" });
  // A GARMENT is sent as its cut-out on plain white (Junid, 29 Nov 2026): from the staff photo — taken on the
  // same fence as the plate — Gemini handed the photo back unchanged in 4 of 11 test runs, or copied its creases;
  // from the cut-out, in none of 18. The cut-out is ONLY the input: the photo is always Gemini's own rendering.
  // No clean cut-out → the staff photo, as before (never a second model call).
  const garmentInput = kind !== "footwear" && !!layers.garmentFinish && method !== "split";
  const src = await sourceFor({ deps, originalUrl, input: inputAsked, say, preferCutout: garmentInput });
  const { raw, orig } = src;
  const input = src.cutout ? "cutout" : inputAsked;
  // Only the AUTOMATIC garment cut-out adds the place note on its own; any other cut-out needs placeNote asked.
  const placeNote = placeAsked || (garmentInput && !!src.cutout);
  const ref2 = await secondRefFor({ deps, secondRef });

  // The box (footwear): its own box photo, else the brand's library box, else none.
  let box = null, boxMode = "none", boxSource = null, boxFrom = null, boxNote = null, libraryBoxPng = null;
  const brand = kind === "footwear" ? brandKey(product?.brand) : null;
  if (kind === "footwear") {
    // FIND BOX (Junid, 5 Dec 2026): the brand box he picked on the card comes first — it replaces a plain or brown
    // box in the shoe photo. A box that cannot be read stops the run (never a photo made without the box he chose).
    if (brandBox?.url) {
      try {
        box = await forModel((await withRetries(() => deps.fetchBytes(brandBox.url), { tries: 2 })).buffer);
      } catch (e) {
        throw new StudioRefusal(`the ${brandBox.brand || "brand"} box you picked could not be read (${String(e.message).slice(0, 80)}) — tap Find box again`);
      }
      boxMode = "brand"; boxSource = "brand"; boxFrom = { url: brandBox.url, ...(brandBox.key ? { key: brandBox.key } : {}) };
    }
    if (!box && product?.photoBoxUrl) {
      try {
        // A blip is tried again; a box photo that still cannot be read (gone,
        // not in the app's storage, too large) gives way to the brand library —
        // the shoe is never held back for its box. Said in the log and on the record.
        box = await forModel((await withRetries(() => deps.fetchBytes(product.photoBoxUrl), { tries: 2 })).buffer);
        boxMode = "own"; boxSource = "own"; boxFrom = { url: product.photoBoxUrl };
      } catch (e) {
        boxNote = `its own box photo could not be read (${String(e.message).slice(0, 80)})`;
        deps.log?.(boxNote);
      }
    }
    // No own box photo: the brand's library box (a clean cut-out of that brand's
    // box). Full Gemini is shown it only under the footwearBox rule; Split places
    // it by code, untouched.
    if (!box && deps.libraryBox && (layers.footwearBox || method === "split")) {
      const lib = await deps.libraryBox(brand).catch(() => null);
      if (lib?.buffer) {
        libraryBoxPng = lib.buffer;
        if (layers.footwearBox) { box = await forModel(lib.buffer); boxMode = "library"; boxSource = lib.kind || "library"; boxFrom = { file: `brand library box (${brand}, ${lib.kind || "?"})` }; }
      }
    }
  }

  if (method === "split") {
    if (!deps.split) throw new StudioRefusal("the split method is not installed");
    return deps.split({ item, product, genId, kind, categoryKey, orig, originalUrl, box, boxMode, boxSource, boxFrom, brand, libraryBoxPng, provider, model, engine, deps, say });
  }

  const plate = await deps.loadPlate(kind), ref = await deps.loadReference(kind);
  const spec = deps.spec?.[kind];
  if (!spec) throw new Error(`no layout spec for ${kind}`);
  // With no box, the box leaves the spec too: nothing is placed on the rail.
  // (The box rule may still mount the box standing in the shoe photo: the prompt says where — on the middle rail.)
  // FRAME HEADROOM (1 Dec 2026): a garment's placement box is fitted above the frame's safe line (scaled uniformly
  // about the hanger, so it only gets smaller) — the placement Gemini is told never sends the hem into the size row.
  const effSpec = kind === "footwear" && boxMode === "none" ? { ...spec, box: undefined } : kind === "footwear" ? spec : fitSpecToHeadroom(spec, plate.width, plate.height);
  const prompt = studioPrompt({ kind, categoryKey, productName: product?.name || item.name, conditionClause: deps.conditionClause,
    placement: placementText(kind, effSpec), garmentPlacement: garmentPlacementText(kind, effSpec), layers, boxMode,
    garmentPromptVariant: generation.garmentPrompt || null });
  const plateJ = plate.forModel || await forModel(plate.buffer);
  const refJ = ref ? (ref.forModel || await forModel(ref.buffer)) : null;
  // The frame asked for: the engine's nearest supported ratio (gpt-image-1 makes 2:3, 3:2 or 1:1 only); the
  // layout diagram is drawn in that frame and the result is cover-cropped to the plate, as for Gemini.
  const aspect = closestAspect(plate.width, plate.height, provider === "openai" ? ["2:3", "3:2", "1:1"] : null);
  const frame = genFrameOf(plate.width, plate.height, RATIOS[aspect]);
  // NO LAYOUT DIAGRAM FOR A GARMENT (Junid, 21 Nov 2026 — "no rectangles, frame lines, borders, boxes"): Gemini kept
  // drawing the diagram's dashed box into the wall (the brown knit polo; 3 of 9 first attempts in the proof run),
  // while every attempt sent without it was placed right by the PLACEMENT percentages alone. Footwear keeps it.
  const noDiagram = kind !== "footwear";
  const guideJ = noDiagram ? null : await forModel(await layoutGuideImage(kind, effSpec, plate.buffer, frame));

  // LAYER footwearExamples: more of Junid's own photos of the same composition
  // (other shoes, other boxes) — so the layout is learnt, not the one reference's shoe.
  // If they cannot be loaded the photo is still made, without them — said in the log and on the record.
  const examples = kind === "footwear" && layers.footwearExamples && deps.loadExamples
    ? await deps.loadExamples(kind, { brand }).catch((e) => { deps.log?.(`the example photos could not be loaded (${String(e.message).slice(0, 80)}) — generating without them`); return []; }) : [];
  const layersUsed = [...prompt.layers, ...(examples.length ? ["footwearExamples"] : [])];
  const inputs = await Promise.all([
    inputOf("plate", plateJ, { file: plate.file || null }),
    ...(refJ ? [inputOf("reference", refJ, { file: ref.file || null })] : []),
    ...examples.map((e) => inputOf("example", e.forModel, { file: e.file })),
    ...(guideJ ? [inputOf("layoutDiagram", guideJ, { file: "drawn from config/layout-spec.json" })] : []),
    inputOf("source", orig, { url: originalUrl }),
    ...(box ? [inputOf("box", box, boxFrom || {})] : []),
  ]);
  // THE 2 OCT BASELINE REQUEST, exactly: the prompt, plate, reference, layout
  // diagram, then the product photo (and box).
  const framing = framingNote(plate.width, plate.height);
  const parts = [
    textPart(prompt.text), textPart(framing),
    textPart("BACKGROUND PLATE — use exactly:"), imagePart(plateJ),
    ...(refJ ? [textPart("REFERENCE — the target composition and look:"), imagePart(refJ)] : []),
    ...(examples.length ? [textPart(EXAMPLES_LABEL), ...examples.map((e) => imagePart(e.forModel))] : []),
    ...(noDiagram ? [textPart(NO_DIAGRAM_NOTE)] : []),
    ...(guideJ ? [textPart("LAYOUT DIAGRAM — NOT part of the photo: the dashed box(es) on this grey diagram show where and how large the product goes on the canvas. Never draw boxes, outlines, labels or grey into the result. FIDELITY COMES FIRST: never change the product in any way to make it fit the box — only move it and scale it uniformly:"), imagePart(guideJ)] : []),
    ...(placeNote ? [textPart(kind !== "footwear" && layers.garmentFinish ? GARMENT_PLACE_NOTE : PLACE_NOTE)] : []),
    textPart(kind === "footwear" ? "SHOE PHOTO — the real shoe:" : GARMENT_PHOTO_LABEL), imagePart(orig),
    ...(ref2 ? [textPart(SECOND_REF_LABEL), imagePart(ref2)] : []),
    ...(box ? [textPart(boxMode === "own" ? "BOX PHOTO — this shoe's own box:" : boxMode === "brand" ? "BOX PHOTO — the box of this shoe's brand that Junid chose (it replaces any plain or brown box):" : "BOX PHOTO — a box of this shoe's brand:"), imagePart(box)] : []),
  ];
  const imageConfig = { aspectRatio: aspect, imageSize: generation.imageSize };

  say({ type: "status", text: `${engine} is working…` });
  const draftFiles = [];
  const draftJobs = [];
  const gen = await deps.image(model, parts, imageConfig, {
    onEvent: (ev) => {
      if (ev.type === "thought") say({ type: "thought", text: ev.text });
      // A draft is shown as soon as it is stored; a failed upload never costs the photo.
      if (ev.type === "draft") draftJobs.push(keepDraft({ deps, pid: item.pid, genId, n: ev.n, draft: ev.draft, draftFiles, say }));
    },
  });
  await Promise.all(draftJobs);
  // The original given back (Junid, 20 Nov): never stored, never shown — the caller cleans the input and tries again.
  await refuseEcho({ out: gen.buffer, raw: src.cutout ? null : raw, sent: orig, plate, usage: gen.usage });
  // NOT A PHOTO (S38-BOXFIX, 6 Dec 2026): bytes that are not an image, do not decode, have no sane size, or are a
  // picture of words are refused BEFORE the photo counts as made — never stored, shown, or counted as a paid photo.
  try { await imageGuard.assertRealImage(gen.buffer, { mime: gen.mime, sharp, log: (m) => deps.log?.(m) }); }
  catch (e) { if (e && e.notAnImage) e.usage = gen.usage; throw e; }

  // ── THE PHOTO IS PAID FOR. From here nothing may lose it: every step is
  // retried, and if the finishing step itself fails the photo is kept exactly
  // as Gemini made it. A failure below is marked `paid` for the caller.
  say({ type: "status", text: "Finishing the photo…" });
  // Each finishing step is named in the log as it starts (2 Dec 2026: a run stalled here with nothing to say where).
  const step = (m) => deps.log?.(`finishing — ${m}`);
  step(`the model's photo is in (${gen.buffer.length} bytes)`);
  let generated, gm = {}, finishNote = null, measured = gen.buffer, uncorrected = null, correction = null, note = null, placedSpec = null, headroom = null;
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    step(`frame finish (${gm.width}x${gm.height} ${gm.format})`);
    // An answer that is not a readable image is not a photo: it is never stored or shown as one.
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    let out, mime = "image/jpeg";
    // THE ONE FINISHING STEP (20 Nov 2026): the master at the model's full resolution, JPEG q92 — for every caller.
    // + THE FRAME FINISH (1 Dec 2026): the product's place against the frame's safe area noted (nothing is added or
    // blurred, 11 Dec) and the shared crisp enhancement, in the same one JPEG.
    try { ({ buffer: out, headroom } = await toFramedMaster(gen.buffer, plate, { outline: deps.outline || null, plate: plate.buffer, log: (m) => deps.log?.(m) })); }
    catch (e) { out = gen.buffer; mime = gen.mime || "image/png"; finishNote = `kept as ${engine} made it — the finishing step failed (${String(e.message).slice(0, 80)})`; }
    measured = out;
    const stamp = deps.now();
    // (A footwear photo the finishing step could not even resize is kept as Gemini made it — and the card says so.)
    if (kind === "footwear" && generation.footwearCorrection && finishNote) {
      correction = { applied: false, problem: "the finishing step failed" };
      note = `Not placed on your backdrop — the finishing step failed. The photo shown is ${engine}'s own, so its pedestal and background are not your fixed plate; tap Regenerate to try again.`;
    }
    // THE PLATE LOCK (footwear): everything but the shoe and its box comes from the ONE fixed plate. The shoe
    // and box are lifted out of Gemini's photo, scaled uniformly to the measured layout and placed on the
    // untouched plate; Gemini's pedestal and background are discarded. If they cannot be lifted, Gemini's
    // photo is kept and the card says so. The correction can never cost the paid photo.
    if (kind === "footwear" && generation.footwearCorrection && !finishNote) {
      say({ type: "status", text: "Placing it on your backdrop…" });
      let fixed = null;
      // (Switched off since 20 Nov 2026 — generation.json footwearCorrection. When on, it places by the G-0102 layout.)
      try { fixed = await (deps.correct || correctFootwear)({ photoBuf: gen.buffer, plate, spec: deps.spec?.footwearPlateLock || spec }); }
      catch (e) { fixed = { problem: `the correction step failed (${String(e.message || e).slice(0, 80)})` }; }
      if (fixed?.buffer) {
        // Gemini's own photo is kept beside it, as a thumbnail on the card and on the record.
        try { const u = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}-uncorrected.${mime === "image/jpeg" ? "jpg" : "png"}`, out, mime)); uncorrected = { url: u.url, path: u.path || null }; }
        catch { /* the corrected photo is still shown; the record says the thumbnail is missing */ }
        out = fixed.buffer; measured = out;
        mime = "image/jpeg";
        // The corrected photo gets the same frame finish (headroom + crisp) as any other (CodeRabbit, PR #1053).
        try { ({ buffer: out, headroom } = await toFramedMaster(fixed.buffer, plate, { outline: deps.outline || null, plate: plate.buffer, log: (m) => deps.log?.(m) })); measured = out; }
        catch { headroom = { checked: false, why: "the corrected photo could not be finished" }; }
        if (fixed.fittedSpec) placedSpec = fixed.fittedSpec;
        correction = { applied: true, ...(uncorrected ? {} : { thumbnailMissing: true }), version: fixed.version, how: fixed.how, found: fixed.found, placed: fixed.placed, deviations: fixed.deviations || null, ...(fixed.fitted ? { fitted: fixed.fitted } : {}) };
        // Gemini was given a box but none could be found in its photo: the corrected photo has no box — said, never silent.
        if (boxMode !== "none" && !fixed.placed?.box) {
          correction.boxMissing = true;
          note = `The box could not be found on its own in ${engine}'s photo, so it was not placed — check this photo. ${engine}'s own photo is the small one below; tap Regenerate to try again.`;
        }
      } else {
        const why = fixed?.problem || "the correction gave no photo";
        correction = { applied: false, problem: why };
        note = `Not placed on your backdrop — ${why}. The photo shown is ${engine}'s own, so its pedestal and background are not your fixed plate; tap Regenerate to try again.`;
      }
    }
    try {
      step(`storing the photo (${out.length} bytes)`);
      generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.${mime === "image/jpeg" ? "jpg" : "png"}`, out, mime));
      step("stored");
    } catch (e) {
      // The corrected photo could not be stored, but Gemini's own already was: that one is shown, and it is said.
      if (!uncorrected) throw e;
      generated = uncorrected; uncorrected = null; measured = gen.buffer; placedSpec = null;
      correction = { applied: false, problem: "the corrected photo could not be stored" };
      note = `Not placed on your backdrop — the corrected photo could not be stored. The photo shown is ${engine}'s own, so its pedestal and background are not your fixed plate; tap Regenerate to try again.`;
    }
  } catch (e) {
    // The caller still counts what Gemini charged for it.
    e.paid = true;
    e.usage = gen.usage || null;
    throw e;
  }
  // Pixel measurements for the learning log (no model call): the product is
  // looked for where the layout puts it. Never a reason to lose the photo.
  let measurements = null;
  try {
    step("measuring");
    measurements = await objectiveMeasurements({ kind, out: measured, outBox: expectedBox(kind, placedSpec || effSpec, correction?.placed?.shoe || null), exclude: [], plate: plate.buffer, src: orig, srcBox: SOURCE_BOX, checker: null });
  } catch { /* no numbers for this one */ }
  step("done");
  // The final image is never also listed as a draft.
  const finalData = gen.buffer.toString("base64");
  const kept = draftFiles.filter((d) => d.data !== finalData).sort((a, b) => a.n - b.n).map(({ url, path }) => ({ url, path }));
  return {
    generated, kind, plateFile: plate.file || null, method: "full", provider, model, input, ...(placeNote ? { placeNote: true } : {}), ...(ref2 ? { secondRef: secondRef.url } : {}),
    ...(uncorrected ? { uncorrected } : {}), ...(correction ? { corrected: correction.applied } : {}), ...(note ? { note } : {}),
    // The product photo this was made from: a later re-shoot makes the generation out of date.
    // (Always the product's photo address — the same one the list compares with — even when the
    // bytes came from its hi-res upload copy.)
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: `${setupName(layersUsed)} (${prompt.version})`, layersUsed,
    box: kind === "footwear" ? { mode: boxMode, brand, source: boxSource } : null,
    draftFiles: kept, usage: gen.usage || null, measurements, ...(headroom ? { frameHeadroom: headroom } : {}),
    trace: {
      promptText: prompt.text, framingText: framing, inputs, layers: Object.fromEntries(layersUsed.map((k) => [k, true])),
      request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null,
      thoughts: gen.thoughts ?? null, thoughtImages: gen.thoughtImages || 0, thoughtsUnsupported: gen.thoughtsUnsupported || null,
      draftFiles: kept, resolution: gm.width ? { width: gm.width, height: gm.height } : null,
      ...(gen.cutShort ? { streamCutShort: gen.cutShort } : {}), ...(finishNote ? { finishNote } : {}), ...(boxNote ? { boxNote } : {}),
      ...(correction ? { correction } : {}), ...(noDiagram ? { noLayoutDiagram: true } : {}),
    },
  };
}

// ── THE ONE SHARED GENERATOR (Junid, 20 Nov 2026) ───────────────────────────
// EVERY in-app Generate (New Arrivals' newArrivalsStudio, Black Friday's bfGenerate) calls THIS function and
// nothing else: one model (generation.imageModel), one size (generation.imageSize), one finishing step
// (toMaster: the model's full resolution, JPEG q92). Footwear and clothing get the last-good New Arrivals
// request (generateOne, studio-2026-10-04.1); a kind with no New Arrivals plate (caps, perfume, bags …),
// named by the caller as `look`, gets its staging (staging.cjs) on Junid's same plates through the same
// model, size and finishing. functions/test/shared-generator.test.cjs fails if any path drifts from this.
export const SHARED_FINISH = "master-jpeg-q92";

/** One photo for one product, whatever the card. `look`: a staging kind (staging.cjs) for a product with no
 *  New Arrivals plate; omitted, the product's own category decides (footwear / clothing → generateOne). */
export async function generate(args) {
  // THE BOTTOM-BLUR GATE (Junid, 11 Dec 2026), on every photo this makes: the final photo's own bytes are looked at
  // as they are stored; a blurred bottom is flagged on the result (never approved by anything automatic). Nothing is
  // generated again — one Generate tap is one paid generation.
  const stored = new Map();
  const upload = args.deps.upload;
  const deps = { ...args.deps, upload: async (path, buf, mime) => { const r = await upload(path, buf, mime); if (r?.url) stored.set(r.url, buf); return r; } };
  const res = await generateUnchecked({ ...args, deps });
  const buf = stored.get(res?.generated?.url);
  if (!buf) return res;
  const check = await safeBottomBlur(buf);
  if (check.blurred) args.deps.log?.(`BLURRED BOTTOM: ${args.item?.pid} — flagged (${check.soft}/${check.judged} columns soft)`);
  return { ...res, ...blurFields(check, res.note) };
}

async function generateUnchecked({ item, product, genId, method = "full", provider = "gemini", look = null, input = "photo", placeNote = false, secondRef = null, style = "marathon", brandBox = null, deps, emit = () => {} }) {
  // CONCRETE (Junid, 30 Nov 2026): the fixed Concrete plate — Gemini only steams the garment onto white, code hangs
  // it on the approved plate (concrete.mjs). Marathon (the default) is everything below, exactly as it was.
  if (styleOf(style) === "concrete") return concreteGenerate({ item, product, genId, deps, emit });
  // FIND BOX (Junid, 5 Dec 2026): a shoe with the brand box he picked is made by the house footwear request
  // (generateOne) — the same layout as every normal generated shoe photo — with that box as its BOX PHOTO.
  if (brandBox?.url) return generateOne({ item, product, genId, method, provider, input, placeNote, secondRef, brandBox, deps, emit });
  // THE STYLE KIT CATALOGUE (Junid, 20 Nov 2026): the kit for this product's catalogue category. A dedicated
  // kit with enabled reference photos (Caps, Perfumes, Bags, a sub-category …) drives the photo (generateKit);
  // a product that falls through to the house-style default keeps the request below, unchanged.
  let kit = null;
  if (deps.styleKitFor) {
    try { const k = await deps.styleKitFor(product || { categoryKey: item.categoryKey, name: item.name }, item.pid); if (k?.dedicated && k.refs?.length) kit = k; }
    catch (e) { deps.log?.(`the Style Kit could not be read (${String(e.message).slice(0, 80)}) — using the house look`); }
  }
  // NO AUTOMATIC CHECK, NO AUTOMATIC RETRY (Junid, 29 Nov 2026): one tap = one image call, and JUNID approves
  // every photo himself on the card. The drift guard / garment check (20–21 Nov) and the echo retry are gone:
  // when a check failed twice, the guard stored the product cut out of its 480×640 staff photo on WHITE — the
  // "small garment on a white card, jagged edges" of 28 Nov (docs/new-arrivals-photo-faults.md). A cut-out is
  // never stored as a photo. A model that hands back the staff photo is still refused (never shown as a photo).
  // (input "cutout" stays a MANUAL choice — Black Friday's — and is only ever sent TO the model.)
  const res = kit
    // (A kit in the clothing family, or a garment routed to another kit, gets the garment finish.)
    ? await generateKit({ item, product, genId, kit, input, placeNote, secondRef, garment: isGarment(product || { categoryKey: item.categoryKey }), deps, emit })
    : look && staging.hasStaging(look)
      ? await generateOther({ item, product, genId, kind: look, input, placeNote, deps, emit })
      : await generateOne({ item, product, genId, method, provider, input, placeNote, secondRef, deps, emit });
  return withKit(res, kit);
}

/** Stamp which Style Kit made the photo on its result (and so on the record). Pure. */
function withKit(res, kit) {
  return kit ? { ...res, styleKit: { kit: kit.kit, label: kit.label, refs: kit.refIds?.length ?? kit.refs.length } } : res;
}

/**
 * A product whose catalogue category has its OWN Style Kit (Caps, Perfumes, Bags, Sunglasses, a sub-category …):
 * one image call with the kit's locked prompt, the real product photo (and its box, outside clothing) and the
 * kit's first 6 enabled reference photos — the references set scene, angle, lighting and framing only. Same
 * model, size and finishing (toMaster: full resolution, JPEG q92) as every other shared generation.
 */
export const KIT_REFS_LABEL = "STYLE REFERENCES — copy ONLY the scene, backdrop, camera angle, lighting and framing from these. The products in them are DIFFERENT items: never copy their design, colour, logo or shape. The product in the result comes only from the PRODUCT photo above:";
export async function generateKit({ item, product, genId, kit, input = "photo", placeNote = false, secondRef = null, garment = false, deps, emit = () => {} }) {
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  const { generation } = deps;
  const model = generation.imageModel;
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  say({ type: "status", text: `Reading the original photo… (Style Kit: ${kit.label})` });
  // A GARMENT ON A KIT is sent as its cut-out too (3 Dec 2026): the Boss tracksuit, sent as its staff photo — taken on
  // the same fence — came back unchanged four times running, each call billed. (generateOne has done this since 29 Nov.)
  // A BAG ON THE BAGS KIT too (3 Dec 2026, evening): every bag is made HERE, not by generateOther — so the cut-out
  // that went live that afternoon never reached one, and the tote came back as its staff photo again (difference
  // 3.8), billed. A set keeps its staff photo (a cut-out can drop a small piece).
  const kitGarment = garment || kit.promptFamily === "clothing";
  const bagKit = kit.kit === "bags" && !kitGarment;
  const kitSet = SET_NAME.test(String(product?.name || item.name || ""));
  const src = await sourceFor({ deps, originalUrl, input, say, preferCutout: kitGarment || (bagKit && !kitSet), garment: !bagKit }); // only a bag keeps its matte untrimmed (its strap)
  const { raw, orig } = src;
  // THE ONLY SURFACE IS HIS OWN PEDESTAL (Junid, 3 Dec 2026: "using a table thats not in my home style"): the kit's
  // references rest a duffel on a small white shelf, and Gemini drew its own white table for the Boss bag. The
  // pedestal of the footwear plate is sent as the one surface a bag may rest on.
  let pedestal = null;
  if (bagKit && deps.loadPlateFile) {
    try { const pl = await deps.loadPlateFile(staging.STAND); pedestal = pl?.forModel || (pl?.buffer ? await forModel(pl.buffer) : null); }
    catch (e) { deps.log?.(`the pedestal plate could not be read (${String(e.message).slice(0, 80)})`); }
  }
  if (src.cutout) { placeNote = true; input = "cutout"; } // the record says what was sent
  let box = null;
  if (kit.promptFamily !== "clothing" && product?.photoBoxUrl) {
    try { box = await forModel((await withRetries(() => deps.fetchBytes(product.photoBoxUrl), { tries: 2 })).buffer); }
    catch (e) { deps.log?.(`its own box photo could not be read (${String(e.message).slice(0, 80)})`); }
  }
  const refsJ = await Promise.all(kit.refs.map((b) => forModel(b)));
  const ref2 = await secondRefFor({ deps, secondRef }); // a clean catalogue photo of THIS item, for detail only
  const name = product?.name || item.name || "";
  // A garment (Junid, 21 Nov 2026) gets the garment finish after the kit's prompt — before the condition clause,
  // which still overrides everything.
  const garmentKit = garment || kit.promptFamily === "clothing";
  // A garment: the steam FIRST, then the kit's prompt, then what stays — no condition clause (29 Nov 2026, see prompt.mjs).
  const promptText = (garmentKit
    ? [GARMENT_STEAM, kit.prompt, name ? `The product is: ${name}.` : "", GARMENT_KEEP]
    : [kit.prompt, name ? `The product is: ${name}.` : "", deps.conditionClause]).filter(Boolean).join("\n\n");
  const rm = await sharp(kit.refs[0]).metadata().catch(() => ({}));
  const frame = rm.width && rm.height ? { width: rm.width, height: rm.height } : { width: 1, height: 1 };
  const imageConfig = { aspectRatio: closestAspect(frame.width, frame.height), imageSize: generation.imageSize };
  const framing = framingNote(RATIOS[imageConfig.aspectRatio] * 1000, 1000);
  const parts = [
    textPart(promptText), textPart(framing),
    ...(bagKit ? [textPart(pedestal ? BAG_SURFACE_NOTE : BAG_NO_SURFACE_NOTE)] : []),
    ...(pedestal ? [textPart(HOUSE_PEDESTAL_LABEL), imagePart(pedestal)] : []),
    ...(placeNote ? [textPart("The PRODUCT photo below is a cut-out on plain white, NOT a finished photo: place this exact item in the reference scene.")] : []),
    textPart("PRODUCT — the real item to photograph:"), imagePart(orig),
    ...(ref2 ? [textPart(SECOND_REF_LABEL), imagePart(ref2)] : []),
    ...(box ? [textPart("PRODUCT'S BOX — reproduce this exact box:"), imagePart(box)] : []),
    textPart(KIT_REFS_LABEL), ...refsJ.map((r) => imagePart(r)),
  ];
  say({ type: "status", text: "Gemini is working…" });
  const gen = await deps.image(model, parts, imageConfig, { onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  await refuseEcho({ out: gen.buffer, raw: src.cutout ? null : raw, sent: orig, plate: null, usage: gen.usage });
  try { await imageGuard.assertRealImage(gen.buffer, { mime: gen.mime, sharp, log: (m) => deps.log?.(m) }); } // S38-BOXFIX: never words as a photo
  catch (e) { if (e && e.notAnImage) e.usage = gen.usage; throw e; }
  say({ type: "status", text: "Finishing the photo…" });
  let generated, gm = {}, headroom = null;
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    // THE ONE FINISHING STEP: full resolution, JPEG q92, cropped (never stretched) to the asked frame — with the frame
    // finish (headroom + crisp). No plate here: the outline alone is judged (a stand to the bottom edge is not).
    const fin = await toFramedMaster(gen.buffer, { width: RATIOS[imageConfig.aspectRatio] * 1000, height: 1000 }, { outline: deps.outline || null, log: (m) => deps.log?.(m) });
    const out = fin.buffer; headroom = fin.headroom;
    const stamp = deps.now();
    generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.jpg`, out, "image/jpeg"));
  } catch (e) { e.paid = true; e.usage = gen.usage || null; throw e; }
  return {
    generated, kind: `kit-${kit.kit}`, method: "full", provider: "gemini", model, input,
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: `stylekit-${kit.kit}`, layersUsed: [], box: box ? { mode: "own", brand: null, source: "own" } : null, draftFiles: [], usage: gen.usage || null, measurements: null,
    ...(headroom ? { frameHeadroom: headroom } : {}),
    trace: { promptText, framingText: framing, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null, resolution: gm.width ? { width: gm.width, height: gm.height } : null, styleKit: { kit: kit.kit, refIds: kit.refIds || [] } },
  };
}

// ── THE CLEANED INPUT AND THE ECHO CHECK (20 Nov 2026) ──────────────────────
export const PLACE_NOTE = "PLACE IT ON THE BACKDROP: the GARMENT PHOTO below is a cut-out on plain white, NOT a finished photo. Hang this exact garment on the fence of the BACKGROUND PLATE as the brief above says — the result is the plate with the garment on it, never the cut-out on white and never the photo it was cut from.";
// For a garment (29 Nov 2026): the cut-out is the garment's DESIGN, not its fabric as photographed — "this exact
// garment" made Gemini copy the cut-out's creases.
export const GARMENT_PLACE_NOTE = "PLACE IT ON THE BACKDROP: the GARMENT PHOTO below is a cut-out on plain white, NOT a finished photo. It shows the garment's design, colour, fit, seams and details — but its fabric is CREASED FROM HANDLING. Hang this garment on the fence of the BACKGROUND PLATE professionally steamed, as the brief above says: the same garment — the same fit, width and proportions, and every seam, pocket, flap, button, drawstring and detail of the same type, shape and position — with only the fabric's creases smoothed. Never the cut-out on white, never its creases, never the photo it was cut from.";
// For any product that is not a garment (a bag, a cap …): the cut-out is the product itself.
export const PRODUCT_PLACE_NOTE = "PLACE IT ON THE BACKDROP: the PRODUCT image below is a cut-out on plain white, NOT a finished photo. Stage this exact product on the BACKDROP as the STAGING above says — the result is the backdrop with the product on it, never the cut-out on white and never the photo it was cut from.";
// The fence plate has NO floor (3 Dec 2026): told to leave "empty floor/background" at the bottom, Gemini painted a
// white floor or plinth across the bottom fifth of two bag photos. (No "pedestal" in the wording: a hanging
// product's prompt never names the stand of the standing ones — black-friday.test.cjs.)
export const NO_FLOOR_NOTE = "THE BOTTOM OF THE IMAGE IS THE SAME FENCE: this backdrop has no floor. The clear area at the bottom is the same mesh fence and black rails continuing to the bottom edge, exactly as in the BACKDROP. NEVER add a floor, table, shelf, plinth, platform, white block or any surface.";
/** A product named as a set of pieces ("3in set", "3 in 1", "2 piece", "set of 3"). */
export const SET_NAME = /\bset\b|\b\d\s*-?\s*in\s*-?\s*(1|one|set)\b|\b\d\s*-?\s*(pieces?|pcs?)\b/i;
// A bag on the Bags kit (3 Dec 2026): it hangs, or it rests on HIS pedestal — never a surface Gemini invents.
export const BAG_SURFACE_NOTE = "SURFACE RULE, OVERRIDING THE STYLE REFERENCES: a bag with a long handle or strap (a tote, a backpack, a sling bag) HANGS from a single small hook on the fence with NOTHING beneath it — the same mesh fence and black rails continue to the bottom edge. A bag that cannot hang (a duffel, a gym bag) RESTS on the shop's own white pedestal — exactly the pedestal in the HOUSE PEDESTAL image below: the same shape, size, material and position. NEVER draw any other table, cube, bench, shelf, box, plinth, floor or white block, even if a style reference shows one.";
export const BAG_NO_SURFACE_NOTE = "SURFACE RULE, OVERRIDING THE STYLE REFERENCES: the bag HANGS from a single small hook on the fence with NOTHING beneath it — the same mesh fence and black rails continue to the bottom edge. NEVER draw a table, cube, bench, shelf, box, plinth, floor or white block, even if a style reference shows one.";
export const HOUSE_PEDESTAL_LABEL = "HOUSE PEDESTAL — the shop's own backdrop with its white pedestal. It is the ONLY surface a product may rest on; take nothing else from this image:";
export const NO_DIAGRAM_NOTE = "NO LAYOUT DIAGRAM is sent for a garment: place it by the PLACEMENT percentages above alone. The result holds only the BACKGROUND PLATE and the garment — never a rectangle, frame, border, box, dashed or guide line, or any text.";
export const SECOND_REF_LABEL = "SECOND REFERENCE — a clean catalogue photo of this exact item (the same club, season and colourway). Use it ONLY to read detail the GARMENT PHOTO shows unclearly (badges, sponsor, trims); the result must be the item in the GARMENT PHOTO — never a different version:";
export const ECHO_DIFF = 12;        // 64x64 grey mean difference: under this, the output is the input picture
export const PLATE_EDGE_DIFF = 12;  // the backdrop either side this close to the plate: it IS on the plate, never an echo

/** Mean absolute difference (0-255) of two photos at 64x64 greyscale; `edges`: the left and right eighths only. */
export async function picDiff(a, b, { edges = false } = {}) {
  const g = (x) => sharp(x).rotate().resize(64, 64, { fit: "fill" }).greyscale().raw().toBuffer();
  const [x, y] = await Promise.all([g(a), g(b)]);
  let t = 0, n = 0;
  for (let i = 0; i < x.length; i++) { const c = i % 64; if (edges && c >= 8 && c < 56) continue; t += Math.abs(x[i] - y[i]); n++; }
  return t / n;
}

/** Throws { echo } when `out` is the photo that was sent (or the staff photo) and does not carry the plate. */
// raw: the staff photo, when it is what the model was shown (null when a cut-out was sent in its place: a photo the
// model never saw cannot be "given back").
export async function refuseEcho({ out, raw, sent, plate, usage }) {
  let d = null;
  try { d = Math.min(raw ? await picDiff(out, raw) : Infinity, sent ? await picDiff(out, sent) : Infinity); } catch { return; }
  if (!(d < ECHO_DIFF)) return;
  if (plate?.buffer) {
    let pe = null;
    try { pe = await picDiff(out, plate.buffer, { edges: true }); } catch { pe = null; }
    if (pe !== null && pe <= PLATE_EDGE_DIFF) return;
  }
  const err = new Error(`the model returned the original photo (difference ${d.toFixed(1)})`);
  err.echo = true; err.diff = d; err.usage = usage || null;
  throw err;
}

/** The product photo to send: the staff photo, or (input "cutout") the product cut out of it on plain white. */
// preferCutout: the cut-out when one can be made cleanly, else the staff photo (a garment's default, 29 Nov 2026).
// garment: the matte is cleaned with the GARMENT rules (cleanCutout: the fence tail under a hem, the stand pole, a
// handle-sized hole filled). A bag or a cap gets only the alpha lift (liftAlpha) — those rules would cut a dark strap
// hanging below a bag as "the pole" and fill the gap inside a handle (CodeRabbit on #1071, 3 Dec 2026).
export async function sourceFor({ deps, originalUrl, input, say = () => {}, preferCutout = false, garment = true }) {
  const raw = (await deps.fetchBytes(originalUrl)).buffer;
  const wantCutout = input === "cutout" || (preferCutout && input === "photo" && !!deps.cutout);
  if (!wantCutout) return { raw, orig: await forModel(raw) };
  say({ type: "status", text: "Cutting the product out of the photo…" });
  const c = deps.cutout ? await deps.cutout(raw).catch(() => null) : null;
  if (!c?.png && input !== "cutout") { deps.log?.("no clean cut-out — sending the staff photo"); return { raw, orig: await forModel(raw) }; }
  if (!c?.png) { const e = new StudioRefusal("the product could not be cut out of its photo cleanly"); e.noCutout = true; throw e; }
  try {
    const solid = garment ? await cleanCutout(c.png) : await liftAlpha(c.png);
    const m = await sharp(solid).metadata();
    const pad = Math.round(Math.max(m.width, m.height) * 0.06);
    const white = await sharp(solid).flatten({ background: "#ffffff" }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
    return { raw, orig: await forModel(white), cutout: true };
  } catch (e) {
    // A cut-out that cannot be finished never costs the photo: the staff photo, as before (unless the cut-out was asked for).
    if (input === "cutout") throw e;
    deps.log?.(`the cut-out could not be finished (${String(e?.message ?? e).slice(0, 80)}) — sending the staff photo`);
    return { raw, orig: await forModel(raw) };
  }
}

/** Only the alpha lift of cleanCutout (a pale product's half-opaque areas back to solid), nothing cut, nothing filled,
 *  nothing trimmed (the matte arrives trimmed; sharp's trim would take an opaque corner for the background). */
export async function liftAlpha(png, lift = 3) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let i = 3; i < data.length; i += 4) data[i] = Math.min(255, data[i] * lift);
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/**
 * A background-removal matte made fit to send (measured 20 Nov on the Ajax, Tottenham and Real Madrid jerseys):
 *  · the TAIL: the rows below the lowest solid row (mean alpha 97%+), when they are 4%–20% of the height
 *    and only partly opaque on average (under 90%) — the display fence showing under a hem — are cut away;
 *  · semi-transparent product areas (a white shirt's pale panel) are lifted back to solid (alpha × 3);
 *  · holes the background cannot reach from the edges are filled.
 * The product's own pixels are kept everywhere it is. → PNG with alpha.
 */
export async function cleanCutout(png, { lift = 3, floor = 0.06 } = {}) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, N = w * h;
  const rowMean = (y) => { let l = -1, r = -1; for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 40) { if (l < 0) l = x; r = x; } if (l < 0) return null; let t = 0; for (let x = l; x <= r; x++) t += data[(y * w + x) * 4 + 3]; return t / (r - l + 1) / 2.55; };
  const means = Array.from({ length: h }, (_, yy) => rowMean(yy));
  let cut = h, y = h - 1;
  while (y >= 0 && !(means[y] >= 97)) y--; // the lowest solid row
  if (y >= 0 && h - 1 - y >= 0.04 * h && h - 1 - y <= 0.2 * h) {
    const tail = means.slice(y + 1).filter((m) => m !== null);
    if (tail.length && tail.reduce((t, m) => t + m, 0) / tail.length < 90) cut = y + 1;
  }
  // THE STAND POLE (30 Nov 2026, docs/steam-live-path.md Part 2): the display stand's black pole under the hem is
  // solid, so the tail rule above keeps it — and it hangs below the garment like a strap, adding false length
  // (9864#, 2672-1#). Rows at the bottom that are all NARROW (under 15% of the widest row) and DARK are cut, when
  // they are no more than a quarter of the height. Whole rows only: nothing is scaled.
  // (Alpha > 40, as rowMean counts a pale garment's panels — so a white hem band is never taken for a pole; the
  // widest row is looked for above the tail already cut; no counted pixels means no cut.)
  const ext = (yy) => { let l = -1, r = -1; for (let x = 0; x < w; x++) if (data[(yy * w + x) * 4 + 3] > 40) { if (l < 0) l = x; r = x; } return l < 0 ? 0 : r - l + 1; };
  let widest = 1;
  for (let yy = 0; yy < cut; yy++) widest = Math.max(widest, ext(yy));
  let pole = cut;
  while (pole > 0 && ext(pole - 1) < 0.15 * widest) pole--;
  if (pole < cut && cut - pole <= 0.25 * h && pole > 0) {
    let lum = 0, n = 0;
    for (let yy = pole; yy < cut; yy++) for (let x = 0; x < w; x++) { const o = (yy * w + x) * 4; if (data[o + 3] > 40) { lum += 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]; n++; } }
    if (n > 0 && lum / n < 70) cut = pole;
  }
  const a = new Float32Array(N);
  for (let i = 0; i < N; i++) a[i] = i >= cut * w ? 0 : Math.min(1, (data[i * 4 + 3] / 255) * lift);
  const bg = new Uint8Array(N), st = new Int32Array(N); let sp = 0;
  const push = (i) => { if (!bg[i] && a[i] < floor) { bg[i] = 1; st[sp++] = i; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let yy = 0; yy < h; yy++) { push(yy * w); push(yy * w + w - 1); }
  while (sp) { const i = st[--sp], x = i % w; if (x > 0) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < N - w) push(i + w); }
  const out = Buffer.alloc(N * 4);
  for (let i = 0; i < N; i++) {
    out[i * 4] = data[i * 4]; out[i * 4 + 1] = data[i * 4 + 1]; out[i * 4 + 2] = data[i * 4 + 2];
    out[i * 4 + 3] = bg[i] ? 0 : Math.round((a[i] < floor ? 1 : a[i]) * 255);
  }
  return sharp(out, { raw: { width: w, height: h, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer().catch(() => sharp(out, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
}

async function secondRefFor({ deps, secondRef }) {
  if (!secondRef?.url) return null;
  return forModel((await deps.fetchBytes(secondRef.url)).buffer);
}

/**
 * A kind with no New Arrivals plate: one image call with Junid's plate, the product photo (and, for perfume,
 * its box). deps as for generateOne, plus loadPlateFile(file) → { buffer, width, height, file, forModel }.
 */
export async function generateOther({ item, product, genId, kind, input = "photo", placeNote = false, deps, emit = () => {} }) {
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  const { generation } = deps;
  const model = generation.imageModel;
  const st = staging.stagingFor(kind);
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  const plate = await deps.loadPlateFile(st.plate);
  say({ type: "status", text: "Reading the original photo…" });
  // A THING THAT HANGS (bags, caps, belts …) is sent as its cut-out on plain white (3 Dec 2026): its staff photo is
  // taken on the same fence as the plate, and Gemini handed that photo back unchanged — nine bags in twenty minutes,
  // every call billed. No clean cut-out → the staff photo, as before (never a second model call).
  const hangs = st.plate === staging.HANG;
  // A SET (several pieces sold together) keeps its staff photo: the cut-out keeps the main piece and can drop a
  // small one (a pouch, a strap) — a set must never lose a piece.
  const isSet = SET_NAME.test(String(product?.name || item.name || ""));
  const src = await sourceFor({ deps, originalUrl, input, say, preferCutout: hangs && !isSet, garment: false });
  const { raw, orig } = src;
  if (src.cutout) { placeNote = true; input = "cutout"; } // the record says what was sent
  let box = null;
  if (kind === "perfume" && product?.photoBoxUrl) { try { box = await forModel((await deps.fetchBytes(product.photoBoxUrl)).buffer); } catch { box = null; } }
  const promptText = staging.promptFor(kind, { hasBox: !!box, conditionClause: deps.conditionClause });
  const plateJ = plate.forModel || await forModel(plate.buffer);
  const framing = framingNote(plate.width, plate.height);
  const parts = [textPart(promptText), textPart(framing), ...(hangs && !/shelf/i.test(st.text) ? [textPart(NO_FLOOR_NOTE)] : []), imagePart(plateJ), ...(placeNote ? [textPart(PRODUCT_PLACE_NOTE)] : []), imagePart(orig), ...(box ? [imagePart(box)] : [])];
  const imageConfig = { aspectRatio: closestAspect(plate.width, plate.height), imageSize: generation.imageSize };
  say({ type: "status", text: "Gemini is working…" });
  const gen = await deps.image(model, parts, imageConfig, { onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  await refuseEcho({ out: gen.buffer, raw: src.cutout ? null : raw, sent: orig, plate, usage: gen.usage });
  try { await imageGuard.assertRealImage(gen.buffer, { mime: gen.mime, sharp, log: (m) => deps.log?.(m) }); } // S38-BOXFIX: never words as a photo
  catch (e) { if (e && e.notAnImage) e.usage = gen.usage; throw e; }
  say({ type: "status", text: "Finishing the photo…" });
  let generated, gm = {}, headroom = null;
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    const fin = await toFramedMaster(gen.buffer, plate, { outline: deps.outline || null, plate: plate.buffer, log: (m) => deps.log?.(m) });
    const out = fin.buffer; headroom = fin.headroom;
    const stamp = deps.now();
    generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.jpg`, out, "image/jpeg"));
  } catch (e) { e.paid = true; e.usage = gen.usage || null; throw e; }
  return {
    generated, kind, look: kind, plateFile: st.plate, method: "full", provider: "gemini", model, input,
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: `staging-${kind}`, layersUsed: [], box: null, draftFiles: [], usage: gen.usage || null, measurements: null,
    ...(headroom ? { frameHeadroom: headroom } : {}),
    trace: { promptText, framingText: framing, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null, resolution: gm.width ? { width: gm.width, height: gm.height } : null },
  };
}

// Where the product is expected (fractions of the canvas): the layout's own box.
export function expectedBox(kind, spec, placedShoe = null) {
  // A corrected shoe is measured exactly where code put it; otherwise where a typical shoe would stand
  // (guideTopY — the layout's own topY is G-0102's low slide).
  if (kind === "footwear" && placedShoe) return { left: placedShoe.left, right: placedShoe.right, top: placedShoe.top, bottom: placedShoe.bottom };
  if (kind === "footwear" && spec?.shoe) return { left: spec.shoe.heelX, right: spec.shoe.toeX, top: spec.shoe.guideTopY ?? spec.shoe.topY, bottom: spec.shoe.soleY };
  if (spec?.garment) return { left: spec.garment.left, right: spec.garment.right, top: spec.garment.topY, bottom: spec.garment.hemY };
  return null;
}
// The staff photo is not measured for position: its middle is taken as the product.
export const SOURCE_BOX = Object.freeze({ left: 0.15, right: 0.85, top: 0.15, bottom: 0.85 });

/** Run fn up to `tries` times, a little longer apart each time; the last error is thrown. */
export async function withRetries(fn, { tries = 3, waitMs = 400, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await fn(); } catch (e) { last = e; if (i < tries - 1) await sleep(waitMs * (i + 1)); }
  }
  throw last;
}

/** Store one interim draft beside the generation and show it on the card. Never throws. */
export async function keepDraft({ deps, pid, genId, n, draft, draftFiles, say }) {
  try {
    const up = await deps.upload(`products/${pid}/new_arrivals/${genId}-draft-${n}.jpg`, await draftJpeg(Buffer.from(draft.data, "base64")), "image/jpeg");
    if (!up?.url) return;
    draftFiles.push({ n, url: up.url, path: up.path || null, data: draft.data });
    say({ type: "draft", n, url: up.url });
  } catch { /* a draft is never a reason to lose the paid photo */ }
}
