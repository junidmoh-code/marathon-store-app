import { describe, it, expect } from "vitest";
import { restockMap, restockFirst, isHiddenRow, restockLine, windowDaysOf, windowStartKey, sizesOnHand } from "./restockCore";
import { receiveText } from "../newArrivals/newArrivalsView";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-05T10:00:00.000Z");
const rec = (pid, daysAgo, restock = true) => ({ pid, firstAt: NOW - daysAgo * DAY, restock });

describe("restockCore (Junid, 5 Dec 2026)", () => {
  it("the window is one setting: 40 days unless settings/restockWindowDays says otherwise", () => {
    expect([windowDaysOf(undefined), windowDaysOf(14), windowDaysOf("x"), windowDaysOf(500)]).toEqual([40, 14, 40, 120]);
    expect(windowStartKey(NOW, 14)).toBe(`t${NOW - 14 * DAY}`);
    const m = restockMap({ a: rec("p1", 3), b: rec("p2", 20), c: rec("p3", 2, false) }, NOW, 14);
    expect([...m.keys()]).toEqual(["p1"]);
  });
  it("restocks first, newest receive first; the rest keep their order", () => {
    const m = restockMap({ a: rec("p3", 5), b: rec("p4", 1) }, NOW, 40);
    expect(restockFirst([{ pid: "p1" }, { pid: "p3" }, { pid: "p2" }, { pid: "p4" }], m).map((c) => c.pid)).toEqual(["p4", "p3", "p1", "p2"]);
  });
  it("a hide holds until the next receive", () => {
    const r = rec("p1", 1);
    expect(isHiddenRow({ p1: { at: r.firstAt - 1 } }, "p1", r)).toBe(false);
    expect(isHiddenRow({ p1: { at: r.firstAt + 1 } }, "p1", r)).toBe(true);
    expect(isHiddenRow({ p1: { at: 1 } }, "p1", null)).toBe(true);
    expect(isHiddenRow(null, "p1", r)).toBe(false);
    // The server's time of the receive decides (a device clock running fast never outlives a Hide).
    expect(isHiddenRow({ p1: { at: r.firstAt + 10 } }, "p1", { ...r, seenAt: r.firstAt + 5 })).toBe(true);
    expect(isHiddenRow({ p1: { at: r.firstAt + 10 } }, "p1", { ...r, seenAt: r.firstAt + 50 })).toBe(false);
  });
  it("the card's line and the list's line", () => {
    expect(sizesOnHand({ L: { qty: 1 }, S: { qty: 2 }, M: { qty: 0 }, _meta: {} })).toBe("S×2, L×1");
    expect(restockLine({ firstAt: Date.parse("2026-12-04T08:00:00Z") }, { "8_5": { qty: 2 }, 8: { qty: 1 } })).toBe("Restock 4 Dec · Central 3: 8×1, 8.5×2");
    expect(receiveText({ at: Date.parse("2026-12-05T07:14:00Z"), sizes: "7: 2, 8: 1", restock: true, central: 5 })).toBe("Received again 5 Dec 09:14 · 7: 2, 8: 1 · Central now 5");
    expect(receiveText({ at: Date.parse("2026-12-05T07:14:00Z"), sizes: "M: 4", restock: false })).toBe("Received 5 Dec 09:14 · M: 4");
    expect(receiveText(null)).toBeNull();
  });
});
