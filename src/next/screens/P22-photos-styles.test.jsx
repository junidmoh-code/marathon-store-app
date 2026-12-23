// The Concrete House Style panel asks the plates' readiness as today's does: closed, nothing; opened, ONE concretePlates
// { action: "get" } (today's panel draws <ConcretePlates /> at its top), and nothing that writes.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ calls: [] }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (data) => { S.calls.push([name, data]); return { data: name === "concretePlates" ? { plates: {} } : { ok: true } }; } }));
vi.mock("../../firebase", () => ({ functions: {}, database: {}, storage: {}, auth: {} }));
vi.mock("../../components/concrete/houseStyleStore", () => ({ useHouseStyle: () => ({ cfg: null, jobs: {}, error: null }), savePrompt: vi.fn(), addRefs: vi.fn(), deleteRef: vi.fn(), queueGeneration: vi.fn(), approveImage: vi.fn(), rejectImage: vi.fn() }));
vi.mock("./P22-photos-target", () => ({ enterConcrete: () => ({ busy: null, restore() {} }) }));
vi.mock("../hosts/P22-photos.jsx", () => ({ useStyles: () => null }));
vi.mock("../engine", () => ({ useRoot: () => ({ isSuperAdmin: true, products: [] }) }));
vi.mock("../nav", async (real) => { const nav = { tab: "products", stacks: { products: [] }, scrollers: new Map(), push() {}, pop() {} }; return { ...(await real()), useNav: () => nav, useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }; });
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp() {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: () => ({ props: {}, focus() {}, blur() {}, node: null }) }));

const { HouseStylePanel } = await import("./P22-photos-styles.jsx");

let r = null;
const settle = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); }); };
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; S.calls = []; });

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
