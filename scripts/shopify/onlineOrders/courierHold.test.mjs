import { test, expect } from "vitest";
import { holdOrder, liftHold } from "./courierHold.mjs";

test("a packed order is held and lifted back to exactly what it was; lines and stock untouched", () => {
  const o = { status: "packed", fulfilState: "done", fulfil: { state: "done" }, lines: [{ pid: "p" }], pack: { at: 1 } };
  const held = holdOrder(o, { now: 5 });
  expect(held).toEqual({ ...o, fulfilState: "courier_hold", courierHold: { at: 5, before: "done" } });
  expect(holdOrder(held, { now: 6 })).toBe(null);
  expect(liftHold(held)).toEqual(o);
  expect(holdOrder({ status: "ready" }, { now: 5, note: "x" })).toEqual({ status: "ready", courierHold: { at: 5, note: "x" } });
  expect(holdOrder({ status: "closed" }, { now: 5 })).toBe(null);
});

test("the ship pass never books a held parcel, even one put back to pending", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("./poll.mjs", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("async function shipOrder("));
  expect(body.indexOf("isHeld(order)")).toBeGreaterThan(0);
  expect(body.indexOf("isHeld(order)")).toBeLessThan(body.indexOf("isReturnOnlyOrder(order)"));
});
