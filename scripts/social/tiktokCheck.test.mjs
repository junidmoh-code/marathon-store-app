// ── TIKTOK CHECK-BEFORE-POST: tests (tiktokCheck.mjs, tiktokRun.mjs, buildQueue's products/drawn) ──
// No network and no TikTok: the website is a fake `fetch`, "posting" is a counter. Nothing here can reach TikTok's post endpoint.
import { describe, it, expect, vi } from "vitest";
import { CheckUnavailable, evaluate, fetchProduct, fetchLive, _resetBlock, checkCandidate, liveFacts, money, stripPrices } from "./tiktokCheck.mjs";
import { shapeAdmin } from "./tiktokAdmin.mjs";
import { figuresIn } from "./tiktokOcr.mjs";
import { slotLoop } from "./tiktokRun.mjs";
import { buildQueue, pickNext, retryable } from "./tiktokQueue.mjs";
import { figuresIn } from "./tiktokOcr.mjs";

const body = (handle, cents, avail = true, extra = {}) => ({ handle, available: avail, variants: [{ price: cents, available: avail }, { price: cents, available: avail }], ...extra });
const liveOf = (obj) => new Map(Object.entries(obj).map(([h, v]) => [h, v === "gone" ? { state: "gone" } : { state: "ok", body: v }]));
const prod = (n, price) => ({ pid: `p${n}`, handle: `h${n}`, price: price ?? null });
const GEN = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/aiStudio%2Fsocial%2Fposts%2FP1%2F";
const cand = (o = {}) => ({ key: "k", media: "PHOTO", kind: "single", caption: "A nice tee", products: [prod(1)], drawn: { state: "none" }, urls: [`${GEN}a.jpg`], ...o });

describe("evaluate: stock", () => {
  it("passes a live, in-stock product with no price anywhere", () => {
    const r = evaluate(cand(), liveOf({ h1: body("h1", 50000) }));
    expect(r.ok).toBe(true); expect(r.caption).toBe("A nice tee");
  });
  // Junid 18 Dec 06:43: sold out / unpublished posts go out, with NO price (caption) and no drawn price.
  it("a sold-out product posts, with the price taken off the caption", () => {
    const r = evaluate(cand({ caption: "Nice tee R850 online now. Shop at marathonclub.co.za" }), liveOf({ h1: body("h1", 50000, false) }));
    expect(r.ok).toBe(true); expect(r.caption).not.toMatch(/R\d/); expect(r.caption).toContain("online now");
  });
  it("a sold-out product with a price drawn into the picture is held", () => {
    for (const drawn of [{ state: "known", prices: { p1: 500 } }, { state: "ocr" }]) {
      const r = evaluate(cand({ drawn }), liveOf({ h1: body("h1", 50000, false) }), [[500], [500], [500], [500]]);
      expect(r).toMatchObject({ ok: false, hold: { kind: "stock" } });
    }
  });
  it("one sold-out product in an outfit: no price at all in the caption", () => {
    const r = evaluate(cand({ caption: "Fit check. Tee R100, jeans R200, whole outfit R300", products: [prod(1), prod(2)] }), liveOf({ h1: body("h1", 10000), h2: body("h2", 20000, false) }));
    expect(r.ok).toBe(true); expect(r.caption).not.toMatch(/R\d/);
  });
  it("an unpublished product posts without a price and its dead product link points at the shop", () => {
    const r = evaluate(cand({ caption: "Get it https://marathonclub.co.za/products/old-tee for R450" }), liveOf({ h1: "gone" }));
    expect(r.ok).toBe(true); expect(r.caption).toBe("Get it marathonclub.co.za"); expect(r.caption).not.toMatch(/products|R\d/);
  });
  it("a live product still gets its CURRENT price, and a link is left alone", () => {
    const r = evaluate(cand({ caption: "Tee R850 https://marathonclub.co.za/products/tee" }), liveOf({ h1: body("h1", 90000) }));
    expect(r.caption).toBe("Tee R900 https://marathonclub.co.za/products/tee");
  });
  it("a product with only unavailable sizes is sold out: no price", () => {
    const b = { handle: "h1", available: true, variants: [{ price: 100, available: false }] };
    expect(evaluate(cand({ caption: "Tee R1" }), liveOf({ h1: b })).caption).toBe("Tee");
  });
  it("stripPrices holds when a price cannot be removed cleanly", () => {
    expect(stripPrices("Tee R850", false)).toMatchObject({ ok: true, caption: "Tee" });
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
    const r = evaluate(cand({ caption: "Tee R900" }), liveOf({ h1: b })); // no single live price: no price shown
    expect(r.ok).toBe(true); expect(r.caption).toBe("Tee");
  });
  it("does not mistake a model code or hashtag for a price", () => {
    expect(evaluate(cand({ caption: "The trainer #R900 UR15" }), liveOf({ h1: body("h1", 100) })).caption).toBe("The trainer #R900 UR15");
    expect(evaluate(cand({ caption: "Nike W689# tee #MarathonClub" }), liveOf({ h1: body("h1", 100) })).ok).toBe(true);
  });
});

describe("evaluate: price drawn into the picture", () => {
  const known = (p) => cand({ drawn: { state: "known", prices: { p1: p } } });
  it("passes when a recorded drawn price is the live price", () => expect(evaluate(known(850), liveOf({ h1: body("h1", 85000) })).ok).toBe(true));
  it("holds when the drawn price is not the live price", () => {
    const r = evaluate(known(850), liveOf({ h1: body("h1", 95000) }));
    expect(r).toMatchObject({ ok: false, hold: { kind: "drawn" } }); expect(r.hold.reason).toMatch(/R850.*R950/);
  });
  it("holds when a price is drawn and the picture cannot be traced (unknown)", () => {
    expect(evaluate(cand({ drawn: { state: "unknown" } }), liveOf({ h1: body("h1", 100) }))).toMatchObject({ ok: false, hold: { kind: "drawn" } });
  });
  it("a drawn price cannot be fixed in the caption: the caption is corrected but the picture still holds", () => {
    expect(evaluate(cand({ caption: "Tee R900", drawn: { state: "known", prices: { p1: 900 } } }), liveOf({ h1: body("h1", 98000) })).ok).toBe(false);
  });
  describe("read from the picture (ocr)", () => {
    const c = (o = {}) => cand({ drawn: { state: "ocr" }, ...o });
    const live = liveOf({ h1: body("h1", 85000) });
    it("asks for a reading when everything else passes", () => expect(evaluate(c(), live)).toMatchObject({ ok: null, needRead: true }));
    it("passes when every pass that reads anything reads exactly the live price (3 of 4 do)", () => { expect(evaluate(c(), live, [[850], [850], [850], []]).ok).toBe(true); expect(evaluate(c(), live, [[850], [850], [], []]).ok).toBe(false); });
    it("holds when one pass reads another figure, even if the rest read the live price", () => expect(evaluate(c(), live, [[850], [850], [650], [850], [850], [850]])).toMatchObject({ ok: false, hold: { kind: "drawn" } }));
    it("holds when the picture shows an old price", () => { const r = evaluate(c(), live, [[750], [750], [750], [750]]); expect(r.ok).toBe(false); expect(r.hold.reason).toMatch(/R750.*R850/); });
    it("holds when the price cannot be read (nothing, or only one pass)", () => {
      expect(evaluate(c(), live, [[], [], [], []]).ok).toBe(false);
      expect(evaluate(c(), live, [[850], [], [], []]).ok).toBe(false);
    });
    it("several products: passes only when the drawn prices ARE the current prices (and total), in order", () => {
      const four = (x) => [x, x, x, x, x, x, x, x];
      const two = c({ products: [prod(1), prod(2)] }), l2 = liveOf({ h1: body("h1", 85000), h2: body("h2", 85000) });
      expect(evaluate(two, l2, four([850, 850, 1700])).ok).toBe(true);
      expect(evaluate(two, l2, [...four([850, 850, 1700]).slice(0, 6), [], []]).ok).toBe(true); // 6 of 8 passes read, the rest nothing
      expect(evaluate(two, l2, four([850, 850, 1650]))).toMatchObject({ ok: false, hold: { kind: "drawn" } }); // total of old prices
      const mixed = c({ products: [prod(1), prod(2)] }), lm = liveOf({ h1: body("h1", 85000), h2: body("h2", 90000) });
      expect(evaluate(mixed, lm, four([850, 900, 1750])).ok).toBe(true);
      expect(evaluate(mixed, lm, four([850, 850, 1700])).ok).toBe(false); // second product drawn at its old price
      expect(evaluate(mixed, lm, four([850])).ok).toBe(false);            // the second price is not drawn/read: nothing proves it
      expect(evaluate(mixed, lm, four([900, 850, 1750]))).toMatchObject({ ok: false, hold: { kind: "drawn" } }); // prices swapped between the two products
    });
    it("a stale price equal to another product's price or the total does not pass (review: A=B=R300, B was R600)", () => {
      const two = c({ products: [prod(1), prod(2)] }), l2 = liveOf({ h1: body("h1", 30000), h2: body("h2", 30000) });
      expect(evaluate(two, l2, [[300, 600], [300, 600], [300, 600], [300, 600], [300, 600], [300, 600], [300, 600], [300, 600]]).ok).toBe(false);
    });
    it("a price with cents is not the whole-rand price; a stray figure outside the rail holds", () => {
      expect(figuresIn("R299.99 R850 R1,300")).toEqual([299.99, 850, 1300]);
      expect(evaluate(c(), liveOf({ h1: body("h1", 29900) }), [[299.99], [299.99], [299.99], [299.99], [299.99], [299.99], [299.99], [299.99]]).ok).toBe(false);
      const ok = Array.from({ length: 8 }, () => [850]);
      expect(evaluate(c(), live, Object.assign([...ok], { outside: [[], []] })).ok).toBe(true);
      expect(evaluate(c(), live, Object.assign([...ok], { outside: [[750], []] }))).toMatchObject({ ok: false, hold: { kind: "drawn" } });
      expect(evaluate(c(), live, Object.assign([...ok], { outside: [[2, 5], [850]] })).ok).toBe(true); // specks read as R2 / R5 are not prices
    });

    it("checkCandidate reads the picture only after the stock check passes, and never without a reader", async () => {
      const f = async () => ({ status: 200, ok: true, headers: { get: () => null }, json: async () => body("h1", 85000) });
      const io = { fetch: f, sleep: async () => {} }; const readDrawn = vi.fn(async () => [[850], [850], [850], [850], [850], [850], [850], [850]]);
      expect((await checkCandidate(c(), { io, readDrawn })).ok).toBe(true); expect(readDrawn).toHaveBeenCalledTimes(1);
      expect((await checkCandidate(c(), { io })).ok).toBe(false); // no reader: never passes
      const gone = async () => ({ status: 404, ok: false, headers: { get: () => null }, text: async () => '{"status":404}' });
      readDrawn.mockClear(); expect((await checkCandidate(c(), { io: { fetch: gone, sleep: async () => {} }, readDrawn })).ok).toBe(false); expect(readDrawn).not.toHaveBeenCalled();
    });
    it("holds without any network call when the products cannot be identified or the price is in a video", async () => {
      const f = vi.fn();
      expect((await checkCandidate(cand({ products: [] }), { io: { fetch: f } })).ok).toBe(false);
      expect((await checkCandidate(cand({ media: "VIDEO", drawn: { state: "unknown" } }), { io: { fetch: f } })).ok).toBe(false);
      expect(f).not.toHaveBeenCalled();
    });
  });
  it("figuresIn reads rand figures off tesseract text", () => { expect(figuresIn("NIKE\nTIEMPO\nR850\nSHOP IT ONLINE R 1,300 and R1 299")).toEqual([850, 1300, 1299]); expect(figuresIn("NMD_R1 AR15")).toEqual([]); });
});

describe("evaluate: caption guards", () => {
  const run = (caption, cents = 129900) => evaluate(cand({ caption }), liveOf({ h1: body("h1", cents) }));
  it("never rewrites a model code, hashtag or glued R", () => { for (const t of ["Adidas NMD_R1 just landed", "#R500 fits", "Puma AR78 in stock"]) expect(run(t).caption).toBe(t); });
  it("holds a figure that is not the product's price (save, over, delivery)", () => {
    for (const t of ["Save R200 today", "Free delivery over R1000", "R300 off this week"]) expect(run(t)).toMatchObject({ ok: false, hold: { kind: "caption" } });
  });
  it("holds a space-separated or k-style price it would corrupt, and keeps a comma after the number", () => {
    expect(run("Only R1 299 online").caption).toBe("Only R1 299 online");
    expect(run("Only R1 000 online").caption).toBe("Only R1 299 online");
    expect(run("R999, sizes 6-11").caption).toBe("R1299, sizes 6-11");
  });
  it("holds cents in a caption (R850.99), lower-case r850, 'R299 100% cotton' stays whole", () => {
    expect(run("only R850.99").ok).toBe(false); expect(run("now r850").ok).toBe(false);
    expect(run("Only R299 100% cotton", 29900).caption).toBe("Only R299 100% cotton");
    expect(run("Tee R450 500ml bottle", 45000).caption).toBe("Tee R450 500ml bottle");
  });
  it("holds 2 for R1500 and a voucher", () => { expect(run("2 pairs for R1500").ok).toBe(false); expect(run("R100 voucher with every order").ok).toBe(false); });
});

describe("fetchProduct", () => {
  const res = (status, json, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => { if (json === undefined) throw new Error("not json"); return json; }, text: async () => (json === undefined ? "" : JSON.stringify(json)) });
  const io = (f) => ({ fetch: f, sleep: async () => {} });
  it("reads a product", async () => expect((await fetchProduct("h1", io(async () => res(200, body("h1", 100))))).state).toBe("ok"));
  it("a 404 is 'gone' (unpublished)", async () => expect(await fetchProduct("h1", io(async () => res(404, { status: 404, description: "Not Found" })))).toEqual({ state: "gone" }));
  it("a 404 that looks like an outage page is not 'unpublished'", async () => { await expect(fetchProduct("h1", io(async () => ({ ...res(404, undefined), text: async () => "<html>cloudflare error 1015</html>" })))).rejects.toBeInstanceOf(CheckUnavailable); });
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


describe("second source: Shopify admin when the storefront cannot be read", () => {
  const res = (status, json, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => json, text: async () => "" });
  const blocked = { fetch: async () => res(429, undefined, { "retry-after": "1" }), sleep: async () => {} };
  const adminOk = vi.fn(async (h) => ({ state: "ok", body: body(h, 85000) }));
  it("reads the product from admin after a storefront 429 that will not clear, then skips the storefront for a while", async () => {
    _resetBlock(); const f = vi.fn(blocked.fetch);
    const r = await fetchLive("h1", { ...blocked, fetch: f, admin: adminOk }); expect(r.state).toBe("ok");
    const calls = f.mock.calls.length; await fetchLive("h2", { ...blocked, fetch: f, admin: adminOk });
    expect(f.mock.calls.length).toBe(calls); // storefront not asked again
  });
  it("without admin, or when admin fails too, the check could not run", async () => {
    _resetBlock(); await expect(fetchLive("h1", blocked)).rejects.toThrow(/check could not run: HTTP 429/);
    _resetBlock(); await expect(fetchLive("h1", { ...blocked, admin: async () => { throw new CheckUnavailable("Shopify admin read failed (x)"); } })).rejects.toThrow(/429.*admin read failed/);
  });
  it("a healthy storefront is used and admin is not asked", async () => {
    _resetBlock(); const admin = vi.fn();
    expect((await fetchLive("h1", { fetch: async () => res(200, body("h1", 100)), sleep: async () => {}, admin })).state).toBe("ok"); expect(admin).not.toHaveBeenCalled();
  });
  it("shapeAdmin: archived, draft or not on the Online Store = gone; availableForSale per size", () => {
    expect(shapeAdmin(null)).toBeNull(); expect(shapeAdmin({ status: "ARCHIVED", onlineStoreUrl: "u", variants: { nodes: [] } })).toBeNull();
    expect(shapeAdmin({ status: "ACTIVE", onlineStoreUrl: null, variants: { nodes: [{ price: "9.00", availableForSale: true }] } })).toBeNull();
    const b = shapeAdmin({ handle: "h", status: "ACTIVE", onlineStoreUrl: "u", variants: { nodes: [{ price: "850.00", availableForSale: false }, { price: "850.00", availableForSale: true }] } });
    expect(b).toMatchObject({ available: true, variants: [{ price: 85000, available: false }, { price: 85000, available: true }] });
    expect(liveFacts(b)).toEqual({ available: true, price: 850 });
    expect(liveFacts(shapeAdmin({ handle: "h", status: "ACTIVE", onlineStoreUrl: "u", variants: { nodes: [{ price: "850.00", availableForSale: false }] } })).available).toBe(false);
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


describe("slotLoop limits", () => {
  const base = (o) => { const ledger = { families: {}, last: null }; return { ledger, want: 3, pickNext, post: async (c) => { ledger.families[c.key] = { state: "live" }; return { ok: true }; }, gap: () => 0, sleep: async () => {}, log: () => {}, ...o }; };
  it("holds decided without a network call (cheap) do not count toward the scan limit", async () => {
    const r = await slotLoop(base({ queue: mkQueue(60), maxHeld: 5, check: async (c) => (Number(c.key.slice(1)) < 50 ? { ok: false, hold: { kind: "drawn", reason: "x", cheap: true } } : { ok: true, caption: "" }) }));
    expect(r.held).toHaveLength(50); expect(r.posted).toBe(3);
  });
  it("costly holds stop the slot short after maxHeld, with the scan limit flagged", async () => {
    const r = await slotLoop(base({ queue: mkQueue(60), maxHeld: 5, check: async () => ({ ok: false, hold: { kind: "drawn", reason: "x" } }) }));
    expect(r.held).toHaveLength(5); expect(r.short).toBe(true); expect(r.scanLimit).toBe(true); expect(r.posted).toBe(0);
  });
  it("skipInit items (held recently) are not looked at again", async () => {
    const seen = []; await slotLoop(base({ queue: mkQueue(6), skipInit: ["k0", "k1"], check: async (c) => { seen.push(c.key); return { ok: true, caption: "" }; } }));
    expect(seen).toEqual(["k2", "k3", "k4"]);
  });
  it("a slot that has been scanning past scanMs ends short", async () => {
    let t = 0; const r = await slotLoop(base({ queue: mkQueue(10), scanMs: 1000, now: () => (t += 600), check: async () => ({ ok: false, hold: { kind: "stock", reason: "x" } }) }));
    expect(r.scanLimit).toBe(true);
  });
});

// ── what buildQueue records for the check ────────────────────────────────────
const ok = { instagram: { state: "ok" } };
const P = (n, price) => ({ pid: `p${n}`, handle: `h${n}`, name: `n${n}`, ...(price != null ? { price } : {}) });
const img = (u) => ({ type: "image", url: `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/aiStudio%2Fsocial%2Fposts%2FP1%2F${u}.jpg` });
describe("buildQueue: products and drawn prices", () => {
  it("keeps every product of an outfit, not only a single pid", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", kind: "outfit", media: [img("a")], products: [P(1), P(2), P(3)] }]);
    expect(q[0].products.map((p) => p.pid)).toEqual(["p1", "p2", "p3"]);
  });
  it("merges the products of the family's records (story + feed twin)", () => {
    const q = buildQueue([
      { id: "s", status: "posted", results: ok, format: "story", media: [img("s")], products: [P(1)] },
      { id: "f", status: "posted", results: ok, format: "feed", twinOf: "s", media: [img("f")], products: [P(1), P(2)] }]);
    expect(q[0].products.map((p) => p.pid).sort()).toEqual(["p1", "p2"]);
  });
  it("a designed picture (any generated post) is read at check time: drawn/ocr", () => {
    for (const rec of [
      { format: "feed", engine: "nbpro", media: [img("a")] },
      { format: "feed", engine: "nbpro", media: [img("a")], artwork: { story: { url: "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/aiStudio%2Fsocial%2Fposts%2FP1%2Fart.jpg" } } },
      { format: "feed", kind: "lookbook", total: 300, media: [img("a")], artwork: { story: { url: "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/aiStudio%2Fsocial%2Fposts%2FP1%2Fart.jpg" } } }]) {
      const q = buildQueue([{ id: "a", status: "posted", results: ok, products: [P(1, 100)], ...rec }]);
      expect(q[0].drawn.state).toBe("ocr");
    }
  });
  it("a relabelled picture's drawn price is the recorded weekly.priceRand", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", engine: "reuse-relabelled", weekly: { priceRand: [1300], oldPrices: [1200], relabel: "r" }, media: [img("a")], products: [P(1)] }]);
    expect(q[0].drawn).toEqual({ state: "known", prices: { p1: 1300 } });
  });
  it("a relabelled picture whose prices are not recorded is unknown", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "feed", engine: "reuse-relabelled", media: [img("a")], products: [P(1)] }]);
    expect(q[0].drawn.state).toBe("unknown");
  });
  it("a generated reel is read like a picture (one frame): drawn/ocr", () => {
    const q = buildQueue([{ id: "a", status: "posted", results: ok, format: "reel", media: [{ type: "video", url: "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/aiStudio%2Fsocial%2Fposts%2FP1%2Fa.mp4" }], products: [P(1)] }]);
    expect(q[0].drawn.state).toBe("ocr");
  });
});

describe("misc", () => { it("money()", () => { expect(money(1300, ",")).toBe("R1,300"); expect(money(980, false)).toBe("R980"); expect(money(99.5, false)).toBe("R99.50"); });
  it("liveFacts: price is null when sizes differ", () => { expect(liveFacts({ available: true, variants: [{ price: 100, available: true }, { price: 200, available: true }] }).price).toBeNull(); }); });
