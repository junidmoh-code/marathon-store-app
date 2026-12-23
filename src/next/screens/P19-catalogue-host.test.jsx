// P19-catalogue host: the one admin host draws its engines without looping, even though every engine returns a
// NEW object on every draw (as the real ones do), and it holds the tab only while an engine is busy.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ adminCalls: 0, detailCalls: 0, adminBusy: false, nav: null, log: [], detailArgs: null }));
vi.mock("../nav", () => ({ useNav: () => m.nav }));
vi.mock("../../engine/admin", () => ({ useAdminEngine: () => { m.adminCalls += 1; return { addFormBusy: m.adminBusy, saving: false, insightsLog: m.log, receivePrefill: null, setReceivePrefill() {} }; } }));
vi.mock("../../engine/productDetail", () => ({ useProductDetailEngine: (args) => { m.detailCalls += 1; m.detailArgs = args; return { product: args.product, recvBusy: false }; } }));
vi.mock("../../engine/names", () => ({ useNameReviewEngine: () => ({ pending: [] }) }));
vi.mock("../../components/admin/duplicateGate", () => ({ prefillIsFresh: () => false }));
vi.mock("../../utils/serverTime", async (orig) => ({ ...(await orig()), serverNowMs: () => 0 }));

const { AdminHost, useAdmin, useProductDetail } = await import("../hosts/P19-catalogue.jsx");

const app = { products: [{ id: "p1", name: "Test Runner One" }], orders: [] };
let r = null, seen = null;
function Reader() { const A = useAdmin(), D = useProductDetail(); seen = { A, D }; return null; }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.adminCalls = 0; m.detailCalls = 0; m.adminBusy = false; seen = null;
  m.nav = { tab: "products", stacks: { products: [{ key: "products.list", params: {} }, { key: "products.detail", params: { productId: "p1" } }] }, pop: vi.fn() };
});
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; });

describe("AdminHost", () => {
  it("draws the admin and the detail engine a few times, not in a loop, and screens read both", async () => {
    const onHeld = vi.fn();
    await act(async () => { r = create(<><AdminHost app={app} onExit={() => {}} onHeld={onHeld} /><Reader /></>); });
    expect(m.adminCalls).toBeLessThan(6); expect(m.detailCalls).toBeLessThan(10);
    expect(seen.A).toBeTruthy(); expect(seen.D.product.id).toBe("p1");
    expect(onHeld).toHaveBeenLastCalledWith(false);
  });
  it("the activity line's sales: the admin engine's all-time log (useInsightsWindow, not the provider) reaches the product's engine", async () => {
    m.log = [{ action: "collected", productId: "p1", timestamp: "2026-12-22T10:00:00Z" }];
    await act(async () => { r = create(<AdminHost app={app} onExit={() => {}} onHeld={() => {}} />); });
    expect(m.detailArgs.insightsLog).toBe(m.log);
    expect(m.detailArgs.allProducts).toBe(app.products);
    m.log = [];
  });
  it("holds the tab while P20's add form is busy", async () => {
    m.adminBusy = true; const onHeld = vi.fn();
    await act(async () => { r = create(<AdminHost app={app} onExit={() => {}} onHeld={onHeld} />); });
    expect(onHeld).toHaveBeenLastCalledWith(true);
    expect(m.adminCalls).toBeLessThan(6);
  });
});
