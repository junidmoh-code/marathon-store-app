// [S127-DUPLICATES] tests: collect + publish against a fake RTDB that drops empty arrays/objects like the real one; run flags
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fakeRtdb, rtdbNormalise } from "./fakeRtdb.mjs";
import { readFeed, run as collect } from "./collect.mjs";
import { buildStats, run as publish } from "./publish.mjs";
import { parseArgs, plan } from "./run.mjs";
import { paths, readJson, takeLock, releaseLock } from "./state.mjs";

const tmp = () => paths(fs.mkdtempSync(path.join(os.tmpdir(), "dup-pipe-")));
const prod = (n, o = {}) => ({ name: `Shoe ${n}`, brand: "Nike", categoryKey: "sneakers", photoUrl: `https://x/${n}.jpg`, retailPrice: 100, ...o });
const TS = { TIMESTAMP: { __serverTimestamp: true } };

describe("fake RTDB behaves like RTDB", () => {
  it("drops null, empty arrays and empty objects", () => {
    expect(rtdbNormalise({ a: [], b: {}, c: null, d: { e: [] }, f: 0, g: "", h: [null, 1] })).toEqual({ f: 0, g: "", h: { 1: 1 } });
  });
});

describe("collect", () => {
  it("first fill reads each product's fields (no whole-node read), then incrementally follows the feed", async () => {
    const rtdb = fakeRtdb({
      products: { p1: prod(1), p2: prod(2, { mergedInto: "p1" }), p3: prod(3, { photoUrl: null }), p4: prod(4, { deactivated: true }) },
      mirror_changes: { "-N001": { n: "products", k: "p1", t: 1 } },
    });
    const p = tmp();
    const r1 = await collect({ rtdb, p, now: 1000 });
    expect(r1).toMatchObject({ mode: "full", read: 4, eligible: 1, merged: 1, noPhoto: 1, deactivated: 1 });
    expect(rtdb.calls.get.every((x) => /^products\/p\d\/\w+$/.test(x))).toBe(true); // narrow reads only
    expect(rtdb.calls.get).not.toContain("products");
    expect(readJson(p.cursor)).toEqual({ key: "-N001", at: 1000, fullAt: 1000 });
    // change p2 (un-merge), p5 is new, a stock row change is ignored, then run again
    rtdb.root.products.p2 = prod(2);
    rtdb.root.products.p5 = prod(5);
    rtdb.root.mirror_changes["-N002"] = { n: "products", k: "p2", t: 2 };
    rtdb.root.mirror_changes["-N003"] = { n: "stock", k: "p1", t: 3 };
    rtdb.root.mirror_changes["-N004"] = { n: "products", k: "p5/name", t: 4 };
    rtdb.calls.get.length = 0;
    const r2 = await collect({ rtdb, p, now: 2000 });
    expect(r2).toMatchObject({ mode: "incremental", read: 2, eligible: 3 });
    expect([...new Set(rtdb.calls.get.map((x) => x.split("/")[1]))].sort()).toEqual(["p2", "p5"]);
    expect(readJson(p.cursor).key).toBe("-N004");
  });
  it("a product deleted upstream becomes gone and ineligible", async () => {
    const rtdb = fakeRtdb({ products: { p1: prod(1), p2: prod(2) } });
    const p = tmp();
    await collect({ rtdb, p, now: 1000 });
    delete rtdb.root.products.p2;
    rtdb.root.mirror_changes = { "-N1": { n: "products", k: "p2", t: 1 } };
    const r = await collect({ rtdb, p, now: 2000 });
    expect(r.eligible).toBe(1);
    expect(readJson(p.products).p2.gone).toBe(true);
  });
  it("a cursor older than 25 days (or a --limit smoke run) means a full fill again", async () => {
    const rtdb = fakeRtdb({ products: { p1: prod(1), p2: prod(2), p3: prod(3) } });
    const p = tmp();
    const r0 = await collect({ rtdb, p, now: 1000, limit: 2 });
    expect(r0.read).toBe(2);
    expect(readJson(p.cursor).partial).toBe(true);
    expect((await collect({ rtdb, p, now: 2000 })).mode).toBe("full");
    expect((await collect({ rtdb, p, now: 3000 })).mode).toBe("incremental");
    expect((await collect({ rtdb, p, now: 3000 + 26 * 24 * 3600e3 })).mode).toBe("full");
  });
  it("self-heals: a product the feed never named is picked up, a vanished one is marked gone, a full refresh after 7 days", async () => {
    const rtdb = fakeRtdb({ products: { p1: prod(1), p2: prod(2) } });
    const p = tmp();
    await collect({ rtdb, p, now: 1000 });
    rtdb.root.products.p9 = prod(9); // no feed entry at all
    delete rtdb.root.products.p2;    // vanished, no feed entry
    const r = await collect({ rtdb, p, now: 2000 });
    expect(r).toMatchObject({ mode: "incremental", read: 1, vanished: 1 });
    expect(readJson(p.products).p9.photo).toBeTruthy();
    expect(readJson(p.products).p2.gone).toBe(true);
    expect(readJson(p.cursor).fullAt).toBe(1000);
    expect((await collect({ rtdb, p, now: 1000 + 8 * 24 * 3600e3 })).mode).toBe("full");
  });
  it("readFeed pages through more than one page", async () => {
    const mc = {};
    for (let i = 0; i < 4500; i++) mc[`-N${String(i).padStart(6, "0")}`] = { n: "products", k: `p${i % 7}`, t: i };
    const rtdb = fakeRtdb({ mirror_changes: mc });
    const f = await readFeed(rtdb, null);
    expect(f.pages).toBe(3);
    expect(f.pids.size).toBe(7);
    expect(f.lastKey).toBe("-N004499");
  });
});

describe("publish", () => {
  const products = { a: { name: "A", brand: "Nike", styleCodeNormalised: "C1", retailPrice: 100, photo: "https://x/a.jpg?token=secret", photoKey: "ka", studio: false, footwear: true }, b: { name: "B", brand: "Nike", photo: "https://x/b.jpg", photoKey: "kb", studio: true, footwear: true } };
  const seed = (p) => {
    fs.writeFileSync(p.products, JSON.stringify(products));
    fs.writeFileSync(p.shortlist, JSON.stringify([{ pairId: "a__b", a: "a", b: "b", score: 0.9, footwear: true }]));
    fs.writeFileSync(p.judged, JSON.stringify({ a__b: { verdict: "same", confidence: 0.9, reason: "same", photoKeys: ["ka", "kb"] } }));
  };
  it("writes ready + stats only under /config/duplicates, and skips ready when nothing changed", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } } });
    const r1 = await publish({ rtdb, p, ServerValue: TS });
    expect(r1).toMatchObject({ groups: 1, changed: true, confirmedPairs: 1 });
    expect(rtdb.calls.set).toEqual(["config/duplicates/ready", "config/duplicates/stats"]);
    expect(rtdb.root.config.duplicates.ready.v).toBe(1);
    expect(rtdb.root.config.duplicates.ready.groups["a__b"]).toMatchObject({ groupId: "a__b" });
    expect(Array.isArray(rtdb.root.config.duplicates.ready.groups)).toBe(false);
    expect(rtdb.root.config.duplicates.stats).toMatchObject({ status: "ok", lastRunAt: 1, judged: 1, confirmed: 1, waiting: 0, readyGroups: 1, scanned: { footwear: 2, rest: 0 } });
    rtdb.calls.set.length = 0;
    const r2 = await publish({ rtdb, p, ServerValue: TS });
    expect(r2.changed).toBe(false);
    expect(rtdb.calls.set).toEqual(["config/duplicates/stats"]);
  });
  it("an unchanged fingerprint still rewrites ready when the node is missing in Firebase", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } } });
    await publish({ rtdb, p, ServerValue: TS });
    delete rtdb.root.config.duplicates.ready;
    rtdb.calls.set.length = 0;
    const r = await publish({ rtdb, p, ServerValue: TS });
    expect(r.changed).toBe(true);
    expect(rtdb.calls.set).toContain("config/duplicates/ready");
  });
  it("a product with no name in Firebase (deleted) is not published", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { price: 1 } } });
    expect((await publish({ rtdb, p, ServerValue: TS })).groups).toBe(0);
  });
  it("publish refuses (throws, writes nothing) when judged.json is corrupt, or missing while a shortlist exists", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } } });
    await publish({ rtdb, p, ServerValue: TS });
    const before = JSON.stringify(rtdb.root.config.duplicates.ready);
    rtdb.calls.set.length = 0;
    fs.writeFileSync(p.judged, "{ not json");
    await expect(publish({ rtdb, p, ServerValue: TS })).rejects.toThrow(/judged.json/);
    fs.rmSync(p.judged);
    await expect(publish({ rtdb, p, ServerValue: TS })).rejects.toThrow(/missing/);
    expect(rtdb.calls.set).toEqual([]);
    expect(JSON.stringify(rtdb.root.config.duplicates.ready)).toBe(before);
    // missing judged.json is fine when the shortlist is empty too
    fs.writeFileSync(p.shortlist, "[]");
    expect((await publish({ rtdb, p, ServerValue: TS })).groups).toBe(0);
  });
  it("stats: judged counts only entries whose photoKeys still match; repeated-failure pairs are failedSkipped, not waiting", () => {
    const products = { a: { photoKey: "ka" }, b: { photoKey: "kb" }, c: { photoKey: "kc" }, d: { photoKey: "kd" }, e: { photoKey: "ke" }, f: { photoKey: "kf" } };
    const sl = [["a", "b"], ["c", "d"], ["e", "f"]].map(([a, b]) => ({ pairId: `${a}__${b}`, a, b, footwear: true }));
    const judged = { a__b: { photoKeys: ["ka", "kb"] }, c__d: { photoKeys: ["OLD", "kd"] } };
    const failures = { e__f: { fails: 3, photoKeys: ["ke", "kf"] }, c__d: { fails: 3, photoKeys: ["OLD", "kd"] } };
    const s = buildStats({ products, shortlist: sl, judged, confirmed: [], groups: [], failures });
    expect(s).toMatchObject({ judged: 1, failedSkipped: 1, waiting: 1 }); // c__d: stale judgement and stale failures → waiting again
  });
  it("stats carry the stop reason as status every run", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } } });
    await publish({ rtdb, p, ServerValue: TS, status: "usage 80% on re-check" });
    expect(rtdb.root.config.duplicates.stats).toMatchObject({ status: "usage 80% on re-check", lastRunAt: 1 });
  });
  it("a 'different' verdict inside a chain splits it: only a non-overlapping set of confirmed pairs is published", async () => {
    const p = tmp();
    const mk = (n, k) => ({ name: n, brand: "Nike", photo: `https://x/${n}.jpg`, photoKey: k, studio: false, footwear: true });
    fs.writeFileSync(p.products, JSON.stringify({ a: mk("A", "ka"), b: mk("B", "kb"), c: mk("C", "kc") }));
    fs.writeFileSync(p.shortlist, JSON.stringify(["a__b", "b__c", "a__c"].map((id) => ({ pairId: id, a: id[0], b: id[3], score: 0.9, footwear: true }))));
    const j = (v, keys) => ({ verdict: v, confidence: 0.9, reason: "r", photoKeys: keys });
    fs.writeFileSync(p.judged, JSON.stringify({ a__b: j("same", ["ka", "kb"]), b__c: j("same", ["kb", "kc"]), a__c: j("different", ["ka", "kc"]) }));
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" }, c: { name: "C" } } });
    await publish({ rtdb, p, ServerValue: TS });
    expect(Object.keys(rtdb.root.config.duplicates.ready.groups).sort()).toEqual(["a__b"]); // b__c shares pid b with the stronger a__b
  });
  it("a product merged live since judging is not published", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A", mergedInto: "zzz" }, b: { name: "B" } } });
    expect((await publish({ rtdb, p, ServerValue: TS })).groups).toBe(0);
  });
  it("dismissed in Firebase is not published; empty groups leave ready without a groups key (RTDB drops [])", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } }, config: { duplicates: { dismissed: { a__b: { at: 1 } } } } });
    const r = await publish({ rtdb, p, ServerValue: TS });
    expect(r.groups).toBe(0);
    expect(rtdb.root.config.duplicates.ready.groups).toBeUndefined();
    expect(rtdb.root.config.duplicates.ready.v).toBe(1);
  });
  it("--dry-run writes nothing, and never prints a photo URL query string", async () => {
    const p = tmp(); seed(p);
    const rtdb = fakeRtdb({ products: { a: { name: "A" }, b: { name: "B" } } }); // real names: a group exists, so the redaction assertion can fail
    const lines = []; const orig = console.log; console.log = (...a) => lines.push(a.join(" "));
    try { await publish({ rtdb, p, dryRun: true }); } finally { console.log = orig; }
    expect(rtdb.calls.set).toEqual([]);
    expect(fs.existsSync(p.published)).toBe(false);
    expect(lines.join("\n")).toContain("https://x/a.jpg");
    expect(lines.join("\n")).not.toContain("secret");
    expect(lines.join("\n")).toContain("would write");
  });
});

describe("run flags + lock", () => {
  it("parses flags and plans steps", () => {
    expect(plan(parseArgs([]))).toEqual(["collect", "photos", "embed", "shortlist", "judge", "publish"]);
    expect(plan(parseArgs(["--no-judge", "--no-publish"]))).toEqual(["collect", "photos", "embed", "shortlist"]);
    expect(plan(parseArgs(["--only-step", "embed"]))).toEqual(["embed"]);
    expect(parseArgs(["--max-judge", "5", "--limit", "30", "--dry-run", "--dino-min", "0.85"])).toMatchObject({ maxJudge: 5, limit: 30, dryRun: true, dinoMin: 0.85 });
    expect(() => parseArgs(["--only-step", "nope"])).toThrow();
    expect(() => parseArgs(["--bogus"])).toThrow();
  });
  it("--only-step needs a value; --only-step publish with --no-publish is an error", () => {
    expect(() => parseArgs(["--only-step"])).toThrow(/needs a step name/);
    expect(() => parseArgs(["--only-step", "--dry-run"])).toThrow(/needs a step name/);
    expect(() => parseArgs(["--only-step", "publish", "--no-publish"])).toThrow(/--no-publish/);
    expect(plan(parseArgs(["--only-step", "publish"]))).toEqual(["publish"]);
  });
  it("lock: a live pid whose start time cannot be read (ps failed) is treated as live, until 12 h", () => {
    const p = tmp();
    fs.writeFileSync(p.lock, JSON.stringify({ pid: 4242, startedAt: 1e9, lstart: "Mon 1" }));
    const noPs = { alive: () => true, lstart: () => null };
    expect(takeLock(p.lock, 1e9 + 1000, noPs)).toBe(false);
    expect(takeLock(p.lock, 1e9 + 13 * 3600e3, noPs)).toBe(true);
  });
  it("dry-run implies no judge", () => {
    expect(plan(parseArgs(["--dry-run"]))).toEqual(["collect", "photos", "embed", "shortlist", "publish"]);
    expect(plan(parseArgs(["--dry-run", "--only-step", "judge"]))).toEqual([]);
    expect(plan(parseArgs(["--dry-run", "--only-step", "publish"]))).toEqual(["publish"]);
  });
  it("lock: atomic create; live = pid alive AND same start time AND under 12 h (injectable probe)", () => {
    const p = tmp();
    const probe = (alive, lstart) => ({ alive: (pid) => alive.includes(pid), lstart: () => lstart });
    expect(takeLock(p.lock, 1e9, probe([process.pid], "Mon 1"))).toBe(true);
    expect(readJson(p.lock)).toMatchObject({ pid: process.pid, startedAt: 1e9, lstart: "Mon 1" });
    expect(takeLock(p.lock, 1e9 + 1000, probe([process.pid], "Mon 1"))).toBe(false); // alive, same start: live
    expect(takeLock(p.lock, 1e9 + 1000, probe([process.pid], "Tue 2"))).toBe(true);  // pid reused by another process: stale
    fs.writeFileSync(p.lock, JSON.stringify({ pid: 4242, startedAt: 1e9, lstart: "Mon 1" }));
    expect(takeLock(p.lock, 1e9 + 1000, probe([4242], "Mon 1"))).toBe(false);
    expect(takeLock(p.lock, 1e9 + 13 * 3600e3, probe([4242, process.pid], "Mon 1"))).toBe(true); // older than 12 h
    fs.writeFileSync(p.lock, JSON.stringify({ pid: 4242, startedAt: 1e9, lstart: "Mon 1" }));
    expect(takeLock(p.lock, 1e9 + 1000, probe([], "Mon 1"))).toBe(true); // dead pid
    releaseLock(p.lock);
    expect(fs.existsSync(p.lock)).toBe(false);
  });
});

describe("photos: sips output is renamed on success", () => {
  it("leaves no temp file on failure and the final file only on success", async () => {
    const { run: photos } = await import("./photos.mjs");
    const p = tmp();
    fs.mkdirSync(p.photos, { recursive: true });
    fs.writeFileSync(p.products, JSON.stringify({ p1: { photo: "https://x/1.jpg", photoKey: "k1" }, p2: { photo: "https://x/2.jpg", photoKey: "k2" } }));
    const download = async (url, file) => fs.writeFileSync(file, "raw");
    const downscale = (src, dest) => { fs.writeFileSync(dest, "half"); if (dest.includes("p2-")) throw new Error("sips died"); };
    const r = await photos({ p, download, downscale });
    expect(r).toMatchObject({ downloaded: 1, failed: 1 });
    expect(fs.readdirSync(p.photos)).toEqual(["p1-k1.jpg"]);
  });
});
