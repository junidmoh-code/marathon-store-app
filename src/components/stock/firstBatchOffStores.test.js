// firstBatchOffStores (Junid, 5 Dec 2026, S27-HUBMOVE): no first batch straight to Marathon PE or Trophy.
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { firstBatchEligible, firstBatchOffFor, FIRST_BATCH_OFF_KEY } from "./firstBatchCore.js";

const ROUTES = { hub1: "central", hub2: "central", trophy: "hub2", "marathon-pe": "hub2" };
const TEE = { category: "Clothing", subcategory: "T-Shirts", categoryKey: "t-shirts" };

describe("firstBatchOffStores", () => {
  const base = { source: "central", store: "trophy", product: TEE, productId: "p1", routes: ROUTES, hub2Present: false };
  it("a switched-off shop never takes the first batch, on either branch", () => {
    expect(firstBatchEligible(base)).toBe(true);
    expect(firstBatchEligible({ ...base, offStores: { trophy: true } })).toBe(false);
    expect(firstBatchEligible({ ...base, store: "marathon-pe", offStores: { "marathon-pe": true } })).toBe(false);
    expect(firstBatchEligible({ ...base, centralFed: true, offStores: { trophy: true } })).toBe(false);
  });
  it("a shop not named is unchanged (Concrete's central-fed batch, Trophy when only PE is off)", () => {
    expect(firstBatchEligible({ ...base, store: "concrete", centralFed: true, offStores: { trophy: true, "marathon-pe": true } })).toBe(true);
    expect(firstBatchEligible({ ...base, offStores: { "marathon-pe": true } })).toBe(true);
  });
  it("only the value true counts, and the server twin agrees", () => {
    const srv = createRequire(import.meta.url)("../../../functions/lib/first-batch.cjs");
    expect(srv.FIRST_BATCH_OFF_KEY).toBe(FIRST_BATCH_OFF_KEY);
    for (const [off, store] of [[{ trophy: true }, "trophy"], [{ trophy: "true" }, "trophy"], [null, "trophy"], [{ trophy: true }, "marathon-pe"], [{ trophy: true }, ""]]) {
      expect(firstBatchOffFor(off, store)).toBe(srv.firstBatchOffFor(off, store));
    }
    expect(firstBatchOffFor({ trophy: "true" }, "trophy")).toBe(false);
  });
});
