// ── ONE GENERATION, START TO FINISH ─────────────────────────────────────────
// Junid taps Generate; this makes ONE photo from the ORIGINAL staff photo —
// never from an earlier generation — and reports what Gemini is doing while it
// works. No source check, no checker, no measuring call, no retry: the only
// Gemini call is the image call (EVERYTHING IS MANUAL, 4 Oct).
//
// Every side effect is injected (deps), so the whole path runs in tests with
// no network, no Storage and no key.
import sharp from "sharp";
import {
  kindFor, UNKNOWN_FRAMING, brandKey, placementText, layoutGuideImage, genFrameOf,
  RATIOS, closestAspect, toMaster, forModel, inputOf,
} from "./compose.mjs";
import { studioPrompt, setupName } from "./prompt.mjs";
import { imagePart, textPart } from "./gemini-stream.mjs";
import { objectiveMeasurements } from "./measure.mjs";
import { correctFootwear } from "./correct.mjs";
import sourcePhoto from "../sourcePhoto.cjs";
import staging from "./staging.cjs";
import { isGarment, GARMENT_FIDELITY, GARMENT_KEEP, fidelityFixNote } from "../../lib/style-kit-catalogue.mjs";

export const METHODS = Object.freeze(["full", "split"]);
export const PROVIDERS = Object.freeze(["gemini", "openai"]);
const PROVIDER_NAME = { gemini: "Gemini", openai: "OpenAI" };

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
export const GARMENT_PHOTO_LABEL = "GARMENT PHOTO — the real garment: reproduce its cut, silhouette, width, length, pockets, closures, drawstrings, seams, details and colour exactly; only its handling wrinkles go:";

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
export async function generateOne({ item, product, genId, method = "full", provider = "gemini", input: inputAsked = "photo", placeNote: placeAsked = false, secondRef = null, fix = null, deps, emit = () => {} }) {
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
    if (product?.photoBoxUrl) {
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
  const effSpec = kind === "footwear" && boxMode === "none" ? { ...spec, box: undefined } : spec;
  const prompt = studioPrompt({ kind, categoryKey, productName: product?.name || item.name, conditionClause: deps.conditionClause,
    placement: placementText(kind, effSpec), layers, boxMode });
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
  // The fidelity gate's one retry is told why the last photo was rejected (29 Nov 2026).
  const fixText = fix?.note || null;
  const parts = [
    textPart(prompt.text),
    ...(fixText ? [textPart(fixText)] : []),
    textPart("BACKGROUND PLATE — use exactly:"), imagePart(plateJ),
    ...(refJ ? [textPart("REFERENCE — the target composition and look:"), imagePart(refJ)] : []),
    ...(examples.length ? [textPart(EXAMPLES_LABEL), ...examples.map((e) => imagePart(e.forModel))] : []),
    ...(noDiagram ? [textPart(NO_DIAGRAM_NOTE)] : []),
    ...(guideJ ? [textPart("LAYOUT DIAGRAM — NOT part of the photo: the dashed box(es) on this grey diagram show where and how large the product goes on the canvas. Never draw boxes, outlines, labels or grey into the result. FIDELITY COMES FIRST: never change the product in any way to make it fit the box — only move it and scale it uniformly:"), imagePart(guideJ)] : []),
    ...(placeNote ? [textPart(kind !== "footwear" && layers.garmentFinish ? GARMENT_PLACE_NOTE : PLACE_NOTE)] : []),
    textPart(kind === "footwear" ? "SHOE PHOTO — the real shoe:" : GARMENT_PHOTO_LABEL), imagePart(orig),
    ...(ref2 ? [textPart(SECOND_REF_LABEL), imagePart(ref2)] : []),
    ...(box ? [textPart(boxMode === "own" ? "BOX PHOTO — this shoe's own box:" : "BOX PHOTO — a box of this shoe's brand:"), imagePart(box)] : []),
  ];
  const imageConfig = { aspectRatio: aspect, imageSize: generation.imageSize };

  say({ type: "status", text: `${engine} is working…` });
  const draftFiles = [];
  const draftJobs = [];
  const gen = await deps.image(model, parts, imageConfig, {
    // generation.temperature (29 Nov 2026): Gemini only; unset = the model's default.
    ...(provider !== "openai" && Number.isFinite(generation.temperature) ? { temperature: generation.temperature } : {}),
    ...(Number.isFinite(fix?.timeoutMs) ? { timeoutMs: fix.timeoutMs } : {}),
    onEvent: (ev) => {
      if (ev.type === "thought") say({ type: "thought", text: ev.text });
      // A draft is shown as soon as it is stored; a failed upload never costs the photo.
      if (ev.type === "draft") draftJobs.push(keepDraft({ deps, pid: item.pid, genId, n: ev.n, draft: ev.draft, draftFiles, say }));
    },
  });
  await Promise.all(draftJobs);
  // The original given back (Junid, 20 Nov): never stored, never shown — the caller cleans the input and tries again.
  await refuseEcho({ out: gen.buffer, raw, sent: orig, plate, usage: gen.usage });

  // ── THE PHOTO IS PAID FOR. From here nothing may lose it: every step is
  // retried, and if the finishing step itself fails the photo is kept exactly
  // as Gemini made it. A failure below is marked `paid` for the caller.
  say({ type: "status", text: "Finishing the photo…" });
  let generated, gm = {}, finishNote = null, measured = gen.buffer, uncorrected = null, correction = null, note = null, placedSpec = null;
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    // An answer that is not a readable image is not a photo: it is never stored or shown as one.
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    let out, mime = "image/jpeg";
    // THE ONE FINISHING STEP (20 Nov 2026): the master at the model's full resolution, JPEG q92 — for every caller.
    try { out = await toMaster(gen.buffer, plate); }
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
      generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.${mime === "image/jpeg" ? "jpg" : "png"}`, out, mime));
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
    measurements = await objectiveMeasurements({ kind, out: measured, outBox: expectedBox(kind, placedSpec || effSpec, correction?.placed?.shoe || null), exclude: [], plate: plate.buffer, src: orig, srcBox: SOURCE_BOX, checker: null });
  } catch { /* no numbers for this one */ }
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
    draftFiles: kept, usage: gen.usage || null, measurements,
    trace: {
      promptText: prompt.text, inputs, layers: Object.fromEntries(layersUsed.map((k) => [k, true])),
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
export async function generate({ item, product, genId, method = "full", provider = "gemini", look = null, input = "photo", placeNote = false, secondRef = null, deps, emit = () => {} }) {
  // THE STYLE KIT CATALOGUE (Junid, 20 Nov 2026): the kit for this product's catalogue category. A dedicated
  // kit with enabled reference photos (Caps, Perfumes, Bags, a sub-category …) drives the photo (generateKit);
  // a product that falls through to the house-style default keeps the request below, unchanged.
  let kit = null;
  if (deps.styleKitFor) {
    try { const k = await deps.styleKitFor(product || { categoryKey: item.categoryKey, name: item.name }, item.pid); if (k?.dedicated && k.refs?.length) kit = k; }
    catch (e) { deps.log?.(`the Style Kit could not be read (${String(e.message).slice(0, 80)}) — using the house look`); }
  }
  // THE FIDELITY GATE (Junid, 29 Nov 2026, third brief — replaces that morning's "no automatic check"): every
  // photo is compared with its source by one cheap vision call; failed → ONE more generation told the reason;
  // failed again → "AI photo rejected", nothing is kept and the app photo is used. A cut-out is never a photo.
  // A model that hands back the staff photo is still refused (never shown as a photo).
  const run = (fix = null) => (kit
    // (A kit in the clothing family, or a garment routed to another kit, gets the garment wording.)
    ? generateKit({ item, product, genId: fix ? `${genId}-fix` : genId, kit, input, placeNote, secondRef, garment: isGarment(product || { categoryKey: item.categoryKey }), fix, deps, emit })
    : look && staging.hasStaging(look)
      ? generateOther({ item, product, genId: fix ? `${genId}-fix` : genId, kind: look, input, placeNote, fix, deps, emit })
      : generateOne({ item, product, genId: fix ? `${genId}-fix` : genId, method, provider, input, placeNote, secondRef, fix, deps, emit }));
  const startedMs = Date.now();
  const first = withKit(await run(), kit);
  // (Split places the product by code from Gemini's own cut-out — judged like any other photo.)
  return fidelityGate({ first, again: async (fix) => withKit(await run(fix), kit), item, product, deps, emit, startedMs });
}

// ── THE FIDELITY GATE ───────────────────────────────────────────────────────
export const AI_REJECTED = "AI photo rejected";
// The callables run for at most 540 s: the retry is only started while there is clearly time for it to finish.
// The retry is started only with at least FIDELITY_RETRY_MIN_MS left before the 540 s limit (less a margin for
// its check and the landing), and its image call is held to what is left.
export const CALLABLE_LIMIT_MS = 540_000;
export const FIDELITY_TAIL_MS = 90_000;
export const FIDELITY_RETRY_MIN_MS = 120_000;
export const FIDELITY_RETRY_BUDGET_MS = CALLABLE_LIMIT_MS - FIDELITY_TAIL_MS - FIDELITY_RETRY_MIN_MS;
/** Every attempt failed (or could not be checked): nothing is kept; the item uses the app photo. */
export function aiRejection(reason, { paid = [], fidelity = null } = {}) {
  const r = new StudioRefusal(`${AI_REJECTED} — ${reason}; the app photo is used`);
  r.aiRejected = true; r.aiReason = reason; r.wastedUsages = paid; r.usage = null; r.fidelity = fidelity;
  return r;
}
const shortCheck = (c) => JSON.parse(JSON.stringify({ checked: !!c.checked, pass: !!c.pass, failed: c.failed && c.failed.length ? c.failed : undefined, reason: c.reason || undefined }));

export async function fidelityGate({ first, again, item, product, deps, emit = () => {}, startedMs = Date.now(), clockMs = () => Date.now() }) {
  if (!first?.generated?.url) return first;
  // No check wired: only a unit test of the generator alone. Both production callers pass kit:true, which wires
  // it (studioKitDeps) — test/studio.test.cjs pins that — and say so in the log if it is ever missing.
  if (!deps.fidelityCheck) { deps.log?.("NO FIDELITY CHECK WIRED — the photo is unchecked"); return first; }
  const say = (text) => { try { emit({ type: "status", text }); } catch { /* view only */ } };
  const name = product?.name || item?.name || "";
  // Reads are retried before a photo is ever rejected for them (a blip is not a verdict).
  let raw = null;
  try { raw = (await withRetries(() => deps.fetchBytes(originalUrlOf(item, product)), { tries: 3 })).buffer; } catch { raw = null; }
  // One check; a check that could not run is tried once more before it counts.
  const check = async (res) => {
    if (!raw) return { checked: false, pass: false, reason: "the source photo could not be read for the check" };
    let gen;
    try { gen = (await withRetries(() => deps.fetchBytes(res.generated.url), { tries: 3 })).buffer; } catch { return { checked: false, pass: false, reason: "the new photo could not be read back for the check" }; }
    for (let k = 0; k < 2; k++) {
      let c;
      try { c = await deps.fidelityCheck(raw, gen, { name }); } catch (e) { c = { checked: false, pass: false, reason: String(e?.message || e).slice(0, 80) }; }
      if (c.checked) return c;
      if (k === 1) return c;
    }
  };
  say("Checking it is the same product: cut, pockets, closures, details and colour…");
  const c1 = await check(first);
  const attempts = [shortCheck(c1)];
  if (c1.checked && c1.pass) return { ...first, fidelity: { verdict: "pass", attempts } };
  const paid = [...(first.wastedUsages || []), first.usage || null];
  deps.log?.(`fidelity: attempt 1 ${c1.checked ? `failed [${(c1.failed || []).join(", ")}] ${c1.reason}` : `could not be checked (${c1.reason})`}`);
  // A check that cannot run cannot be fixed by another photo: rejected at once (automated or not at all).
  if (!c1.checked) throw aiRejection("it could not be checked automatically", { paid, fidelity: { verdict: "rejected", attempts } });
  if (clockMs() - startedMs >= FIDELITY_RETRY_BUDGET_MS) throw aiRejection(c1.reason || "it changed the product", { paid, fidelity: { verdict: "rejected", attempts, retry: "no time" } });
  say("It changed the product — making it once more, told what to keep…");
  let second;
  const timeoutMs = CALLABLE_LIMIT_MS - FIDELITY_TAIL_MS - (clockMs() - startedMs);
  try { second = await again({ note: fidelityFixNote(c1), timeoutMs }); }
  catch (e) {
    // A refusal or the original handed back: the product is still not shown right → rejected. Anything else (credit
    // run out, the pause switch, the service busy) is said as itself, with every image already paid for booked.
    if (!(e.studioRefusal || e.echo)) { e.wastedUsages = [...paid, ...(e.wastedUsages || [])]; throw e; }
    paid.push(...(e.wastedUsages || []), ...(e.paid || e.echo ? [e.usage || null] : []));
    attempts.push({ error: String(e?.message || e).slice(0, 120) });
    throw aiRejection(c1.reason || "it changed the product", { paid, fidelity: { verdict: "rejected", attempts } });
  }
  const c2 = await check(second);
  attempts.push(shortCheck(c2));
  if (c2.checked && c2.pass) return { ...second, fidelity: { verdict: "pass", retried: true, attempts }, wastedUsages: [...paid, ...(second.wastedUsages || [])] };
  paid.push(...(second.wastedUsages || []), second.usage || null);
  deps.log?.(`fidelity: attempt 2 ${c2.checked ? `failed [${(c2.failed || []).join(", ")}] ${c2.reason}` : `could not be checked (${c2.reason})`}`);
  throw aiRejection(c2.checked ? (c2.reason || "it changed the product") : "it could not be checked automatically", { paid, fidelity: { verdict: "rejected", attempts } });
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
export async function generateKit({ item, product, genId, kit, input = "photo", placeNote = false, secondRef = null, garment = false, fix = null, deps, emit = () => {} }) {
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  const { generation } = deps;
  const model = generation.imageModel;
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  say({ type: "status", text: `Reading the original photo… (Style Kit: ${kit.label})` });
  const { raw, orig } = await sourceFor({ deps, originalUrl, input, say });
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
  // A garment: THE SAME GARMENT first, then the kit's prompt, then the frame — no condition clause (29 Nov 2026, see prompt.mjs).
  const promptText = (garmentKit
    ? [GARMENT_FIDELITY, kit.prompt, name ? `The product is: ${name}.` : "", GARMENT_KEEP, fix?.note || ""]
    : [kit.prompt, name ? `The product is: ${name}.` : "", fix?.note || "", deps.conditionClause]).filter(Boolean).join("\n\n");
  const parts = [
    textPart(promptText),
    ...(placeNote ? [textPart("The PRODUCT photo below is a cut-out on plain white, NOT a finished photo: place this exact item in the reference scene.")] : []),
    textPart("PRODUCT — the real item to photograph:"), imagePart(orig),
    ...(ref2 ? [textPart(SECOND_REF_LABEL), imagePart(ref2)] : []),
    ...(box ? [textPart("PRODUCT'S BOX — reproduce this exact box:"), imagePart(box)] : []),
    textPart(KIT_REFS_LABEL), ...refsJ.map((r) => imagePart(r)),
  ];
  const rm = await sharp(kit.refs[0]).metadata().catch(() => ({}));
  const frame = rm.width && rm.height ? { width: rm.width, height: rm.height } : { width: 1, height: 1 };
  const imageConfig = { aspectRatio: closestAspect(frame.width, frame.height), imageSize: generation.imageSize };
  say({ type: "status", text: "Gemini is working…" });
  const gen = await deps.image(model, parts, imageConfig, { ...(Number.isFinite(generation.temperature) ? { temperature: generation.temperature } : {}), ...(Number.isFinite(fix?.timeoutMs) ? { timeoutMs: fix.timeoutMs } : {}), onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  await refuseEcho({ out: gen.buffer, raw, sent: orig, plate: null, usage: gen.usage });
  say({ type: "status", text: "Finishing the photo…" });
  let generated, gm = {};
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    // THE ONE FINISHING STEP: full resolution, JPEG q92, cropped (never stretched) to the asked frame.
    const out = await toMaster(gen.buffer, { width: RATIOS[imageConfig.aspectRatio] * 1000, height: 1000 });
    const stamp = deps.now();
    generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.jpg`, out, "image/jpeg"));
  } catch (e) { e.paid = true; e.usage = gen.usage || null; throw e; }
  return {
    generated, kind: `kit-${kit.kit}`, method: "full", provider: "gemini", model, input,
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: `stylekit-${kit.kit}`, layersUsed: [], box: box ? { mode: "own", brand: null, source: "own" } : null, draftFiles: [], usage: gen.usage || null, measurements: null,
    trace: { promptText, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null, resolution: gm.width ? { width: gm.width, height: gm.height } : null, styleKit: { kit: kit.kit, refIds: kit.refIds || [] } },
  };
}

// ── THE CLEANED INPUT AND THE ECHO CHECK (20 Nov 2026) ──────────────────────
export const PLACE_NOTE = "PLACE IT ON THE BACKDROP: the GARMENT PHOTO below is a cut-out on plain white, NOT a finished photo. Hang this exact garment on the fence of the BACKGROUND PLATE as the brief above says — the result is the plate with the garment on it, never the cut-out on white and never the photo it was cut from.";
// For a garment (29 Nov 2026): the cut-out is the garment's DESIGN, not its fabric as photographed — "this exact
// garment" made Gemini copy the cut-out's creases.
export const GARMENT_PLACE_NOTE = "PLACE IT ON THE BACKDROP: the GARMENT PHOTO below is the real garment cut out on plain white, NOT a finished photo. Hang THIS garment on the fence of the BACKGROUND PLATE as THE FIRST RULE above says — the same cut, silhouette, width, length, pockets, closures, drawstrings, seams, details and colour — with only its handling wrinkles steamed out. Never the cut-out on white, never the photo it was cut from, never a different garment.";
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
export async function refuseEcho({ out, raw, sent, plate, usage }) {
  let d = null;
  try { d = Math.min(await picDiff(out, raw), sent ? await picDiff(out, sent) : Infinity); } catch { return; }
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
export async function sourceFor({ deps, originalUrl, input, say = () => {}, preferCutout = false }) {
  const raw = (await deps.fetchBytes(originalUrl)).buffer;
  const wantCutout = input === "cutout" || (preferCutout && input === "photo" && !!deps.cutout);
  if (!wantCutout) return { raw, orig: await forModel(raw) };
  say({ type: "status", text: "Cutting the product out of the photo…" });
  const c = deps.cutout ? await deps.cutout(raw).catch(() => null) : null;
  if (!c?.png && input !== "cutout") { deps.log?.("no clean cut-out — sending the staff photo"); return { raw, orig: await forModel(raw) }; }
  if (!c?.png) { const e = new StudioRefusal("the product could not be cut out of its photo cleanly"); e.noCutout = true; throw e; }
  const solid = await cleanCutout(c.png);
  const m = await sharp(solid).metadata();
  const pad = Math.round(Math.max(m.width, m.height) * 0.06);
  const white = await sharp(solid).flatten({ background: "#ffffff" }).extend({ top: pad, bottom: pad, left: pad, right: pad, background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
  return { raw, orig: await forModel(white), cutout: true };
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
export async function generateOther({ item, product, genId, kind, input = "photo", placeNote = false, fix = null, deps, emit = () => {} }) {
  const say = (ev) => { try { emit(ev); } catch { /* the card's view never affects the generation */ } };
  const { generation } = deps;
  const model = generation.imageModel;
  const st = staging.stagingFor(kind);
  const originalUrl = originalUrlOf(item, product);
  if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
  const plate = await deps.loadPlateFile(st.plate);
  say({ type: "status", text: "Reading the original photo…" });
  const { raw, orig } = await sourceFor({ deps, originalUrl, input, say });
  let box = null;
  if (kind === "perfume" && product?.photoBoxUrl) { try { box = await forModel((await deps.fetchBytes(product.photoBoxUrl)).buffer); } catch { box = null; } }
  const promptText = staging.promptFor(kind, { hasBox: !!box, conditionClause: deps.conditionClause });
  const plateJ = plate.forModel || await forModel(plate.buffer);
  const parts = [textPart(promptText), ...(fix?.note ? [textPart(fix.note)] : []), imagePart(plateJ), ...(placeNote ? [textPart(PLACE_NOTE)] : []), imagePart(orig), ...(box ? [imagePart(box)] : [])];
  const imageConfig = { aspectRatio: closestAspect(plate.width, plate.height), imageSize: generation.imageSize };
  say({ type: "status", text: "Gemini is working…" });
  const gen = await deps.image(model, parts, imageConfig, { ...(Number.isFinite(generation.temperature) ? { temperature: generation.temperature } : {}), ...(Number.isFinite(fix?.timeoutMs) ? { timeoutMs: fix.timeoutMs } : {}), onEvent: (ev) => { if (ev && ev.type === "thought" && ev.text) say({ type: "thought", text: ev.text }); } });
  await refuseEcho({ out: gen.buffer, raw, sent: orig, plate, usage: gen.usage });
  say({ type: "status", text: "Finishing the photo…" });
  let generated, gm = {};
  try {
    gm = await sharp(gen.buffer).metadata().catch(() => ({}));
    if (!gm.width || !gm.height) throw new Error("the image model's answer was not a readable image");
    const out = await toMaster(gen.buffer, plate);
    const stamp = deps.now();
    generated = await withRetries(() => deps.upload(`products/${item.pid}/new_arrivals/gen_${stamp}.jpg`, out, "image/jpeg"));
  } catch (e) { e.paid = true; e.usage = gen.usage || null; throw e; }
  return {
    generated, kind, look: kind, plateFile: st.plate, method: "full", provider: "gemini", model, input,
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: `staging-${kind}`, layersUsed: [], box: null, draftFiles: [], usage: gen.usage || null, measurements: null,
    trace: { promptText, request: gen.request || null, usage: gen.usage || null, requestMs: gen.requestMs ?? null, resolution: gm.width ? { width: gm.width, height: gm.height } : null },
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
