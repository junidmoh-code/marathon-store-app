import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { cardFileName, cardIndex, olderFiles, readWithin, sizeIsRight, meanDiff } from "./cardPhotosCore.mjs";

const URL1 = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2Fp1%2Fphoto.jpg?alt=media&token=abc";

describe("card files", () => {
  it("are named with the app's own tag (r3-photos' check value)", () => {
    expect(cardFileName("p1", URL1)).toBe("p1.115e7ca.webp");
    expect(cardFileName("p1", null)).toBeNull();
    expect(cardFileName("../x", URL1)).toBeNull();
  });
  it("are listed by id and tag only", () => {
    expect(cardIndex(["p2.bb.webp", "index.json", "p1.aa.webp", "p3.cc.webp.tmp"])).toEqual({ v: 1, cards: { p1: "aa", p2: "bb" } });
  });
  it("are listed only for the current photo, whatever the alphabet says", () => {
    const names = ["p1.aa.webp", "p1.zz.webp", "p2.old.webp", "p3.aa.webp", "p4.aa.webp", "p4.bb.webp"];
    // p1: the current one is not the last; p2: replacement failed; p3: photo removed; p4: unknown which
    expect(cardIndex(names, { p1: "p1.aa.webp", p2: "p2.new.webp", p3: "" }).cards).toEqual({ p1: "aa" });
  });
  it("replace the same product's earlier file, and no other", () => {
    expect(olderFiles(["p1.aa.webp", "p1.bb.webp", "p12.cc.webp", "index.json"], "p1.bb.webp")).toEqual(["p1.aa.webp"]);
  });
  it("must fit the box, keep their shape and never grow", () => {
    expect(sizeIsRight({ width: 600, height: 800 }, { width: 300, height: 400 })).toBe(true);
    expect(sizeIsRight({ width: 800, height: 450 }, { width: 540, height: 304 })).toBe(true);
    expect(sizeIsRight({ width: 200, height: 100 }, { width: 200, height: 100 })).toBe(true);
    expect(sizeIsRight({ width: 200, height: 100 }, { width: 400, height: 200 })).toBe(false);
    expect(sizeIsRight({ width: 600, height: 800 }, { width: 400, height: 300 })).toBe(false);
  });
  it("are compared with their original", () => {
    expect(meanDiff([0, 10], [0, 14])).toBe(2);
    expect(meanDiff([1], [1, 2])).toBe(255);
  });
});

describe("the download limit", () => {
  const reply = (size, seen) => ({
    headers: { get: () => String(size) },
    body: { cancel: async () => { seen.cancelled++; } },
    arrayBuffer: async () => new Uint8Array(size).buffer,
  });
  it("counts what the other workers are still reading", async () => {
    const run = { downloaded: 0 }, seen = { cancelled: 0 };
    const got = await Promise.all([1, 2, 3, 4].map(() => readWithin(run, 100, reply(40, seen))));
    expect(got.filter(Boolean)).toHaveLength(2);
    expect(run.downloaded).toBe(80);
    expect(seen.cancelled).toBe(2);
  });
  it("reads nothing of unstated size", async () => {
    const run = { downloaded: 0 }, seen = { cancelled: 0 };
    expect(await readWithin(run, 100, reply(0, seen))).toBeNull();
    expect(run.downloaded).toBe(0);
  });
});

describe("the maker cannot write anywhere live", () => {
  it("has no cloud client, credential or write call", () => {
    const code = readFileSync(new URL("./card-photos.mjs", import.meta.url), "utf8");
    expect(code).not.toMatch(/firebase-admin|access_token|getAccessToken|\.upload\(|\.save\(|\.copy\(|method:\s*["'](PUT|POST|PATCH|DELETE)/);
  });
});
