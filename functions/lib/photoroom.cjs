// ─── PHOTOROOM — the Image Editing API client (Junid, 2 Dec 2026) ────────────
// Two of the photo pipeline's stages are Photoroom's: AI Ironing and Ghost Mannequin. Each is its OWN call to
//   POST https://image-api.photoroom.com/v2/edit      (multipart form, header x-api-key)
// exactly as Photoroom documents them (docs.photoroom.com, read 2 Dec 2026):
//
//   AI IRONING        ironing.mode=ai.auto  +  header pr-ironing-model-version: v2
//                     removeBackground=false, referenceBox=originalImage — the photo keeps its background, so the
//                     stage can run AFTER Gemini without losing the house backdrop. Output: the input's own size,
//                     up to 2K (Photoroom downscales anything larger — that is the feature's ceiling on every plan).
//   GHOST MANNEQUIN   ghostMannequin.mode=ai.auto (no model-version header is documented)
//                     ghostMannequin.size = the documented shape closest to the photo's. Output is 1K (1024 on the
//                     short side) — 2K/4K are Enterprise-only and the docs name no parameter for them, so 1K is the
//                     highest this plan allows. The background is removed (the feature's default, as documented).
//
// THE KEYS are two Firebase secrets, beside GEMINI_API_KEY, server-side only, never in the app:
//   PHOTOROOM_SANDBOX_KEY  "Trial" — the free sandbox key (starts "sandbox_"); its photos are WATERMARKED.
//   PHOTOROOM_LIVE_KEY     "Live"  — the paid key.
// Until one is set (or while it holds a placeholder) that mode is "not connected"; with neither, the sheet shows
// "Photoroom not connected" and the stages are off. Setting a secret and redeploying the named functions lights
// it up — no code change.
//
// Each call: a timeout, ONE retry on a 5xx or a network failure (never on a 4xx — a refused key or an empty wallet
// does not get better), and a plain reason for the card. Every HTTP attempt is counted (cost ≈ $0.10 a call).
"use strict";

const ENDPOINT = "https://image-api.photoroom.com/v2/edit";
const IRONING_MODEL_VERSION = "v2";
const TIMEOUT_MS = 90_000;
const RETRY_WAIT_MS = 1_500;
/** Roughly what one Photoroom call costs (Junid's figure, for the run log's estimate). */
const CALL_USD = 0.10;

// A value that is plainly not a key (the placeholder the secret is created with before Junid has the real one).
// (Sonnet review, PR #1056: matched anywhere in the value, so "photoroom-placeholder" is not taken for a key.)
const PLACEHOLDER = /^(none|null|undefined|todo|tbd|x+)$|unset|not[-_ ]?set|placeholder|change[-_ ]?me/i;
/** Is this a usable Photoroom key? (Present, not a placeholder, long enough to be one.) Pure. */
function isConnected(key) {
  const k = typeof key === "string" ? key.trim() : "";
  return k.length >= 16 && !PLACEHOLDER.test(k) && !/\s/.test(k);
}

/** A SANDBOX key (Photoroom's free trial: "sandbox_" + the key): every photo it returns carries a watermark. Pure. */
const isSandboxKey = (key) => typeof key === "string" && /^sandbox_/i.test(key.trim());

// ghostMannequin.size: the documented values and the shape (width / height) each one is.
const GHOST_SIZES = Object.freeze([
  ["PORTRAIT_HD_16_9", 9 / 16], ["PORTRAIT_HD_3_2", 2 / 3], ["PORTRAIT_HD_4_3", 3 / 4], ["SQUARE_HD", 1],
  ["LANDSCAPE_HD_4_3", 4 / 3], ["LANDSCAPE_HD_3_2", 3 / 2], ["LANDSCAPE_HD_16_9", 16 / 9],
]);
/** The documented ghostMannequin.size closest to a photo's shape (SQUARE_HD when unknown). Pure. */
function ghostSizeFor(width, height) {
  const w = Number(width), h = Number(height);
  if (!(w > 0 && h > 0)) return "SQUARE_HD";
  const r = Math.log(w / h);
  return GHOST_SIZES.reduce((best, s) => (Math.abs(Math.log(s[1]) - r) < Math.abs(Math.log(best[1]) - r) ? s : best))[0];
}

/** The form fields + headers of each stage's call, exactly as documented. Pure. */
function ironingRequest() {
  return {
    headers: { "pr-ironing-model-version": IRONING_MODEL_VERSION },
    fields: { "ironing.mode": "ai.auto", removeBackground: "false", referenceBox: "originalImage" },
  };
}
function ghostRequest({ width = null, height = null } = {}) {
  return { headers: {}, fields: { "ghostMannequin.mode": "ai.auto", "ghostMannequin.size": ghostSizeFor(width, height) } };
}

class PhotoroomError extends Error {
  constructor(message, { status = 0, plain = null, network = false } = {}) {
    super(message);
    this.photoroom = true; this.status = status; this.network = network;
    this.plain = plain || message;
  }
}

/** What Junid is told for a refused call. Pure. */
function plainFor(status, detail) {
  const d = String(detail || "").replace(/\s+/g, " ").trim().slice(0, 140);
  if (status === 402) return "the Photoroom credit has run out — top it up on photoroom.com, then tap Generate again";
  if (status === 401 || status === 403) return "Photoroom refused the key — it needs replacing (the PHOTOROOM_SANDBOX_KEY / PHOTOROOM_LIVE_KEY secret)";
  if (status === 429) return "Photoroom is busy (too many calls at once) — tap Generate again in a minute";
  if (status === 400) return `Photoroom could not use this photo${d ? ` (${d})` : ""}`;
  if (status >= 500) return `Photoroom had a fault (${status}) twice — tap Generate again`;
  return `Photoroom answered ${status}${d ? ` (${d})` : ""}`;
}

async function errorDetail(res) {
  try {
    const text = await res.text();
    try { const j = JSON.parse(text); return j?.error?.message || j?.error?.detail || j?.message || j?.detail || text.slice(0, 200); }
    catch { return text.slice(0, 200); }
  } catch { return ""; }
}

/**
 * ONE edit: the photo and the form fields in, the edited photo out.
 *   { apiKey, buffer, fields, headers, filename?, mime?, timeoutMs?, retryWaitMs?, fetchImpl?, sleep?, counter? }
 *   counter: { calls, ok } — every HTTP attempt adds to calls, every edited photo to ok (the run log's cost count).
 * → { buffer, mime, attempts }      Throws PhotoroomError { status, plain, network }.
 */
async function photoroomEdit({
  apiKey, buffer, fields = {}, headers = {}, filename = "photo.jpg", mime = "image/jpeg",
  timeoutMs = TIMEOUT_MS, retryWaitMs = RETRY_WAIT_MS, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), counter = null,
  beforeAttempt = null,
}) {
  if (!isConnected(apiKey)) throw new PhotoroomError("Photoroom is not connected", { plain: "Photoroom is not connected — its key is not set" });
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new PhotoroomError("no photo to send to Photoroom");
  let last = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (attempt > 1) await sleep(retryWaitMs);
    // Asked before EVERY attempt (the pause switch): it throws to stop the photo being sent at all.
    if (typeof beforeAttempt === "function") await beforeAttempt(attempt);
    if (counter) counter.calls = (Number(counter.calls) || 0) + 1;
    let res;
    try {
      // A fresh form per attempt: a body that was sent cannot be sent again.
      const form = new FormData();
      form.append("imageFile", new Blob([buffer], { type: mime }), filename);
      for (const [k, v] of Object.entries(fields)) form.append(k, String(v));
      res = await fetchImpl(ENDPOINT, {
        method: "POST", body: form, signal: AbortSignal.timeout(timeoutMs),
        headers: { "x-api-key": String(apiKey).trim(), Accept: "image/png, application/json", ...headers },
      });
    } catch (e) {
      // The network, or the timeout: tried once more.
      const timedOut = e && (e.name === "TimeoutError" || e.name === "AbortError");
      last = new PhotoroomError(`Photoroom ${timedOut ? "timed out" : "could not be reached"}: ${String(e && e.message).slice(0, 120)}`, {
        network: true, plain: timedOut ? `Photoroom did not answer within ${Math.round(timeoutMs / 1000)} seconds, twice — tap Generate again` : "Photoroom could not be reached, twice — tap Generate again",
      });
      continue;
    }
    if (res.ok) {
      // The answer's body can still drop mid-read: that is a network failure like any other, and is tried once more.
      let out;
      try { out = Buffer.from(await res.arrayBuffer()); }
      catch (e) { last = new PhotoroomError(`Photoroom's answer was cut off: ${String(e && e.message).slice(0, 120)}`, { network: true, plain: "Photoroom's answer was cut off, twice — tap Generate again" }); continue; }
      if (!out.length) { last = new PhotoroomError("Photoroom answered with an empty photo", { status: res.status }); continue; }
      if (counter) counter.ok = (Number(counter.ok) || 0) + 1;
      return { buffer: out, mime: res.headers?.get?.("content-type") || "image/png", attempts: attempt };
    }
    const detail = await errorDetail(res);
    last = new PhotoroomError(`Photoroom ${res.status}: ${detail}`, { status: res.status, plain: plainFor(res.status, detail) });
    if (res.status < 500) break; // a 4xx is an answer, not a fault: never retried
  }
  throw last;
}

/** AI Ironing: the same photo, background kept, wrinkles pressed. */
const ironing = (opts) => { const r = ironingRequest(); return photoroomEdit({ ...opts, fields: r.fields, headers: r.headers }); };
/** Ghost Mannequin: the garment off its hanger / mannequin, at the documented shape closest to the photo's. */
const ghostMannequin = ({ width = null, height = null, ...opts }) => { const r = ghostRequest({ width, height }); return photoroomEdit({ ...opts, fields: r.fields, headers: r.headers }); };

module.exports = {
  ENDPOINT, IRONING_MODEL_VERSION, TIMEOUT_MS, CALL_USD,
  isConnected, isSandboxKey, ghostSizeFor, ironingRequest, ghostRequest, plainFor, PhotoroomError, photoroomEdit, ironing, ghostMannequin,
};
