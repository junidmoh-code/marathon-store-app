// P22-photos: a drawn screen shows "Not tested yet" BESIDE each writing button while the ONE write switch
// (src/next/writes.js, real, nothing passed) keeps it off. Photo Replacement over a made-up queue: no server, no writes.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ calls: [] }));
vi.mock("../nav", async (real) => { const nav = { tab: "products", stacks: { products: [] }, scrollers: new Map(), push() {}, pop() {} }; return { ...(await real()), useNav: () => nav, useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }; });
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp() {} }));
vi.mock("../../components/shared/PrimaryPhoto.jsx", () => ({ PrimaryPhoto: () => null }));
vi.mock("../../components/photoReplacement/PhotoReplacementScreen.engine.jsx", () => ({ UP_NEXT_PAGE: 20 }));
vi.mock("../hosts/P22-photos.jsx", () => ({
  useReplace: () => ({
    current: { id: "pr1", name: "Test Runner Grey", sizes: ["6", "7"] }, queue: [{ id: "pr1" }, { id: "pr2" }], reason: "new", canKeep: true,
    busy: null, error: null, flash: null, totalDone: 0, mineToday: 0, upNext: [],
    targetRef: { current: null }, cameraRef: { current: null }, libraryRef: { current: null },
    onKeep: () => S.calls.push("keep"), skip: () => S.calls.push("skip"), onFile: () => S.calls.push("file"),
  }),
}));

const { MADE_UP } = await import("../writes");
const { PhotoReplacement } = await import("./P22-photos-replace.jsx");

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {}, click() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) }) });
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
let r = null;
afterEach(() => { if (r) act(() => r.unmount()); r = null; S.calls.length = 0; });

describe("P22 Photo Replacement: Not tested yet beside each writing button", () => {
  it("the real switch, nothing passed: Use This One is disabled and its note is drawn right beside it", async () => {
    expect(MADE_UP).toBe(false);
    await act(async () => { r = create(<PhotoReplacement />, mock()); });
    const keep = r.root.find((n) => n.type === "button" && n.props["data-testid"] === "pr-keep");
    expect(keep.props.disabled).toBe(true);
    let el = keep; while (typeof el.parent.type !== "string") el = el.parent;   // up past <Button> to the box they share
    const box = el.parent;
    const at = box.children.indexOf(el);
    const after = box.children[at + 1];
    const next = typeof after.type === "string" ? after : after.find((n) => n.type === "span");   // <Untested> draws one span
    expect(next.props["data-untested"]).toBe("replace.keep");
    expect(flat(next)).toBe("Not tested yet");
    // Every writing button here has its own note; Skip (no write) has none.
    expect(r.root.findAll((n) => n.type === "span" && n.props["data-untested"]).map((n) => n.props["data-untested"])).toEqual(["replace.keep", "replace.photo", "replace.photo"]);
    await act(async () => { keep.props.onClick(); });
    expect(S.calls).toEqual([]);
  });
});
