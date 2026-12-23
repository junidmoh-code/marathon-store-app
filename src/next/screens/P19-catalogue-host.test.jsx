// P19-catalogue host: the one admin host draws its engines without looping, even though every engine returns a
// NEW object on every draw (as the real ones do), and it holds the tab only while an engine is busy.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ calls: [], issues: [], adminCalls: 0, detailCalls: 0, adminBusy: false, nav: null, log: [], detailArgs: null }));
vi.mock("../nav", () => ({ useNav: () => m.nav }));
vi.mock("../../firebase", () => ({ functions: { fake: true } }));
vi.mock("firebase/functions", () => ({ httpsCallable: (f, name, opts) => async (data) => { m.calls.push({ name, opts, data }); return { data: { issues: m.issues } }; } }));
// The real outbox start is a spy; the admin stand-in starts it as engine/admin.jsx does (lift-L: the second
// argument's startProductOutbox, by default the real one, called once on mount).
vi.mock("../../createProduct/outboxBrowser", () => ({ startProductOutbox: vi.fn() }));
vi.mock("../../engine/admin", async () => {
  const { useEffect } = await import("react");
  const real = (await import("../../createProduct/outboxBrowser")).startProductOutbox;
  return { useAdminEngine: (args, { startProductOutbox = real } = {}) => {
    m.adminCalls += 1; useEffect(() => { startProductOutbox(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
    return { addFormBusy: m.adminBusy, saving: false, insightsLog: m.log, receivePrefill: null, setReceivePrefill() {} };
  } };
});
vi.mock("../../engine/productDetail", () => ({ useProductDetailEngine: (args) => { m.detailCalls += 1; m.detailArgs = args; return { product: args.product, recvBusy: false }; } }));
vi.mock("../../engine/names", () => ({ useNameReviewEngine: () => ({ pending: [] }) }));
vi.mock("../../components/admin/duplicateGate", () => ({ prefillIsFresh: () => false }));
vi.mock("../../utils/serverTime", async (orig) => ({ ...(await orig()), serverNowMs: () => 0 }));

import fs from "node:fs";
const { AdminHost, useAdmin, useProductDetail, useSaveIssues } = await import("../hosts/P19-catalogue.jsx");

const app = { products: [{ id: "p1", name: "Test Runner One" }], orders: [] };
let r = null, seen = null;
function Reader() { const A = useAdmin(), D = useProductDetail(); seen = { A, D }; return null; }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.calls = []; m.issues = []; m.adminCalls = 0; m.detailCalls = 0; m.adminBusy = false; seen = null;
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

describe("the product outbox", () => {
  it("opening Products does not start sending this device's unsent products while its write is off", async () => {
    const { startProductOutbox } = await import("../../createProduct/outboxBrowser");
    startProductOutbox.mockClear();
    await act(async () => { r = create(<AdminHost app={app} onExit={() => {}} onHeld={() => {}} />); });
    expect(m.adminCalls).toBeGreaterThan(0);
    expect(startProductOutbox).not.toHaveBeenCalled();
  });
});

describe("Needs a Person (productSaveIssues)", () => {
  it("is read once while the list is open, as today's list reads it on opening, and every screen gets the rows", async () => {
    m.nav = { tab: "products", stacks: { products: [{ key: "products.list", params: {} }] }, pop: vi.fn() };
    m.issues = [{ productId: "p9", name: "Test Trainer Nine", sku: "TT-9", savedAt: 0, missing: ["photo"] }];
    let a = null, b = null;
    function ListReader() { a = useSaveIssues(); return null; }
    function OtherReader() { b = useSaveIssues(); return null; }
    await act(async () => { r = create(<><AdminHost app={app} onExit={() => {}} onHeld={() => {}} /><ListReader /><OtherReader /></>); });
    expect(m.calls).toEqual([{ name: "productSaveIssues", opts: { timeout: 20000 }, data: {} }]);
    expect(a).toEqual(m.issues); expect(b).toBe(a);
    await act(async () => { r.update(<><AdminHost app={app} onExit={() => {}} onHeld={() => {}} /><ListReader /><OtherReader /></>); });
    expect(m.calls).toHaveLength(1);
  });
  it("the read is a word-for-word copy of SaveIssuesList.jsx", () => {
    const mine = fs.readFileSync(new URL("../hosts/P19-catalogue.jsx", import.meta.url), "utf8");
    const old = fs.readFileSync(new URL("../../createProduct/SaveIssuesList.jsx", import.meta.url), "utf8");
    const from = mine.indexOf("  const [issues, setIssues] = useState([]);"), to = mine.indexOf("  }, []);\n", from) + "  }, []);\n".length;
    expect(from).toBeGreaterThan(0);
    const copy = mine.slice(from, to);
    expect(copy.split("\n").length).toBeGreaterThan(14);
    expect(old).toContain(copy);
    expect(old).toContain("const REFRESH_MS = 10 * 60 * 1000;"); expect(mine).toContain("const REFRESH_MS = 10 * 60 * 1000;");
  });
});
