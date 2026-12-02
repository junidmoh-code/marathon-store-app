// FRAME HEADROOM + CRISP (Junid, 1 Dec 2026): every generated photo leaves the bottom clear for the WhatsApp group
// frame and comes out crisp. lib/frame-headroom.mjs is shared byte for byte with marathon-photo-service
// (src/frame-headroom.mjs, the frame renderer): this pins its bytes to the same sha as that repo's test.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import sharp from "sharp";
import {
  FRAME_SAFE_BOTTOM, FRAME_REFS, safeBottomFor, headroomPromptLine, CRISP_PROMPT_LINE, crisp, isCrisp, productBox,
  extendForHeadroom, finishForFrame, fitSpecToHeadroom, fitBoxToHeadroom, productOnly, standAtBottom, CLAHE_MAX_PIXELS,
} from "../lib/frame-headroom.mjs";

// Change this only together with FRAME_HEADROOM_SHA256 in marathon-photo-service test/frame-headroom.test.ts.
const FRAME_HEADROOM_SHA256 = "be59fcea2fa12421c582d25d9c26132e417aaf7902dffe07ba2d459af04ce88f";

test("the shared file is byte for byte the one the frame renderer pins", () => {
  const sha = crypto.createHash("sha256").update(fs.readFileSync(new URL("../lib/frame-headroom.mjs", import.meta.url))).digest("hex");
  assert.equal(sha, FRAME_HEADROOM_SHA256, "frame-headroom.mjs changed: copy it to marathon-photo-service src/ and move both pins together");
});

test("the safe line comes from Junid's examples: every reference product ends above it, the size block starts below it", () => {
  assert.equal(FRAME_SAFE_BOTTOM, 0.22);
  const line = 1 - FRAME_SAFE_BOTTOM;
  for (const r of Object.values(FRAME_REFS)) {
    if (r.productBottom != null) assert.ok(r.productBottom < line, "a reference product inside the safe area");
    assert.ok(r.sizeBlockTop - line >= 0.06, "at least 6% of the card between the line and the size block");
  }
});

test("the line in the photo's own shape: 3:4 → 78%; a square is shown whole on the card → 87.3%; 4:3 needs none", () => {
  assert.equal(safeBottomFor(1086, 1448), 0.78);
  assert.equal(safeBottomFor(3584, 4779), 0.78);
  assert.ok(Math.abs(safeBottomFor(1500, 1500) - 0.8733) < 0.001);
  assert.ok(safeBottomFor(1600, 1200) > 0.99);
  assert.match(headroomPromptLine(1086, 1448), /^Frame the product slightly higher and a little smaller in the shot, leaving clear empty floor\/background across the bottom ~22% of the image\. Nothing of the product may enter that bottom area\. Keep the same background, stand, lighting and style\.$/);
  assert.match(headroomPromptLine(1, 1), /bottom ~13% of the image/);
  assert.equal(headroomPromptLine(1600, 1200), "");
  assert.equal(CRISP_PROMPT_LINE, "Sharp, high-detail commercial studio photo: crisp fabric and material texture, deep clean blacks, strong contrast, clean whites, no haze, no softness.");
});

test("a garment's placement is fitted above the line about its hanger (smaller, never stretched); footwear untouched", () => {
  const single = { garment: { topY: 0.17, hemY: 0.83, left: 0.04, right: 0.964, centreX: 0.502, width: 0.924, widthToHeight: 1.049 }, box: { left: 0.04, right: 0.964, top: 0.043, bottom: 0.83 } };
  const f = fitSpecToHeadroom(single, 1086, 1448);
  assert.equal(f.garment.hemY, 0.78);
  assert.equal(f.garment.topY, 0.17, "the hanger stays where it is");
  assert.equal(f.box.bottom, 0.78);
  const k = (0.78 - 0.17) / (0.83 - 0.17);
  assert.ok(Math.abs((f.garment.right - f.garment.left) - (0.964 - 0.04) * k) < 0.003, "width scaled by the same factor as the length");
  const shoe = { shoe: { soleY: 0.743 }, box: { bottom: 0.338 } };
  assert.equal(fitSpecToHeadroom(shoe, 1086, 1448), shoe);
  assert.equal(fitSpecToHeadroom({ garment: { topY: 0.1, hemY: 0.7, left: 0.2, right: 0.8 } }, 1086, 1448).headroom, undefined, "already above the line");
  const b = fitBoxToHeadroom({ left: 0.24, right: 0.76, top: 0.14, bottom: 0.9 }, 1086, 1448);
  assert.equal(b.bottom, 0.78); assert.equal(b.top, 0.14);
});

// A product (blue block) on a two-tone floor, reaching `bottom` px.
const scene = async (W, H, top, bottom) => sharp({ create: { width: W, height: H, channels: 3, background: { r: 150, g: 150, b: 150 } } })
  .composite([
    { input: { create: { width: W, height: Math.round(H * 0.3), channels: 3, background: { r: 90, g: 80, b: 70 } } }, left: 0, top: H - Math.round(H * 0.3) },
    { input: { create: { width: Math.round(W * 0.4), height: bottom - top, channels: 3, background: { r: 10, g: 40, b: 220 } } }, left: Math.round(W * 0.3), top },
  ]).png().toBuffer();
const blueMask = async (buf) => {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const m = new Uint8Array(info.width * info.height);
  for (let i = 0; i < m.length; i++) m[i] = data[i * 3 + 2] > 160 && data[i * 3] < 80 ? 255 : 0;
  return { data: m, width: info.width, height: info.height };
};

test("the local fix: more background below, scaled back uniformly — the product is never stretched or covered by copies", async () => {
  const W = 600, H = 800;
  const img = await scene(W, H, 200, 720); // the product reaches 90%
  const before = productBox(await blueMask(img));
  const ext = await extendForHeadroom(img, W, H, before);
  assert.ok(ext.buffer && ext.added > 0);
  const m = await sharp(ext.buffer).metadata();
  assert.deepEqual([m.width, m.height], [W, H], "same size, same shape");
  const after = productBox(await blueMask(ext.buffer));
  assert.ok((after.bottom + 1) / H <= 0.78, `now ends at ${((after.bottom + 1) / H).toFixed(3)}`);
  const r0 = (before.right - before.left + 1) / (before.bottom - before.top + 1), r1 = (after.right - after.left + 1) / (after.bottom - after.top + 1);
  assert.ok(Math.abs(r0 - r1) < 0.02, "the product's proportions are kept (uniform scale)");
  // The added rows are background only: no product colour below it.
  const below = await blueMask(await sharp(ext.buffer).extract({ left: 0, top: after.bottom + 3, width: W, height: H - after.bottom - 3 }).png().toBuffer());
  assert.equal(below.data.reduce((n, v) => n + (v ? 1 : 0), 0), 0);
  // Nothing to fix → nothing changed.
  const ok = await extendForHeadroom(await scene(W, H, 100, 500), W, H, { top: 100, bottom: 499, left: 180, right: 419 });
  assert.equal(ok.buffer, null);
});

test("the finish: same size, JPEG, crisp mark; fixed when the product reaches in; the outline never costs the photo", async () => {
  const W = 600, H = 800, logs = [];
  const img = await scene(W, H, 200, 720);
  const outline = async (png, w, h) => (await blueMask(await sharp(png).resize(w, h, { fit: "fill" }).png().toBuffer())).data;
  const r = await finishForFrame(img, { outline, log: (m) => logs.push(m) });
  assert.deepEqual([r.width, r.height], [W, H]);
  assert.equal((await sharp(r.buffer).metadata()).format, "jpeg");
  assert.equal(await isCrisp(r.buffer), true);
  assert.equal(r.headroom.checked, true); assert.equal(r.headroom.fixed, true);
  assert.ok(r.headroom.bottom >= 0.89 && r.headroom.after <= 0.78);
  assert.match(logs[0], /background extended/);
  // No outline model / an outline that throws / a stand to the bottom edge with no plate: crisp only, said why.
  const none = await finishForFrame(img, {});
  assert.equal(none.headroom.checked, false); assert.match(none.headroom.why, /no outline model/);
  const bad = await finishForFrame(img, { outline: async () => { throw new Error("model gone"); } });
  assert.equal(bad.headroom.checked, false); assert.match(bad.headroom.why, /outline failed/);
  const stand = await finishForFrame(await scene(W, H, 200, 800), { outline });
  assert.equal(stand.headroom.checked, false); assert.match(stand.headroom.why, /bottom edge/);
  // Placed by code (Concrete, white catalogue): the known box, no outline.
  const placed = await finishForFrame(img, { placed: { left: 0.3, right: 0.7, top: 0.25, bottom: 0.9 } });
  assert.equal(placed.headroom.from, "placed"); assert.equal(placed.headroom.fixed, true);
});

test("product only: on a known plate the stand (same as the plate) drops out of the outline", async () => {
  const W = 384, H = 512;
  const plate = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 60, g: 60, b: 60 } } })
    .composite([{ input: { create: { width: 300, height: 120, channels: 3, background: { r: 235, g: 235, b: 230 } } }, left: 42, top: 380 }]).png().toBuffer(); // the plinth
  const photo = await sharp(plate).composite([{ input: { create: { width: 200, height: 100, channels: 3, background: { r: 200, g: 20, b: 20 } } }, left: 92, top: 280 }]).png().toBuffer();
  const outline = async () => { const m = new Uint8Array(W * H); for (let y = 280; y < 500; y++) for (let x = 42; x < 342; x++) m[y * W + x] = 255; return m; }; // shoe + plinth
  const m = await productOnly(photo, { outline, plate });
  const b = productBox(m);
  assert.ok((b.bottom + 1) / m.height < 0.76, `the shoe (ends at 380 of 512 = 74.2%), not the plinth (to 97.7%): ${(b.bottom + 1) / m.height}`);
});

test("crisp keeps the colours: deeper contrast, no hue change on saturated patches", async () => {
  const patches = [[200, 30, 30], [30, 160, 40], [20, 40, 200], [230, 200, 40], [120, 60, 160]];
  const W = 100 * patches.length, H = 100;
  const img = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 128, g: 128, b: 128 } } })
    .composite(patches.map(([r, g, b], i) => ({ input: { create: { width: 80, height: 80, channels: 3, background: { r, g, b } } }, left: i * 100 + 10, top: 10 })))
    .png().toBuffer();
  const { data: out, info } = await (await crisp(img, W, H)).raw().toBuffer({ resolveWithObject: true });
  const c = info.channels;
  const hue = (r, g, b) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return 0; const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (h * 60 + 360) % 360; };
  patches.forEach(([r, g, b], i) => {
    const o = ((50 * W) + i * 100 + 50) * c;
    const dh = Math.abs(hue(out[o], out[o + 1], out[o + 2]) - hue(r, g, b));
    // (< 8°: on a flat, fully saturated patch the black point clips the weakest channel to 0 — blue 20,40,200 →
    // 1,1,168 reads 7° — a contrast effect, not a colour change; any real hue change is tens of degrees.)
    assert.ok(Math.min(dh, 360 - dh) < 8, `patch ${i}: hue moved ${dh.toFixed(1)}°`);
  });
});

test("crisp never pulls a lone product on white to black: the black point is bounded (a natural contrast boost only)", async () => {
  const img = await sharp({ create: { width: 900, height: 1200, channels: 3, background: "#fff" } })
    .composite([{ input: { create: { width: 300, height: 900, channels: 3, background: { r: 200, g: 40, b: 120 } } }, left: 300, top: 150 }]).png().toBuffer();
  const { data, info } = await (await crisp(img, 900, 1200)).raw().toBuffer({ resolveWithObject: true });
  const o = (600 * 900 + 450) * info.channels;
  const [r, g, b] = [data[o], data[o + 1], data[o + 2]];
  assert.ok(Math.abs(r - 200) <= 20 && g <= 40 && Math.abs(b - 120) <= 20, `magenta 200,40,120 stays magenta: ${r},${g},${b}`);
  const w = ((50 * 900) + 50) * info.channels;
  assert.ok(data[w] >= 250 && data[w + 1] >= 250 && data[w + 2] >= 250, "the white stays white");
});

test("the fix never copies product pixels: a product touching the bottom gets a floor made from the background either side", async () => {
  const W = 600, H = 800;
  const img = await scene(W, H, 300, 800); // blue product down to the last row
  const box = productBox(await blueMask(img));
  assert.equal(box.bottom, H - 1);
  const ext = await extendForHeadroom(img, W, H, box);
  assert.ok(ext.buffer);
  const after = productBox(await blueMask(ext.buffer));
  const below = await blueMask(await sharp(ext.buffer).extract({ left: 0, top: after.bottom + 3, width: W, height: H - after.bottom - 3 }).png().toBuffer());
  assert.equal(below.data.reduce((n, v) => n + (v ? 1 : 0), 0), 0, "no blue streak under the product");
});

test("a product filling the width is not extended (said); one near a side gets its columns on the clear side", async () => {
  const W = 600, H = 800;
  const wide = await extendForHeadroom(await scene(W, H, 200, 760), W, H, { top: 200, bottom: 759, left: 0, right: W - 1 });
  assert.ok(wide.buffer); assert.equal(wide.sides, "from the wall above", "near both sides: the side columns come from the wall above it");
  const wm = productBox(await blueMask(wide.buffer));
  assert.ok((wm.bottom + 1) / H <= 0.78);
  const full = await extendForHeadroom(await scene(W, H, 0, 760), W, H, { top: 0, bottom: 759, left: 0, right: W - 1 });
  assert.equal(full.buffer, null); assert.match(full.why, /fills the width and the height/);
  const img = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 150, g: 150, b: 150 } } })
    .composite([{ input: { create: { width: 300, height: 560, channels: 3, background: { r: 10, g: 40, b: 220 } } }, left: 0, top: 200 }]).png().toBuffer();
  const side = await extendForHeadroom(img, W, H, { top: 200, bottom: 759, left: 0, right: 299 });
  assert.equal(side.sides, "right");
  const m = await blueMask(side.buffer), b = productBox(m);
  assert.equal(b.left, 0, "the product still starts at the left edge (nothing mirrored in front of it)");
});

test("with no plate, an outline that ends in a wide slab (a plinth) is not judged", async () => {
  const W = 100, H = 200, data = new Uint8Array(W * H);
  for (let y = 40; y < 140; y++) for (let x = 35; x < 65; x++) data[y * W + x] = 255; // the product
  for (let y = 140; y < 170; y++) for (let x = 10; x < 90; x++) data[y * W + x] = 255; // the plinth
  const m = { data, width: W, height: H };
  assert.equal(standAtBottom(m, productBox(m)), true);
  const g = new Uint8Array(W * H); for (let y = 40; y < 170; y++) for (let x = 35; x < 65; x++) g[y * W + x] = 255;
  const m2 = { data: g, width: W, height: H };
  assert.equal(standAtBottom(m2, productBox(m2)), false, "a hanging garment is judged");
});

test("productBox follows a thin strap hanging from the product; a lone speck below is still ignored", () => {
  const W = 384, H = 512, data = new Uint8Array(W * H);
  for (let y = 100; y < 391; y++) for (let x = 150; x < 250; x++) data[y * W + x] = 255; // the body to row 390
  for (let y = 391; y < 471; y++) data[y * W + 200] = data[y * W + 201] = 255;          // a 2 px strap to row 470
  data[500 * W + 10] = data[500 * W + 11] = 255;                                         // a speck
  assert.equal(productBox({ data, width: W, height: H }).bottom, 470);
});

// 2 Dec 2026: every Generate stalled at "Finishing the photo…". CLAHE on Gemini's 4K photo (3584×4800) took 8–9
// minutes on the function's two CPUs and changed no pixel at all (measured on real generated photos).
test("crisp at Gemini's 4K size: no CLAHE past 2K wide, done in seconds, same size; at or under 2K exactly as before", async () => {
  assert.equal(CLAHE_MAX_PIXELS, 2048 * 2731);
  const noise = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: "#8a7a6a", noise: { type: "gaussian", mean: 128, sigma: 30 } } }).png({ compressionLevel: 1 }).toBuffer();
  const big = await noise(3584, 4800);
  const t = Date.now();
  const out = await (await crisp(big, 3584, 4800)).jpeg({ quality: 92 }).toBuffer();
  const took = Date.now() - t;
  const m = await sharp(out).metadata();
  assert.deepEqual([m.width, m.height], [3584, 4800]);
  assert.ok(took < 15_000, `crisp on a 4K photo took ${took} ms (with CLAHE it is 30 s on eight cores, over a minute on two)`);
  // A landscape photo of the same pixel count is treated the same (the limit is pixels, not width).
  const wide = await noise(4800, 3584);
  const t2 = Date.now();
  await (await crisp(wide, 4800, 3584)).jpeg({ quality: 92 }).toBuffer();
  assert.ok(Date.now() - t2 < 15_000, "a 4K landscape photo still took CLAHE");
  // Under the limit the operations are unchanged: the same bytes as the pipeline written out with CLAHE.
  const small = await noise(600, 800);
  const { lo, hi } = await (await import("../lib/frame-headroom.mjs")).crispLevels(small);
  const k = 255 / Math.max(1, hi - lo);
  const want = await sharp(small).clahe({ width: 75, height: 100, maxSlope: 2 }).linear(1.06 * k, -1.06 * k * lo - 9).modulate({ saturation: 1.08 }).sharpen({ sigma: 0.9, m1: 0.5, m2: 1.4, x1: 2, y2: 8, y3: 16 }).raw().toBuffer();
  const got = await (await crisp(small, 600, 800)).raw().toBuffer();
  assert.ok(want.equals(got), "crisp under 2K wide changed");
});

test("the frame finish is time-limited: past the limit the plain master is kept and the reason is recorded", async () => {
  const { toFramedMaster } = await import("../newArrivals/studio/compose.mjs");
  const photo = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#777" } }).png().toBuffer();
  const logs = [];
  const r = await toFramedMaster(photo, { width: 3, height: 4 }, { limitMs: 50, finish: () => new Promise(() => {}), log: (m) => logs.push(m) });
  const m = await sharp(r.buffer).metadata();
  assert.equal(m.format, "jpeg");
  assert.match(r.headroom.why, /took more than/);
  assert.ok(logs.some((l) => /plain master is kept/.test(l)));
});
