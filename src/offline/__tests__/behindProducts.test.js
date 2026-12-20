import { describe, it, expect } from "vitest";
import { withoutBehindLegs, BEHIND_GRACE_MS, LIVE_WHILE_BEHIND } from "../servingDecision";

const all = ["locations", "users", "customers", "products", "stock", "orders", "refills", "displayRows", "restockRequests"];
const staff = LIVE_WHILE_BEHIND;
const kept = (l) => l.filter((x) => !staff.includes(x));
const NOW = 1e9;

describe("a saved copy that is behind does not answer the legs staff work from", () => {
  it("caught up, or inside the 2 minute grace: everything is served from the saved copy", () => {
    expect(withoutBehindLegs(all, { behind: false, behindSince: null, now: NOW })).toEqual(all);
    expect(withoutBehindLegs(all, { behind: true, behindSince: NOW - BEHIND_GRACE_MS, now: NOW })).toEqual(all);
  });
  it("behind for more than 2 minutes: products, stock, orders, refills read live; customers and config stay", () => {
    const r = withoutBehindLegs(all, { behind: true, behindSince: NOW - BEHIND_GRACE_MS - 1, now: NOW });
    expect(r).toEqual(kept(all));
    for (const leg of ["products", "stock", "orders", "refills"]) expect(r).not.toContain(leg);
    for (const leg of ["customers", "locations", "users"]) expect(r).toContain(leg);
  });
  it("a scoped copy name (orders@marathon-pe) is dropped like its leg", () => {
    expect(withoutBehindLegs(["orders@marathon-pe", "customers"], { behind: true, behindSince: 0, now: NOW })).toEqual(["customers"]);
  });
  it("offline keeps the saved copy, whatever else is true", () => {
    expect(withoutBehindLegs(all, { behind: true, behindSince: 0, now: NOW, connected: false, sticky: true, holdUntil: NOW + 1 })).toEqual(all);
  });
  it("a phone found behind last time reads live from the first moment, until two passes in a row reached the end", () => {
    expect(withoutBehindLegs(all, { behind: false, behindSince: null, now: NOW, sticky: true, caughtUpThisSession: false })).toEqual(kept(all));
    expect(withoutBehindLegs(all, { behind: false, behindSince: null, now: NOW, sticky: true, caughtUpThisSession: true })).toEqual(all);
  });
  it("no flapping: once live, a leg stays live until the hold ends even if one pass looks caught up", () => {
    expect(withoutBehindLegs(all, { behind: false, behindSince: null, now: NOW, holdUntil: NOW + 1000, caughtUpThisSession: true })).toEqual(kept(all));
    expect(withoutBehindLegs(all, { behind: false, behindSince: null, now: NOW, holdUntil: NOW - 1, caughtUpThisSession: true })).toEqual(all);
  });
});
