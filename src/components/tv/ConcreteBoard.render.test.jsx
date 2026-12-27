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
import { PILLARS, pose, textEm } from "./concretePillars";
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

test("the longest numbers fit: measured on what the board draws", () => {
  const px = (v) => parseFloat(v);
  for (const n of ["071", "1234", "C041", "L-361", "L-1234", "WM-12345"]) {
    let tree;
    const orders = [["incoming", {}], ["ready", { readyAt: iso(1) }], ["out_of_stock", { outOfStockAt: iso(1) }]].map(([status, more]) => ({ id: n, status, createdAt: iso(2), ...more }));
    act(() => { tree = create(<ConcreteBoard orders={orders} />); });
    const drawn = byClass(tree, "cb-item");
    expect(drawn, n).toHaveLength(5); // three dim ones and the two on the slabs
    for (const [i, item] of drawn.entries()) {
      const num = item.findAll((x) => typeof x.type === "string" && String(x.props.className).includes("cb-num"))[0];
      expect(text(num)).toBe(n);
      // where it lands: [left edge, right edge] of its plane, against what the board draws there
      const [, x, scale] = item.props.style.transform.match(/translate3d\(([-\d.]+)px,[-\d.]+px,0\) scale\(([\d.]+)\)$/).map(Number);
      const wide = num.props.style.fontSize * textEm(n) * scale, mid = x + (item.props.style.width * scale) / 2;
      const slab = i === 1 || i === 3 ? byTestId(tree, i === 1 ? "cb-incoming-lit" : "cb-ready-lit")[0].props.style.width : null;
      if (!slab && i !== 4) continue; // the dim copy behind the slab
      const room = slab ?? item.props.style.width;
      expect(wide, `${n} is drawn`).toBeGreaterThan(room * 0.25);
      expect(mid - wide / 2, `${n} inside its left edge`).toBeGreaterThan(room * 0.03);
      expect(mid + wide / 2, `${n} inside its right edge`).toBeLessThan(room * 0.97);
    }
    act(() => { tree.unmount(); });
  }
});

test("the shop's real numbers keep their size: C041, P038 and L-361 at 94% or more of a three-digit one", () => {
  for (const p of PILLARS) for (const n of ["C041", "P038", "L-361"]) {
    const now = pose(p, 0, n), three = pose(p, 0, "071");
    expect(now.size / three.size, `${p.id} ${n} dim`).toBeGreaterThan(0.94);
    if (p.slab) expect(now.litSize / three.litSize, `${p.id} ${n} lit`).toBeGreaterThan(0.94);
  }
});

test("a new order takes the light on the real board, also with the timers running", () => {
  vi.useFakeTimers();
  const order = (id, m) => ({ id, status: "incoming", createdAt: iso(m) });
  const orders = ["C3", "C2", "C1", "C0"].map((id, i) => order(id, i + 2));
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={orders} />); });
  act(() => { vi.advanceTimersByTime(5000); }); // C2 is on its way in
  act(() => { tree.update(<ConcreteBoard orders={[order("NEW", 1), ...orders]} />); });
  const lit = [];
  for (let i = 0; i < 60; i++) { act(() => { vi.advanceTimersByTime(200); }); const [n] = litNumber(tree, "incoming"); if (n && lit.at(-1) !== n) lit.push(n); }
  expect(lit.slice(0, 3)).toEqual(["C2", "NEW", "C3"]);
  act(() => { tree.unmount(); });
  expect(vi.getTimerCount()).toBe(0);
});

test("orders leaving out of sight do not hold up the number in the light", () => {
  vi.useFakeTimers();
  let orders = Array.from({ length: 12 }, (_, i) => ({ id: `C${50 - i}`, status: "incoming", createdAt: iso(i + 1) }));
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={orders} />); });
  act(() => { vi.advanceTimersByTime(3900); });
  orders = orders.filter((o) => o.id !== "C44"); // far below, not in the window
  act(() => { tree.update(<ConcreteBoard orders={orders} />); });
  expect(litNumber(tree, "incoming")).toEqual(["C50"]);
  act(() => { vi.advanceTimersByTime(150); });
  expect(litNumber(tree, "incoming")).toEqual(["C49"]);
  const lit = new Set();
  for (let i = 0; i < 90; i++) { act(() => { vi.advanceTimersByTime(1000); }); litNumber(tree, "incoming").forEach((n) => lit.add(n)); }
  expect(lit.has("C44")).toBe(false); // it was taken note of
  expect(lit.size).toBe(11);
  act(() => { tree.unmount(); });
});

test("a picture that did not arrive is asked for again", () => {
  vi.useFakeTimers();
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  const scene = () => byClass(tree, "cb-scene")[0].props;
  expect(scene().src).toMatch(/pillars-dark-4k\.webp$/);
  act(() => { scene().onError(); vi.advanceTimersByTime(5000); });
  expect(scene().src).toMatch(/pillars-dark-4k\.webp\?again=1$/);
  act(() => { scene().onError(); vi.advanceTimersByTime(9000); });
  expect(scene().src).toMatch(/again=1$/); // waits longer each time
  act(() => { vi.advanceTimersByTime(1000); });
  expect(scene().src).toMatch(/again=2$/);
  act(() => { scene().onError(); tree.unmount(); });
  expect(vi.getTimerCount()).toBe(0);
});

test("only transform and opacity move, and with less motion asked for the numbers still change places", () => {
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  const css = text(tree.root.findByType("style"));
  const moving = [...css.matchAll(/(?:^|[;{\s])transition:([^;}]+)/g)].flatMap((m) => m[1].replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, "").split(",").map((x) => x.trim().split(/\s+/)[0]));
  expect([...new Set(moving)].sort()).toEqual(["opacity", "transform"]);
  expect(css).not.toMatch(/backdrop-filter|[^-]filter:|infinite/);
  const reduced = css.slice(css.indexOf("prefers-reduced-motion"));
  expect(reduced).toMatch(/\.cb-item, \.cb-leave, \.cb-enter \{ transition: opacity/);
  expect(reduced, "one that leaves may not fade over the label").toMatch(/\.cb-leave \{ transition: opacity 0s; \}/);
  expect(reduced).not.toMatch(/transform|display|visibility/);
  act(() => { tree.unmount(); });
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
