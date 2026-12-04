// Hub 3 footwear keeps 2 per size, ask at 1 (Junid, 3 Dec 2026). Pinned so no
// script or default can bring the old 3 back.
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { readdirSync, readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
const require = createRequire(import.meta.url);
const { HUB3_LEG } = require("./centralClothingPolicy.cjs");
const { planHub3Trim } = require("./hub3KeepTrim.cjs");
const { resolveTarget } = require("../../functions/lib/refill-engine.cjs");
const { HUB3_SNEAKER_KEEP } = require("../../functions/lib/concrete-division.cjs");
const { FOOTWEAR_CATEGORY_KEYS } = require("../../functions/lib/policy-resolve.cjs");
const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("Hub 3 footwear keep", () => {
  it("every footwear category resolves 2 per size, ask at 1, and only where Hub 3 holds the product", () => {
    const config = { mode: {}, routes: { hub1: "central", hub2: "central" }, concreteDivision: { shopOnly: { perSize: 2, oneSize: 5 } },
      policyGroups: { "footwear-all": { armed: true, memberCategoryKeys: [...FOOTWEAR_CATEGORY_KEYS], policy: { perSize: true, hub3: HUB3_LEG } } } };
    const products = {}, hub3 = {}, central = {};
    for (const k of FOOTWEAR_CATEGORY_KEYS) {
      products[k] = { id: k, name: k, category: "Footwear", categoryKey: k, productType: "sneaker", sizes: ["8"] };
      hub3[k] = { 8: { qty: 1 } }; central[k] = { 8: { qty: 9 } };
    }
    products.elsewhere = { ...products.sneakers, id: "elsewhere" };
    central.elsewhere = { 8: { qty: 9 } };
    const ctx = { targets: {}, config, products, stock: { hub3, central } };
    for (const k of FOOTWEAR_CATEGORY_KEYS) expect(resolveTarget(ctx, "hub3", k, "8"), k).toMatchObject({ target: 2, reorderPoint: 1 });
    expect(resolveTarget(ctx, "hub3", "elsewhere", "8")).toBe(null);
    expect(HUB3_SNEAKER_KEEP).toEqual({ target: 2, reorderPoint: 1 });
  });

  it("no script that writes policy carries a Hub 3 keep of its own", () => {
    const writers = readdirSync(SCRIPTS).filter((f) => /^(apply|arm|rearm|seed)-.*\.mjs$/.test(f));
    expect(writers.length).toBeGreaterThan(3);
    for (const f of writers) expect(readFileSync(join(SCRIPTS, f), "utf8"), f).not.toMatch(/hub3["']?\s*:\s*\{[^}]*target/);
  });
});

describe("planHub3Trim", () => {
  const products = { shoe: { category: "Footwear", categoryKey: "sneakers", productType: "sneaker" }, tee: { category: "Clothing", categoryKey: "t-shirts", productType: "clothing" } };
  const row = (o = {}) => ({ status: "open", requestingLocation: "hub3", productId: "shoe", size: "8", qty: 3, createdAt: "2026-12-01", createdFrom: { source: "central", divisionSolve: true }, ...o });
  const plan = (requests, o = {}) => planHub3Trim({ requests, products, lockedIds: new Set(), movedIds: new Set(), onHand: () => 0, targetFor: () => 2, nowMs: 0, ...o });

  it("3 comes down to 2, on-hand counts, no need left is withdrawn, nothing grows", () => {
    expect(plan({ a: row() }).changes).toMatchObject([{ id: "a", from: 3, to: 2 }]);
    expect(plan({ a: row() }, { onHand: () => 1 }).changes).toMatchObject([{ to: 1 }]);
    expect(plan({ a: row() }, { onHand: () => 2 }).changes).toMatchObject([{ to: 0 }]);
    expect(plan({ a: row({ qty: 1 }) }).changes).toEqual([]);
  });
  it("leaves started, locked, non-footwear, other-location and unarmed requests alone", () => {
    expect(plan({ a: row({ sentQty: 1 }) }).changes).toEqual([]);
    expect(plan({ a: row({ picking: { atMs: 0 } }) }).changes).toEqual([]);
    expect(plan({ a: row() }, { lockedIds: new Set(["a"]) }).changes).toEqual([]);
    expect(plan({ a: row() }, { movedIds: new Set(["a"]) }).changes).toEqual([]);
    expect(plan({ a: row({ productId: "tee" }), b: row({ requestingLocation: "hub2" }), c: row({ status: "fulfilled" }) }).changes).toEqual([]);
    expect(plan({ a: row() }, { targetFor: () => null }).changes).toEqual([]);
  });
  it("two requests for one size share the same room, and a started one uses it first", () => {
    expect(plan({ a: row({ qty: 1 }), b: row({ qty: 2, createdAt: "2026-12-02" }) }).changes).toMatchObject([{ id: "b", from: 2, to: 1 }]);
    expect(plan({ a: row({ qty: 3, sentQty: 2 }), b: row({ qty: 2 }) }).changes).toMatchObject([{ id: "b", to: 1 }]);
  });
});
