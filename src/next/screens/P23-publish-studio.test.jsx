// P23-publish-studio: the AI Studio card is drawn from today's lifted engine, and while its jobs are off no press reaches
// the paid generate or the save (useIt → onReplace / onAdd). Generate is on the never-on list: off in every build.
// The engine is a stand-in here (its own code is tested by the lift); the kit is plain elements. Made-up data only.
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const S = vi.hoisted(() => ({ passed: new Set(), calls: [], engine: null, box: null }));
vi.mock("./P23-publish.jsx", () => ({ NOT_TESTED: "Not tested yet", mayWrite: (k) => S.passed.has(k) }));
vi.mock("../../components/shopify/AiStudioCard.engine.jsx", () => ({ useAiStudioCardEngine: () => S.engine }));
vi.mock("../../utils/genLook", () => ({ LOOK_LABEL: { marathon: "Marathon", concrete: "Concrete" } }));
// The box callable is a spy: no server. The panels themselves are P19's real ones, gated by P19's own PASSED.
vi.mock("../../engine/core", () => ({ get productBoxApi() { return S.box; } }));
// P22's look sheet stands in: it shows which request and which key it was handed.
vi.mock("./P22-photos.jsx", async () => { const R = await import("react"); return { StageSheet: ({ req, job }) => R.createElement("i", { "data-act": "look-sheet", "data-job": job, "data-open": req ? "yes" : "no" }) }; });
vi.mock("../parts", async () => { const R = await import("react"); return { TextArea: ({ label, value }) => R.createElement("textarea", { "aria-label": label, value, readOnly: true }), CheckRow: ({ title }) => R.createElement("div", null, title) }; });
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, header, footer, right, check, busy, kind, red, chevron, button, icon, value, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, right, children, footer);
  return { Group: box("Group"), Row: box("Row"), Button: box("Button"), Shelf: () => null, Photo: ({ src }) => R.createElement("img", { src }), Warn: ({ text }) => R.createElement("b", null, text) };
});

const { StudioCard, NEVER_ON, mayStudio } = await import("./P23-publish-studio.jsx");
const { PASSED: BOX_PASSED } = await import("./P19-catalogue-box.jsx");

const engine = (over = {}) => ({
  open: true, setOpen: (v) => S.calls.push(["setOpen", v]), style: "white", setStyle: () => {}, engine: "auto", setEngine: () => {}, note: "", setNote: () => {},
  generating: false, saving: false, err: null, msg: null, lastLook: null, house: false, isClothing: false, price: "~$0.04", showWearCheck: false,
  preset: { key: "white", label: "Normal", hint: "Studio re-shoot on plain white" }, closeCard: () => S.calls.push(["close"]),
  candidate: { sourceUrl: "https://example.test/a.jpg", proposedUrl: "https://example.test/ai.jpg", houseStyle: null, blurred: false },
  setCandidate: (c) => S.calls.push(["setCandidate", c]),
  generate: async () => S.calls.push(["generate"]), useIt: async (m) => S.calls.push(["useIt", m]), ...over,
});
const props = { product: { id: "p1", name: "Made-up Runner" }, sourceUrl: "https://example.test/a.jpg", onReplace: async () => true, onAdd: async () => true };
const draw = (p = props) => { let t; act(() => { t = TestRenderer.create(<StudioCard {...p} />); }); return t; };
const byAct = (t, a) => t.root.findAll((n) => typeof n.type === "string" && n.props["data-act"] === a);
const words = (t) => JSON.stringify(t.toJSON());
const pressAll = async (t, acts) => { for (const a of acts) for (const n of byAct(t, a)) await act(async () => { await n.props.onClick?.(); }); };

beforeEach(() => {
  S.passed = new Set(); S.calls = []; S.engine = engine();
  S.box = { boxFind: vi.fn(async () => ({ state: "none", choices: [] })) };
  for (const k of Object.keys(BOX_PASSED)) delete BOX_PASSED[k];
});

describe("P23-publish-studio", () => {
  it("Generate is never on: not with every job passed either", () => {
    expect(NEVER_ON).toEqual(["studio.generate"]);
    S.passed = new Set(["studio.generate", "studio.use"]);
    expect(mayStudio("studio.generate")).toBe(false);
    expect(mayStudio("studio.use")).toBe(true);
  });
  it("closed: one AI Studio row that only opens the card; nothing without a photo", () => {
    S.engine = engine({ open: false });
    const t = draw();
    expect(words(t)).toContain("AI Studio");
    act(() => { byAct(t, "ai-studio")[0].props.onClick(); });
    expect(S.calls).toEqual([["setOpen", true]]);
    expect(draw({ ...props, sourceUrl: null }).toJSON()).toBe(null);
  });
  it("nothing passed: Generate, Add and Use are off and say Not tested yet; pressing them reaches nothing", async () => {
    const t = draw();
    for (const a of ["ai-generate", "ai-add", "ai-replace"]) expect(byAct(t, a)[0].props.disabled).toBe(true);
    expect(words(t)).toContain("Not tested yet");
    await pressAll(t, ["ai-generate", "ai-add", "ai-replace"]);
    expect(S.calls).toEqual([]);
  });
  it("studio.use passed: Add / Use call today's useIt; Generate still reaches nothing; Throw away only clears", async () => {
    S.passed = new Set(["studio.use", "studio.generate"]);
    const t = draw();
    await pressAll(t, ["ai-generate", "ai-add", "ai-replace", "ai-throw"]);
    expect(S.calls).toEqual([["useIt", "add"], ["useIt", "replace"], ["setCandidate", null]]);
  });
  it("guard 8: the words before Replace sit just above it; none when there is nothing to say", () => {
    const t = draw({ ...props, replaceWarn: "Replacing the first photo changes the main photo." });
    const rows = t.root.findAll((n) => typeof n.type === "string" && n.props["data-act"]).map((n) => n.props["data-act"]);
    expect(rows.indexOf("ai-replace-warn")).toBe(rows.indexOf("ai-replace") - 1);
    expect(words(t)).toContain("Replacing the first photo changes the main photo.");
    expect(byAct(draw(), "ai-replace-warn")).toEqual([]);
  });
  it("without onReplace / onAdd (no selected photo, so no handlers) the save rows stay off even when passed", async () => {
    S.passed = new Set(["studio.use"]);
    const t = draw({ ...props, onReplace: undefined, onAdd: undefined });
    expect(byAct(t, "ai-add")[0].props.disabled).toBe(true);
    expect(byAct(t, "ai-replace")[0].props.disabled).toBe(true);
  });
  it("kit parts only: no inline style in the file; the card's message is a status line; fix chips are rows", async () => {
    const fs = await import("node:fs");
    expect(fs.readFileSync(new URL("./P23-publish-studio.jsx", import.meta.url), "utf8")).not.toMatch(/style=\{/);
    S.engine = engine({ err: "A re-shoot for this product is already running" });
    const t = draw();
    expect(t.root.findAll((n) => n.type === "span" && n.props.role === "status")[0].children).toEqual(["A re-shoot for this product is already running"]);
    expect(byAct(t, "ai-fix").length).toBeGreaterThan(3);
  });
  it("today's words: intro, preset price, note counter, compare check, the look-sheet row and the box panels", () => {
    const s = words(draw());
    for (const w of ["Regenerate asks Marathon or Concrete.", "about $0.04 an image", "0/", "goes to the image model only, never to Shopify",
      "The photo now", "Generated", "Throw Away", "Check the product itself, not the background", "Marathon or Concrete", "Box Photo", "Find Box", "Upload Box"]) expect(s).toContain(w);
    expect(s).not.toContain("Not on this page yet");
  });
  it("C322 box: P19's Find Box / Upload Box, off with Not tested yet under P19's keys; a tap calls no box api, studio keys do not open them", async () => {
    S.passed = new Set(["studio.use", "studio.generate", "box.find", "box.upload"]);   // P23's switch: not the box panels' switch
    const t = draw();
    for (const a of ["findbox", "box-upload"]) { expect(byAct(t, a).length).toBe(1); expect(byAct(t, a)[0].props.disabled).toBe(true); }
    expect(words(t)).toContain("Not tested yet");
    await pressAll(t, ["findbox", "box-upload"]);
    expect(S.box.boxFind).not.toHaveBeenCalled();
  });
  it("C322 box: with P19's box.find passed, Find Box makes today's call for this product; Generate Box (box.generate, PAID) stays off", async () => {
    BOX_PASSED["box.find"] = true;
    const t = draw();
    await pressAll(t, ["findbox"]);
    expect(S.box.boxFind).toHaveBeenCalledWith({ action: "find", pid: "p1" });
    for (const n of byAct(t, "findbox-generate")) expect(n.props.disabled).toBe(true);
  });
  it("C322 box: none for clothing (hasBoxTools, as today), none without a product id, and off while generating", () => {
    expect(byAct(draw({ ...props, product: { id: "p2", name: "Made-up Tee", category: "Clothing" } }), "findbox")).toEqual([]);
    expect(byAct(draw({ ...props, product: { name: "Made-up Runner" } }), "findbox")).toEqual([]);
    BOX_PASSED["box.find"] = true; S.engine = engine({ generating: true });
    expect(byAct(draw(), "findbox")[0].props.disabled).toBe(true);
  });
  it("C322 Marathon or Concrete: the engine's look sheet is drawn with P22's sheet under studio.generate; shut until asked", () => {
    let t = draw();
    expect(byAct(t, "look-sheet")[0].props["data-job"]).toBe("studio.generate");
    expect(byAct(t, "look-sheet")[0].props["data-open"]).toBe("no");
    S.engine = engine({ lookSheet: { key: "1", props: { onDone: () => {} } } });
    t = draw();
    expect(byAct(t, "look-sheet")[0].props["data-open"]).toBe("yes");
    expect(NEVER_ON).toContain("studio.generate");
  });
});
