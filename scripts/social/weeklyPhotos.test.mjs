import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
const w = createRequire(import.meta.url)("../../functions/lib/social-weekly.cjs");
const sast = (iso) => Date.parse(iso + "+02:00");

describe("dueSlot", () => {
  it("story 12:30 and feed 18:30 on a Friday, only within the window before the slot", () => {
    expect(w.dueSlot(sast("2026-12-04T12:25:00"), "story").key).toBe("2026-12-04-story");
    expect(w.dueSlot(sast("2026-12-04T18:25:00"), "feed").at).toBe(sast("2026-12-04T18:30:00"));
    expect(w.dueSlot(sast("2026-12-04T12:25:00"), "feed")).toBeNull();      // feed is 18:30
    expect(w.dueSlot(sast("2026-12-04T11:00:00"), "story")).toBeNull();     // too early
    expect(w.dueSlot(sast("2026-12-04T12:40:00"), "story")).toBeNull();     // too late: never back-dated
  });
  it("never Wednesday or Sunday; Mon Tue Thu Fri Sat all fire", () => {
    const days = { "2026-12-07": 1, "2026-12-08": 1, "2026-12-09": 0, "2026-12-10": 1, "2026-12-11": 1, "2026-12-12": 1, "2026-12-13": 0 };
    for (const [d, on] of Object.entries(days)) expect(!!w.dueSlot(sast(`${d}T12:25:00`), "story")).toBe(!!on);
  });
});

describe("livePriceRand", () => {
  it("cents integers → rand, lowest AVAILABLE variant, floored", () => {
    expect(w.livePriceRand({ variants: [{ price: 75000, available: true }, { price: 65000, available: false }] })).toBe(750);
    expect(w.livePriceRand({ variants: [{ price: 74999, available: true }] })).toBe(749);
  });
  it("different variant prices → caption says from", () => {
    const r = w.livePriceRange({ variants: [{ price: 35000, available: true }, { price: 40000, available: true }] });
    expect(r).toEqual({ from: 350, to: 400 });
    expect(w.captionFor("T", 350, 400)).toBe("T — from R350 online now.");
  });
  it("nothing available / unreadable → null (the post is skipped)", () => {
    expect(w.livePriceRand({ variants: [{ price: 75000, available: false }] })).toBeNull();
    expect(w.livePriceRand({ available: false, variants: [{ price: 75000, available: true }] })).toBeNull();
    expect(w.livePriceRand(null)).toBeNull();
    expect(w.livePriceRand({ variants: [{ price: 0, available: true }] })).toBeNull();
  });
});

describe("caption and record", () => {
  it("live title and live price; photo and record carry the price read", () => {
    expect(w.captionFor("Nylon woven tracksuit", 780)).toBe("Nylon woven tracksuit — R780 online now.");
    const r = w.buildRecord({ format: "feed", at: 5, photo: { pid: "p1", url: "U" }, cand: { link: "L", name: "n", displayName: "d", handle: "h" }, price: 780, title: "T", imageUrl: "I", nowMs: 1 });
    expect(r.status).toBe("approved"); expect(r.costUSD).toBe(0); expect(r.caption).toBe("T — R780 online now.");
    expect(r.media[0].url).toBe("I"); expect(r.weekly.priceRand).toBe(780);
  });
});

describe("pickNext", () => {
  const ph = [{ pid: "a", cat: "x" }, { pid: "b", cat: "y" }, { pid: "c", cat: "x" }];
  it("unused, different category from the last, deterministic", () => {
    expect(w.pickNext(ph, new Set(), "x", () => true).pid).toBe("b");
    expect(w.pickNext(ph, new Set(["b"]), "x", () => true).pid).toBe("a");   // only same category left → still posts
    expect(w.pickNext(ph, new Set(["a", "b", "c"]), "", () => true)).toBeNull();
  });
});
