import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { judgeReversalLine } from "./unsolvedBagReversal.mjs";

const require = createRequire(import.meta.url);
const { policyCategoryKey } = require("../../functions/lib/refill-engine.cjs");
const { stockCellKey } = require("../../functions/lib/admin-movement.cjs");

const BAG = { name: "Alo shoulder bag", categoryKey: "bags", productType: "clothing", sizes: ["_"] };
const RR = { status: "fulfilled", requestingLocation: "hub2", createdFrom: { engine: true, source: "central", runId: "r" }, fulfilledBy: { movementId: "rrf_-P1", qty: 4 }, productId: "b", size: "_" };
const MV = { type: "transfer_out", from: "central", to: "hub2", qty: 4, size: "_", before: { central: 6, hub2: 0 } };
const CELL = { _: { qty: 4, v: 0, mv: "rrf_-P1", lastType: "transfer_out" } };
const judge = (over = {}) => judgeReversalLine({ rr: RR, movement: MV, hub2Node: CELL, hub2Target: null, hub2Seat: null, product: BAG, policyCategoryKey, stockCellKey, ...over });

describe("judgeReversalLine — which Hub 2 bag fulfil is reversed (Junid, 30 Nov 2026)", () => {
  it("a new bag whose only Hub 2 history is this refill is reversed, exactly its qty", () => {
    expect(judge()).toMatchObject({ ok: true, qty: 4, key: "_", centralBefore: 6 });
  });
  it("a bag Hub 2 held before (v > 0, other history) is a genuine refill — left alone", () => {
    expect(judge({ hub2Node: { _: { ...CELL._, v: 3 } } }).ok).toBe(false);
  });
  it("a Solve seed under the refill (v bumped to 1) means it WAS Solved to Hub 2 — left alone", () => {
    expect(judge({ hub2Node: { _: { ...CELL._, v: 1 } } }).ok).toBe(false);
  });
  it("a unit sold or moved on since (qty below the refill, or a later write) is skipped, never forced negative", () => {
    expect(judge({ hub2Node: { _: { ...CELL._, qty: 3 } } }).ok).toBe(false);
    expect(judge({ hub2Node: { _: { ...CELL._, qty: 3, mv: "sold:x" } } }).ok).toBe(false);
  });
  it("a Hub 2 target row or seat means it was placed by hand — left alone", () => {
    expect(judge({ hub2Target: { _: { target: 4 } } }).ok).toBe(false);
    expect(judge({ hub2Seat: { via: "solve" } }).ok).toBe(false);
  });
  it("not a bag, not scan-raised, not Central→Hub 2, already reversed: left alone", () => {
    expect(judge({ product: { ...BAG, categoryKey: "t-shirts" } }).ok).toBe(false);
    expect(judge({ rr: { ...RR, createdFrom: { via: "missing_products_solve", source: "central" } } }).ok).toBe(false);
    expect(judge({ movement: { ...MV, from: "hub1" } }).ok).toBe(false);
    expect(judge({ rr: { ...RR, reversal: { movementId: "rrfrev_-P1" } } })).toMatchObject({ ok: false, done: true });
  });
  it("a second cell at Hub 2 for the product means it is placed there — left alone", () => {
    expect(judge({ hub2Node: { ...CELL, M: { qty: 0, v: 0, mv: "seed" } } }).ok).toBe(false);
  });
});
