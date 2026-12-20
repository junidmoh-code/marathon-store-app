// RECEIVE GRACE (S125, Junid 20 Dec 2026): a reject of a cell inside 24 h after that cell was
// credited (received into the location, or sent to it from Central) says nothing about the
// count — the units may still be in boxes. Replaces the manual receiving session's protection.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { planRefusalWriteoffs } = require("../lib/refusal-writeoff.cjs");

const NOW = Date.parse("2026-12-21T12:00:00.000Z");
const H = 3600e3;
const iso = (ms) => new Date(ms).toISOString();
const PID = "pG";
const CONFIG = { enabled: true, mode: { hub2: "live", "marathon-pe": "live" }, routes: { "marathon-pe": "hub2", hub2: "central" }, ruleBasedTargets: true };
const cell = (qty) => ({ qty, v: 4, mv: "seed", lastType: "transfer_out", updatedAt: "2026-12-20T08:00:00.000Z" });
const refusal = (at, size = "M") => ({ productId: PID, size, qty: 2, requestingLocation: "marathon-pe", status: "cancelled",
  createdAt: iso(at - 2 * H), resolvedAt: iso(at), createdFrom: { engine: true, source: "hub2" } });
const world = (refusedAts, movements, size = "M") => ({
  nowMs: NOW, config: CONFIG, windowStartMs: NOW - 45 * 864e5, products: { [PID]: { name: "G", productType: "clothing", sizes: ["M", "L"] } },
  stock: { hub2: { [PID]: { M: cell(3), L: cell(3) } }, "marathon-pe": { [PID]: { M: cell(0), L: cell(0) } }, central: {} },
  refillRequests: Object.fromEntries(refusedAts.map((a, i) => [`r${i}`, refusal(a, size)])),
  movements, cursors: {}, network: null,
});
const credit = (ts, over = {}) => ({ type: "received", to: "hub2", productId: PID, size: "M", qty: 6, ts: iso(ts), ...over });
const THREE_AFTER = [NOW - 3 * H, NOW - 2 * H, NOW - 1 * H];   // 3 rejects, an hour apart

test("baseline: three rejects with no credit write the cell off", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, []));
  assert.equal(out.writeoffs.length, 1, JSON.stringify(out));
  assert.equal(out.graced.length, 0);
});

test("three rejects inside 24 h after the cell was RECEIVED are ignored: no write-off, counted as graced", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, [credit(NOW - 5 * H)]));
  assert.equal(out.writeoffs.length, 0);
  assert.equal(out.graced.length, 3);
});

test("a send from Central into the cell is a credit too", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, [credit(NOW - 5 * H, { type: "transfer_out", from: "central" })]));
  assert.equal(out.writeoffs.length, 0);
  assert.equal(out.graced.length, 3);
});

test("rejects more than 24 h after the credit are real: write-off", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, [credit(NOW - 30 * H)]));
  assert.equal(out.writeoffs.length, 1);
  assert.equal(out.graced.length, 0);
});

test("per CELL, not per product: a credit of size L does not excuse rejects of size M", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, [credit(NOW - 5 * H, { size: "L" })]));
  assert.equal(out.writeoffs.length, 1);
  assert.equal(out.graced.length, 0);
});

test("a credit of ANOTHER location does not excuse this one", () => {
  const out = planRefusalWriteoffs(world(THREE_AFTER, [credit(NOW - 5 * H, { to: "hub1" })]));
  assert.equal(out.writeoffs.length, 1);
});

test("only rejects inside the window are dropped: one reject before the credit still counts", () => {
  const out = planRefusalWriteoffs(world([NOW - 9 * H, NOW - 2 * H, NOW - 1 * H], [credit(NOW - 5 * H)]));
  assert.equal(out.graced.length, 2);
  assert.equal(out.writeoffs.length, 0, "1 counted reject is not 3 in a row");
});

test("a graced refusal still matches ORPHAN REPAIR by id (graced events are marked, not removed)", () => {
  const w = world(THREE_AFTER, [credit(NOW - 5 * H)]);
  const out = planRefusalWriteoffs(w);
  assert.equal(out.writeoffs.length, 0);
  assert.equal(out.graced.length, 3);
  // the cursor already past the first two: only the newest is "new this run"
  const w2 = { ...w, cursors: { hub2: { [PID]: { M: { throughMs: THREE_AFTER[1] } } } } };
  assert.equal(planRefusalWriteoffs(w2).graced.length, 1);
});
