// ── THE PROMPT: the locked baseline, plus proven layers ─────────────────────
// baseline-prompts.mjs is the signed-off text (its sha256 is pinned in
// config/baseline.lock.json and by the test). A later rule is a LAYER: its own
// paragraph, inserted just before the baseline's studio brief, switched on in
// config/generation.json. With every layer off the prompt is byte-for-byte
// the baseline; with only `packaging` on it is byte-for-byte what the Mac mini
// sent (composePrompt in marathon-group-poster).
import { baselinePrompt, BASELINE_TEXT } from "./baseline-prompts.mjs";
import { PACKAGING_LAYER } from "./compose.mjs";
import { GARMENT_FINISH, GARMENT_PROMPTS, GARMENT_PROMPT_LIVE, MASTER_PRESENTATION_HEAD } from "../../lib/style-kit-catalogue.mjs";

export const PROMPT_VERSION = "studio-2026-10-04.1";
/** The garment prompt's own version — so a photo says which prompt made it (30 Nov 2026: fit, pockets, proportions). */
export const GARMENT_PROMPT_VERSIONS = Object.freeze({ house: "studio-2026-11-30.house", master: "studio-2026-11-30.master" });
export const GARMENT_PROMPT_VERSION = GARMENT_PROMPT_VERSIONS[GARMENT_PROMPT_LIVE];
/** The candidate a request asks for (config/generation.json garmentPrompt); anything else → the live one. Pure. */
export const garmentVariant = (v) => (Object.prototype.hasOwnProperty.call(GARMENT_PROMPTS, v) ? v : GARMENT_PROMPT_LIVE);

// T-shirts already come out right on the bare baseline (Junid, 4 Oct): they —
// and the other printed jersey tops cut like them — get no clothing layer at
// all on Full Gemini, so they cannot regress.
export const BASELINE_ONLY_KEYS = Object.freeze(["t-shirts", "golf-t-shirts", "basketball-vests", "baseball-shirts", "soccer-jerseys"]);

/**
 * LAYER steam (clothing except the tee-like tops): steaming is the priority —
 * the creases of packing and storage out, studio light, true colour — and
 * NOTHING that is designed into the garment touched.
 */
export const STEAM_LAYER = [
  "STEAMED AND PRESSED — the most important thing for this garment. It must look freshly steamed, as in a brand's",
  "own studio photograph: remove the packing creases, fold lines and crumpling that storage and handling left in",
  "the staff photo, and any place where it was squashed flat in a bag.",
  "Remove ONLY those. Everything made into the garment stays exactly as made: its shape, cut, length, fit and",
  "volume — never inflated, stretched, straightened, levelled or resized; pleats and pressed creases; gathers,",
  "elastic and ribbing; quilting; crinkle, washed, faded or distressed finishes; the real texture and loft of knit",
  "and fleece — smooth, never ironed flat or shiny.",
  "Every print, logo, label, embroidery, stitch line, seam, pocket, zip and button stays exactly where and as it is,",
  "and the colour stays true — never lighter, darker or more saturated. Light it as the plate is lit.",
].join(" ");

/**
 * LAYER garmentFinish (Junid, 21 Nov 2026 — replaces `steam`): EVERY garment, T-shirts, polos and jerseys included
 * (the brown knit polo that made him ask was a golf-t-shirt, so it had no steam layer at all): freshly steamed and
 * pressed, a perfectly straight centred hang, crisp collar/placket/buttons, no artefact from the layout diagram or
 * references, soft light with a subtle wall shadow. The text lives in lib/style-kit-catalogue.mjs so the Style Kit
 * path and the Shopify publisher send the same words.
 */
export const GARMENT_FINISH_LAYER = GARMENT_FINISH;

/**
 * LAYER footwearBox (replaces `packaging` when on): every shoe is shown with
 * ONE box on the rail, like Junid's reference photos — its own box photo, else
 * the box standing in the shoe photo, else the brand's library box; never an
 * invented one. Each mode says plainly which earlier sentence it overrides, so
 * the model is never told two things.
 */
export function footwearBoxLayer(boxMode) {
  const which = boxMode === "own"
    ? "The BOX PHOTO is this shoe's own box: use that box. If the SHOE PHOTO shows the same box, it is the same box — show it once."
    : boxMode === "brand"
    // FIND BOX (Junid, 5 Dec 2026): the brand box Junid picked replaces a plain or brown box; the shoe never changes.
    ? "Here the BOX PHOTO is a box of this shoe's BRAND that Junid chose for this photo — the sentence above calling it \"this product's own box\" does not apply. Use THIS box from the BOX PHOTO, reproduced exactly: its shape, colours, logo and text unchanged. If the SHOE PHOTO shows a plain, brown, white or unbranded box, that box is NOT used and does not appear anywhere: the box from the BOX PHOTO takes its place on the middle rail. Only the box is replaced — the SHOE stays exactly as in the SHOE PHOTO: same model, colours, materials, logos, laces and details, never redrawn or changed. Take only the box from the BOX PHOTO — never a shoe, tissue paper, hand, background or anything else in it."
    : boxMode === "library"
    ? "Here the BOX PHOTO is a box of this shoe's BRAND, not its own — the sentence above calling it \"this product's own box\" does not apply. If the SHOE PHOTO itself shows this shoe's own box, use THAT very box — taken from the shoe photo, its branding, colours and text exact — and ignore the BOX PHOTO. Only if the SHOE PHOTO shows no box, use the brand's box from the BOX PHOTO, reproduced exactly."
    : "NO BOX PHOTO is given, so the sentence above about \"the BOX from the BOX PHOTO\" does not apply, and the boxes in the REFERENCE and in any example photo are NOT this shoe's. If the SHOE PHOTO itself shows this shoe's own box, mount THAT very box on the middle rail — taken from the shoe photo, its branding, colours and text exact. If the SHOE PHOTO shows no box, the result has NO box at all: the rail above the shoe stays empty, exactly as in the BACKGROUND PLATE. Never invent a box.";
  return [
    "THE BOX — the photo shows ONE box at most. When there is one it is mounted on the middle rail above the shoe as in",
    "the REFERENCE: upright, its front panel square to the camera, centred on the rail, its logo and every letter reading correctly.",
    which,
    "The box's branding, colours and text are never redrawn, restyled or changed, and a box's logo is never invented.",
    "It is part of the product shot — NOT \"something else\" added to the scene and NOT among the things to remove below.",
    "Never two boxes; never a box, bag or anything else on the pedestal beside the shoe.",
  ].join(" ");
}

/** LAYER footwearPose: ONE shoe, on the pedestal, as in Junid's references. Position and size stay the PLACEMENT's. */
export const FOOTWEAR_POSE_LAYER = [
  "THE SHOE — ONE shoe only (if the photo shows a pair, the RIGHT shoe), side-on with its outer side to the camera",
  "and its toe pointing right, standing level with its whole sole on the white pedestal, at the position and size",
  "the PLACEMENT above gives, sharp from heel to toe.",
  "The pedestal, the rails and the mesh wall stay exactly as in the BACKGROUND PLATE.",
].join(" ");

/** The layers that apply to this item, in prompt order: [{ name, text }]. Pure. */
export function layersFor({ kind, categoryKey = null, layers = {}, boxMode = "none" }) {
  const k = kind === "apparel" ? "single" : kind;
  const out = [];
  if (k === "footwear") {
    if (layers.footwearBox) out.push({ name: "footwearBox", text: footwearBoxLayer(boxMode) });
    else if (layers.packaging) out.push({ name: "packaging", text: PACKAGING_LAYER });
    if (layers.footwearPose) out.push({ name: "footwearPose", text: FOOTWEAR_POSE_LAYER });
  } else if (layers.garmentFinish) {
    out.push({ name: "garmentFinish", text: GARMENT_FINISH_LAYER });
  } else if (layers.steam && !BASELINE_ONLY_KEYS.includes(String(categoryKey || ""))) {
    out.push({ name: "steam", text: STEAM_LAYER });
  }
  return out;
}

/**
 * The full-method prompt. Pure.
 * → { text, layers: [names used], version }
 */
// THE GARMENT PROMPT (Junid, 29 Nov 2026, second brief): for a garment, STEAMING is the primary instruction —
// the FIRST paragraph — and the only protections are the ones he named (GARMENT_KEEP). The baseline's
// NEVER CHANGE paragraph ("materials and textures … exactly as in the photo") and the condition clause
// ("creasing worn in … a knee break … if you cannot tell which, KEEP IT") are NOT sent for a garment: they made
// Gemini copy the staff photo's creases (28 Nov: 9160#'s knee creases reproduced exactly) or hand back the
// staff photo itself (2672-1#). Footwear keeps the locked baseline unchanged.
export const GARMENT_STUDIO = [
  "STUDIO QUALITY: soft studio light like the plate, tack-sharp focus, clean natural edges, true-to-life colour.",
  "Remove what is merely ON the photo: dust, lint, stray threads, staff fingers and hands, price tags and swing tags,",
  "and any bleed of the original background.",
].join(" ");
// The garment's own compose sentence (30 Nov 2026): the baseline's "filling the LAYOUT DIAGRAM's box" told Gemini
// to enlarge the garment to fill a box — and no diagram is sent for a garment. Same plate and framing; the hanger
// is named (the house's light wooden one) because a cut-out can lose the staff photo's hanger (pink 2375#: black).
export const GARMENT_COMPOSE_SINGLE = [
  "Make ONE professional studio product photograph by hanging the real garment from the GARMENT PHOTO on the",
  "fence of the BACKGROUND PLATE: on a light natural-wood hanger, front facing, full length, centred, as described in the PLACEMENT below.",
  "Use the plate as the background EXACTLY — same fence, zoom and lighting; add nothing else. One garment only.",
  "Never mirror or flip the garment: all print and text reads correctly.",
].join(" ");
export function garmentPrompt({ kind, productName, placement, variant = GARMENT_PROMPT_LIVE }) {
  const k = kind === "apparel" ? "single" : kind;
  if (!BASELINE_TEXT.COMPOSE[k]) throw new Error(`unknown product kind ${kind}`);
  const v = GARMENT_PROMPTS[garmentVariant(variant)];
  const compose = k === "single" ? GARMENT_COMPOSE_SINGLE : BASELINE_TEXT.COMPOSE[k].join(" ");
  const name = `This product is: ${String(productName || "").slice(0, 160)}.`;
  if (v.result) {
    // Junid's master prompt: 1 fabric, 2 details, 3 the house presentation (compose + PLACEMENT), 4 the result.
    return [v.steam, `${MASTER_PRESENTATION_HEAD} ${compose}`, name, placement || "", `${v.fullFrame} ${v.light}`, GARMENT_STUDIO, v.result]
      .filter(Boolean).join("\n\n");
  }
  return [v.steam, compose, name, placement || "", v.keep, GARMENT_STUDIO].filter(Boolean).join("\n\n");
}

export function studioPrompt({ kind, categoryKey = null, productName, conditionClause, placement, layers = {}, boxMode = "none", garmentPromptVariant = null, garmentPlacement = null }) {
  const used = layersFor({ kind, categoryKey, layers, boxMode });
  if (used.length === 1 && used[0].name === "garmentFinish") {
    const variant = garmentVariant(garmentPromptVariant);
    return { text: garmentPrompt({ kind, productName, placement: garmentPlacement || placement, variant }), layers: ["garmentFinish"], version: GARMENT_PROMPT_VERSIONS[variant] };
  }
  const base = baselinePrompt({ kind, productName, conditionClause, placement });
  if (!used.length) return { text: base, layers: [], version: PROMPT_VERSION };
  const at = base.indexOf(BASELINE_TEXT.ENHANCE);
  const text = `${base.slice(0, at)}${used.map((l) => `${l.text}\n\n`).join("")}${base.slice(at)}`;
  return { text, layers: used.map((l) => l.name), version: PROMPT_VERSION };
}

/** "baseline-2026-10-02" or "baseline-2026-10-02+steam" — which setup made a photo. Pure. */
export const setupName = (used) => (used && used.length ? `baseline-2026-10-02+${used.join("+")}` : "baseline-2026-10-02");
