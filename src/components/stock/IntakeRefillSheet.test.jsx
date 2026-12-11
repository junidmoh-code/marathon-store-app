// S66: the intake refill pop-up — which records it shows and in what order.
import { describe, it, expect, vi } from "vitest";
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null, onAuthStateChanged: () => () => {} } }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "d1" }) }));
import { sheetSteps, mineAndPending, newestFirst, newestRestocks } from "./IntakeRefillSheet";

const rec = {
  kind: "sneaker", status: "pending", by: { uid: "u1", deviceId: "d1" },
  steps: {
    s1: { loc: "hub1", title: "Hub 1 refill required", lines: { "10": { size: "10", qty: 2 }, "6": { size: "6", qty: 3 }, "5_5": { size: "5.5", qty: 0 } } },
    s2: { loc: "hub3", title: "Hub 3 refill required", lines: {} },
  },
  done: { hub1: { "6": { qty: 3 } } },
};
describe("sheetSteps", () => {
  it("drops empty sizes and empty steps; sizes in shoe order; done carried", () => {
    const st = sheetSteps(rec);
    expect(st.map((s) => s.loc)).toEqual(["hub1"]);
    expect(st[0].lines.map((l) => l.size)).toEqual(["6", "10"]);
    expect(st[0].lines[0].done).toEqual({ qty: 3 });
  });
});
describe("S68 step 3 — Hub 2 takes what is left, on the spot", () => {
  it("shows s3 after s1 and s2", () => {
    const st = sheetSteps({
      kind: "clothing", status: "pending",
      steps: {
        s1: { loc: "marathon-pe", title: "Take to Marathon PE now", lines: { S: { size: "S", qty: 2 } } },
        s2: { loc: "concrete", title: "Take to Concrete now", lines: { S: { size: "S", qty: 2 } } },
        s3: { loc: "hub2", title: "Take to Hub 2 now", lines: { S: { size: "S", qty: 1 } } },
      },
    });
    expect(st.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(st[2].title).toBe("Take to Hub 2 now");
  });
});
describe("mineAndPending", () => {
  it("only this device's pending sneaker records; left / done / other device never", () => {
    expect(mineAndPending(rec, { deviceId: "d1", uid: "u9" })).toBe(true);
    expect(mineAndPending(rec, { deviceId: "d2", uid: "u1" })).toBe(false);
    expect(mineAndPending({ ...rec, status: "done" }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, left: { at: 1 } }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, by: { uid: "u1" } }, { deviceId: "d1", uid: "u1" })).toBe(true);
  });
});

describe("S69 the product just saved comes first", () => {
  it("orders pending records newest save first, so an older Hub 2 step never hides a new Save", () => {
    const entries = [["p1796982035000", {}], ["p1796984395380", {}], ["p1796982408665", {}]];
    expect(entries.sort(newestFirst).map(([k]) => k)).toEqual(["p1796984395380", "p1796982408665", "p1796982035000"]);
  });
});
describe("S69 a restock of an older product sorts by when it was decided", () => {
  it("an old product id restocked now comes before a newer product saved earlier", () => {
    const e = [["p1796984395380", { at: 1796984395380 }], ["p1793024597110", { at: 1793024597110, restock: { at: 1796986000000 } }]];
    expect(e.sort(newestFirst).map(([k]) => k)).toEqual(["p1793024597110", "p1796984395380"]);
  });
});
describe("S69 restock watch list", () => {
  it("keeps this device's restocks and then the newest by restock time, max 20", () => {
    const list = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`p${100 + i}`, { at: 1000 - i, deviceId: "x" }]));
    list.p1 = { at: 1, deviceId: "me" };
    const ids = newestRestocks(list, "me");
    expect(ids.length).toBe(20); expect(ids).toContain("p1"); expect(ids).toContain("p100"); expect(ids).not.toContain("p124");
  });
});
