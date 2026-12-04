import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
const w = createRequire(import.meta.url)("../../functions/lib/social-weekly.cjs");
const D = 86400000, sast = (iso) => Date.parse(iso + "+02:00");
const fmt = (ms) => new Date(ms + 7200000).toISOString().slice(0, 16);

describe("weekSlots: Mon/Tue/Thu/Fri/Sat, story 12:30, feed 18:30 SAST", () => {
  it("never Wednesday or Sunday, and the right clock times", () => {
    const s = w.weekSlots(sast("2026-12-04T11:00:00"), 5);   // Friday morning
    expect(s.map((x) => x.day)).toEqual(["2026-12-04", "2026-12-05", "2026-12-07", "2026-12-08", "2026-12-10"]);
    expect(s.map((x) => fmt(x.storyAt).slice(11))).toEqual(Array(5).fill("12:30"));
    expect(s.map((x) => fmt(x.feedAt).slice(11))).toEqual(Array(5).fill("18:30"));
  });
  it("a story slot already gone is skipped, not back-dated", () => {
    expect(w.weekSlots(sast("2026-12-04T13:00:00"), 1)[0].day).toBe("2026-12-05");
  });
  it("five days make five feed and five stories a week", () => {
    expect(w.POST_DAYS.length).toBe(5);
  });
});

const src = (pid, postedAt = 0) => ({ drawnPrice: 750, postId: "p" + pid, pid, slot: "shoe", feedUrl: "f" + pid, storyUrl: "s" + pid, postedAt });
const cand = (pid) => ({ pid, retailPrice: 750, name: "N" + pid, displayName: "Nike " + pid, handle: "h" + pid, link: "https://x/products/h" + pid });

describe("pickSources", () => {
  const now = sast("2026-12-04T11:00:00"), slots = w.weekSlots(now, 3);
  it("only live pids; skips used in the last 21 days; longest-rested first; no pid twice", () => {
    const sources = [src("a", now - 40 * D), src("b", now - 30 * D), src("c", now - 5 * D), src("d", now - 50 * D), src("a", now - 40 * D)];
    const live = new Map(["a", "b", "c"].map((p) => [p, cand(p)]));          // d is sold out
    const picks = w.pickSources(sources, live, new Map(), slots, now);
    expect(picks.map((p) => p.source.pid)).toEqual(["a", "b"]);              // c too recent, d not live
  });
  it("a post already queued for a pid blocks it", () => {
    const picks = w.pickSources([src("a", now - 90 * D)], new Map([["a", cand("a")]]), new Map([["a", now + 2 * D]]), slots, now);
    expect(picks).toEqual([]);
  });
});

describe("price gate", () => {
  const now = sast("2026-12-04T11:00:00"), slots = w.weekSlots(now, 1);
  it("art drawn at an old price is not reused; a record with no stored price is never a source", () => {
    const live = new Map([["a", { ...cand("a"), retailPrice: 800 }]]);
    expect(w.pickSources([src("a", now - 40 * D)], live, new Map(), slots, now)).toEqual([]);
    const rec = { format: "feed", status: "posted", kind: "single", artwork: { feed: { url: "F" }, story: { url: "S" } }, products: [{ pid: "p1" }] };
    expect(w.sourceFrom("x", rec)).toBeNull();
  });
});

describe("sourceFrom / buildRecords", () => {
  const rec = { format: "feed", status: "posted", kind: "single", postedAt: 5, artwork: { feed: { url: "F" }, story: { url: "S" } }, products: [{ pid: "p1", slot: "shoe", retailPrice: 750 }] };
  it("takes only a posted single with both artworks", () => {
    expect(w.sourceFrom("x", rec).pid).toBe("p1");
    expect(w.sourceFrom("x", { ...rec, status: "approved" })).toBeNull();
    expect(w.sourceFrom("x", { ...rec, kind: "pairing" })).toBeNull();
    expect(w.sourceFrom("x", { ...rec, artwork: { feed: { url: "F" } } })).toBeNull();
    expect(w.sourceFrom("x", { ...rec, products: [{ pid: "a" }, { pid: "b" }] })).toBeNull();
  });
  it("feed and story: approved, free, scheduled at their slot, caption from the live product, no price", () => {
    const slot = w.weekSlots(sast("2026-12-04T11:00:00"), 1)[0];
    const [f, s] = w.buildRecords({ slot, source: w.sourceFrom("x", rec) }, cand("p1"), 1);
    expect([f.format, s.format]).toEqual(["feed", "story"]);
    expect([f.scheduledAt, s.scheduledAt]).toEqual([slot.feedAt, slot.storyAt]);
    expect(f.media[0].url).toBe("F"); expect(s.media[0].url).toBe("S");
    expect(f.status).toBe("approved"); expect(f.costUSD).toBe(0);
    expect(f.caption).toBe("Nike p1 — online now."); expect(f.caption).not.toMatch(/R\s?\d/);
  });
});
