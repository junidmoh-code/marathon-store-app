import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { cardFileName, cardIndex, sizeIsRight, meanDiff } from "./cardPhotosCore.mjs";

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

describe("the maker cannot write anywhere live", () => {
  it("has no cloud client, credential or write call", () => {
    const code = readFileSync(new URL("./card-photos.mjs", import.meta.url), "utf8");
    expect(code).not.toMatch(/firebase-admin|access_token|getAccessToken|\.upload\(|\.save\(|\.copy\(|method:\s*["'](PUT|POST|PATCH|DELETE)/);
  });
});
