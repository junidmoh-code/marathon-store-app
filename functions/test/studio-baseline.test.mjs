// THE LOCKED BASELINE (Junid, 3 Oct; moved into the Cloud Function 4 Oct).
// Fails if the image model, its size, the baseline prompt, the store's
// condition clause, the request body or a plate changes without the signed-off
// lock file changing with it — never silently.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { studioPrompt, layersFor, BASELINE_ONLY_KEYS } from "../newArrivals/studio/prompt.mjs";
import { baselinePrompt } from "../newArrivals/studio/baseline-prompts.mjs";
import { placementText, ROLES, kindFor, closestAspect } from "../newArrivals/studio/compose.mjs";
import { requestBody, THINKING_CONFIG } from "../newArrivals/studio/gemini-stream.mjs";

const require = createRequire(import.meta.url);
const at = (f) => new URL(`../newArrivals/studio/${f}`, import.meta.url);
const json = (f) => JSON.parse(fs.readFileSync(at(f), "utf8"));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const lock = json("config/baseline.lock.json");
const gen = json("config/generation.json");
const spec = json("config/layout-spec.json");
const plates = json("config/plates.lock.json");
const { CONDITION_CLAUSE } = require("../lib/photo-prompt.cjs");

test("the baseline prompt file is exactly the signed-off one", () => {
  assert.equal(sha(fs.readFileSync(at("baseline-prompts.mjs"))), lock.baselinePromptSha256,
    "studio/baseline-prompts.mjs changed — needs Junid's sign-off in config/baseline.lock.json");
});

test("the store's CONDITION_CLAUSE (part of every prompt) is the signed-off one", () => {
  assert.equal(sha(CONDITION_CLAUSE), lock.conditionClauseSha256);
});

test("the image model and size are exactly the signed-off ones — and there is no other image model", () => {
  assert.equal(gen.imageModel, lock.imageModel);
  assert.equal(gen.imageModel, "gemini-3-pro-image");
  assert.equal(gen.imageSize, lock.imageSize);
  assert.equal(gen.imageSize, "4K"); // Junid, 20 Nov 2026: the highest quality (the 4 Oct batch asked 2K)
  assert.deepEqual(gen.layers, lock.layers);
  assert.equal(lock.approvedBy, "Junid");
  for (const f of ["studio.mjs", "gemini-stream.mjs", "prompt.mjs"]) {
    assert.doesNotMatch(fs.readFileSync(at(f), "utf8"), /imageFallback|fallbackImage|imageModels\s*[:=]|flash-image/, f);
  }
  assert.doesNotMatch(fs.readFileSync(new URL("../newArrivals/studio.js", import.meta.url), "utf8"), /imageFallback|fallbackImage|flash-image/);
});

test("with every layer off the prompt is byte-for-byte the baseline", () => {
  for (const kind of ["footwear", "single", "twopiece"]) {
    const args = { kind, productName: "Test Product", conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]) };
    assert.equal(studioPrompt({ ...args, layers: {} }).text, baselinePrompt(args));
  }
});

test("the prompts the baseline photos were made with (pinned fingerprints)", () => {
  const p = (kind, layers) => studioPrompt({ kind, layers, productName: "Test Product", conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]) });
  // Footwear: the baseline + the packaging layer — 31ad98f1…, EXACTLY as the last-good 4 Oct batch was sent
  // (restored 20 Nov 2026, Junid — baseline.lock.json restoredLastGood). From 5 Oct to 19 Nov it was
  // b5e25b84… (the G-0102 placement said outright), which made the shoe small and the box float.
  assert.equal(sha(p("footwear", { packaging: true }).text), "31ad98f10f79ba412cd76c8061070a866355015d416dd240ed3bcb203e42b402");
  assert.equal(lock.restoredLastGood.footwearPromptSha256, "31ad98f10f79ba412cd76c8061070a866355015d416dd240ed3bcb203e42b402");
  assert.equal(lock.restoredLastGood.requestedBy, "Junid");
  // The cream knit vest's class (one garment) and the two-piece: the bare baseline.
  assert.equal(sha(p("single", { packaging: true }).text), "42bd6d5ec625f712fa96281fdb6c33e71dc7319dc5306203284da3584a6251aa");
  assert.equal(sha(p("twopiece", {}).text), "3dbbc9e9a8a38765a16d748bf90133c70619d86ab3fa1e76995f3b8516f309e5");
});

test("a layer is its own paragraph just before the studio brief; the baseline text around it is untouched", () => {
  const args = { kind: "footwear", productName: "X", conditionClause: CONDITION_CLAUSE, placement: placementText("footwear", spec.footwear) };
  const base = baselinePrompt(args);
  const withLayer = studioPrompt({ ...args, layers: { packaging: true } });
  assert.deepEqual(withLayer.layers, ["packaging"]);
  const cut = withLayer.text.indexOf("PACKAGING:");
  assert.equal(withLayer.text.slice(0, cut), base.slice(0, cut));
  assert.ok(withLayer.text.endsWith(base.slice(cut)));
});

test("t-shirts never get a clothing layer (they already look right)", () => {
  for (const key of BASELINE_ONLY_KEYS) {
    assert.deepEqual(layersFor({ kind: "single", categoryKey: key, layers: { steam: true, packaging: true } }), []);
  }
  assert.deepEqual(BASELINE_ONLY_KEYS, ["t-shirts", "golf-t-shirts", "basketball-vests", "baseball-shirts", "soccer-jerseys"]);
  assert.deepEqual(layersFor({ kind: "single", categoryKey: "hoodies", layers: { steam: true } }).map((l) => l.name), ["steam"]);
  assert.deepEqual(layersFor({ kind: "twopiece", categoryKey: "tracksuits", layers: { steam: true } }).map((l) => l.name), ["steam"]);
  // A footwear layer never reaches a garment, nor a clothing layer a shoe.
  assert.deepEqual(layersFor({ kind: "footwear", categoryKey: "sneakers", layers: { steam: true } }), []);
  assert.deepEqual(layersFor({ kind: "single", categoryKey: "hoodies", layers: { footwearBox: true, footwearPose: true } }), []);
});

test("the request body is the baseline's: IMAGE+TEXT, the image config, thought summaries", () => {
  const body = requestBody([{ text: "p" }], { aspectRatio: "3:4", imageSize: "2K" });
  assert.deepEqual(body, {
    contents: [{ parts: [{ text: "p" }] }],
    generationConfig: { responseModalities: ["IMAGE", "TEXT"], imageConfig: { aspectRatio: "3:4", imageSize: "2K" }, thinkingConfig: { includeThoughts: true } },
  });
  assert.deepEqual(THINKING_CONFIG, { includeThoughts: true });
  assert.equal("thinkingConfig" in requestBody([], {}, { includeThoughts: false }).generationConfig, false);
});

test("the plates are Junid's locked files, and the layout spec was measured from them", () => {
  for (const kind of Object.keys(ROLES)) {
    const p = plates[ROLES[kind].plate];
    assert.ok(p && /^[0-9a-f]{64}$/.test(p.sha256), `${kind} plate is locked`);
    assert.equal(spec[kind].plateSha, p.sha256, `${kind}: the spec belongs to this plate`);
    if (ROLES[kind].reference) assert.ok(plates[ROLES[kind].reference], `${kind} reference is locked`);
  }
  // The generation aspect asked of the model: the supported ratio nearest each plate.
  assert.equal(closestAspect(plates["footwear-plate.png"].width, plates["footwear-plate.png"].height), "3:4");
  assert.equal(closestAspect(plates["fence-single.png"].width, plates["fence-single.png"].height), "3:4");
});

test("the category decides the plate: all footwear (slides too) on the pedestal, sets on the two-piece fence", () => {
  for (const k of ["sneakers", "slides", "sandals", "boots", "soccer-boots"]) assert.equal(kindFor({ categoryKey: k }), "footwear");
  assert.equal(kindFor({ categoryKey: "tracksuits" }), "twopiece");
  assert.equal(kindFor({ categoryKey: "hoodies" }), "single");
  assert.equal(kindFor({ categoryKey: "perfume" }), null);
});

// ── THE LAYERS SWITCHED ON 4 OCT (Junid's rebuild brief, constraint 6) ───────
import { STEAM_LAYER, GARMENT_FINISH_LAYER, footwearBoxLayer, FOOTWEAR_POSE_LAYER } from "../newArrivals/studio/prompt.mjs";
import { EXAMPLES_LABEL } from "../newArrivals/studio/studio.mjs";
import { productOnlyPrompt, SPLIT_PROMPT_VERSION } from "../newArrivals/studio/split-prompts.mjs";

test("the layers in force are exactly the signed-off ones, each with its approval on record", () => {
  assert.deepEqual(gen.layers, { boxRules: false, reshootBrief: false, socialsRequest: false, framingCorrection: false, packaging: false,
    steam: false, footwearBox: true, footwearPose: true, footwearExamples: false, garmentFinish: true });
  // Each layer in force is on record as Junid's — approved, or requested by him and marked
  // provisional until he has seen a photo made with it — and its exact wording is pinned.
  const texts = { steam: STEAM_LAYER, garmentFinish: GARMENT_FINISH_LAYER, footwearBox: ["own", "library", "none"].map(footwearBoxLayer).join("\n"), footwearPose: FOOTWEAR_POSE_LAYER, footwearExamples: EXAMPLES_LABEL };
  for (const [name, on] of Object.entries(gen.layers)) {
    if (!on) continue;
    const a = lock.layerApprovals[name];
    assert.ok(a && (a.approvedBy === "Junid" || (a.requestedBy === "Junid" && a.provisional === true)), `${name} is on record as Junid's`);
    assert.equal(sha(texts[name]), a.layerTextSha256, `${name}: the wording changed — update baseline.lock.json with Junid's word on it`);
  }
  assert.equal(gen.defaultMethod, "full");
});

test("EVERY GARMENT gets the garment prompt: STEAM FIRST, then composition and placement, then only what stays (Junid, 29 Nov 2026)", async () => {
  const { garmentPrompt, GARMENT_STUDIO, GARMENT_PROMPT_VERSION } = await import("../newArrivals/studio/prompt.mjs");
  const { garmentPlacementText } = await import("../newArrivals/studio/compose.mjs");
  const { GARMENT_STEAM, GARMENT_KEEP } = await import("../lib/style-kit-catalogue.mjs");
  for (const key of ["t-shirts", "golf-t-shirts", "hoodies", "soccer-jerseys", "basketball-vests", "pants", null]) {
    const args = { kind: "single", productName: "Brown Knit Polo", conditionClause: CONDITION_CLAUSE, placement: placementText("single", spec.single), garmentPlacement: garmentPlacementText("single", spec.single) };
    const out = studioPrompt({ ...args, categoryKey: key, layers: gen.layers });
    assert.deepEqual(out.layers, ["garmentFinish"], `${key}: the garment prompt`);
    assert.equal(out.version, GARMENT_PROMPT_VERSION);
    assert.equal(out.text, garmentPrompt({ ...args, placement: args.garmentPlacement }));
    assert.ok(out.text.startsWith(GARMENT_STEAM), "steaming is the FIRST instruction");
    // What made Gemini copy the creases is not sent for a garment.
    assert.ok(!out.text.includes("NEVER CHANGE THE PRODUCT")); assert.ok(!out.text.includes(CONDITION_CLAUSE));
    assert.doesNotMatch(out.text, /light touch|minimal change|if you cannot tell which/i);
  }
  assert.deepEqual(studioPrompt({ kind: "twopiece", categoryKey: "tracksuits", productName: "Set", conditionClause: CONDITION_CLAUSE, placement: placementText("twopiece", spec.twopiece), layers: gen.layers }).layers, ["garmentFinish"]);
  assert.deepEqual(layersFor({ kind: "footwear", categoryKey: "sneakers", layers: { garmentFinish: true } }), []);
  // The live garment prompt is Junid's master prompt (the 30 Nov bake-off).
  assert.ok(GARMENT_STEAM.startsWith("Make the clothing look professionally steamed, as if just prepared for a premium clothing store catalogue."));
  for (const w of ["seams", "hems", "pockets", "drawstrings", "logos", "Add or remove no product detail"]) assert.ok(GARMENT_STEAM.includes(w), w);
  assert.match(GARMENT_KEEP, /never a white or\s+light card, border, letterbox/);
  assert.doesNotMatch(GARMENT_KEEP, /^3\.|hanger|straight hems/, "the kit/publisher tail: unnumbered, no hanger");
  assert.equal(GARMENT_FINISH_LAYER, `${GARMENT_STEAM} ${GARMENT_KEEP}`);
});

test("BOTH garment candidates carry Junid's fit, pocket and proportion rules — and nothing that slims, stretches or freezes (30 Nov 2026)", async () => {
  const { garmentPrompt, GARMENT_STUDIO, GARMENT_PROMPT_VERSIONS, garmentVariant } = await import("../newArrivals/studio/prompt.mjs");
  const { garmentPlacementText } = await import("../newArrivals/studio/compose.mjs");
  const { GARMENT_PROMPTS, GARMENT_PROMPT_LIVE, GARMENT_FIT, GARMENT_POCKETS, GARMENT_PROPORTIONS } = await import("../lib/style-kit-catalogue.mjs");
  assert.ok(GARMENT_PROMPTS[GARMENT_PROMPT_LIVE]);
  assert.equal(garmentVariant("nonsense"), GARMENT_PROMPT_LIVE); assert.equal(garmentVariant(null), GARMENT_PROMPT_LIVE);
  // Junid's sentences, word for word.
  assert.ok(GARMENT_FIT.startsWith("Keep the garment's exact fit and volume. A baggy or wide-leg garment must stay just as baggy and wide: same leg width from hip to hem, same drape and fullness."));
  assert.ok(GARMENT_FIT.endsWith("Removing creases means smoothing the fabric surface, not tightening, slimming or tailoring the garment."));
  assert.equal(GARMENT_POCKETS, "Pockets, flaps, buttons and closures must match the original exactly in type, shape and position.");
  assert.ok(GARMENT_PROPORTIONS.includes("Do not lengthen, stretch or elongate it to fill the frame. Leave natural space around the garment rather than enlarging it."));
  for (const kind of ["single", "twopiece"]) {
    const placement = garmentPlacementText(kind, spec[kind]);
    assert.doesNotMatch(placement, /as large as possible|touching the box|LAYOUT DIAGRAM|hanging straight/);
    assert.match(placement, /UNIFORMLY at its own proportions/);
    for (const v of Object.keys(GARMENT_PROMPTS)) {
      const text = studioPrompt({ kind, productName: "Renato pants green 9160#", conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]), garmentPlacement: placement, layers: gen.layers, garmentPromptVariant: v }).text;
      assert.equal(text, garmentPrompt({ kind, productName: "Renato pants green 9160#", placement, variant: v }));
      for (const rule of [GARMENT_FIT, GARMENT_POCKETS, GARMENT_PROPORTIONS]) assert.ok(text.includes(rule), `${v}/${kind}: ${rule.slice(0, 40)}`);
      assert.ok(text.includes(placement)); assert.ok(text.includes(GARMENT_STUDIO));
      assert.doesNotMatch(text, /straight and symmetrical|falling straight down and parallel|filling the LAYOUT DIAGRAM|as large as possible/i, v);
      // The wording that made Gemini hand the photo back unchanged is never sent.
      assert.doesNotMatch(text, /when in doubt|do not generate a new version|preserve the original/i, v);
      assert.match(text, /hanging naturally/);
      assert.match(text, /BACKGROUND PLATE/); // the house presentation is still the plate
    }
  }
  const master = garmentPrompt({ kind: "single", productName: "X", placement: "PLACEMENT …", variant: "master" });
  assert.ok(master.startsWith("Make the clothing look professionally steamed, as if just prepared for a premium clothing store catalogue."));
  assert.ok(master.indexOf("1. Fabric treatment") < master.indexOf("2. Preserve every product detail"));
  assert.ok(master.indexOf("2. Preserve") < master.indexOf("3. Presentation") && master.indexOf("3. Presentation") < master.indexOf("PLACEMENT …"));
  assert.ok(master.trim().endsWith("suitable for a premium online store."));
  assert.equal(GARMENT_PROMPT_VERSIONS.master, "studio-2026-11-30.master");
});

test("with garmentFinish off, the old steam layer behaves exactly as signed off on 4 Oct (tees bare, hoodies steamed)", () => {
  const old = { ...gen.layers, garmentFinish: false, steam: true };
  const args = { kind: "single", productName: "Plain Tee", conditionClause: CONDITION_CLAUSE, placement: placementText("single", spec.single) };
  for (const key of ["t-shirts", "golf-t-shirts"]) assert.equal(studioPrompt({ ...args, categoryKey: key, layers: old }).text, baselinePrompt(args));
  const out = studioPrompt({ ...args, categoryKey: "hoodies", layers: old });
  assert.deepEqual(out.layers, ["steam"]);
  assert.equal(out.text.replace(`${STEAM_LAYER}\n\n`, ""), baselinePrompt(args));
});

test("SNEAKERS: one box on the rail — its own, else the one in the shoe photo, else the brand's; the shoe on the pedestal", () => {
  const args = { kind: "footwear", categoryKey: "sneakers", productName: "Nike AF1", conditionClause: CONDITION_CLAUSE, placement: placementText("footwear", spec.footwear), layers: gen.layers };
  for (const boxMode of ["own", "library", "none"]) {
    const out = studioPrompt({ ...args, boxMode });
    assert.deepEqual(out.layers, ["footwearBox", "footwearPose"]);
    assert.equal(out.text.replace(`${footwearBoxLayer(boxMode)}\n\n${FOOTWEAR_POSE_LAYER}\n\n`, ""), baselinePrompt(args), `${boxMode}: the baseline text is untouched`);
    assert.doesNotMatch(out.text, /PACKAGING:/, "the packaging layer is replaced, not stacked");
  }
  assert.match(footwearBoxLayer("own"), /this shoe's own box: use that box/);
  assert.match(footwearBoxLayer("library"), /If the SHOE PHOTO itself shows this shoe's own box, use THAT very box/);
  assert.match(footwearBoxLayer("library"), /Only if the SHOE PHOTO shows no box, use the brand's box/);
  assert.match(footwearBoxLayer("none"), /the result has NO box at all: the rail above the shoe stays empty/);
  // Each mode names the baseline sentence it overrides, so the model is never told two things.
  assert.match(footwearBoxLayer("none"), /the sentence above about "the BOX from the BOX PHOTO" does not apply/);
  assert.match(footwearBoxLayer("none"), /boxes in the REFERENCE and in any example photo are NOT this shoe's/);
  assert.match(footwearBoxLayer("library"), /the sentence above calling it "this product's own box" does not apply/);
  // With no box photo the placement names no box and the diagram draws none.
  assert.doesNotMatch(placementText("footwear", { ...spec.footwear, box: undefined }), /the box centred/);
  for (const m of ["own", "library", "none"]) assert.match(footwearBoxLayer(m), /never redrawn, restyled or changed/);
  // Slides are footwear: the same rules.
  assert.deepEqual(studioPrompt({ ...args, categoryKey: "slides", boxMode: "none" }).layers, ["footwearBox", "footwearPose"]);
  // The baseline already says right shoe, outer side, toe right — the pose layer adds the pedestal and "one shoe".
  assert.match(baselinePrompt(args), /the RIGHT shoe, its OUTER side to the camera, TOE POINTING RIGHT/);
  assert.match(FOOTWEAR_POSE_LAYER, /ONE shoe only .* outer side to the camera\s+and its toe pointing right, .* whole sole on the white pedestal, at the position and size\s+the PLACEMENT above gives/s);
});

test("the example photos are for the layout only; a product is never shown an example of its own brand; all five are locked", () => {
  assert.match(EXAMPLES_LABEL, /Take nothing from them but the layout/);
  assert.match(EXAMPLES_LABEL, /never a shoe, box or logo copied from these examples/);
  const ex = json("config/examples.lock.json");
  assert.equal(Object.keys(ex).length, 5);
  for (const e of Object.values(ex)) { assert.match(e.sha256, /^[0-9a-f]{64}$/); assert.ok(e.brand); }
  const { exampleFiles } = require("../newArrivals/studio.js")._internals;
  assert.deepEqual(exampleFiles("puma"), ["footwear-example-nike-af1.jpg", "footwear-example-new-balance-1000.jpg"]);
  assert.deepEqual(exampleFiles(null), ["footwear-example-nike-af1.jpg", "footwear-example-new-balance-1000.jpg"]);
  for (const brand of ["nike", "new-balance", "timberland", "adidas"]) {
    const files = exampleFiles(brand);
    assert.equal(files.length, 2);
    for (const f of files) assert.notEqual(ex[f].brand, brand, `${brand} is never shown ${f}`);
  }
});

test("NEVER CHANGE the product is in every footwear prompt and every split prompt (garments: the garment prompt, 29 Nov 2026)", () => {
  const never = /NEVER CHANGE THE PRODUCT: its shape, silhouette, proportions, colourway, materials and textures, logos, text,\s+stitching layout/;
  for (const [kind, categoryKey] of [["footwear", "sneakers"], ["single", "hoodies"], ["single", "t-shirts"], ["twopiece", "tracksuits"]]) {
    if (kind === "footwear") assert.match(studioPrompt({ kind, categoryKey, productName: "X", conditionClause: CONDITION_CLAUSE, placement: placementText(kind, spec[kind]), layers: gen.layers, boxMode: "library" }).text, never);
    assert.match(productOnlyPrompt({ kind, productName: "X", conditionClause: CONDITION_CLAUSE }), never);
  }
});

test("the split prompt is exactly the signed-off one; it asks for steamed, studio-lit product on plain grey", () => {
  const split = json("config/split.lock.json");
  assert.equal(sha(fs.readFileSync(at("split-prompts.mjs"))), split.splitPromptSha256);
  assert.equal(SPLIT_PROMPT_VERSION, split.splitPromptVersion);
  const p = productOnlyPrompt({ kind: "single", productName: "X", conditionClause: CONDITION_CLAUSE });
  assert.match(p, /steamed and pressed — no packing creases or fold\s+lines/);
  assert.match(p, /light-grey studio background/);
});
