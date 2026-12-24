// P19-catalogue-box: Find box and Upload box, drawn with the kit over the lifted engines. The box api is a
// spy: no server, no paid call. Off by default ("Not tested yet"), "Not ready yet" with no api, and with a
// job passed each button makes exactly today's call.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ push() {}, pop() {} }), useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: (t, o = {}) => ({ props: { inputMode: o.inputMode }, focus() {}, blur() {}, node: null }) }));

const { FindBoxPanel, UploadBoxPanel, PASSED } = await import("./P19-catalogue-box.jsx");

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {}, click() {} }) });
let r = null;
async function draw(el) { await act(async () => { r = create(el, mock()); }); return r; }
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const act$ = (a) => r.root.findAll((x) => typeof x.type === "string" && x.props["data-act"] === a);
const press = async (inst) => { await act(async () => { await inst.props.onClick(); }); };
const settle = async () => { for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); }); };
const R = { pid: "p1", name: "Test Runner One" };
const BOX = { state: "found", key: "k1", brand: "Testbrand", box: { thumb: "https://example.test/box.jpg", from: "brand", kind: "photo" }, choices: [] };

afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; for (const k of Object.keys(PASSED)) delete PASSED[k]; });

describe("Find box (C313)", () => {
  it("off on the preview: every box button says Not tested yet, and a tap calls nothing", async () => {
    const api = { boxFind: vi.fn(async () => BOX) };
    await draw(<FindBoxPanel r={R} api={api} />);
    const find = act$("findbox")[0];
    expect(find.props.disabled).toBe(true);
    expect(text()).toContain("Not tested yet");
    await press(find);
    expect(api.boxFind).not.toHaveBeenCalled();
  });

  it("no box api handed in yet: Not ready yet", async () => {
    PASSED["box.find"] = true;
    await draw(<FindBoxPanel r={R} api={null} />);
    expect(act$("findbox")[0].props.disabled).toBe(true);
    expect(text()).toContain("Not ready yet");
  });

  it("with find and use passed: Find box asks the library, Use this box keeps it; Generate box stays off", async () => {
    PASSED["box.find"] = true; PASSED["box.use"] = true;
    const api = { boxFind: vi.fn(async (d) => (d.action === "use" ? { ok: true } : BOX)) };
    await draw(<FindBoxPanel r={R} api={api} />);
    await press(act$("findbox")[0]); await settle();
    expect(api.boxFind.mock.calls[0][0]).toEqual({ action: "find", pid: "p1" });
    expect(text()).toContain("Testbrand box");
    expect(text()).toContain("the brand's box");
    await press(act$("findbox-use")[0]); await settle();
    expect(api.boxFind.mock.calls.map((c) => c[0].action)).toEqual(["find", "use"]);
    expect(text()).toContain("Kept: this product's next photo is made with this box.");
    const gen = act$("findbox-generate")[0];
    expect(gen.props.disabled).toBe(true);
    await press(gen);
    expect(api.boxFind.mock.calls.map((c) => c[0].action)).toEqual(["find", "use"]);
  });

  it("with generate passed: Generate box draws the brand's box", async () => {
    PASSED["box.find"] = true; PASSED["box.generate"] = true;
    const api = { boxFind: vi.fn(async (d) => (d.action === "generate" ? { state: "generating", key: "k2", brand: "Testbrand" } : { state: "none", brand: "Testbrand", choices: [] })) };
    await draw(<FindBoxPanel r={R} api={api} />);
    await press(act$("findbox")[0]); await settle();
    await press(act$("findbox-generate")[0]); await settle();
    expect(api.boxFind.mock.calls.map((c) => c[0])).toEqual([{ action: "find", pid: "p1" }, { action: "generate", pid: "p1" }]);
  });
});

describe("Upload box (C314)", () => {
  it("off on the preview, and with upload passed: pick, tick for the brand, Save sends today's upload", async () => {
    const api = { boxFind: vi.fn(async (d) => ({ ok: true, forBrand: d.forBrand, brand: "Testbrand" })) };
    await draw(<UploadBoxPanel pid="p1" brand="Testbrand" api={api} encode={async () => "BASE64"} />);
    expect(act$("box-upload")[0].props.disabled).toBe(true);
    expect(text()).toContain("Not tested yet");
    expect(r.root.findAll((x) => x.type === "input" && x.props.type === "file")).toHaveLength(0);   // no file picker while off
    await act(async () => { r.unmount(); });
    PASSED["box.upload"] = true;
    await draw(<UploadBoxPanel pid="p1" brand="Testbrand" api={api} encode={async () => "BASE64"} />);
    const input = r.root.findAll((x) => x.type === "input" && x.props.type === "file")[0];
    await act(async () => { input.props.onChange({ target: { files: [{ name: "box.jpg" }], value: "x" } }); });
    await press(act$("box-for-brand")[0]);
    await press(act$("box-upload-save")[0]); await settle();
    expect(api.boxFind.mock.calls).toEqual([[{ action: "upload", pid: "p1", data: "BASE64", forBrand: true }]]);
    expect(text()).toContain("Box saved for this product and for all Testbrand shoes.");
  });
});
