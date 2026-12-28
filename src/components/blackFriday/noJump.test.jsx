// Black Friday card — NOTHING MOVES UNDER HIS FINGER + ONE TOTAL (Junid, 6 Dec 2026).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "fake-indexeddb/auto";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import BlackFridayScreen, { LIVE_CHECK_MS, IDLE_MS } from "./BlackFridayScreen";
import { stableView, freeze, rowShape, barText, settledLabel } from "./stableRows";
import { totalUnits, totalText, createTotalsStore } from "./stockTotal";
import { receiveText } from "../newArrivals/newArrivalsView";

const row = (pid, qty, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty, sizes: "M-XL", kind: "clothing", big: qty >= 30, na: false, photo: `https://x/${pid}.jpg`, shown: `https://x/${pid}.jpg`,
  use: "current", genId: null, generatedUrl: null, generations: 0, generating: false, styleApproved: true, tab: "review", changedSinceApproval: false, posted: null, ...over });

describe("stableRows (pure)", () => {
  const a = row("a", 50), b = row("b", 40), c = row("c", 20);
  it("NO FROZEN CARD (7 Dec 2026 22:31): a row held for the bar never keeps an old 'photo being made'", () => {
    const busyRow = row("w", 5, { generating: true });
    const fz = freeze([busyRow]);
    const v = stableView(fz, [row("w", 5, { generating: false, failed: { at: 1, reason: "x" } })]);
    expect(v.changed).toBe(1);
    expect(v.rows[0].failed).toBeUndefined(); // the old look is kept…
    expect(v.rows[0].generating).toBe(false); // …but not the old busy flag
  });
  it("keeps the frozen order; a new row above is held for the bar, one below joins at the end", () => {
    const fz = freeze([a, b]);
    const v1 = stableView(fz, [row("n", 99), a, b]);
    expect(v1.rows.map((r) => r.pid)).toEqual(["a", "b"]);
    expect(v1.fresh).toBe(1);
    const v2 = stableView(fz, [a, b, c]);
    expect(v2.rows.map((r) => r.pid)).toEqual(["a", "b", "c"]);
    expect(v2.fresh).toBe(0);
  });
  it("a re-sorted list does not reorder; a row gone from the data stays, marked gone", () => {
    const fz = freeze([a, b, c]);
    const v = stableView(fz, [c, a]);
    expect(v.rows.map((r) => r.pid)).toEqual(["a", "b", "c"]);
    expect(v.rows[1]._gone).toBe(true);
    expect(v.changed).toBe(1);
    expect(barText(v.fresh, v.changed)).toBe("1 updated, tap to show");
  });
  it("a settled row stays in its place with its old look", () => {
    const settled = new Map([["b", { label: "Approved ✓", undo: null, row: b }]]);
    const v = stableView(freeze([a, b, c]), [a, c], { settled });
    expect(v.rows.map((r) => r.pid)).toEqual(["a", "b", "c"]);
    expect(v.rows[1]._settled.label).toBe("Approved ✓");
    expect(v.changed).toBe(0);
  });
  it("a row that would grow keeps its old look unless he acted on it; its block never changes", () => {
    const grown = { ...b, failed: { reason: "x" }, big: false };
    const v = stableView(freeze([a, b]), [a, grown]);
    expect(v.rows[1]).toEqual(b); // its old look (only the price follows the data, and it has not changed)
    expect(v.changed).toBe(1);
    const t = stableView(freeze([a, b]), [a, grown], { touched: new Set(["b"]) });
    expect(t.rows[1].failed).toBeTruthy();
    expect(t.rows[1].big).toBe(true); // drawn in the block it was in
    expect(rowShape(b)).not.toBe(rowShape(grown));
  });
  it("labels", () => {
    expect(settledLabel(row("x", 1, { tab: "approved" }), false)).toBe("Approved ✓");
    expect(settledLabel(null, true)).toBe("Rejected ✓");
    expect(settledLabel(row("x", 1, { tab: "review" }), false)).toBe("Back to To review ✓");
  });
});

describe("total stock (pure)", () => {
  it("adds every location's units of the product's own sizes; In Transit never counts; negatives count 0", () => {
    const byLoc = { central: { "8": { qty: 3 }, "9": { qty: 2 } }, hub2: { "8": { qty: 1 } }, "marathon-pine": { "9": { qty: 4 } }, hub3: { "8": { qty: -2 } }, in_transit: { "8": { qty: 9 } }, store1: { "10": { qty: 5 } } };
    expect(totalUnits(byLoc, ["8", "9"])).toBe(10);
    expect(totalUnits(byLoc, null)).toBe(15); // no size list: every cell
  });
  it("words", () => {
    expect(totalText(undefined)).toBe("Total …");
    expect(totalText(null)).toBe("Total –");
    expect(totalText(12)).toBe("Total 12");
  });
  it("the store gathers asks into one read and keeps the answer", async () => {
    const fetch = vi.fn(async (pids) => Object.fromEntries(pids.map((p) => [p, 7])));
    const st = createTotalsStore(fetch, { waitMs: 0 });
    expect(st.get("a")).toBeUndefined();
    st.get("b");
    await new Promise((r) => setTimeout(r, 5));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toEqual(["a", "b"]);
    expect(st.get("a")).toBe(7);
  });
  it("the receive line on the card names no location total", () => {
    const rec = { at: Date.UTC(2026, 11, 5, 7, 14), restock: true, sizes: "7: 2", central: 5 };
    expect(receiveText(rec)).toContain("Central now 5");
    expect(receiveText(rec, { central: false })).not.toContain("Central");
  });
});

// ── the card itself ─────────────────────────────────────────────────────────
const review = Array.from({ length: 12 }, (_, i) => row(`p${String(i).padStart(2, "0")}`, 100 - i));
function fakeApi(over = {}) {
  const st = { review: [...review], approved: [] };
  return {
    st,
    list: vi.fn(async () => ({ section: "main", newArrivals: [], review: st.review, approved: st.approved, totals: { review: st.review.length, approved: st.approved.length }, rejected: [], styles: {}, schedule: null, plan: [], postingPaused: false, meta: {} })),
    approve: vi.fn(async (pid) => {
      const r = st.review.find((x) => x.pid === pid);
      st.review = st.review.filter((x) => x.pid !== pid);
      const ap = { ...r, tab: "approved" };
      st.approved = [...st.approved, ap];
      return { ok: true, pid, row: ap, undo: { [pid]: { prev: null, expectAt: 1 } } };
    }),
    undo: vi.fn(async (items) => {
      for (const pid of Object.keys(items)) {
        const r = st.approved.find((x) => x.pid === pid);
        st.approved = st.approved.filter((x) => x.pid !== pid);
        st.review = [...st.review, { ...r, tab: "review" }].sort((x, y) => y.qty - x.qty);
      }
      return { ok: true };
    }),
    stockTotals: vi.fn(async (pids) => Object.fromEntries(pids.map((p) => [p, 42]))),
    selSave: vi.fn(async () => ({ ok: true })),
    ...over,
  };
}
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); });
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
const all = (r, re) => r.root.findAll((n) => n.props && typeof n.props["data-testid"] === "string" && re.test(n.props["data-testid"]) && typeof n.type === "string");
const byId = (r, id) => r.root.find((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string");
const has = (r, id) => all(r, new RegExp(`^${id}$`)).length > 0;
const order = (r) => all(r, /^row-/).map((n) => n.props["data-testid"].slice(4));
// headerTools: House Styles and Select are off the screen (26 Dec 2026); what they do is kept and tested through them.
async function mount(api, headerTools = true) { let r; await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} headerTools={headerTools} />); }); await flush(); return r; }

beforeEach(async () => {
  globalThis.indexedDB = new (await import("fake-indexeddb")).IDBFactory();
  delete globalThis.localStorage; delete globalThis.sessionStorage;
});

describe("the card: five approvals in a row move nothing", () => {
  it("each approved row stays in place, greyed with Approved ✓ and Undo; the rows under it never move", async () => {
    const api = fakeApi();
    const r = await mount(api);
    const before = order(r);
    expect(before.length).toBe(12);
    for (const pid of ["p00", "p01", "p02", "p03", "p04"]) {
      await act(async () => { byId(r, `approve-${pid}`).props.onClick(); });
      await flush();
      expect(order(r)).toEqual(before); // nothing under the finger moved
      expect(text(byId(r, `settled-${pid}`))).toContain("Approved ✓");
      expect(has(r, `settled-undo-${pid}`)).toBe(true);
    }
    // The quiet re-read a moment later (the server no longer lists them in To review) moves nothing either.
    await act(async () => { await new Promise((res) => setTimeout(res, 4300)); });
    await flush();
    expect(order(r)).toEqual(before);
    // Leaving the tab and coming back: the approved rows have gone.
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await flush();
    await act(async () => { byId(r, "tab-review").props.onClick(); });
    await flush();
    expect(order(r)).toEqual(before.slice(5));
  }, 20_000);

  it("Undo on the row puts it back to life in the same place", async () => {
    const api = fakeApi();
    const r = await mount(api);
    const before = order(r);
    await act(async () => { byId(r, "approve-p03").props.onClick(); });
    await flush();
    await act(async () => { await byId(r, "settled-undo-p03").props.onClick(); });
    await flush();
    expect(api.undo).toHaveBeenCalledWith({ p03: { prev: null, expectAt: 1 } });
    expect(order(r)).toEqual(before);
    expect(has(r, "settled-p03")).toBe(false);
    expect(has(r, "approve-p03")).toBe(true);
  });

  it("a live change that would put a row above is held behind the bar until tapped", async () => {
    const api = fakeApi();
    const r = await mount(api);
    api.st.review = [row("new1", 200), ...api.st.review];
    // Any quiet re-read (here: after a tap's answer) brings the data in.
    await act(async () => { byId(r, "approve-p05").props.onClick(); });
    await flush();
    await act(async () => { await new Promise((res) => setTimeout(res, 4300)); });
    await flush();
    expect(order(r)[0]).toBe("p00");
    expect(text(byId(r, "new-bar"))).toContain("1 new, tap to show");
    // A bar that has only just appeared takes no tap.
    await act(async () => { byId(r, "new-bar").props.onClick(); });
    await flush();
    expect(order(r)[0]).toBe("p00");
    await act(async () => { await new Promise((res) => setTimeout(res, 750)); });
    await act(async () => { byId(r, "new-bar").props.onClick(); });
    await flush();
    expect(order(r)[0]).toBe("new1");
    expect(has(r, "settled-p05")).toBe(false);
  }, 20_000);

  it("each row shows one Total (every location), never a location's own number", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { await new Promise((res) => setTimeout(res, 120)); });
    await flush();
    expect(text(byId(r, "total-p00"))).toBe("Total 42");
    expect(text(byId(r, "row-p00"))).not.toMatch(/on hand|Central now/);
  });
});

describe("the price is never held (Junid, 11 Dec 2026)", () => {
  it("a row that gets a price shows it at once, with Approve, even while its order is frozen", () => {
    const r0 = { pid: "a", tab: "newArrivals", price: null, noPrice: true, uploadedAt: 1 };
    const fz = freeze([r0]);
    const v = stableView(fz, [{ ...r0, price: 600, noPrice: false }]);
    expect(v.rows[0].price).toBe(600);
    expect(v.rows[0].noPrice).toBe(false);
  });
  it("a held row (its shape changed) still shows the new price", () => {
    const r0 = { pid: "a", tab: "approved", price: 500, noPrice: false };
    const fz = freeze([r0]);
    const v = stableView(fz, [{ ...r0, price: 700, repostQueued: true }]);
    expect(v.changed).toBe(1);
    expect(v.rows[0].price).toBe(700);
    expect(v.rows[0].repostQueued).toBeUndefined();
  });
});

// BACK AFTER A LONG TIME AWAY (13 Dec 2026): 13 new watches sat behind the "N new" bar on a screen left open since morning.
describe("the card: coming back to it", () => {
  async function awayFor(ms, { scrollY = 0, tick = false, approve = false, waiting = false } = {}) {
    let onVis = null;
    let visibility = "visible";
    globalThis.document = { get visibilityState() { return visibility; }, addEventListener: (e, f) => { if (e === "visibilitychange") onVis = [...(onVis || []), f]; }, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] };
    globalThis.window = { scrollY, scrollTo: () => {}, scrollBy: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
    const api = fakeApi(waiting ? { approve: vi.fn(() => new Promise(() => {})) } : {});
    // The real card reads the precomputed list (head + pages): a new time on it = a rebuilt list.
    let at = 1;
    api.head = vi.fn(async () => ({ at: at++, v: 4, pageSize: 25, counts: { newArrivals: 0, review: api.st.review.length, approved: 0, posted: 0 }, first: { newArrivals: [], review: api.st.review, approved: [], posted: [] }, totals: {}, rejected: [], styles: {}, meta: {} }));
    api.pages = vi.fn(async (tab, from) => ({ tab, from, at: at - 1, pages: [] }));
    const r = await mount(api);
    if (tick) {
      await act(async () => { byId(r, "select-toggle").props.onClick(); });
      await act(async () => { byId(r, "row-p01").props.onClick(); });
    }
    if (approve) { await act(async () => { byId(r, "approve-p02").props.onClick(); }); await flush(); }
    if (waiting) await act(async () => { byId(r, "approve-p02").props.onClick(); });
    api.st.review = [row("new1", 200), ...api.st.review];
    const now = vi.spyOn(Date, "now");
    const t0 = 1797000000000;
    now.mockReturnValue(t0);
    visibility = "hidden";
    await act(async () => { onVis.forEach((f) => f()); });
    now.mockReturnValue(t0 + ms);
    visibility = "visible";
    await act(async () => { onVis.forEach((f) => f()); });
    await flush();
    now.mockRestore();
    return r;
  }
  afterEach(() => { delete globalThis.document; delete globalThis.window; });

  it("10 minutes or more, at the top, nothing ticked: the new rows are shown, no bar", async () => {
    const r = await awayFor(11 * 60 * 1000);
    expect(order(r)[0]).toBe("new1");
    expect(has(r, "new-bar")).toBe(false);
  });
  it("a short while away: held behind the bar as before", async () => {
    const r = await awayFor(2 * 60 * 1000);
    expect(order(r)[0]).toBe("p00");
    expect(has(r, "new-bar")).toBe(true);
  });
  it("scrolled down: nothing moves", async () => {
    const r = await awayFor(11 * 60 * 1000, { scrollY: 400 });
    expect(order(r)[0]).toBe("p00");
    expect(has(r, "new-bar")).toBe(true);
  });
  it("a row approved on screen keeps its Undo: nothing moves", async () => {
    const r = await awayFor(11 * 60 * 1000, { approve: true });
    expect(has(r, "settled-undo-p02")).toBe(true);
    expect(order(r)[0]).toBe("p00");
  });
  it("an Approve still waiting for its answer: nothing moves", async () => {
    const r = await awayFor(11 * 60 * 1000, { waiting: true });
    expect(order(r)[0]).toBe("p00");
    expect(has(r, "new-bar")).toBe(true);
  });
  it("something ticked: nothing moves", async () => {
    const r = await awayFor(11 * 60 * 1000, { tick: true });
    expect(order(r)[0]).toBe("p00");
    expect(has(r, "new-bar")).toBe(true);
  });
});

// THE CARD UPDATES BY ITSELF (Junid, 15 Dec 2026): it used to ask the server only on opening, after a tap, or after a minute away.
describe("the card left open", () => {
  async function leftOpen({ scrollY = 0, touch = false, tick = false, slow = false, touchDuring = 0, box = false } = {}) {
    const on = {};
    globalThis.document = { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {}, querySelector: () => null, querySelectorAll: () => [] };
    globalThis.window = { scrollY, scrollTo: () => {}, scrollBy: () => {}, addEventListener: (e, f) => { (on[e] ||= []).push(f); }, removeEventListener: () => {} };
    const ticks = [];
    const si = vi.spyOn(globalThis, "setInterval").mockImplementation((f, ms) => { ticks.push({ f, ms }); return ticks.length; });
    const ci = vi.spyOn(globalThis, "clearInterval").mockImplementation((id) => { if (ticks[id - 1]) ticks[id - 1].off = true; });
    const api = fakeApi(box ? { boxFind: vi.fn(() => new Promise(() => {})) } : {});
    if (box) api.st.review = api.st.review.map((x) => ({ ...x, kind: "footwear", category: "Footwear", name: "Nike Sneaker" }));
    let at = 1, hang = false;
    api.head = vi.fn(() => (hang ? new Promise(() => {}) : Promise.resolve({ at: at++, v: 4, pageSize: 25, counts: { newArrivals: 0, review: api.st.review.length, approved: 0, posted: 0 }, first: { newArrivals: [], review: api.st.review, approved: [], posted: [] }, totals: {}, rejected: [], styles: {}, meta: {} })));
    api.pages = vi.fn(async (tab, from) => ({ tab, from, at: at - 1, pages: [] }));
    const r = await mount(api);
    const fire = async () => { await act(async () => { ticks.filter((x) => x.ms === LIVE_CHECK_MS && !x.off).forEach((x) => x.f()); }); await flush(); };
    if (tick) {
      await act(async () => { byId(r, "select-toggle").props.onClick(); });
      await act(async () => { byId(r, "row-p01").props.onClick(); });
    }
    api.st.review = [row("new1", 200), ...api.st.review];
    if (touch) await act(async () => { (on.pointerdown || []).forEach((f) => f()); });
    const before = api.head.mock.calls.length;
    hang = slow;
    if (box) await act(async () => { byId(r, "findbox-p01").props.onClick(); });
    if (touchDuring) {
      // He touches the screen while the answer is on its way; it lands `touchDuring` ms later.
      const head = api.head.getMockImplementation();
      const t0 = Date.now(), now = vi.spyOn(Date, "now").mockReturnValue(t0);
      api.head.mockImplementation(async () => { on.pointerdown.forEach((f) => f()); now.mockReturnValue(t0 + touchDuring); return head(); });
      await fire();
      now.mockRestore(); si.mockRestore(); ci.mockRestore();
      return { r };
    }
    await fire();
    if (slow) await fire();
    si.mockRestore(); ci.mockRestore();
    return { r, asked: api.head.mock.calls.length - before };
  }
  afterEach(() => { delete globalThis.document; delete globalThis.window; });

  it("at the top, untouched: a new row comes in by itself", async () => {
    const { r } = await leftOpen();
    expect(order(r)[0]).toBe("new1");
    expect(has(r, "new-bar")).toBe(false);
  });
  it("just touched, scrolled down, or ticked: it waits behind the bar", async () => {
    for (const o of [{ touch: true }, { scrollY: 400 }, { tick: true }]) {
      const { r } = await leftOpen(o);
      expect(order(r)[0]).toBe("p00");
      expect(has(r, "new-bar")).toBe(true);
    }
  });
  it("touched while the answer was on its way: it waits, until the screen has been still for IDLE_MS", async () => {
    expect(order((await leftOpen({ touchDuring: 4000 })).r)[0]).toBe("p00");
    expect(order((await leftOpen({ touchDuring: IDLE_MS + 1 })).r)[0]).toBe("new1");
  });
  it("a Find box panel open on a row: nothing moves", async () => {
    const { r } = await leftOpen({ box: true });
    expect(has(r, "findbox-panel-p01")).toBe(true);
    expect(order(r)[0]).toBe("p00");
  });
  it("a slow answer is waited for, never overtaken by the next check", async () => {
    expect((await leftOpen({ slow: true })).asked).toBe(1);
  });
});
