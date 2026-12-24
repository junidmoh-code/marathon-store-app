// P05-layby: every button that writes is off, with "Not tested yet", until its job is in PASSED (src/next/writes.js);
// in the made-up-data build (writes mocked on) the same buttons answer.
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const parcel = (i, late) => ({ key: `qa-layby-${i}`, laybyId: `qa-layby-${i}`, invoiceNo: `L-0004${i}`, status: "inTransitToStorage", storageHub: "hub1", customerName: "Test Person", itemCount: 1, originStore: "marathon-pe", scanDeadline: late ? "2026-12-22T08:00:00Z" : "2026-12-30T08:00:00Z" });
const H = { selectedHub: "hub1", tabDefs: [["queue"], ["layby"]], nowTick: Date.parse("2026-12-23T08:00:00Z"), laybys: [], whProductsById: {} };
const E = { sub: "receiving", setSub() {}, receiving: [parcel(5, true), parcel(6)], exceptions: [parcel(5, true)], manual: "L-00045", setManual() {}, onManual() {}, tryReceive() {}, flash: null, setFlash() {}, busy: false, setScanning() {} };

function mockAll() {
  vi.doMock("../engine", () => ({ useHub: () => H, useRoot: () => ({ hub: "hub1" }) }));
  vi.doMock("../parts", () => ({ CurrentAppRow: () => null }));
  vi.doMock("../hosts/P05-layby.jsx", () => ({ useLayby: () => E, usePulls: () => null, useConcrete: () => null }));
  vi.doMock("../nav", () => ({ useNav: () => ({ stacks: {}, tab: "orders", scrollers: new Map(), push() {}, pop() {} }), useScreen: () => ({ id: 1, top: true, active: false, canBack: false }) }));
  vi.doMock("./hub", () => ({ HubLists: () => null }));
  vi.doMock("./shared", () => ({ ProductPic: () => null, useGrow: (n) => [n, null] }));
  vi.doMock("../../components/layby/QrScanner", () => ({ default: () => null }));
  vi.doMock("../../components/layby/laybyItems", () => ({ fetchLaybyItems: async () => [], fetchProductPhoto: async () => null }));
  vi.doMock("../../components/shared/PrimaryPhoto.jsx", () => ({ PrimaryPhoto: () => null }));
  vi.doMock("../../components/stock/locations", () => ({ labelFor: (x) => x }));
}
const draw = async () => { const { Layby } = await import("./P05-layby.jsx"); return renderToStaticMarkup(<Layby />); };
const tag = (html, act) => html.match(new RegExp(`<button[^>]*data-act="${act}"[^>]*>`, "g")) || [];

describe("Layby's writing buttons", () => {
  it("are off on the preview, with Not tested yet beside them, whenever their key is not passed", async () => {
    vi.resetModules(); mockAll();
    // the real switch over an empty PASSED, as on the preview before any key is passed
    vi.doMock("../writes", async () => { const real = await vi.importActual("../writes"); return { MADE_UP: false, writeSwitch: () => real.writeSwitch({}, false) }; });
    const html = await draw();
    expect(tag(html, "receive")).toHaveLength(2);
    for (const b of [...tag(html, "receive"), ...tag(html, "receive-typed"), ...tag(html, "scan")]) expect(b).toContain("disabled");
    expect(html).toContain("Not tested yet");
  });
  it("the file's PASSED holds exactly hub3Send, receive and scan", async () => {
    vi.resetModules(); mockAll();
    let seen = null;
    vi.doMock("../writes", () => ({ MADE_UP: false, writeSwitch: (p) => { seen = p; return () => false; } }));
    await import("./P05-layby.jsx");
    expect(seen).toEqual({ hub3Send: true, receive: true, scan: true });
  });
  it("answer in the made-up-data build", async () => {
    vi.resetModules(); mockAll();
    vi.doMock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
    const html = await draw();
    expect(tag(html, "receive")).toHaveLength(2);
    for (const b of [...tag(html, "receive"), ...tag(html, "receive-typed"), ...tag(html, "scan")]) expect(b).not.toContain("disabled");
    expect(html).not.toContain("Not tested yet");
  });
});
