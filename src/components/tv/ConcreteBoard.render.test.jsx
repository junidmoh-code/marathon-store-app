// The Concrete board (and its division wall against Marathon's):
//  1. Marathon draws only its own photos; the Concrete board draws none and
//     keeps no listener for them;
//  2. three pillars — INCOMING, READY, OUT OF STOCK — with order numbers only:
//     nothing for tomorrow, no website order, no name, clock, count or status;
//  3. the numbers turn by themselves, and a rebuild of the board (every 30 s)
//     neither restarts nor jumps them;
//  4. made-up orders by the address: Concrete only.
// Firebase fully mocked — no test touches live data.
import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { create, act } from "react-test-renderer";

const listeners = [];
vi.mock("../../firebase", () => ({ database: { __mockDb: true } }));
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  onValue: (r, cb, errCb) => { listeners.push({ path: r.path, cb, errCb }); return () => {}; },
}));
vi.mock("../TvAdOverlay", () => ({ default: () => null }));
let NOW = Date.UTC(2026, 10, 28, 22, 30, 0); // 00:30 SAST on Sun 29 Nov — still Sat 28 Nov in UTC
vi.mock("../../utils/serverTime", () => ({ serverNowMs: () => NOW }));

import TvDisplayMockup from "../TvDisplayMockup.jsx";
import ConcreteBoard from "./ConcreteBoard.jsx";
import { PILLARS, backLeft, numberSize, textEm } from "./concretePillars";
import { demoScene, demoSpeed } from "./concreteDemo";
import { tvBoardOrders } from "../../utils/tvBoardOrders";

const snap = (v) => ({ val: () => v });
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
const byClass = (tree, cls) => tree.root.findAll((n) => typeof n.type === "string" && String(n.props.className || "").split(" ").includes(cls));
const byTestId = (tree, id) => tree.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id);
const feedOf = (path) => listeners.filter((l) => l.path === path);

const loads = [];
beforeEach(() => {
  listeners.length = 0; loads.length = 0;
  NOW = Date.UTC(2026, 10, 28, 22, 30, 0);
  vi.stubGlobal("window", {
    innerWidth: 3840, innerHeight: 2160, location: { search: "", hash: "#tv" },
    addEventListener: () => {}, removeEventListener: () => {},
  });
  vi.stubGlobal("Image", class { set src(v) { this._src = v; loads.push(this); } get src() { return this._src; } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const MARATHON_LIST = { defaultId: "m1", photos: { m1: { url: "https://x/marathon-1.jpg", addedAt: 1 } } };
const CONCRETE_LIST = { defaultId: "c1", photos: { c1: { url: "https://x/concrete-1.jpg", addedAt: 1 } } };

// Feed BOTH lists to whatever listeners exist, then let the background settle.
async function feedBothLists() {
  act(() => {
    for (const l of feedOf("settings/tvBackgrounds")) l.cb(snap(MARATHON_LIST));
    for (const l of feedOf("settings/tvBackgroundsConcrete")) l.cb(snap(CONCRETE_LIST));
  });
  await act(async () => {});
  act(() => { for (const img of loads.splice(0)) img.onload?.(); });
}
const drawn = (tree, prefix) => byClass(tree, `${prefix}-bg-photo`).map((n) => n.props.style.backgroundImage).join(" ");

test("the Concrete board keeps one listener, the connection, and draws no photo", async () => {
  let tree;
  act(() => { tree = create(<TvDisplayMockup division="concrete" orders={[]} specials={[]} />); });
  expect(listeners.map((l) => l.path)).toEqual([".info/connected"]);
  await feedBothLists();
  expect(JSON.stringify(tree.toJSON())).not.toMatch(/marathon-1|concrete-1/);
  act(() => { tree.unmount(); });
});

test("the Marathon board reads only the Marathon list and never draws a Concrete photo", async () => {
  let tree;
  act(() => { tree = create(<TvDisplayMockup orders={[]} specials={[]} />); });
  expect(feedOf("settings/tvBackgroundsConcrete")).toHaveLength(0);
  expect(feedOf("settings/tvBackgrounds")).toHaveLength(1);
  await feedBothLists();
  expect(drawn(tree, "qb")).toContain("marathon-1.jpg");
  expect(drawn(tree, "qb")).not.toContain("concrete");
  act(() => { tree.unmount(); });
});

const iso = (m) => new Date(NOW - m * 60000).toISOString();
const windowOf = (tree, id) => byTestId(tree, `cb-${id}-window`)[0];
const numbers = (tree, id) => windowOf(tree, id).findAll((n) => typeof n.type === "string" && String(n.props.className).includes("cb-num")).map(text);
const litNumber = (tree, id) => byTestId(tree, `cb-${id}-lit`)[0].findAll((n) => typeof n.type === "string" && n.props["data-slot"] === 0 && n.props.style.opacity === 1).map(text);

test("three pillars, numbers only: nothing for tomorrow, no website order, no name", () => {
  const orders = [
    { id: "C041", status: "incoming", createdAt: iso(1), customerName: "Thandi Nkosi", customerPhone: "0821234567" },
    { id: "071", status: "ready", createdAt: iso(9), readyAt: iso(2) },
    { id: "L-361", status: "out_of_stock", createdAt: iso(9), outOfStockAt: iso(3), isLayby: true },
    { id: "P099", status: "coming_tomorrow", createdAt: iso(9), comingTomorrowAt: iso(3) },
    { id: "WEB1", status: "incoming", createdAt: iso(1), channel: "online" },
  ];
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={tvBoardOrders(orders, null, null)} />); });
  expect(tree.root.findAllByType("section").map((n) => n.props["aria-label"])).toEqual(["INCOMING", "READY", "OUT OF STOCK"]);
  expect([numbers(tree, "incoming"), numbers(tree, "ready"), numbers(tree, "oos")]).toEqual([["C041"], ["071"], ["L-361"]]);
  expect([litNumber(tree, "incoming"), litNumber(tree, "ready")]).toEqual([["C041"], ["071"]]);
  const all = text(tree.root.findByType("main"));
  expect(all).toBe("CONCRETE" + "C041C041" + "071071" + "L-361"); // the dim one and the lit one; nothing else is written anywhere
  act(() => { tree.unmount(); });
});

test("no orders: empty windows, lights off, no number", () => {
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  expect(tree.root.findAllByType("section").map((n) => n.props["data-lit"])).toEqual(["false", "false", "false"]);
  expect(byClass(tree, "cb-num")).toHaveLength(0);
  expect(byClass(tree, "cb-light").every((n) => n.props.style.opacity === 0)).toBe(true);
  act(() => { tree.unmount(); });
});

test("the 30-second rebuild neither restarts nor jumps the reel; the reel turns on its own", () => {
  vi.useFakeTimers();
  const list = () => ["C3", "C2", "C1", "C0", "B9", "B8"].map((id, i) => ({ id, status: "incoming", createdAt: iso(i + 1) }));
  const orders = list();
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={orders} />); });
  expect(litNumber(tree, "incoming")).toEqual(["C3"]);
  act(() => { vi.advanceTimersByTime(3900); });
  act(() => { tree.update(<ConcreteBoard orders={orders.map((o) => ({ ...o }))} />); }); // same orders, new objects
  expect(litNumber(tree, "incoming")).toEqual(["C3"]);
  act(() => { vi.advanceTimersByTime(150); }); // 4.05 s: its rest was not begun again
  expect(litNumber(tree, "incoming")).toEqual(["C2"]);
  const seen = new Set();
  for (let i = 0; i < 80; i++) { act(() => { vi.advanceTimersByTime(1000); }); litNumber(tree, "incoming").forEach((n) => seen.add(n)); }
  expect([...seen].sort()).toEqual(["B8", "B9", "C0", "C1", "C2", "C3"]);
  act(() => { tree.unmount(); });
  expect(vi.getTimerCount()).toBe(0);
});

test("the longest numbers fit the window and the slab", () => {
  for (const p of PILLARS) for (const n of ["071", "1234", "C041", "L-361", "L-1234", "WM-12345"]) {
    const dimRoom = p.win[1] - backLeft(p), dim = numberSize(n, p.size, (dimRoom - 2 * p.shift) * 0.84) * textEm(n);
    expect(dim / 2 + p.shift).toBeLessThan(dimRoom / 2);
    if (p.slab) expect(numberSize(n, p.litSize, (p.su[1] - p.su[0]) * 0.78) * textEm(n)).toBeLessThanOrEqual((p.su[1] - p.su[0]) * 0.78 + 1e-9);
  }
});

test("a lost connection shows nothing to customers but is kept for the watchdog", () => {
  vi.useFakeTimers();
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} feed={{ error: false, lastOkAt: NOW }} />); });
  const conn = feedOf(".info/connected")[0];
  act(() => { conn.cb(snap(true)); });
  expect(byClass(tree, "cb-viewport")[0].props["data-status"]).toBe("live");
  act(() => { conn.cb(snap(false)); vi.advanceTimersByTime(3000); });
  expect(byClass(tree, "cb-viewport")[0].props["data-status"]).toBe("offline");
  expect(text(tree.root.findByType("main"))).toBe("CONCRETE");
  act(() => { tree.unmount(); });
});

test("made-up orders by the address: only the known words", () => {
  const at = (search) => demoScene({ search });
  expect([at("?section=1"), at("?demo=1"), at("?demo=one"), at("?demo=empty"), at("?demo=nonsense"), at("?demo=toString")]).toEqual([null, "full", "one", "empty", null, null]);
  expect([demoSpeed({ search: "?reelspeed=20" }), demoSpeed({ search: "?reelspeed=x" }), demoSpeed({ search: "" })]).toEqual([20, 1, 1]);
});
