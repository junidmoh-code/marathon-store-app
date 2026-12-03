// ─── THE PHOTO STAGE PIPELINE — the engine (Junid, 2 Dec 2026) ───────────────
// Generate is a chain of stages: Gemini (the house style), Photoroom Ironing, Photoroom Ghost Mannequin. Each is on
// or off, in the order Junid set on the sheet; whatever is on runs in that order, each stage's photo feeding the
// next, and every stage's photo is kept. A TRIAL: he is comparing orders before choosing a default.
//
// THE CONFIG IS ONE VALUE: { v: 1, stages: [{ stage, enabled, options }] } — always all three stages, once each, in
// the order shown. Junid's last one is kept per person; a future "default pipeline" is that same single value.
//
// Pure: no Node, no Firebase, no image library — the server (newArrivals/studio/stages.mjs) and the sheet
// (src/components/shared/LookAsk.jsx) both read this file.

export const STAGE_GEMINI = "gemini";
export const STAGE_IRONING = "ironing";
export const STAGE_GHOST = "ghost";
export const STAGE_IDS = Object.freeze([STAGE_GEMINI, STAGE_IRONING, STAGE_GHOST]);
/** The stages Photoroom runs (they need its key). */
export const PHOTOROOM_STAGES = Object.freeze([STAGE_IRONING, STAGE_GHOST]);
/** The row's name on the sheet. */
export const STAGE_LABEL = Object.freeze({ gemini: "Gemini", ironing: "Photoroom Ironing", ghost: "Photoroom Ghost Mannequin" });
/** The short name in the order line and under a thumbnail. */
export const STAGE_SHORT = Object.freeze({ gemini: "Gemini", ironing: "Ironing", ghost: "Ghost" });
/** How a failure names its stage: "Ghost mannequin failed: …". */
export const STAGE_FAIL = Object.freeze({ gemini: "Gemini", ironing: "Ironing", ghost: "Ghost mannequin" });

const STYLES = ["marathon", "concrete"];
const optionsOf = (stage, o) => {
  const src = o && typeof o === "object" ? o : {};
  // Gemini carries the house style (Marathon unless exactly "concrete"); the Photoroom stages have no options yet.
  if (stage === STAGE_GEMINI) return { style: STYLES.includes(src.style) && src.style === "concrete" ? "concrete" : "marathon" };
  return {};
};

// PHOTOROOM'S TWO KEYS (Junid, 2 Dec 2026 addendum): "trial" = the free SANDBOX key (its photos carry Photoroom's
// watermark — for judging only, never for use), "live" = the paid key. The pipeline carries which one a run uses.
export const MODE_TRIAL = "trial";
export const MODE_LIVE = "live";
export const PHOTOROOM_MODES = Object.freeze([MODE_TRIAL, MODE_LIVE]);
export const MODE_LABEL = Object.freeze({ trial: "Trial", live: "Live" });
/** The sandbox plan's monthly allowance (images). */
export const TRIAL_MONTHLY_LIMIT = 1000;
/** What a trial result is called, everywhere it is shown. */
export const TRIAL_BADGE = "TRIAL — not for use";
const modeIn = (raw) => (raw && raw.mode === MODE_LIVE ? MODE_LIVE : MODE_TRIAL);

/** Today's behaviour as a pipeline: Gemini alone, in `style`. Pure. */
export const geminiOnly = (style = "marathon") => ({
  v: 1, mode: MODE_TRIAL,
  stages: STAGE_IDS.map((stage) => ({ stage, enabled: stage === STAGE_GEMINI, options: optionsOf(stage, stage === STAGE_GEMINI ? { style } : null) })),
});
export const DEFAULT_PIPELINE = Object.freeze(geminiOnly());
/** The layout the sheet STARTS on, before Junid has set his own: Photoroom Ironing → Gemini, Ghost off, Trial. */
export const STARTING_PIPELINE = Object.freeze({
  v: 1, mode: MODE_TRIAL,
  stages: [STAGE_IRONING, STAGE_GEMINI, STAGE_GHOST].map((stage) => ({ stage, enabled: stage !== STAGE_GHOST, options: optionsOf(stage, null) })),
});

/**
 * Any stored or sent value → a well-formed pipeline: every known stage exactly once, in the order given (unknown
 * and repeated rows dropped, missing ones added at the end, switched off), options cleaned. Never throws. Pure.
 */
export function normalizePipeline(raw) {
  const rows = raw && Array.isArray(raw.stages) ? raw.stages : Array.isArray(raw) ? raw : null;
  if (!rows) return geminiOnly();
  const seen = new Set();
  const stages = [];
  for (const r of rows) {
    const stage = r && typeof r === "object" ? r.stage : null;
    if (!STAGE_IDS.includes(stage) || seen.has(stage)) continue;
    seen.add(stage);
    stages.push({ stage, enabled: r.enabled === true, options: optionsOf(stage, r.options) });
  }
  for (const stage of STAGE_IDS) if (!seen.has(stage)) stages.push({ stage, enabled: false, options: optionsOf(stage, null) });
  return { v: 1, mode: modeIn(raw), stages };
}
/** Which Photoroom key the pipeline uses: "trial" (sandbox) unless exactly "live". Pure. */
export const modeOf = (p) => modeIn(p);
/** The pipeline with its Photoroom key set to `mode`. Pure. */
export const setMode = (p, mode) => ({ ...normalizePipeline(p), mode: mode === MODE_LIVE ? MODE_LIVE : MODE_TRIAL });

/** The stages that will run, in order. Pure. */
export const enabledStages = (p) => normalizePipeline(p).stages.filter((s) => s.enabled);
/** "Ironing → Gemini → Ghost" (empty when nothing is on). Pure. */
export const pipelineSummary = (p) => enabledStages(p).map((s) => STAGE_SHORT[s.stage]).join(" → ");
/** Gemini alone — exactly today's Generate. Pure. */
export const isGeminiOnly = (p) => { const on = enabledStages(p); return on.length === 1 && on[0].stage === STAGE_GEMINI; };
/** Does it call Photoroom? Pure. */
export const usesPhotoroom = (p) => enabledStages(p).some((s) => PHOTOROOM_STAGES.includes(s.stage));
/** The Gemini row's house style ("marathon" | "concrete"), whether or not Gemini is on. Pure. */
export const geminiStyleOf = (p) => (normalizePipeline(p).stages.find((s) => s.stage === STAGE_GEMINI)?.options.style === "concrete" ? "concrete" : "marathon");

/** The pipeline with row `from` moved to position `to`. Pure. */
export function moveStage(p, from, to) {
  const n = normalizePipeline(p);
  if (!(from >= 0 && from < n.stages.length) || !(to >= 0 && to < n.stages.length) || from === to) return n;
  const stages = n.stages.slice();
  const [row] = stages.splice(from, 1);
  stages.splice(to, 0, row);
  return { ...n, stages };
}
/** The tiles of the stage sheet, in the order they are shown (3 Dec 2026): tap = on with the next number, tap again = off. */
export const TILE_ORDER = Object.freeze([STAGE_IRONING, STAGE_GHOST, STAGE_GEMINI]);
/**
 * A tile tapped. Off → on: it runs AFTER everything already on (it takes the next number). On → off: it leaves the
 * run and the numbers after it close up. The order of the others never changes. Pure.
 */
export function tapStage(p, stage) {
  const n = normalizePipeline(p);
  const row = n.stages.find((s) => s.stage === stage);
  if (!row) return n;
  const others = n.stages.filter((s) => s.stage !== stage);
  const on = others.filter((s) => s.enabled), off = others.filter((s) => !s.enabled);
  return { ...n, stages: row.enabled ? [...on, ...off, { ...row, enabled: false }] : [...on, { ...row, enabled: true }, ...off] };
}
/** The run number of each stage that is on ({ ironing: 1, gemini: 2 }); a stage that is off has none. Pure. */
export function stageNumbers(p) {
  const out = {};
  enabledStages(p).forEach((s, i) => { out[s.stage] = i + 1; });
  return out;
}
/** The pipeline with `stage` switched on/off. Pure. */
export const setStageEnabled = (p, stage, enabled) => { const n = normalizePipeline(p); return { ...n, stages: n.stages.map((s) => (s.stage === stage ? { ...s, enabled: enabled === true } : s)) }; };
/** The pipeline with the Gemini row's house style set. Pure. */
export const setGeminiStyle = (p, style) => { const n = normalizePipeline(p); return { ...n, stages: n.stages.map((s) => (s.stage === STAGE_GEMINI ? { ...s, options: optionsOf(STAGE_GEMINI, { style }) } : s)) }; };

/** "Ghost mannequin failed: the reason" — what Junid reads when a stage fails. Pure. */
export const stageFailureText = (stage, why) => `${STAGE_FAIL[stage] || stage} failed: ${String(why || "no reason was given").replace(/[.\s]+$/, "")}`;

/**
 * THE RUNNER. Runs the enabled stages in order; each gets the photo the one before it made (`input`, null for the
 * first: the product's own photo) and returns its own. Every finished stage's output is kept in `steps`, so a chain
 * that fails half-way still hands back what it made. It never throws for a stage's failure — the failing step
 * carries the error, and nothing after it runs.
 *
 *   stages    the pipeline (any value normalizePipeline takes)
 *   run       { [stage]: async ({ input, options, index, total, stage }) → output }   (output: whatever the caller keeps)
 *   now()     the clock, for each step's duration
 *   onStep    told as each stage starts ({ phase: "start" }) and ends ({ phase: "done" | "failed" }); never breaks the run
 *
 * → { ok, order, steps: [{ stage, index, ok, ms, output? , error? }], final, failed }
 *   final: the last stage's output (null on failure or when nothing is on); failed: the failing step or null.
 */
export async function runStages({ stages, run, now = () => Date.now(), onStep = null }) {
  const on = enabledStages(stages);
  const order = on.map((s) => s.stage);
  const tell = (ev) => { try { onStep?.(ev); } catch { /* the view never affects the run */ } };
  const steps = [];
  let input = null;
  for (let index = 0; index < on.length; index++) {
    const { stage, options } = on[index];
    const t0 = now();
    tell({ phase: "start", stage, index, total: on.length });
    let step;
    try {
      const fn = run && run[stage];
      if (typeof fn !== "function") throw new Error(`no runner for the ${stage} stage`);
      const output = await fn({ input, options, index, total: on.length, stage });
      if (output === null || output === undefined) throw new Error(`the ${stage} stage returned no photo`);
      step = { stage, index, ok: true, ms: Math.max(0, now() - t0), output };
    } catch (error) {
      step = { stage, index, ok: false, ms: Math.max(0, now() - t0), error };
    }
    steps.push(step);
    tell({ phase: step.ok ? "done" : "failed", stage, index, total: on.length, step });
    if (!step.ok) return { ok: false, order, steps, final: null, failed: step };
    input = step.output;
  }
  return { ok: steps.length > 0, order, steps, final: steps.length ? steps[steps.length - 1].output : null, failed: null };
}
