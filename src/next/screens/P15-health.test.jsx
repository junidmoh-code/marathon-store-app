// P15-health: the copies of HealthView are word for word; the screens draw what the copies hold, for the right
// people; buttons that write stay off until tested; the guarded Decision Queue opens the current app.
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ health: null, attention: null, root: null, pushed: [], old: [], fixed: [] }));
vi.mock("../hosts/P15-health.jsx", () => ({
  useHealth: () => S.health, useAttention: () => S.attention,
  locLabel: (l) => ({ hub2: "Hub 2", trophy: "Trophy", hub1: "Hub 1", central: "Central" }[l] || l), fmtTs: (v) => (v ? String(v).slice(11, 16) : "—"),
  groupByProduct: (items) => { const m = new Map(); for (const it of items || []) { if (!m.has(it.pid)) m.set(it.pid, []); m.get(it.pid).push(it); } return [...m.entries()]; },
  bufferDest: (d) => d === "hub2", feederOf: () => "hub2",
}));
vi.mock("./P15-health-copied.jsx", () => ({
  useAutoRefillRows: () => ({ destFilter: "all", setDestFilter() {}, rows: [], dests: [], shown: [], storeRows: [], hubRows: [] }), autoRefillRoute: () => ({ route: "", queue: "" }),
  useNegativeFix: ({ row }) => ({ state: null, fix: () => S.fixed.push(["neg", row.loc]) }), useRecount: ({ actorRole }) => ({ state: null, canClear: actorRole === "admin" || actorRole === "warehouse", clear: () => S.fixed.push(["recount"]), routed: null }),
  retryRowsOf: () => [{ dest: "hub2", pid: "p1", sizeKey: "M", retryCount: 2, source: "central" }], retryCountOf: () => 1, decodeSizeKey: (k) => k,
  SNR_REASON: { cooldown: "Refused recently" }, UNARMED_REASON: {}, DIVISION_REASON: { REASON: {}, keep: () => "keep" },
}));
vi.mock("../engine", () => ({ useRoot: () => S.root, useShop: () => S.shop, shopNow: () => S.shop }));
vi.mock("../packages", () => ({ PACKAGE_SCREENS: new Proxy({}, { get: (_, k) => S.built?.[k] }) }));
// The one write switch: off as on the preview, unless a test says this is the made-up build.
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: (passed) => (job) => S.madeUp === true || passed[job] === true }));
vi.mock("./P15-health-decisions-copied.jsx", () => ({ useDecisionQueue: () => S.queue, locLabel: (l) => ({ hub2: "Hub 2", central: "Central" }[l] || l), allLocsFor: () => ["hub2", "central"], defaultDestFor: () => "hub2" }));
vi.mock("../nav", async (real) => ({ ...(await real()),
  useNav: () => ({ tab: "stock", stacks: { stock: [] }, scrollers: new Map(), push: (k, p) => S.pushed.push([k, p]), pop() {} }),
  useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }),
}));
vi.mock("./shared", () => ({ ProductPic: () => null, useGrow: (n) => [n, null], clock: (iso) => String(iso).slice(11, 16) }));
vi.mock("../registry", async (orig) => { const m = await orig(); return { ...m, openOldApp: (k) => S.old.push(k) }; });
vi.mock("../../components/stock/AttentionView.engine.jsx", () => ({ PAGE: 48, useAddToListEngine: ({ productId, lists }) => {
  const holding = new Set(lists.filter((l) => l.productIds.includes(productId)).map((l) => l.id)); return { holding, inAny: holding.size > 0, busy: false, error: null, toggle: (id) => S.pushed.push(["toggle", id, productId]) }; } }));

const { Health, HealthDetail, CHECKS, PASSED } = await import("./P15-health.jsx");
const { Decisions } = await import("./P15-health-decisions.jsx");
const { Attention } = await import("./P15-health-attention.jsx");
const pkg = (await import("../packages/P15-health.js")).default;
const { SCREENS } = await import("../registry");
for (const [k, x] of Object.entries(pkg.more)) SCREENS[k] = SCREENS[k] || x;   // as packages.js does in the app

const rows = (n, f) => ({ count: n, items: Array.from({ length: Math.min(n, 3) }, (_, i) => ({ pid: `p${i}`, loc: "hub2", size: "M", ...f(i) })) });
const ex = {
  shortNotRequested: rows(2, () => ({ have: 0, keep: 2, hub: "hub2", hubHas: 3, upstream: "central", upHas: 9, reason: "cooldown" })),
  missingSizes: rows(5, () => ({ wanted: 3 })), recountNeeded: rows(1, () => ({ source: "hub2", showing: 2, rejections: 3 })), noTarget: { count: 17, items: [] },
  failedRefills: rows(2, () => ({ dest: "trophy", orderId: "R100" })), excess: { count: 64 }, stuckRefills: { count: 0 }, footwearPolicyDrift: { count: 0, items: [] },
};
const health = (over = {}) => ({
  ex, items: (k) => ex[k]?.items || [], count: (k) => ex[k]?.count || 0, byId: new Map([["p0", { id: "p0", name: "Shoe Zero" }]]), nameOf: (pid) => (pid === "p0" ? "Shoe Zero" : pid),
  runs: [{ id: "r1", finishedAt: "2026-12-23T08:01:00Z", counts: { intents: 4, shadow: 1, closes: 2 } }], lastRun: { finishedAt: "2026-12-23T08:01:00Z", counts: { intents: 4, shadow: 1 } },
  config: { enabled: true, mode: { hub2: "live" } }, managed: 400, score: 90, modeSummary: "LIVE", heldForReceive: 0,
  liveNegatives: [{ loc: "hub2", pid: "p0", size: "M", qty: -2 }], migratableLive: 3, storeWaiting: 5, centralQueue: 2, transitOpen: [], transitStale: 0, retryState: {},
  strandedKnown: true, strandedRows: [], strandedNeedsHuman: 0, strandedState: { settled: true, error: false }, strandedTransit: { computedAt: null },
  writeoffState: { settled: true, error: false }, writeoffList: [], digestLine: null, digestNowMs: 0, isSuperAdmin: false, actorRole: "warehouse", shadow: {}, openEngine: {}, ...over,
});
const root = (over = {}) => ({ products: [], isSuperAdmin: false, access: { canOpen: (k) => k !== "stock.excess" && k !== "stock.restock" }, ...over });
const text = (r) => JSON.stringify(r.toJSON());
const btns = (r, act) => r.root.findAll((x) => x.type === "button" && x.props["data-act"] === act);
const hb = (r, k, v) => r.root.findAll((x) => x.type === "button" && x.props[k] === v)[0];
const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0 }) });
async function draw(el) { let r; await act(async () => { r = create(el, mock()); }); return r; }

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", { innerWidth: 390, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }) });
  S.pushed = []; S.old = []; S.fixed = []; S.health = health(); S.root = root(); S.attention = null; S.queue = null; S.madeUp = false; S.shop = null; S.built = {};
});
afterEach(() => vi.unstubAllGlobals());

describe("the copies of HealthView.jsx and NoTargetQueue.jsx (guarded) are word for word", () => {
  const src = (f) => fs.readFileSync(path.resolve(__dirname, f), "utf8").split("\n");
  for (const [f, from] of [["../hosts/P15-health.jsx", "HealthView"], ["./P15-health-copied.jsx", "HealthView"], ["./P15-health-decisions-copied.jsx", "NoTargetQueue"]]) {
    const old = src(`../../components/stock/${from}.jsx`);
    it(f, () => {
      const lines = src(f); let blocks = 0;
      lines.forEach((l, i) => {
        const m = new RegExp(`COPIED from src/components/stock/${from}\\.jsx lines (\\d+)-(\\d+), word for word`).exec(l); if (!m) return;
        const end = lines.findIndex((x, j) => j > i && /── end of the copy/.test(x));
        expect(lines.slice(i + 1, end), `${f} lines ${m[1]}-${m[2]}`).toEqual(old.slice(Number(m[1]) - 1, Number(m[2]))); blocks += 1;
      });
      expect(blocks).toBeGreaterThan(0);
      if (f === "./P15-health-copied.jsx") { const i = lines.findIndex((l) => /line 921, the value/.test(l)); expect(old[920]).toContain(`value={${lines[i + 1]}}`); }
    });
  }
});

describe("package", () => {
  it("draws its four screens, adds the two new keys with the health card, and reads through two hosts", () => {
    expect(Object.keys(pkg.screens).sort()).toEqual(["stock.attention", "stock.decisions", "stock.health", "stock.health.detail"]);
    expect(pkg.more["stock.health.detail"].card).toBe("health"); expect(pkg.more["stock.decisions"].card).toBe("health");
    expect(pkg.hosts[0].for.test("stock.health.detail")).toBe(true); expect(pkg.hosts[0].for.test("stock.decisions")).toBe(false); expect(pkg.hosts[0].for.test("stock.attention")).toBe(false);
    expect(pkg.hosts[1].for.test("stock.attention")).toBe(true);
  });
  it("only the writes whose test and review passed are on: dq-ignore and dq-later30", () => { expect(PASSED).toEqual({ "dq-ignore": true, "dq-later30": true }); });
});

describe("Inventory Health", () => {
  it("shows today's numbers: score, mode, counts", async () => {
    const t = text(await draw(<Health />));
    for (const w of ["90%", "LIVE", "Short but Not Requested", "Missing Sizes", "Decision Queue", "Waiting for Hub 2", "Negative Inventory", "Introduce Existing", "400 managed sizes"]) expect(t).toContain(w);
    expect(t).toContain("\"17\""); expect(t).not.toContain("Written Off After Refusal");
  });
  it("the owner also sees the write-offs", async () => { S.health = health({ isSuperAdmin: true }); expect(text(await draw(<Health />))).toContain("Written Off After Refusal"); });
  it("Waiting for Central opens today's Hub 2 queue in the current app, for everyone, never the whole Source screen", async () => {
    let r = await draw(<Health />); await act(async () => { hb(r, "data-act", "old-central").props.onClick(); }); expect(S.old).toEqual(["stock.health"]);
    S.root = root({ access: { canOpen: () => true } }); r = await draw(<Health />); expect(hb(r, "data-to", "stock.restock")).toBeUndefined();
    await act(async () => { hb(r, "data-act", "old-central").props.onClick(); }); expect(S.old).toEqual(["stock.health", "stock.health"]);
  });
  it("In Transit and Excess open a built screen only; else today's Health, never the not-built screen (which writes tabState)", async () => {
    S.root = root({ access: { canOpen: () => true } });
    let r = await draw(<Health />);   // listed in the registry, built by nobody
    expect(hb(r, "data-to", "stock.transit")).toBeUndefined(); expect(hb(r, "data-to", "stock.excess.central")).toBeUndefined();
    await act(async () => { hb(r, "data-act", "old-intransit").props.onClick(); hb(r, "data-act", "old-excess").props.onClick(); });
    expect(S.old).toEqual(["stock.health", "stock.health"]);
    S.built = { "stock.transit": () => null, "stock.excess.central": () => null }; r = await draw(<Health />);
    await act(async () => { hb(r, "data-to", "stock.transit").props.onClick(); }); expect(S.pushed[0][0]).toBe("stock.transit");
    expect(hb(r, "data-to", "stock.excess.central")).toBeDefined();
  });
  it("never leaves for today's app while a cart is in hand (lead-exits)", async () => {
    S.shop = { cart: [{ id: "x" }] }; const r = await draw(<Health />);
    const b = hb(r, "data-act", "old-central"); expect(b.props.disabled).toBe(true); expect(text(r)).toContain("Place the order or empty the cart first.");
    await act(async () => { b.props.onClick(); }); expect(S.old).toEqual([]);
  });
  it("loads quietly before the reads answer", async () => { S.health = null; expect(text(await draw(<Health />))).toContain("Loading"); });
});

describe("one check", () => {
  it("draws every check without failing", async () => {
    for (const check of Object.keys(CHECKS)) { S.health = health({ isSuperAdmin: true, actorRole: "admin" }); S.root = root({ isSuperAdmin: true }); expect(text(await draw(<HealthDetail check={check} />)), check).toContain(CHECKS[check].title); }
  });
  it("lines are the scan's values in words", async () => { const t = text(await draw(<HealthDetail check="missingSizes" />)); expect(t).toContain("Size M: need 3 · Hub 2"); expect(t).toContain("Shoe Zero"); });
  it("Fix to 0 is only for an admin, and switched off with Not tested yet", async () => {
    expect(btns(await draw(<HealthDetail check="negative" />), "negfix").length).toBe(0);
    S.health = health({ actorRole: "admin" }); const r = await draw(<HealthDetail check="negative" />);
    expect(btns(r, "negfix")[0].props.disabled).toBe(true); expect(text(r)).toContain("Not tested yet");
  });
  it("on a test build the button works and runs the copied fix", async () => {
    S.madeUp = true;
    S.health = health({ actorRole: "admin" }); const r = await draw(<HealthDetail check="negative" />);
    await act(async () => { btns(r, "negfix")[0].props.onClick(); }); expect(S.fixed).toEqual([["neg", "hub2"]]);
  });
  it("Recounted is for admin and warehouse only", async () => {
    expect(btns(await draw(<HealthDetail check="recountNeeded" />), "recount").length).toBe(1);
    S.health = health({ actorRole: "store" }); expect(btns(await draw(<HealthDetail check="recountNeeded" />), "recount").length).toBe(0);
  });
  it("the write-offs are the owner's only", async () => { expect(text(await draw(<HealthDetail check="refusalWriteoffs" />))).toContain("Not Here"); });
});

describe("Decisions", () => {
  const card = { key: "central|p0", loc: "central", pid: "p0", isNew: true, name: "Shoe Zero", sizes: [{ size: "M", qty: 4 }], units: 4, network: [{ loc: "central", units: 4 }] };
  const queue = (over = {}) => ({ loading: false, cards: [card], newCount: 1, migratableCount: 0, isAdmin: true, canTransfer: true, openKey: "central|p0", action: { "central|p0": "wizard" },
    edits: {}, destPick: {}, busyKey: null, doneMsg: null, dests: ["hub2"], byId: new Map(), canSee: () => true, setOpenKey() {}, setAction() {}, setEdits() {}, setLocsOn() {}, setDestPick() {},
    locEnabled: () => true, targetOf: () => 2, distributionOf: () => ({ perLoc: [{ loc: "hub2", lines: [{ size: "M", qty: 2 }] }], remaining: { M: 2 } }),
    saveTargets: (c, o) => S.fixed.push(["save", o.distribute]), excludeHere: () => S.fixed.push(["exclude"]), postpone() {}, transfer() {}, ...over });
  it("draws the copied queue's cards; every button that writes is off with Not tested yet", async () => {
    S.queue = queue(); const r = await draw(<Decisions />); const t = text(r);
    expect(t).toContain("Shoe Zero"); expect(t).toContain("New Products at Central (1)"); expect(t).toContain("Stays at Central: M×2"); expect(t).toContain("Not tested yet");
    for (const a of ["exclude", "targets-only", "distribute"]) expect(hb(r, "data-act", a).props.disabled, a).toBe(true);
  });
  it("on a test build the buttons run the copied writers", async () => {
    S.madeUp = true;
    S.queue = queue(); const r = await draw(<Decisions />);
    await act(async () => { hb(r, "data-act", "distribute").props.onClick(); }); expect(S.fixed).toEqual([["save", true]]);
  });
  it("Set Targets and Exclude are locked for a person who is not an admin, as today", async () => {
    S.queue = queue({ isAdmin: false }); const r = await draw(<Decisions />); expect(hb(r, "data-act", "wizard").props.disabled).toBe(true); expect(text(r)).toContain("(Admin Only)");
  });
  it("says when the queue is clear, and loads quietly", async () => {
    S.queue = queue({ cards: [] }); expect(text(await draw(<Decisions />))).toContain("Queue Clear");
    S.queue = queue({ loading: true }); expect(text(await draw(<Decisions />))).toContain("Loading");
  });
});

describe("Attention", () => {
  const row = (id, name, total) => ({ id, name, total, product: { id, name }, brand: "Velo", category: "Sneakers", entry: { byLocation: new Map([["hub2", { qty: total, sizes: new Map([["8", total]]) }]]) } });
  const lists = [{ id: "marketing", label: "Marketing", productIds: ["p0"], count: 1 }, { id: "display", label: "Display", productIds: [], count: 0 }];
  const engine = (over = {}) => ({ view: "low", dead: false, busy: false, rows: [row("p0", "Shoe Zero", 2), row("p1", "Shoe One", 3)], shown: [row("p0", "Shoe Zero", 2)], stats: { styles: 2, units: 5 },
    search: "", lowStepId: "3", overStepId: "50", deadMinId: "5", days: 30, category: "all", effectiveSort: "qtyAsc", hideJustArrived: false, lists, activeView: { blurb: "Below reorder level" },
    setSearch() {}, setView() {}, setSortId() {}, setLimit: (f) => S.pushed.push(["limit", f(48)]), setReloadToken() {}, resultsRef: { current: null }, ...over });
  it("draws the engine's rows, totals and paging; the list buttons are off until tested", async () => {
    S.attention = engine(); const r = await draw(<Attention />); const t = text(r);
    expect(t).toContain("Shoe Zero"); expect(t).not.toContain("Shoe One"); expect(t).toContain("2 styles, 5 units"); expect(t).toContain("Show More, 1 Left"); expect(t).toContain("Not tested yet");
    await act(async () => { hb(r, "data-act", "more").props.onClick(); }); expect(S.pushed).toContainEqual(["limit", 96]);
  });
  it("Dead Stock has its own filters, and says when the sales did not load", async () => {
    S.attention = engine({ view: "dead", dead: true, movementsError: { message: "offline" } }); const t = text(await draw(<Attention />));
    expect(t).toContain("Period"); expect(t).toContain("Exclude New"); expect(t).toContain("Sales Did Not Load");
  });
  it("loads before the engine is there", async () => { S.attention = null; expect(text(await draw(<Attention />))).toContain("Loading"); });
});
