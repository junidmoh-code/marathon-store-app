// P24 products.bf, Find box and Upload box on a card's row (C283, C287), on made-up data with the box api a spy:
// shown exactly where the old Row showed them (box api, not clothing; tools strip or Approved), off with
// "Not tested yet", a tap reaches no api, and "Generate with this box" never starts a photo while Generate is off.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ push() {}, pop() {}, scrollers: new Map() }), useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: (t, o = {}) => ({ props: { inputMode: o.inputMode }, focus() {}, blur() {}, node: null }) }));

// P24's switch keeps Generate off everywhere; here a test can say "passed" to see what the tap would hand on.
const TESTED = vi.hoisted(() => new Set());
vi.mock("./P24-blackfriday-parts.jsx", () => ({ NOT_TESTED: "Not tested yet", tested: (job) => TESTED.has(job) }));

const { BfBoxTools } = await import("./P24-blackfriday-box.jsx");
const { PASSED } = await import("./P19-catalogue-box.jsx");

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {}, click() {} }) });
let r = null;
async function draw(el) { await act(async () => { r = create(el, mock()); }); return r; }
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const act$ = (a) => r.root.findAll((x) => typeof x.type === "string" && x.props["data-act"] === a);
const press = async (inst) => { await act(async () => { if (inst.props.onClick) await inst.props.onClick(); }); };
const settle = async () => { for (let i = 0; i < 4; i += 1) await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); }); };

const shoe = (over = {}) => ({ pid: "p1", name: "Testbrand Runner", kind: "sneakers", category: "Footwear", tab: "review", ...over });
const shirt = () => ({ pid: "p2", name: "Plain Tee", kind: "clothing", category: "Clothing", categoryKey: "tshirts", tab: "review" });
const BOX = { state: "found", key: "k1", brand: "Testbrand", box: { thumb: "https://example.test/box.jpg", from: "brand", kind: "photo" }, choices: [] };
function onOf(over = {}) {
  const api = { boxFind: vi.fn(async () => BOX) };
  return { boxApi: api, boxOpen: vi.fn(), boxOffers: {}, generate: vi.fn(), ...over };
}

afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; for (const k of Object.keys(PASSED)) delete PASSED[k]; TESTED.clear(); });

describe("products.bf: Find box and Upload box on a row", () => {
  it("not drawn without the card's box api, nor for clothing", async () => {
    await draw(<BfBoxTools r={shoe()} a={{ generate: true }} tools on={onOf({ boxApi: null })} />);
    expect(r.toJSON()).toBeNull();
    await draw(<BfBoxTools r={shirt()} a={{ generate: true }} tools on={onOf()} />);
    expect(r.toJSON()).toBeNull();
  });

  it("drawn for a shoe: Find Box and Upload Box, both off with Not tested yet; a tap reaches no api", async () => {
    const on = onOf();
    await draw(<BfBoxTools r={shoe()} a={{ generate: true }} tools on={on} />);
    expect(text()).toContain("Find Box"); expect(text()).toContain("Upload Box"); expect(text()).toContain("Not tested yet");
    for (const a of ["findbox", "box-upload"]) { const b = act$(a)[0]; expect(b.props.disabled).toBe(true); await press(b); }
    expect(on.boxApi.boxFind).not.toHaveBeenCalled(); expect(on.generate).not.toHaveBeenCalled();
  });

  it("off while the row's photo is being made (tools strip), and while the card is busy (Approved row), even when tested", async () => {
    PASSED["box.find"] = true; PASSED["box.upload"] = true;
    await draw(<BfBoxTools r={shoe({ generating: true })} a={{ regenerate: true }} tools on={onOf()} />);
    expect(act$("findbox")[0].props.disabled).toBe(true);
    await draw(<BfBoxTools r={shoe({ tab: "approved" })} a={{}} tools={false} busy on={onOf()} />);
    expect(act$("findbox")[0].props.disabled).toBe(true);
    await draw(<BfBoxTools r={shoe({ tab: "approved" })} a={{}} tools={false} busy={false} on={onOf()} />);
    expect(act$("findbox")[0].props.disabled).toBeFalsy();
  });

  it("the auto offer is shown only for a shoe on the tools strip, and is off", async () => {
    const on = onOf({ boxOffers: { p1: { key: "k1", brand: "Testbrand", thumb: "https://example.test/t.jpg" } } });
    await draw(<BfBoxTools r={shoe()} a={{ generate: true }} tools on={on} />);
    const offer = act$("autobox")[0];
    expect(flat(offer.children)).toContain("Generate with the Testbrand box");
    expect(offer.props.disabled).toBe(true);
    await press(offer);
    expect(on.generate).not.toHaveBeenCalled();
    await draw(<BfBoxTools r={shoe({ tab: "approved" })} a={{}} tools={false} on={on} />);
    expect(act$("autobox").length).toBe(0);
  });

  it("Find box, once tested: the old call; Generate with this box needs Generate too, so no photo starts", async () => {
    PASSED["box.find"] = true; PASSED["box.use"] = true;
    const on = onOf();
    await draw(<BfBoxTools r={shoe()} a={{ generate: true }} tools on={on} />);
    await press(act$("findbox")[0]); await settle();
    expect(on.boxApi.boxFind).toHaveBeenCalledWith({ action: "find", pid: "p1" });
    const use = act$("findbox-use")[0];
    expect(flat(use.children)).toContain("Generate with This Box");
    await press(use); await settle();
    expect(on.generate).not.toHaveBeenCalled();
  });

  it("with Generate also tested, Generate with this box hands the card's own generate the row and the box key", async () => {
    PASSED["box.find"] = true; PASSED["box.use"] = true; TESTED.add("generate");
    const on = onOf();
    await draw(<BfBoxTools r={shoe()} a={{ generate: true }} tools on={on} />);
    await press(act$("findbox")[0]); await settle();
    await press(act$("findbox-use")[0]); await settle();
    expect(on.generate).toHaveBeenCalledTimes(1);
    expect(on.generate.mock.calls[0][1]).toBe(null); expect(on.generate.mock.calls[0][2]).toBe("k1");
  });

  it("an Approved row has no Generate with this box: Use This Box instead", async () => {
    PASSED["box.find"] = true;
    const on = onOf();
    await draw(<BfBoxTools r={shoe({ tab: "approved" })} a={{}} tools={false} on={on} />);
    await press(act$("findbox")[0]); await settle();
    expect(flat(act$("findbox-use")[0].children)).toContain("Use This Box");
  });
});
