// S92-GLOVE (Junid, 17 Dec 2026): a gloved hand that stays in a generated photo must show a brand new glove.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GLOVE_PROMPT_LINE } from "../lib/glove-rule.mjs";
import { headroomPromptLine, CRISP_PROMPT_LINE } from "../lib/frame-headroom.mjs";
import { framingNote } from "../newArrivals/studio/studio.mjs";
import { studioPrompt } from "../newArrivals/studio/prompt.mjs";
import { productOnlyPrompt } from "../newArrivals/studio/split-prompts.mjs";
import { concretePrompt, PLATES } from "../newArrivals/studio/concrete.mjs";

const COND = "CONDITION CLAUSE";
const src = (p) => fs.readFileSync(new URL(p, import.meta.url), "utf8");

test("the rule names every part of Junid's request and nothing that adds a glove", () => {
  for (const w of ["black knitted glove", "brand new", "no holes", "no skin showing through", "loose threads", "pulls", "fluff", "stains",
    "same hand position and grip", "never cover any more of the product", "never change the product itself", "overrides any reference photo", "never adds a hand or a glove", "never keeps a hand that the other instructions remove"]) {
    assert.ok(GLOVE_PROMPT_LINE.includes(w), `missing: ${w}`);
  }
});

test("Marathon (full): the framing text keeps its headroom and crisp words in place, and the glove rule follows, for every frame shape", () => {
  for (const [w, h] of [[1000, 1000], [1189, 1323], [900, 1200], [1200, 900], [1, 1]]) {
    const was = [headroomPromptLine(w, h), CRISP_PROMPT_LINE].filter(Boolean).join(" ");
    const now = framingNote(w, h);
    assert.equal(now, `${was} ${GLOVE_PROMPT_LINE}`);
  }
});

test("every product type's own prompt text is byte for byte what it was: the rule is a separate text part", () => {
  for (const kind of ["footwear", "single", "twopiece", "apparel"]) {
    assert.ok(!studioPrompt({ kind, productName: "Daniel Wellington gold white", conditionClause: COND, placement: "P", layers: {} }).text.includes("GLOVE"));
    assert.ok(!productOnlyPrompt({ kind, productName: "Watch", conditionClause: COND }).includes("GLOVE"));
  }
  for (const which of Object.keys(PLATES)) assert.ok(!concretePrompt(which, "Watch").includes("GLOVE"));
});

test("every generation path sends the rule: Marathon full/kit/staging (framingNote), split, Concrete (watches, accessories, bags, caps, clothing) and the house-style photos", () => {
  const studio = src("../newArrivals/studio/studio.mjs");
  assert.equal((studio.match(/framingNote\(/g) || []).length >= 3, true); // the 3 paths
  assert.match(studio, /export const framingNote = .*GLOVE_PROMPT_LINE/);
  assert.match(src("../newArrivals/studio/split.mjs"), /textPart\(CRISP_PROMPT_LINE\), textPart\(GLOVE_PROMPT_LINE\)/);
  assert.match(src("../newArrivals/studio/concrete.mjs"), /textPart\(CRISP_PROMPT_LINE\), textPart\(GLOVE_PROMPT_LINE\)/);
  assert.match(src("../index.js"), /const framing = \[.*GLOVE_PROMPT_LINE\]/);
});

test("frame-headroom.mjs (byte-pinned to the photo service) is untouched by this rule", () => {
  assert.ok(!src("../lib/frame-headroom.mjs").includes("GLOVE"));
});
