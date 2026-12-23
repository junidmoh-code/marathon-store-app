// Opening Central's website-orders list is a write (S145-REDESIGN: webShelfList also drops out-of-date checks on the
// server), under the one switch's key "shelfChecksOpen". Here with the REAL engine (ShelfChecksPanel.engine.jsx)
// and the real host and Restock row: only the callable is a stand-in, which counts the calls.
// Off: no call on opening and none after the minute timer, in both places. On: the call is made as today.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ on: false, list: [] }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => (job) => (job === "shelfChecksOpen" ? S.on : true) }));
vi.mock("../registry", async (orig) => ({ ...(await orig()), openOldApp: vi.fn() }));
vi.mock("firebase/functions", async (orig) => ({ ...(await orig()),
  httpsCallable: (_f, name) => (name === "webShelfList" ? async (arg) => { S.list.push(arg); return { data: { ok: true, on: true, webRows: [] } }; } : async () => ({ data: {} })),
}));
vi.mock("../kit", async () => {
  const h = (await import("react")).createElement;
  const Row = ({ icon, title, sub, chevron, onClick, ...p }) => (onClick ? h("button", { type: "button", onClick, ...p }, title, sub) : h("div", p, title, sub));
  return { Group: ({ children }) => h("div", null, children), Row, NavRow: ({ to, title }) => h("button", { type: "button", "data-to": to }, title),
    Page: ({ children }) => h("div", null, children), Photo: () => null, SkeletonRows: () => null, State: ({ title, text }) => h("div", null, title, text) };
});

const { ShelfHost, useShelf } = await import("../hosts/P10-moves.jsx");
const { ShelfChecksRow } = await import("./P10-moves.jsx");
const { NavProvider, ScreenCtx } = await import("../nav");
const { openOldApp } = await import("../registry");

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root;
const nav = { tab: "stock", stacks: { stock: [{ key: "stock.restock" }] }, push: vi.fn() };
const inStock = (el) => <NavProvider nav={nav}><ScreenCtx.Provider value={{ top: true, active: true }}>{el}</ScreenCtx.Provider></NavProvider>;
let seen = null;
const Probe = () => { seen = useShelf(); return null; };
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
const minute = () => act(async () => { vi.advanceTimersByTime(60 * 1000); for (let i = 0; i < 5; i++) await Promise.resolve(); });
const text = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : (n.children || []).map(text).join(""));

beforeEach(() => { vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] }); S.list = []; seen = null; vi.clearAllMocks(); });
afterEach(async () => { if (root) await act(async () => root.unmount()); root = null; vi.useRealTimers(); });

describe("off (shelfChecksOpen not passed)", () => {
  it("the Shelf Checks host makes no call on opening and none after a minute; the screen gets the gated answer", async () => {
    S.on = false;
    await act(async () => { root = create(<><ShelfHost /><Probe /></>); }); await flush();
    expect(S.list).toEqual([]); await minute(); await minute(); expect(S.list).toEqual([]);
    expect(seen).toEqual({ engineReady: false, gated: true });
  });
  it("Restock's row makes no call, says Not tested yet, and opens today's app", async () => {
    S.on = false;
    await act(async () => { root = create(inStock(<ShelfChecksRow />)); }); await flush();
    await minute(); expect(S.list).toEqual([]);
    expect(text(root.toJSON())).toContain("Not tested yet");
    await act(async () => { root.root.find((i) => i.props["data-act"] === "shelf-old").props.onClick(); });
    expect(openOldApp).toHaveBeenCalledWith("stock.restock");
  });
});

describe("on (as today)", () => {
  it("the Shelf Checks host calls webShelfList for Central on opening and again each minute", async () => {
    S.on = true;
    await act(async () => { root = create(<><ShelfHost /><Probe /></>); }); await flush();
    expect(S.list).toEqual([{ loc: "central" }]);
    await minute(); expect(S.list).toHaveLength(2);
    expect(seen?.engineReady).toBe(true);
  });
  it("Restock's row calls it too while Restock is in front", async () => {
    S.on = true;
    await act(async () => { root = create(inStock(<ShelfChecksRow />)); }); await flush();
    expect(S.list).toEqual([{ loc: "central" }]);
    await minute(); expect(S.list).toHaveLength(2);
    // The way into Shelf Checks is there whatever the answer (here: no website orders waiting).
    expect(root.root.findAll((i) => i.props["data-to"] === "stock.shelfchecks")).toHaveLength(1);
  });
  it("Restock's row is there before the first answer, and also outside the Stock tab (no call then)", async () => {
    S.on = true;
    await act(async () => { root = create(<NavProvider nav={{ ...nav, tab: "shop" }}><ScreenCtx.Provider value={{ top: true, active: true }}><ShelfChecksRow /></ScreenCtx.Provider></NavProvider>); });
    await flush(); expect(S.list).toEqual([]);
    expect(root.root.findAll((i) => i.props["data-to"] === "stock.shelfchecks")).toHaveLength(1);
  });
});
