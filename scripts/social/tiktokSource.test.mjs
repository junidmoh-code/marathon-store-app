// S106 (18 Dec 2026): TikTok posts only generated social content. Nothing here can reach TikTok's post endpoint:
// the slot loop is given fake check/post functions and the checker a fake website.
import { describe, expect, it, vi } from "vitest";
import { sourceRefusal, candidateRefusal, sourceHold } from "./tiktokSource.mjs";
import { buildQueue, pickNext, tiktokText } from "./tiktokQueue.mjs";
import { checkCandidate } from "./tiktokCheck.mjs";
import { slotLoop } from "./tiktokRun.mjs";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const gen = (n, ext = "jpg") => `${B}aiStudio%2Fsocial%2Fposts%2F${n}%2F0.${ext}?alt=media&token=t`;
const REUSE_STUDIO = `${B}aiStudio%2Fsocial%2Fweekly%2F2026-12-04-feed-p1793526278482.jpg?alt=media`;   // weekly "reuse": a studio photo of a product
const NOT_GENERATED_IN_PREFIX = [REUSE_STUDIO, `${B}aiStudio%2Fsocial%2Flookbook%2Fthumbs%2Fp1.png?alt=media`, `${B}aiStudio%2Fsocial%2Fsamples%2Fa.jpg?alt=media`, `${B}aiStudio%2Fsocial%2Fposts%2Fa.jpg?alt=media`, `${B}aiStudio%2Fsocial%2Fweekly%2Fx-rl-y.png?alt=media`];
const GALLERY = [
  `${B}products%2Fp1778%2Fphoto1.jpg?alt=media&token=t`,            // the app's product gallery in the same bucket
  `${B}new_arrivals%2Fp1793526278482%2Fgenerated.jpg?alt=media`,     // studio photograph of a product (what the fresh supply used)
  "https://cdn.shopify.com/s/files/1/0000/products/knit.jpg",          // Shopify product image
  "https://marathon-pos.web.app/photos/45866.jpg",                     // POS/store app address
  "file:///Users/x/.marathon-tiktok/fresh/p1793526278482.jpg",         // a locally made picture
  `${B}aiStudio%2Fsocial%2F..%2Fproducts%2Fa.jpg?alt=media`,         // path trick
  "not a url", "",
];
const prod = (n) => ({ pid: `p${n}`, handle: `h${n}` });
const body = (cents, avail = true) => ({ available: avail, variants: [{ price: cents, available: avail }] });
const live = (map) => async (url) => { const h = decodeURIComponent(String(url).split("/products/")[1]?.replace(/\.js$/, "") || ""); const b = map[h]; return b ? { status: 200, ok: true, headers: { get: () => null }, json: async () => b } : { status: 404, ok: false, headers: { get: () => null }, text: async () => "{}" }; };
const io = (map) => ({ fetch: live(map), sleep: async () => {} });

describe("source rule: a gallery item can never be posted", () => {
  it("generated library files pass; every gallery-like address is refused", () => {
    expect(sourceRefusal(gen("-Pabc"))).toBeNull();
    expect(sourceRefusal(`${B}aiStudio%2Fsocial%2Fweekly%2F2026-12-04-feed-rl--P18.jpg?alt=media`)).toBeNull();
    expect(sourceRefusal(`${B}aiStudio%2Fsocial%2Frelabelled%2Fk-1797.jpg?alt=media`)).toBeNull();
    for (const u of [...GALLERY, ...NOT_GENERATED_IN_PREFIX]) expect(sourceRefusal(u), u).toBeTruthy();
  });
  it("a candidate with ANY gallery file among its pictures is refused; no media is refused", () => {
    expect(candidateRefusal({ urls: [gen("a"), GALLERY[0]] })).toBeTruthy();
    expect(candidateRefusal({ urls: [] })).toBeTruthy();
    expect(candidateRefusal({})).toBeTruthy();
    expect(candidateRefusal({ urls: [gen("a"), gen("b")] })).toBeNull();
  });
  it("buildQueue never offers a gallery item, whatever record it comes from (poster and handoff queue share it)", () => {
    const ok = { results: { instagram: { state: "ok" } }, status: "posted" };
    const refused = [];
    const q = buildQueue([
      { id: "g1", ...ok, format: "feed", media: [{ type: "image", url: GALLERY[0] }], products: [prod(1)] },
      { id: "g2", ...ok, format: "feed", media: [{ type: "image", url: GALLERY[2] }], artwork: { story: { url: GALLERY[1] } }, products: [prod(2)] },
      { id: "g3", ...ok, format: "reel", media: [{ type: "video", url: GALLERY[3] }], products: [prod(3)] },
      { id: "ok1", ...ok, format: "feed", media: [{ type: "image", url: gen("ok1") }], products: [prod(4)] },
    ], { onRefused: (c, why) => refused.push(c.key) });
    expect(q.map((c) => c.key)).toEqual(["ok1"]);
    expect(refused.sort()).toEqual(["g1", "g2", "g3"]);
  });
  it("the check holds a gallery item before any website read, and the post step returns a hold without downloading", async () => {
    const f = vi.fn();
    const c = { key: "g", media: "PHOTO", urls: [GALLERY[0]], products: [prod(1)], drawn: { state: "none" }, caption: "x" };
    expect(await checkCandidate(c, { io: { fetch: f } })).toMatchObject({ ok: false, hold: { kind: "gallery" } });
    expect(f).not.toHaveBeenCalled();
    expect(sourceHold(c)).toMatchObject({ kind: "gallery", reason: expect.stringMatching(/NEVER POSTED/) });
    expect(sourceHold({ ...c, urls: [gen("a")] })).toBeNull();
  });
  it("a slot never posts a gallery item sitting in the queue: it is held and the next generated one goes", async () => {
    const queue = [
      { key: "gal", media: "VIDEO", at: 0, urls: [GALLERY[1]], products: [prod(1)], drawn: { state: "none" }, caption: "" },
      ...[1, 2, 3].map((i) => ({ key: `v${i}`, media: "VIDEO", at: i, urls: [gen(`v${i}`, "mp4")], products: [prod(i + 1)], drawn: { state: "none" }, caption: "" })),
    ];
    const map = { h1: body(5000), h2: body(5000), h3: body(5000), h4: body(5000) };
    const ledger = { families: {}, last: null }, posted = [];
    const post = async (c) => { const h = sourceHold(c); if (h) return { ok: false, abort: false, held: h }; posted.push(c.key); ledger.families[c.key] = { state: "live" }; return { ok: true }; };
    const r = await slotLoop({ queue, ledger, want: 3, pickNext, check: (c) => checkCandidate(c, { io: io(map) }), post, gap: () => 0, sleep: async () => {}, log: () => {} });
    expect(posted).toEqual(["v1", "v2", "v3"]); expect(r.posted).toBe(3);
    // even if a queue skipped the check, the post step's own guard stops it
    expect(await post(queue[0])).toMatchObject({ held: { kind: "gallery" } }); expect(posted).not.toContain("gal");
  });
});

describe("order, price and the run of 3 on the generated library", () => {
  it("a video is picked before a photo, even when the photo is older", () => {
    const q = [{ key: "p-old", media: "PHOTO", at: 1 }, { key: "v-new", media: "VIDEO", at: 9 }, { key: "v-newer", media: "VIDEO", at: 10 }];
    expect(pickNext(q, { families: {} }, null).key).toBe("v-new");
    expect(pickNext(q, { families: { "v-new": { state: "live" }, "v-newer": { state: "live" } } }, null).key).toBe("p-old");
  });
  const item = (o = {}) => ({ key: "k", media: "VIDEO", urls: [gen("k", "mp4")], products: [prod(1)], drawn: { state: "ocr" }, kind: "single", caption: "Nice tee R850 online now. Shop at marathonclub.co.za", ...o });
  const reader = (...figs) => async () => Array.from({ length: 8 }, () => figs);
  it("a sold-out item with NO price drawn in it posts, with no price in the caption", async () => {
    const r = await checkCandidate(item({ drawn: { state: "none" } }), { io: io({ h1: body(85000, false) }) });
    expect(r.ok).toBe(true); expect(r.caption).not.toMatch(/R\d/); expect(tiktokText({ ...item(), caption: r.caption }).description).not.toMatch(/R\d/);
  });
  it("a live-price item gets the live price in the caption (video, price read from its frame)", async () => {
    const r = await checkCandidate(item({ caption: "Nice tee R800 online now." }), { io: io({ h1: body(85000) }), readDrawn: reader(850) });
    expect(r.ok).toBe(true); expect(r.caption).toContain("R850"); expect(r.caption).not.toContain("R800");
  });
  it("a wrong price drawn in the video or picture is held (old price, sold out with a price drawn, no price readable)", async () => {
    for (const media of ["VIDEO", "PHOTO"]) {
      expect(await checkCandidate(item({ media }), { io: io({ h1: body(90000) }), readDrawn: reader(850) })).toMatchObject({ ok: false, hold: { kind: "drawn" } });
      expect(await checkCandidate(item({ media }), { io: io({ h1: body(85000, false) }), readDrawn: reader(850) })).toMatchObject({ ok: false, hold: { kind: "stock" } });
      expect(await checkCandidate(item({ media }), { io: io({ h1: body(85000) }), readDrawn: reader() })).toMatchObject({ ok: false, hold: { kind: "drawn" } });
    }
  });
  it("a run reaches 3 posts with wrong-price, sold-out-with-price and gallery items in the way; videos first", async () => {
    const mk = (key, media, at, products, drawn = { state: "ocr" }, urls = [gen(key, media === "VIDEO" ? "mp4" : "jpg")]) => ({ key, media, at, urls, products, drawn, kind: "single", caption: "" });
    const queue = [
      mk("photo-ok", "PHOTO", 0, [prod(1)]),
      mk("vid-wrong", "VIDEO", 1, [prod(2)]), mk("vid-soldout", "VIDEO", 2, [prod(3)]), mk("vid-gallery", "VIDEO", 3, [prod(1)], { state: "none" }, [GALLERY[0]]),
      mk("vid-a", "VIDEO", 4, [prod(1)]), mk("vid-b", "VIDEO", 5, [prod(1)]),
    ];
    const map = { h1: body(85000), h2: body(90000), h3: body(85000, false) };
    const readDrawn = async () => Array.from({ length: 8 }, () => [850]);
    const ledger = { families: {}, last: null }, posted = [];
    const post = async (c) => { posted.push(c.key); ledger.families[c.key] = { state: "live" }; return { ok: true }; };
    const r = await slotLoop({ queue, ledger, want: 3, pickNext, check: (c) => checkCandidate(c, { io: io(map), readDrawn }), post, gap: () => 0, sleep: async () => {}, log: () => {} });
    expect(posted).toEqual(["vid-a", "vid-b", "photo-ok"]); expect(r.posted).toBe(3);
    expect(r.held.map((h) => [h.key, h.kind])).toEqual([["vid-wrong", "drawn"], ["vid-soldout", "stock"], ["vid-gallery", "gallery"]]);
  });
});

describe("frameOf (video frame for the price read)", () => {
  it("a missing frame at one seek position is not 'ffmpeg missing': it tries the next position, and a clip that will not decode gives null", async () => {
    const { frameOf } = await import("./tiktokOcr.mjs");
    expect(frameOf(Buffer.from("not a video"))).toBeNull(); // ffmpeg runs, fails to decode: null, never a CheckUnavailable
  });
});
