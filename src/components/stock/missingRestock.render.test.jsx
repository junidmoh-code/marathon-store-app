// ─── MISSING PRODUCTS — RESTOCKS AT THE TOP (Junid, 5 Dec 2026) ───────────────
// A product received again at Central that a division does not keep is at the TOP
// of that division's list, marked as a restock with what Central holds now. Solve
// is the card's own; Hide holds until the next receive. (Setup copied from
// MissingProductsScreen.render.test.jsx, with the restock index query added.)
// ─── (original header) THE REBUILT SCREEN (Junid, 22 Nov 2026) ───────────────
// Marathon | Concrete with counts, Sneakers | Clothing, then the list. A card
// is a fixed box whose destination buttons ARE the solve. Only what a tap
// would send for is on the list; the order never changes after a solve; a
// toast confirms with Undo.
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const NOW = Date.parse("2026-11-22T10:00:00.000Z");
const paths = {};
const gets = {};
const listeners = {};
// Every database read the screen makes (search must add none).
const reads = { onValue: 0, get: 0 };
// A one-product live read (Solve's check at the tap) answers from the same
// data the listeners hold: stock/{loc}/{pid}, and refill_requests by productId.
const liveOf = (path) => {
  const m = /^stock\/([^/]+)\/([^/?]+)$/.exec(path);
  if (m) return paths.stock?.[m[1]]?.[m[2]] ?? null;
  const q = /^refill_requests\?orderBy=productId&equalTo=(.+)$/.exec(path);
  if (q) { const all = paths.refill_requests || {}; const out = Object.fromEntries(Object.entries(all).filter(([, r]) => r && r.productId === q[1])); return Object.keys(out).length ? out : null; }
  return null;
};
const emit = (path, value) => { paths[path] = value; for (const cb of listeners[path] || []) cb({ val: () => value }); };
const updateMock = vi.fn(() => Promise.resolve());
const txnCalls = [];
let txnData = {};
let pushN = 0;
vi.mock("firebase/database", () => ({
  query: (r, ...parts) => ({ path: `${r.path}?${parts.map((p) => p.q).join("&")}` }), orderByChild: (f) => ({ q: `orderBy=${f}` }), equalTo: (v) => ({ q: `equalTo=${v}` }),
  orderByKey: () => ({ q: "orderByKey" }), startAt: () => ({ q: "startAt" }),
  ref: (_db, path) => ({ path: path ?? "" }),
  onValue: (r, cb) => { reads.onValue++; (listeners[r.path] ||= []).push(cb); cb({ val: () => paths[r.path] ?? null }); return () => { listeners[r.path] = (listeners[r.path] || []).filter((x) => x !== cb); }; },
  update: (...a) => updateMock(...a),
  get: (r) => { reads.get++; return Promise.resolve({ val: () => (r.path in gets ? gets[r.path] : liveOf(r.path)) }); },
  push: () => ({ key: `req${++pushN}` }),
  // A real transaction: the function sees the stored value; undefined aborts.
  runTransaction: (r, fn) => { const cur = txnData[r.path] ?? null; const next = fn(cur); txnCalls.push({ path: r.path, cur, next }); if (next !== undefined) txnData[r.path] = next; return Promise.resolve({ committed: next !== undefined, snapshot: { val: () => (next === undefined ? cur : next) } }); },
}));
vi.mock("./solvedLogStore", () => ({
  useSolvedLog: () => ({ entries: [], settled: true, error: null, hasMore: false, loadMore: () => {} }),
  saveSolvedRows: vi.fn(async () => {}), markSolvedUndone: vi.fn(async () => {}),
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: { uid: "u1" } } }));
const seatCalls = [];
vi.mock("firebase/functions", () => ({ httpsCallable: () => async (arg) => { seatCalls.push(arg); return { data: { ok: true } }; } }));
const perm = { permRecord: { stockRole: "admin", displayName: "Junid" }, isSuperAdmin: true };
vi.mock("../PermissionsContext", () => ({ usePermissions: () => ({ ...perm }) }));
vi.mock("./applyMovement", () => ({ applyMovement: vi.fn(() => Promise.resolve({ ok: true })) }));
vi.mock("../../utils/serverTime", () => ({ serverNowIso: () => new Date(NOW).toISOString(), serverNowMs: () => NOW }));

const { default: MissingProductsScreen } = await import("./MissingProductsScreen.jsx");
const { __resetNetworkForTests } = await import("../../utils/networkStore.js");

const S1_LIVE = { locations: { "marathon-pine": { live: true }, concrete: { live: true }, hub3: { live: true } } };
// The live shape (22 Nov 2026): Concrete's and Pine's clothing is kept in the
// shop straight from Central; Marathon's shops are fed through Hub 2.
const CONFIG = {
  ruleBasedTargets: true,
  routes: { hub1: "central", hub2: "central", "marathon-pe": "hub2", trophy: "hub2" },
  maxUnitsPerIntent: 20,
  defaultRunByStore: { hub2: { L: 3, M: 3, S: 2 }, "marathon-pe": { L: 2, M: 2, S: 2 }, trophy: { L: 2, M: 2, S: 2 } },
  footwearRunByLocation: { hub1: { 8: 2, 9: 2 }, hub2: { 8: 2, 9: 2 } },
  centralFedClothing: { concrete: 4 },
  concreteDivision: { shopOnly: { oneSize: 5, perSize: 2 } },
};
// ids are p<upload ms>: newest upload first is the order a list opens in.
const TEE = "p1795200000000", JACKET = "p1795150000000", HOODIE = "p1795120000000", GONE_TEE = "p1795110000000";
const SHOE_A = "p1795000000000", SHOE_B = "p1795100000000", SHOE_C = "p1794900000000", TWIN = "p1794000000000";
const KID = "p1795103464793", KID2 = "p1795103158565";
const KID_SIZES = ["24", "25", "26"];
const PRODUCTS = [
  { id: SHOE_A, name: "Air Zoom Alpha", brand: "Nike", category: "Footwear", subcategory: "Sneakers", categoryKey: "sneakers", sizes: ["8", "9"], photoUrl: "https://x/a.jpg" },
  { id: SHOE_B, name: "Gazelle Bold", brand: "Adidas", category: "Footwear", subcategory: "Sneakers", categoryKey: "sneakers", sizes: ["8", "9"], photoUrl: "https://x/b.jpg" },
  { id: SHOE_C, name: "Samba OG", brand: "Adidas", category: "Footwear", subcategory: "Sneakers", categoryKey: "sneakers", sizes: ["8", "9"], photoUrl: "https://x/c.jpg" },
  { id: TWIN, name: "Air Zoom Alpha", brand: "Nike", category: "Footwear", subcategory: "Sneakers", categoryKey: "sneakers", sizes: ["8", "9"], photoUrl: "https://x/twin.jpg" },
  { id: KID, name: "Nike SB dunk low grey small", category: "Footwear", subcategory: "Sneakers", categoryKey: "kids-shoes", productType: "sneaker", sizes: KID_SIZES, photoUrl: "https://x/k.jpg" },
  { id: KID2, name: "Nike SB dunk small black white", category: "Footwear", subcategory: "Sneakers", categoryKey: "kids-shoes", productType: "sneaker", sizes: KID_SIZES, photoUrl: "https://x/k2.jpg" },
  { id: TEE, name: "Essentials Tee Olive", brand: "Fear of God", productType: "clothing", categoryKey: "t-shirts", subcategory: "T-Shirts", sizes: ["S", "M", "L"], photoUrl: "https://x/t.jpg" },
  { id: JACKET, name: "Varsity Jacket", brand: "Nike", styleCode: "DD1391-100", productType: "clothing", categoryKey: "jackets", subcategory: "Jackets & Coats", sizes: ["S", "M", "L"] },
  { id: HOODIE, name: "Box Hoodie", brand: "Stussy", productType: "clothing", categoryKey: "hoodies", subcategory: "Hoodies", sizes: ["S", "M", "L"] },
  { id: GONE_TEE, name: "T shirt white 70740", productType: "clothing", categoryKey: "t-shirts", subcategory: "T-Shirts", sizes: ["S", "M", "L"] },
];
const cell = (qty) => ({ qty, v: 1, mv: "m1", state: "live" });
const SIZES = { S: cell(9), M: cell(9), L: cell(9) };
const baseStock = () => ({
  central: {
    [SHOE_A]: { 8: cell(9), 9: cell(9) }, [SHOE_B]: { 8: cell(9), 9: cell(9) }, [SHOE_C]: { 8: cell(1) },
    [TEE]: { ...SIZES }, [JACKET]: { ...SIZES },
    [HOODIE]: { L: cell(3) },                       // Central has only L of the hoodie
    [KID]: { 24: cell(2), 25: cell(2), 26: cell(2) }, [KID2]: { 24: cell(2), 25: cell(2), 26: cell(2) },
  },
  hub3: { [TWIN]: { 8: cell(3) } },                 // the same-named record already has stock at Hub 3
  // Concrete keeps M of two tees; Central holds NONE of the plain white one.
  concrete: { [GONE_TEE]: { M: cell(1) }, [HOODIE]: { M: cell(1) } },
});
const sneakerReq = (over = {}) => ({ productId: SHOE_A, size: "8", qty: 2, requestingLocation: "hub1", status: "open", requestSource: "solve", createdFrom: { manual: true, source: "central", via: "missing_sneakers" }, ...over });

const mount = async () => { let tree; await act(async () => { tree = TestRenderer.create(<MissingProductsScreen products={PRODUCTS} onExit={() => {}} />); }); await act(async () => {}); await act(async () => {}); return tree; };
const flat = (n) => (n == null || n === false ? "" : typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const textOf = (tree) => flat(tree.toJSON());
const host = (tree, attr, value) => tree.root.findAll((n) => typeof n.type === "string" && n.props && (value === undefined ? n.props[attr] !== undefined : n.props[attr] === value));
// The live cards on screen, in order.
// (since 6 Dec 2026 a card acted on stays greyed in its slot: only "live" slots are cards to act on)
const slots = (tree) => host(tree, "data-slot").filter((n) => n.props["data-slot-state"] === "live");
const cardsOf = (tree) => slots(tree).map((s) => s.findAll((n) => typeof n.type === "string" && n.props["data-card"])[0].props["data-card-name"]);
const card = (tree, pid) => host(tree, "data-card", pid)[0];
const dests = (tree, pid) => card(tree, pid).findAll((n) => n.type === "button" && n.props["data-dest"]);
const offered = (tree, pid) => dests(tree, pid).map((b) => b.props["data-dest"]);
// (every offered location can be chosen; nothing renders disabled)
const live = (tree, pid) => dests(tree, pid).map((b) => b.props["data-dest"]);
const picked = (tree, pid) => dests(tree, pid).filter((b) => b.props["aria-pressed"]).map((b) => b.props["data-dest"]);
const solveBtn = (tree, pid) => card(tree, pid).findAll((n) => n.type === "button" && n.props["data-action"] === "solve")[0];
const pick = async (tree, pid, dest) => { await act(async () => { dests(tree, pid).find((b) => b.props["data-dest"] === dest).props.onClick(); }); };
const solve = async (tree, pid) => { await act(async () => { await solveBtn(tree, pid).props.onClick(); }); await act(async () => {}); };
const stockLine = (tree, pid) => flat(card(tree, pid).findAll((n) => typeof n.type === "string" && n.props["data-stock"])[0].children);
// Choose a location, then Solve — the two deliberate steps.
const tapDest = async (tree, pid, dest) => { await pick(tree, pid, dest); await solve(tree, pid); };
const division = async (tree, sec) => { await act(async () => { host(tree, "data-division", sec)[0].props.onClick(); }); await act(async () => {}); };
const kind = async (tree, k) => { await act(async () => { host(tree, "data-kind", k)[0].props.onClick(); }); await act(async () => {}); };
const count = (tree, sec) => flat(host(tree, "data-division-count", sec)[0].children);
const toast = (tree) => { const t = host(tree, "data-toast")[0]; return t ? { kind: t.props["data-toast"], text: flat(t.children), undo: t.findAll((n) => n.type === "button" && n.props["data-action"] === "undo")[0] } : null; };
const requestsIn = (upd) => Object.entries(upd).filter(([k]) => k.startsWith("refill_requests/")).map(([, v]) => v);
const lastUpdate = () => updateMock.mock.calls[updateMock.mock.calls.length - 1][1];
const MARATHON = 2, CONCRETE = 1;

beforeEach(() => {
  updateMock.mockClear(); pushN = 0; seatCalls.length = 0; txnCalls.length = 0; txnData = {};
  for (const k of Object.keys(gets)) delete gets[k];
  __resetNetworkForTests();
  for (const p of ["settings/missingProductsHidden", "settings/concreteOnlyIndex", "settings/marathonOnlyIndex", "settings/stockHold/held", "stock_targets", "refill_engine/seats/concrete", "refill_engine/seats/marathon-pine"]) emit(p, null);
  emit("network", S1_LIVE);
  emit("config/refillEngine", CONFIG);
  emit("refill_requests", null);
  emit("stock", baseStock());
  emit("settings/restockWindowDays", null);
  emit(RESTOCKS, null);
  gets["config/refillEngine/footwearRunByLocation"] = CONFIG.footwearRunByLocation;
  gets["config/refillEngine/policyGroups/footwear-all/policy/hub3"] = { target: 3, minQty: 2, reorderPoint: 1, carriedOnly: true };
  perm.permRecord = { stockRole: "admin", displayName: "Junid" }; perm.isSuperAdmin = true;
});


const RESTOCKS = "settings/restocks?orderByKey&startAt";
const DAY = 86_400_000;
const received = (pid, firstAt) => ({ [`t${firstAt}_${pid}`]: { pid, firstAt, at: firstAt, restock: true, units: 6, sizes: { S: { size: "S", qty: 6 } }, rev: 1, key: `t${firstAt}_${pid}` } });
const hideBtn = (tree, pid) => card(tree, pid)?.findAll((n) => n.type === "button" && n.props["data-action"] === "hide")[0];

describe("restocks at the top of Missing Products (Junid, 5 Dec 2026)", () => {
  it("a product received again is FIRST on its division's list, marked, with the sizes and quantities at Central now", async () => {
    const tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    expect(cardsOf(tree)).toEqual(["Essentials Tee Olive", "Varsity Jacket"]);
    tree.unmount();
    emit(RESTOCKS, received(JACKET, Date.now() - DAY));
    const t2 = await mount();
    await division(t2, CONCRETE); await kind(t2, "clothing");
    expect(cardsOf(t2)).toEqual(["Varsity Jacket", "Essentials Tee Olive"]);
    expect(card(t2, JACKET).props["data-restock"]).toBe("1");
    expect(stockLine(t2, JACKET)).toMatch(/^Restock \d+ [A-Z][a-z]{2} · Central 27: S×9, M×9, L×9$/);
    expect(card(t2, TEE).props["data-restock"]).toBeUndefined();
    expect(offered(t2, JACKET).length).toBeGreaterThan(0);   // the card's own locations: Solve as ever
    expect(hideBtn(t2, JACKET)).toBeDefined();
    expect(hideBtn(t2, TEE)).toBeUndefined();               // Hide only on a restock card
  });

  it("an older receive outside the window, or a first delivery (not a restock), changes nothing", async () => {
    emit(RESTOCKS, { ...received(JACKET, Date.now() - DAY), [`t1_${HOODIE}`]: { pid: TEE, firstAt: Date.now() - DAY, restock: false } });
    emit("settings/restockWindowDays", 40);
    const tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    expect(cardsOf(tree)[0]).toBe("Varsity Jacket");
    expect(card(tree, TEE).props["data-restock"]).toBeUndefined();
  });

  it("a Hide made BEFORE the receive no longer hides it; one made after does, until the next receive", async () => {
    const at = Date.now() - DAY;
    emit(RESTOCKS, received(JACKET, at));
    emit("settings/missingProductsHidden", { [JACKET]: { at: at - 1000, by: "u1" } });
    let tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    expect(cardsOf(tree)[0]).toBe("Varsity Jacket");
    tree.unmount();
    emit("settings/missingProductsHidden", { [JACKET]: { at: at + 1000, by: "u1" } });
    tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    expect(cardsOf(tree)).toEqual(["Essentials Tee Olive"]);
  });

  it("Hide on a restock card writes the one hide entry (nothing else) and says it holds until the next receive; Undo takes it back", async () => {
    emit(RESTOCKS, received(JACKET, Date.now() - DAY));
    const tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    await act(async () => { await hideBtn(tree, JACKET).props.onClick(); });
    await act(async () => {});
    const upd = lastUpdate();
    expect(Object.keys(upd)).toEqual([`settings/missingProductsHidden/${JACKET}`]);
    expect(upd[`settings/missingProductsHidden/${JACKET}`].at).toBe(NOW);
    expect(toast(tree).text).toMatch(/Hidden until it is received again/);
    // (6 Dec 2026) the card is not removed: greyed in its slot, "Hidden ✓", Undo on it
    expect(card(tree, JACKET).props["data-settled"]).toBe("Hidden ✓");
    expect(cardsOf(tree)).not.toContain("Varsity Jacket");
    expect(host(tree, "data-slot").length).toBe(slots(tree).length + 1);
    await act(async () => { await toast(tree).undo.props.onClick(); });
    expect(Object.keys(lastUpdate())).toEqual([`settings/missingProductsHidden/${JACKET}`]);
    expect(lastUpdate()[`settings/missingProductsHidden/${JACKET}`]).toBeNull();
  });

  it("Hide's Undo is also ON the settled card — the same Undo", async () => {
    emit(RESTOCKS, received(JACKET, Date.now() - DAY));
    const tree = await mount();
    await division(tree, CONCRETE); await kind(tree, "clothing");
    await act(async () => { await hideBtn(tree, JACKET).props.onClick(); });
    await act(async () => {});
    const undoBtn = card(tree, JACKET).findAll((n) => n.type === "button" && n.props["data-action"] === "card-undo")[0];
    expect(undoBtn).toBeDefined();
    await act(async () => { undoBtn.props.onClick(); });
    await act(async () => {}); await act(async () => {});
    expect(Object.keys(lastUpdate())).toEqual([`settings/missingProductsHidden/${JACKET}`]);
    expect(lastUpdate()[`settings/missingProductsHidden/${JACKET}`]).toBeNull();
    expect(card(tree, JACKET).props["data-settled"]).toBeUndefined();
    expect(toast(tree).text).toBe("Back on the list");
  });
});
