// P13-cleanup Hub Clean-up (stock.cleanup) OPENS with every write off: the host gives the engine a scanner that hears
// nothing while "scanner" is off, the screen draws the hub choice (not a "Not Tested Yet" page), and opening it,
// choosing a hub and looking at Register and Leftovers call no write. Made-up data only. The engine is the real lifted
// one (HubCleanup.engine.jsx); every store it reads or writes is a stand-in that records each call.
// No browser here (the repo has no jsdom): react-test-renderer, as P10-moves.test.jsx, with the kit drawn plainly.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ on: new Set(), scannerArg: "unset", memo: "", app: null }));

// THE ONE WRITE SWITCH, with S.on listing the keys that are on (none, unless a test says so).
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => (job) => S.on.has(job) }));
// A plain host store in place of the app's engine.jsx (which carries every other screen's engine).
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
vi.mock("../nav", () => ({ useScreen: () => ({ active: true, id: 1 }), useNav: () => ({}) }));
vi.mock("./lead-exits", () => ({ CART_FIRST: "Finish the cart first.", useLeave: () => ({ held: false, leave: vi.fn() }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../parts", async () => { const h = (await import("react")).createElement; return { Field: ({ value, disabled }) => h("input", { value: value ?? "", disabled, readOnly: true }) }; });
vi.mock("../kit", async () => {
  const h = (await import("react")).createElement;
  const Row = ({ icon, title, sub, value, chevron, button, onClick, right, disabled, ...p }) =>
    (onClick || button ? h("button", { type: "button", onClick, disabled, ...p }, title, sub, value, right) : h("div", p, title, sub, value, right));
  return {
    Page: ({ title, under, context, children }) => h("div", null, title, context, under, children),
    Group: ({ header, footer, children }) => h("div", null, header, children, footer),
    Row, NavRow: ({ to, title }) => h("button", { type: "button", "data-to": to }, title || to),
    Button: ({ children, busy, kind, ...p }) => h("button", { type: "button", ...p }, children),
    Cover: ({ open, children }) => (open ? h("div", null, children) : null),
    Icon: () => null, Search: () => h("input"), SkeletonRows: () => h("div", { "aria-label": "Loading" }),
    Segmented: ({ options, onChange, label }) => h("div", { "aria-label": label }, options.map(([v, t]) => h("button", { type: "button", key: v, "data-tab": v, onClick: () => onChange(v) }, t))),
    State: ({ title, text }) => h("div", null, title, text), Stepper: () => null, ToastView: () => null, Warn: ({ text }) => h("span", null, text),
  };
});
vi.mock("../../components/stock/CameraScanner.jsx", () => ({ default: () => null }));
vi.mock("../../components/stock/TongueLabelReader.jsx", () => ({ TongueLabelReader: () => null }));
vi.mock("../../components/shared/IdentityLine.engine.jsx", () => ({ copyText: vi.fn() }));
vi.mock("../../update/updateChecker", () => ({ setUpdateBusy: vi.fn() }));

// The stores. READS answer with made-up data; WRITES are listed so the test can say none was called.
const WRITES = {
  hubCleanupStore: ["registerDisplayUnit", "addExtraDisplayUnit", "recordUnresolvedScan", "addLabelAlias", "recordLabelCodes", "recordColourwayAnswer", "deactivateProduct", "reactivateProduct"],
  hubCountStore: ["openOrResumeSession", "publishSessionTotal", "confirmCell", "adjustCell", "flagCell"],
  labelIdentityStore: ["noteRegistered", "invalidateIdentity"],
};
vi.mock("../../components/stock/hubCleanupStore", () => ({
  loadRegister: vi.fn(async () => ({})), loadUnresolved: vi.fn(async () => ({})), lookupBarcode: vi.fn(async () => null),
  loadAllStock: vi.fn(async (ids) => Object.fromEntries((ids || []).map((id) => [id, {}]))), loadDuplicateCandidates: vi.fn(async () => ({})),
  fetchProductFollowingMerge: vi.fn(async () => null), lookupStyleClaim: vi.fn(async () => null), matchLabelAlias: vi.fn(async () => null),
  lookupCodeAlias: vi.fn(async () => null), resolveAnyCodes: vi.fn(async () => ({ owners: [] })), unresolvedScanKey: (c) => String(c),
  fetchColourwayAnswers: vi.fn(async () => []),
  registerDisplayUnit: vi.fn(), addExtraDisplayUnit: vi.fn(), recordUnresolvedScan: vi.fn(), addLabelAlias: vi.fn(), recordLabelCodes: vi.fn(),
  recordColourwayAnswer: vi.fn(), deactivateProduct: vi.fn(), reactivateProduct: vi.fn(),
}));
vi.mock("../../components/stock/hubCountStore", () => ({
  loadHubStock: vi.fn(async () => ({ "made-up-1": { "8": { qty: 2 } } })), loadCounted: vi.fn(async () => ({})),
  useLocationRegistryOnce: () => ({}),
  rememberHub: vi.fn((h) => { S.memo = h || ""; }), rememberedHub: vi.fn(() => S.memo),
  openOrResumeSession: vi.fn(), publishSessionTotal: vi.fn(), confirmCell: vi.fn(), adjustCell: vi.fn(), flagCell: vi.fn(),
}));
vi.mock("../../utils/labelIdentityStore", () => ({
  useLabelIdentity: () => ({ map: {}, ready: true, refreshing: false }), noteRegistered: vi.fn(), invalidateIdentity: vi.fn(),
}));
vi.mock("../../components/stock/offShelf", () => ({ loadOffShelfSources: vi.fn(async () => ({})), offShelfForCell: () => ({ total: 0, parts: [] }), expectedOnShelf: () => 0 }));
vi.mock("../../components/stock/displaySlots", () => ({ loadDisplaySlots: vi.fn(async () => ({})) }));
// Today's hardware scanner: it must never be installed while "scanner" is off.
vi.mock("../../components/stock/barcodeListener", () => ({ installBarcodeListener: vi.fn(() => () => {}), subscribeBarcode: vi.fn(() => () => {}) }));
// The host's other engines (Possible Duplicates, Duplicate Records): not on this screen.
vi.mock("../../components/stock/DuplicatesReview.engine.jsx", () => ({ useDuplicatesReviewEngine: () => ({}) }));
vi.mock("../../components/stock/DuplicatesTab.engine.jsx", () => ({ useDuplicatesTabEngine: () => ({}) }));
vi.mock("../../components/stock/useStock", () => ({ useLocations: () => ({}) }));
// The real lifted engine, with its second argument noted.
vi.mock("../../components/stock/HubCleanup.engine.jsx", async (orig) => {
  const real = await orig();
  return { ...real, useHubCleanupEngine: (props, scanner) => { S.scannerArg = scanner; return real.useHubCleanupEngine(props, scanner); } };
});

const { HubCleanupScreen } = await import("./P13-cleanup-hub.jsx");
const { CleanupHost, scannerFor } = await import("../hosts/P13-cleanup.jsx");
const cleanupStore = await import("../../components/stock/hubCleanupStore");
const countStore = await import("../../components/stock/hubCountStore");
const identityStore = await import("../../utils/labelIdentityStore");
const scanner = await import("../../components/stock/barcodeListener");
const { countsAllCategories } = await import("../../components/stock/hubCountCore");

const flush = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); }); };
const text = (r) => JSON.stringify(r.toJSON());
const writeCalls = () => [
  ...WRITES.hubCleanupStore.map((n) => [n, cleanupStore[n].mock.calls.length]),
  ...WRITES.hubCountStore.map((n) => [n, countStore[n].mock.calls.length]),
  ...WRITES.labelIdentityStore.map((n) => [n, identityStore[n].mock.calls.length]),
].filter(([, n]) => n > 0);
async function open() {
  let r;
  await act(async () => {
    r = create(<><CleanupHost app={S.app} onExit={() => {}} onHeld={() => {}} /><HubCleanupScreen /></>);
  });
  await flush();
  return r;
}

beforeEach(() => {
  S.on = new Set(); S.scannerArg = "unset"; S.memo = "";
  S.app = { products: [{ id: "made-up-1", name: "Made-Up Runner", sizes: ["8", "9"], category: "sneakers" }], stockRole: null, authUser: { email: "made-up@example.test" }, permRecord: {} };
  vi.clearAllMocks();
});
afterEach(() => { vi.clearAllMocks(); });

describe("Hub Clean-up opens, with every write off", () => {
  it("with scanner off, the engine is given the scanner that hears nothing, and today's scanner is never installed", async () => {
    const r = await open();
    expect(S.scannerArg).not.toBe("unset");
    expect(S.scannerArg).toBe(scannerFor());
    const { installBarcodeListener, subscribeBarcode } = S.scannerArg;
    expect(typeof installBarcodeListener()).toBe("function");
    const heard = vi.fn();
    expect(typeof subscribeBarcode(heard)).toBe("function");
    expect(heard).not.toHaveBeenCalled();
    expect(scanner.installBarcodeListener).not.toHaveBeenCalled();
    expect(scanner.subscribeBarcode).not.toHaveBeenCalled();
    act(() => r.unmount());
  });
  it("with scanner on but link off, a scan still reaches nothing (its write is a link write)", async () => {
    S.on = new Set(["scanner", "countSession"]);
    expect(scannerFor()).not.toBeUndefined();
    const r = await open();
    expect(S.scannerArg).toBe(scannerFor());
    expect(scanner.installBarcodeListener).not.toHaveBeenCalled();
    expect(scanner.subscribeBarcode).not.toHaveBeenCalled();
    act(() => r.unmount());
  });
  it("with scanner and link on, nothing is given: the engine keeps today's scanner", async () => {
    S.on = new Set(["scanner", "link"]);
    expect(scannerFor()).toBeUndefined();
    const r = await open();
    expect(S.scannerArg).toBeUndefined();
    expect(scanner.installBarcodeListener).toHaveBeenCalled();
    expect(scanner.subscribeBarcode).toHaveBeenCalled();
    act(() => r.unmount());
  });
  it("draws the hub choice, not the Not Tested Yet page", async () => {
    const r = await open();
    const t = text(r);
    expect(t).not.toContain("Not Tested Yet");
    expect(t).not.toContain("Open in the Current App");
    const hubs = r.root.findAll((n) => n.type === "button" && n.props["data-act"] === "hub");
    expect(hubs.length).toBeGreaterThan(0);
    // a hub that sends you straight to Count stays off while countSession is off
    for (const b of hubs) if (b.props.value === "Not tested yet") expect(b.props.disabled).toBe(true);
    act(() => r.unmount());
  });
  it("opening, choosing a hub, Register and Leftovers call no write; Count stays shut", async () => {
    const r = await open();
    expect(writeCalls()).toEqual([]);
    const hub = r.root.findAll((n) => n.type === "button" && n.props["data-act"] === "hub" && !n.props.disabled)[0];
    expect(hub).toBeTruthy();
    await act(async () => { hub.props.onClick(); });
    await flush();
    // choosing a hub notes it on this device only (sessionStorage), and reads
    expect(countStore.rememberHub).toHaveBeenCalled();
    expect(countStore.loadHubStock).toHaveBeenCalled();
    expect(cleanupStore.loadRegister).toHaveBeenCalled();
    expect(text(r)).toContain("Scanner: not tested yet");
    // the Count tab does not open (it would open a count session)
    const tab = (v) => r.root.find((n) => n.type === "button" && n.props["data-tab"] === v);
    await act(async () => { tab("count").props.onClick(); });
    await flush();
    expect(text(r)).not.toContain("size cells");
    // Leftovers reads every location (loadAllStock), and writes nothing
    await act(async () => { tab("leftovers").props.onClick(); });
    await flush();
    expect(cleanupStore.loadAllStock).toHaveBeenCalled();
    // the shop-barcode camera stays off while link is off
    await act(async () => { tab("register").props.onClick(); });
    await flush();
    const scan = r.root.find((n) => n.type === "button" && n.props["data-act"] === "scan");
    expect(scan.props.disabled).toBe(true);
    expect(writeCalls()).toEqual([]);
    act(() => r.unmount());
  });
  it("a remembered hub that counts everything is forgotten first, so no count session opens", async () => {
    const all = ["hub3", "hub_3", "h3"].find((h) => countsAllCategories(h));
    expect(all, "an all-category count hub").toBeTruthy();
    S.memo = all;
    const r = await open();
    expect(S.memo).toBe("");
    expect(r.root.findAll((n) => n.type === "button" && n.props["data-act"] === "hub").length).toBeGreaterThan(0);
    expect(countStore.openOrResumeSession).not.toHaveBeenCalled();
    expect(writeCalls()).toEqual([]);
    act(() => r.unmount());
  });
});
