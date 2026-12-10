const test = require("node:test");
const assert = require("node:assert");
const { compactDay } = require("../insightsRollup/rollupCodec.cjs");
const { POPULAR_PATH, weekDates, rankSneakers, buildPopular } = require("../popularSneakers/core.cjs");

const placed = (productId, extra = {}) => ({ action: "placed", productType: "sneaker", productCategory: "Footwear", productId, productName: productId, timestamp: "2026-12-08T08:00:00.000Z", ...extra });

function fakeDb(data) {
  const reads = [], writes = [];
  return { reads, writes, ref: (path) => ({
    once: async () => { reads.push(path); return { val: () => data[path] ?? null }; },
    set: async (v) => { writes.push([path, v]); },
  }) };
}

test("the week is the seven SA days before today", () => {
  // Monday 14 Dec 01:10 SAST
  assert.deepStrictEqual(weekDates(Date.parse("2026-12-13T23:10:00Z")),
    ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
});

test("only placed sneaker lines count, most ordered first", () => {
  const events = [placed("b"), placed("a"), placed("b"),
    placed("c", { productType: "clothing" }), placed("d", { action: "ready" }), placed(""), placed("perfume", { productCategory: "Perfume" })];
  assert.deepStrictEqual(rankSneakers(events), [{ id: "b", n: 2 }, { id: "a", n: 1 }]);
  assert.strictEqual(rankSneakers(events, 1).length, 1);
});

test("reads only the seven day nodes and writes the one small node", async () => {
  const day = compactDay([placed("x"), placed("x")], { date: "2026-12-08" });
  const db = fakeDb({ "insights_rollup/days/2026-12-08": day });
  const res = await buildPopular({ db, nowMs: Date.parse("2026-12-13T23:10:00Z") });
  assert.deepStrictEqual(res, { written: true, days: 1, count: 1 });
  assert.strictEqual(db.reads.length, 7);
  assert.ok(db.reads.every((p) => p.startsWith("insights_rollup/days/")));
  assert.strictEqual(db.writes[0][0], POPULAR_PATH);
  assert.deepStrictEqual(db.writes[0][1].items, [{ id: "x", n: 2 }]);
});

test("an empty week keeps the old list", async () => {
  const db = fakeDb({});
  assert.strictEqual((await buildPopular({ db, nowMs: Date.now() })).written, false);
  assert.strictEqual(db.writes.length, 0);
});
