// The bottom-blur gate (Junid, 11 Dec 2026): a smeared bottom band is flagged; a sharp photo, a plain backdrop and a
// white floor are not.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { checkBottomBlur, safeBottomBlur, blurFields, BLUR_FLAG, BLUR_NOTE } from "../lib/bottom-blur.mjs";

const W = 768, H = 1024;
// A mesh-like wall with dark posts, edge to edge.
function wall() {
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const post = x % 192 < 30;
    const v = post ? 20 : (x + y) % 12 < 3 || (x - y + 1200) % 12 < 3 ? 40 : 175;
    raw.set([v, v, v], (y * W + x) * 3);
  }
  return sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
}
/** The old smear: the bottom `share` blurred and darkened. */
async function smeared(img, share) {
  const h = Math.round(H * share);
  const soft = await sharp(await sharp(img).extract({ left: 0, top: H - h, width: W, height: h }).png().toBuffer()).blur(6).modulate({ brightness: 0.85 }).png().toBuffer();
  return sharp(img).composite([{ input: soft, left: 0, top: H - h }]).jpeg({ quality: 92 }).toBuffer();
}

test("a sharp photo passes; the same photo with a blurred bottom band fails", async () => {
  const img = await wall();
  assert.equal((await checkBottomBlur(img)).blurred, false);
  for (const share of [0.05, 0.1, 0.15]) assert.equal((await checkBottomBlur(await smeared(img, share))).blurred, true, `a ${share * 100}% smear`);
});

test("a plain white backdrop is not judged, and a white floor across the bottom is not a blur", async () => {
  const plain = await sharp({ create: { width: W, height: H, channels: 3, background: "#fff" } }).png().toBuffer();
  assert.equal((await checkBottomBlur(plain)).blurred, false);
  for (const colour of ["#ebebeb", "#d7d7d7", "#969696", "#202020"]) {
    const floor = await sharp(await wall()).composite([{ input: { create: { width: W, height: 160, channels: 3, background: colour } }, left: 0, top: H - 160 }]).png().toBuffer();
    assert.equal((await checkBottomBlur(floor)).blurred, false, colour);
  }
});

test("a shoe's white plinth filling the bottom is not a blur", async () => {
  const plinth = Buffer.from(`<svg width="${W}" height="${H}"><rect x="90" y="760" width="590" height="270" rx="40" fill="#d2d2d0"/><rect x="190" y="840" width="390" height="90" fill="#111"/></svg>`);
  assert.equal((await checkBottomBlur(await sharp(await wall()).composite([{ input: plinth }]).jpeg().toBuffer())).blurred, false);
});

test("a check that cannot run never costs the photo", async () => {
  const r = await safeBottomBlur(Buffer.from("not a photo"));
  assert.equal(r.blurred, false); assert.equal(r.checked, false);
});

test("what a flagged photo carries: the flag and the note (kept beside any note it already had)", () => {
  assert.deepEqual(blurFields({ blurred: false }), {});
  assert.deepEqual(blurFields({ blurred: true }), { qualityFlag: BLUR_FLAG, note: BLUR_NOTE });
  assert.equal(blurFields({ blurred: true }, "Check the box.").note, `${BLUR_NOTE} Check the box.`);
});
