// In the made-up-data build (src/next/writes.js says MADE_UP) every P24 write is on for the same-writes jobs, except
// what posts, pays or starts a photo: that stays off even there.
import { describe, expect, it, vi } from "vitest";

vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
import { KEEP_OFF, guard, tested } from "./P24-blackfriday-parts.jsx";

describe("the write switch in the made-up-data build", () => {
  it("the jobs' writes are on and their handlers run", () => {
    for (const a of ["bf.open", "bfc.open", "bf.select", "approve", "reject", "reset", "use", "bulk", "undo", "approveBig", "notForSale", "undoRemove", "extend", "endSale"]) expect(tested(a)).toBe(true);
    const fn = vi.fn(); guard("approve", fn)(1); expect(fn).toHaveBeenCalledWith(1);
  });
  it("Generate, Find online, Repost, Done approving, the schedule, a sale price and Replace stay off", () => {
    for (const a of ["generate", "findOnline", "repost", "postNow", "schedule", "sale", "replace"]) {
      expect(KEEP_OFF.has(a)).toBe(true); expect(tested(a)).toBe(false);
      const fn = vi.fn(); guard(a, fn)(); expect(fn).not.toHaveBeenCalled();
    }
  });
});
