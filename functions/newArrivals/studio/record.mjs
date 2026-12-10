// ── WHAT IS KEPT OF EVERY GENERATION ────────────────────────────────────────
// The generation entry on the item (items/{pid}/generations/{genId}), the
// learning-log record (genlog/{code}) and the real cost, from the API's own
// token counts. The shapes are the Mac mini pipeline's (worker.generationEntry,
// genlog.genlogRecord, cost.costOf) for every field the card and the chain
// read. Not carried over: the checker's verdict and measurements (everything
// is manual), and the busy-tap list.
import crypto from "node:crypto";

export const GENSEQ = "new_arrivals/genSeq";
export const GENLOG = "new_arrivals/genlog";
export const THOUGHTS_LABEL = "Gemini's own account — not proof";
export const OPENAI_THOUGHTS_LABEL = "OpenAI gives no account of its work — its drafts only";
export const SEED_NOTE = "not set — the API picks";
export const RTDB_THOUGHTS_MAX = 4000;

/** 7 → "G-0007"; 4+ digits, zero-padded. Pure. */
export const formatCode = (n) => `G-${String(n).padStart(4, "0")}`;

const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
// RTDB rejects undefined (the SDK throws): a JSON round trip drops it.
const clean = (v) => JSON.parse(JSON.stringify(v ?? null));
const r3 = (x) => Math.round(x * 1000) / 1000;
const r2 = (x) => Math.round(x * 100) / 100;

// ── cost ─────────────────────────────────────────────────────────────────────
/** One call's usageMetadata as a priced row (image output tokens apart). Pure. */
export function usageRow(model, usage) {
  if (!usage) return null;
  // OpenAI's shape (gpt-image-1): input split into text and image tokens; the output is the image.
  if ("input_tokens" in usage || "output_tokens" in usage) {
    const d = usage.input_tokens_details || {};
    const imageIn = d.image_tokens || 0;
    return { model, prompt: d.text_tokens ?? Math.max(0, (usage.input_tokens || 0) - imageIn), imageIn, output: 0, imageOut: usage.output_tokens || 0, thoughts: 0 };
  }
  const imageOut = (usage.candidatesTokensDetails || []).filter((d) => d.modality === "IMAGE").reduce((n, d) => n + (d.tokenCount || 0), 0);
  return { model, prompt: usage.promptTokenCount || 0, output: Math.max(0, (usage.candidatesTokenCount || 0) - imageOut), imageOut, thoughts: usage.thoughtsTokenCount || 0 };
}

/** USD (and rand at `usdZar`) for usage rows, at config/prices.json list prices. Pure. */
export function costOf(rows, prices, usdZar = null) {
  let usd = 0;
  const unpriced = new Set();
  for (const r of rows) {
    const p = prices.models[r.model] || (unpriced.add(r.model), prices.models.default);
    usd += (r.prompt * p.input + (r.imageIn || 0) * (p.imageInput ?? p.input) + (r.output + r.thoughts) * p.output + r.imageOut * (p.imageOutput ?? p.output)) / 1e6;
  }
  return { usd, zar: usd * (usdZar ?? prices.usdToZar), calls: rows.length, unpriced: [...unpriced] };
}

/** The list-price estimate of ONE generation, used only when the API returned no usage. Pure. */
// Gemini 3 Pro Image bills a 1K/2K image as 1,120 output tokens and a 4K image as 2,000 (Google's list).
export const GEMINI_IMAGE_TOKENS = Object.freeze({ "1K": 1120, "2K": 1120, "4K": 2000 });
export function generationEstimateUsd(prices, model = "gemini-3-pro-image", imageSize = "2K") {
  const p = prices.models[model] || prices.models.default;
  // gpt-image-1 at 1024×1536, quality high: ~6,240 image tokens out, ~1,500 image tokens in (input_fidelity high), ~900 of text.
  if (/^gpt-image/.test(model)) return (6240 * (p.imageOutput ?? p.output) + 1500 * (p.imageInput ?? p.input) + 900 * p.input) / 1e6;
  return ((GEMINI_IMAGE_TOKENS[imageSize] || 1120) * (p.imageOutput ?? p.output) + 9000 * p.input) / 1e6;
}

/**
 * The cost of one generation: REAL when the API reported usage (the day's
 * USD/ZAR rate), else the marked estimate. Pure.
 * → { usd, zar, usdZar, usdZarFallback?, estimated }
 */
export function generationCost({ model, usage, prices, fx, imageSize = "2K" }) {
  const live = Number(fx?.rate) > 0 && !fx.fallback;
  const usdZar = Number(fx?.rate) > 0 ? Number(fx.rate) : prices.usdToZar;
  const rate = { usdZar, ...(live ? {} : { usdZarFallback: true }) };
  const row = usageRow(model, usage);
  // Real only when the API counted the IMAGE's own tokens: without that split
  // an image would be priced as text, ten times too low.
  if (row && row.imageOut > 0) {
    const c = costOf([row], prices, usdZar);
    if (Number.isFinite(c.zar) && c.zar > 0) return { usd: r3(c.usd), zar: r2(c.zar), ...rate, estimated: false };
  }
  const usd = generationEstimateUsd(prices, model, imageSize);
  return { usd: r3(usd), zar: r2(usd * usdZar), ...rate, estimated: true };
}

/** What a call that made NO image still cost (its prompt and thinking tokens), in rand; 0 when unknown. Pure. */
export function failedCallZar({ model, usage, prices, fx }) {
  const row = usageRow(model, usage);
  if (!row) return 0;
  const zar = costOf([row], prices, Number(fx?.rate) > 0 ? Number(fx.rate) : prices.usdToZar).zar;
  return Number.isFinite(zar) && zar > 0 ? r2(zar) : 0;
}

// ── the generation entry ─────────────────────────────────────────────────────
/**
 * One kept generation, as the card and the chain read it. Pure.
 *   res: { generated: { url, path }, kind, method, layersUsed, promptVersion, packaging?, measurements? }
 */
export function generationEntry(res, { at, cost, model, reason, code = null, draftCount = 0 }) {
  const method = res.method === "split" ? "split" : "full";
  return clean({
    ...(code ? { code } : {}),
    url: res.generated.url, path: res.generated.path || null, at, model,
    // The product photo it was made from (the card says so when the product's photo has changed since).
    ...(res.sourceUrl ? { sourceUrl: res.sourceUrl } : {}),
    promptVersion: res.promptVersion,
    method,
    // Which engine made it: "gemini" or "openai" (older generations have none: Gemini).
    // "photoroom": a chain with no Gemini stage (the stage pipeline, 2 Dec 2026).
    provider: res.provider === "openai" ? "openai" : res.provider === "photoroom" ? "photoroom" : "gemini",
    // THE STAGE PIPELINE: every stage's photo, in the order run (the last is this generation's photo), and the order
    // in words. Absent on a Gemini-alone photo — its record is as it always was.
    ...(Array.isArray(res.stages) && res.stages.length ? { stages: res.stages, pipeline: res.pipeline || null } : {}),
    // How many Photoroom calls returned a photo for it (≈ $0.10 each, inside costUsd / costZar).
    ...(Number(res.photoroomCalls) > 0 ? { photoroomCalls: Number(res.photoroomCalls) } : {}),
    // TRIAL (the sandbox key, watermarked): for judging only — it can never be approved, picked or posted.
    ...(res.trial ? { trial: true } : {}), ...(res.photoroomMode ? { photoroomMode: res.photoroomMode } : {}),
    ...(res.watermarkNote ? { watermarkNote: true } : {}),
    // The look (Concrete: the fixed plate and its version); absent = Marathon.
    ...(res.style === "concrete" ? { style: "concrete", concretePlate: res.plate || null, plateVersion: res.plateVersion || null } : {}),
    // The house style, on every photo (Junid, 30 Nov 2026).
    houseStyle: res.style === "concrete" ? "concrete" : "marathon",
    ...(method === "split" ? (res.packaging ? { packaging: res.packaging } : {}) : { layers: Object.fromEntries((res.layersUsed || []).map((k) => [k, true])) }),
    how: { code: code || null, draftCount: Number(draftCount) || 0 },
    plate: res.kind ? `junid-${res.kind}` : null, kind: res.kind || null,
    // What Junid should know about this one (e.g. Split could not place it).
    ...(res.note ? { note: res.note } : {}),
    // "blurred_bottom" (11 Dec 2026): flagged by the gate — not approved by anything automatic.
    ...(res.qualityFlag ? { qualityFlag: res.qualityFlag } : {}),
    // The Style Kit that drove it (Catalogue, 20 Nov 2026), the drift check's answer, and the cut-out fallback.
    ...(res.styleKit ? { styleKit: res.styleKit } : {}),
    ...(res.drift ? { drift: res.drift } : {}),
    // The fidelity gate's verdict (29 Nov 2026): pass, whether it took the one retry, and each attempt's check.
    ...(res.fidelity ? { fidelity: res.fidelity } : {}),
    ...(res.driftFallback ? { driftFallback: res.driftFallback } : {}),
    // Footwear: placed on the fixed plate by code (true) or kept as Gemini made it (false); Gemini's own photo beside it.
    ...(res.corrected !== undefined ? { corrected: !!res.corrected } : {}),
    ...(res.uncorrected?.url ? { uncorrected: { url: res.uncorrected.url, path: res.uncorrected.path || null } } : {}),
    costUsd: cost.usd, costZar: cost.zar, costEstimated: !!cost.estimated, usdZar: cost.usdZar,
    // The day's rate could not be looked up: the configured rate was used.
    ...(cost.usdZarFallback ? { usdZarFallback: true } : {}),
    reason,
    // EVERYTHING IS MANUAL: a photo carries no verdict at all.
    verdict: null,
    layout: res.layout || null,
    measurements: res.measurements || null,
  });
}

// ── the learning log ─────────────────────────────────────────────────────────
/** The FULL record of one kept generation (promptText included). Pure. */
export function genlogRecord({ code, pid, genId, gen, trace = null, totalMs = null }) {
  const t = trace || {};
  const req = t.request || null;
  return clean({
    code: code || null, pid, genId, at: gen.at, model: gen.model || null,
    imageSize: req?.imageConfig?.imageSize || null, aspectRatio: req?.imageConfig?.aspectRatio || null,
    resolution: t.resolution || null,
    promptVersion: gen.promptVersion || null, setup: String(gen.promptVersion || "").split(" ")[0] || null,
    layers: t.layers || null, plate: gen.plate || null, kind: gen.kind || null,
    promptText: t.promptText ?? null,
    promptSha: t.promptText ? sha(t.promptText) : null,
    inputs: t.inputs || [],
    request: req,
    seed: null, seedNote: SEED_NOTE,
    retries: 0, thoughtsResent: !!t.thoughtsUnsupported,
    usage: t.usage || null,
    costUsd: gen.costUsd ?? null, costZar: gen.costZar ?? null, usdZar: gen.usdZar ?? null, costEstimated: !!gen.costEstimated,
    ...(gen.usdZarFallback ? { usdZarFallback: true } : {}),
    ...(t.streamCutShort ? { streamCutShort: t.streamCutShort } : {}), ...(t.finishNote ? { finishNote: t.finishNote } : {}), ...(t.boxNote ? { boxNote: t.boxNote } : {}),
    timing: { requestMs: t.requestMs ?? null, totalMs },
    thoughts: t.thoughts ?? null, thoughtImages: t.thoughtImages || 0,
    drafts: (t.draftFiles || []).map((d) => ({ url: d.url, path: d.path || null })),
    method: gen.method || "full", provider: gen.provider || "gemini",
    ...(t.split ? { split: t.split } : {}),
    // Footwear: what the correction found and where it placed it (or why it could not).
    ...(t.correction ? { correction: t.correction } : {}),
    ...(t.thoughtsUnsupported ? { thoughtsUnsupported: t.thoughtsUnsupported } : {}),
    thoughtsLabel: gen.provider === "openai" ? OPENAI_THOUGHTS_LABEL : THOUGHTS_LABEL,
    measurements: gen.measurements || null,
    transport: gen.provider === "openai" ? "images/edits (Cloud Function)" : "streamGenerateContent (Cloud Function)",
  });
}

/** The RTDB copy: everything but promptText (its sha stays); thoughts capped. Pure. */
export function rtdbGenlog(record) {
  const { promptText, ...rest } = record;
  void promptText;
  if (typeof rest.thoughts === "string" && rest.thoughts.length > RTDB_THOUGHTS_MAX) {
    rest.thoughts = `${rest.thoughts.slice(0, RTDB_THOUGHTS_MAX)}… (full text in the stored record)`;
  }
  return clean(rest);
}
