// The product's outline, in a process of its own (the model is large and its work would hold up a poster's event loop).
//   node mask-child.mjs <file> [<file> …]   → one JSON line per file: { file, width, height, mask } (mask: base64, 256×256)
// The model is the one Signal Studio uses (src/productmask.ts there): rembg's IS-Net, local and free.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.env.PHOTO_NUMBER_MODULES;
const require = createRequire(base ? path.join(base, "x.js") : import.meta.url);
const sharp = require("sharp"), ort = require("onnxruntime-node");
const MODEL = process.env.PS_MASK_MODEL || path.join(os.homedir(), ".u2net", "isnet-general-use.onnx");
const SIZE = 1024, SMALL = 256, MEAN = [0.485, 0.456, 0.406];
// (awaited: process.exit drops what a pipe has not taken yet, and one line is longer than its 64 KB)
const say = (o) => new Promise((done) => process.stdout.write(`${JSON.stringify(o)}\n`, done));
const session = await ort.InferenceSession.create(MODEL, { intraOpNumThreads: 2 });
for (const file of process.argv.slice(2)) {
  try {
    const { data } = await sharp(fs.readFileSync(file)).rotate().flatten({ background: "#ffffff" }).removeAlpha().toColourspace("srgb").resize(SIZE, SIZE, { fit: "fill" }).raw().toBuffer({ resolveWithObject: true });
    let max = 1;
    for (let i = 0; i < data.length; i++) if (data[i] > max) max = data[i];
    const input = new Float32Array(3 * SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i++) for (let c = 0; c < 3; c++) input[c * SIZE * SIZE + i] = data[i * 3 + c] / max - MEAN[c];
    const out = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
    const pred = Object.values(out)[0].data;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < SIZE * SIZE; i++) { if (pred[i] < lo) lo = pred[i]; if (pred[i] > hi) hi = pred[i]; }
    const span = hi - lo || 1, small = Buffer.alloc(SMALL * SMALL), k = SIZE / SMALL;
    for (let y = 0; y < SMALL; y++) for (let x = 0; x < SMALL; x++) { // the mean of each 4×4 block
      let s = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += pred[(y * k + j) * SIZE + x * k + i];
      small[y * SMALL + x] = Math.round(((s / (k * k) - lo) / span) * 255);
    }
    await say({ file, width: SMALL, height: SMALL, mask: small.toString("base64") });
  } catch (e) { await say({ file, error: String(e?.message || e).slice(0, 160) }); }
}
process.exit(0);
