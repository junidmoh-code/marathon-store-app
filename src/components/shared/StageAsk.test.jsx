// THE STAGE SHEET — THREE TAP TILES (Junid, 3 Dec 2026): Photoroom Ironing, Photoroom Ghost, Gemini. Tapping a tile
// turns it on and gives it the next number (the run order); tapping again turns it off and the numbers close up.
// The house style stays with Gemini; the month's Photoroom count stays; no 'Trial' wording.
import React from "react";
import { describe, it, expect, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { StageSheet, useStageAsk, effectiveMode, effectivePipeline } from "./StageAsk";
import { STARTING_PIPELINE, normalizePipeline, tapStage, stageNumbers, enabledStages, pipelineSummary } from "../../../functions/lib/photo-stages.mjs";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const byId = (r, id) => r.root.findByProps({ "data-testid": id });
const has = (r, id) => r.root.findAllByProps({ "data-testid": id }).length > 0;
const text = (n) => (typeof n === "string" ? n : (n.children || []).map(text).join(""));
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const tap = (r, id) => act(async () => { byId(r, id).props.onClick(); });
const on = (p) => enabledStages(p).map((s) => s.stage);
const BOTH = { connected: true, modes: { trial: true, live: true }, usage: { month: "2026-12", trial: 12, live: 3, trialLimit: 1000 }, config: null };
const TRIAL_ONLY = { ...BOTH, modes: { trial: true, live: false } };
const NONE = { connected: false, modes: { trial: false, live: false }, usage: null, config: null };
const apiOf = (status, local = null) => ({ local: () => local, status: vi.fn(async () => status), save: vi.fn() });
const mount = async (props = {}) => {
  const onDone = vi.fn();
  let r;
  await act(async () => { r = TestRenderer.create(<StageSheet defaultLook="marathon" name="Rlori piano T-shirt" stagesApi={apiOf(TRIAL_ONLY)} onDone={onDone} {...props} />); });
  await flush();
  return { r, onDone };
};
const numbers = (r) => Object.fromEntries(["ironing", "ghost", "gemini"].map((s) => [s, byId(r, `stage-tile-${s}`).props["data-number"]]));

describe("the pure tile logic", () => {
  it("a tap turns a stage on with the next number; a second tap turns it off and the numbers close up", () => {
    let p = normalizePipeline({ v: 1, stages: [{ stage: "gemini", enabled: false }, { stage: "ironing", enabled: false }, { stage: "ghost", enabled: false }] });
    expect(stageNumbers(p)).toEqual({});
    p = tapStage(p, "ghost");   expect(stageNumbers(p)).toEqual({ ghost: 1 });
    p = tapStage(p, "gemini");  expect(stageNumbers(p)).toEqual({ ghost: 1, gemini: 2 });
    p = tapStage(p, "ironing"); expect(stageNumbers(p)).toEqual({ ghost: 1, gemini: 2, ironing: 3 });
    expect(pipelineSummary(p)).toMatch(/Ghost.*Gemini.*Ironing/);
    p = tapStage(p, "ghost");   expect(stageNumbers(p)).toEqual({ gemini: 1, ironing: 2 });
    p = tapStage(p, "ghost");   expect(stageNumbers(p)).toEqual({ gemini: 1, ironing: 2, ghost: 3 });
    expect(on(p)).toEqual(["gemini", "ironing", "ghost"]);
    expect(tapStage(p, "nonsense")).toEqual(p);
  });
  it("the key that will be used: the chosen one when set, else the only one that is", () => {
    expect(effectiveMode({ ...STARTING_PIPELINE, mode: "live" }, { trial: true, live: false })).toBe("trial");
    expect(effectiveMode(STARTING_PIPELINE, { trial: false, live: false })).toBe(null);
    expect(on(effectivePipeline(STARTING_PIPELINE, { modes: { trial: false, live: false }, style: "marathon" }))).toEqual(["gemini"]);
  });
});

describe("the sheet", () => {
  it("three big tiles in a fixed place — Ironing, Ghost, Gemini — no switches, arrows or drag handles; ONE Generate button", async () => {
    const { r } = await mount();
    const tiles = byId(r, "stage-tiles").findAllByType("button").map((b) => b.props["data-testid"]).filter((t) => /^stage-tile-/.test(t));
    expect(tiles).toEqual(["stage-tile-ironing", "stage-tile-ghost", "stage-tile-gemini"]);
    // The house style is INSIDE Gemini's tile.
    expect(byId(r, "stage-box-gemini").findAllByProps({ "data-testid": "stage-style-marathon" }).length).toBeGreaterThan(0);
    expect(byId(r, "stage-box-ironing").findAllByProps({ "data-testid": "stage-style-marathon" })).toHaveLength(0);
    expect(text(byId(r, "stage-tile-ghost"))).toContain("Photoroom Ghost");
    for (const s of ["ironing", "ghost", "gemini"]) for (const old of ["toggle", "up", "down", "handle"]) expect(has(r, `stage-${old}-${s}`)).toBe(false);
    expect(r.root.findAllByProps({ "data-testid": "stage-go" }).filter((n) => typeof n.type === "string")).toHaveLength(1);
  });
  it("EVERY sheet opens on Gemini alone: Ironing and Ghost are off until he taps them (Junid, 3 Dec 2026)", async () => {
    const { r, onDone } = await mount({ stagesApi: apiOf(BOTH) });
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    expect(text(byId(r, "stage-summary"))).toBe("Gemini");
    expect(has(r, "stage-trial-note")).toBe(false);
    expect(text(byId(r, "stage-go"))).toBe("Generate");
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["gemini"]);
  });
  it("a Photoroom tile tapped on runs BEFORE Gemini (Gemini finishes the photo); tap again = off and the rest close up; what is sent is that order", async () => {
    const { r, onDone } = await mount({ stagesApi: apiOf(BOTH) });
    await tap(r, "stage-tile-ghost");
    expect(numbers(r)).toEqual({ ironing: "", ghost: 1, gemini: 2 });
    await tap(r, "stage-tile-ironing");
    expect(numbers(r)).toEqual({ ironing: 2, ghost: 1, gemini: 3 });
    await tap(r, "stage-tile-ghost");
    expect(numbers(r)).toEqual({ ironing: 1, ghost: "", gemini: 2 });
    await tap(r, "stage-tile-ghost");
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["ironing", "ghost", "gemini"]);
  });
  it("once he has tapped Gemini himself the order is his: each tile then runs after everything already on", async () => {
    const { r, onDone } = await mount({ stagesApi: apiOf(BOTH) });
    await tap(r, "stage-tile-gemini");
    await tap(r, "stage-tile-gemini");
    await tap(r, "stage-tile-ironing");
    expect(numbers(r)).toEqual({ ironing: 2, ghost: "", gemini: 1 });
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["gemini", "ironing"]);
  });
  it("two taps in the same instant each count (the second builds on the first)", async () => {
    const { r } = await mount({ stagesApi: apiOf(BOTH) });
    await act(async () => { byId(r, "stage-tile-ghost").props.onClick(); byId(r, "stage-tile-ironing").props.onClick(); });
    expect(numbers(r)).toEqual({ ironing: 2, ghost: 1, gemini: 3 });
  });
  it("nothing on: Generate is off and the line says to tap a tile", async () => {
    const { r, onDone } = await mount();
    await tap(r, "stage-tile-gemini");
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: "" });
    expect(byId(r, "stage-go").props.disabled).toBe(true);
    expect(text(byId(r, "stage-summary"))).toBe("Tap a tile to turn it on");
    await tap(r, "stage-go");
    expect(onDone).not.toHaveBeenCalled();
  });
  it("Cancel and the backdrop generate nothing", async () => {
    const { r, onDone } = await mount();
    await tap(r, "stage-cancel");
    expect(onDone).toHaveBeenCalledWith(null);
  });
});

describe("Photoroom's keys", () => {
  it("not connected: both Photoroom tiles say so and cannot be turned on; Gemini alone runs", async () => {
    const { r, onDone } = await mount({ stagesApi: apiOf(NONE) });
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    expect(byId(r, "stage-tile-ghost").props.disabled).toBe(true);
    expect(text(byId(r, "stage-hint-ironing"))).toBe("Not connected");
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    expect(has(r, "stage-mode-row")).toBe(false);
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["gemini"]);
  });
  it("an unreachable server reads as not connected — Gemini alone still goes", async () => {
    const { r, onDone } = await mount({ stagesApi: { local: () => null, status: vi.fn(async () => { throw new Error("offline"); }), save: vi.fn() } });
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["gemini"]);
  });
  it("no 'Trial' wording anywhere (Junid, 3 Dec 2026): the key switch shows only when both keys are set, as Free key | Paid key; the month's count is plain; the watermark is mentioned only when it would be ON the final photo", async () => {
    const { r, onDone } = await mount({ stagesApi: apiOf(BOTH) });
    expect(text(byId(r, "stage-usage"))).toMatch(/12 of 1\s?000 free · 3 paid/);
    await tap(r, "stage-tile-ironing");
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini");
    expect(has(r, "stage-trial-note")).toBe(false);
    expect(text(r.toJSON())).not.toMatch(/trial/i);
    expect(text(byId(r, "stage-mode-trial"))).toBe("Free key");
    expect(text(byId(r, "stage-go"))).toBe("Generate");
    await tap(r, "stage-tile-gemini");
    expect(text(byId(r, "stage-summary"))).toBe("Ironing");
    expect(text(byId(r, "stage-trial-note"))).toMatch(/watermark.*Gemini removes it/);
    await tap(r, "stage-mode-live");
    expect(has(r, "stage-trial-note")).toBe(false);
    await tap(r, "stage-go");
    expect(onDone.mock.calls[0][0].pipeline.mode).toBe("live");
    const t = await mount({ stagesApi: apiOf(TRIAL_ONLY) });
    expect(has(t.r, "stage-mode")).toBe(false);
    expect(text(byId(t.r, "stage-usage"))).toMatch(/12 of 1\s?000 free/);
    await tap(t.r, "stage-tile-ironing");
    expect(text(t.r.toJSON())).not.toMatch(/trial|live/i);
  });
});

describe("the house style stays with Gemini", () => {
  it("Marathon | Concrete, starting on the product's own; the pick is sent as the look and as Gemini's option", async () => {
    const plateStatus = async () => ({ ready: true, single: true, set: true, bag: true });
    const { r, onDone } = await mount({ defaultLook: "concrete", plateStatus });
    expect(byId(r, "stage-style-concrete").props["aria-pressed"]).toBe(true);
    await tap(r, "stage-style-marathon");
    await tap(r, "stage-go");
    const out = onDone.mock.calls[0][0];
    expect(out.look).toBe("marathon");
    expect(out.pipeline.stages.find((s) => s.stage === "gemini").options.style).toBe("marathon");
  });
  it("Concrete is blocked while it has no approved plate, and not offered at all for a product that cannot be Concrete", async () => {
    const { r } = await mount({ plateStatus: async () => ({ ready: false }) });
    expect(byId(r, "stage-style-concrete").props.disabled).toBe(true);
    expect(has(r, "stage-no-plates")).toBe(true);
    const f = await mount({ concrete: false });
    expect(has(f.r, "stage-style-concrete")).toBe(false);
  });
});

describe("nothing is remembered between sheets (Junid, 3 Dec 2026)", () => {
  it("what he tapped applies to THAT Generate only: it is not saved, and the next sheet opens on Gemini alone whatever was kept before", async () => {
    const kept = { v: 1, mode: "trial", stages: [{ stage: "ironing", enabled: true }, { stage: "gemini", enabled: true }, { stage: "ghost", enabled: true }] };
    const api = apiOf({ ...BOTH, config: kept }, kept);
    const { r, onDone } = await mount({ stagesApi: api });
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    await tap(r, "stage-tile-ghost");
    await tap(r, "stage-go");
    expect(on(onDone.mock.calls[0][0].pipeline)).toEqual(["ghost", "gemini"]);
    expect(api.save).not.toHaveBeenCalled();
    const again = await mount({ stagesApi: api });
    expect(numbers(again.r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
  });
  it("while Photoroom is still being checked the sheet already shows Gemini alone, and Generate does not wait for it", async () => {
    let answer;
    const api = { local: () => null, status: vi.fn(() => new Promise((res) => { answer = res; })), save: vi.fn() };
    let r;
    await act(async () => { r = TestRenderer.create(<StageSheet defaultLook="marathon" stagesApi={api} onDone={vi.fn()} />); });
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    expect(byId(r, "stage-go").props.disabled).toBe(false);
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    await act(async () => { answer(BOTH); });
    await flush();
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    expect(byId(r, "stage-go").props.disabled).toBe(false);
  });
});

describe("a Generate whose photo service runs Gemini alone (photoroom: false)", () => {
  it("the same three tiles; Photoroom's are locked and say why; Gemini is step 1; his kept layout is neither read nor overwritten", async () => {
    const api = apiOf(BOTH, { v: 1, mode: "trial", stages: [{ stage: "ghost", enabled: true }, { stage: "gemini", enabled: false }, { stage: "ironing", enabled: false }] });
    const { r, onDone } = await mount({ stagesApi: api, photoroom: false, count: 4 });
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    expect(text(byId(r, "stage-hint-ghost"))).toBe("New Arrivals items only");
    expect(text(byId(r, "stage-go"))).toBe("Generate 4");
    await tap(r, "stage-tile-gemini"); // Gemini is all there is here: it stays on
    expect(numbers(r)).toEqual({ ironing: "", ghost: "", gemini: 1 });
    await tap(r, "stage-go");
    expect(onDone.mock.calls[0][0].look).toBe("marathon");
    expect(api.save).not.toHaveBeenCalled();
    expect(api.status).not.toHaveBeenCalled();
  });
});

describe("useStageAsk", () => {
  it("ask() opens the sheet and answers { look, pipeline }; Cancel answers null", async () => {
    let ask;
    const Host = () => { const h = useStageAsk({ stagesApi: apiOf(TRIAL_ONLY) }); ask = h.ask; return h.sheet; };
    let r;
    await act(async () => { r = TestRenderer.create(<Host />); });
    let got;
    await act(async () => { ask({ defaultLook: "marathon", name: "x" }).then((v) => { got = v; }); });
    await flush();
    await tap(r, "stage-go");
    await flush();
    expect(got.look).toBe("marathon");
    expect(on(got.pipeline)).toEqual(["gemini"]);
    await act(async () => { ask({}).then((v) => { got = v; }); });
    await flush();
    await tap(r, "stage-cancel");
    await flush();
    expect(got).toBe(null);
  });
});
