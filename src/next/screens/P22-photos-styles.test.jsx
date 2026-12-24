// The Concrete House Style panel asks the plates' readiness as today's does: closed, nothing; opened, ONE concretePlates
// { action: "get" } (today's panel draws <ConcretePlates /> at its top), and nothing that writes.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ calls: [], cfg: null }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (data) => { S.calls.push([name, data]); return { data: name === "concretePlates" ? { plates: {} } : { ok: true } }; } }));
vi.mock("../../firebase", () => ({ functions: {}, database: {}, storage: {}, auth: {} }));
vi.mock("../../components/concrete/houseStyleStore", () => ({ useHouseStyle: () => ({ cfg: S.cfg, jobs: {}, error: null }), savePrompt: vi.fn(), addRefs: vi.fn(), deleteRef: vi.fn(), queueGeneration: vi.fn(), approveImage: vi.fn(), rejectImage: vi.fn() }));
vi.mock("./P22-photos-target", () => ({ enterConcrete: () => ({ busy: null, restore() {} }) }));
vi.mock("../hosts/P22-photos.jsx", () => ({ useStyles: () => null }));
vi.mock("../engine", () => ({ useRoot: () => ({ isSuperAdmin: true, products: [] }) }));
vi.mock("../nav", async (real) => { const nav = { tab: "products", stacks: { products: [] }, scrollers: new Map(), push() {}, pop() {} }; return { ...(await real()), useNav: () => nav, useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }; });
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp() {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: () => ({ props: {}, focus() {}, blur() {}, node: null }) }));

const { HouseStylePanel, Slot } = await import("./P22-photos-styles.jsx");

let r = null;
const settle = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); }); };
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; S.calls = []; S.cfg = null; });

describe("Concrete House Style panel: the plates' readiness", () => {
  it("closed: asks nothing; opened: one concretePlates get, nothing else", async () => {
    await act(async () => { r = create(<HouseStylePanel products={[]} />, { createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, focus() {}, blur() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) }) }); });
    await settle();
    expect(S.calls).toEqual([]);
    const open = r.root.find((x) => typeof x.type === "string" && x.props["data-act"] === "open-house-style");
    await act(async () => { open.props.onClick(); });
    await settle();
    expect(S.calls).toEqual([["concretePlates", { action: "get" }]]);
  });
});

describe("House Styles reference photos", () => {
  it("are shown whole inside their 3:4 box (contain, never cut by the frame), and drawing them asks nothing", async () => {
    const slot = { refs: [{ id: "r1", url: "https://example.test/wide.jpg" }, { id: "r2", url: "https://example.test/tall.jpg" }], note: "" };
    await act(async () => { r = create(<Slot house="marathon" group="clothing" slot={slot} busy={false} setBusy={() => {}} onChanged={() => {}} onMakePlate={() => {}} />, { createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, focus() {}, blur() {} }) }); });
    await settle();
    const imgs = r.root.findAll((x) => x.type === "img" && x.props["data-ref-photo"] !== undefined);
    expect(imgs.map((i) => i.props.src)).toEqual(slot.refs.map((x) => x.url));
    for (const i of imgs) expect(i.props.style).toMatchObject({ width: "100%", height: "100%", objectFit: "contain" });
    expect(S.calls).toEqual([]);
  });

  it("the open Concrete House Style panel's reference thumbnails are shown whole too", async () => {
    S.cfg = { refs: { a: { url: "https://example.test/c1.jpg", addedAt: 2 }, b: { url: "https://example.test/c2.jpg", addedAt: 1 } } };
    await act(async () => { r = create(<HouseStylePanel products={[]} />, { createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, focus() {}, blur() {} }) }); });
    await settle();
    const open = r.root.find((x) => typeof x.type === "string" && x.props["data-act"] === "open-house-style");
    await act(async () => { open.props.onClick(); });
    await settle();
    const imgs = r.root.findAll((x) => x.type === "img" && x.props["data-ref-photo"] !== undefined);
    expect(imgs.map((i) => i.props.src)).toEqual(["https://example.test/c1.jpg", "https://example.test/c2.jpg"]);
    for (const i of imgs) expect(i.props.style).toMatchObject({ width: "100%", height: "100%", objectFit: "contain" });
  });
});
