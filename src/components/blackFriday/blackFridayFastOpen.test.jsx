// Black Friday card — FAST OPEN (Junid, 21 Nov 2026): the card opens on the server's precomputed list
// (counts + the first page of each tab), loads the rest in pages, reopens from the phone's copy at once,
// re-reads no rows when nothing changed, and never loses a tick.
import { describe, it, expect, vi, beforeEach } from "vitest";
import "fake-indexeddb/auto";
const boot = vi.hoisted(() => ({ reloaded: false }));
const layer = vi.hoisted(() => ({ make: () => null }));
vi.mock("./standIn", () => ({ SHAPES: "", standIn: (...a) => layer.make(...a) }));
const way = vi.hoisted(() => ({ kept: undefined, own: 0, held: null }));
vi.mock("../sky/wayBack.js", async (real) => ({ ...(await real()), keptValue: (n) => (n === "NewArrivals.place" ? way.kept : undefined), holdKept: (n, ref) => { if (n === "NewArrivals.place") way.held = ref; return () => {}; }, placeMyself: () => { way.own++; } }));
vi.mock("../sky/openAtTop.js", async (real) => { const m = await real(); return { ...m, reloadedOn: (re) => boot.reloaded || m.reloadedOn(re) }; });
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import BlackFridayScreen, { ERROR_RETRY_MS, addPages, fromHead, isComplete, moveCounts, countKeys, withPatches } from "./BlackFridayScreen";
import { saveListIdb, loadListIdb, stepsTo } from "./cardState";

const row = (pid, qty, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty, sizes: "M-XL", kind: "clothing", big: qty >= 30, na: false, photo: `https://x/${pid}.jpg`, shown: `https://x/${pid}.jpg`,
  use: "current", genId: null, generatedUrl: null, generations: 0, generating: false, styleApproved: true, tab: "review", changedSinceApproval: false, posted: null, ...over });
const PAGE = 25;
const review = Array.from({ length: 60 }, (_, i) => row(`p${String(i).padStart(2, "0")}`, 100 - i)); // 60 rows, 30+ first
const approved = [row("ap", 15, { tab: "approved" })];
function makeServer(at = 1000) {
  const st = { at, review: [...review], approved: [...approved] };
  const counts = () => ({ newArrivals: 0, review: st.review.length, approved: st.approved.length, big: st.review.filter((r) => r.big).length, mid: st.review.filter((r) => !r.big).length, apprNoPrice: 0, apprNa: 0, apprNormal: st.approved.length });
  const page = (list, i) => ({ at: st.at, rows: list.slice(i * PAGE, (i + 1) * PAGE) });
  return {
    st,
    head: vi.fn(async () => ({ at: st.at, pageSize: PAGE, counts: counts(), first: { newArrivals: [], review: st.review.slice(0, PAGE), approved: st.approved.slice(0, PAGE) },
      totals: { review: st.review.length, approved: st.approved.length, spentZar: 0 }, rejected: [], styles: {}, schedule: null, plan: [], postingPaused: false, meta: {}, selection: st.selection || null, brain: null, dirty: false })),
    pages: vi.fn(async (tab, from, n) => {
      const list = st[tab] || [];
      const pages = [];
      for (let i = from; i < from + n && i * PAGE < list.length; i++) pages.push(page(list, i));
      return { tab, from, at: pages.length ? st.at : null, pages };
    }),
  };
}
function fakeApi(server, over = {}) {
  return {
    head: server.head, pages: server.pages,
    list: vi.fn(async () => ({ section: "main", newArrivals: [], review: server.st.review, approved: server.st.approved, totals: { review: server.st.review.length, approved: server.st.approved.length }, rejected: [], styles: {}, schedule: null, plan: [], postingPaused: false, meta: {} })),
    approve: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45, { tab: "approved" }), undo: { [pid]: { prev: null, expectAt: 1 } } })),
    approveBig: vi.fn(async (sigs) => ({ ok: true, pids: Object.keys(sigs), undo: {} })),
    selSave: vi.fn(async () => ({ ok: true })),
    ...over,
  };
}
const flush = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); });
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
const byId = (r, id) => r.root.find((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string");
const has = (r, id) => r.root.findAll((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string").length > 0;
// headerTools: House Styles and Select are off the screen (26 Dec 2026); what they do is kept and tested through them.
async function mount(api, headerTools = true) { let r; await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} headerTools={headerTools} />); }); await flush(); return r; }
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };

beforeEach(async () => {
  globalThis.indexedDB = new (await import("fake-indexeddb")).IDBFactory();
  delete globalThis.localStorage; delete globalThis.sessionStorage;
});

describe("fast open: pure helpers", () => {
  it("fromHead + addPages: pages append in order, a late or duplicate answer is ignored, a rebuilt list asks for a refresh", () => {
    const d = fromHead({ at: 7, pageSize: 2, counts: { review: 5, approved: 0, newArrivals: 0 }, first: { review: [{ pid: "a" }, { pid: "b" }] } });
    expect(d.indexAt).toBe(7);
    expect(isComplete(d, "review")).toBe(false);
    expect(isComplete(d, "approved")).toBe(true);
    const d2 = addPages(d, { tab: "review", from: 1, at: 7, n: 2, pages: [{ at: 7, rows: [{ pid: "c" }, { pid: "d" }] }, { at: 7, rows: [{ pid: "e" }] }] });
    expect(d2.review.map((r) => r.pid)).toEqual(["a", "b", "c", "d", "e"]);
    expect(isComplete(d2, "review")).toBe(true);
    expect(addPages(d2, { tab: "review", from: 1, at: 7, n: 2, pages: [{ at: 7, rows: [{ pid: "c" }] }] })).toBe(d2); // late duplicate
    expect(addPages(d, { tab: "review", from: 1, at: 8, n: 1, pages: [{ at: 8, rows: [{ pid: "x" }] }] })).toBe(null); // rebuilt
    // Fewer pages than asked: that tab ended (a patched count can never make it load forever).
    const d3 = addPages({ ...d, counts: { review: 9 } }, { tab: "review", from: 1, at: 7, n: 4, pages: [{ at: 7, rows: [{ pid: "c" }] }] });
    expect(isComplete(d3, "review")).toBe(true);
  });
  it("pages from two versions of the list are refused (the card refreshes)", () => {
    const d = fromHead({ at: 7, pageSize: 1, counts: { review: 5 }, first: { review: [{ pid: "a" }] } });
    expect(addPages(d, { tab: "review", from: 1, at: 7, n: 2, pages: [{ at: 7, rows: [{ pid: "b" }] }, { at: 8, rows: [{ pid: "c" }] }] })).toBe(null);
    expect(addPages(d, { tab: "review", from: 1, at: null, n: 2, pages: [], rebuilt: true })).toBe(null);
  });
  it("a tap stays as he left it over a list built before it; an older tap is forgotten", () => {
    const d = fromHead({ at: 10_000, pageSize: 25, counts: { review: 2, approved: 0, big: 2 }, first: { review: [row("a", 45), row("b", 40)] } });
    const patches = new Map([["a", { row: row("a", 45, { tab: "approved" }), rejected: false, at: 20_000 }], ["b", { row: null, rejected: true, at: 1_000 }]]);
    const out = withPatches(d, patches, 10_000);
    expect(out.review.map((r) => r.pid)).toEqual(["b"]);
    expect(out.approved.map((r) => r.pid)).toEqual(["a"]);
    expect(out.counts).toMatchObject({ review: 1, approved: 1 });
    expect([...patches.keys()]).toEqual(["a"]);
  });
  it("a tap moves the counts with the row (tab and block)", () => {
    expect(countKeys(row("a", 45))).toEqual(["review", "big"]);
    expect(countKeys(row("a", 45, { tab: "approved", na: true }))).toEqual(["approved", "apprNa"]);
    expect(moveCounts({ review: 3, big: 2, approved: 0, apprNormal: 0 }, row("a", 45), row("a", 45, { tab: "approved" }))).toEqual({ review: 2, big: 1, approved: 1, apprNormal: 1 });
    expect(moveCounts({ review: 3, big: 2 }, row("a", 45), null)).toEqual({ review: 2, big: 1 });
  });
});

describe("fast open: the card", () => {
  it("opens on the head: the counts and the first 25 rows, without computing the whole list; the rest comes in pages", async () => {
    const server = makeServer();
    const api = fakeApi(server);
    const r = await mount(api);
    expect(server.head).toHaveBeenCalledTimes(1);
    expect(api.list).not.toHaveBeenCalled();
    expect(text(byId(r, "tab-review"))).toBe("To review (60)");
    expect(text(byId(r, "tab-approved"))).toBe("Approved (1)");
    expect(text(byId(r, "block-big"))).toContain("30+ on hand (60)"); // 25 rows drawn, the server's count shown
    expect(has(r, "more")).toBe(true);
    expect(text(byId(r, "more"))).toContain("25 of 60");
  });

  it("Approve all 30+ first loads every row of To review, then approves every 30+ product", async () => {
    const server = makeServer();
    const api = fakeApi(server);
    const r = await mount(api);
    expect(text(byId(r, "approve-big"))).toBe(`Approve all 30+ (${review.filter((x) => x.big).length})`);
    await act(async () => { await byId(r, "approve-big").props.onClick(); });
    await flush();
    expect(server.pages).toHaveBeenCalled();
    const sigs = api.approveBig.mock.calls[0][0];
    expect(Object.keys(sigs).sort()).toEqual(review.filter((x) => x.big).map((x) => x.pid).sort());
  });

  it("reopening the app draws the phone's copy at once (IndexedDB), before the server answers", async () => {
    const server = makeServer();
    const cachedModel = { ...fromHead(await server.head()), review: review.slice(0, 50), pages: { newArrivals: 1, review: 2, approved: 1 } };
    await saveListIdb(cachedModel);
    expect((await loadListIdb()).review.length).toBe(50);
    const api = fakeApi(server, { head: vi.fn(() => new Promise(() => {})) }); // the server never answers
    const r = await mount(api);
    await flush();
    expect(text(byId(r, "tab-review"))).toBe("To review (60)");
    expect(has(r, `row-${review[0].pid}`)).toBe(true);
  });

  it("a refresh when the server's list has not changed reads no rows; when it changed, the loaded pages swap in", async () => {
    const server = makeServer();
    const cachedModel = { ...fromHead(await server.head()), review: review.slice(0, 50), pages: { newArrivals: 1, review: 2, approved: 1 } };
    await saveListIdb(cachedModel);
    const later = (f) => vi.fn(() => new Promise((ok) => setTimeout(() => ok(f()), 40)));
    const api = fakeApi(server, { head: later(server.head) });
    await mount(api);
    await act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });
    await flush();
    expect(server.pages).not.toHaveBeenCalled(); // same version: nothing re-read
    // The server rebuilt its list (one product approved elsewhere): the same 2 pages come back.
    const server2 = makeServer(2000);
    server2.st.review = review.filter((x) => x.pid !== "p03");
    const api2 = fakeApi(server2, { head: later(server2.head) });
    await saveListIdb(cachedModel);
    const r2 = await mount(api2);
    await act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });
    await flush();
    // He has done nothing on it yet: the server's first rows are the card; the rest loads as he scrolls (S89).
    expect(server2.pages).not.toHaveBeenCalled();
    expect(has(r2, "row-p03")).toBe(false);
  });

  it("a tap patches the row and the counts in place; no rows are re-read", async () => {
    const server = makeServer();
    const api = fakeApi(server);
    const r = await mount(api);
    await act(async () => { byId(r, "approve-p00").props.onClick(); });
    await flush();
    expect(text(byId(r, "tab-review"))).toBe("To review (60)"); // the totals line is the server's until it answers…
    expect(text(byId(r, "tab-approved"))).toBe("Approved (2)"); // …the tab count moves at once
    expect(server.pages).not.toHaveBeenCalled();
  });

  it("ticks: each is saved to the server; after an iOS kill the device's ticks come back at once, and the server's newer copy wins when it answers", async () => {
    globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
    const server = makeServer();
    server.st.selection = { at: Date.now() + 60_000, sigs: { p01: "current", p02: "current" } };
    const cachedModel = fromHead(await server.head());
    globalThis.sessionStorage.setItem("bf.card.list", JSON.stringify(cachedModel));
    globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "review", selectMode: true, scrollY: 0, sel: { at: Date.now() - 1000, sigs: { p00: "current" } } }));
    let answer;
    const api = fakeApi(server, { head: vi.fn(() => new Promise((ok) => { answer = ok; })) });
    const r = await mount(api);
    expect(byId(r, "sel-p00").props["aria-checked"]).toBe(true); // the device's ticks, before the server answers
    await act(async () => { await new Promise((ok) => setTimeout(ok, 450)); });
    expect(api.selSave).not.toHaveBeenCalled(); // never written over the server's copy before it answers
    await act(async () => { answer(await server.head()); });
    await flush();
    expect(byId(r, "sel-p01").props["aria-checked"]).toBe(true); // the server's newer copy
    expect(byId(r, "sel-p00").props["aria-checked"]).toBe(false);
    // A tick goes to the server.
    await act(async () => { byId(r, "row-p05").props.onClick(); });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 450)); });
    const last = api.selSave.mock.calls.at(-1)[0];
    expect(Object.keys(last).sort()).toEqual(["p01", "p02", "p05"]);
  });

  it("a list the server built before a tap never brings the tapped row back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server = makeServer(1000);
      const api = fakeApi(server);
      const r = await mount(api);
      await act(async () => { byId(r, "approve-p00").props.onClick(); });
      await flush();
      expect(has(r, "approve-p00")).toBe(false);
      // The server's list changes (built from data before the tap) while it is still rebuilding.
      server.st.at = 1500;
      server.st.review = review.filter((x) => x.pid !== "p09");
      const dirtyHead = server.head;
      api.head = vi.fn(async () => ({ ...(await dirtyHead()), dirty: true }));
      await act(async () => { vi.advanceTimersByTime(4100); });
      await flush();
      expect(has(r, "approve-p00")).toBe(false); // still approved on the card
      // NOTHING MOVES UNDER HIS FINGER (6 Dec 2026): the other change waits behind the bar — the row stays, greyed.
      expect(has(r, "row-p09")).toBe(true);
      expect(text(byId(r, "new-bar"))).toContain("1 updated, tap to show");
      await act(async () => { vi.advanceTimersByTime(800); });
      await act(async () => { byId(r, "new-bar").props.onClick(); });
      await flush();
      expect(has(r, "row-p09")).toBe(false);     // the other change came in
    } finally { vi.useRealTimers(); }
  });

  it("Approve all 30+ approves nothing when To review cannot be loaded in full", async () => {
    const server = makeServer();
    const api = fakeApi(server, { pages: vi.fn(async () => { throw new Error("offline"); }) });
    const r = await mount(api);
    await act(async () => { await byId(r, "approve-big").props.onClick(); });
    expect(api.approveBig).not.toHaveBeenCalled();
    expect(text(byId(r, "note"))).toContain("nothing approved");
  }, 30_000);

  it("saves go one at a time: a failed older save never brings back older ticks over a newer one", async () => {
    const server = makeServer();
    const calls = [];
    let failFirst;
    const api = fakeApi(server, { selSave: vi.fn((sigs) => { calls.push(Object.keys(sigs).sort().join(",")); return calls.length === 1 ? new Promise((_, no) => { failFirst = no; }) : Promise.resolve({ ok: true }); }) });
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-p00").props.onClick(); });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 450)); }); // save 1 (p00) in flight
    await act(async () => { byId(r, "row-p01").props.onClick(); });
    await act(async () => { await new Promise((ok) => setTimeout(ok, 450)); }); // save 2 waits for save 1
    expect(calls).toEqual(["p00"]);
    await act(async () => { failFirst(new Error("network")); await new Promise((ok) => setTimeout(ok, 0)); });
    await flush();
    expect(calls).toEqual(["p00", "p00,p01"]); // the newest goes next; the failed older one is not retried
  });

  it("ticks put back before their rows were loaded are filled in as the rows arrive", async () => {
    globalThis.localStorage = mem(); globalThis.sessionStorage = mem();
    const server = makeServer();
    server.st.selection = { at: Date.now() + 60_000, sigs: { p40: "current" } }; // page 1, not in the head
    const api = fakeApi(server, { generate: vi.fn(async () => ({ ok: true })) });
    const r = await mount(api);
    expect(byId(r, "tab-review").props["aria-pressed"]).toBe(true);
    expect(text(byId(r, "select-count"))).toBe("1 selected");
    // ↻ loads the whole list. (Approve all 30+ would approve p40 too, and an approved row leaves the selection.)
    await act(async () => { await byId(r, "refresh").props.onClick(); });
    await flush();
    // Generate gets the product's real row (its section), not the bare placeholder.
    await act(async () => { byId(r, "bulk-generate").props.onClick(); });
    await act(async () => { r.root.findByProps({ "data-testid": "stage-go" }).props.onClick(); }); // asked once for the batch (the stage sheet)
    await flush();
    expect(api.generate).toHaveBeenCalledWith("p40", "main", expect.anything());
  });

  it("when the precomputed list cannot be read, the card falls back to the whole list", async () => {
    const server = makeServer();
    const api = fakeApi(server, { head: vi.fn(async () => { throw new Error("boom"); }) });
    const r = await mount(api);
    expect(api.list).toHaveBeenCalled();
    expect(text(byId(r, "tab-review"))).toBe("To review (60)");
    expect(has(r, "more")).toBe(false);
  });
});

// JUNID'S PHONE, 16 DEC 2026 (S89): the copy on the phone was from the evening before (every New Arrival approved, all
// 2,022 Posted rows loaded). The server answered each open at once with the day's new stock; the card waited for ~4 MB
// of older rows before drawing any of it, and no run ever finished.
describe("a phone whose copy is a day old", () => {
  const na = (i) => row(`n${String(i).padStart(2, "0")}`, 20, { tab: "newArrivals", na: true, src: "na", uploadedAt: 2_000_000 - i });
  const oldPosted = Array.from({ length: 500 }, (_, i) => row(`o${String(i).padStart(3, "0")}`, 20, { tab: "posted", posted: 1, postedN: 1 }));
  const justPosted = [row("jp1", 20, { tab: "posted", posted: 2, postedN: 1, postedLast: 2 })];
  const yesterday = (over = {}) => ({ at: 1, indexAt: 1, pageSize: PAGE, counts: { newArrivals: 0, review: 60, approved: 1, posted: 500 }, newArrivals: [], review: [...review], approved: [row("jp1", 20, { tab: "approved" })], posted: oldPosted,
    pages: { newArrivals: 1, review: 3, approved: 1, posted: 20 }, ends: {}, totals: { newArrivals: 0, review: 60, approved: 1, posted: 500 }, rejected: [], styles: {}, meta: {}, restockWindowDays: 40, ...over });
  const today = () => { const rows = Array.from({ length: 69 }, (_, i) => na(i)); return { rows, head: { at: 5000, v: 4, pageSize: PAGE, counts: { newArrivals: 69, review: 60, approved: 0, posted: 501 }, first: { newArrivals: rows.slice(0, PAGE), review: review.slice(0, PAGE), approved: [], posted: [...justPosted, ...oldPosted].slice(0, PAGE) },
    totals: { newArrivals: 69, review: 60, approved: 0, posted: 501 }, rejected: [], styles: {}, meta: {}, restockWindowDays: 40, selection: null, brain: null, dirty: false } }; };
  const onTab = (tab) => { globalThis.localStorage = mem(); globalThis.sessionStorage = mem(); globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab, scrollY: 0 })); };

  it("the day's new stock is on screen as soon as the first small answer lands, with every older row still unread", async () => {
    onTab("newArrivals");
    await saveListIdb(yesterday());
    const t = today();
    const api = { ...fakeApi(makeServer()), head: vi.fn(() => new Promise((ok) => setTimeout(() => ok(t.head), 40))), pages: vi.fn(() => new Promise(() => {})), list: vi.fn(() => new Promise(() => {})) };
    const r = await mount(api);
    // Yesterday's copy first: never "nothing waiting" on its word.
    expect(has(r, "na-empty")).toBe(false);
    expect(text(byId(r, "not-loaded"))).toContain("Loading the latest list");
    await act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });
    await flush();
    expect(text(byId(r, "tab-new"))).toBe("New (69)");
    expect(has(r, "row-n00")).toBe(true);
    expect(has(r, "not-loaded")).toBe(false);
    expect(text(byId(r, "tab-approved"))).toBe("Approved (0)"); // the posted item has left Approved…
    await act(async () => { byId(r, "tab-posted").props.onClick(); });
    expect(has(r, "row-jp1")).toBe(true);                       // …and is in Posted
  });
  it("looking at Posted with 500 rows loaded: the counts and New Arrivals are current at once; only Posted is re-read", async () => {
    onTab("posted");
    globalThis.window = { scrollY: 900, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    globalThis.requestAnimationFrame = () => 0;
    try {
      await saveListIdb(yesterday());
      const t = today();
      const api = { ...fakeApi(makeServer()), head: vi.fn(() => new Promise((ok) => setTimeout(() => ok(t.head), 40))), pages: vi.fn(() => new Promise(() => {})) };
      const r = await mount(api);
      await act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });
      await flush();
      expect(text(byId(r, "tab-new"))).toBe("New (69)");
      expect(api.pages.mock.calls.every(([tab]) => tab === "posted")).toBe(true);
      await act(async () => { byId(r, "tab-new").props.onClick(); });
      expect(has(r, "row-n00")).toBe(true);
    } finally { delete globalThis.window; delete globalThis.requestAnimationFrame; }
  });
  it("a list that cannot be loaded says so, and is asked for again by itself", async () => {
    onTab("newArrivals");
    await saveListIdb(yesterday());
    let down = true;
    const t = today();
    const api = { ...fakeApi(makeServer()), head: vi.fn(async () => { if (down) throw new Error("no line"); return t.head; }), list: vi.fn(async () => { throw new Error("no line"); }) };
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const r = await mount(api);
      expect(has(r, "na-empty")).toBe(false);
      expect(text(byId(r, "not-loaded"))).toContain("Could not load the latest list");
      down = false;
      await act(async () => { vi.advanceTimersByTime(ERROR_RETRY_MS + 10); });
      await flush();
      expect(has(r, "row-n00")).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("Refresh draws the short list from the server without waiting for the whole one", async () => {
    onTab("newArrivals");
    const t = today();
    let cur = { ...t.head, counts: { ...t.head.counts, newArrivals: 0 }, totals: { ...t.head.totals, newArrivals: 0 }, first: { ...t.head.first, newArrivals: [] } };
    const api = { ...fakeApi(makeServer()), head: vi.fn(async () => cur), list: vi.fn(() => new Promise(() => {})) };
    const r = await mount(api);
    expect(has(r, "na-empty")).toBe(true); // the server's own word
    cur = { ...t.head, at: 6000 };
    await act(async () => { byId(r, "refresh").props.onClick(); });
    await flush();
    expect(has(r, "row-n00")).toBe(true);
  });
  it("Refresh with many rows loaded: the new stock is on top at once, not behind the bar, while the older rows are still on their way", async () => {
    onTab("newArrivals");
    const t = today();
    const old = { ...t.head, at: 4000, counts: { ...t.head.counts, newArrivals: 60 }, first: { ...t.head.first, newArrivals: t.rows.slice(9, 34) } };
    let cur = old, hang = false;
    const api = { ...fakeApi(makeServer()), head: vi.fn(async () => cur), list: vi.fn(() => new Promise(() => {})),
      pages: vi.fn((tab, from, n) => (hang ? new Promise(() => {}) : Promise.resolve({ tab, from, at: cur.at, pages: Array.from({ length: n }, (_, i) => ({ at: cur.at, rows: t.rows.slice(9 + (from + i) * PAGE, 9 + (from + i + 1) * PAGE) })) }))) };
    await saveListIdb({ ...fromHead(old), newArrivals: t.rows.slice(9), pages: { newArrivals: 3, review: 1, approved: 1, posted: 1 } });
    const r2 = await mount(api);
    hang = true; cur = { ...t.head, at: Date.now() };
    await act(async () => { byId(r2, "refresh").props.onClick(); });
    await flush();
    expect(has(r2, "row-n00")).toBe(true);
    expect(has(r2, "new-bar")).toBe(false);
    expect(api.list).not.toHaveBeenCalled(); // a list this fresh needs no 4 MB read
    // Closed now: the phone keeps every card of the list, not the first page alone, and the next opening reads the older ones again
    // even when the server's list is still the same one (27 Dec 2026).
    await act(async () => { await new Promise((ok) => setTimeout(ok, 1700)); });
    const kept = await loadListIdb();
    expect(kept.partial).toBe("newArrivals");
    expect(kept.newArrivals.length).toBe(PAGE + 9); // (the 25 of the old list, 9 new ones on top)
    await act(async () => { r2.unmount(); });
    hang = false; api.pages.mockClear();
    globalThis.window = { scrollY: 900, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    try { await mount(api); expect(api.pages).toHaveBeenCalledWith("newArrivals", 1, expect.any(Number)); } finally { delete globalThis.window; }
  });
  it("new stock pushes the last loaded rows down a page: that page is read too, no loaded card counts as gone", async () => {
    onTab("newArrivals");
    const t = today(), all = t.rows.slice(0, 51); // one full page (25) on the card, then one more on top
    const headOf = (rows, at) => ({ ...t.head, at, counts: { ...t.head.counts, newArrivals: rows.length }, first: { ...t.head.first, newArrivals: rows.slice(0, PAGE) } });
    let rows = all.slice(1), cur = headOf(rows, Date.now() - 1000);
    const api = { ...fakeApi(makeServer()), head: vi.fn(async () => cur), list: vi.fn(() => new Promise(() => {})),
      pages: vi.fn(async (tab, from, n) => ({ tab, from, at: cur.at, pages: Array.from({ length: n }, (_, i) => ({ at: cur.at, rows: rows.slice((from + i) * PAGE, (from + i + 1) * PAGE) })).filter((p) => p.rows.length) })) };
    globalThis.window = { scrollY: 900, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    try {
      await saveListIdb({ ...fromHead(cur), newArrivals: rows, pages: { newArrivals: 2, review: 1, approved: 1, posted: 1 } });
      const r = await mount(api);
      rows = all; cur = headOf(rows, Date.now()); api.pages.mockClear();
      await act(async () => { byId(r, "refresh").props.onClick(); });
      await flush();
      const asked = api.pages.mock.calls.filter((c) => c[0] === "newArrivals").map((c) => c[1] + c[2]);
      expect(Math.max(0, ...asked)).toBe(2); // the card holds page 1; its last row stands on page 2 now
    } finally { delete globalThis.window; }
  });
  it.each([["before the list", true], ["in the same moment as the list", false]])("photos waiting for review, their answer %s: nobody touched the screen, so no card goes grey and the newest stock is on top", async (_, first) => {
    onTab("newArrivals");
    const t = today(), rows = t.rows.slice(0, 80);
    const head = { ...t.head, counts: { ...t.head.counts, newArrivals: rows.length }, first: { ...t.head.first, newArrivals: rows.slice(0, PAGE) } };
    let list, queue;
    const api = { ...fakeApi(makeServer()), head: vi.fn(() => new Promise((ok) => { list = () => ok(head); })), list: vi.fn(() => new Promise(() => {})),
      genQueue: vi.fn(), genStatus: vi.fn(() => new Promise((ok) => { queue = () => ok({ queued: [], review: [3, 9].map((i) => ({ pid: rows[i].pid, at: 5, row: rows[i] })) }); })) };
    globalThis.window = { scrollY: 0, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    try {
      await saveListIdb({ ...fromHead({ ...head, at: 4000 }), newArrivals: rows.slice(1), pages: { newArrivals: 4, review: 1, approved: 1, posted: 1 } }); // yesterday: all but the newest
      const r = await mount(api);
      expect(queue).toBeTypeOf("function");
      if (first) { await act(async () => { queue(); }); await flush(); await act(async () => { list(); }); } else await act(async () => { list(); await Promise.resolve(); await Promise.resolve(); queue(); });
      await flush();
      expect(has(r, "new-bar")).toBe(false);
      expect(has(r, `row-${rows[0].pid}`)).toBe(true);
      expect(JSON.stringify(r.toJSON())).not.toMatch(/Changed — tap/);
    } finally { delete globalThis.window; }
  });
  it.each([[0, false], [900, true]])("left at %i px, opened again with new stock above: held to the card he saw only when he stood further down", async (y, held) => {
    onTab("newArrivals");
    const t = today(), pid = t.rows[1].pid; // the card that stood on top; rows[0] came since
    globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "newArrivals", scrollY: y, anchor: { pid, top: 200 } }));
    boot.reloaded = true;
    const looked = [], win = { scrollY: y, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    globalThis.window = win; globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
    globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {}, querySelectorAll: () => [], querySelector: (q) => { looked.push(q); return null; } };
    try {
      const r = await mount({ ...fakeApi(makeServer()), head: vi.fn(async () => t.head), pages: vi.fn(() => new Promise(() => {})) });
      await act(async () => { await new Promise((ok) => setTimeout(ok, 40)); });
      expect(looked.some((q) => q.includes(pid))).toBe(held);
      // The screen closed while it still looks for the card: the page is left alone from then on.
      await act(async () => { r.unmount(); });
      const to = vi.fn(); win.scrollTo = to; win.scrollBy = to; win.scrollY = 300; // (the next screen, at its own place)
      await new Promise((ok) => setTimeout(ok, 40));
      expect(to).not.toHaveBeenCalled();
    } finally { boot.reloaded = false; delete globalThis.window; delete globalThis.requestAnimationFrame; delete globalThis.document; }
  });
  it("an iPhone that still reports the top of the page for some frames after it was told to scroll: the list ends on the card he left, not twice as far down", async () => {
    onTab("newArrivals");
    const t = today(), pid = t.rows[8].pid; // its place on the page: 1340 px, so with the page at 1197 it stands at 143
    globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "newArrivals", scrollY: 1197, anchor: { pid, top: 143 } }));
    boot.reloaded = true;
    const late = [], win = { scrollY: 0, addEventListener: () => {}, removeEventListener: () => {} };
    let frame = 0;
    const arrives = (f) => late.push({ at: frame + 4, f });
    win.scrollTo = (x, y) => arrives(() => { win.scrollY = y; }); win.scrollBy = (x, d) => arrives(() => { win.scrollY += d; });
    globalThis.window = win;
    let asked = []; // one clock for every frame asked for
    globalThis.requestAnimationFrame = (f) => asked.push(f);
    const clock = setInterval(() => { frame++; while (late.length && late[0].at <= frame) late.shift().f(); const now = asked; asked = []; now.forEach((f) => f()); }, 4);
    globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {}, querySelectorAll: () => [],
      querySelector: (q) => (q.includes(pid) ? { getBoundingClientRect: () => ({ top: 1340 - win.scrollY, bottom: 1600 - win.scrollY }) } : null) };
    try {
      await mount({ ...fakeApi(makeServer()), head: vi.fn(async () => t.head), pages: vi.fn(() => new Promise(() => {})) });
      await act(async () => { await new Promise((ok) => setTimeout(ok, 400)); });
      while (late.length) late.shift().f(); // whatever is still on its way
      expect(win.scrollY).toBe(1197);
    } finally { clearInterval(clock); boot.reloaded = false; delete globalThis.window; delete globalThis.requestAnimationFrame; delete globalThis.document; }
  });
  it.each([["kept in this tab", true, false], ["still being fetched from the phone", false, false], ["kept, come back to with Back", true, true]])("opened again far down, list %s: what he sees stays up from before the first card until his card stands there", async (_, there, back) => {
    onTab("newArrivals");
    const t = today(), pid = t.rows[8].pid;
    globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "newArrivals", scrollY: back ? 0 : 1197, anchor: back ? null : { pid, top: 143 } }));
    if (back) way.kept = { scrollY: 1197, anchor: { pid, top: 143 }, tab: "newArrivals", showUnder: false };
    if (there) globalThis.sessionStorage.setItem("bf.card.list", JSON.stringify(yesterday({ newArrivals: t.rows, counts: t.head.counts, totals: t.head.totals, pages: { newArrivals: 3, review: 3, approved: 1, posted: 20 } })));
    boot.reloaded = !back; way.own = 0;
    const log = [], win = { scrollY: 0, scrollTo: (x, y) => { if (y > 0) log.push(y); win.scrollY = y; }, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    layer.make = () => { log.push("up"); let on = true; return { up: () => on, moved: () => {}, ready: () => true, drop: () => { if (on) log.push("gone"); on = false; } }; };
    globalThis.window = win; globalThis.requestAnimationFrame = (f) => setTimeout(f, 0);
    // Thirty new ones came in above since: his card stands at 9040 now, not at 1340.
    globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {}, querySelectorAll: () => [],
      querySelector: (q) => (q.includes(pid) ? { getBoundingClientRect: () => ({ top: 9040 - win.scrollY, bottom: 9300 - win.scrollY }) } : null) };
    try {
      let give; const head = vi.fn(() => new Promise((ok) => { give = () => ok(t.head); }));
      const r = await mount({ ...fakeApi(makeServer()), head, pages: vi.fn(() => new Promise(() => {})) });
      if (!there) { expect(log).toEqual([]); await act(async () => { give(); }); }
      await act(async () => { await new Promise((ok) => setTimeout(ok, 60)); });
      expect(log).toEqual(["up", 1197, 9040 - 143, "gone"]);
      expect(way.own).toBe(back ? 1 : 0); // with Back nobody else moves the page to the old pixel meanwhile
      expect(way.held.current).toMatchObject({ scrollY: 9040 - 143, tab: "newArrivals" });
      await act(async () => { r.unmount(); });
    } finally { way.kept = undefined; layer.make = () => null; boot.reloaded = false; delete globalThis.window; delete globalThis.requestAnimationFrame; delete globalThis.document; }
  });
  it("opened from inside the app, or left at the top: no layer at all", async () => {
    for (const [y, reloaded] of [[1197, false], [0, true]]) {
      onTab("newArrivals");
      globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "newArrivals", scrollY: y, anchor: { pid: "n08", top: 143 } }));
      boot.reloaded = reloaded; let made = 0; layer.make = () => { made++; return null; };
      try { const r = await mount({ ...fakeApi(makeServer()), head: vi.fn(async () => today().head), pages: vi.fn(() => new Promise(() => {})) }); await flush(); expect(made).toBe(0); await act(async () => { r.unmount(); }); }
      finally { layer.make = () => null; boot.reloaded = false; }
    }
  });
  it("the way to a card that is not drawn: from the nearest drawn card over the heights in between, down and up", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ pid: `r${i}` })), h = (r) => 100 + Number(r.pid.slice(1)); // 100, 101, ...
    const doc = (drawn) => ({ querySelectorAll: () => drawn.map(([pid, top]) => ({ getAttribute: () => pid, getBoundingClientRect: () => ({ top }) })) });
    expect(stepsTo({ pid: "r6", top: 50 }, rows, h, doc([["r2", 10], ["r3", 112]]))).toBe(112 + 103 + 104 + 105 - 50);
    expect(stepsTo({ pid: "r0", top: 0 }, rows, h, doc([["r2", 10], ["r3", 112]]))).toBe(10 - 101 - 100);
    expect(stepsTo({ pid: "gone", top: 0 }, rows, h, doc([["r2", 10]]))).toBe(null);
  });
  it.each([[0, false], [900, true]])("Refresh with new stock at %i px: only further down is the page moved to hold the card he sees", async (y, held) => {
    onTab("newArrivals");
    const t = today(), older = { ...t.head, at: 4000, first: { ...t.head.first, newArrivals: t.rows.slice(1, PAGE + 1) } };
    let cur = older; const looked = [];
    globalThis.window = { scrollY: y, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {}, querySelector: (q) => { looked.push(q); return null; },
      querySelectorAll: (q) => (q === "[data-row-pid]" ? [{ getAttribute: () => t.rows[1].pid, getBoundingClientRect: () => ({ top: 100, bottom: 300 }) }] : []) };
    try {
      const r = await mount({ ...fakeApi(makeServer()), head: vi.fn(async () => cur), list: vi.fn(() => new Promise(() => {})), pages: vi.fn(() => new Promise(() => {})) });
      looked.length = 0; cur = t.head;
      await act(async () => { byId(r, "refresh").props.onClick(); }); await flush();
      expect(has(r, `row-${t.rows[0].pid}`)).toBe(true);
      expect(looked.some((q) => q.includes(t.rows[1].pid))).toBe(held);
    } finally { delete globalThis.window; delete globalThis.document; }
  });
  it("older rows whose re-read failed are asked for again by themselves", async () => {
    onTab("posted");
    globalThis.window = { scrollY: 900, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    globalThis.requestAnimationFrame = () => 0;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      await saveListIdb(yesterday());
      const t = today();
      let release; const api = { ...fakeApi(makeServer()), head: vi.fn(() => new Promise((ok) => { release = () => ok(t.head); })), pages: vi.fn(async () => { throw new Error("no line"); }) };
      await mount(api);
      await act(async () => { release(); });
      await flush();
      const asked = api.pages.mock.calls.length;
      expect(asked).toBeGreaterThan(0);
      await act(async () => { vi.advanceTimersByTime(ERROR_RETRY_MS + 10); });
      await act(async () => { release(); });
      await flush();
      expect(api.pages.mock.calls.length).toBeGreaterThan(asked);
    } finally { vi.useRealTimers(); delete globalThis.window; delete globalThis.requestAnimationFrame; }
  });
});
