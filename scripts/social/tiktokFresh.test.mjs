// ── TIKTOK FRESH SUPPLY: tests (tiktokFresh.mjs). No network, no TikTok: the website is a fake fetch, "posting" a counter.
import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FreshStore, candidateFromEntry, freshCaption, freshQueue, markPosted, refill, FRESH_TARGET } from "./tiktokFresh.mjs";
import { CheckUnavailable, checkCandidate, _resetBlock } from "./tiktokCheck.mjs";
import { slotLoop } from "./tiktokRun.mjs";
import { pickNext } from "./tiktokQueue.mjs";

const mk = () => new FreshStore(mkdtempSync(join(tmpdir(), "fresh-")));
const web = (m) => ({ // fake storefront: m = { handle: { cents, avail } }; handles not in m answer 404
  fetch: async (url) => {
    const h = decodeURIComponent(/products\/(.+)\.js/.exec(url)[1]); const p = m[h];
    if (m.__down) return { status: 503, ok: false, headers: { get: () => null }, text: async () => "" };
    if (!p) return { status: 404, ok: false, headers: { get: () => null }, text: async () => "not found" };
    return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ handle: h, available: p.avail, variants: [{ price: p.cents, available: p.avail }, { price: p.cents, available: p.avail }] }) };
  },
  sleep: async () => {}, quick: false,
});
const check = (site) => (c) => checkCandidate(c, { io: web(site) });
const entryFor = (store, n, price = 850) => {
  const file = store.pictureFor(`p${n}`); writeFileSync(file, "x");
  return { key: `fresh-p${n}`, pid: `p${n}`, handle: `h${n}`, name: `Tee ${n}`, price, file, caption: freshCaption(`Tee ${n}`, price), madeAt: Date.now() + n };
};
const maker = (store, site) => async (prod) => { // stands in for tiktokFreshMake: live in-stock only, price = the live price
  const s = site[`h${prod.n}`]; if (!s || !s.avail) return { skip: "sold out" };
  return { entry: entryFor(store, prod.n, s.cents / 100) };
};
async function* prods(ns) { for (const n of ns) yield { pid: `p${n}`, n }; }
const site = (ns, cents = 85000) => Object.fromEntries(ns.map((n) => [`h${n}`, { cents, avail: true }]));

describe("a fresh post", () => {
  _resetBlock();
  it("is made from an in-stock product and records the exact price it draws", async () => {
    _resetBlock();
    const store = mk(), s = site([1]);
    const r = await refill({ store, target: 1, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1]), make: maker(store, s) } });
    expect(r).toMatchObject({ ready: 1, made: 1 });
    const [c] = freshQueue(store);
    expect(c.drawn).toEqual({ state: "known", prices: { p1: 850 } });
    expect(c.caption).toContain("R850"); expect(c.media).toBe("PHOTO"); expect(c.urls[0]).toMatch(/^file:\/\//);
  });
  it("is held when the product sells out after it was made", async () => {
    _resetBlock();
    const store = mk(); const e = entryFor(store, 2);
    const r = await checkCandidate(candidateFromEntry(e), { io: web({ h2: { cents: 85000, avail: false } }) });
    expect(r).toMatchObject({ ok: false, hold: { kind: "drawn" } }); // a price is drawn in the picture
  });
  it("is held when the price changed after it was made (the drawn price no longer matches)", async () => {
    _resetBlock();
    const store = mk(); const e = entryFor(store, 3, 850);
    const r = await checkCandidate(candidateFromEntry(e), { io: web({ h3: { cents: 90000, avail: true } }) });
    expect(r).toMatchObject({ ok: false, hold: { kind: "drawn" } }); expect(r.hold.reason).toMatch(/R850.*R900/);
  });
  it("is held when the product was unpublished (404)", async () => {
    _resetBlock();
    const store = mk(); const r = await checkCandidate(candidateFromEntry(entryFor(store, 4)), { io: web({}) });
    expect(r).toMatchObject({ ok: false, hold: { kind: "drawn" } });
  });
});

describe("the buffer", () => {
  it("refills to the target of 15 (never below 12) from live in-stock products only", async () => {
    _resetBlock();
    const store = mk(), ns = Array.from({ length: 40 }, (_, i) => i + 1), s = site(ns);
    for (const n of [2, 5, 9]) s[`h${n}`].avail = false; // sold out ones are skipped, not made
    const r = await refill({ store, deps: { check: check(s), excluded: () => new Set(["p1"]), products: () => prods(ns), make: maker(store, s) } });
    expect(r.ready).toBe(FRESH_TARGET); expect(r.ready).toBeGreaterThanOrEqual(12);
    const pids = freshQueue(store).map((c) => c.pid);
    expect(pids).not.toContain("p1"); expect(pids).not.toContain("p2"); expect(new Set(pids).size).toBe(15);
  });
  it("discards a picture whose price moved and does not count a sold-out one, then refills", async () => {
    _resetBlock();
    const store = mk(), ns = Array.from({ length: 30 }, (_, i) => i + 1), s = site(ns);
    await refill({ store, target: 5, deps: { check: check(s), excluded: () => new Set(), products: () => prods(ns), make: maker(store, s) } });
    s.h1.cents = 99000; s.h2.avail = false;
    const r = await refill({ store, target: 5, deps: { check: check(s), excluded: () => new Set(), products: () => prods(ns), make: maker(store, s) } });
    expect(r.ready).toBe(5); expect(r.discarded).toBe(2); // the moved price and the sold-out one (a price is drawn in it)
    const prices = Object.fromEntries(freshQueue(store).map((c) => [c.pid, c.drawn.prices[c.pid]]));
    expect(prices.p1).toBe(990); // made again at the new price
  });
  it("never makes a product twice once it was posted", async () => {
    _resetBlock();
    const store = mk(), s = site([1, 2]);
    await refill({ store, target: 1, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1, 2]), make: maker(store, s) } });
    markPosted(store, "fresh-p1");
    expect(existsSync(store.pictureFor("p1"))).toBe(false);
    const r = await refill({ store, target: 1, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1, 2]), make: maker(store, s) } });
    expect(freshQueue(store).map((c) => c.pid)).toEqual(["p2"]); expect(r.made).toBe(1);
  });
  it("API down: the refill stops, the buffer is kept as it was, nothing is dropped", async () => {
    _resetBlock();
    const store = mk(), s = site([1, 2, 3]);
    await refill({ store, target: 3, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1, 2, 3]), make: maker(store, s) } });
    const down = { ...s, __down: true };
    const r = await refill({ store, target: 3, deps: { check: check(down), excluded: () => new Set(), products: () => prods([]), make: maker(store, s) } });
    expect(r.unavailable).toMatch(/could not run/); expect(freshQueue(store)).toHaveLength(3);
  });
});

describe("a run", () => {
  const loop = (queue, s, posted, extra = {}) => slotLoop({
    queue, ledger: { families: {} }, want: 3, pickNext, log: () => {}, gap: () => 0, sleep: async () => {},
    check: check(s), post: async (c) => { posted.push(c.key); return { ok: true, abort: false }; }, ...extra,
  });
  it("reaches 3 from the fresh supply when the backlog is empty", async () => {
    _resetBlock();
    const store = mk(), s = site([1, 2, 3, 4, 5]); const posted = [];
    await refill({ store, target: 5, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1, 2, 3, 4, 5]), make: maker(store, s) } });
    s.h1.avail = false; // one sold out since: held, the next one takes its place
    const r = await loop(freshQueue(store), s, posted);
    expect(r.posted).toBe(3); expect(posted).toHaveLength(3); expect(posted).not.toContain("fresh-p1"); expect(r.held.map((h) => h.key)).toContain("fresh-p1");
  });
  it("API down: nothing is posted", async () => {
    _resetBlock();
    const store = mk(), s = site([1, 2, 3]); const posted = [];
    await refill({ store, target: 3, deps: { check: check(s), excluded: () => new Set(), products: () => prods([1, 2, 3]), make: maker(store, s) } });
    const r = await loop(freshQueue(store), { ...s, __down: true }, posted);
    expect(posted).toHaveLength(0); expect(r.checkFailed).toMatch(/could not run/); expect(r.posted).toBe(0);
  });
});
