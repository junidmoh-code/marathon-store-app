// ─── THE BOTTOM-BLUR GATE (Junid, 11 Dec 2026: "This must never happen again") ───────────────────────────────────
// A generated photo whose bottom band is a blurred smear, while the picture just above it is sharp, is flagged
// "blurred bottom": nothing approves it in bulk, and the card says so. Free and local (sharp only): NEVER a model call.
//
// HOW. The photo at 768 px wide, in 16 columns. In each column the fine detail (90th percentile of |Laplacian|) of the
// bottom strip is compared with the textured bands just ABOVE it (the bottom 30% of the photo). A column is judged
// only when there is real texture there. It is soft when the strip keeps under SOFT_RATIO of that detail at about the
// same brightness — the same background, gone soft. A different brightness is a different thing in the picture (a
// plinth, a black panel), and a bright even surface is a floor or plinth, not a smear. The photo fails when SOFT_SHARE
// of the judged columns are soft AND the soft strip still has some shapes in it (a smear of posts and mesh does; a
// plain floor does not).
// Calibrated on live photos, 11 Dec: every smeared one fails; sharp ones, including shoes on white plinths, pass.
import sharp from "sharp";

export const BLUR_GATE_VERSION = "bottom-blur-2026-12-11.2";
export const BLUR_FLAG = "blurred_bottom";
export const BLUR_NOTE = "Blurred bottom: check the bottom of this photo — it is left out of Approve all. Approve it on its own if it is fine, or Regenerate.";
export const GATE = Object.freeze({
  width: 768, columns: 16,
  strip: 0.03,          // the bottom 3% of the height
  above: 0.70,          // texture is looked for between here and the strip, in bands the strip's height
  minDetail: 60,        // a column with less detail than this just above is not judged
  minColumns: 8,        // fewer judged columns than this: the photo is not judged
  softRatio: 0.6,       // the strip keeps under 60% of that detail
  softShare: 0.6,       // … in at least 60% of the judged columns
  darker: 0.55, lighter: 1.15, // … at 55%–115% of its brightness
  brightSurface: 185,   // a strip this bright is a white surface
  shapeSpread: 10, shapeColumns: 2, // soft columns that still vary this much; a plain floor has none
});

/** Detail (90th percentile of |Laplacian|), mean and spread of a rectangle of a greyscale raw image. Pure. */
function measure(data, W, H, x0, x1, y0, y1) {
  const hist = new Uint32Array(1021);
  let n = 0, sum = 0, sq = 0;
  for (let y = Math.max(1, y0); y < Math.min(H - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(W - 1, x1); x++) {
    const p = y * W + x, v = data[p];
    hist[Math.abs(4 * v - data[p - 1] - data[p + 1] - data[p - W] - data[p + W])]++;
    sum += v; sq += v * v; n++;
  }
  if (!n) return { detail: 0, mean: 0, spread: 0 };
  const mean = sum / n, spread = Math.sqrt(Math.max(0, sq / n - mean * mean));
  let seen = 0;
  for (let v = 0; v < hist.length; v++) { seen += hist[v]; if (seen >= 0.9 * n) return { detail: v, mean, spread }; }
  return { detail: hist.length - 1, mean, spread };
}

/** The gate on a greyscale raw image. → { blurred, judged, soft, ratio } (ratio: median strip detail ÷ detail above). Pure. */
export function judgeBottom(data, W, H) {
  const band = Math.max(4, Math.round(H * GATE.strip));
  const end = H - 2; // the last 2 rows are left out: a JPEG's edge rows are not the picture
  const top = end - band;
  let judged = 0, soft = 0, shaped = 0;
  const ratios = [];
  for (let c = 0; c < GATE.columns; c++) {
    const x0 = Math.floor((c * W) / GATE.columns), x1 = Math.floor(((c + 1) * W) / GATE.columns);
    const above = [];
    for (let y = top; y - band >= Math.floor(H * GATE.above); y -= band) above.push(measure(data, W, H, x0, x1, y - band, y));
    above.sort((a, b) => b.detail - a.detail);
    // The second sharpest band: one hard edge crossing the column is not texture.
    const [first, ref] = above;
    if (!ref || ref.detail < GATE.minDetail) continue;
    judged++;
    const s = measure(data, W, H, x0, x1, top, end);
    ratios.push(s.detail / ref.detail);
    const brightness = s.mean / Math.max(1, (first.mean + ref.mean) / 2);
    if (s.detail >= GATE.softRatio * ref.detail || s.mean >= GATE.brightSurface || brightness < GATE.darker || brightness > GATE.lighter) continue;
    soft++;
    if (s.spread >= GATE.shapeSpread) shaped++;
  }
  ratios.sort((a, b) => a - b);
  const ratio = ratios.length ? Math.round(ratios[Math.floor(ratios.length / 2)] * 1000) / 1000 : null;
  const blurred = judged >= GATE.minColumns && soft / judged >= GATE.softShare && shaped >= GATE.shapeColumns;
  return { blurred, judged, soft, ratio };
}

/** The gate on a photo's bytes. → { blurred, judged, soft, ratio, version }. Throws when the photo cannot be read. */
export async function checkBottomBlur(input) {
  const { data, info } = await sharp(input).rotate().flatten({ background: "#ffffff" }).resize({ width: GATE.width }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const grey = info.channels === 1 ? data : data.filter((_, i) => i % info.channels === 0);
  return { ...judgeBottom(grey, info.width, info.height), version: BLUR_GATE_VERSION };
}

/** The gate that can never cost a photo: a check that fails says "not checked", never throws. */
export async function safeBottomBlur(input) {
  try { return await checkBottomBlur(input); }
  catch (e) { return { blurred: false, checked: false, why: String(e?.message ?? e).slice(0, 100), version: BLUR_GATE_VERSION }; }
}

/** What a flagged photo's record carries ({} for a good one). `note`: a note it already had, kept after ours. Pure. */
export function blurFields(check, note = null) {
  return check?.blurred ? { qualityFlag: BLUR_FLAG, note: [BLUR_NOTE, note].filter(Boolean).join(" ") } : {};
}
