// The Style Kit Catalogue (Junid, 20 Nov 2026): routing, counts, prompts, the drift guard and the kit path
// of the shared generator. No network, no Firebase, no key.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  BUILTIN_KITS, CATEGORY_KIT, kitChain, resolveKit, coveringKit, kitCounts, kitDefs, defaultTemplate, defaultCategoryKit,
  promptFor, HOUSE_PROMPT_GENERIC, HOUSE_PROMPT_SNEAKER, HOUSE_PROMPT_CLOTHING, parseDriftAnswer, slugKitKey, enabledRefs,
} from "../lib/style-kit-catalogue.mjs";
import { generate, KIT_REFS_LABEL } from "../newArrivals/studio/studio.mjs";

const ref = (n, extra = {}) => ({ url: `https://firebasestorage.googleapis.com/r${n}.jpg`, enabled: true, addedAt: n, ...extra });
const withRefs = (...n) => ({ refs: Object.fromEntries(n.map((i) => [`r${i}`, ref(i)])) });

test("every category Junid named has a kit, and every live taxonomy category routes somewhere", () => {
  const keys = BUILTIN_KITS.map((k) => k.key);
  for (const k of ["sneaker", "clothing", "caps", "beanies", "sunglasses", "perfumes", "bags", "belts", "jerseys", "slides", "tracksuits", "accessories"]) assert.ok(keys.includes(k), k);
  const live = ["bags", "baseball-shirts", "basketball-vests", "belts", "boots", "caps-beanies", "cargo-pants", "chains-bracelets", "designer-shoes", "dresses", "fitted-caps", "gloves", "golf-t-shirts", "hoodies", "iphone", "jackets", "jeans", "kids-shoes", "ladies-tracksuits", "loafers", "pants", "perfumes", "running-shoes", "shirts", "shorts", "slides", "sneakers", "soccer-boots", "soccer-jerseys", "suits", "sunglasses", "sweaters", "t-shirts", "tracksuits", "underwear", "watches"];
  for (const k of live) assert.ok(keys.includes(CATEGORY_KIT[k]), `${k} → ${CATEGORY_KIT[k]}`);
});

test("the house-style default is EXACTLY the pre-Catalogue choice", () => {
  assert.equal(defaultTemplate({ category: "Clothing" }), "clothing");
  assert.equal(defaultTemplate({ productType: "clothing", category: "Accessories" }), "clothing");
  assert.equal(defaultTemplate({ category: "Perfume" }), "sneaker"); // perfume had the sneaker template before
  assert.equal(defaultTemplate({ category: "Footwear", productType: "sneaker" }), "sneaker");
});

test("an empty kit never changes a generation: with only Sneakers/Clothing filled, every product resolves as before", () => {
  const node = { sneaker: withRefs(1), clothing: withRefs(2) };
  const cases = [
    [{ categoryKey: "caps-beanies", category: "Clothing", productType: "clothing", name: "NY cap" }, "clothing"],
    [{ categoryKey: "bags", category: "Accessories", productType: "clothing", name: "Gucci bag" }, "clothing"],
    [{ categoryKey: "perfumes", category: "Perfume", name: "Dior Sauvage EDP" }, "sneaker"],
    [{ categoryKey: "sneakers", category: "Footwear", productType: "sneaker" }, "sneaker"],
    [{ categoryKey: "soccer-jerseys", category: "Clothing", productType: "clothing" }, "clothing"],
  ];
  for (const [p, want] of cases) {
    const r = resolveKit(p, "p1", node);
    assert.equal(r.kit, want, JSON.stringify(p));
    assert.equal(r.dedicated, false);
  }
});

test("most specific first: product assignment → category kit → parent → house default", () => {
  const node = {
    clothing: withRefs(1), caps: withRefs(2), accessories: withRefs(3), bags: {},
    trucker: { label: "Trucker", parent: "caps", ...withRefs(4) },
    _routes: { products: { pT: "trucker" } },
  };
  const cap = { categoryKey: "caps-beanies", category: "Clothing", productType: "clothing", name: "Trucker cap" };
  assert.deepEqual(kitChain(cap, "pT", node), ["trucker", "caps", "clothing"]);
  assert.equal(resolveKit(cap, "pT", node).kit, "trucker");
  assert.equal(resolveKit(cap, "pOther", node).kit, "caps");
  const bag = { categoryKey: "bags", category: "Accessories", productType: "clothing", name: "Gucci bag" };
  assert.deepEqual(kitChain(bag, "pB", node), ["bags", "accessories", "clothing"]);
  assert.equal(resolveKit(bag, "pB", node).kit, "accessories", "an empty Bags kit falls to its parent");
  assert.equal(coveringKit(bag, "pB", node), "bags", "but the bag is still COVERED by the Bags kit");
});

test("a beanie in 'Caps & Beanies' goes to Beanies; legacy products route by subcategory or name", () => {
  assert.equal(defaultCategoryKit({ categoryKey: "caps-beanies", name: "Nike Beanie Black" }), "beanies");
  assert.equal(defaultCategoryKit({ categoryKey: "caps-beanies", name: "New Era 9Forty" }), "caps");
  assert.equal(defaultCategoryKit({ subcategory: "Eyewear", category: "Accessories" }), "sunglasses");
  assert.equal(defaultCategoryKit({ name: "Versace Eros EDT 100ml" }), "perfumes");
  assert.equal(defaultCategoryKit({ category: "Footwear" }), "sneaker");
});

test("the no-photos fallback is the house default even when it sits mid-chain", () => {
  const node = { _routes: { products: { pX: "clothing" } } };
  const cap = { categoryKey: "caps-beanies", category: "Clothing", productType: "clothing", name: "cap" };
  assert.deepEqual(kitChain(cap, "pX", node), ["clothing", "caps"]);
  assert.equal(resolveKit(cap, "pX", node).kit, "clothing");
});

test("Junid's category re-assignment wins over the default map, and a dropped kit is ignored", () => {
  const node = { tees: { label: "Tees", parent: "clothing", ...withRefs(5) }, _routes: { categories: { "t-shirts": "tees", jeans: "nope" } } };
  assert.equal(resolveKit({ categoryKey: "t-shirts", productType: "clothing" }, "p", node).kit, "tees");
  assert.equal(coveringKit({ categoryKey: "jeans", productType: "clothing" }, "p", node), "clothing");
});

test("kit defs: built-ins plus Junid's sub-categories; _routes and junk are not kits", () => {
  const defs = kitDefs({ trucker: { label: "Trucker", parent: "caps" }, _routes: { products: {} }, junk: { refs: {} }, orphan: { label: "O", parent: "gone" } });
  assert.ok(defs.trucker && defs.trucker.custom && defs.trucker.parent === "caps");
  assert.ok(!defs._routes && !defs.junk);
  assert.equal(defs.orphan.parent, null);
  assert.equal(slugKitKey("Caps > Trucker"), "caps-trucker");
});

test("prompts: under Sneakers/Clothing inherit that default; others get the generic one; a saved prompt wins down the chain", () => {
  assert.equal(promptFor({}, "slides").prompt, HOUSE_PROMPT_SNEAKER);
  assert.equal(promptFor({}, "jerseys").family, "clothing");
  assert.equal(promptFor({}, "jerseys").prompt, HOUSE_PROMPT_CLOTHING);
  assert.equal(promptFor({}, "caps").prompt, HOUSE_PROMPT_GENERIC);
  assert.equal(promptFor({ caps: { prompt: "CAP RULES" }, trucker: { label: "T", parent: "caps" } }, "trucker").prompt, "CAP RULES");
  assert.match(HOUSE_PROMPT_GENERIC, /references set ONLY the scene, the angle, the lighting and the framing/);
});

test("counts: every live product is counted once, under the kit that covers it", () => {
  const products = { a: { categoryKey: "bags" }, b: { categoryKey: "caps-beanies", name: "beanie" }, c: { categoryKey: "sneakers" }, d: { categoryKey: "sneakers", deleted: true } };
  assert.deepEqual(kitCounts(products, {}), { bags: 1, beanies: 1, sneaker: 1 });
});

test("enabled refs: oldest first, disabled and url-less ones out", () => {
  const node = { caps: { refs: { b: ref(2), a: ref(1), off: ref(0, { enabled: false }), nourl: { enabled: true, addedAt: 3 } } } };
  assert.deepEqual(enabledRefs(node, "caps").map((r) => r.id), ["a", "b"]);
});

test("drift answer: only an explicit verdict counts; anything unreadable is unchecked, never a drift", () => {
  assert.deepEqual(parseDriftAnswer('{"verdict":"drifted","issues":"logo missing"}'), { drift: true, issues: "logo missing" });
  assert.deepEqual(parseDriftAnswer('```json\n{"verdict":"same","issues":""}\n```'), { drift: false, issues: "" });
  assert.equal(parseDriftAnswer("maybe"), null);
  assert.equal(parseDriftAnswer('{"verdict":"unsure"}'), null);
});

// ── the kit path of the shared generator ───────────────────────────────────
test("a product with its own filled kit is generated from the kit: prompt, product, refs labelled scene-only; same model and size", async () => {
  const src = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 30, g: 60, b: 160 } } }).jpeg().toBuffer();
  const answer = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: { r: 230, g: 230, b: 225 } } }).composite([{ input: await sharp({ create: { width: 500, height: 500, channels: 3, background: { r: 30, g: 60, b: 160 } } }).png().toBuffer(), left: 550, top: 550 }]).jpeg().toBuffer();
  const refBuf = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg().toBuffer();
  const calls = [];
  const deps = {
    generation: { imageModel: "gemini-3-pro-image", imageSize: "4K", layers: {} }, conditionClause: "CONDITION.",
    fetchBytes: async () => ({ buffer: src }),
    image: async (model, parts, imageConfig) => { calls.push({ model, parts, imageConfig }); return { buffer: answer, mime: "image/jpeg", usage: { promptTokenCount: 1 } }; },
    upload: async (p) => ({ path: p, url: `https://firebasestorage.googleapis.com/${p}` }),
    now: () => 42,
    styleKitFor: async () => ({ kit: "caps", label: "Caps", dedicated: true, prompt: "KIT PROMPT", promptFamily: "generic", refs: [refBuf, refBuf], refIds: ["a", "b"] }),
  };
  const res = await generate({ item: { pid: "p9", categoryKey: "caps-beanies", name: "NY cap" }, product: { photoUrl: "https://firebasestorage.googleapis.com/o.jpg", categoryKey: "caps-beanies", name: "NY cap" }, genId: "g1", look: "headwear", deps });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, "gemini-3-pro-image"); assert.equal(calls[0].imageConfig.imageSize, "4K"); assert.equal(calls[0].imageConfig.aspectRatio, "1:1");
  const texts = calls[0].parts.filter((p) => p.text).map((p) => p.text);
  assert.match(texts[0], /^KIT PROMPT/); assert.match(texts[0], /NY cap/); assert.match(texts[0], /CONDITION\./);
  assert.ok(texts.includes(KIT_REFS_LABEL));
  assert.equal(calls[0].parts.filter((p) => !p.text).length, 3, "the product + two references; no plate");
  assert.deepEqual(res.styleKit, { kit: "caps", label: "Caps", refs: 2 });
  assert.equal(res.promptVersion, "stylekit-caps");
});

test("a product that falls through to the house default keeps the restored request (styleKitFor dedicated:false)", async () => {
  let generateOneReached = false;
  const deps = {
    generation: { imageModel: "m", imageSize: "4K" },
    styleKitFor: async () => ({ kit: "sneaker", dedicated: false, refs: [] }),
    // generateOne's first move is kindFor; a product with no plate kind is refused there — proof it went that way.
  };
  await assert.rejects(generate({ item: { pid: "p1", categoryKey: "perfumes" }, product: { categoryKey: "perfumes" }, genId: "g", deps }), (e) => { generateOneReached = /only footwear and clothing/.test(e.message); return true; });
  assert.ok(generateOneReached);
});

// ── THE GARMENT FINISH + CHECK (Junid, 21 Nov 2026) ─────────────────────────
import { isGarment, parseGarmentAnswer, garmentFixNote, GARMENT_FINISH, GARMENT_FIDELITY, GARMENT_KEEP, GARMENT_CHECK_PROMPT, GARMENT_FAULTS } from "../lib/style-kit-catalogue.mjs";
import { checkDrift } from "../lib/style-kit-drift.mjs";

test("garments: clothing by category, product type or catalogue key; never footwear or accessories", () => {
  for (const p of [{ category: "Clothing" }, { productType: "clothing" }, { categoryKey: "golf-t-shirts" }, { categoryKey: "soccer-jerseys" }, { categoryKey: "tracksuits" }, { categoryKey: "hoodies" }])
    assert.equal(isGarment(p), true, JSON.stringify(p));
  for (const p of [{ category: "Footwear", categoryKey: "sneakers" }, { categoryKey: "caps-beanies" }, { categoryKey: "bags" }, { category: "Clothing", categoryKey: "caps-beanies" }, {}, null])
    assert.equal(isGarment(p), false, JSON.stringify(p));
});

test("garment answer: the named faults only, in fixed order; unreadable or no list → unchecked, never a fail", () => {
  assert.deepEqual(parseGarmentAnswer('{"faults":["Wrinkles","lines","nonsense"],"issues":"a box on the wall"}'), { drift: true, faults: ["lines", "wrinkles"], issues: "a box on the wall" });
  assert.deepEqual(parseGarmentAnswer('```json\n{"faults":[],"issues":""}\n```'), { drift: false, faults: [], issues: "" });
  assert.equal(parseGarmentAnswer('{"verdict":"same"}'), null);
  assert.equal(parseGarmentAnswer("looks fine"), null);
  assert.deepEqual(GARMENT_FAULTS, ["product", "colour", "lines", "wrinkles", "tilt"]);
  for (const f of GARMENT_FAULTS) assert.ok(GARMENT_CHECK_PROMPT.includes(`"${f}"`), f);
});

test("garment fix note: one sentence per fault found; nothing found → no note", () => {
  assert.equal(garmentFixNote([]), null); assert.equal(garmentFixNote(undefined), null);
  const n = garmentFixNote(["tilt", "colour"]);
  assert.match(n, /^FIX FROM THE LAST ATTEMPT/); assert.match(n, /COLOUR DRIFTED.*HUNG CROOKED/);
  assert.doesNotMatch(n, /WRINKLED|RECTANGLE/);
});

test("the check sends the garment prompt for a garment, the drift prompt otherwise, and reads each answer its own way", async () => {
  const sent = [];
  const fetchImpl = (answer) => async (url, init) => { sent.push(JSON.parse(init.body).contents[0].parts[0].text); return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: answer }] } }] }) }; };
  const img = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#963" } }).jpeg().toBuffer();
  const g = await checkDrift({ original: img, generated: img }, { apiKey: "k", sharp, fetchImpl: fetchImpl('{"faults":["tilt"],"issues":"leans left"}'), garment: true });
  assert.deepEqual({ checked: g.checked, drift: g.drift, faults: g.faults }, { checked: true, drift: true, faults: ["tilt"] });
  assert.equal(sent[0], GARMENT_CHECK_PROMPT);
  const d = await checkDrift({ original: img, generated: img }, { apiKey: "k", sharp, fetchImpl: fetchImpl('{"verdict":"same","issues":""}') });
  assert.equal(d.drift, false); assert.equal(d.faults, undefined); assert.notEqual(sent[1], GARMENT_CHECK_PROMPT);
});

test("a clothing Style Kit photo opens with the STEAM, then the kit prompt, then what stays — no condition clause; ONE call, never checked (29 Nov 2026)", async () => {
  const src = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 100, g: 60, b: 30 } } }).jpeg().toBuffer();
  const answer = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: { r: 230, g: 230, b: 225 } } }).composite([{ input: await sharp({ create: { width: 500, height: 500, channels: 3, background: { r: 100, g: 60, b: 30 } } }).png().toBuffer(), left: 550, top: 550 }]).jpeg().toBuffer();
  const refBuf = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg().toBuffer();
  const calls = [];
  let checked = 0;
  const deps = {
    generation: { imageModel: "gemini-3-pro-image", imageSize: "4K", layers: {} }, conditionClause: "CONDITION.",
    fetchBytes: async () => ({ buffer: src }),
    image: async (model, parts) => { calls.push({ parts }); return { buffer: answer, mime: "image/jpeg", usage: { n: calls.length } }; },
    upload: async (p) => ({ path: p, url: `https://firebasestorage.googleapis.com/${p}` }),
    now: () => 42 + calls.length,
    styleKitFor: async () => ({ kit: "jerseys", label: "Jerseys", dedicated: true, prompt: "JERSEY KIT PROMPT", promptFamily: "clothing", refs: [refBuf], refIds: ["a"] }),
    driftCheck: async () => { checked++; return { checked: true, drift: true, faults: ["wrinkles"], issues: "" }; },
  };
  const res = await generate({ item: { pid: "p9", categoryKey: "soccer-jerseys", name: "Ajax away" }, product: { photoUrl: "https://firebasestorage.googleapis.com/o.jpg", categoryKey: "soccer-jerseys", name: "Ajax away" }, genId: "g1", deps });
  assert.equal(calls.length, 1); assert.equal(checked, 0);
  const first = calls[0].parts[0].text;
  assert.ok(first.startsWith(GARMENT_FIDELITY));
  assert.ok(first.includes("JERSEY KIT PROMPT"), "the kit's own prompt is sent");
  assert.ok(first.indexOf("JERSEY KIT PROMPT") < first.indexOf(GARMENT_KEEP));
  assert.ok(!first.includes("CONDITION."), "no condition clause for a garment");
  assert.equal(res.drift, undefined); assert.equal(res.driftFallback, undefined);
});

test("a garment routed to a non-clothing kit still gets the garment finish", async () => {
  const src = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 100, g: 60, b: 30 } } }).jpeg().toBuffer();
  const answer = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: "#5a5a5a" } }).jpeg().toBuffer();
  const refBuf = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#5a5a5a" } }).jpeg().toBuffer();
  const calls = [];
  const deps = {
    generation: { imageModel: "m", imageSize: "4K", layers: {} }, conditionClause: "C.",
    fetchBytes: async () => ({ buffer: src }), image: async (m, parts) => { calls.push(parts); return { buffer: answer, mime: "image/jpeg", usage: null }; },
    upload: async (p) => ({ path: p, url: `https://firebasestorage.googleapis.com/${p}` }), now: () => 9,
    styleKitFor: async () => ({ kit: "caps", label: "Caps", dedicated: true, prompt: "P", promptFamily: "generic", refs: [refBuf], refIds: ["a"] }),
  };
  await generate({ item: { pid: "p" }, product: { categoryKey: "hoodies", name: "Hoodie", photoUrl: "https://firebasestorage.googleapis.com/o.jpg" }, genId: "g", deps });
  assert.ok(calls[0][0].text.startsWith(GARMENT_FIDELITY));
});

test("the garment check keeps the condition rule: worn-in creasing is not a fault; packing/fold/hanger creases are", () => {
  assert.match(GARMENT_CHECK_PROMPT, /WORN INTO the fabric by use/);
  assert.match(GARMENT_CHECK_PROMPT, /packing creases, fold lines and hanger creases are ALWAYS faults/);
});

test("Style Kit path: 3 regenerations in a row send the ORIGINAL photo — never the product's AI photo (29 Nov 2026)", async () => {
  const crypto = await import("node:crypto");
  const { forModel } = await import("../newArrivals/studio/compose.mjs");
  const fb = (path) => `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media&token=t`;
  const STAFF = fb("products/p7/photo.jpg");
  const orig = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 100, g: 60, b: 30 } } }).jpeg().toBuffer();
  const ai = await sharp({ create: { width: 600, height: 800, channels: 3, background: { r: 10, g: 60, b: 200 } } }).jpeg().toBuffer();
  const answer = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: "#5a5a5a" } }).jpeg().toBuffer();
  const refBuf = await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#5a5a5a" } }).jpeg().toBuffer();
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  const want = sha((await forModel(orig)).toString("base64"));
  const fetched = [], sent = [];
  const deps = {
    generation: { imageModel: "m", imageSize: "4K", layers: {} }, conditionClause: "C.",
    fetchBytes: async (url) => { fetched.push(url); return { buffer: url === STAFF ? orig : ai }; },
    image: async (m, parts) => { const d = parts.filter((p) => !p.text)[0]; sent.push(sha(d.inline_data?.data || d.inlineData?.data)); return { buffer: answer, mime: "image/jpeg", usage: null }; },
    upload: async (p) => ({ path: p, url: fb(p) }), now: () => Date.now(),
    styleKitFor: async () => ({ kit: "caps", label: "Caps", dedicated: true, prompt: "P", promptFamily: "generic", refs: [refBuf], refIds: ["a"] }),
  };
  const states = [
    { photoUrl: STAFF },
    { photoUrl: fb("products/p7/new_arrivals/gen_1.jpg"), photoUrlOriginal: STAFF },
    { photoUrl: fb("products/p7/photo_proposal_x.jpg"), photoUrlOriginal: STAFF },
    { photoUrl: fb("products/p7/shopify/1.jpg"), photoUrlOriginal: fb("products/p7/photo_proposal_x.jpg"), photoSourceUrl: fb("products/p7/shopify/2.jpg") },
  ];
  for (const st of states) await generate({ item: { pid: "p7", originalUrl: STAFF }, product: { categoryKey: "caps-beanies", name: "Cap", ...st }, genId: `g${sent.length}`, deps });
  assert.equal(sent.length, 4);
  for (const s of sent) assert.equal(s, want);
  assert.ok(fetched.every((u) => u === STAFF), fetched.join(", "));
});

test("the Shopify publisher's garment prompt: STEAM first, no condition clause; every other product unchanged (29 Nov 2026)", async () => {
  const { createRequire } = await import("node:module");
  const { buildPhotoPrompt, CONDITION_CLAUSE } = createRequire(import.meta.url)("../lib/photo-prompt.cjs");
  const g = buildPhotoPrompt("Pants", "", `KIT ${GARMENT_KEEP}`, { garmentFirst: GARMENT_FIDELITY });
  assert.ok(g.startsWith(GARMENT_FIDELITY)); assert.ok(!g.includes(CONDITION_CLAUSE)); assert.ok(g.includes(GARMENT_KEEP));
  const s = buildPhotoPrompt("Shoe", "", "KIT");
  assert.ok(s.endsWith(CONDITION_CLAUSE));
});
