// ─── THE BOTTOM-BLUR GATE (Junid, 11 Dec 2026: "This must never happen again") ───────────────────────────────────
// A generated photo whose bottom band is a blurred smear, while the rest is sharp, is flagged "blurred bottom": it is
// not approved by anything automatic, and the card says so. Free and local (sharp only): it NEVER calls a model.
//
// HOW. The photo at 768 px wide, in 16 columns. In each column the fine detail (90th percentile of |Laplacian|) of the
// bottom strip is compared with the sharpest the SAME column gets higher up. A column is judged only when it has real
// texture higher up (a plain white or smooth backdrop has nothing to compare, so it never fails). A judged column is
// soft when its strip keeps less than SOFT_RATIO of that detail — unless the strip is a flat white surface (a floor or
// plinth in the picture, not a blur). The photo fails when SOFT_SHARE of the judged columns are soft.
import sharp from "sharp";

export const BLUR_GATE_VERSION = "bottom-blur-2026-12-11.1";
export const BLUR_FLAG = "blurred_bottom";
export const BLUR_NOTE = "Blurred bottom: the bottom of this photo is soft — it is not approved or published automatically. Tap Regenerate.";
export const GATE = Object.freeze({
  width: 768, columns: 16,
  strip: 0.03,        // the bottom 3% of the height
  refTo: 0.8,         // detail "higher up" is looked for in the top 80%
  refRows: 16,        // … in this many slices
  minDetail: 60,      // a column with less detail than this anywhere higher up is not judged
  minColumns: 5,      // fewer judged columns than this: the photo is not judged
  softRatio: 0.4,     // the strip keeps under 40% of the column's detail
  softShare: 0.6,     // … in at least 60% of the judged columns
  flatLight: 225, flatSpread: 6, // a bright, even strip is a white surface, not a smear
});

/** 90th percentile of |Laplacian| over a rectangle of a greyscale raw image. Pure. */
function detail(data, W, H, x0, x1, y0, y1) {
  const hist = new Uint32Array(1021);
  let n = 0;
  for (let y = Math.max(1, y0); y < Math.min(H - 1, y1); y++) for (let x = Math.max(1, x0); x < Math.min(W - 1, x1); x++) {
    const p = y * W + x;
    hist[Math.abs(4 * data[p] - data[p - 1] - data[p + 1] - data[p - W] - data[p + W])]++; n++;
  }
  if (!n) return 0;
  let seen = 0;
  for (let v = 0; v < hist.length; v++) { seen += hist[v]; if (seen >= 0.9 * n) return v; }
  return hist.length - 1;
}

/** The gate on a greyscale raw image. → { blurred, judged, soft, ratio } (ratio: median strip detail ÷ detail above). Pure. */
export function judgeBottom(data, W, H) {
  const stripTop = Math.floor(H * (1 - GATE.strip));
  const slice = (H * GATE.refTo) / GATE.refRows;
  let judged = 0, soft = 0;
  const ratios = [];
  for (let c = 0; c < GATE.columns; c++) {
    const x0 = Math.floor((c * W) / GATE.columns), x1 = Math.floor(((c + 1) * W) / GATE.columns);
    const above = [];
    for (let r = 0; r < GATE.refRows; r++) above.push(detail(data, W, H, x0, x1, Math.floor(r * slice), Math.floor((r + 1) * slice)));
    above.sort((a, b) => a - b);
    const ref = above[Math.floor(above.length * 0.75)];
    if (ref < GATE.minDetail) continue;
    judged++;
    // The last 2 rows are left out: a JPEG's edge rows are not the picture.
    const ratio = detail(data, W, H, x0, x1, stripTop, H - 2) / ref;
    ratios.push(ratio);
    if (ratio >= GATE.softRatio) continue;
    let sum = 0, sq = 0, n = 0;
    for (let y = stripTop; y < H; y++) for (let x = x0; x < x1; x++) { const v = data[y * W + x]; sum += v; sq += v * v; n++; }
    const mean = sum / n, spread = Math.sqrt(Math.max(0, sq / n - mean * mean));
    if (!(mean >= GATE.flatLight && spread <= GATE.flatSpread)) soft++;
  }
  ratios.sort((a, b) => a - b);
  const ratio = ratios.length ? Math.round(ratios[Math.floor(ratios.length / 2)] * 1000) / 1000 : null;
  const enough = judged >= GATE.minColumns;
  return { blurred: enough && soft / judged >= GATE.softShare, judged, soft, ratio };
}

/** The gate on a photo's bytes. → { blurred, judged, soft, ratio, version }. Throws when the photo cannot be read. */
export async function checkBottomBlur(input) {
  const { data, info } = await sharp(input).rotate().flatten({ background: "#ffffff" }).resize({ width: GATE.width }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const step = info.channels; // greyscale().raw() is 1 channel; kept explicit
  const grey = step === 1 ? data : data.filter((_, i) => i % step === 0);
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
