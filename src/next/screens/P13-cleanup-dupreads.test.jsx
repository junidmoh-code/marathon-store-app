// P13-cleanup Possible Duplicates (stock.duplicates.review) OPENS with only today's reads. Today's list
// (DuplicatesReview.jsx, the Duplicates card) reads config/duplicates/ready, config/duplicates/stats and narrow
// stock/{loc}/{pid} for the groups on screen: never the productIdentity callable, never a whole stock/{loc}
// (stock/studio is the first of those). The cloud job (S145A) saw both because it reached the list THROUGH the
// Duplicates tab (stock.duplicates): RecordsHost runs today's DuplicatesTab engine word for word, and that engine
// calls useLabelIdentity (productIdentity) and loadAllStock (every whole stock/{loc}) the moment it starts, as
// today's Duplicates tab does. This test proves the split: the list's own host and screen make neither read; the
// Duplicates tab's host makes both. Made-up data only. No browser (react-test-renderer), as P13-cleanup-hub.open.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ app: null }));
const ID = vi.hoisted(() => ({ map: {}, ready: true, refreshing: false }));

vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => () => false }));
vi.mock("../engine", async () => {
  const { useEffect, useSyncExternalStore } = await import("react");
  return {
    createHost: (useEngine) => {
      let v = null; const subs = new Set();
      return {
        Host: (props) => { const x = useEngine(props); useEffect(() => { v = x; subs.forEach((f) => f()); }); return null; },
        use: () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => v),
      };
    },
    useRoot: () => S.app, useShop: () => null, shopNow: () => null,
  };
});
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp: vi.fn() }));
vi.mock("../nav", () => ({ useScreen: () => ({ active: true, id: 1 }), useNav: () => ({ push: vi.fn() }) }));
vi.mock("./lead-exits", () => ({ CART_FIRST: "Finish the cart first.", useLeave: () => ({ held: false, leave: vi.fn() }) }));
vi.mock("./shared", () => ({ ProductPic: () => null, Photos: () => null }));
vi.mock("../parts", () => ({ CurrentAppRow: () => null }));
vi.mock("../kit", async () => {
  const h = (await import("react")).createElement;
  return {
    Page: ({ title, context, children }) => h("div", null, title, context, children),
    Group: ({ header, footer, children }) => h("div", null, header, children, footer),
    NavRow: ({ to, title }) => h("button", { type: "button", "data-to": to }, title || to),
    Button: ({ children, busy, kind, ...p }) => h("button", { type: "button", ...p }, children),
    Alert: () => null, Photo: () => null, SkeletonRows: () => h("div", { "aria-label": "Loading" }),
    State: ({ title, text }) => h("div", null, title, text), Warn: ({ text }) => h("span", null, text),
  };
});
vi.mock("../../components/shared/IdentityLine.engine.jsx", () => ({ copyText: vi.fn() }));

// The reads, each a stand-in that records its call.
vi.mock("../../utils/labelIdentityStore", () => ({ useLabelIdentity: vi.fn(() => ID) }));
vi.mock("../../components/stock/hubCleanupStore", () => ({ loadAllStock: vi.fn(async (ids) => Object.fromEntries((ids || []).map((id) => [id, {}]))) }));
vi.mock("../../components/stock/duplicateSales", () => ({ loadSalesByPid: vi.fn(async () => ({})), SINCE_LABEL: "since" }));
vi.mock("../../components/stock/duplicatesReviewStore", () => ({
  loadReady: vi.fn(async () => null), loadStats: vi.fn(async () => null), loadStockForPid: vi.fn(async () => ({})),
  clearStockCache: vi.fn(), resolveGroup: vi.fn(), loadMergedFlags: vi.fn(async () => new Set()),
}));
const REGISTRY = vi.hoisted(() => Object.freeze({}));   // stable, as the live registry is between changes
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => REGISTRY }));
vi.mock("../../components/stock/ProductActions.jsx", () => ({ useCanRetireProducts: () => true }));
// Hub Clean-up's engine: not on these screens.
vi.mock("../../components/stock/HubCleanup.engine.jsx", () => ({ useHubCleanupEngine: () => ({}) }));

const { DuplicatesReviewScreen } = await import("./P13-cleanup-duplicates.jsx");
const { ReviewHost, RecordsHost } = await import("../hosts/P13-cleanup.jsx");
const identity = await import("../../utils/labelIdentityStore");
const cleanupStore = await import("../../components/stock/hubCleanupStore");
const reviewStore = await import("../../components/stock/duplicatesReviewStore");

const flush = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); }); };
async function mount(el) { let r; await act(async () => { r = create(el); }); await flush(); return r; }
const wholeStockReads = () => cleanupStore.loadAllStock.mock.calls.flatMap(([ids]) => (ids || []).map((id) => `stock/${id}`));

beforeEach(() => {
  S.app = { products: [{ id: "made-up-1", name: "Made-Up Runner" }, { id: "made-up-2", name: "Made-Up Runner Two" }], stockRole: "admin" };
  vi.clearAllMocks();
});
afterEach(() => { vi.clearAllMocks(); });

describe("opening Possible Duplicates makes only today's reads", () => {
  it("its own host and screen never call productIdentity and never read a whole stock/{loc} (stock/studio)", async () => {
    const r = await mount(<><ReviewHost app={S.app} onHeld={() => {}} /><DuplicatesReviewScreen /></>);
    // today's reads happened
    expect(reviewStore.loadReady).toHaveBeenCalled();
    expect(reviewStore.loadStats).toHaveBeenCalled();
    expect(JSON.stringify(r.toJSON())).toContain("No Possible Duplicates Right Now");
    // and nothing else
    expect(identity.useLabelIdentity).not.toHaveBeenCalled();
    expect(cleanupStore.loadAllStock).not.toHaveBeenCalled();
    expect(wholeStockReads()).not.toContain("stock/studio");
    act(() => r.unmount());
  });
  it("control: the Duplicates tab's host (stock.duplicates, today's DuplicatesTab engine) is what makes both reads", async () => {
    const r = await mount(<RecordsHost app={S.app} onHeld={() => {}} />);
    expect(identity.useLabelIdentity).toHaveBeenCalled();
    expect(cleanupStore.loadAllStock).toHaveBeenCalled();
    expect(wholeStockReads()).toContain("stock/studio");
    act(() => r.unmount());
  });
});
