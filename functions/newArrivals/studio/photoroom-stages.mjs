// ─── THE PHOTOROOM STAGES of the photo pipeline (Junid, 2 Dec 2026) ──────────
// Ironing and Ghost Mannequin as pipeline stages (studio/stages.mjs runs them; lib/photoroom.cjs makes the call).
// Each takes the photo the stage before it made (or the product's own photo when first), sends it to Photoroom,
// stores the answer as a full-quality JPEG beside the generation and hands it to the next stage.
//
// What is sent: an upright JPEG no wider than Photoroom's 5,000 px limit (EXIF rotation applied, any transparency
// laid on white). What is kept: JPEG q92, like every other generated photo — a ghost mannequin comes back as a
// cut-out on a transparent background, so it is laid on white (a product photo is never transparent).
import sharp from "sharp";
import photoroom from "../../lib/photoroom.cjs";
import { STAGE_IRONING, STAGE_GHOST } from "../../lib/photo-stages.mjs";

const SEND_MAX = 5000; // Photoroom's widest side
const WHITE = { r: 255, g: 255, b: 255 };

/** The photo as it is sent: upright, on white, within Photoroom's size limit. → { buffer, width, height } */
export async function forPhotoroom(buffer) {
  const { data, info } = await sharp(buffer).rotate().flatten({ background: WHITE })
    .resize(SEND_MAX, SEND_MAX, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

/** Photoroom's answer as it is kept: a JPEG q92 on white. → { buffer, width, height } */
export async function fromPhotoroom(buffer) {
  const { data, info } = await sharp(buffer).flatten({ background: WHITE }).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer({ resolveWithObject: true });
  if (!info.width || !info.height) throw new Error("Photoroom's answer was not a readable photo");
  return { buffer: data, width: info.width, height: info.height };
}

/**
 * The two stages' runners, for generateStaged({ runners }). `counter` ({ calls, ok }) counts every Photoroom call
 * of the run (the cost log). With no usable key there are no runners: the pipeline refuses a Photoroom stage in
 * plain words before anything is made.
 *   { apiKey, counter, msLeft?, fetchImpl?, timeoutMs?, retryWaitMs?, sleep? }
 *   msLeft(): how long the whole run still has (the function's own time limit). A stage's two attempts are made to
 *   fit inside it; with no time left the stage fails in plain words rather than being cut off mid-call.
 */
export const STAGE_MIN_MS = 20_000;
export function photoroomRunners({ apiKey, counter = null, msLeft = null, watermarked = false, beforeCall = null, ...net }) {
  if (!photoroom.isConnected(apiKey)) return null;
  return (ctx) => {
    const stage = (id, call) => async ({ input, index }) => {
      const sent = await forPhotoroom(await ctx.inputBuffer(input));
      const left = typeof msLeft === "function" ? Number(msLeft()) : Infinity;
      if (left < STAGE_MIN_MS) { const e = new Error("no time left for this stage"); e.plain = "the stages before it took too long, so this one was not started — tap Generate again"; throw e; }
      const fit = Number.isFinite(left) ? { timeoutMs: Math.min(net.timeoutMs || photoroom.TIMEOUT_MS, Math.floor((left - 10_000) / 2)) } : {};
      const answer = await call({ apiKey, counter, buffer: sent.buffer, width: sent.width, height: sent.height, beforeAttempt: beforeCall, ...net, ...fit });
      let kept;
      // Photoroom was paid for this photo: an answer that cannot be read or stored is said so.
      try { kept = await fromPhotoroom(answer.buffer); }
      catch (e) { e.plain = "Photoroom's answer could not be read as a photo — it was charged; tap Generate again"; throw e; }
      let up;
      try { up = await ctx.store(index, id, kept.buffer); }
      catch (e) { e.plain = "the photo was made but could not be stored — it was charged; tap Generate again"; throw e; }
      // watermarked: this photo came from the sandbox key (or from one that did) — the Gemini stage is told to clean it.
      return { buffer: kept.buffer, url: up.url, path: up.path || null, width: kept.width, height: kept.height, ...(watermarked || input?.watermarked ? { watermarked: true } : {}) };
    };
    return {
      [STAGE_IRONING]: stage(STAGE_IRONING, photoroom.ironing),
      [STAGE_GHOST]: stage(STAGE_GHOST, photoroom.ghostMannequin),
    };
  };
}
