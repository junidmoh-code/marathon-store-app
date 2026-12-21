import { describe, it, expect } from "vitest";
import { liveKeysForTyped, overlayLiveOrders, trackableOrders, lookupOrderByNumber } from "./orderNumberLookup";

// 21 Dec 2026 11:48 SAST = 09:48Z
const NOW = Date.parse("2026-12-21T09:48:00Z");
const mk = (id, createdAt, extra = {}) => ({ id, createdAt, status: "incoming", destShop: "marathon-pe", customerName: "A B", ...extra });
const track = (copy, live, typed, now = NOW) => {
  const list = trackableOrders(overlayLiveOrders(copy, live), now);
  return lookupOrderByNumber(list, typed, { nowMs: now });
};

describe("live read for a typed number (S130)", () => {
  it("keys: number → padded key, prefix kept, website code as typed", () => {
    expect(liveKeysForTyped("357")).toEqual(["357"]);
    expect(liveKeysForTyped("#7")).toEqual(["007"]);
    expect(liveKeysForTyped("p7")).toEqual(["P007"]);
    expect(liveKeysForTyped("fbq")).toEqual(["fbq", "FBQ"]);
    expect(liveKeysForTyped("a/b")).toEqual([]);
    expect(liveKeysForTyped("")).toEqual([]);
  });
  it("THE CAUSE: a copy that has not got today's 357 → the live read finds it", () => {
    expect(track([], new Map(), "357").kind).toBe("none");
    const live = new Map([["357", mk("357", "2026-12-21T09:24:41Z", { status: "out_of_stock" })]]);
    const r = track([], live, "357");
    expect(r.kind).toBe("one");
    expect(r.options[0].order.status).toBe("out_of_stock");
  });
  it("copy holds YESTERDAY's 357 under the same key; live record (today) wins", () => {
    const copy = [mk("357", "2026-12-20T09:00:00Z")];
    expect(track(copy, new Map(), "357").kind).toBe("none");
    const live = new Map([["357", mk("357", "2026-12-21T09:24:41Z")]]);
    expect(track(copy, live, "357").options[0].order.createdAt).toBe("2026-12-21T09:24:41Z");
  });
  it("yesterday's same number is not returned", () => {
    const live = new Map([["357", mk("357", "2026-12-20T09:24:41Z")]]);
    expect(track([], live, "357").kind).toBe("none");
  });
  it("midnight SAST: 21:59:59Z is still the 21st-night-before; 22:00:00Z starts the new day", () => {
    const o = mk("357", "2026-12-20T21:59:59Z");           // 23:59:59 SAST on the 20th
    const live = new Map([["357", o]]);
    expect(track([], live, "357", Date.parse("2026-12-20T22:00:00Z")).kind).toBe("none");  // 00:00 SAST on the 21st
    expect(track([], live, "357", Date.parse("2026-12-20T21:59:59Z")).kind).toBe("one");
    const o2 = mk("357", "2026-12-20T22:00:00Z");           // 00:00:00 SAST on the 21st
    expect(track([], new Map([["357", o2]]), "357", Date.parse("2026-12-21T09:48:00Z")).kind).toBe("one");
  });
  it("a website order from an earlier day is still found", () => {
    const live = new Map([["YSR", mk("YSR", "2026-12-19T19:12:21Z", { channel: "online" })]]);
    const list = trackableOrders(overlayLiveOrders([], live), NOW);
    expect(list.find((o) => o.id === "YSR")).toBeTruthy();
  });
  it("the live copy wins for the same order, so later status changes are not masked", () => {
    const copy = [mk("357", "2026-12-21T09:24:41Z", { status: "collected" })];
    const live = new Map([["357", mk("357", "2026-12-21T09:24:41Z", { status: "ready" })]]);
    expect(overlayLiveOrders(copy, live)[0].status).toBe("collected");
  });
  it("an empty or cancelled answer is ignored", () => {
    const copy = [mk("357", "2026-12-21T09:24:41Z")];
    expect(overlayLiveOrders(copy, new Map([["357", null]]))).toEqual(copy);
    expect(overlayLiveOrders([], new Map([["357", { status: "cancelled" }]]))).toEqual([]);
  });
  it("typed values that could be paths are refused; long input too", () => {
    for (const bad of ["a/b", "a.b", "a#b", "a$b", "a[b", "a b", "x".repeat(41)]) expect(liveKeysForTyped(bad)).toEqual([]);
  });
  it("a refill line never answers", () => {
    const live = new Map([["R357-1", mk("R357-1", "2026-12-21T09:24:41Z", { customerName: "Shop Refill" })]]);
    expect(track([], live, "357").kind).toBe("none");
  });
});
