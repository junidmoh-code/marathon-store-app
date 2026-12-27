// Total stock while he scrolls: two pages of 25 on their way at once, never more; at the top one, as before (Junid, 27 Dec 2026).
import { it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
const have = new Set(), asked = []; let land = [];
vi.mock("./useStock", () => ({ usePathState: () => ({ value: null, settled: true }) }));
vi.mock("./networkTotalsStore", () => ({
  cachedTotals: (id) => (have.has(id) ? { total: Number(id.slice(1)) } : null), totalsFailed: () => false, totalsReadAt: () => null, forgetTotals: () => {},
  loadTotals: (ids, _l, on) => new Promise((ok) => { asked.push(ids.length); land.push(() => { ids.forEach((i) => have.add(i)); on(); ok(); }); }),
}));
vi.mock("../shared/PrimaryPhoto.jsx", () => ({ PrimaryPhoto: () => null }));
vi.mock("../sky/openAtTop.js", () => ({ useOpenAtTop: () => {} }));
const way = vi.hoisted(() => ({ kept: new Map(), live: new Map() }));
vi.mock("../sky/wayBack.js", async (real) => ({ ...(await real()), keptValue: (n) => way.kept.get(n), holdKept: (n, ref) => { way.live.set(n, ref); return () => {}; },
  useKept: (n, init) => { const [v, set] = React.useState(way.kept.has(n) ? way.kept.get(n) : init); way.live.set(n, { current: v }); return [v, set]; } }));
import NetworkTotals from "./NetworkTotals.jsx";
const products = Array.from({ length: 200 }, (_, i) => ({ id: `p${i}`, name: `Product ${String(i).padStart(3, "0")}`, sizes: ["M"] }));
const label = (r) => (JSON.stringify(r.toJSON()).match(/"(\d+)"," of ","200"/) || [])[1];
afterEach(() => { delete globalThis.window; delete globalThis.document; delete globalThis.IntersectionObserver; });
it("asks for two pages ahead while scrolling, one at the top", async () => {
  let seen = [], onScroll = null, top = 100;
  globalThis.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() { seen.push(this); } disconnect() { seen = seen.filter((x) => x !== this); } };
  globalThis.window = { addEventListener: (n, f) => { if (n === "scroll") onScroll = f; }, removeEventListener: () => {} };
  globalThis.document = {};
  const see = async () => { const s = seen; await act(async () => { s.forEach((x) => x.cb([{ isIntersecting: true }])); }); };
  const arrive = async () => { const l = land; land = []; await act(async () => { l.forEach((f) => f()); }); };
  let r; await act(async () => { r = TestRenderer.create(<NetworkTotals products={products} registry={{ central: { id: "central", active: true } }} />, { createNodeMock: () => ({ getBoundingClientRect: () => ({ top }) }) }); });
  await see(); await see();
  expect(label(r)).toBe("25");                       // at the top: the first page only, until it is there
  await arrive();
  top = -900; await act(async () => { onScroll(); });
  await see(); await see(); await see(); await see();
  expect(label(r)).toBe("75");                       // two pages on their way, not a third
  await arrive(); await see();
  expect(label(r)).toBe("100");
});
it("come back to with Back far down: the rows in the order he left them. Left at the top: sorted afresh", async () => {
  let onScroll = null, top = 100, seen = [];
  globalThis.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() { seen.push(this); } disconnect() { seen = seen.filter((x) => x !== this); } };
  globalThis.window = { addEventListener: (n, f) => { if (n === "scroll") onScroll = f; }, removeEventListener: () => {} };
  globalThis.document = {}; have.clear(); land = [];
  const mount = async () => { let r; await act(async () => { r = TestRenderer.create(<NetworkTotals products={products} registry={{ central: { id: "central", active: true } }} />, { createNodeMock: () => ({ getBoundingClientRect: () => ({ top }) }) }); }); return r; };
  const arrive = async () => { const l = land; land = []; await act(async () => { l.forEach((f) => f()); }); };
  const names = (r) => [...JSON.stringify(r.toJSON()).matchAll(/"Product (\d+)"/g)].map((m) => Number(m[1])).filter((n, i, a) => a.indexOf(n) === i);
  const leave = async (r) => { way.kept = new Map([...way.live].map(([k, x]) => [k, x.current])); await act(async () => r.unmount()); way.live.clear(); };
  let r = await mount(); await arrive(); const first = names(r);
  top = -900; await act(async () => { onScroll(); }); const s = seen; await act(async () => { s.forEach((x) => x.cb([{ isIntersecting: true }])); }); await arrive();
  const left = names(r); expect(left).toHaveLength(50); expect(left.slice(0, 25)).toEqual(first);
  await leave(r); r = await mount(); expect(names(r)).toEqual(left);
  top = 100; vi.useFakeTimers(); await act(async () => { onScroll(); vi.advanceTimersByTime(300); }); vi.useRealTimers();
  const sorted = names(r); expect(sorted).not.toEqual(left); expect([...sorted].sort((a, b) => a - b)).toEqual([...left].sort((a, b) => a - b));
  await leave(r); r = await mount(); expect(names(r)).toEqual(sorted); await act(async () => r.unmount());
});
