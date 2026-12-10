// S66: the intake refill pop-up — which records it shows and in what order.
import { describe, it, expect, vi } from "vitest";
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null, onAuthStateChanged: () => () => {} } }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "d1" }) }));
import { sheetSteps, mineAndPending } from "./IntakeRefillSheet";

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
describe("mineAndPending", () => {
  it("only this device's pending sneaker records; left / done / other device never", () => {
    expect(mineAndPending(rec, { deviceId: "d1", uid: "u9" })).toBe(true);
    expect(mineAndPending(rec, { deviceId: "d2", uid: "u1" })).toBe(false);
    expect(mineAndPending({ ...rec, status: "done" }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, left: { at: 1 } }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, by: { uid: "u1" } }, { deviceId: "d1", uid: "u1" })).toBe(true);
  });
});
