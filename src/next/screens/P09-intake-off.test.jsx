// P09-intake: until its same-writes test and review have passed, the Introduce button is shown switched off
// with "Not tested yet", and a tap writes nothing.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { draw, fakePage } from "./P09-intake-testkit";

const D = vi.hoisted(() => ({ calls: [] }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null } }));
vi.mock("../../components/stock/useStock", () => ({ useStockCells: () => ({ "marathon-pe": { c1: { M: { qty: 2 } } } }), useStockTargets: () => ({ hub1: {} }), useEngineConfig: () => ({}) }));
vi.mock("../../utils/useNetwork", () => ({ useNetwork: () => ({ registry: undefined }) }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ isSuperAdmin: true, permRecord: {} }) }));
vi.mock("../../components/stock/introduceExistingCore", async (orig) => ({ ...(await orig()), migrateToEngine: async (...a) => { D.calls.push(a); return {}; } }));
vi.mock("../nav", () => ({ useNav: () => ({ stacks: {}, tab: "stock", scrollers: new Map(), pop() {} }), useScreen: () => ({ id: "t", canBack: false, active: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../engine", () => ({ createHost: (f) => ({ Host: () => null, use: () => f({ app: { products: [{ id: "c1", name: "Tee", productType: "clothing", sizes: ["M"] }] }, onHeld: () => {} }) }) }));

fakePage();
const { TESTED } = await import("./P09-intake-tested");
const { IntroduceProducts } = await import("./P09-intake.jsx");

describe("Introduce Products before its test", () => {
  it("is off, says so, and writes nothing", async () => {
    expect(TESTED.introduce).toBe(false);
    const S = await draw(<IntroduceProducts />);
    const b = S.find((p) => p["data-act"] === "introduce");
    expect(b.props.disabled).toBe(true);
    expect(b.props.onClick).toBeUndefined();
    expect(S.text()).toContain("Not tested yet");
    expect(D.calls).toEqual([]);
    await S.done();
  });
});
