// P23-publish-studio: the AI Studio card is drawn from today's lifted engine, and while its jobs are off no press reaches
// the paid generate or the save (useIt → onReplace / onAdd). Generate is on the never-on list: off in every build.
// The engine is a stand-in here (its own code is tested by the lift); the kit is plain elements. Made-up data only.
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const S = vi.hoisted(() => ({ passed: new Set(), calls: [], engine: null }));
vi.mock("./P23-publish.jsx", () => ({ NOT_TESTED: "Not tested yet", mayWrite: (k) => S.passed.has(k) }));
vi.mock("../../components/shopify/AiStudioCard.engine.jsx", () => ({ useAiStudioCardEngine: () => S.engine }));
vi.mock("../../utils/genLook", () => ({ LOOK_LABEL: { marathon: "Marathon", concrete: "Concrete" } }));
vi.mock("../parts", async () => { const R = await import("react"); return { TextArea: ({ label, value }) => R.createElement("textarea", { "aria-label": label, value, readOnly: true }) }; });
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, header, footer, right, check, busy, kind, red, chevron, button, icon, value, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, right, children, footer);
  return { Group: box("Group"), Row: box("Row"), Button: box("Button"), Photo: ({ src }) => R.createElement("img", { src }), Warn: ({ text }) => R.createElement("b", null, text) };
});

const { StudioCard, NEVER_ON, mayStudio } = await import("./P23-publish-studio.jsx");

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

beforeEach(() => { S.passed = new Set(); S.calls = []; S.engine = engine(); });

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
  it("today's words: intro, preset price, note counter, compare check, look sheet and box as off rows", () => {
    const s = words(draw());
    for (const w of ["Regenerate asks Marathon or Concrete.", "about $0.04 an image", "0/", "goes to the image model only, never to Shopify",
      "The photo now", "Generated", "Throw Away", "Check the product itself, not the background", "Marathon or Concrete", "Find or Upload the Box"]) expect(s).toContain(w);
  });
});
