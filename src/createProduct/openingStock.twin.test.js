// ─── OPENING STOCK: THE SERVER'S WRITES ARE THE PHONE'S WRITES ───────────────
// The createProduct function writes a new product's opening stock itself. This
// runs the REAL client writers — applyMovement and setCellState, exactly as
// the Add Product form calls them — against a fake database, captures every
// multi-path update they send, and compares it WHOLE with what
// createProductCore.openingStockUpdates builds for the same input. Any field
// the client adds, drops or renames from now on fails here.
import { describe, it, expect, beforeEach, vi } from "vitest";

let store = {};
const updates = [];
const getPath = (path) => {
  let node = store;
  for (const part of String(path).split("/")) {
    if (node == null || typeof node !== "object") return null;
    node = node[part];
  }
  return node === undefined ? null : node;
};
const setPath = (path, value) => {
  const parts = String(path).split("/");
  let node = store;
  for (let i = 0; i < parts.length - 1; i++) {
    if (typeof node[parts[i]] !== "object" || node[parts[i]] === null) node[parts[i]] = {};
    node = node[parts[i]];
  }
  node[parts[parts.length - 1]] = value;
};

vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path: path || "" }),
  child: (node, path) => ({ path: node.path ? `${node.path}/${path}` : path }),
  get: async (node) => ({ val: () => getPath(node.path), exists: () => getPath(node.path) != null }),
  update: async (node, u) => {
    updates.push(u);
    for (const [k, v] of Object.entries(u)) setPath(node.path ? `${node.path}/${k}` : k, v);
  },
  push: () => { throw new Error("the twin test always names its movement id"); },
}));
vi.mock("../firebase", () => ({ database: { fake: true }, auth: { currentUser: { uid: "u1", email: "sam@example.com" } } }));
const NOW_MS = 1796000000000;
const NOW_ISO = new Date(NOW_MS).toISOString();
vi.mock("../utils/serverTime", () => ({ serverNowIso: () => new Date(1796000000000).toISOString(), serverNowMs: () => 1796000000000 }));
const STAMP = { deviceId: "dev-12345678", personName: "Sam", atMs: NOW_MS, store: "central" };
vi.mock("../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "dev-12345678", personName: "Sam", atMs: 1796000000000, store: "central" }) }));

const { applyMovement, setCellState } = await import("../components/stock/applyMovement.js");
const { receiveEntries, zeroEntries } = await import("../components/admin/receiveEntries.js");
const { openingStockUpdates, openingMovementId } = await import("./createProductCore.js");
const { setCurrentNetworkFromRaw, __resetNetworkForTests } = await import("../utils/networkStore.js");
const { SEED_REGISTRY, seedPayload } = await import("../utils/networkRegistry.js");

// What the Add Product form does after the product exists (App.jsx
// addProductOnce): seed every explicit zero, then receive every positive size.
async function clientOpeningStock({ productId, loc, sizes, recvQtys }) {
  for (const z of zeroEntries(sizes, recvQtys)) {
    const r = await setCellState(loc, productId, z, "live");
    expect(r.ok).toBe(true);
  }
  for (const [size, n] of receiveEntries(sizes, recvQtys)) {
    const r = await applyMovement({ type: "received", productId, size, qty: n, to: loc, movementId: openingMovementId(productId, size) });
    expect(r).toMatchObject({ ok: true });
    expect(r.idempotent).toBeUndefined();
  }
  return Object.assign({}, ...updates);
}

const CASES = [
  ["sneaker run with a half size, a zero and a blank", { loc: "central", sizes: ["5", "5.5", "6", "7"], recvQtys: { 5: "3", "5.5": "12", 6: "0", 7: "" } }],
  ["one-size product", { loc: "central", sizes: ["_"], recvQtys: { _: "40" } }],
  ["clothing letters into a hub", { loc: "hub2", sizes: ["S", "M", "L", "XL"], recvQtys: { S: "1", M: "2", L: "0", XL: "0" } }],
  ["zeros only", { loc: "hub1", sizes: ["8", "9"], recvQtys: { 8: "0", 9: "0" } }],
  ["nothing typed", { loc: "central", sizes: ["8", "9"], recvQtys: {} }],
  ["junk in a box is ignored the same way", { loc: "central", sizes: ["8", "9", "10"], recvQtys: { 8: "abc", 9: "-2", 10: "0.5" } }],
];

describe("createProduct opening stock is byte-for-byte the client writers'", () => {
  beforeEach(() => {
    store = {}; updates.length = 0;
    __resetNetworkForTests();
    setCurrentNetworkFromRaw(typeof seedPayload === "function" ? seedPayload(SEED_REGISTRY) : SEED_REGISTRY);
  });

  it.each(CASES)("%s", async (_name, c) => {
    const productId = "p1796000000000";
    const client = await clientOpeningStock({ productId, ...c });
    const server = openingStockUpdates({
      productId, loc: c.loc, sizes: c.sizes, recvQtys: c.recvQtys, uid: "u1", nowIso: NOW_ISO, by: STAMP,
      movementIdFor: (size) => openingMovementId(productId, size),
    }).updates;
    expect(server).toEqual(client);
    // …and to the byte, key order included.
    expect(JSON.stringify(Object.keys(server).sort().map((k) => [k, server[k]])))
      .toBe(JSON.stringify(Object.keys(client).sort().map((k) => [k, client[k]])));
  });

  it("the comparison is not vacuous: the client really wrote ledger rows and cells", async () => {
    const client = await clientOpeningStock({ productId: "p1796000000001", loc: "central", sizes: ["5", "6"], recvQtys: { 5: "2", 6: "0" } });
    expect(client["stock_movements/np_p1796000000001_5"]).toMatchObject({ type: "received", qty: 2, to: "central", before: { central: 0 }, after: { central: 2 }, actor: "u1" });
    expect(client["stock/central/p1796000000001/5/v"]).toBe(0);
    expect(client["stock/central/p1796000000001/6"]).toMatchObject({ qty: 0, mv: "seed", lastType: "count", state: "live" });
  });

  it("a movement id is fixed by product and size, and safe as a database key", () => {
    expect(openingMovementId("p1", "5.5")).toBe(openingMovementId("p1", "5.5"));
    expect(openingMovementId("p1", "5.5")).not.toBe(openingMovementId("p1", "5"));
    expect(openingMovementId("p1", "2-3 Y")).not.toMatch(/[.#$/[\]\s]/);
  });
});
