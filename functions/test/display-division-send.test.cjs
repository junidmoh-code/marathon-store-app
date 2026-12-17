// S94-DISPLAYSEND — a display sent to a division registers itself at the picked size.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { registerDivisionSend, cancelDivisionSend } = require("../displayRows/divisionSend.cjs");
const { turnedRefilled } = require("../displayRows/displayRegisterOnSend.js");
const { siblingStores, divisionSendRows, decideCloses } = require("../displayRows/lib.cjs");
const { normalizeNetwork } = require("../lib/network-registry.cjs");
const REG = normalizeNetwork(null);

function fakeDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  const parts = (p) => p.split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root) ?? null;
  const set = (p, v) => { const ks = parts(p); let o = root; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = v; };
  return { root, ref(p = "") { return {
    once: async () => ({ val: () => get(p) }),
    transaction: async (fn) => { const real = get(p); let nv = fn(null); if (real !== null) nv = fn(real);
      if (nv === undefined) return { committed: false, snapshot: { val: () => get(p) } }; set(p, nv); return { committed: true, snapshot: { val: () => get(p) } }; },
  }; } };
}
const SHOE = { name: "Nike offline 2.0 mule sandal", categoryKey: "sneakers" };
const order = (o = {}) => ({ id: "103", productId: "p1", productName: SHOE.name, displayDivision: 2, destShop: null, displayRefillStatus: "refilled",
  displayRefillSize: "6", displayRefilledAt: "2026-12-17T13:44:19.273Z", createdAt: "2026-12-16T15:34:57.606Z", displayRefillHub: "hub2", ...o });
const gate = (o) => o;
const seed = (extra = {}) => ({ products: { p1: SHOE, bag: { name: "Paper bag", categoryKey: "bags" } }, ...extra });
const rowsAt = (db, s) => Object.values(db.root.settings?.displayRows?.[s]?.p1 || {});

test("Marathon send opens ONE row and ONE slot at the picked size, under the division's first shop", async () => {
  const db = fakeDb(seed());
  const r = await registerDivisionSend(db, "103", order(), { registry: REG });
  assert.equal(r.ok, true); assert.equal(r.store, "marathon-pe");
  const rows = rowsAt(db, "marathon-pe");
  assert.equal(rows.length, 1); assert.equal(rows[0].size, "6"); assert.equal(rows[0].status, "open");
  assert.equal(rows[0].openedAt, "2026-12-17T13:44:19.273Z"); assert.equal(rows[0].requestOrderId, "103"); assert.equal(rows[0].divisionSend, 2);
  assert.equal(db.root.settings.displaySlots["marathon-pe"].p1.sizeKey, rows[0].sizeKey);
  assert.equal(rowsAt(db, "trophy").length, 0);
});

test("Concrete send registers under the Concrete division's shop", async () => {
  const db = fakeDb(seed());
  const r = await registerDivisionSend(db, "135", order({ id: "135", displayDivision: 1, displayRefillSize: "7", displayRefillHub: "hub3" }), { registry: REG });
  assert.equal(r.ok, true);
  assert.ok(["concrete", "marathon-pine"].includes(r.store));
  assert.equal(rowsAt(db, r.store)[0].size, "7");
});

test("stored under the shop that already has a record for the shoe", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { old: { status: "closed", sizeKey: "8" } } } } } }));
  const r = await registerDivisionSend(db, "103", order(), { registry: REG });
  assert.equal(r.store, "trophy");
});

test("a repeat tap, an old phone after the new app, or a second run makes NO second record", async () => {
  const db = fakeDb(seed());
  await registerDivisionSend(db, "103", order(), { registry: REG });
  const again = await registerDivisionSend(db, "103", order(), { registry: REG });
  assert.equal(again.skip, "already_registered");
  const db2 = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { r2026: { status: "open", sizeKey: "6", requestOrderId: "103", openedAt: "2026-12-17T13:44:19.273Z" } } } } } }));
  const r = await registerDivisionSend(db2, "103", order(), { registry: REG });
  assert.equal(r.skip, "already_registered");
  assert.equal(rowsAt(db2, "trophy").length, 1); assert.equal(rowsAt(db2, "marathon-pe").length, 0);
});

test("no picked size, clothing, a shop-named request, or not refilled: nothing is written", async () => {
  for (const o of [order({ displayRefillSize: null }), order({ displayRefillSize: " " }), order({ destShop: "trophy" }), order({ displayRefillStatus: "stockDepleted" }), order({ productId: "bag" })]) {
    const db = fakeDb(seed());
    const r = await registerDivisionSend(db, "103", o, { registry: REG });
    assert.ok(r.skip, JSON.stringify(o)); assert.equal(db.root.settings, undefined);
  }
});

test("a send replaces the wall's earlier open record at that shop", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { "marathon-pe": { p1: { a: { status: "open", sizeKey: "9", openedAt: "2026-11-01T00:00:00Z" } } } } } }));
  await registerDivisionSend(db, "103", order(), { registry: REG });
  assert.equal(db.root.settings.displayRows["marathon-pe"].p1.a.status, "closed");
  assert.equal(rowsAt(db, "marathon-pe").filter((r) => r.status === "open").length, 1);
});

test("the catch-up never writes where the division already has an open row; dry run writes nothing", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { a: { status: "open", sizeKey: "9", openedAt: "2026-12-01T00:00:00Z" } } } } } }));
  assert.equal((await registerDivisionSend(db, "103", order(), { registry: REG, via: "catchup" })).skip, "open_row_exists");
  const db2 = fakeDb(seed());
  assert.equal((await registerDivisionSend(db2, "103", order(), { registry: REG, via: "catchup", dryRun: true })).dryRun, true);
  assert.equal(db2.root.settings, undefined);
});

test("the trigger gate: only the moment an order turns refilled, with a size", () => {
  const a = order();
  assert.equal(turnedRefilled({ displayRefillStatus: null }, a), true);
  assert.equal(turnedRefilled(a, a), false);
  assert.equal(turnedRefilled(null, order({ displayRefillSize: null })), false);
  assert.equal(turnedRefilled(null, order({ destShop: "trophy" })), false);
});

test("a sale at EITHER shop closes the division-send row; a wall-walk row at the sibling is not touched", () => {
  assert.deepEqual(siblingStores(REG, "trophy"), ["marathon-pe"]);
  const byRow = { s: { status: "open", sizeKey: "6", openedAt: "2026-12-17T13:44:19Z", divisionSend: 2 }, w: { status: "open", sizeKey: "6", openedAt: "2026-12-10T00:00:00Z" } };
  assert.deepEqual(Object.keys(divisionSendRows(byRow)), ["s"]);
  assert.equal(decideCloses(divisionSendRows(byRow), "6", 1, "2026-12-17T15:00:00Z").length, 1);
});

test("S94 review: undo then resend registers again; a resize replaces; a hub out of service registers nothing", async () => {
  const db = fakeDb(seed({ settings: { displayRows: { "marathon-pe": { p1: { c: { status: "closed", closedReason: "cancelled", sizeKey: "6", requestOrderId: "103", openedAt: "2026-12-17T13:00:00.000Z" } } } } } }));
  assert.equal((await registerDivisionSend(db, "103", order(), { registry: REG })).ok, true);
  const db2 = fakeDb(seed());
  await registerDivisionSend(db2, "103", order({ displayRefillSize: "9", displayRefilledAt: "2026-12-17T13:00:00.000Z" }), { registry: REG });
  const r = await registerDivisionSend(db2, "103", order({ displayRefillSize: "10", displayRefilledAt: "2026-12-17T14:00:00.000Z" }), { registry: REG });
  assert.equal(r.ok, true);
  const open = rowsAt(db2, "marathon-pe").filter((x) => x.status === "open");
  assert.equal(open.length, 1); assert.equal(open[0].size, "10");
  const db3 = fakeDb(seed());
  assert.equal((await registerDivisionSend(db3, "103", order({ displayRefillHub: "hub9" }), { registry: REG })).skip, "hub_not_in_service");
});

test("S94 review 2: an old phone's undo cancels the row; resend at an earlier size registers; reused number untouched", async () => {
  const db = fakeDb(seed());
  await registerDivisionSend(db, "103", order({ displayRefillSize: "9", displayRefilledAt: "2026-12-17T13:00:00.000Z" }), { registry: REG });
  await registerDivisionSend(db, "103", order({ displayRefillSize: "10", displayRefilledAt: "2026-12-17T14:00:00.000Z" }), { registry: REG });
  const u = await cancelDivisionSend(db, "103", order({ displayRefillStatus: null }), { registry: REG });
  assert.equal(u.ok, true);
  assert.equal(rowsAt(db, "marathon-pe").filter((x) => x.status === "open").length, 0);
  assert.equal(db.root.settings.displaySlots["marathon-pe"].p1.sizeKey, null);
  const r = await registerDivisionSend(db, "103", order({ displayRefillSize: "9", displayRefilledAt: "2026-12-17T15:00:00.000Z" }), { registry: REG });
  assert.equal(r.ok, true);
  assert.equal(rowsAt(db, "marathon-pe").filter((x) => x.status === "open")[0].size, "9");
  // an older order that reused the number is not cancelled
  const db2 = fakeDb(seed({ settings: { displayRows: { trophy: { p1: { o: { status: "open", sizeKey: "6", requestOrderId: "103", openedAt: "2026-12-10T10:00:00.000Z" } } } } } }));
  assert.equal((await cancelDivisionSend(db2, "103", order({ displayRefillStatus: null }), { registry: REG })).skip, "nothing_open");
});
