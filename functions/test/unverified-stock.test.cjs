// Run: cd functions && node --test test/unverified-stock.test.cjs
// Unverified units (Junid, 5 Dec 2026): which movements confirm a size and clear its mark.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb } = require("./helpers/fake-rtdb.cjs");
const { clearOnMovement, confirmedLocations } = require("../lib/unverified-stock.cjs");

const MARK = { qty: 2, at: 1, reason: "reject write-off reversed" };
const world = () => makeFakeDb({
  online_unverified: { p1: { "8": { central: { ...MARK }, hub2: { ...MARK } }, "9": { central: { ...MARK } } } },
  shopify_publish: { p1: { state: "live", liveState: "on" } },
  users: { [STAFF]: { role: "staff", username: "x" } },
});
const read = async (db, p) => (await db.ref(p).once("value")).val();
const run = (db, movement) => clearOnMovement({ db, increment: (n) => ({ ".sv": { increment: n } }) }, { mvId: "m1", movement });
const STAFF = "Ab3dE6gH9jK2mN5pQ8rS1tU4vW7x";
const base = { productId: "p1", size: "8", qty: 1, actor: STAFF };

test("a till sale of that size at that location clears the whole mark there, and marks the product for the website", async () => {
  const db = world();
  const r = await run(db, { ...base, type: "sold", from: "central" });
  assert.deepEqual(r.cleared, ["central"]);
  assert.equal(await read(db, "online_unverified/p1/8/central"), null);
  assert.ok(await read(db, "online_unverified/p1/8/hub2"), "another location keeps its mark");
  assert.ok(await read(db, "online_unverified/p1/9/central"), "another size keeps its mark");
  assert.ok(await read(db, "shopify_inventory_dirty/p1") != null);
});

test("picked and sent (a person's transfer out) clears it at the sending location only", async () => {
  const db = world();
  assert.deepEqual((await run(db, { ...base, type: "transfer_out", from: "central", to: "hub1" })).cleared, ["central"]);
  const db2 = world();
  assert.deepEqual((await run(db2, { ...base, type: "transfer_in", from: "hub2", to: "marathon-pe" })).cleared, ["hub2"]);
});

test("a person's recount (adjustment) at that location clears it, up or down", async () => {
  assert.deepEqual((await run(world(), { ...base, type: "adjustment", to: "central", reason: "count" })).cleared, ["central"]);
  assert.deepEqual((await run(world(), { ...base, type: "adjustment", from: "hub2", reason: "count" })).cleared, ["hub2"]);
});

test("a new reject write-off of the size takes the mark with it", async () => {
  assert.deepEqual((await run(world(), { ...base, type: "refusal_writeoff", from: "central", actor: "system:refusal-writeoff" })).cleared, ["central"]);
});

test("NOT cleared by: the reversal itself, an online reserve, a receive, a return, a website write-down, any system write", async () => {
  const keep = [
    { ...base, type: "adjustment", to: "central", actor: "system:s24-reversal", reason: "reject write-off reversed, new 3-reject rule, Junid 5 Dec" },
    { ...base, type: "online_reserve", from: "central", actor: "system:online-reserve" },
    { ...base, type: "online_reserve_return", to: "central", actor: "system:online-reserve" },
    { ...base, type: "online_reserve", from: "central" },
    { ...base, type: "adjustment", to: "central", actor: "script:zero-negative-cells" },
    { ...base, type: "transfer_out", from: "central", to: "hub1", actor: "sections-return-repair" },
    { ...base, type: "adjustment", from: "central", actor: "Zz9yX8wV7uT6sR5qP4oN3mL2kJ1h" },   // id-shaped, not in /users
    { ...base, type: "received", to: "central" },
    { ...base, type: "return", to: "central" },
    { ...base, type: "web_not_found", from: "central" },
    { ...base, type: "web_found", to: "central" },
    { ...base, type: "sold", from: "central", actor: "system:replay_concrete_undeducted" },
    { ...base, type: "adjustment", to: "central", actor: "system:pine-count-clear" },
    { ...base, type: "transfer_in", from: "central", to: "concrete", actor: "system:hub3-clothing-to-concrete" },
    { ...base, type: "sold", from: "central" , actor: "" },
  ];
  for (const m of keep) {
    const db = world();
    const r = await run(db, m);
    assert.deepEqual(r.cleared, [], `${m.type} ${m.actor}`);
    assert.ok(await read(db, "online_unverified/p1/8/central"), `${m.type} ${m.actor}`);
  }
});

test("a sale of an UNRELATED size or at an UNRELATED location clears nothing", async () => {
  const db = world();
  assert.deepEqual((await run(db, { ...base, size: "10", type: "sold", from: "central" })).cleared, []);
  assert.deepEqual((await run(db, { ...base, type: "sold", from: "marathon-pe" })).cleared, []);
  assert.ok(await read(db, "online_unverified/p1/8/central"));
});

test("confirmedLocations is pure and safe on junk", () => {
  assert.deepEqual(confirmedLocations(null), []);
  assert.deepEqual(confirmedLocations({ type: "sold" }), []);
  assert.deepEqual(confirmedLocations({ ...base, type: "transfer_out", from: "central", to: "central" }), []);
});
