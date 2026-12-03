// ONE SHARED GENERATOR (Junid, 20 Nov 2026). Every in-app Generate — New
// Arrivals' newArrivalsStudio and Black Friday's bfGenerate — must make its
// photo with the SAME function (studio.mjs generate), the SAME model, the SAME
// prompt, the SAME size and the SAME composition and finishing. This file fails
// the moment any Generate path drifts from that, and pins the restored request
// to the last-good New Arrivals photos (4 Oct 2026, G-0101 and G-0119).
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const sharp = require("sharp");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const { _internals: na } = require("../newArrivals/studio.js");
const bf = require("../blackFriday/generate.js")._internals;
const generation = require("../newArrivals/studio/config/generation.json");
const spec = require("../newArrivals/studio/config/layout-spec.json");
const lastGood = require("./fixtures/last-good-na-requests.json");
const { CONDITION_CLAUSE } = require("../lib/photo-prompt.cjs");

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jpeg = (w, h, colour) => sharp({ create: { width: w, height: h, channels: 3, background: colour } }).jpeg().toBuffer();
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const PID = "p1791099990000";

/** The same product, plate, reference, source photo and model answer for both cards. */
async function shared() {
  const plate = { buffer: await jpeg(543, 724, "#888"), width: 543, height: 724, file: "fence-single.png" };
  const shoePlate = { buffer: await jpeg(543, 724, "#999"), width: 543, height: 724, file: "footwear-plate.png" };
  const reference = { buffer: await jpeg(300, 400, "#444"), width: 300, height: 400, file: "footwear-reference.png" };
  const source = await jpeg(400, 500, "#a52");
  const answer = await jpeg(1792, 2400, "#357");
  return { plate, shoePlate, reference, source, answer };
}

function recorder(calls, answer) {
  return async (model, parts, imageConfig) => {
    calls.push({ model, imageConfig, texts: parts.filter((p) => p.text).map((p) => p.text), images: parts.filter((p) => !p.text).map((p) => sha(JSON.stringify(p))) });
    return { buffer: answer, mime: "image/jpeg", usage: { promptTokenCount: 9000, candidatesTokenCount: 2000, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 2000 }] }, request: { imageConfig } };
  };
}

function assetsFor(s, kind) {
  return {
    loadPlate: async (k) => (k === "footwear" ? s.shoePlate : s.plate),
    loadReference: async (k) => (k === "footwear" ? s.reference : null),
    loadPlateFile: async (f) => (f === "footwear-plate.png" ? s.shoePlate : s.plate),
    libraryBox: async () => null,
    loadExamples: async () => [],
    _kind: kind,
  };
}

async function runNewArrivals(product, s) {
  const db = makeFakeDb({
    products: { [PID]: { photoUrl: "https://x/orig.jpg", stockPrice: 300, ...product } },
    new_arrivals: { genSeq: 1, items: { [PID]: { pid: PID, status: "new", enqueuedAt: 5, statusAt: 5, name: product.name, categoryKey: product.categoryKey, originalUrl: "https://x/orig.jpg" } }, by_status: { new: { [PID]: 5 } } },
  });
  const calls = [], uploads = [];
  let clock = 1_791_100_000_000;
  await na.studioGenerate(db, { pid: PID }, "junid", {
    now: () => (clock += 1000),
    bucket: { name: "b", file: (p) => ({ save: async (buf) => { uploads.push({ path: p, buf }); } }) },
    fetchBytes: async () => ({ buffer: s.source }),
    assets: assetsFor(s),
    fx: async () => ({ rate: 18 }),
    image: recorder(calls, s.answer),
    outline: null, // the frame headroom's outline model is not run here (lib/frame-headroom.mjs has its own tests)
  });
  return { calls, master: uploads.find((u) => /\/gen_\d+\.(jpg|png)$/.test(u.path)) };
}

async function runBlackFriday(product, kind, s) {
  const db = makeFakeDb({
    products: { [PID]: { photoUrl: "https://x/orig.jpg", stockPrice: 300, ...product } },
    bf_campaign_2026: { items: { main: { [PID]: { name: product.name, price: 300, qty: 40, kind, photo: "https://x/orig.jpg" } } } },
  });
  const calls = [], uploads = [];
  let clock = 1_791_100_000_000;
  await bf.bfGenerate(db, { pid: PID }, "junid", {
    now: () => (clock += 1000),
    bucket: { name: "b", file: (p) => ({ save: async (buf) => { uploads.push({ path: p, buf }); } }) },
    fetchBytes: async () => ({ buffer: s.source }),
    assets: assetsFor(s),
    fx: async () => ({ rate: 18 }),
    image: recorder(calls, s.answer),
    outline: null, // the frame headroom's outline model is not run here (lib/frame-headroom.mjs has its own tests)
  });
  return { calls, master: uploads.find((u) => /\/gen_\d+\.(jpg|png)$/.test(u.path)) };
}

for (const [label, product, kind] of [
  ["footwear (soccer boots, a brand)", { name: "Adidas F50 Elite Laceless Blue/Lime Soccer Boots", categoryKey: "soccer-boots", brand: "Adidas" }, "sneakers"],
  ["footwear (slides)", { name: "Diesel Big D Slide Navy White", categoryKey: "slides", brand: "Diesel" }, "sneakers"],
  ["clothing (one garment)", { name: "Grey Fleece Hoodie", categoryKey: "hoodies" }, "clothing"],
  ["clothing (a two-piece set)", { name: "Tracksuit Black", categoryKey: "tracksuits" }, "clothing"],
]) {
  test(`SAME REQUEST, SAME PHOTO — ${label}: New Arrivals and Black Friday send the model the identical request and keep the identical master`, async () => {
    const s = await shared();
    const a = await runNewArrivals(product, s);
    const b = await runBlackFriday(product, kind, s);
    assert.equal(a.calls.length, 1); assert.equal(b.calls.length, 1);
    assert.equal(b.calls[0].model, a.calls[0].model, "the same model");
    assert.equal(a.calls[0].model, generation.imageModel);
    assert.deepEqual(b.calls[0].imageConfig, a.calls[0].imageConfig, "the same size and aspect");
    assert.equal(a.calls[0].imageConfig.imageSize, generation.imageSize);
    assert.deepEqual(b.calls[0].texts, a.calls[0].texts, "the same prompt and labels, word for word");
    assert.deepEqual(b.calls[0].images, a.calls[0].images, "the same images (plate, reference, layout diagram, product), in the same order");
    assert.ok(a.master && b.master, "both kept a photo");
    assert.equal(sha(b.master.buf), sha(a.master.buf), "the same finishing, byte for byte");
    assert.match(a.master.path, /\/new_arrivals\/gen_\d+\.jpg$/);
    assert.match(b.master.path, /\/black_friday\/gen_\d+\.jpg$/);
    const m = await sharp(b.master.buf).metadata();
    assert.deepEqual([m.format, m.width, m.height], ["jpeg", 1792, 2389], "the master at the model's full resolution (cropped to the plate's 3:4), JPEG — never the plate's 543 px");
  });
}

test("SAME SIZE AND FINISHING for a kind with no New Arrivals plate (caps, perfume …): the shared generator's model, size and master", async () => {
  const s = await shared();
  const b = await runBlackFriday({ name: "Cap C", categoryKey: "caps-beanies" }, "headwear", s);
  assert.equal(b.calls[0].model, generation.imageModel);
  assert.equal(b.calls[0].imageConfig.imageSize, generation.imageSize);
  const { toFramedMaster } = await import("../newArrivals/studio/compose.mjs");
  assert.equal(sha(b.master.buf), sha((await toFramedMaster(s.answer, s.plate)).buffer), "the one finishing step (+ the frame finish, 1 Dec 2026)");
});

test("THE LAST-GOOD PROMPTS are rebuilt byte for byte (G-0101 footwear, G-0119 clothing — 4 Oct 2026)", async () => {
  const { studioPrompt } = await import("../newArrivals/studio/prompt.mjs");
  const { placementText, garmentPlacementText } = await import("../newArrivals/studio/compose.mjs");
  for (const g of [lastGood.g0101, lastGood.g0119]) {
    const { kind, categoryKey, productName, boxMode } = g.args;
    // THE GARMENT FINISH (Junid, 21 Nov 2026) is the one paragraph added to clothing since: with it switched off
    // (and steam as it was on 4 Oct) the prompt is still the last-good one byte for byte; with it on, it is the
    // last-good one with exactly that paragraph before the studio brief.
    const asOn4Oct = { ...generation.layers, garmentFinish: false, steam: true };
    const p = studioPrompt({ kind, categoryKey, productName, boxMode, conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]), layers: asOn4Oct });
    assert.equal(p.text, g.promptText, `${g.code}: the prompt drifted from the last-good one`);
    const now = studioPrompt({ kind, categoryKey, productName, boxMode, conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]), layers: generation.layers });
    if (kind === "footwear") assert.equal(now.text, g.promptText, `${g.code}: footwear is untouched by the garment finish`);
    else {
      // A garment now gets the garment prompt (steam first — Junid, 29 Nov 2026); the 4 Oct one is rebuilt above.
      const { garmentPrompt } = await import("../newArrivals/studio/prompt.mjs");
      assert.deepEqual(now.layers, ["garmentFinish"]);
      assert.equal(studioPrompt({ kind, categoryKey, productName, boxMode, conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]), garmentPlacement: garmentPlacementText(kind, spec[kind]), layers: generation.layers, garmentPromptVariant: generation.garmentPrompt }).text,
        garmentPrompt({ kind, productName, placement: garmentPlacementText(kind, spec[kind]), variant: generation.garmentPrompt }), `${g.code}: the garment prompt`);
    }
    assert.equal(`${p.version}`, g.promptVersion.match(/\((.*)\)$/)[1]);
    assert.equal(g.model, generation.imageModel, `${g.code}: the same model`);
  }
  // The last-good footwear reference is the one sent again.
  const { ROLES } = await import("../newArrivals/studio/compose.mjs");
  assert.equal(ROLES.footwear.reference, lastGood.g0101.inputs.find((i) => i.role === "reference").file);
  assert.equal(ROLES.footwear.plate, lastGood.g0101.inputs.find((i) => i.role === "plate").file);
  assert.equal(ROLES.single.plate, lastGood.g0119.inputs.find((i) => i.role === "plate").file);
  assert.equal(ROLES.single.reference, null, "G-0119 was sent no reference");
  assert.deepEqual(lastGood.g0101.inputs.map((i) => i.role), ["plate", "reference", "layoutDiagram", "source", "box"]);
});

test("THE COMPOSITION is Gemini's own (the last-good setup): no plate-lock cut-and-paste; the settings are the restored ones", () => {
  assert.equal(generation.imageModel, "gemini-3-pro-image");
  assert.equal(generation.imageSize, "4K");
  assert.equal(generation.footwearCorrection, false, "the 5 Oct plate lock pasted the shoe small and the box floating");
  assert.equal(generation.defaultMethod, "full");
  assert.equal(generation.finish, "master-jpeg-q92");
});

test("NO GENERATE PATH HAS ITS OWN MODEL, PROMPT, SIZE OR FINISHING: both callables call studio.generate; nothing else picks a model, a size or encodes the photo", () => {
  const bfSrc = read("blackFriday/generate.js");
  const naSrc = read("newArrivals/studio.js");
  for (const [name, src] of [["blackFriday/generate.js", bfSrc], ["newArrivals/studio.js", naSrc]]) {
    // New Arrivals runs it as the Gemini stage of the photo pipeline (2 Dec 2026): it hands studio.generate itself
    // to the stage runner (studio/stages.mjs), which calls exactly the function it was given.
    assert.match(src, name === "newArrivals/studio.js" ? /generate: studio\.generate\b/ : /studio\.generate\(args\)/, `${name} calls the shared generator`);
    // Black Friday's stage chain (3 Dec 2026) hands the same function to the same stage runner.
    if (name === "blackFriday/generate.js") assert.match(src, /generate: studio\.generate\b/, `${name}'s stage chain calls the shared generator`);
    assert.doesNotMatch(src, /studio\.generateOne\(|generateOther\(/, `${name} never bypasses studio.generate`);
    assert.doesNotMatch(src, /imageSize\s*:\s*["'`]|["'`][124]K["'`]/, `${name} names no image size of its own`);
    const code = src.split("\n").map((l) => l.replace(/(^|\s)\/\/.*$/, "")).join("\n"); // comments may name an engine
    assert.doesNotMatch(code, /["'`][^"'`\n]*(gemini-[0-9][^"'`\n]*image|flash-image|gpt-image)[^"'`\n]*["'`]/, `${name} names no image model of its own`);
    assert.doesNotMatch(src, /\.jpeg\(|\.png\(|\.webp\(|toCanvas|toMaster|deps\.finish|finish: async/, `${name} has no finishing step of its own`);
  }
  assert.doesNotMatch(bfSrc, /promptFor\(|textPart\(|imagePart\(/, "Black Friday builds no prompt of its own");
  // The stage runner calls the generator it is handed and nothing else of Gemini's: no model, size, prompt or finishing.
  const stagesSrc = read("newArrivals/studio/stages.mjs");
  assert.match(stagesSrc, /await generate\(\{ \.\.\.args,/, "the Gemini stage is the shared generator, with the tap's own arguments");
  assert.doesNotMatch(stagesSrc, /generateOne\(|generateOther\(|generateKit\(|imageSize|textPart\(|imagePart\(|\.jpeg\(|\.png\(|toMaster|sharp\(|["']sharp["']/, "the stage runner has no model, prompt, size or finishing of its own");
  assert.match(bfSrc, /generation: e\.generation/);
  assert.match(naSrc, /generation: deps\.generation \|\| generation/);
  const studioSrc = read("newArrivals/studio/studio.mjs");
  assert.doesNotMatch(studioSrc, /imageSize\s*:\s*["'`]/, "the shared generator takes its size from generation.json");
  assert.doesNotMatch(studioSrc, /deps\.finish|deps\.lossless|toCanvas\(/, "no caller-supplied or plate-sized finishing");
  // generateOne, generateOther and (Style Kit Catalogue, 20 Nov 2026) generateKit: the same finishing, the same size —
  // since 1 Dec 2026 toFramedMaster (toMaster's crop + the frame headroom and crisp finish, lib/frame-headroom.mjs).
  assert.equal((studioSrc.match(/await toFramedMaster\(/g) || []).length, 4, "generateOne (+ its footwear correction), generateOther and generateKit all finish with toFramedMaster");
  assert.equal((studioSrc.match(/await toMaster\(/g) || []).length, 0, "none skips the frame finish");
  assert.equal((studioSrc.match(/textPart\(framing\)/g) || []).length, 3, "generateOne, generateOther and generateKit all send the frame + crisp lines");
  assert.equal((studioSrc.match(/imageSize: generation\.imageSize/g) || []).length, 3, "generateOne, generateOther and generateKit all ask generation.imageSize");
});

// The fake RTDB stores a ServerValue.increment as its sentinel: read its amount.
const failedZar = (snap) => { const v = snap.val(); return typeof v === "number" ? v : Number(v?.[".sv"]?.increment ?? v?.increment ?? 0); };
// ── THE ORIGINAL GIVEN BACK: refused, no automatic retry (29 Nov 2026); the cut-out input is a manual choice ─────
const cutoutPng = () => sharp({ create: { width: 200, height: 260, channels: 4, background: { r: 20, g: 30, b: 120, alpha: 1 } } }).extend({ top: 20, bottom: 20, left: 20, right: 20, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
async function echoWorld(card, { echoTimes = 1, input, kit = null, staffLike = false, bfKind = "clothing", product: productAs = null, pipeline = null, stageRunners = null, photoroomKeys = null } = {}) {
  const s = await shared();
  const product = productAs || { name: "Ajax away soccer jersey", categoryKey: "t-shirts" };
  const calls = [], uploads = [], cut = [];
  let n = 0;
  const image = async (model, parts, imageConfig) => {
    calls.push({ model, imageConfig, texts: parts.filter((p) => p.text).map((p) => p.text), images: parts.filter((p) => !p.text).map((p) => sha(JSON.stringify(p))) });
    n++;
    // The model hands back the picture it was SENT (upscaled) — the garment's cut-out — echoTimes times; then a real
    // photo. (staffLike: a real photo that happens to look like the staff photo, which the model never saw.)
    const last = parts.filter((p) => !p.text).at(-1);
    const sentBuf = Buffer.from((last.inlineData || last.inline_data).data, "base64");
    const buffer = staffLike ? await sharp(s.source).resize(1792, 2240).jpeg().toBuffer() : n <= echoTimes ? await sharp(sentBuf).resize(1792, 2240, { fit: "fill" }).jpeg().toBuffer() : s.answer;
    return { buffer, mime: "image/jpeg", usage: { promptTokenCount: 9000, candidatesTokenCount: 2000, candidatesTokensDetails: [{ modality: "IMAGE", tokenCount: 2000 }] }, request: { imageConfig } };
  };
  const cutout = async (buf) => { cut.push(buf.length); return { png: await cutoutPng(), method: "test" }; };
  let clock = 1_791_100_000_000;
  const common = { now: () => (clock += 1000), bucket: { name: "b", file: (p) => ({ save: async (buf) => { uploads.push({ path: p, buf }); } }) }, fetchBytes: async () => ({ buffer: s.source }), assets: assetsFor(s), fx: async () => ({ rate: 18 }), image, cutout, ...(kit ? { kit } : {}), ...(stageRunners ? { stageRunners } : {}), ...(photoroomKeys ? { photoroomKeys } : {}) };
  let db, run;
  if (card === "na") {
    db = makeFakeDb({ products: { [PID]: { photoUrl: "https://x/orig.jpg", stockPrice: 300, ...product } }, new_arrivals: { genSeq: 1, items: { [PID]: { pid: PID, status: "new", enqueuedAt: 5, statusAt: 5, name: product.name, categoryKey: product.categoryKey } }, by_status: { new: { [PID]: 5 } } } });
    run = () => na.studioGenerate(db, { pid: PID }, "junid", common);
  } else {
    db = makeFakeDb({ products: { [PID]: { photoUrl: "https://x/orig.jpg", stockPrice: 300, ...product } }, bf_campaign_2026: { items: { main: { [PID]: { name: product.name, price: 300, qty: 40, kind: bfKind } } } } });
    run = () => bf.bfGenerate(db, { pid: PID, ...(input ? { input } : {}), ...(input === "cutout" ? { place: true } : {}), ...(pipeline ? { pipeline } : {}) }, "junid", common);
  }
  return { s, db, calls, uploads, cut, run };
}

for (const card of ["na", "bf"]) {
  test(`ORIGINAL GIVEN BACK (${card === "na" ? "New Arrivals" : "Black Friday"}): refused, nothing stored, NO automatic retry (Junid, 29 Nov 2026)`, async () => {
    const w = await echoWorld(card);
    await assert.rejects(w.run(), card === "na" ? /gave back the original photo, so nothing was kept/ : /Failed, tap to retry/);
    assert.equal(w.calls.length, 1, "one tap = one image call");
    assert.equal(w.cut.length, 1, "a garment's cut-out is made once — as the INPUT only (29 Nov 2026)");
    assert.equal(w.uploads.filter((u) => /\/gen_\d+\.jpg$/.test(u.path)).length, 0, "the echo was never stored");
    if (card === "bf") assert.ok(failedZar(await w.db.ref("bf_campaign_2026/stats/failedZar").once("value")) > 3, "the refused image's real cost is booked once");
    else assert.ok(Number((await w.db.ref("new_arrivals/stats/totalSpentZar").once("value")).val()?.[".sv"]?.increment ?? (await w.db.ref("new_arrivals/stats/totalSpentZar").once("value")).val()) > 3, "the refused image's real cost is booked");
  });
}

test("A BAG IS SENT AS ITS CUT-OUT (3 Dec 2026): the place note before it, and Gemini is told the fence has no floor", async () => {
  const { PRODUCT_PLACE_NOTE, NO_FLOOR_NOTE } = await import("../newArrivals/studio/studio.mjs");
  const w = await echoWorld("bf", { echoTimes: 0, bfKind: "bags", product: { name: "Air Jordan bag black", categoryKey: "bags", category: "Accessories" } });
  await w.run();
  assert.equal(w.calls.length, 1, "one image call");
  assert.equal(w.cut.length, 1, "cut out once, as the input");
  assert.ok(w.calls[0].texts.includes(PRODUCT_PLACE_NOTE), "the place note is sent");
  assert.ok(w.calls[0].texts.includes(NO_FLOOR_NOTE), "no floor, shelf or pedestal on the fence plate");
  const ph = (await w.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val();
  assert.equal(ph.gens[ph.genId].input, "cutout", "the record says what was sent");
  // A SET keeps its staff photo: a cut-out can drop a small piece.
  const { SET_NAME } = await import("../newArrivals/studio/studio.mjs");
  for (const n of ["The north face backpack (3in set )cream white", "Bag 3 in 1 black", "2 piece tracksuit", "2 pieces bag", "3pcs set"]) assert.ok(SET_NAME.test(n), n);
  for (const n of ["Air Jordan bag black", "Nike tote bag shoulder black 9026#", "Sunset cap"]) assert.ok(!SET_NAME.test(n), n);
  // A bag's matte is sent as it is: the garment rules (the stand pole) would cut a dark strap hanging below it.
  const { sourceFor } = await import("../newArrivals/studio/studio.mjs");
  const W = 200, H = 400, px = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const body = y >= 20 && y < 300 && x >= 20 && x < 180, strap = y >= 300 && y < 380 && x >= 95 && x < 105; if (body || strap) { const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = 15; px[i + 3] = 255; } }
  const matte = await sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();
  const heightOf = async (garment) => { const r = await sourceFor({ deps: { fetchBytes: async () => ({ buffer: matte }), cutout: async () => ({ png: matte }) }, originalUrl: "u", input: "photo", preferCutout: true, garment }); return (await sharp(r.orig).trim({ threshold: 40 }).metadata()).height; };
  const asBag = await heightOf(false), asGarment = await heightOf(true);
  assert.ok(asBag > asGarment * 1.15, `the strap is kept on a bag (${asBag}) and cut as a pole on a garment (${asGarment})`);
  // …nothing is trimmed off a bag that fills its box (an opaque corner is not "the background"), and a pale,
  // half-opaque panel is lifted back to solid, not washed out towards white.
  const { liftAlpha } = await import("../newArrivals/studio/studio.mjs");
  const full = Buffer.alloc(100 * 100 * 4);
  for (let i = 0; i < 100 * 100; i++) { const x = i % 100, y = Math.floor(i / 100), mid = x >= 40 && x < 60 && y >= 40 && y < 60; full[i * 4] = mid ? 200 : 20; full[i * 4 + 1] = 20; full[i * 4 + 2] = 20; full[i * 4 + 3] = mid ? 120 : 255; }
  const lifted = await liftAlpha(await sharp(full, { raw: { width: 100, height: 100, channels: 4 } }).png().toBuffer());
  const lm = await sharp(lifted).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([lm.info.width, lm.info.height], [100, 100], "nothing trimmed");
  assert.equal(lm.data[(50 * 100 + 50) * 4 + 3], 255, "the half-opaque panel is solid again");
  assert.equal(lm.data[(50 * 100 + 50) * 4], 200, "its colour is untouched");
  const set = await echoWorld("bf", { echoTimes: 0, bfKind: "bags", product: { name: "The north face backpack (3 in set )black", categoryKey: "bags", category: "Accessories" } });
  await set.run();
  assert.equal(set.cut.length, 0, "a set is not cut out");
});

// ── IRONING AND GHOST ON EVERY PRODUCT (Junid, 3 Dec 2026): Black Friday's Generate runs the stage chain too ───────
const bfPipe = (order) => ({ v: 1, mode: "trial", stages: ["ironing", "ghost", "gemini"].sort((a, b) => (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b))).map((stage) => ({ stage, enabled: order.includes(stage), options: stage === "gemini" ? { style: "marathon" } : {} })) });
// EVERY LIVE BAG IS MADE BY THE BAGS STYLE KIT (generateKit), not by generateOther — the test above never saw it.
test("A BAG ON THE BAGS KIT (3 Dec 2026, evening): sent as its cut-out, so a result like the staff photo is not refused; the only surface is his own pedestal; a set keeps its staff photo", async () => {
  const { BAG_SURFACE_NOTE, HOUSE_PEDESTAL_LABEL } = await import("../newArrivals/studio/studio.mjs");
  const ref = await sharp({ create: { width: 600, height: 800, channels: 3, background: "#456" } }).jpeg().toBuffer();
  const kit = { styleKitFor: async () => ({ dedicated: true, kit: "bags", label: "Bags", prompt: "KIT PROMPT", promptFamily: "generic", refs: [ref], refIds: ["r1"] }) };
  const bag = { name: "Nike tote bag shoulder black 9026#", categoryKey: "bags", category: "Accessories" };
  const w = await echoWorld("bf", { echoTimes: 0, staffLike: true, bfKind: "bags", product: bag, kit });
  await w.run(); // staffLike: with the staff photo sent this is "the original given back" — refused, billed
  assert.equal(w.cut.length, 1, "cut out once, as the input");
  const t = w.calls[0].texts;
  assert.ok(t.includes(BAG_SURFACE_NOTE), "the surface rule is sent");
  assert.ok(t.indexOf(HOUSE_PEDESTAL_LABEL) > t.indexOf(BAG_SURFACE_NOTE), "his pedestal follows the rule");
  assert.equal(w.calls[0].images.length, 3, "the pedestal, the product, one reference");
  const ph = (await w.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val();
  assert.equal(ph.gens[ph.genId].input, "cutout");
  assert.equal(ph.gens[ph.genId].styleKit.kit, "bags");
  // A set: the staff photo, as before (and the surface rule all the same).
  const set = await echoWorld("bf", { echoTimes: 0, bfKind: "bags", product: { ...bag, name: "The north face backpack (3 in set )black" }, kit });
  await set.run();
  assert.equal(set.cut.length, 0, "a set is never cut out");
  assert.ok(set.calls[0].texts.includes(BAG_SURFACE_NOTE));
  // His own upload beside Black Friday's photos is a source; Black Friday's generations and stage photos never are.
  const sp = require("../newArrivals/sourcePhoto.cjs");
  const u = (x) => `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(x)}?alt=media`;
  assert.equal(sp.isAiMadePhoto(u("products/p1/black_friday/gen_1796308418322.jpg")), true);
  assert.equal(sp.isAiMadePhoto(u("products/p1/black_friday/g1796308358787-s1-ironing.jpg")), true);
  assert.equal(sp.isAiMadePhoto(u("products/p1/black_friday/src_1796000000000.png")), false);
});

test("BLACK FRIDAY, A BAG: Ironing → Ghost → Gemini runs as a chain — each stage works from the one before, the stage photos are kept on the photo, the Photoroom calls are counted", async () => {
  const seen = [];
  const fake = (stage) => (ctx) => async ({ input, index }) => {
    seen.push([stage, (await ctx.inputBuffer(input)).length]);
    const out = await sharp({ create: { width: 300, height: 400, channels: 3, background: stage === "ironing" ? "#0a0" : "#00c" } }).jpeg().toBuffer();
    const up = await ctx.store(index, stage, out);
    return { buffer: out, url: up.url, path: up.path };
  };
  const w = await echoWorld("bf", { echoTimes: 0, bfKind: "bags", product: { name: "Air Jordan bag black", categoryKey: "bags", category: "Accessories" }, pipeline: bfPipe(["ironing", "ghost", "gemini"]), stageRunners: (ctx) => ({ ironing: fake("ironing")(ctx), ghost: fake("ghost")(ctx) }) });
  const res = await w.run();
  assert.deepEqual(res.ran, ["ironing", "ghost", "gemini"]);
  assert.deepEqual(seen.map((x) => x[0]), ["ironing", "ghost"]);
  assert.equal(w.calls.length, 1, "one Gemini call, last");
  const ph = (await w.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val();
  const gen = ph.gens[ph.genId];
  assert.deepEqual(gen.stages.map((x) => [x.stage, x.ok, !!x.url]), [["ironing", true, true], ["ghost", true, true], ["gemini", true, true]]);
  assert.ok(w.uploads.some((u) => /\/black_friday\/.*-s1-ironing\.jpg$/.test(u.path)), "the stage photo is stored under Black Friday's folder");
  assert.equal(gen.photoroomMode, "trial");
});

test("BLACK FRIDAY: a Photoroom stage that fails stops the run BEFORE Gemini (nothing paid); a chain that does not end on Gemini is refused; Photoroom with no key is refused; no pipeline = today's Generate", async () => {
  const bag = { echoTimes: 0, bfKind: "bags", product: { name: "Air Jordan bag black", categoryKey: "bags", category: "Accessories" } };
  const broke = await echoWorld("bf", { ...bag, pipeline: bfPipe(["ironing", "gemini"]), stageRunners: () => ({ ironing: async () => { const e = new Error("upstream said no"); e.plain = "the service refused the photo"; throw e; } }) });
  await assert.rejects(broke.run(), /Ironing failed \(the service refused the photo\) — Gemini was not called/);
  assert.equal(broke.calls.length, 0, "Gemini was never called");
  const last = await echoWorld("bf", { ...bag, pipeline: bfPipe(["gemini", "ironing"]), stageRunners: () => ({ ironing: async () => ({}) }) });
  await assert.rejects(last.run(), /Gemini runs last on this card/);
  assert.equal(last.calls.length, 0);
  const noKey = await echoWorld("bf", { ...bag, pipeline: bfPipe(["ironing", "gemini"]), photoroomKeys: { trial: "", live: "" } });
  await assert.rejects(noKey.run(), /Photoroom is not connected/);
  assert.equal(noKey.calls.length, 0);
  const plain = await echoWorld("bf", { ...bag, pipeline: bfPipe(["gemini"]) });
  const r = await plain.run();
  assert.deepEqual(r.ran, ["gemini"]);
  const ph = (await plain.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val();
  assert.equal(ph.gens[ph.genId].stages, undefined, "Gemini alone: the photo is recorded as it always was");
});

test("A CUT-OUT WAS SENT (3 Dec 2026): a photo that looks like the STAFF photo is not 'the original given back' — the model never saw it; the photo is kept", async () => {
  // The Boss tracksuit: photographed by staff on the same fence, in the same place, as the finished photo. Four paid
  // calls in a row were thrown away as "the original photo".
  const w = await echoWorld("na", { staffLike: true });
  const res = await w.run();
  assert.ok(res.genId, "the photo is kept");
  assert.equal(w.calls.length, 1);
});

test("A GARMENT IS SENT AS ITS CUT-OUT by default (29 Nov 2026): the garment place note before it; asking for the cut-out changes nothing", async () => {
  const { GARMENT_PLACE_NOTE } = await import("../newArrivals/studio/studio.mjs");
  const plain = await echoWorld("bf", { echoTimes: 0 });
  await plain.run();
  assert.equal(plain.calls.length, 1, "one image call");
  assert.equal(plain.cut.length, 1, "cut out once, as the input");
  const i = plain.calls[0].texts.indexOf(GARMENT_PLACE_NOTE);
  assert.ok(i > 0 && plain.calls[0].texts[i + 1].startsWith("GARMENT PHOTO"), "the place note goes right before the garment photo");
  const asked = await echoWorld("bf", { echoTimes: 0, input: "cutout" });
  await asked.run();
  assert.deepEqual(asked.calls[0].texts, plain.calls[0].texts);
  assert.equal(asked.calls[0].images.at(-1), plain.calls[0].images.at(-1), "the same cut-out");
  const ph = (await plain.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val();
  assert.equal(ph.gens[ph.genId].input, "cutout", "the record says what was sent");
});

test("CLEAN CUT-OUT: a fence tail under the hem is cut, a pale panel and an enclosed hole come back solid; a long see-through shirt is never cut", async () => {
  const { cleanCutout } = await import("../newArrivals/studio/studio.mjs");
  const W = 100, H = 200;
  const make = (alphaAt) => { const b = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; b[i] = 30; b[i + 1] = 40; b[i + 2] = 120; b[i + 3] = alphaAt(x, y); } return sharp(b, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(); };
  const alphaRows = async (png) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { h: info.height, w: info.width, at: (x, y) => data[(y * info.width + x) * 4 + 3] }; };
  // A shirt (rows 10-169, solid, a hole at its centre, a pale panel) and a fence tail (rows 170-189, ~80% alpha).
  const shirt = await make((x, y) => (x < 20 || x > 80 ? 0 : y < 10 ? 0 : y < 170 ? ((x > 45 && x < 55 && y > 80 && y < 90) ? 0 : (x > 30 && x < 40 && y > 30 && y < 60 ? 70 : 255)) : y < 190 ? (x % 4 ? 230 : 120) : 0));
  const out = await alphaRows(await cleanCutout(shirt));
  assert.ok(out.h <= 162, `the tail is gone (height ${out.h})`);
  // (Trimmed: x and y are 20 and 10 less than in the input.)
  assert.equal(out.at(30, 75), 255, "the enclosed hole is filled");
  assert.ok(out.at(15, 35) >= 200, "the pale panel is lifted back (alpha 70 → 210)");
  // A see-through shirt from top to bottom (the Tottenham case): the 'tail' would be most of it — never cut.
  const pale = await make((x, y) => (x < 20 || x > 80 || y < 10 || y > 189 ? 0 : y < 20 ? 255 : 200));
  assert.ok((await alphaRows(await cleanCutout(pale))).h >= 178);
});

test("CLEAN CUT-OUT: the display stand's dark pole under the hem is cut (30 Nov 2026); a light narrow strap and a wide garment are kept, and nothing is scaled", async () => {
  const { cleanCutout } = await import("../newArrivals/studio/studio.mjs");
  const W = 100, H = 200;
  const make = (pix) => { const b = Buffer.alloc(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; const [r, g, bl, a] = pix(x, y); b[i] = r; b[i + 1] = g; b[i + 2] = bl; b[i + 3] = a; } return sharp(b, { raw: { width: W, height: H, channels: 4 } }).png().toBuffer(); };
  const size = async (png) => { const m = await sharp(png).metadata(); return { w: m.width, h: m.height }; };
  // Grey pants (rows 0-149, 80 wide) and a black solid pole (rows 150-189, 6 wide) under them: the 9864# case.
  const pants = (x, y) => (x >= 10 && x < 90 && y < 150 ? [120, 120, 125, 255] : null);
  const withPole = await make((x, y) => pants(x, y) || (x >= 47 && x < 53 && y >= 150 && y < 190 ? [15, 15, 18, 255] : [0, 0, 0, 0]));
  assert.deepEqual(await size(await cleanCutout(withPole)), { w: 80, h: 150 }, "the pole is gone, the pants keep their width and length");
  // A LIGHT narrow strap hanging under the hem is the product: kept.
  const withStrap = await make((x, y) => pants(x, y) || (x >= 47 && x < 53 && y >= 150 && y < 190 ? [230, 220, 200, 255] : [0, 0, 0, 0]));
  assert.equal((await size(await cleanCutout(withStrap))).h, 190);
  // A pole longer than a quarter of the cut-out is not trusted as a pole: kept.
  const longPole = await make((x, y) => (x >= 10 && x < 90 && y < 100 ? [120, 120, 125, 255] : x >= 47 && x < 53 && y >= 100 && y < 190 ? [15, 15, 18, 255] : [0, 0, 0, 0]));
  assert.equal((await size(await cleanCutout(longPole))).h, 190);
  // A pale garment whose hem band is only half opaque (alpha 90) is never taken for a pole.
  const paleHem = await make((x, y) => (x >= 10 && x < 90 && y < 150 ? [240, 240, 235, 255] : x >= 10 && x < 90 && y < 185 ? [240, 240, 235, 90] : [0, 0, 0, 0]));
  assert.ok((await size(await cleanCutout(paleHem))).h >= 180);
});

test("Black Friday's Generate: no automatic check — ONE image call, the photo is stored even if a failing check is wired (29 Nov 2026 evening)", async () => {
  let checks = 0;
  const fails = { fidelityCheck: async () => { checks++; return { checked: true, pass: false, failed: ["silhouette"], reason: "a slim leg, not wide" }; } };
  const w = await echoWorld("bf", { echoTimes: 0, kit: fails });
  await w.run();
  assert.equal(w.calls.length, 1, "one tap = one Gemini call");
  assert.equal(checks, 0);
  const ph = (await w.db.ref(`bf_campaign_2026/photos/${PID}`).once("value")).val() || {};
  assert.equal(Object.keys(ph.gens || {}).length, 1, "the photo is offered for Junid's approval");
});
