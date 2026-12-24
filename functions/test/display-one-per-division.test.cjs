// S107-DOUBLEDISPLAY — one live display per product per division.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { enforceOneDisplay } = require("../displayRows/divisionOneDisplay.cjs");
const { normalizeNetwork } = require("../lib/network-registry.cjs");
const REG = normalizeNetwork(null);
const NOW = "2026-12-18T10:00:00.000Z";

function fakeDb(seed) {
  const root = JSON.parse(JSON.stringify(seed));
  const reads = [];
  const parts = (p) => p.split("/").filter(Boolean);
  const get = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root) ?? null;
  const set = (p, v) => { const ks = parts(p); let o = root; for (const k of ks.slice(0, -1)) o = o[k] ??= {}; if (v === null) delete o[ks.at(-1)]; else o[ks.at(-1)] = v; };
  return { root, reads, ref(p = "") { return {
    once: async () => { reads.push(p); return { val: () => { const v = get(p); return v === null ? null : JSON.parse(JSON.stringify(v)); } }; },
    // Models the REAL admin SDK: fn is first called with the LOCAL CACHE (null when cold); undefined aborts,
    // a value that differs from the real data is rejected by the server and fn re-runs with the real value.
    transaction: async (fn, _cb, _app, cached = null) => { const real = get(p); const snap = () => ({ val: () => get(p) });
      let nv = fn(cached); if (nv === undefined) return { committed: false, snapshot: snap() };
      if (JSON.stringify(nv) !== JSON.stringify(real)) { if (JSON.stringify(cached) !== JSON.stringify(real)) { nv = fn(real); if (nv === undefined) return { committed: false, snapshot: snap() }; } }
      set(p, nv); return { committed: true, snapshot: snap() }; },
  }; } };
}
const slot = (size, at) => ({ productId: "p1", size, sizeKey: size, at, source: "registration", bookedHub: "hub2" });
const row = (extra = {}) => ({ status: "open", sizeKey: "6", size: "6", openedAt: "2026-11-11T12:38:56.353Z", events: { opened: { at: "x", what: "opened" } }, ...extra });
const run = (db, store, pid = "p1") => enforceOneDisplay(db, { store, productId: pid, after: db.root.settings.displaySlots[store][pid], before: null, registry: REG, nowIso: NOW });
const liveStores = (db, pid = "p1") => Object.entries(db.root.settings.displaySlots).filter(([, b]) => b[pid]?.sizeKey).map(([s]) => s).sort();

test("Trophy newer than Marathon PE: PE slot cleared with prevSize, PE open rows closed replaced, Trophy untouched", async () => {
  const db = fakeDb({ settings: {
    displaySlots: { "marathon-pe": { p1: slot("4", "2026-11-11T12:00:00.000Z") }, trophy: { p1: slot("6", "2026-12-17T08:44:06.634Z") } },
    displayRows: { "marathon-pe": { p1: { r1: row() } }, trophy: { p1: { t1: row({ openedAt: "2026-12-17T08:44:06.634Z" }) } } } } });
  const r = await run(db, "trophy");
  assert.equal(r.ok, true); assert.deepEqual(r.cleared, ["marathon-pe"]); assert.equal(r.winner.store, "trophy");
  const pe = db.root.settings.displaySlots["marathon-pe"].p1;
  assert.equal(pe.sizeKey, null); assert.equal(pe.prevSize, "4"); assert.equal(pe.source, "division_replaced"); assert.equal(pe.replacedBy.store, "trophy");
  const r1 = db.root.settings.displayRows["marathon-pe"].p1.r1;
  assert.equal(r1.status, "closed"); assert.equal(r1.closedReason, "replaced");
  assert.equal(db.root.settings.displayRows.trophy.p1.t1.status, "open");
  assert.equal(db.root.settings.displaySlots.trophy.p1.sizeKey, "6");
});

test("written slot OLDER than a live sibling (a repair): the written one is cleared, sibling untouched", async () => {
  const db = fakeDb({ settings: { displaySlots: { "marathon-pe": { p1: slot("4", "2026-12-17T08:44:06.634Z") }, trophy: { p1: slot("6", "2026-11-11T12:38:56.353Z") } },
    displayRows: { trophy: { p1: { t1: row() } } } } });
  const r = await run(db, "trophy");
  assert.deepEqual(r.cleared, ["trophy"]);
  assert.equal(db.root.settings.displaySlots.trophy.p1.sizeKey, null);
  assert.equal(db.root.settings.displaySlots["marathon-pe"].p1.sizeKey, "4");
  assert.equal(db.root.settings.displayRows.trophy.p1.t1.closedReason, "replaced");
});

test("Concrete + Pine share one slot; a Marathon PE write never touches them", async () => {
  const db = fakeDb({ settings: { displaySlots: {
    concrete: { p1: slot("7", "2026-11-01T00:00:00.000Z") }, "marathon-pine": { p1: slot("8", "2026-12-01T00:00:00.000Z") },
    "marathon-pe": { p1: slot("4", "2026-12-17T00:00:00.000Z") } } } });
  const r = await run(db, "marathon-pine");
  assert.deepEqual(r.cleared, ["concrete"]);
  assert.equal(db.root.settings.displaySlots["marathon-pe"].p1.sizeKey, "4");
  const db2 = fakeDb({ settings: { displaySlots: { concrete: { p1: slot("7", "2026-11-01T00:00:00.000Z") }, "marathon-pine": { p1: slot("8", "2026-12-01T00:00:00.000Z") },
    "marathon-pe": { p1: slot("4", "2026-12-17T00:00:00.000Z") } } } });
  const r2 = await run(db2, "marathon-pe");
  assert.deepEqual(r2.cleared, []);
  assert.deepEqual(liveStores(db2), ["concrete", "marathon-pe", "marathon-pine"]);
});

test("a tie on `at` resolves the same from both sides: exactly one live slot remains", async () => {
  for (const first of ["trophy", "marathon-pe"]) {
    const at = "2026-12-17T08:00:00.000Z";
    const db = fakeDb({ settings: { displaySlots: { "marathon-pe": { p1: slot("4", at) }, trophy: { p1: slot("6", at) } } } });
    const second = first === "trophy" ? "marathon-pe" : "trophy";
    await run(db, first);
    const after = db.root.settings.displaySlots[second].p1;
    await enforceOneDisplay(db, { store: second, productId: "p1", after, before: null, registry: REG, nowIso: NOW });
    assert.deepEqual(liveStores(db), ["trophy"], `first=${first}`);
  }
});

test("same size + same at rewrite (before == after): no reads", async () => {
  const s = slot("4", "2026-12-17T08:00:00.000Z");
  const db = fakeDb({ settings: { displaySlots: { trophy: { p1: s } } } });
  const r = await enforceOneDisplay(db, { store: "trophy", productId: "p1", after: s, before: { ...s }, registry: REG, nowIso: NOW });
  assert.ok(r.skip); assert.equal(db.reads.length, 0);
  const c = await enforceOneDisplay(db, { store: "trophy", productId: "p1", after: { ...s, sizeKey: null, size: null }, before: s, registry: REG, nowIso: NOW });
  assert.ok(c.skip); assert.equal(db.reads.length, 0);
});

test("a sibling row opened AFTER the winner is not closed; older open rows without a live slot are", async () => {
  const db = fakeDb({ settings: {
    displaySlots: { trophy: { p1: slot("6", "2026-12-17T08:00:00.000Z") } },
    displayRows: { "marathon-pe": { p1: { newer: row({ openedAt: "2026-12-17T09:00:00.000Z" }), older: row({ openedAt: "2026-12-01T00:00:00.000Z" }), noAt: row({ openedAt: undefined }) } } } } });
  const r = await run(db, "trophy");
  const rows = db.root.settings.displayRows["marathon-pe"].p1;
  assert.equal(rows.newer.status, "open"); assert.equal(rows.older.status, "closed"); assert.equal(rows.noAt.status, "closed");
  assert.equal(r.closedRows.length, 2);
});

test("closed rows keep every field and gain an event (history, not deleted)", async () => {
  const db = fakeDb({ settings: {
    displaySlots: { "marathon-pe": { p1: slot("4", "2026-11-11T00:00:00.000Z") }, trophy: { p1: slot("6", "2026-12-17T00:00:00.000Z") } },
    displayRows: { "marathon-pe": { p1: { r1: row({ note: "keep me" }) } } } } });
  await run(db, "trophy");
  const r1 = db.root.settings.displayRows["marathon-pe"].p1.r1;
  assert.equal(r1.note, "keep me"); assert.equal(r1.size, "6"); assert.ok(r1.events.opened);
  assert.ok(Object.values(r1.events).some((e) => e.what === "closed" && e.detail.reason === "replaced"));
  assert.equal(r1.closedBy, "system:division");
});

test("a newer write landing mid-flight aborts the clear", async () => {
  const db = fakeDb({ settings: { displaySlots: { "marathon-pe": { p1: slot("4", "2026-11-11T00:00:00.000Z") }, trophy: { p1: slot("6", "2026-12-17T00:00:00.000Z") } } } });
  const orig = db.ref.bind(db);
  db.ref = (p) => { const r = orig(p); if (p.endsWith("marathon-pe/p1")) { const t = r.transaction; r.transaction = async (fn) => { db.root.settings.displaySlots["marathon-pe"].p1.at = "2026-12-18T00:00:00.000Z"; return t(fn); }; } return r; };
  const r = await run(db, "trophy");
  assert.deepEqual(r.cleared, []); assert.equal(db.root.settings.displaySlots["marathon-pe"].p1.sizeKey, "4");
});
