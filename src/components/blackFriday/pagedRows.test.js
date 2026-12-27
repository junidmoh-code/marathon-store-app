// The next page of the list is never held back as "new" (Junid, 27 Dec 2026: the list ended in nothing, "98 new" on the bar).
import { it, expect } from "vitest";
import { freeze, stableView } from "./stableRows";
const row = (pid) => ({ pid, tab: "review" });
it("rows of a further page join at the end, wherever the card sorts them; a really new row still waits for the bar", () => {
  const fz = freeze(["a", "b", "c"].map(row));
  const now = ["new", "a", "p1", "b", "p2", "c"].map(row); // sorted in between after an approval
  const before = stableView(fz, now);
  expect([before.rows.map((r) => r.pid), before.fresh]).toEqual([["a", "b", "c"], 3]);
  const v = stableView(fz, now, { paged: new Set(["p1", "p2"]) });
  expect([v.rows.map((r) => r.pid), v.fresh]).toEqual([["a", "b", "c", "p1", "p2"], 1]);
});
