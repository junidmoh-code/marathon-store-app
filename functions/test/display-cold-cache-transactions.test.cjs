// S107 PART C: the admin SDK calls a transaction fn first with the (cold, null) local cache.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { claimClose, coldSafe, committedReal } = require("../displayRows/lib.cjs");

function sdkDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  return { root, ref: (p) => ({ transaction: async (fn) => {
    const real = root[p] ?? null; const snap = () => ({ val: () => root[p] ?? null });
    let nv = fn(null); if (nv === undefined) return { committed: false, snapshot: snap() };
    if (JSON.stringify(nv) !== JSON.stringify(real)) { nv = fn(real); if (nv === undefined) return { committed: false, snapshot: snap() }; }
    if (nv === null) delete root[p]; else root[p] = nv; return { committed: true, snapshot: snap() };
  } }) };
}
const open = { status: "open", sizeKey: "6", openedAt: "2026-11-01T00:00:00Z" };
const close = (cur) => claimClose(cur, { at: "2026-12-18T00:00:00Z", reason: "replaced", via: "division", movementId: "m" });
const clear = (cur) => (!cur || cur.sizeKey == null ? undefined : { ...cur, sizeKey: null, size: null });

test("old bare form aborts on a cold cache even though the row is open", async () => {
  const db = sdkDb({ row: open, slot: { sizeKey: "6", size: "6" } });
  assert.equal((await db.ref("row").transaction(close)).committed, false);
  assert.equal((await db.ref("slot").transaction(clear)).committed, false);
  assert.equal(db.root.row.status, "open");
});

test("coldSafe claimClose commits against an existing open row", async () => {
  const db = sdkDb({ row: open });
  const res = await db.ref("row").transaction(coldSafe(close));
  assert.equal(committedReal(res), true); assert.equal(db.root.row.status, "closed");
});

test("coldSafe slot clear commits against a live slot", async () => {
  const db = sdkDb({ slot: { sizeKey: "6", size: "6" } });
  const res = await db.ref("slot").transaction(coldSafe(clear));
  assert.equal(committedReal(res), true); assert.equal(db.root.slot.sizeKey, null);
});

test("a row already closed, or absent, is not a real commit", async () => {
  const db = sdkDb({ row: { ...open, status: "closed" } });
  assert.equal(committedReal(await db.ref("row").transaction(coldSafe(close))), false);
  assert.equal(committedReal(await db.ref("none").transaction(coldSafe(close))), false);
  assert.equal(committedReal({ committed: true, snapshot: { val: () => null } }), false);
});
