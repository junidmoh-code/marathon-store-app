import { describe, it, expect } from "vitest";
import { cleanList, skipReason, LIST_AT } from "./s24-reverse-reject-writeoffs.mjs";

const doc = { candidates: [
  { writeoffId: "rwo_1_central_p1_8", locationId: "central", productId: "p1", size: "8", qtyRemoved: 2, since: { qtyToday: 0 }, doubleCountRisk: null },
  { writeoffId: "rwo_2_hub2_p2_M", locationId: "hub2", productId: "p2", size: "M", qtyRemoved: 1, since: { qtyToday: 3 }, doubleCountRisk: "shows 3 today" },
  { writeoffId: "rwo_3_hub2_p3_5.5", locationId: "hub2", productId: "p3", size: "5.5", qtyRemoved: 1, since: { qtyToday: 0 }, doubleCountRisk: null },
] };

describe("s24 reversal", () => {
  it("the double-count ones are never in the list; cell keys fold like /stock", () => {
    const l = cleanList(doc);
    expect(l.map((x) => x.pid)).toEqual(["p1", "p3"]);
    expect(l[1].cellKey).toBe("5_5");
    expect(l[0].movementId).toBe("s24rev_rwo_1_central_p1_8");
  });
  it("skips anything that changed since the list", () => {
    const it0 = cleanList(doc)[0];
    expect(skipReason(it0, { qty: 0, updatedAt: "2026-11-01T00:00:00Z" }, null, [])).toBeNull();
    expect(skipReason(it0, null, null, [])).toBeNull();
    expect(skipReason(it0, { qty: 1 }, null, [])).toMatch(/quantity changed/);
    expect(skipReason(it0, { qty: 0, updatedAt: new Date(Date.parse(LIST_AT) + 1000).toISOString() }, null, [])).toMatch(/written since/);
    expect(skipReason(it0, { qty: 0 }, null, [{ type: "online_reserve", qty: 1, ts: "x" }])).toMatch(/movement since/);
    expect(skipReason(it0, { qty: 0 }, { qty: 2 }, [])).toMatch(/already marked/);
    // a mark this run wrote, with no stock write behind it, is resumed
    expect(skipReason(it0, { qty: 0 }, { qty: 2, movementId: it0.movementId }, [], false)).toBeNull();
    expect(skipReason(it0, { qty: 0 }, { qty: 2, movementId: it0.movementId }, [], true)).toMatch(/already marked/);
  });
});
