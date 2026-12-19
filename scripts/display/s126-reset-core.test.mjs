import test from "node:test";
import assert from "node:assert/strict";
import { planMarathonReset, closeRow, WRITE_PREFIXES } from "./s126-reset-core.mjs";
const AT = "2026-12-19T17:00:00.000Z";
const row = (o = {}) => ({ rowId: "r1", status: "open", sizeKey: "6", size: "6", store: "marathon-pe", productId: "p1", events: { a: { what: "registered" } }, ...o });
const state = () => ({
  rows: { "marathon-pe": { p1: { r1: row(), r0: row({ rowId: "r0", status: "closed", closedReason: "sold" }) } }, trophy: { p2: { r2: row({ rowId: "r2", sizeKey: "_" }) } } },
  slots: { "marathon-pe": { p1: { sizeKey: "6", size: "6", at: "x", source: "registration" }, p3: { sizeKey: null, size: null, prevSize: "7" } }, trophy: {} },
  sent: { p1: { sizeKey: "6", at: "y" } },
  register: { hub1: { p1__6: { productId: "p1", qty: 1, bumps: 1, movementId: "m" }, p9__7: { productId: "p9", qty: 0 } }, hub2: {} },
});
test("plans every place, only open/live/qty>0, never deletes history", () => {
  const p = planMarathonReset(state(), AT);
  assert.equal(p.counts.total, 5);                       // 2 open rows, 1 live slot, 1 sent, 1 register
  const by = (k) => p.writes.filter((w) => w.kind === k);
  assert.equal(by("row").length, 2);
  const r = by("row").find((w) => w.pid === "p1").after;
  assert.equal(r.status, "closed"); assert.equal(r.closedReason, "reset"); assert.ok(r.events.a); assert.equal(Object.keys(r.events).length, 2);
  const s = by("slot")[0].after; assert.equal(s.sizeKey, null); assert.equal(s.prevSize, "6"); assert.equal(s.resetFrom.sizeKey, "6");
  assert.equal(by("sent")[0].after, null);
  const g = by("register")[0].after; assert.equal(g.qty, 0); assert.equal(g.movementId, "m"); assert.ok(g.retiredAt);
  for (const w of p.writes) assert.ok(WRITE_PREFIXES.some((x) => w.path.startsWith(x)), w.path);
});
test("after the reset nothing is left to plan; closed rows stay closed", () => {
  const st = state(); const p = planMarathonReset(st, AT);
  for (const w of p.writes) {
    const [, n, store, pid, rid] = w.path.split("/");
    if (w.kind === "row") st.rows[store][pid][rid] = w.after;
    if (w.kind === "slot") st.slots[store][pid] = w.after;
    if (w.kind === "sent") delete st.sent[pid];
    if (w.kind === "register") st.register[w.store][w.path.split("/").pop()] = w.after;
  }
  assert.equal(planMarathonReset(st, AT).counts.total, 0);
  assert.equal(closeRow({ status: "closed" }, AT), undefined);
});
