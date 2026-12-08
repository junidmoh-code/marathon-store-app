// S32 — every special stores the price it returns to and when it was set, and the
// server's generated price-batch core is the app's, byte for byte.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { buildSpecialStartPlan } from "./specials";
import { bundleText, OUT } from "../../scripts/build-price-batch-shared.mjs";

describe("specials store originalPrice + specialSetAt", () => {
  it("writes both on every new special entry", () => {
    const plan = buildSpecialStartPlan({
      products: [{ id: "p1", name: "AF1", retailPrice: 750 }], selectedIds: ["p1"],
      mode: "absolute", priceDraft: "450", startedAt: "2026-12-08T10:00:00.000Z",
    });
    expect(plan.ok).toBe(true);
    expect(plan.entries.p1.originalPrice).toBe(750);
    expect(plan.entries.p1.wasPrice).toBe(750);
    expect(plan.entries.p1.specialSetAt).toBe(Date.parse("2026-12-08T10:00:00.000Z"));
    expect(plan.aux[0].to.originalPrice).toBe(750);
  });
});

describe("functions/specialRevert/priceBatch.generated.cjs", () => {
  it("is up to date with src/utils/priceBatch.js (run node scripts/build-price-batch-shared.mjs)", async () => {
    expect(readFileSync(OUT, "utf8")).toBe(await bundleText());
  });
});
