// The Concrete board (and its division wall against Marathon's):
//  1. each board reads ONLY its own division's photo list, and draws only its
//     own photos — Concrete never shows a Marathon photo, nor the reverse;
//  2. the bar's status follows RTDB .info/connected: green "System
//     connected." / red "Reconnecting…" (and red while the orders read is
//     refused — never a green dot over a dead feed);
//  3. the clock and date are Africa/Johannesburg time, "SUN 29 NOV 2026";
//  4. no orders → no columns (the clean mockup look); orders → the same four
//     columns as Marathon's board, sized for a 65" 4K TV.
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
import ConcreteBoard, { CONCRETE_PLATE_URL, concreteNumberSize, concreteStatusFace } from "./ConcreteBoard.jsx";
import { clockText, shortDateText } from "./queueBoardRows";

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

test("the Concrete board reads only the Concrete list and never draws a Marathon photo", async () => {
  let tree;
  act(() => { tree = create(<TvDisplayMockup division="concrete" orders={[]} specials={[]} />); });
  expect(listeners.map((l) => l.path).sort()).toEqual([".info/connected", "settings/tvBackgroundsConcrete"]);
  expect(drawn(tree, "cb")).toContain(CONCRETE_PLATE_URL);     // empty list → the clean plate
  await feedBothLists();
  expect(drawn(tree, "cb")).toContain("concrete-1.jpg");
  expect(drawn(tree, "cb")).not.toContain("marathon");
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

test("the bar flips on .info/connected: green 'System connected.' ↔ red 'Reconnecting…'", () => {
  vi.useFakeTimers();
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  const status = () => byTestId(tree, "cb-status")[0];
  const conn = feedOf(".info/connected")[0];
  act(() => { conn.cb(snap(true)); });
  expect(text(status())).toBe("System connected.");
  expect(status().props["data-ok"]).toBe("true");
  act(() => { conn.cb(snap(false)); vi.advanceTimersByTime(3000); });
  expect(text(status())).toBe("Reconnecting…");
  expect(status().props["data-ok"]).toBe("false");
  act(() => { conn.cb(snap(true)); });
  expect(text(status())).toBe("System connected.");
  act(() => { tree.unmount(); });
});

test("a refused orders read is red even with the socket up; the face table", () => {
  expect(concreteStatusFace({ connected: true, status: "live" }).label).toBe("System connected.");
  expect(concreteStatusFace({ connected: true, status: "refused" }).label).toBe("Reconnecting…");
  expect(concreteStatusFace({ connected: false, status: "offline" }).label).toBe("Reconnecting…");
  expect(concreteStatusFace({ connected: null, status: "booting" }).ok).toBe(false);
  expect(concreteStatusFace({ connected: true }).ok).toBe(true);
  expect(concreteStatusFace({ connected: false }).ok).toBe(false);
});

test("the clock and date are Africa/Johannesburg time (00:30 SAST is already Sunday)", () => {
  // 22:30 UTC on Sat 28 Nov = 00:30 SAST on Sun 29 Nov.
  expect(clockText(NOW)).toBe("00:30");
  expect(shortDateText(NOW)).toBe("SUN 29 NOV 2026");
  expect(shortDateText(Date.UTC(2026, 10, 29, 16, 23))).toBe("SUN 29 NOV 2026");
  expect(clockText(Date.UTC(2026, 10, 29, 16, 23))).toBe("18:23");
  expect(shortDateText(Date.UTC(2026, 8, 7, 10, 0))).toBe("MON 7 SEP 2026"); // never ICU's "Sept"
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  expect(text(byTestId(tree, "cb-clock-time")[0])).toBe("00:30");
  expect(text(byTestId(tree, "cb-clock-date")[0])).toBe("SUN 29 NOV 2026");
  act(() => { tree.unmount(); });
});

test("no orders → the clean mockup look (no columns); orders → the same four columns", () => {
  let tree;
  act(() => { tree = create(<ConcreteBoard orders={[]} />); });
  expect(byTestId(tree, "cb-columns")).toHaveLength(0);
  expect(byClass(tree, "cb-wordmark")).toHaveLength(1);
  expect(byClass(tree, "cb-logo")).toHaveLength(1);
  const iso = (m) => new Date(NOW - m * 60000).toISOString();
  act(() => { tree.update(<ConcreteBoard orders={[
    { id: "P014", status: "incoming", createdAt: iso(1) },
    { id: "071", status: "ready", createdAt: iso(9), readyAt: iso(2) },
    { id: "P006", status: "out_of_stock", createdAt: iso(9), outOfStockAt: iso(3) },
  ]} />); });
  expect(byTestId(tree, "cb-columns")).toHaveLength(1);
  expect(byClass(tree, "cb-col-title").map(text)).toEqual(["INCOMING ORDERS", "READY FOR PICKUP", "OUT OF STOCK", "SCHEDULED FOR TOMORROW"]);
  expect(byClass(tree, "cb-col-count").map(text)).toEqual(["1", "1", "1", "0"]);
  expect(byClass(tree, "cb-num").map(text)).toEqual(["P014", "071", "P006"]);
  act(() => { tree.unmount(); });
});

test("order numbers are sized to be read across the shop", () => {
  expect(concreteNumberSize("071")).toBe(112);   // ≈ 6 cm cap height on a 65" panel
  expect(concreteNumberSize("P014")).toBe(88);
  expect(concreteNumberSize("L-366")).toBe(88);
  expect(concreteNumberSize("L-1234")).toBe(76);
});
