import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { ensureLabelCode } from "./labelNumber.mjs";
import { chooseSide, coverUnder, DESIGN, FRAME_INSET, numberExif, numberOn, numberText, pillBox, stampPhoto } from "./pill.mjs";
import { stampForPost, summary } from "./stamp.mjs";
import { socialRegion, withoutNumber } from "./social.mjs";
import { websitePhotoSource } from "./website.mjs";

const sharp = createRequire(import.meta.url)("sharp");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "photo-number-test-"));
const ledger = path.join(tmp, "stamps.jsonl");
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const tick = () => new Promise((r) => setTimeout(r, 0));

/** An RTDB stand-in: transactions are atomic per path, everything else interleaves; deleting the last child removes the parent. */
function fakeDb(tree = {}) {
  const parts = (p) => p.split("/");
  const get = (p) => parts(p).reduce((n, k) => (n == null ? null : n[k] ?? null), tree);
  const put = (p, v) => { const ks = parts(p); let n = tree; for (const k of ks.slice(0, -1)) n = n[k] ??= {}; n[ks.at(-1)] = v; };
  const snap = (v) => ({ val: () => v });
  return { tree, ref: (p) => ({
    once: async () => { await tick(); return snap(get(p)); },
    get: async () => { await tick(); return snap(get(p)); },
    transaction: async (fn) => { await tick(); const next = fn(get(p)); if (next !== undefined) put(p, next); return { committed: next !== undefined, snapshot: snap(get(p)) }; },
  }) };
}
const product = (name, code) => ({ name, ...(code ? { barcodes: { _: code } } : {}) });
const picture = (w = 1200, h = 1600, background = "#8899aa") => sharp({ create: { width: w, height: h, channels: 3, background } }).jpeg().toBuffer();

describe("the number", () => {
  it("is the label number without its leading zeros, whatever its length", () => {
    expect(numberText("00041487")).toBe("41487");
    expect(numberText("00123456")).toBe("123456");
    expect(numberText("01234567")).toBe("1234567");
    for (const bad of ["41487", "00000000", "6001234567890", "AF-1", null, 41487]) expect(numberText(bad)).toBeNull();
  });
  it("uses the product's own label, never a size's code, and mints nothing", async () => {
    const db = fakeDb({ products: { a: { name: "A", barcode: "00000009", sku: "00000008", barcodes: { _: "00041487", 8: "00041490" } } }, products_meta: { lastBarcode: 45834 } });
    expect(await ensureLabelCode(db, "a")).toEqual({ code: "00041487", minted: false });
    expect(db.tree.products_meta.lastBarcode).toBe(45834);
  });
  it("gives a product without one the next number, once, and indexes it", async () => {
    const db = fakeDb({ products: { a: product("A") }, products_meta: { lastBarcode: 45834 } });
    expect(await ensureLabelCode(db, "a", { now: () => "t" })).toEqual({ code: "00045835", minted: true });
    expect(db.tree.barcodes["00045835"]).toEqual({ productId: "a", at: "t" });
    expect((await ensureLabelCode(db, "a")).code).toBe("00045835");
    expect(db.tree.products_meta.lastBarcode).toBe(45835);
  });
  it("two channels at once give one product one number, and two products never share one", async () => {
    const db = fakeDb({ products: Object.fromEntries([..."abcdef"].map((k) => [k, product(k)])), products_meta: { lastBarcode: 100 } });
    const got = await Promise.all([..."aabbccddeeffaaa"].map(async (k) => [k, (await ensureLabelCode(db, k)).code]));
    const byPid = new Map();
    for (const [k, c] of got) byPid.set(k, new Set([...(byPid.get(k) || []), c]));
    expect([...byPid.values()].every((s) => s.size === 1)).toBe(true);
    expect(new Set([...byPid.values()].map((s) => [...s][0])).size).toBe(6);
  });
  it("never gives a number to a product that is gone or merged away", async () => {
    const db = fakeDb({ products: { m: { name: "M", mergedInto: "a" } }, products_meta: { lastBarcode: 5 } });
    await expect(ensureLabelCode(db, "gone")).rejects.toThrow(/does not exist/);
    await expect(ensureLabelCode(db, "m")).rejects.toThrow(/merged/);
    await expect(ensureLabelCode(db, "a/b")).rejects.toThrow();
    expect(db.tree.products_meta.lastBarcode).toBe(5);
    expect(db.tree.products.gone).toBeUndefined();
  });
});

describe("the pill", () => {
  it("follows Junid's design at every photo width", () => {
    for (const W of [600, 1080, 2400]) for (const text of ["41487", "123456", "1234567"]) {
      const b = pillBox({ width: W, height: W * 4 / 3, text }), digit = b.digit;
      expect(digit / W).toBeCloseTo(DESIGN.text * 1490 / 2048, 4);
      expect((b.w - b.textW) / 2 / digit).toBeCloseTo(0.9, 5);
      expect((b.h - digit) / 2 / digit).toBeCloseTo(0.5, 5);
      expect((W - b.x - b.w) / W).toBeGreaterThanOrEqual(0.014);
      expect((W - b.x - b.w) / W).toBeLessThanOrEqual(0.02);
      expect(b.y / W).toBeCloseTo(0.02, 5);
    }
  });
  it("on a framed photo starts inside the frame's border and glow, both corners", () => {
    for (const side of ["right", "left"]) {
      const W = 1200, b = pillBox({ width: W, height: 1600, framed: true, side, text: "1234567" }), frame = (0.025 + 0.012) * W;
      expect(b.x).toBeGreaterThan(frame); expect(W - b.x - b.w).toBeGreaterThan(frame); expect(b.y).toBeGreaterThan(frame);
      expect(b.y + b.h).toBeLessThan(1600 * 0.12); // nowhere near the size row at the bottom
    }
    // Not quite 3:4: the frame trims the photo, so the pill starts from what is left of it.
    const wide = pillBox({ width: 1300, height: 1600, framed: true, text: "41487" }); // trimmed to 1200, 50 each side
    expect(1250 - wide.x - wide.w).toBeGreaterThan(0.037 * 1200);
    const tall = pillBox({ width: 1200, height: 1740, framed: true, text: "41487" }); // trimmed to 1600, 70 top and bottom
    expect(tall.y - 70).toBeGreaterThan(0.037 * 1200);
    expect(FRAME_INSET.top).toBeGreaterThan(0.037);
  });
  it("goes left only when the product reaches the right corner and the left is clearer", () => {
    expect(chooseSide(null)).toBe("right");
    expect(chooseSide({ right: 0.02, left: 0 })).toBe("right");
    expect(chooseSide({ right: 0.5, left: 0.1 })).toBe("left");
    expect(chooseSide({ right: 0.5, left: 0.9 })).toBe("right");
    const data = Buffer.alloc(256 * 256); for (let y = 0; y < 60; y++) data.fill(255, y * 256 + 180, y * 256 + 256);
    const at = (side) => coverUnder({ data, width: 256, height: 256 }, pillBox({ width: 1200, height: 1600, side, text: "41487" }), 1200, 1600);
    expect(at("right")).toBe(1); expect(at("left")).toBe(0);
  });
  it("changes only its corner of the copy, leaves the photo's bytes alone, and keeps the size", async () => {
    const bytes = await picture(), before = sha(bytes);
    const r = await stampPhoto(sharp, bytes, { code: "00041487" });
    expect(sha(bytes)).toBe(before);
    expect([r.width, r.height, r.number]).toEqual([1200, 1600, "41487"]);
    const b = pillBox({ width: 1200, height: 1600, text: "41487" });
    const px = async (src, x, y) => [...(await sharp(src).extract({ left: Math.round(x), top: Math.round(y), width: 1, height: 1 }).raw().toBuffer())];
    expect(Math.max(...await px(r.bytes, b.x + b.h * 0.3, b.y + b.h / 2))).toBeLessThan(50);
    for (const [x, y] of [[20, 20], [600, 800], [b.x - 20, b.y + 10], [1190, 1590]]) (await px(r.bytes, x, y)).forEach((v, i) => expect(Math.abs(v - [136, 153, 170][i])).toBeLessThan(4));
  });
  it("never draws a second one", async () => {
    const one = await stampPhoto(sharp, await picture(), { code: "00041487" });
    expect(await numberOn(sharp, one.bytes)).toBe("41487");
    const two = await stampPhoto(sharp, one.bytes, { code: "00041487" });
    expect(two.already).toBe(true); expect(two.bytes).toBe(one.bytes);
    const story = await sharp(one.bytes).resize(540).withExif(numberExif("41487")).jpeg().toBuffer();
    expect(await numberOn(sharp, story)).toBe("41487");
  });
  it("draws the same picture from the same decision (an album that resumes)", async () => {
    const p = await picture(), o = { code: "00041487", side: "left", quality: 90, mozjpeg: true };
    expect(sha((await stampPhoto(sharp, p, o)).bytes)).toBe(sha((await stampPhoto(sharp, p, o)).bytes));
  });
});

describe("a post never waits on it", () => {
  const base = { sharp, pid: "a", channel: "whatsapp", cover: null, ledger };
  it("stamps, and says what it did", async () => {
    const r = await stampForPost({ ...base, db: fakeDb({ products: { a: product("A", "00041487") } }), bytes: await picture() });
    expect([r.stamped, r.number, r.code, r.side]).toEqual([true, "41487", "00041487", "right"]);
  });
  it.each([
    ["no such product", {}, {}],
    ["not a picture", { products: { a: product("A", "00041487") } }, { bytes: Buffer.from("no") }],
    ["too small a picture", { products: { a: product("A", "00041487") } }, { small: true }],
    ["the drawing failing", { products: { a: product("A", "00041487") } }, { deps: { stampPhoto: async () => { throw new Error("boom"); } } }],
  ])("posts the photo as it was on %s, and reports it", async (_, tree, o) => {
    const from = Date.now(), bytes = o.bytes || (o.small ? await picture(1200, 30) : await picture());
    const r = await stampForPost({ ...base, db: fakeDb(tree), bytes, deps: o.deps });
    expect(r.stamped).toBe(false); expect(r.bytes).toBe(bytes); expect(r.why).toBeTruthy();
    expect(summary(from, ledger).failed.at(-1)).toMatchObject({ channel: "whatsapp", pid: "a", why: r.why });
  });
  it("has an off switch for each channel alone", async () => {
    const db = fakeDb({ config: { photoNumber: { whatsapp: false } }, products: { a: product("A", "00041487") } }), bytes = await picture();
    expect(await stampForPost({ ...base, db, bytes })).toMatchObject({ stamped: false, why: "off" });
    expect((await stampForPost({ ...base, db: fakeDb({ config: { photoNumber: { social: true } }, products: { a: product("A", "00041487") } }), bytes, channel: "social" })).stamped).toBe(true);
  });
  it.each([["whatsapp", true], ["website", true], ["social", false], ["tiktok", false]])("a missing or unreadable switch: %s draws = %s", async (channel, draws) => {
    const tree = { products: { a: product("A", "00041487") } }, bytes = await picture(), good = fakeDb(tree);
    const broken = { ref: (p) => (p.startsWith("config/") ? { once: async () => { throw new Error("down"); } } : good.ref(p)) };
    for (const db of [good, broken]) expect((await stampForPost({ ...base, db, bytes, channel })).stamped).toBe(draws);
  });
});

describe("a picture stored with the number, used again (TikTok)", () => {
  const url = "https://firebasestorage.googleapis.com/v0/b/b/o/aiStudio%2Fsocial%2Fweekly%2F2026-12-21-feed-rl--K1.jpg?alt=media&token=t";
  const tree = (tiktok, art = "https://x/art.jpg", price = 900) => ({ config: { photoNumber: { tiktok } }, social_weekly: { relabel: { "-K1": { newUrl: art, newPrices: [price] } }, log: { "2026-12-21-feed": { relabel: "-K1", priceRand: [900] } } }, products: { a: product("A", "00041487") } });
  const boxed = async () => (await stampForPost({ sharp, pid: "a", channel: "whatsapp", cover: null, ledger, db: fakeDb({ products: { a: product("A", "00041487") } }), bytes: await picture(1080, 1350) })).bytes;
  const run = async (db, bytes, o = {}) => withoutNumber({ db, sharp, url, bytes, channel: "tiktok", fetchImage: async () => picture(1080, 1920), ...o });
  it("comes from the clean art, cut to the feed window", async () => {
    const out = await run(fakeDb(tree(false)), await boxed());
    expect(await numberOn(sharp, out)).toBeNull();
    expect(await sharp(out).metadata()).toMatchObject({ width: 1080, height: 1350 });
  });
  it("is left alone with the switch on, or with no number on it", async () => {
    const b = await boxed(), clean = await picture();
    expect(await run(fakeDb(tree(true)), b)).toBe(b);
    expect(await run(fakeDb(tree(false)), clean)).toBe(clean);
  });
  it("leaves a file that is no picture to the caller", async () => {
    const junk = Buffer.from("no");
    expect(await run(fakeDb(tree(false)), junk)).toBe(junk);
  });
  it("is refused when there is no clean original", async () => {
    const b = await boxed();
    await expect(run(fakeDb(tree(false, null)), b)).rejects.toMatchObject({ gone: true });
    await expect(run(fakeDb(tree(false)), b, { url: "https://x/o/aiStudio%2Fsocial%2Fweekly%2F2026-12-26-feed-p1.jpg" })).rejects.toMatchObject({ gone: true });
    await expect(run(fakeDb(tree(false)), b, { fetchImage: async () => b })).rejects.toMatchObject({ gone: true });
    await expect(run(fakeDb(tree(false)), b, { fetchImage: async () => Buffer.from("no") })).rejects.toMatchObject({ gone: true });
    await expect(run(fakeDb(tree(false, "https://x/art.jpg", 800)), b)).rejects.toMatchObject({ gone: true });
  });
});

describe("where it goes on social pictures", () => {
  it("a story: below the app's own bar; a feed picture: the whole picture", async () => {
    expect(await socialRegion(sharp, await picture(1080, 1920))).toEqual({ x: 0, y: 240, w: 1080, h: 1440 });
    expect(await socialRegion(sharp, await picture(1080, 1350))).toBeNull();
  });
});

describe("the website copy", () => {
  const url = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2Fa%2Fx.jpg?alt=media&token=t";
  const bucketOf = (files) => ({ file: (p) => ({
    exists: async () => [!!files[p]], getMetadata: async () => [files[p].opts.metadata],
    save: async (b, opts) => { files[p] = { b, opts }; },
  }) });
  const setup = async (tree = { products: { a: product("A", "00041487") } }) => {
    const files = {}, src = await picture(); let fetched = 0;
    const deps = { sharp, bucket: bucketOf(files), fetch: async () => { fetched++; return { ok: true, arrayBuffer: async () => src }; },
      stampForPost: (a) => stampForPost({ ...a, cover: null, ledger }) };
    return { files, deps, db: fakeDb(tree), n: () => fetched };
  };
  it("is a separate file with the number, and a retry hands over the very same one", async () => {
    const { files, deps, db, n } = await setup();
    const one = await websitePhotoSource({ db, pid: "a", url, deps });
    expect(one).toMatch(/\/o\/photo_number%2Fa%2F[0-9a-f]{40}\.jpg\?alt=media&token=/);
    expect(Object.keys(files)).toHaveLength(1);
    expect(await numberOn(sharp, Object.values(files)[0].b)).toBe("41487");
    expect(await websitePhotoSource({ db, pid: "a", url, deps })).toBe(one);
    expect(n()).toBe(1);
  });
  it("goes on clean once the product's time for numbers is used up", async () => {
    const s = await setup();
    expect(await websitePhotoSource({ db: s.db, pid: "a", url, until: Date.now() - 1, deps: s.deps })).toBe(url); expect(s.n()).toBe(0);
  });
  it("falls back to the photo itself: switch off, not our photo, download or product trouble", async () => {
    const off = await setup({ config: { photoNumber: { website: false } }, products: { a: product("A", "00041487") } });
    expect(await websitePhotoSource({ db: off.db, pid: "a", url, deps: off.deps })).toBe(url); expect(off.n()).toBe(0);
    const s = await setup();
    expect(await websitePhotoSource({ db: s.db, pid: "a", url: "https://elsewhere/x.jpg", deps: s.deps })).toBe("https://elsewhere/x.jpg");
    expect(await websitePhotoSource({ db: s.db, pid: "gone", url, deps: s.deps })).toBe(url);
    expect(await websitePhotoSource({ db: s.db, pid: "a", url, deps: { ...s.deps, fetch: async () => { throw new Error("down"); } } })).toBe(url);
    expect(Object.keys(s.files)).toHaveLength(0);
  });
});
