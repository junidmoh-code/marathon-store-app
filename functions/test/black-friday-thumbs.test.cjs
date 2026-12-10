// bfThumb (21 Nov 2026): the card's list thumbnails — only product photos in our bucket, one per photo version.
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const { _internals: t } = require("../blackFriday/thumbs.js");

const url = (path, token = "tok1") => `https://firebasestorage.googleapis.com/v0/b/${t.BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;

test("only a product photo in the app's bucket is thumbnailed; one thumbnail per photo VERSION (Storage generation), whatever token is sent", () => {
  const a = t.sourceOf(url("products/p1/black_friday/gen_1.jpg"));
  assert.equal(a.path, "products/p1/black_friday/gen_1.jpg");
  assert.match(t.thumbPathOf(a, "111"), /^products\/p1\/card_thumbs\/[0-9a-z]+_w360\.webp$/);
  assert.equal(t.thumbPathOf(t.sourceOf(url("products/p1/black_friday/gen_1.jpg", "anything")), "111"), t.thumbPathOf(a, "111"), "the token never names a thumbnail");
  assert.notEqual(t.thumbPathOf(a, "222"), t.thumbPathOf(a, "111"), "a re-shot photo gets a new one");
  for (const bad of [
    "https://evil.example/v0/b/x/o/products%2Fp1%2Fa.jpg", url("eftProofs/p1/a.jpg"), url("products/p1/../x/a.jpg"), url("products/p1/card_thumbs/a.webp"),
    url("products/p1/a.json"), `https://firebasestorage.googleapis.com/v0/b/other-bucket/o/products%2Fp1%2Fa.jpg`, "not a url",
  ]) assert.equal(t.sourceOf(bad), null, bad);
});

test("the thumbnail is made once (360 px WebP, the right way up) and then reused", async () => {
  const files = new Map([["products/p1/photo.jpg", await sharp({ create: { width: 3000, height: 4000, channels: 3, background: "#a52" } }).jpeg().toBuffer()]]);
  let downloads = 0;
  const bucket = { file: (p) => ({ getMetadata: async () => [{ generation: "777", size: String(files.get(p).length) }], exists: async () => [files.has(p)], download: async () => { downloads++; return [files.get(p)]; }, save: async (b) => { files.set(p, b); } }) };
  const src = t.sourceOf(url("products/p1/photo.jpg"));
  const thumbPath = await t.ensureThumb(src, { bucket, sharp });
  const m = await sharp(files.get(thumbPath)).metadata();
  assert.deepEqual([m.format, m.width, m.height], ["webp", 360, 480]);
  await t.ensureThumb(t.sourceOf(url("products/p1/photo.jpg", "another-token")), { bucket, sharp });
  assert.equal(downloads, 1, "kept, never made twice");
});

test("the opened photo's copy: 1280 px, kept beside the thumbnail; any other size asked for is the thumbnail", async () => {
  assert.equal(t.widthOf("1280"), 1280);
  for (const w of [undefined, "360", "4000", "abc"]) assert.equal(t.widthOf(w), 360);
  const files = new Map([["products/p1/photo.jpg", await sharp({ create: { width: 3000, height: 4000, channels: 3, background: "#a52" } }).jpeg().toBuffer()]]);
  const bucket = { file: (p) => ({ getMetadata: async () => [{ generation: "777", size: String(files.get(p).length) }], exists: async () => [files.has(p)], download: async () => [files.get(p)], save: async (b) => { files.set(p, b); } }) };
  const src = t.sourceOf(url("products/p1/photo.jpg"));
  const view = await t.ensureThumb(src, { bucket, sharp }, 1280);
  assert.match(view, /_w1280\.webp$/);
  const m = await sharp(files.get(view)).metadata();
  assert.deepEqual([m.format, m.width, m.height], ["webp", 1280, 1707]);
  assert.notEqual(await t.ensureThumb(src, { bucket, sharp }), view);
});
