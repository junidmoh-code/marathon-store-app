// P15-health: the screens draw what the reads hold, for the right people, and send the guarded parts to the current app.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ health: null, attention: null, root: null, pushed: [], old: [] }));
vi.mock("../hosts/P15-health.jsx", () => ({ useHealth: () => S.health, useAttention: () => S.attention }));
vi.mock("../engine", () => ({ useRoot: () => S.root }));
vi.mock("../nav", () => ({
  useNav: () => ({ tab: "stock", stacks: { stock: [] }, scrollers: new Map(), push: (k, p) => S.pushed.push([k, p]), pop() {} }),
  useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }),
}));
vi.mock("./shared", () => ({ ProductPic: () => null, useGrow: (n) => [n, null], clock: (iso) => String(iso).slice(11, 16) }));
vi.mock("../registry", async (orig) => { const m = await orig(); return { ...m, openOldApp: (k) => S.old.push(k) }; });
vi.mock("../../components/stock/AttentionView.engine.jsx", () => ({ useAddToListEngine: ({ productId, lists }) => {
  const holding = new Set(lists.filter((l) => l.productIds.includes(productId)).map((l) => l.id)); return { holding, inAny: holding.size > 0, busy: false, error: null, toggle: (id) => S.pushed.push(["toggle", id, productId]) }; } }));

const { Health, HealthDetail, Decisions, CHECKS } = await import("./P15-health.jsx");
const { Attention } = await import("./P15-health-attention.jsx");
const pkg = (await import("../packages/P15-health.js")).default;
const { SCREENS } = await import("../registry");
for (const [k, x] of Object.entries(pkg.more)) SCREENS[k] = SCREENS[k] || x;   // as packages.js does in the app

const rows = (n, f) => ({ count: n, items: Array.from({ length: Math.min(n, 3) }, (_, i) => ({ pid: `p${i}`, loc: "hub2", size: "M", ...f(i) })) });
const exceptions = {
  stats: { managedCells: 400 }, belowTarget: rows(40, () => ({})), shortNotRequested: rows(2, () => ({ have: 0, keep: 2, hub: "hub2", hubHas: 3, upstream: "central", upHas: 9, reason: "cooldown" })),
  missingSizes: rows(5, () => ({ wanted: 3 })), recountNeeded: rows(1, () => ({ source: "hub2", showing: 2, rejections: 3 })), noTarget: { count: 17, items: [] },
  failedRefills: rows(2, () => ({ dest: "trophy", orderId: "R100" })), excess: { count: 64 }, stuckRefills: { count: 0 },
};
const health = (over = {}) => ({
  exceptions, runs: [{ id: "r1", startedAt: "2026-12-23T08:00:00Z", finishedAt: "2026-12-23T08:01:00Z", counts: { intents: 4, shadow: 1, closes: 2 } }],
  config: { enabled: true, mode: { hub2: "live", "marathon-pe": "shadow" } }, retry: { hub2: { p1: { M: { retryCount: 2, nextRetryAt: "2026-12-23T12:00:00Z", source: "central" } } } },
  stranded: { settled: true, error: false, value: { refusals: [{ productId: "p1", lineId: "l1", size: "8", qty: 1, dest: "hub1", why: "no product" }], failures: [], pending: [] } },
  writeoffs: { settled: true, error: false, value: {} }, digest: { settled: true, error: false, value: null }, owner: false, ...over,
});
const root = (over = {}) => ({ products: [{ id: "p0", name: "Shoe Zero" }, { id: "p1", name: "Shoe One", brand: "Velo", productType: "clothing" }], stockRole: "warehouse", isSuperAdmin: false,
  access: { canOpen: (k) => k !== "stock.excess" && k !== "stock.restock" }, ...over });
const text = (r) => JSON.stringify(r.toJSON());
const btns = (r, act) => r.root.findAll((x) => x.type === "button" && x.props["data-act"] === act).length;
const hb = (r, k, v) => r.root.findAll((x) => x.type === "button" && x.props[k] === v)[0];
const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0 }) });
async function draw(el) { let r; await act(async () => { r = create(el, mock()); }); return r; }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", { innerWidth: 390, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) });
  S.pushed = []; S.old = []; S.health = health(); S.root = root(); S.attention = null;
});
afterEach(() => vi.unstubAllGlobals());

describe("package", () => {
  it("draws its four screens, adds the two new keys with the health card, and reads through two hosts", () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["stock.attention", "stock.decisions", "stock.health", "stock.health.detail"]);
    expect(pkg.more["stock.health.detail"].card).toBe("health"); expect(pkg.more["stock.decisions"].card).toBe("health");
    expect(pkg.hosts[0].for.test("stock.health.detail")).toBe(true); expect(pkg.hosts[0].for.test("stock.decisions")).toBe(true); expect(pkg.hosts[0].for.test("stock.attention")).toBe(false);
    expect(pkg.hosts[1].for.test("stock.attention")).toBe(true);
  });
});

describe("Inventory Health", () => {
  it("shows the scan's own counts and every location's mode", async () => {
    const r = await draw(<Health />); const t = text(r);
    for (const w of ["Short but Not Requested", "Missing Sizes", "Decision Queue", "Live", "Shadow", "400 managed sizes, 40 below target", "Waiting for Central", "Negative Inventory"]) expect(t).toContain(w);
    expect(t).toContain("\"17\"");
    expect(t).not.toContain("Written Off After Refusal");   // owner only
  });
  it("the owner also sees the write-offs", async () => {
    S.health = health({ owner: true }); S.root = root({ isSuperAdmin: true, stockRole: "admin" });
    expect(text(await draw(<Health />))).toContain("Written Off After Refusal");
  });
  it("Waiting for Central opens the current app for a person who cannot open Restock", async () => {
    const r = await draw(<Health />);
    await act(async () => { hb(r, "data-act", "old-central").props.onClick(); });
    expect(S.old).toEqual(["stock.health"]);
  });
  it("and Restock for a person who can", async () => {
    S.root = root({ access: { canOpen: () => true } });
    const r = await draw(<Health />);
    await act(async () => { hb(r, "data-to", "stock.restock").props.onClick(); });
    expect(S.pushed[0][0]).toBe("stock.restock");
  });
  it("loads quietly before the reads answer", async () => { S.health = null; expect(text(await draw(<Health />))).toContain("Loading"); });
});

describe("one check", () => {
  it("draws every check without failing", async () => {
    for (const check of Object.keys(CHECKS)) { S.health = health({ owner: true }); S.root = root({ isSuperAdmin: true }); const t = text(await draw(<HealthDetail check={check} />)); expect(t, check).toContain(CHECKS[check].title); }
  });
  it("lines are the scan's values in words", async () => {
    const t = text(await draw(<HealthDetail check="missingSizes" />));
    expect(t).toContain("Size M: need 3 at Hub 2"); expect(t).toContain("Shoe Zero");
  });
  it("the retry queue reads the retry list", async () => { expect(text(await draw(<HealthDetail check="retryQueue" />))).toContain("2 tries"); });
  it("the recount button is for admin and warehouse, and opens the current app", async () => {
    let r = await draw(<HealthDetail check="recountNeeded" />);
    expect(btns(r, "old-recount")).toBe(1);
    S.root = root({ stockRole: "store" }); r = await draw(<HealthDetail check="recountNeeded" />);
    expect(btns(r, "old-recount")).toBe(0);
  });
  it("the write-offs are the owner's only", async () => { expect(text(await draw(<HealthDetail check="refusalWriteoffs" />))).toContain("Not Here"); });
});

describe("Decisions", () => {
  it("says how many wait and opens the queue in the current app", async () => {
    const r = await draw(<Decisions />); expect(text(r)).toContain("17 Products Waiting");
    await act(async () => { hb(r, "data-act", "old-decisions").props.onClick(); });
    expect(S.old).toEqual(["stock.decisions"]);
  });
});


describe("Attention", () => {
  const row = (id, name, total) => ({ id, name, total, product: { id, name }, brand: "Velo", category: "Sneakers", entry: { byLocation: new Map([["hub2", { qty: total, sizes: new Map([["8", total]]) }]]) } });
  const lists = [{ id: "marketing", label: "Marketing", productIds: ["p0"], count: 1 }, { id: "display", label: "Display", productIds: [], count: 0 }];
  const engine = (over = {}) => ({ view: "low", dead: false, busy: false, rows: [row("p0", "Shoe Zero", 2), row("p1", "Shoe One", 3)], shown: [row("p0", "Shoe Zero", 2)], stats: { styles: 2, units: 5 },
    search: "", lowStepId: "3", overStepId: "50", deadMinId: "5", days: 30, category: "all", effectiveSort: "qtyAsc", hideJustArrived: false, lists, activeView: { blurb: "Below reorder level" },
    setSearch() {}, setView() {}, setSortId() {}, setLimit: (f) => S.pushed.push(["limit", f(48)]), setReloadToken() {}, resultsRef: { current: null }, ...over });
  it("draws the engine's rows, totals and paging", async () => {
    S.attention = engine(); const r = await draw(<Attention />); const t = text(r);
    expect(t).toContain("Shoe Zero"); expect(t).not.toContain("Shoe One"); expect(t).toContain("2 styles, 5 units"); expect(t).toContain("Show More, 1 Left");
    await act(async () => { hb(r, "data-act", "more").props.onClick(); }); expect(S.pushed).toContainEqual(["limit", 96]);
  });
  it("Dead Stock has its own filters, and says when the sales did not load", async () => {
    S.attention = engine({ view: "dead", dead: true, movementsError: { message: "offline" } }); const t = text(await draw(<Attention />));
    expect(t).toContain("Period"); expect(t).toContain("Exclude New"); expect(t).toContain("Sales Did Not Load");
  });
  it("loads before the engine is there", async () => { S.attention = null; expect(text(await draw(<Attention />))).toContain("Loading"); });
});
