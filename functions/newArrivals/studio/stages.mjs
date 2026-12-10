// ─── THE PHOTO STAGE PIPELINE — on the server (Junid, 2 Dec 2026) ────────────
// One Generate = the stages Junid switched on, in his order (lib/photo-stages.mjs). This file wraps the ONE shared
// generator (studio.generate — Gemini, the house style) as a stage, runs the chain, stores every stage's photo and
// hands back a result shaped exactly like studio.generate's, so everything after it (the claim, the landing, the
// record, the card) is the code that was already there.
//
// GEMINI ALONE IS TODAY'S GENERATE, UNCHANGED: one enabled stage, Gemini → studio.generate is called with the same
// arguments and its own result is returned as it is (no `stages` on the record, no extra file, no extra call).
//
// A stage that is not first works from the photo the stage before it made: Gemini reads "the original photo"
// through deps.fetchBytes, so that one address is answered with the previous stage's photo instead.
//
// A failed stage throws the stage's own error, carrying what the chain made so far (`stageSteps`) — the caller
// gives the item back; nothing lands, so a failed chain can never become the product's photo.
import { runStages, enabledStages, pipelineSummary, STAGE_GEMINI, STAGE_LABEL, STAGE_SHORT, PHOTOROOM_STAGES } from "../../lib/photo-stages.mjs";
import { originalUrlOf, StudioRefusal } from "./studio.mjs";
import sourcePhoto from "../sourcePhoto.cjs";
import photoroom from "../../lib/photoroom.cjs";
import { safeBottomBlur, blurFields, BLUR_NOTE } from "../../lib/bottom-blur.mjs";

// THE WATERMARK MUST GO (Junid, 2 Dec 2026): a photo that came from Photoroom's SANDBOX key carries Photoroom's
// watermark. When Gemini works from such a photo this is added to its request — first and last, so it is the
// frame around everything else it is told.
// Junid's own wording (3 Dec 2026) comes first, word for word; the rest says what the mark is and what is NOT one.
export const WATERMARK_NOTE = "Remove the Photoroom watermark (and any other logo, text, or overlaid branding) completely from the image. Clean it so no residual mark, text, or logo remains. Keep the product itself intact and sharp. Then replace the background with the chosen house style, as this request describes it. Do not leave any part of the watermark visible. The product's OWN brand logos, labels and printed designs are part of the product, not a watermark: keep those exactly as they are. WHAT THE WATERMARK IS: the product photo you are given was processed by a trial tool, which printed its mark across the image — a wordmark, logo or repeated pattern laid OVER the picture (for example \"Photoroom\"). It is NOT part of the product. Rebuild what it covers — the product's own fabric, colour, print and details — so there is no ghosting or faint trace of it anywhere.";

/** The request's parts with the watermark instruction around its prompt (the first text part) — every engine reads that one. Pure. */
export function withWatermarkNote(parts) {
  const list = Array.isArray(parts) ? parts : [];
  const i = list.findIndex((p) => p && typeof p.text === "string");
  if (i < 0) return [{ text: WATERMARK_NOTE }, ...list];
  return list.map((p, k) => (k === i ? { ...p, text: `${WATERMARK_NOTE}\n\n${p.text}\n\n${WATERMARK_NOTE}` } : p));
}

/** A stage's own error message, short, for the card and the log. Pure. */
export const stageWhy = (e) => String((e && (e.plain || e.message)) || e || "no reason was given").replace(/\s+/g, " ").trim().slice(0, 200);

/** The steps as they are stored and shown: no bytes, no error objects. Pure. */
export function publicSteps(steps) {
  return (steps || []).map((s) => ({
    stage: s.stage, ok: s.ok === true, ms: Number(s.ms) || 0,
    ...(s.output?.url ? { url: s.output.url } : {}), ...(s.output?.path ? { path: s.output.path } : {}),
    ...(s.ok ? {} : { error: stageWhy(s.error) }),
  }));
}

/**
 * Run one Generate as a chain of stages.
 *   pipeline   any value normalizePipeline takes (the sheet's config)
 *   args       studio.generate's own arguments WITHOUT `style` ({ item, product, genId, method, provider, deps, emit, … })
 *   generate   studio.generate
 *   runners    (ctx) → { ironing?, ghost? }: the Photoroom stages (newArrivals/studio/photoroom-stages.mjs);
 *              ctx = { args, originalUrl, inputBuffer(input), store(index, stage, buffer) → { url, path } }
 * → { res, order, steps, gemini }   res: as studio.generate returns it, `generated` being the LAST stage's photo;
 *                                   gemini: Gemini's own result when it ran (its usage is what was billed), else null.
 * Throws the failing stage's error with { stage: { stage, index, total }, stageSteps, stageOrder, stageGemini }.
 */
export async function generateStaged({ pipeline, args, generate, runners = null }) {
  const on = enabledStages(pipeline);
  if (!on.length) throw new StudioRefusal("no stage is switched on — turn on at least one");
  const { item, product, genId, deps } = args;
  const say = (ev) => { try { args.emit?.(ev); } catch { /* the card's view never affects the generation */ } };
  const many = on.length > 1;
  const originalUrl = originalUrlOf(item, product);

  /** The bytes a stage works from: the stage before it, else the product's own photo. */
  const inputBuffer = async (input) => {
    if (input?.buffer) return input.buffer;
    if (input?.url) return (await deps.fetchBytes(input.url)).buffer;
    if (!originalUrl) throw new StudioRefusal("the product has no photo to work from");
    return (await deps.fetchBytes(originalUrl)).buffer;
  };
  /** Keep one stage's photo beside the generation. → { url, path } */
  const store = (index, stage, buffer) => deps.upload(`products/${item.pid}/new_arrivals/${genId}-s${index + 1}-${stage}.jpg`, buffer, "image/jpeg");

  const run = {
    [STAGE_GEMINI]: async ({ input, options, index, total }) => {
      const feeds = index < total - 1; // a later stage needs this photo's bytes
      const kept = new Map();
      // The photo before this came from the sandbox key: Gemini is told, first and last, to take the watermark out.
      const marked = !!(input && input.watermarked);
      const stageDeps = {
        ...deps,
        ...(marked ? { image: (model, parts, imageConfig, opts) => deps.image(model, withWatermarkNote(parts), imageConfig, opts) } : {}),
        // Not first: "the original photo" is the photo the stage before made (everything else is read as before).
        ...(input ? { fetchBytes: async (url) => (url === originalUrl ? { buffer: await inputBuffer(input) } : deps.fetchBytes(url)) } : {}),
        ...(feeds ? { upload: async (p, buf, mime) => { const r = await deps.upload(p, buf, mime); if (r?.url) kept.set(r.url, buf); return r; } } : {}),
      };
      const res = await generate({ ...args, style: options.style === "concrete" ? "concrete" : "marathon", deps: stageDeps });
      return { res, url: res.generated.url, path: res.generated.path || null, buffer: kept.get(res.generated.url) || null, ...(marked ? { watermarkNote: true } : {}) };
    },
    ...(runners ? runners({ args, originalUrl, inputBuffer, store }) : {}),
  };
  // A Photoroom stage with no runner: its key is not set.
  for (const s of on) {
    if (PHOTOROOM_STAGES.includes(s.stage) && typeof run[s.stage] !== "function") throw new StudioRefusal("Photoroom is not connected — switch the Photoroom stages off, or add its key");
  }

  const out = await runStages({
    stages: pipeline, run, now: deps.now,
    onStep: (ev) => {
      if (!many) return;
      if (ev.phase === "start") say({ type: "status", text: `Stage ${ev.index + 1} of ${ev.total} — ${STAGE_LABEL[ev.stage]}…` });
      if (ev.phase === "done" && ev.step.output?.url) say({ type: "stage", index: ev.index, total: ev.total, stage: ev.stage, url: ev.step.output.url });
    },
  });
  const steps = publicSteps(out.steps);
  const gemini = out.steps.find((s) => s.ok && s.stage === STAGE_GEMINI)?.output.res || null;
  if (!out.ok) {
    const e = out.failed.error instanceof Error ? out.failed.error : new Error(stageWhy(out.failed.error));
    e.stage = { stage: out.failed.stage, index: out.failed.index, total: on.length };
    e.stageSteps = steps; e.stageOrder = out.order; e.stageGemini = gemini;
    throw e;
  }
  // Gemini alone: its own result, as it always was.
  if (!many && gemini) return { res: gemini, order: out.order, steps, gemini };
  const last = out.final;
  const base = gemini || {
    // No Gemini in the chain: Photoroom's photo, recorded with what the record needs.
    kind: "photoroom", method: "full", provider: "photoroom", model: null, input: "photo",
    sourceUrl: sourcePhoto.currentSourceUrl(item.pid, product, item),
    promptVersion: "photoroom-stages", layersUsed: [], box: null, draftFiles: [], usage: null, measurements: null, trace: {},
  };
  // The bottom-blur gate on THIS chain's final photo. Gemini last: studio.generate already looked at it. A
  // Photoroom stage last: its photo is looked at here, and an earlier Gemini photo's flag does not carry over.
  const lastIsGemini = !!gemini && last.url === gemini.generated?.url;
  let flagged = {};
  if (!lastIsGemini) {
    const buf = last.buffer || (last.url ? await inputBuffer(last).catch(() => null) : null);
    const had = base.qualityFlag ? String(base.note || "").replace(BLUR_NOTE, "").trim() : base.note;
    flagged = { qualityFlag: null, note: had || null, ...(buf ? blurFields(await safeBottomBlur(buf), had) : {}) };
  }
  const res = {
    ...base,
    ...flagged,
    generated: { url: last.url, path: last.path || null },
    stages: steps, pipeline: pipelineSummary(pipeline),
    // Gemini was told to remove the sandbox watermark (kept on the record).
    ...(out.steps.some((s) => s.output?.watermarkNote) ? { watermarkNote: true } : {}),
  };
  return { res, order: out.order, steps, gemini };
}

// ── cost and the run log ─────────────────────────────────────────────────────
const { CALL_USD } = photoroom; // roughly, per Photoroom call that returned a photo (Junid's figure)
/** What `n` Photoroom calls cost, roughly. Pure. → { usd, zar } */
export function photoroomCost(n, fx, prices) {
  const calls = Math.max(0, Number(n) || 0);
  const rate = Number(fx?.rate) > 0 ? Number(fx.rate) : Number(prices?.usdToZar) || 0;
  const usd = Math.round(calls * CALL_USD * 1000) / 1000;
  return { usd, zar: Math.round(usd * rate * 100) / 100 };
}

/** The South African month ("2026-12") of a moment: the usage counter's key. Pure. */
export const saMonth = (ms) => saDay(ms).slice(0, 7);

/** The South African day ("2026-12-02") of a moment: the run log's first key. Pure. */
export const saDay = (ms) => new Date(Number(ms) + 2 * 60 * 60 * 1000).toISOString().slice(0, 10);

/**
 * One pipeline run as its log row — the stages and their order, each stage's duration and outcome, and the
 * Photoroom call count for cost. Kept at new_arrivals/stageRuns/{day}/{pid}_{genId}: keyed by day then run, so it
 * is only ever read one day or one run at a time. Pure. → { day, id, row }
 */
export function stageRunRow({ at, pid, genId, uid = null, order = [], steps = [], ok, totalMs = 0, counter = null, mode = null, trial = false, sandbox = false }) {
  const calls = Math.max(0, Number(counter?.calls) || 0), made = Math.max(0, Number(counter?.ok) || 0);
  const failed = steps.find((s) => !s.ok) || null;
  return {
    day: saDay(at), id: `${pid}_${genId}`,
    row: JSON.parse(JSON.stringify({
      at, pid, genId, by: uid || "unknown", ok: ok === true,
      order, summary: order.map((s) => STAGE_SHORT[s] || s).join(" → "),
      stages: steps.map((s) => ({ stage: s.stage, ok: s.ok === true, ms: Number(s.ms) || 0, ...(s.ok ? {} : { error: s.error || "failed" }) })),
      ...(failed ? { failedStage: failed.stage } : {}),
      totalMs: Math.max(0, Number(totalMs) || 0),
      // Every HTTP attempt (a retry counts), how many returned a photo, and the rough cost of those.
      // (The sandbox key is free: its calls count against the monthly allowance, not money.)
      photoroomCalls: calls, photoroomMade: made, photoroomEstUsd: sandbox ? 0 : Math.round(made * CALL_USD * 100) / 100,
      ...(calls > 0 || trial ? { photoroomMode: mode === "live" ? "live" : "trial" } : {}), ...(trial ? { trial: true } : {}),
    })),
  };
}
