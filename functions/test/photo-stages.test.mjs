// The stage pipeline's engine (lib/photo-stages.mjs) with FAKE stages: every order of the three stages chains each
// output into the next, every intermediate is kept, a mid-chain failure stops the chain with what it made so far.
import test from "node:test";
import assert from "node:assert/strict";
import {
  runStages, normalizePipeline, enabledStages, pipelineSummary, isGeminiOnly, usesPhotoroom, geminiStyleOf, geminiOnly,
  moveStage, setStageEnabled, setGeminiStyle, stageFailureText, STAGE_IDS, DEFAULT_PIPELINE,
} from "../lib/photo-stages.mjs";

const all = (order, off = []) => ({ v: 1, stages: order.map((stage) => ({ stage, enabled: !off.includes(stage), options: {} })) });
// A fake stage appends its own name to the photo it was given ("" = the product's own photo).
const fakes = (failing = null) => Object.fromEntries(STAGE_IDS.map((id) => [id, async ({ input }) => {
  if (id === failing) throw new Error(`${id} blew up`);
  return { made: `${input ? input.made : "original"}>${id}` };
}]));
const permutations = (xs) => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));

test("every order of the three stages runs in that order, each stage fed the one before", async () => {
  for (const order of permutations([...STAGE_IDS])) {
    const out = await runStages({ stages: all(order), run: fakes() });
    assert.equal(out.ok, true);
    assert.deepEqual(out.order, order);
    assert.equal(out.final.made, `original>${order.join(">")}`);
    // Every intermediate is kept, in order.
    assert.deepEqual(out.steps.map((s) => s.output.made), order.map((_, i) => `original>${order.slice(0, i + 1).join(">")}`));
    assert.ok(out.steps.every((s) => s.ok && s.ms >= 0));
  }
});

test("only the stages switched on run: one on = one stage, two on = two in the order shown", async () => {
  for (const order of permutations([...STAGE_IDS])) {
    for (const off of STAGE_IDS) {
      const out = await runStages({ stages: all(order, [off]), run: fakes() });
      const expect = order.filter((s) => s !== off);
      assert.deepEqual(out.order, expect);
      assert.equal(out.final.made, `original>${expect.join(">")}`);
    }
    const one = await runStages({ stages: all(order, order.slice(1)), run: fakes() });
    assert.deepEqual(one.order, [order[0]]);
    assert.equal(one.steps.length, 1);
  }
});

test("a mid-chain failure stops the chain: the stages before it are kept, the ones after never run", async () => {
  const ran = [];
  const run = fakes("gemini");
  for (const id of STAGE_IDS) { const fn = run[id]; run[id] = async (a) => { ran.push(id); return fn(a); }; }
  const out = await runStages({ stages: all(["ironing", "gemini", "ghost"]), run });
  assert.equal(out.ok, false);
  assert.equal(out.final, null);
  assert.deepEqual(ran, ["ironing", "gemini"]); // ghost never ran
  assert.equal(out.failed.stage, "gemini");
  assert.equal(out.failed.index, 1);
  assert.match(out.failed.error.message, /blew up/);
  // The intermediate so far is still there.
  assert.equal(out.steps[0].ok, true);
  assert.equal(out.steps[0].output.made, "original>ironing");
  assert.equal(out.steps.length, 2);
});

test("a first-stage failure keeps nothing; a last-stage failure keeps everything before it", async () => {
  const first = await runStages({ stages: all(["ghost", "gemini", "ironing"]), run: fakes("ghost") });
  assert.equal(first.ok, false);
  assert.equal(first.steps.filter((s) => s.ok).length, 0);
  const last = await runStages({ stages: all(["ghost", "gemini", "ironing"]), run: fakes("ironing") });
  assert.deepEqual(last.steps.filter((s) => s.ok).map((s) => s.output.made), ["original>ghost", "original>ghost>gemini"]);
});

test("a stage with no runner, or one that returns nothing, fails as that stage", async () => {
  const none = await runStages({ stages: all(["gemini", "ironing"]), run: { gemini: async () => ({ made: "g" }) } });
  assert.equal(none.failed.stage, "ironing");
  const empty = await runStages({ stages: all(["gemini"], ["ironing", "ghost"]), run: { gemini: async () => null } });
  assert.equal(empty.ok, false);
  assert.match(empty.failed.error.message, /no photo/);
});

test("nothing switched on: nothing runs and it is not a success", async () => {
  const out = await runStages({ stages: all([...STAGE_IDS], [...STAGE_IDS]), run: fakes() });
  assert.equal(out.ok, false);
  assert.deepEqual(out.steps, []);
});

test("each step's duration comes from the clock; onStep is told start and end and can never break the run", async () => {
  let t = 0;
  const seen = [];
  const out = await runStages({ stages: all(["ironing", "gemini"], ["ghost"]), run: fakes(), now: () => (t += 500), onStep: (ev) => { seen.push(`${ev.phase}:${ev.stage}`); throw new Error("view broke"); } });
  assert.equal(out.ok, true);
  assert.deepEqual(out.steps.map((s) => s.ms), [500, 500]);
  assert.deepEqual(seen, ["start:ironing", "done:ironing", "start:gemini", "done:gemini"]);
});

test("the config is one value: any stored value becomes all three stages once, in its order", () => {
  assert.deepEqual(normalizePipeline(null), DEFAULT_PIPELINE);
  assert.equal(isGeminiOnly(DEFAULT_PIPELINE), true);
  const p = normalizePipeline({ stages: [{ stage: "ghost", enabled: true }, { stage: "nope", enabled: true }, { stage: "ghost", enabled: false }, { stage: "gemini", enabled: "yes", options: { style: "concrete", extra: 1 } }] });
  assert.deepEqual(p.stages.map((s) => s.stage), ["ghost", "gemini", "ironing"]);
  assert.deepEqual(p.stages.map((s) => s.enabled), [true, false, false]); // only exactly true is on
  assert.deepEqual(p.stages[1].options, { style: "concrete" });
  assert.equal(geminiStyleOf(p), "concrete");
  assert.equal(geminiStyleOf(geminiOnly("marathon")), "marathon");
  assert.deepEqual(normalizePipeline(normalizePipeline(p)), p);
});

test("summary, moves and toggles", () => {
  let p = normalizePipeline(all(["ironing", "gemini", "ghost"]));
  assert.equal(pipelineSummary(p), "Ironing → Gemini → Ghost");
  assert.equal(usesPhotoroom(p), true);
  p = moveStage(p, 2, 0);
  assert.equal(pipelineSummary(p), "Ghost → Ironing → Gemini");
  assert.deepEqual(moveStage(p, 0, 9), p); // out of range: unchanged
  p = setStageEnabled(p, "ghost", false);
  p = setStageEnabled(p, "ironing", false);
  assert.equal(pipelineSummary(p), "Gemini");
  assert.equal(isGeminiOnly(p), true);
  assert.equal(usesPhotoroom(p), false);
  assert.deepEqual(enabledStages(setGeminiStyle(p, "concrete"))[0].options, { style: "concrete" });
  assert.equal(pipelineSummary(setStageEnabled(p, "gemini", false)), "");
  assert.equal(stageFailureText("ghost", "the service was busy."), "Ghost mannequin failed: the service was busy");
});
