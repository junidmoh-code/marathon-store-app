// The stage sheet at the tap (Junid, 2 Dec 2026): three rows, toggles, reorder, the order line, one Generate.
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { useStageAsk, effectivePipeline } from "./StageAsk";
import { makePhotoStagesApi } from "../../utils/photoStagesApi";
import { pipelineSummary, normalizePipeline, enabledStages } from "../../../functions/lib/photo-stages.mjs";

vi.mock("../../firebase", () => ({ functions: {}, auth: { currentUser: { uid: "u1" } } }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: {} }) }));

const byId = (r, id) => r.root.findByProps({ "data-testid": id });
const has = (r, id) => r.root.findAllByProps({ "data-testid": id }).length > 0;
const text = (n) => (typeof n === "string" ? n : (n.children || []).map(text).join(""));
const tap = (r, id) => act(async () => { byId(r, id).props.onClick(); });
const rowsOf = (r) => r.root.findAll((n) => typeof n.props["data-testid"] === "string" && /^stage-row-/.test(n.props["data-testid"]) && typeof n.type === "string").map((n) => n.props["data-testid"].slice(10));
const order = (stages, off = [], mode = "live") => ({ v: 1, mode, stages: stages.map((stage) => ({ stage, enabled: !off.includes(stage), options: {} })) });

// (The sheet's own starting layout is Ironing → Gemini; most tests here start from a remembered Gemini-alone one.)
const GEM = order(["gemini", "ironing", "ghost"], ["ironing", "ghost"]);
const both = (c) => ({ trial: c === true, live: c === true });
function fakeApi({ connected = true, modes = both(connected), usage = null, local = GEM, server = null, statusFails = false } = {}) {
  const saved = [];
  return {
    saved,
    local: () => local,
    status: vi.fn(async () => { if (statusFails) throw new Error("offline"); return { connected: modes.trial || modes.live, modes, usage, config: server }; }),
    save: (c) => { saved.push(c); return c; },
  };
}
function Harness({ onReady, plateStatus, stagesApi }) {
  const { ask, sheet } = useStageAsk({ plateStatus, stagesApi });
  onReady(ask);
  return <div>{sheet}</div>;
}
async function open({ api = fakeApi(), plateStatus = null, opts = {} } = {}) {
  let ask, r, got = "unset";
  await act(async () => { r = TestRenderer.create(<Harness plateStatus={plateStatus} stagesApi={api} onReady={(a) => { ask = a; }} />); });
  await act(async () => { ask({ name: "Grey Hoodie", ...opts }).then((v) => { got = v; }); });
  return { r, api, got: () => got, ask: () => ask };
}

describe("the stage sheet", () => {
  it("one compact sheet: three rows (switch, name, handle), the order line and ONE Generate button", async () => {
    const { r } = await open();
    expect(rowsOf(r)).toEqual(["gemini", "ironing", "ghost"]);
    for (const s of ["gemini", "ironing", "ghost"]) {
      expect(byId(r, `stage-toggle-${s}`).props.role).toBe("switch");
      expect(has(r, `stage-handle-${s}`)).toBe(true);
    }
    expect(text(byId(r, "stage-row-gemini"))).toMatch(/Gemini/);
    expect(text(byId(r, "stage-row-ironing"))).toMatch(/Photoroom Ironing/);
    expect(text(byId(r, "stage-row-ghost"))).toMatch(/Photoroom Ghost Mannequin/);
    expect(text(byId(r, "stage-summary"))).toBe("Gemini");
    expect(r.root.findAll((n) => n.type === "button" && /^Generate$/.test(text(n)))).toHaveLength(1);
    expect(r.root.findAllByProps({ role: "dialog" })).toHaveLength(1); // no nested sheet
    expect(text(r.toJSON())).toMatch(/Grey Hoodie/);
  });

  it("first time it is Gemini alone: Generate answers today's pipeline, Marathon", async () => {
    const { r, got, api } = await open();
    await tap(r, "stage-go");
    expect(got().look).toBe("marathon");
    expect(pipelineSummary(got().pipeline)).toBe("Gemini");
    expect(enabledStages(got().pipeline)[0].options).toEqual({ style: "marathon" });
    expect(has(r, "stage-ask")).toBe(false);
    expect(api.saved).toHaveLength(1);
  });

  it("whatever is on runs in the order shown: toggles and the arrows change the order line and the answer", async () => {
    const { r, got } = await open();
    await tap(r, "stage-toggle-ironing");
    expect(text(byId(r, "stage-summary"))).toBe("Gemini → Ironing");
    await tap(r, "stage-up-ironing");
    expect(rowsOf(r)).toEqual(["ironing", "gemini", "ghost"]);
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini");
    await tap(r, "stage-toggle-ghost");
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini → Ghost");
    await tap(r, "stage-down-ironing");
    await tap(r, "stage-down-ironing");
    expect(rowsOf(r)).toEqual(["gemini", "ghost", "ironing"]);
    expect(text(byId(r, "stage-summary"))).toBe("Gemini → Ghost → Ironing");
    // The ends cannot move past the ends.
    expect(byId(r, "stage-up-gemini").props.disabled).toBe(true);
    expect(byId(r, "stage-down-ironing").props.disabled).toBe(true);
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["gemini", "ghost", "ironing"]);
  });

  it("one on = one stage: Gemini off, Ironing alone", async () => {
    const { r, got } = await open();
    await tap(r, "stage-toggle-ironing");
    await tap(r, "stage-toggle-gemini");
    expect(text(byId(r, "stage-summary"))).toBe("Ironing");
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["ironing"]);
  });

  it("nothing on: Generate is off and the line says why", async () => {
    const { r, got } = await open();
    await tap(r, "stage-toggle-gemini");
    expect(text(byId(r, "stage-summary"))).toBe("Turn on at least one stage");
    expect(byId(r, "stage-go").props.disabled).toBe(true);
    await tap(r, "stage-go");
    expect(got()).toBe("unset"); // still open, nothing answered
  });

  it("dragging a row by its handle onto another row moves it there", async () => {
    // Each row reports where it is on screen: 56 px rows from y = 100, in the order currently shown.
    const holder = { r: null };
    const createNodeMock = (element) => {
      const id = element.props["data-testid"];
      if (typeof id !== "string" || !id.startsWith("stage-row-")) return null;
      return { getBoundingClientRect: () => { const i = rowsOf(holder.r).indexOf(id.slice(10)); return { top: 100 + i * 56, bottom: 156 + i * 56 }; } };
    };
    let ask, r;
    await act(async () => { r = TestRenderer.create(<Harness stagesApi={fakeApi()} onReady={(a) => { ask = a; }} />, { createNodeMock }); });
    holder.r = r;
    await act(async () => { ask({}); });
    await act(async () => { byId(r, "stage-handle-ghost").props.onPointerDown({ pointerId: 1, currentTarget: {} }); });
    await act(async () => { byId(r, "stage-handle-ghost").props.onPointerMove({ clientY: 110 }); }); // over the first row
    expect(rowsOf(r)).toEqual(["ghost", "gemini", "ironing"]);
    await act(async () => { byId(r, "stage-handle-ghost").props.onPointerMove({ clientY: 180 }); }); // down onto the second row
    expect(rowsOf(r)).toEqual(["gemini", "ghost", "ironing"]);
    await act(async () => { byId(r, "stage-handle-ghost").props.onPointerUp({}); });
    await act(async () => { byId(r, "stage-handle-ghost").props.onPointerMove({ clientY: 110 }); }); // not dragging any more
    expect(rowsOf(r)).toEqual(["gemini", "ghost", "ironing"]);
  });

  it("Cancel, or tapping outside, answers null — nothing is generated or kept", async () => {
    const a = await open();
    await tap(a.r, "stage-cancel");
    expect(a.got()).toBe(null);
    expect(a.api.saved).toHaveLength(0);
    const b = await open();
    await tap(b.r, "stage-ask");
    expect(b.got()).toBe(null);
  });
});

describe("Photoroom not connected", () => {
  it("both Photoroom rows say so and cannot be switched on; Gemini alone works exactly as today", async () => {
    const { r, got } = await open({ api: fakeApi({ connected: false, local: order(["ironing", "gemini", "ghost"]) }) });
    for (const s of ["ironing", "ghost"]) {
      expect(text(byId(r, `stage-hint-${s}`))).toBe("Photoroom not connected");
      expect(byId(r, `stage-toggle-${s}`).props.disabled).toBe(true);
      expect(byId(r, `stage-toggle-${s}`).props["aria-checked"]).toBe(false);
    }
    expect(byId(r, "stage-toggle-gemini").props.disabled).toBe(false);
    // His remembered Photoroom toggles do not run while it is not connected.
    expect(text(byId(r, "stage-summary"))).toBe("Gemini");
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["gemini"]);
  });
  it("an unreachable server reads as not connected — Gemini alone still goes", async () => {
    const { r, got } = await open({ api: fakeApi({ statusFails: true }) });
    expect(text(byId(r, "stage-hint-ironing"))).toBe("Photoroom not connected");
    await tap(r, "stage-go");
    expect(pipelineSummary(got().pipeline)).toBe("Gemini");
  });
  it("connected: no notice, the rows switch on", async () => {
    const { r } = await open({ api: fakeApi({ connected: true }) });
    expect(has(r, "stage-hint-ironing")).toBe(false);
    expect(byId(r, "stage-toggle-ironing").props.disabled).toBe(false);
  });
  it("while Photoroom is still being checked, a remembered Photoroom stage makes Generate wait rather than drop it", async () => {
    let answer;
    const api = { local: () => order(["ironing", "gemini", "ghost"], ["ghost"]), status: () => new Promise((res) => { answer = res; }), save: (c) => c };
    const { r, got } = await open({ api });
    expect(byId(r, "stage-go").props.disabled).toBe(true);
    expect(text(byId(r, "stage-go"))).toBe("Checking Photoroom…");
    await act(async () => { answer({ connected: true, modes: both(true), config: null }); });
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini");
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["ironing", "gemini"]);
  });
});

describe("it opens as he left it", () => {
  it("the last toggles and order are kept on Generate and the next open starts from them", async () => {
    const store = new Map();
    const calls = [];
    const api = makePhotoStagesApi({
      call: async (d) => { calls.push(d); return { connected: true, modes: both(true), config: null, source: "builtin" }; },
      uid: () => "u1", storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }),
    });
    const a = await open({ api });
    // (A first open is the starting layout: Ironing → Gemini, Ghost off, Trial.) He adds Ghost.
    expect(rowsOf(a.r)).toEqual(["ironing", "gemini", "ghost"]);
    await tap(a.r, "stage-toggle-ghost");
    await tap(a.r, "stage-toggle-ghost");
    await tap(a.r, "stage-go");
    expect([...store.keys()]).toEqual(["mc.photoStages.u1"]); // per person
    expect(calls.find((c) => c.action === "set").config.stages.map((s) => [s.stage, s.enabled])).toEqual([["ironing", true], ["gemini", true], ["ghost", false]]);
    const b = await open({ api });
    expect(rowsOf(b.r)).toEqual(["ironing", "gemini", "ghost"]);
    expect(text(byId(b.r, "stage-summary"))).toBe("Ironing → Gemini · TRIAL");
    // Someone else on this phone starts from their own.
    const other = makePhotoStagesApi({ call: async () => ({ connected: true, modes: both(true) }), uid: () => "u2", storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }) });
    expect(other.local()).toBe(null);
  });
  it("a new device opens on the server's copy (his last, or the default pipeline — one stored value)", async () => {
    const { r } = await open({ api: fakeApi({ connected: true, local: null, server: order(["ghost", "gemini", "ironing"], ["ironing"]) }) });
    expect(rowsOf(r)).toEqual(["ghost", "gemini", "ironing"]);
    expect(text(byId(r, "stage-summary"))).toBe("Ghost → Gemini");
  });
  it("the api never throws: a failed read is 'not connected', a failed save is silent, status is asked once a minute", async () => {
    let t = 0, n = 0;
    const api = makePhotoStagesApi({ call: async (d) => { n++; if (d.action === "set") throw new Error("offline"); return { connected: true, modes: both(true), config: order(["ghost", "gemini", "ironing"]), source: "last" }; }, uid: () => "u1", storage: () => null, now: () => t });
    expect((await api.status()).connected).toBe(true);
    await api.status();
    expect(n).toBe(1);
    t = 61_000;
    await api.status();
    expect(n).toBe(2);
    expect(() => api.save(order(["gemini", "ironing", "ghost"]))).not.toThrow();
    const down = makePhotoStagesApi({ call: async () => { throw new Error("offline"); }, uid: () => "u1", storage: () => null });
    expect(await down.status()).toMatchObject({ connected: false, config: null });
  });
});

describe("the house style lives inside the Gemini row", () => {
  it("Marathon | Concrete in the Gemini row, starting on the product's own style; the pick is sent as the Gemini stage's option", async () => {
    const { r, got } = await open({ opts: { defaultLook: "concrete" } });
    expect(byId(r, "stage-row-gemini").findByProps({ "data-testid": "stage-style-concrete" }).props["aria-pressed"]).toBe(true);
    await tap(r, "stage-style-marathon");
    await tap(r, "stage-style-concrete");
    await tap(r, "stage-go");
    expect(got().look).toBe("concrete");
    expect(enabledStages(got().pipeline)[0].options).toEqual({ style: "concrete" });
  });
  it("default Marathon", async () => {
    const { r } = await open();
    expect(byId(r, "stage-style-marathon").props["aria-pressed"]).toBe(true);
  });
  it("a product with no Concrete plate (footwear): Concrete is not offered at all", async () => {
    const { r, got } = await open({ opts: { defaultLook: "concrete", concrete: false } });
    expect(has(r, "stage-style-concrete")).toBe(false);
    await tap(r, "stage-go");
    expect(got().look).toBe("marathon");
  });
  it("no approved plate: Concrete is off, says 'Upload Concrete references first', falls back to Marathon", async () => {
    const { r } = await open({ plateStatus: vi.fn(async () => ({ ready: false, single: false, set: false })), opts: { defaultLook: "concrete" } });
    expect(byId(r, "stage-style-concrete").props.disabled).toBe(true);
    expect(byId(r, "stage-no-plates").findByType("a").props.href).toBe("#house-styles/concrete");
    expect(byId(r, "stage-style-marathon").props["aria-pressed"]).toBe(true);
  });
  it("the plate this product needs is not approved: Concrete is blocked and says what is missing", async () => {
    const { r } = await open({ plateStatus: vi.fn(async () => ({ ready: true, single: true, set: true, bag: false })), opts: { defaultLook: "concrete", need: "bag" } });
    expect(byId(r, "stage-style-concrete").props.disabled).toBe(true);
    expect(text(byId(r, "stage-plate-missing"))).toMatch(/PLATE-BAG is not approved yet/);
  });
  it("plates unknown: Concrete stays open (the server refuses if there is no plate)", async () => {
    const { r } = await open({ plateStatus: vi.fn(async () => null), opts: { defaultLook: "concrete" } });
    expect(byId(r, "stage-style-concrete").props.disabled).toBe(false);
  });
});

describe("effectivePipeline", () => {
  it("drops Photoroom's stages unless connected is exactly true, and stamps the house style", () => {
    const p = order(["ironing", "gemini", "ghost"]);
    expect(pipelineSummary(effectivePipeline(p, { modes: both(true), style: "marathon" }))).toBe("Ironing → Gemini → Ghost");
    expect(pipelineSummary(effectivePipeline(p, { modes: both(false), style: "marathon" }))).toBe("Gemini");
    expect(pipelineSummary(effectivePipeline(p, { modes: null, style: "concrete" }))).toBe("Gemini");
    expect(normalizePipeline(effectivePipeline(p, { modes: both(true), style: "concrete" })).stages[1].options).toEqual({ style: "concrete" });
  });
});

describe("review fixes (PR #1056)", () => {
  it("a run while Photoroom reads as not connected does not wipe his remembered Photoroom rows", async () => {
    const mine = order(["ironing", "gemini", "ghost"]);
    const { r, api, got } = await open({ api: fakeApi({ connected: false, local: mine }) });
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["gemini"]); // what ran
    expect(enabledStages(api.saved[0]).map((s) => s.stage)).toEqual(["ironing", "gemini", "ghost"]); // what is kept
  });
});

describe("Trial / Live — Photoroom's two keys (Junid's addendum, 2 Dec 2026)", () => {
  it("the starting layout is Photoroom Ironing → Gemini, Ghost off, on Trial", async () => {
    const { r, got } = await open({ api: fakeApi({ local: null }) });
    expect(rowsOf(r)).toEqual(["ironing", "gemini", "ghost"]);
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini · TRIAL");
    expect(has(r, "stage-trial-note")).toBe(true);
    await tap(r, "stage-go");
    expect(got().pipeline.mode).toBe("trial");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["ironing", "gemini"]);
  });
  it("the switch picks the key; it is sent with the pipeline and remembered", async () => {
    const { r, got, api } = await open({ api: fakeApi({ local: null }) });
    expect(byId(r, "stage-mode-trial").props["aria-pressed"]).toBe(true);
    await tap(r, "stage-mode-live");
    expect(text(byId(r, "stage-summary"))).toBe("Ironing → Gemini");
    expect(has(r, "stage-trial-note")).toBe(false);
    await tap(r, "stage-go");
    expect(got().pipeline.mode).toBe("live");
    expect(api.saved[0].mode).toBe("live");
  });
  it("only one key set: only that mode can be chosen, and it is the one used", async () => {
    const onlyTrial = await open({ api: fakeApi({ modes: { trial: true, live: false }, local: order(["ironing", "gemini", "ghost"], ["ghost"], "live") }) });
    expect(byId(onlyTrial.r, "stage-mode-live").props.disabled).toBe(true);
    expect(byId(onlyTrial.r, "stage-mode-trial").props["aria-pressed"]).toBe(true);
    await tap(onlyTrial.r, "stage-go");
    expect(onlyTrial.got().pipeline.mode).toBe("trial"); // never the key that is not there
    const onlyLive = await open({ api: fakeApi({ modes: { trial: false, live: true }, local: null }) });
    expect(byId(onlyLive.r, "stage-mode-trial").props.disabled).toBe(true);
    await tap(onlyLive.r, "stage-go");
    expect(onlyLive.got().pipeline.mode).toBe("live");
  });
  it("neither key: no switch, Photoroom not connected, Gemini alone runs", async () => {
    const { r, got } = await open({ api: fakeApi({ connected: false, local: null }) });
    expect(has(r, "stage-mode-row")).toBe(false);
    expect(text(byId(r, "stage-hint-ironing"))).toBe("Photoroom not connected");
    expect(text(byId(r, "stage-summary"))).toBe("Gemini");
    await tap(r, "stage-go");
    expect(enabledStages(got().pipeline).map((s) => s.stage)).toEqual(["gemini"]);
  });
  it("Gemini alone is never a trial, whatever the switch says", async () => {
    const { r } = await open({ api: fakeApi({ local: order(["gemini", "ironing", "ghost"], ["ironing", "ghost"], "trial") }) });
    expect(text(byId(r, "stage-summary"))).toBe("Gemini");
    expect(has(r, "stage-trial-note")).toBe(false);
  });
  it("the month's Photoroom count per key is shown: trial out of 1,000, and live", async () => {
    const { r } = await open({ api: fakeApi({ usage: { trial: 37, live: 4, trialLimit: 1000 } }) });
    const t = text(byId(r, "stage-usage"));
    expect(t).toMatch(/Trial 37 \/ 1.000/);
    expect(t).toMatch(/Live 4/);
  });
});

describe("review fixes (CodeRabbit, PR #1056)", () => {
  it("a new device waits for his saved layout: a tap before it arrives changes nothing and Generate waits", async () => {
    let answer;
    const api = { saved: [], local: () => null, status: () => new Promise((res) => { answer = res; }), save(c) { this.saved.push(c); return c; } };
    const { r, got } = await open({ api });
    await tap(r, "stage-toggle-ghost");
    await tap(r, "stage-go");
    expect(got()).toBe("unset"); // nothing generated, nothing saved over his layout
    expect(api.saved).toHaveLength(0);
    await act(async () => { answer({ connected: true, modes: both(true), config: order(["ghost", "gemini", "ironing"], ["ironing"]) }); });
    expect(rowsOf(r)).toEqual(["ghost", "gemini", "ironing"]);
  });
  it("Escape closes the sheet (nothing generated)", async () => {
    const { r, got } = await open();
    await act(async () => { byId(r, "stage-ask").props.onKeyDown({ key: "Escape", stopPropagation() {} }); });
    expect(got()).toBe(null);
    expect(byId.length && has(r, "stage-ask")).toBe(false);
  });
  it("saves reach the server one at a time, in order, and a save drops the cached answer", async () => {
    const sets = []; let gets = 0; let release;
    const api = makePhotoStagesApi({
      call: async (d) => { if (d.action === "set") { sets.push(d.config.mode); if (sets.length === 1) await new Promise((res) => { release = res; }); return {}; } gets++; return { connected: true, modes: both(true), config: null }; },
      uid: () => "u1", storage: () => null, now: () => 0,
    });
    await api.status();
    api.save(order(["gemini", "ironing", "ghost"], [], "trial"));
    api.save(order(["gemini", "ironing", "ghost"], [], "live"));
    await act(async () => {});
    expect(sets).toEqual(["trial"]); // the second waits for the first
    release();
    await act(async () => {}); await act(async () => {});
    expect(sets).toEqual(["trial", "live"]);
    await api.status();
    expect(gets).toBe(2); // asked afresh after the save
  });
});

it("a save that waited is never written to the next signed-in account (CodeRabbit, PR #1056)", async () => {
  const sets = []; let who = "u1"; let release;
  const api = makePhotoStagesApi({ call: async (d) => { if (d.action === "set") { sets.push(who); if (sets.length === 1) await new Promise((res) => { release = res; }); } return {}; }, uid: () => who, storage: () => null });
  api.save(order(["gemini", "ironing", "ghost"]));
  api.save(order(["ghost", "gemini", "ironing"]));
  await act(async () => {});
  who = "u2";
  release();
  await act(async () => {}); await act(async () => {});
  expect(sets).toEqual(["u1"]);
});
