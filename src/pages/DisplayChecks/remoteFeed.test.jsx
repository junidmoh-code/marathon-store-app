// The feed through the server, and what Today shows for "off" and for an error (29 Dec 2026).
// Run: npx vitest run src/pages/DisplayChecks/remoteFeed.test.jsx
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const call = vi.fn();
const listens = vi.fn();
let onErr = null;
vi.mock("../../firebase", () => ({ functions: {}, database: {}, auth: { currentUser: { uid: "u1" } } }));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => (d) => call(d) }));
vi.mock("firebase/database", () => ({ getDatabase: () => ({}), ref: (_d, p) => ({ path: p }), get: async () => ({ val: () => null }) }));
vi.mock("../../utils/sharedLiveRead", () => ({ subscribeLivePath: (p, _ok, err) => { listens(p); onErr = err; return () => {}; } }));
vi.mock("../../utils/serverTime", () => ({ saDateString: () => "2026-12-29", serverNowMs: () => 1 }));
vi.mock("./StyleCodeCapture", () => ({ default: () => null }));

const { useTodayFeedSources } = await import("./useDisplayChecks");
const R = await import("./remoteFeed");
const { default: TodayView } = await import("./TodayView");

const rec = (checkId, status = "open") => ({ checkId, status, productName: "Cap", createdAt: 1 });
const full = (store, items, more = {}) => ({ data: { store, saDate: "2026-12-29", rev: "r1", full: true, items, removed: [], completed: {}, switches: { [store]: { enabled: true } }, ...more } });
let out; const trees = [];
function Probe({ store, direct }) { out = useTodayFeedSources(store, undefined, { direct }); return null; }
async function mount(props) { let t; await act(async () => { t = TestRenderer.create(<Probe {...props} />); }); trees.push(t); return t; }
beforeEach(() => { call.mockReset(); listens.mockClear(); R.__resetRemoteFeedForTests(); });
afterEach(async () => { while (trees.length) { const t = trees.pop(); await act(async () => t.unmount()); } });

describe("useTodayFeedSources through the server", () => {
  it("a store that is not the account's own is never listened to; the server answers", async () => {
    call.mockResolvedValue(full("trophy", { a: rec("A") }));
    await mount({ store: "trophy", direct: false });
    expect(listens).not.toHaveBeenCalled();
    expect(out).toMatchObject({ ready: true, error: null });
    expect(out.activeItems.map((r) => r.key)).toEqual(["a"]);
  });
  it("a refused listener falls over to the server instead of showing PERMISSION_DENIED", async () => {
    call.mockResolvedValue(full("trophy", { a: rec("A") }));
    await mount({ store: "trophy", direct: true });
    expect(call).not.toHaveBeenCalled();
    await act(async () => { onErr({ code: "PERMISSION_DENIED" }); });
    expect(out).toMatchObject({ ready: true, error: null });
    expect(out.activeItems).toHaveLength(1);
  });
  it("after a confirm: refresh merges the change and drops the check completed today", async () => {
    call.mockResolvedValueOnce(full("trophy", { a: rec("A"), b: rec("B"), c: rec("C") }));
    await mount({ store: "trophy", direct: false });
    call.mockResolvedValueOnce({ data: { store: "trophy", saDate: "2026-12-29", rev: "r2", full: false, items: { d: rec("D") }, removed: ["c"], completed: { A: rec("A", "completed") } } });
    await act(async () => { await out.refresh(); });
    expect(call).toHaveBeenLastCalledWith(expect.objectContaining({ store: "trophy", rev: "r1" }));
    expect(out.activeItems.map((r) => r.key).sort()).toEqual(["b", "d"]);
    expect(out.completedItems).toHaveLength(1);
  });
  it("a first read that fails is an error; one later failure keeps what is on screen, three in a row do not", async () => {
    call.mockRejectedValueOnce({ code: "functions/unavailable" });
    await mount({ store: "trophy", direct: false });
    expect(out).toMatchObject({ ready: true, error: "functions/unavailable" });
    call.mockResolvedValueOnce(full("trophy", { a: rec("A") }));
    await act(async () => { await out.refresh(); });
    expect(out.error).toBe(null);
    call.mockRejectedValueOnce({ code: "functions/unavailable" });
    await act(async () => { await out.refresh(); });
    expect(out).toMatchObject({ ready: true, error: null });
    expect(out.activeItems).toHaveLength(1);
    call.mockRejectedValue({ code: "functions/unavailable" });
    await act(async () => { await out.refresh(); });
    await act(async () => { await out.refresh(); });
    expect(out).toMatchObject({ ready: true, error: "functions/unavailable", activeItems: [] });
  });
  it("an older answer arriving late never replaces a newer one", async () => {
    let late; call.mockReturnValueOnce(new Promise((r) => { late = r; })).mockResolvedValueOnce(full("trophy", { b: rec("B") }));
    const first = R.fetchRemoteFeed("u1", "trophy");
    await R.fetchRemoteFeed("u1", "trophy");
    late(full("trophy", { a: rec("A") })); await first;
    expect(Object.keys(R.heldFeed("u1", "trophy").items)).toEqual(["b"]);
  });
  it("a packed list is unpacked; one that cannot be is asked for again plain", async () => {
    const { gzipSync } = await import("node:zlib");
    const b64 = gzipSync(JSON.stringify({ a: rec("Café ✓") })).toString("base64");
    const packed = full("trophy", undefined, { itemsGz: b64 }); delete packed.data.items;
    call.mockResolvedValueOnce(packed);
    expect((await R.fetchRemoteFeed("u1", "trophy")).items.a.checkId).toBe("Café ✓");
    R.__resetRemoteFeedForTests();
    call.mockResolvedValueOnce({ data: { ...packed.data, itemsGz: "AAAA" } }).mockResolvedValueOnce(full("trophy", { b: rec("B") }));
    expect(Object.keys((await R.fetchRemoteFeed("u1", "trophy")).items)).toEqual(["b"]);
    expect(call).toHaveBeenLastCalledWith(expect.objectContaining({ gz: false }));
  });
  it("switching store never shows the previous store's checks", async () => {
    call.mockResolvedValueOnce(full("trophy", { a: rec("A") }));
    const t = await mount({ store: "trophy", direct: false });
    let answer; call.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    await act(async () => { t.update(<Probe store="concrete" direct={false} />); });
    expect(out).toMatchObject({ ready: false, activeItems: [] });
    await act(async () => { answer(full("concrete", { z: rec("Z") })); });
    expect(out.activeItems.map((r) => r.key)).toEqual(["z"]);
  });
});

describe("TodayView", () => {
  const text = async (props) => { let t; await act(async () => { t = TestRenderer.create(<TodayView store="concrete" storeLabel="Concrete" active activeItems={[]} completedItems={[]} products={[]} {...props} />); }); trees.push(t); return JSON.stringify(t.toJSON()); };
  it("a store that is off says so in one plain line, with no read error", async () => {
    const s = await text({ off: true, ready: true, error: "PERMISSION_DENIED" });
    expect(s).toContain("Display Checks is not switched on for "); expect(s).not.toContain("PERMISSION_DENIED"); expect(s).not.toContain("FEED UNAVAILABLE");
  });
  it("a real read error at a store that is on still shows as an error", async () => {
    expect(await text({ ready: true, error: "functions/unavailable" })).toContain("FEED UNAVAILABLE");
  });
});
