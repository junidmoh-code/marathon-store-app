// ─── COMING BACK TO SOURCE (S161 round three) ────────────────────────────────
// Source shows its answers and days at once on return, from the listener that is still open. What must hold: an answer
// given elsewhere while this person was away is on the screen in its FIRST render, before anything can be pressed; the
// node is not downloaded again; nothing survives a sign-out; the hold ends after ten minutes; and what a press writes
// is what it always was. The real hooks and the real save functions of App.jsx, counted listeners.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const opens = [], closes = [], writes = [];
const handlers = new Map(), authCbs = new Set();
vi.mock("../../firebase", () => ({
  app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, googleProvider: {},
  auth: { currentUser: { uid: "u1" }, onAuthStateChanged: () => () => {} },
}));
vi.mock("firebase/database", async (orig) => {
  const real = await orig(), stub = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === "function" ? vi.fn(() => ({})) : real[k];
  const off = () => () => {};
  return { ...stub, ref: (_d, path) => ({ path: path ?? "" }), query: (r) => r,
    onValue: (r, cb) => { opens.push(r.path); handlers.set(r.path, cb); return () => { closes.push(r.path); handlers.delete(r.path); }; },
    update: async (r, v) => { writes.push([r.path, v]); },
    onChildAdded: off, onChildChanged: off, onChildRemoved: off, get: async () => ({ val: () => null, exists: () => false }) };
});
vi.mock("firebase/auth", async (orig) => ({ ...(await orig()), onAuthStateChanged: (_a, cb) => { authCbs.add(cb); cb({ uid: "u1" }); return () => authCbs.delete(cb); } }));
globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: "", hash: "" } };
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
globalThis.document ??= { addEventListener() {}, removeEventListener() {}, activeElement: null, getElementById: () => null, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {} }), head: { appendChild() {} }, body: { appendChild() {} } };
const mem = new Map();
globalThis.localStorage ??= { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };

const app = { ...(await import("../../screens/SourceView.jsx")), ...(await import("../../screens/base.jsx")), ...(await import("../../screens/WarehouseView.jsx")) };
const live = await import("../../utils/sharedLiveRead.js");
const { LINGER_MS } = await import("../../utils/sharedLiveReadCore.js");
const { currentNetwork } = await import("../../utils/networkStore.js");

const DAY = "2026-12-26", NODE = "restock_requests", LOG = `restock_log/${DAY}`;
const server = (path, v) => act(() => { handlers.get(path)?.({ val: () => v }); });
const count = (p) => opens.filter((x) => x === p).length;
/** Opens the two reads as Source does; `seen` is every render, the first included. */
function visit() {
  const seen = []; let tree;
  function Probe() { seen.push({ a: app.useAllSourceResponses(), log: app.useRestockLogRaw(DAY) }); return null; }
  act(() => { tree = TestRenderer.create(<Probe />); });
  return { seen, leave: () => act(() => { tree.unmount(); }) };
}
const answer = (response) => ({ [DAY]: { p1: { "5_5": { response, respondedOn: "x" } } } });
const reply = (v) => v.a.responses[DAY]?.p1?.["5.5"]?.response;

beforeEach(() => { vi.useFakeTimers(); live._setHoldingForTests(true); live._resetSharedLiveReadsForTests(); opens.length = closes.length = writes.length = 0; handlers.clear(); });
afterEach(() => { live._resetSharedLiveReadsForTests(); live._setHoldingForTests(live.holdsInMode("test")); vi.useRealTimers(); });

describe("coming back to Source", () => {
  it("an answer given elsewhere while away is in the first render, and nothing is downloaded again", () => {
    const one = visit();
    server(NODE, answer("available")); server(LOG, { r1: { productId: "p1" } });
    expect(reply(one.seen.at(-1))).toBe("available");
    one.leave();
    vi.advanceTimersByTime(60_000);
    server(NODE, answer("out_of_stock"));                       // another phone, while this one is on Home
    server(LOG, { r1: { productId: "p1" }, r2: { productId: "p2" } });
    const two = visit();
    expect(reply(two.seen[0])).toBe("out_of_stock");
    expect(two.seen[0].log).toHaveLength(2);
    expect([count(NODE), count(LOG)]).toEqual([1, 1]);
    server(NODE, answer("available"));                          // and it stays live
    expect(reply(two.seen.at(-1))).toBe("available");
  });
  it("the first visit still starts empty and fills in, as before", () => {
    const one = visit();
    expect(one.seen[0].a).toEqual({ responses: {}, progress: {} });
    expect(one.seen[0].log).toEqual([]);
  });
  it("ten minutes after leaving, the listeners are closed and the next visit reads afresh", () => {
    const one = visit(); server(NODE, answer("available")); server(LOG, null); one.leave();
    vi.advanceTimersByTime(LINGER_MS + 1);
    expect(closes.sort()).toEqual([LOG, NODE]);
    expect(reply(visit().seen[0])).toBe(undefined);
    expect(count(NODE)).toBe(2);
  });
  it("a sign-out closes them on the spot and the next person is shown nothing of it", () => {
    const one = visit(); server(NODE, answer("available")); server(LOG, null); one.leave();
    act(() => { for (const cb of [...authCbs]) cb({ uid: "u2" }); });
    expect(closes.sort()).toEqual([LOG, NODE]);
    expect(reply(visit().seen[0])).toBe(undefined);
  });
});

describe("coming back to a hub's order list (Warehouse)", () => {
  const order = (id, status, hub = "hub2") => ({ id, status, hub, createdAt: `2026-12-26T08:0${id}:00.000Z` });
  function hubVisit(hub = "hub2") {
    const seen = []; let tree;
    function Probe() { seen.push(app.useHubOrders(hub, currentNetwork())); return null; }
    act(() => { tree = TestRenderer.create(<Probe />); });
    return { seen, leave: () => act(() => { tree.unmount(); }) };
  }
  const rows = (v) => v.map((o) => `${o.id} ${o.status}`);

  it("an order changed, cancelled or placed elsewhere while away is right in the first render", () => {
    const one = hubVisit();
    expect([one.seen[0].settled, one.seen[0].length]).toEqual([false, 0]);
    server("orders", { a: order(1, "incoming"), b: order(2, "incoming") });
    expect(rows(one.seen.at(-1))).toEqual(["2 incoming", "1 incoming"]);
    one.leave();
    vi.advanceTimersByTime(60_000);
    server("orders", { a: order(1, "ready"), b: order(2, "cancelled"), c: order(3, "incoming") });
    const two = hubVisit();
    expect(two.seen[0].settled).toBe(true);
    expect(rows(two.seen[0])).toEqual(["3 incoming", "1 ready"]);
    for (const v of two.seen) expect(rows(v)).toEqual(["3 incoming", "1 ready"]);   // no old list in any render
    expect(count("orders")).toBe(1);
  });
  it("another hub is never shown this hub's list", () => {
    const one = hubVisit(); server("orders", { a: order(1, "incoming") }); one.leave();
    const other = hubVisit("hub1");
    expect([other.seen[0].settled, other.seen[0].length]).toEqual([false, 0]);
  });
  it("after a sign-out nothing of it is shown", () => {
    const one = hubVisit(); server("orders", { a: order(1, "incoming") }); one.leave();
    act(() => { for (const cb of [...authCbs]) cb({ uid: "u3" }); });
    expect(hubVisit().seen[0].length).toBe(0);
  });
});

describe("what a press sends", () => {
  it("the same path and the same record as before", () => {
    app.saveSourceResponse(DAY, "p1", "5.5", "available", { fulfilledQty: 2, transferred: true });
    app.saveSourceFulfilProgress(DAY, "p1", "5.5", 1, { to: "hub2" });
    expect(writes.map(([p]) => p)).toEqual([`${NODE}/${DAY}/p1`, `${NODE}/${DAY}/p1`]);
    expect(writes[0][1]["5_5"]).toMatchObject({ response: "available", fulfilledQty: 2, transferred: true, respondedOn: expect.any(String) });
    expect(writes[1][1]["5_5"]).toMatchObject({ fulfilledQty: 1, to: "hub2", lastFulfilledAt: expect.any(String) });
    expect(writes[1][1]["5_5"].response).toBe(undefined);       // a part-sent line stays open
  });
});
