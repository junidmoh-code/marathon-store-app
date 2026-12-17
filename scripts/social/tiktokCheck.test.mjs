// ── TIKTOK CHECK-BEFORE-POST: tests (tiktokCheck.mjs, tiktokRun.mjs, buildQueue's products/drawn) ──
// No network and no TikTok: the website is a fake `fetch`, "posting" is a counter. Nothing here can reach TikTok's post endpoint.
import { describe, it, expect, vi } from "vitest";
import { CheckUnavailable, evaluate, fetchProduct, checkCandidate, liveFacts, money } from "./tiktokCheck.mjs";
import { slotLoop } from "./tiktokRun.mjs";
import { buildQueue, pickNext, retryable } from "./tiktokQueue.mjs";

const body = (handle, cents, avail = true, extra = {}) => ({ handle, available: avail, variants: [{ price: cents, available: avail }, { price: cents, available: avail }], ...extra });
const liveOf = (obj) => new Map(Object.entries(obj).map(([h, v]) => [h, v === "gone" ? { state: "gone" } : { state: "ok", body: v }]));
const prod = (n, price) => ({ pid: `p${n}`, handle: `h${n}`, price: price ?? null });
const cand = (o = {}) => ({ key: "k", media: "PHOTO", kind: "single", caption: "A nice tee", products: [prod(1)], drawn: { state: "none" }, ...o });

describe("evaluate: stock", () => {
  it("passes a live, in-stock product with no price anywhere", () => {
    const r = evaluate(cand(), liveOf({ h1: body("h1", 50000) }));
    expect(r.ok).toBe(true); expect(r.caption).toBe("A nice tee");
  });
  it("holds a sold-out product (kind stock)", () => {
    const r = evaluate(cand(), liveOf({ h1: body("h1", 50000, false) }));
    expect(r).toMatchObject({ ok: false, hold: { kind: "stock" } });
  });
  it("one sold-out product holds the whole outfit", () => {
    const r = evaluate(cand({ products: [prod(1), prod(2), prod(3)] }), liveOf({ h1: body("h1", 100), h2: body("h2", 100, false), h3: body("h3", 100) }));
    expect(r).toMatchObject({ ok: false, hold: { kind: "stock" } }); expect(r.hold.reason).toMatch(/p2/);
  });
  it("holds an unpublished product (404)", () => {
    expect(evaluate(cand(), liveOf({ h1: "gone" }))).toMatchObject({ ok: false, hold: { kind: "stock" } });
  });
  it("a product with only unavailable sizes is sold out", () => {
    const b = { handle: "h1", available: true, variants: [{ price: 100, available: false }] };
    expect(evaluate(cand(), liveOf({ h1: b })).ok).toBe(false);
  });
});

describe("evaluate: unknown product", () => {
  it("holds when no products are recorded", () => expect(evaluate(cand({ products: [] }), liveOf({}))).toMatchObject({ ok: false, hold: { kind: "unknown" } }));
  it("holds when one product has no handle", () => expect(evaluate(cand({ products: [prod(1), { pid: "p2", handle: null }] }), liveOf({ h1: body("h1", 100) }))).toMatchObject({ ok: false, hold: { kind: "unknown" } }));
  it("holds when one product has no pid", () => expect(evaluate(cand({ products: [{ pid: null, handle: "h9" }] }), liveOf({}))).toMatchObject({ ok: false, hold: { kind: "unknown" } }));
});

describe("evaluate: price in the caption", () => {
  it("replaces the price of a single product", () => {
    const r = evaluate(cand({ caption: "Tee — R900\nonline now." }), liveOf({ h1: body("h1", 98000) }));
    expect(r).toMatchObject({ ok: true, caption: "Tee — R980\nonline now.", changes: [{ from: "R900", to: "R980" }] });
  });
  it("keeps the comma style: R1,300 -> R1,450", () => {
    const r = evaluate(cand({ caption: "Shoe — R1,300 online" }), liveOf({ h1: body("h1", 145000) }));
    expect(r.caption).toBe("Shoe — R1,450 online");
  });
  it("leaves a caption alone when the price is already current", () => {
    const r = evaluate(cand({ caption: "Tee — R900" }), liveOf({ h1: body("h1", 90000) }));
    expect(r).toMatchObject({ ok: true, caption: "Tee — R900", changes: [] });
  });
  it("outfit total: the sum of the current prices", () => {
    const c = cand({ caption: "The whole fit for R1350 total", products: [prod(1), prod(2), prod(3)] });
    const r = evaluate(c, liveOf({ h1: body("h1", 50000), h2: body("h2", 60000), h3: body("h3", 38000) }));
    expect(r).toMatchObject({ ok: true, caption: "The whole fit for R1480 total" });
  });
  it("holds a caption with per-product prices it cannot place (R750 and R600 on 3 products)", () => {
    const c = cand({ caption: "Sneaker (R750) and sweatshirt (R600) with a scent", products: [prod(1), prod(2), prod(3)] });
    const r = evaluate(c, liveOf({ h1: body("h1", 80000), h2: body("h2", 60000), h3: body("h3", 30000) }));
    expect(r).toMatchObject({ ok: false, hold: { kind: "caption" } });
  });
  it("passes several caption prices that are all current", () => {
    const c = cand({ caption: "Sneaker (R750) and sweatshirt (R600)", products: [prod(1), prod(2)] });
    expect(evaluate(c, liveOf({ h1: body("h1", 75000), h2: body("h2", 60000) })).ok).toBe(true);
  });
  it("holds a price written a way we cannot correct (R1.2k, 900 rand)", () => {
    expect(evaluate(cand({ caption: "only R1.2k" }), liveOf({ h1: body("h1", 100000) })).ok).toBe(false);
    expect(evaluate(cand({ caption: "just 900 rand" }), liveOf({ h1: body("h1", 90000) })).ok).toBe(false);
  });
  it("holds when sizes are priced differently and the caption has a price", () => {
    const b = { handle: "h1", available: true, variants: [{ price: 90000, available: true }, { price: 110000, available: true }] };
    expect(evaluate(cand({ caption: "Tee R900" }), liveOf({ h1: b }))).toMatchObject({ ok: false, hold: { kind: "price" } });
  });
  it("does not mistake a model code or hashtag for a price", () => {
    expect(evaluate(cand({ caption: "The R15 trainer #R900 UR15" }), liveOf({ h1: body("h1", 100) })).ok).toBe(false); // R15 stand-alone is a price token: held, never guessed
    expect(evaluate(cand({ caption: "Nike W689# tee #MarathonClub" }), liveOf({ h1: body("h1", 100) })).ok).toBe(true);
  });
});

describe("evaluate: price drawn into the picture", () => {
  const drawnOne = (p) => cand({ drawn: { state: "known", prices: { p1: p } } });
  it("passes when the drawn price is the live price", () => expect(evaluate(drawnOne(850), liveOf({ h1: body("h1", 85000) })).ok).toBe(true));
  it("holds when the drawn price is not the live price", () => {
    const r = evaluate(drawnOne(850), liveOf({ h1: body("h1", 95000) }));
    expect(r).toMatchObject({ ok: false, hold: { kind: "drawn" } }); expect(r.hold.reason).toMatch(/R850.*R950/);
  });
  it("holds when a price is drawn and its value is unknown", () => {
    expect(evaluate(cand({ drawn: { state: "unknown" } }), liveOf({ h1: body("h1", 100) }))).toMatchObject({ ok: false, hold: { kind: "drawn" } });
  });
  it("holds when the drawn outfit total is stale even if each piece matches", () => {
    const c = cand({ products: [prod(1), prod(2)], drawn: { state: "known", prices: { p1: 100, p2: 200 }, total: 350 } });
    expect(evaluate(c, liveOf({ h1: body("h1", 10000), h2: body("h2", 20000) }))).toMatchObject({ ok: false, hold: { kind: "drawn" } });
  });
  it("a drawn price cannot be fixed in the caption: a caption price is corrected but the picture still holds", () => {
    const c = cand({ caption: "Tee R900", drawn: { state: "known", prices: { p1: 900 } } });
    expect(evaluate(c, liveOf({ h1: body("h1", 98000) })).ok).toBe(false);
  });
});

describe("fetchProduct", () => {
  const res = (status, json, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => { if (json === undefined) throw new Error("not json"); return json; } });
  const io = (f) => ({ fetch: f, sleep: async () => {} });
  it("reads a product", async () => expect((await fetchProduct("h1", io(async () => res(200, body("h1", 100))))).state).toBe("ok"));
  it("404 with Shopify's JSON is 'gone' (unpublished)", async () => expect(await fetchProduct("h1", io(async () => res(404, { status: 404, description: "Not Found" })))).toEqual({ state: "gone" }));
  it("404 that is not Shopify's JSON is an outage, not 'unpublished'", async () => { await expect(fetchProduct("h1", io(async () => res(404, undefined)))).rejects.toBeInstanceOf(CheckUnavailable); });
  it("a 429 that clears is retried", async () => { let n = 0; const r = await fetchProduct("h1", io(async () => (++n < 3 ? res(429, undefined, { "retry-after": "1" }) : res(200, body("h1", 100))))); expect(r.state).toBe("ok"); expect(n).toBe(3); });
  it("a 429 that never clears means the check could not run", async () => { await expect(fetchProduct("h1", io(async () => res(429, undefined)))).rejects.toThrow(/check could not run: HTTP 429/); });
  it("a 503 or a timeout means the check could not run", async () => {
    await expect(fetchProduct("h1", io(async () => res(503, undefined)))).rejects.toThrow(/HTTP 503/);
    await expect(fetchProduct("h1", io(async () => { throw Object.assign(new Error("The operation was aborted"), { name: "TimeoutError" }); }))).rejects.toThrow(/timeout/);
  });
  it("an unreadable 200 (HTML, empty body, no variants) means the check could not run", async () => {
    await expect(fetchProduct("h1", io(async () => res(200, undefined)))).rejects.toBeInstanceOf(CheckUnavailable);
    await expect(fetchProduct("h1", io(async () => res(200, { handle: "h1" })))).rejects.toBeInstanceOf(CheckUnavailable);
  });
  it("is retryable by the slot's short-outage rule", () => { expect(retryable("check could not run: HTTP 503")).toBe(true); expect(retryable("check could not run: timeout")).toBe(true); });
});

describe("checkCandidate reads every product fresh when no cache is given", () => {
  it("fetches each distinct handle once per check", async () => {
    const f = vi.fn(async (u) => { const h = decodeURIComponent(u.match(/products\/(.+)\.js/)[1]); return { status: 200, ok: true, headers: { get: () => null }, json: async () => body(h, 100) }; });
    const c = cand({ products: [prod(1), prod(2), prod(1)] });
    const r = await checkCandidate(c, { io: { fetch: f, sleep: async () => {} } });
    expect(r.ok).toBe(true); expect(f).toHaveBeenCalledTimes(2);
    await checkCandidate(c, { io: { fetch: f, sleep: async () => {} } }); expect(f).toHaveBeenCalledTimes(4); // a second check re-reads
  });
});

// ── the slot loop ────────────────────────────────────────────────────────────
const mkQueue = (n) => Array.from({ length: n }, (_, i) => ({ key: `k${i}`, media: "PHOTO", at: i, caption: "", products: [prod(i)], drawn: { state: "none" } }));
const loopOf = (queue, { bad = new Set(), down = null, want = 3 } = {}) => {
  const posted = [], ledger = { families: {}, last: null }; let checks = 0;
  const check = async (c) => { checks++; if (down && checks >= down) throw new CheckUnavailable("HTTP 503"); return bad.has(c.key) ? { ok: false, hold: { kind: "stock", reason: `${c.key} sold out` } } : { ok: true, caption: c.caption }; };
  const post = async (c) => { posted.push(c.key); ledger.families[c.key] = { state: "live" }; return { ok: true, abort: false }; };
  const p = slotLoop({ queue, ledger, want, pickNext, check, post, gap: () => 0, sleep: async () => {}, log: () => {} });
  return { p, posted, checks: () => checks };
};

describe("slotLoop", () => {
  it("posts 3 when everything is good", async () => { const t = loopOf(mkQueue(10)); const r = await t.p; expect(r.posted).toBe(3); expect(t.posted).toEqual(["k0", "k1", "k2"]); });
  it("several bad items in a row still give 3 posts (holds do not use up the tries)", async () => {
    const t = loopOf(mkQueue(30), { bad: new Set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `k${i}`)) });
    const r = await t.p; expect(r.posted).toBe(3); expect(t.posted).toEqual(["k12", "k13", "k14"]); expect(r.held).toHaveLength(12);
  });
  it("fewer than 3 good items: posts the good ones and says short", async () => {
    const t = loopOf(mkQueue(5), { bad: new Set(["k0", "k1", "k2", "k4"]) }); const r = await t.p;
    expect(t.posted).toEqual(["k3"]); expect(r.posted).toBe(1); expect(r.short).toBe(true); expect(r.checkFailed).toBeUndefined();
  });
  it("API down before the first post: nothing posted, run stopped, reason kept", async () => {
    const t = loopOf(mkQueue(5), { down: 1 }); const r = await t.p;
    expect(t.posted).toEqual([]); expect(r.posted).toBe(0); expect(r.checkFailed).toMatch(/check could not run: HTTP 503/); expect(r.stopped).toBeTruthy();
  });
  it("API down between posts: the ones already posted stand, no more go out", async () => {
    const t = loopOf(mkQueue(5), { down: 2 }); const r = await t.p;
    expect(t.posted).toEqual(["k0"]); expect(r.posted).toBe(1); expect(r.checkFailed).toBeTruthy();
  });
  it("the post step re-checks right before posting: a hold there is taken as a hold, a failed check stops the run", async () => {
    const ledger = { families: {}, last: null }, posted = [];
    let n = 0;
    const post = async (c) => { n++; if (n === 1) return { ok: false, abort: false, held: { kind: "stock", reason: "sold out meanwhile" } }; if (n === 3) return { ok: false, abort: true, checkFailed: true, reason: "check could not run: timeout" }; posted.push(c.key); ledger.families[c.key] = { state: "live" }; return { ok: true, abort: false }; };
    const r = await slotLoop({ queue: mkQueue(10), ledger, want: 3, pickNext, check: async (c) => ({ ok: true, caption: c.caption }), post, gap: () => 0, sleep: async () => {}, log: () => {} });
    expect(r.held).toHaveLength(1); expect(posted).toEqual(["k1"]); expect(r.checkFailed).toMatch(/timeout/);
  });
  it("a check that could not run never lets the post step run for that item", async () => {
    const post = vi.fn(); const r = await slotLoop({ queue: mkQueue(3), ledger: { families: {} }, want: 3, pickNext, check: async () => { throw new CheckUnavailable("HTTP 429"); }, post, gap: () => 0, sleep: async () => {}, log: () => {} });
    expect(post).not.toHaveBeenCalled(); expect(r.checkFailed).toBeTruthy();
  });
  it("a hold is never written to the ledger (a stock hold clears itself)", async () => {
    const ledger = { families: {}, last: null };
    await slotLoop({ queue: mkQueue(4), ledger, want: 1, pickNext, check: async (c) => (c.key === "k0" ? { ok: false, hold: { kind: "stock", reason: "x" } } : { ok: true, caption: "" }), post: async (c) => { ledger.families[c.key] = { state: "live" }; return { ok: true }; }, gap: () => 0, sleep: async () => {}, log: () => {} });
    expect(ledger.families.k0).toBeUndefined();
    expect(pickNext(mkQueue(4), { families: { k1: { state: "live" } } }, null)?.key).toBe("k0"); // picked again once it is back in stock
  });
});

// ── what buildQueue records for the check ────────────────────────────────────
const ok = { instagram: { state: "ok" } };
const P = (n, price) => ({ pid: `p${n}`, handle: `h${n}`, name: `n${n}`, ...(price != null ? { price } : {}) });
const img = (u) => ({ type: "image", url: `https://x/${u}.jpg` });
describe("buildQueue: products and drawn prices", () => {
  it("keeps every product of an outfit, not only a single pid", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", kind: "outfit", media: [img("a")], products: [P(1), P(2), P(3)] }]);
    expect(q[0].products.map((p) => p.pid)).toEqual(["p1", "p2", "p3"]); expect(q[0].drawn.state).toBe("none");
  });
  it("merges the products of the family's records (story + feed twin)", () => {
    const q = buildQueue([
      { id: "s", status: "posted", results: ok, format: "story", media: [img("s")], products: [P(1)] },
      { id: "f", status: "posted", results: ok, format: "feed", twinOf: "s", media: [img("f")], products: [P(1), P(2)] }]);
    expect(q[0].products.map((p) => p.pid).sort()).toEqual(["p1", "p2"]);
  });
  it("a design-layer picture with no stored price is drawn/unknown", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", media: [img("a")], artwork: { story: { url: "https://x/art.jpg" } }, products: [P(1)] }]);
    expect(q[0].urls[0]).toBe("https://x/art.jpg"); expect(q[0].drawn.state).toBe("unknown");
  });
  it("a lookbook picture with stored prices and a total is drawn/known", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", kind: "lookbook", total: 300, media: [img("a")], artwork: { story: { url: "https://x/art.jpg" } }, products: [P(1, 100), P(2, 200)] }]);
    expect(q[0].drawn).toEqual({ state: "known", prices: { p1: 100, p2: 200 }, total: 300 });
  });
  it("a relabelled picture's drawn price is the recorded weekly.priceRand", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", engine: "reuse-relabelled", weekly: { priceRand: [1300], oldPrices: [1200], relabel: "r" }, media: [img("a")], products: [P(1)] }]);
    expect(q[0].drawn).toEqual({ state: "known", prices: { p1: 1300 } });
  });
  it("a reel carries no drawn price", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "reel", media: [{ type: "video", url: "https://x/a.mp4" }], products: [P(1)] }]);
    expect(q[0].drawn.state).toBe("none");
  });
  it("a plain studio render (no design layer) carries no drawn price", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", engine: "nbpro", media: [img("a")], products: [P(1)] }]);
    expect(q[0].drawn.state).toBe("none");
  });
});

describe("misc", () => { it("money()", () => { expect(money(1300, true)).toBe("R1,300"); expect(money(980, false)).toBe("R980"); expect(money(99.5, false)).toBe("R99.50"); });
  it("liveFacts: price is null when sizes differ", () => { expect(liveFacts({ available: true, variants: [{ price: 100, available: true }, { price: 200, available: true }] }).price).toBeNull(); }); });
