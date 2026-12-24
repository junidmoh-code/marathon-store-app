// ── THE PRODUCT'S OUTLINE FOR THE FRAME HEADROOM CHECK (Junid, 1 Dec 2026) ───────────────────────────────────────
// The background-removal matte the studio's cut-outs already use (@imgly/background-removal-node, an IS-Net model,
// the cloud twin of the Mac mini's rembg IS-Net), as the 0..255 mask frame-headroom.mjs's productOnly asks for.
// Local, free, no generation. One at a time: the model is large and a bulk run asks for many in a row.
let queue = Promise.resolve();

async function run(png, w, h) {
  const sharp = require("sharp");
  const { imglyMatte } = require("./lookbook-render.cjs");
  const matte = await imglyMatte(png);
  const { data } = await sharp(matte).ensureAlpha().resize(w, h, { fit: "fill" }).extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  return data;
}

/** outline(png, w, h) → a w×h 0..255 mask (255 = in front of the background). Throws when the model fails. */
function outlineMask(png, w, h) {
  const r = queue.then(() => run(png, w, h));
  queue = r.catch(() => {});
  return r;
}

module.exports = { outlineMask };
