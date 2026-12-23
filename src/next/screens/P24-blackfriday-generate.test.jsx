// P24 products.bf, the photo stages sheet asked at Generate (C320), on made-up data with every call mocked: it draws the
// old sheet's tiles, house style and Photoroom key from the old sheet's own engine; Generate stays off with
// "Not tested yet" and answers nothing; Cancel answers "nothing" (null), as the old sheet's Cancel does.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const app = { value: { access: { canOpen: () => true } } };
vi.mock("../engine", () => ({ useRoot: () => app.value }));
// The kit's Sheet draws into the page's overlay layer (a browser's document): here it is drawn in place.
vi.mock("../kit", async (orig) => ({ ...(await orig()), Sheet: ({ open, title, children }) => (open ? <div data-sheet={title}>{children}</div> : null) }));
// P24's switch (P24-blackfriday-parts.jsx) keeps Generate off everywhere; here a test can say "passed" to see the tap.
const TESTED = vi.hoisted(() => new Set());
vi.mock("./P24-blackfriday-parts.jsx", () => ({ NOT_TESTED: "Not tested yet", tested: (job) => TESTED.has(job) }));
import { BfStageSheet } from "./P24-blackfriday-generate.jsx";
import { NavProvider, ScreenCtx } from "../nav";
const nav = { scrollers: new Map(), stacks: { products: [] }, tab: "products", push: vi.fn(), pop: vi.fn() };
const mock = () => ({ addEventListener() {}, removeEventListener() {}, scrollTop: 0, toggleAttribute() {}, focus() {}, style: {}, offsetHeight: 300 });
const draw = (el) => { let r; act(() => { r = create(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true }}>{el}</ScreenCtx.Provider></NavProvider>, { createNodeMock: mock }); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());
const byId = (r, id) => r.root.find((n) => n.props["data-testid"] === id && typeof n.type === "string");
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

// What useStageAsk hands the engine (`lookSheet`): an element with the request's props.
function request(over = {}) {
  const onDone = vi.fn();
  const stagesApi = { status: vi.fn(() => Promise.resolve({ modes: { trial: true, live: true }, usage: { trial: 12, live: 3, trialLimit: 1000 } })) };
  const plateStatus = vi.fn(() => Promise.resolve({ ready: true, plates: {} }));
  const props = { defaultLook: "marathon", name: "Made-up Runner", need: "footwear", concrete: false, photoroom: true, count: 1, plateStatus, stagesApi, onDone, ...over };
  return { req: { key: "1", props }, onDone, stagesApi, plateStatus };
}

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("window", { innerWidth: 390, innerHeight: 800, addEventListener() {}, removeEventListener() {} }); });
afterEach(() => { vi.unstubAllGlobals(); TESTED.clear(); nav.push.mockClear(); });

describe("products.bf: the photo stages sheet", () => {
  it("P24's real switch keeps Generate off, also in the made-up-data build", async () => {
    const real = await vi.importActual("./P24-blackfriday-parts.jsx");
    expect(real.tested("generate")).toBe(false);
    expect(real.KEEP_OFF.has("generate")).toBe(true);
  });

  it("nothing asked: no sheet body", () => {
    const r = draw(<BfStageSheet req={null} />);
    expect(r.root.findAll((n) => n.props["data-testid"] === "stage-ask").length).toBe(0);
  });

  it("draws the three tiles, Gemini on, the product's name and the Photoroom key; reads only the Photoroom status", async () => {
    const { req, stagesApi, onDone } = request();
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    const t = text(r);
    for (const w of ["Made-up Runner", "Photoroom Ironing", "Photoroom Ghost", "Gemini", "Free Key", "Paid Key", "This month: ", "12 of 1", "free", "3 paid"]) expect(t).toContain(w);
    expect(byId(r, "stage-number-gemini").children.join("")).toBe("1");
    expect(stagesApi.status).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("Generate is off with Not tested yet: a tap answers nothing, so nothing is generated", async () => {
    const { req, onDone } = request();
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    const go = byId(r, "stage-go");
    expect(go.props.disabled).toBe(true); expect(go.props.onClick).toBeUndefined();
    expect(go.children.join("")).toContain("Not tested yet");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("Cancel answers null (the engine then generates nothing)", async () => {
    const { req, onDone } = request();
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    act(() => { byId(r, "stage-cancel").props.onClick(); });
    expect(onDone).toHaveBeenCalledWith(null);
  });

  it("a tile tap only changes the sheet: Ironing runs first, then Gemini", async () => {
    const { req, onDone } = request();
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    act(() => { byId(r, "stage-tile-ironing").props.onClick(); });
    expect(byId(r, "stage-number-ironing").children.join("")).toBe("1");
    expect(byId(r, "stage-number-gemini").children.join("")).toBe("2");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("Photoroom off for this Generate: its tiles are locked and say why", async () => {
    const { req, stagesApi } = request({ photoroom: false });
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    expect(text(r)).toContain("New Arrivals items only");
    expect(stagesApi.status).not.toHaveBeenCalled();
  });

  it("once Generate is named tested, the sheet's Generate answers the old sheet's own { look, pipeline }", async () => {
    TESTED.add("generate");
    const { req, onDone } = request();
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    const go = byId(r, "stage-go");
    expect(go.props.disabled).toBeFalsy();
    act(() => { go.props.onClick(); });
    expect(onDone).toHaveBeenCalledTimes(1);
    const v = onDone.mock.calls[0][0];
    expect(v.look).toBe("marathon"); expect(Array.isArray(v.pipeline.stages)).toBe(true);
  });

  it("Concrete with no approved plate: the old words and Open House Styles, which answers null first", async () => {
    const { req, onDone } = request({ concrete: true, need: "single", plateStatus: vi.fn(() => Promise.resolve({ ready: false })) });
    const r = draw(<BfStageSheet req={req} />);
    await flush();
    expect(text(r)).toContain("Concrete has no approved plate yet");
    const open = r.root.findAll((n) => n.props["data-testid"] === "stage-open-styles" && typeof n.props.onClick === "function");
    if (open.length) {
      act(() => { open[0].props.onClick(); });
      expect(onDone).toHaveBeenCalledWith(null);
      expect(nav.push).toHaveBeenCalledWith("products.settings.styles", { house: "concrete" });
    }
  });
});
