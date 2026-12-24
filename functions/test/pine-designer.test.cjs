// ─── Pine designer move: old designer shoes Hub 1 / Hub 2 → Hub 3 (Junid, 5 Dec 2026) ──
// Run: cd functions && node --test test/pine-designer.test.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { makeFakeDb, readAt } = require("./helpers/fake-rtdb.cjs");
const pd = require("../lib/pine-designer.cjs");
const hp = require("../lib/hub3-pull.cjs");
const { sendPineDesigner } = require("../pineDesigner/index.cjs");
const { _applyPineDesigner } = require("../refill-scan.cjs");

const NOW = Date.parse("2026-12-05T20:00:00.000Z");
const DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const cell = (qty) => ({ qty, v: 1, mv: "m" });
const GUCCI = { name: "Gucci Rhyton", brand: "Gucci", categoryKey: "sneakers", category: "Footwear", sizes: ["6", "7", "7.5", "8"] };
const BOSS = { name: "Boss Suede Ankle Boot", brand: "Boss", categoryKey: "designer-shoes", category: "Footwear" };
const NIKE = { name: "Dunk", brand: "Nike", categoryKey: "sneakers", category: "Footwear" };
const BAG = { name: "Gucci bag", brand: "Gucci", categoryKey: "bags", category: "Accessories" };
const arrived = (pid, hub, daysAgo) => ({ id: `in_${pid}_${hub}_${daysAgo}`, type: "transfer_out", from: "central", to: hub, productId: pid, size: "7", qty: 1, ts: iso(NOW - daysAgo * DAY) });
const sold = (pid, from, daysAgo) => ({ id: `s_${pid}_${from}_${daysAgo}`, type: "sold", from, productId: pid, size: "7", qty: 1, ts: iso(NOW - daysAgo * DAY) });
const select = (o = {}) => pd.selectPineDesigner({
  nowMs: NOW, config: {}, products: { g: GUCCI, b: BOSS, n: NIKE, bag: BAG },
  stock: { hub2: { g: { 6: cell(1), 7: cell(1), "7_5": cell(1) } }, hub1: {}, hub3: {}, central: {} },
  movements: [arrived("g", "hub2", 120)], ledgerStartMs: NOW - 160 * DAY, refillRequests: {}, reservations: {}, ...o,
});

test("designer = the Designer Shoes key, or a luxury house in Junid's sneaker group", () => {
  assert.equal(pd.isDesignerShoe(GUCCI), true);
  assert.equal(pd.isDesignerShoe(BOSS), true);
  assert.equal(pd.isDesignerShoe(NIKE), false);
  assert.equal(pd.isDesignerShoe(BAG), false, "a Gucci bag is not a shoe");
  assert.equal(pd.isDesignerShoe({ name: "Christina Louboutin spike", categoryKey: "sneakers" }), true, "the till's own spelling");
  assert.equal(pd.isDesignerShoe({ name: "Rolo piana loafer", brand: "Loro Piana", categoryKey: "loafers" }), true);
});

test("split: up to 3 pairs all go; above 3 the hub keeps a third (rounded up), spread through its sizes", () => {
  assert.deepEqual(pd.splitSend([{ size: "7", qty: 2 }, { size: "8", qty: 1 }]).map((s) => [s.size, s.send]), [["7", 2], ["8", 1]]);
  const four = pd.splitSend([{ size: "6", qty: 1 }, { size: "7", qty: 1 }, { size: "8", qty: 1 }, { size: "9", qty: 1 }]);
  assert.equal(four.reduce((t, s) => t + s.send, 0), 2);
  const eleven = pd.splitSend([{ size: "6", qty: 1 }, { size: "7", qty: 3 }, { size: "8", qty: 2 }, { size: "9", qty: 3 }, { size: "10", qty: 1 }, { size: "11", qty: 1 }]);
  assert.equal(eleven.reduce((t, s) => t + s.send, 0), 7);
  // never sends more of a size than the hub holds
  for (const s of eleven) assert.ok(s.send <= { 6: 1, 7: 3, 8: 2, 9: 3, 10: 1, 11: 1 }[s.size]);
  assert.deepEqual(pd.splitSend([]), []);
});

test("an old, unsold designer shoe at Hub 2 with nothing else in the way is picked, in catalogue sizes", () => {
  const r = select();
  assert.equal(r.picks.length, 1);
  const p = r.picks[0];
  assert.equal(p.hub, "hub2");
  assert.deepEqual(p.sizes.map((s) => [s.size, s.send]), [["6", 1], ["7", 1], ["7.5", 1]]);
});

test("old stock only: first arrival under 60 days, or anything in the last 30, is skipped", () => {
  assert.deepEqual(select({ movements: [arrived("g", "hub2", 50)] }).skipped.new_arrival, ["g"]);
  assert.deepEqual(select({ movements: [arrived("g", "hub2", 120), arrived("g", "hub2", 10)] }).skipped.arrived_recently, ["g"]);
  // no arrival seen in the ledger: on the shelf since before it began
  assert.equal(select({ movements: [] }).picks.length, 1);
});

test("not selling: any Marathon-side sale (hub, Marathon PE, Trophy) inside 45 days skips it; Pine's sales do not", () => {
  for (const loc of ["hub2", "hub1", "trophy", "marathon-pe"]) assert.deepEqual(select({ movements: [arrived("g", "hub2", 120), sold("g", loc, 20)] }).skipped.selling, ["g"], loc);
  assert.equal(select({ movements: [arrived("g", "hub2", 120), sold("g", "hub2", 46)] }).picks.length, 1);
  assert.equal(select({ movements: [arrived("g", "hub2", 120), sold("g", "marathon-pine", 2)] }).picks.length, 1);
});

test("skips: Central holds it, a website reservation, any open request (an S30 row too), a Central ask in 30 days", () => {
  assert.deepEqual(select({ stock: { hub2: { g: { 7: cell(1) } }, central: { g: { 9: cell(1) } } } }).skipped.central_holds, ["g"]);
  assert.deepEqual(select({ reservations: { g: { 9: { o1: { locs: { hub2: 1 } } } } } }).skipped.website_reservation, ["g"]);
  assert.deepEqual(select({ refillRequests: { x: { productId: "g", size: "6", status: "open", requestingLocation: "hub1", createdFrom: { via: "hub3_pull" } } } }).skipped.open_request, ["g"]);
  const ask = { x: { productId: "g", size: "6", status: "cancelled", cancelReason: "awaiting_upstream", requestingLocation: "hub2", source: "central", createdAt: iso(NOW - 40 * DAY), resolvedAt: iso(NOW - 20 * DAY) } };
  assert.deepEqual(select({ refillRequests: ask }).skipped.central_ask_30d, ["g"]);
});

test("one hub per product: the hub with more pairs; the other hub is left alone", () => {
  const r = select({ stock: { hub1: { g: { 8: cell(1) } }, hub2: { g: { 6: cell(1), 7: cell(1) } }, hub3: {}, central: {} } });
  assert.equal(r.picks.length, 1);
  assert.equal(r.picks[0].hub, "hub2");
});

test("a rejected or short size is not asked again until the hub's stock of that size changes", () => {
  const declined = { d1: { productId: "g", size: "6", qty: 1, status: "cancelled", cancelReason: "pine_declined", source: "hub2", requestingLocation: "hub3", createdFrom: { via: "pine_designer" }, pineDecidedAt: iso(NOW - DAY), hubQtyAfter: 1 } };
  const same = select({ refillRequests: declined });
  assert.deepEqual(same.picks[0].sizes.map((s) => s.size), ["7", "7.5"], "size 6 not asked again");
  const changed = select({ refillRequests: declined, stock: { hub2: { g: { 6: cell(2), 7: cell(1), "7_5": cell(1) } }, hub1: {}, hub3: {}, central: {} } });
  assert.ok(changed.picks[0].sizes.some((s) => s.size === "6"), "count changed → asked again");
  const moved = select({ refillRequests: declined, movements: [arrived("g", "hub2", 120), { id: "adj", type: "adjustment", to: "hub2", productId: "g", size: "6", qty: 1, ts: iso(NOW - 0.5 * DAY) }] });
  assert.ok(moved.picks[0].sizes.some((s) => s.size === "6"), "a movement touched the cell → asked again");
});

// ── THE PROOF: S30's Hub 3 → Hub 1 / Hub 2 pull cannot send these straight back ──
// After the move Hub 3 holds the pairs and the hub is short of them. S30 only
// sends toward MARATHON DEMAND: step 1 needs a hub sale of the product in 30
// days or a real Central ask for the size; step 3 needs real demand too; step 2
// needs one of its own sends to have sold first. The move picks only products
// with none of those (no Marathon-side sale in 45 days, no Central ask in 30).
test("proof: a moved product is not pulled back by S30 — Hub 3 with 1, 2 or 3 of the size", () => {
  const products = { g: GUCCI };
  for (const h3 of [1, 2, 3]) {
    const p = hp.planHub3Pull({
      nowMs: NOW, config: { hub3Pull: { mode: "live" } }, products,
      stock: { hub2: { g: { 7: cell(0) } }, hub3: { g: { 7: cell(h3) } }, central: {} },
      candidates: [{ dest: "hub2", pid: "g", size: "7", sizeKey: "7", have: 0, target: 2, deficit: 2 }],
      refillRequests: { done: { productId: "g", size: "7", qty: h3, status: "fulfilled", sentQty: h3, source: "hub2", requestingLocation: "hub3", createdFrom: { via: "pine_designer" } } },
      openIndex: {}, reservations: {}, proven: {},
      movements: [arrived("g", "hub2", 120), { type: "transfer_out", from: "hub2", to: "hub3", productId: "g", size: "7", qty: h3, ts: iso(NOW - DAY), link: { refillId: "done" } }],
    });
    assert.equal(p.intents.length, 0, `Hub 3 holds ${h3}: nothing goes back`);
  }
});

test("…and the intended later stage still works: once the hub sells the product again, S30's rules bring it back", () => {
  const p = hp.planHub3Pull({
    nowMs: NOW, config: { hub3Pull: { mode: "live" } }, products: { g: GUCCI },
    stock: { hub2: { g: { 7: cell(0) } }, hub3: { g: { 7: cell(2) } }, central: {} },
    candidates: [{ dest: "hub2", pid: "g", size: "7", sizeKey: "7", have: 0, target: 2, deficit: 2 }],
    refillRequests: {}, openIndex: {}, reservations: {}, proven: {},
    movements: [sold("g", "hub2", 3)],
  });
  assert.equal(p.intents.length, 1);
  assert.equal(p.intents[0].step, 1);
});

// ── pineDesignerSend (fake RTDB) ──
const world = (extra = {}) => makeFakeDb({
  users: { u1: { stockRole: "warehouse" }, u2: { stockRole: "store" } },
  stock: { hub2: { g: { 7: cell(2), 8: cell(1) } }, hub3: {} },
  refill_requests: {
    a: { productId: "g", size: "7", qty: 2, source: "hub2", requestingLocation: "hub3", status: "open", createdFrom: { via: "pine_designer", source: "hub2" } },
    b: { productId: "g", size: "8", qty: 1, source: "hub2", requestingLocation: "hub3", status: "open", createdFrom: { via: "pine_designer", source: "hub2" } },
  },
  refill_engine: { pineDesigner: { open: { a: { source: "hub2", productId: "g", size: "7", qty: 2 }, b: { source: "hub2", productId: "g", size: "8", qty: 1 } } } },
  ...extra,
});

test("send: stock moves only on Send, hub → Hub 3, one movement per size, idempotent; reject cancels with a reason", async () => {
  const db = world();
  const out = await sendPineDesigner({ db, uid: "u1", lines: [{ requestId: "a", send: 1 }, { requestId: "b", send: 0 }], nowIso: iso(NOW) });
  assert.equal(out.ok, true);
  assert.equal(readAt(db.state.root, "stock/hub2/g/7/qty"), 1);
  assert.equal(readAt(db.state.root, "stock/hub3/g/7/qty"), 1);
  assert.equal(readAt(db.state.root, "stock/hub2/g/8/qty"), 1, "rejected size: no movement");
  const a = readAt(db.state.root, "refill_requests/a");
  assert.deepEqual([a.status, a.sentQty, a.pineShort, a.hubQtyAfter, a.pineSending], ["fulfilled", 1, true, 1, undefined]);
  const b = readAt(db.state.root, "refill_requests/b");
  assert.deepEqual([b.status, b.cancelReason, b.hubQtyAfter], ["cancelled", "pine_declined", 1]);
  const mv = readAt(db.state.root, "stock_movements/pd_a");
  assert.deepEqual([mv.type, mv.from, mv.to, mv.reason], ["transfer_out", "hub2", "hub3", "hub2_pine_designer"]);
  assert.equal(readAt(db.state.root, "refill_engine/pineDesigner/open"), null, "both lines left the tab");
  const again = await sendPineDesigner({ db, uid: "u1", lines: [{ requestId: "a", send: 1 }], nowIso: iso(NOW) });
  assert.equal(again.results[0].already, "fulfilled");
  assert.equal(readAt(db.state.root, "stock/hub2/g/7/qty"), 1, "a second tap moves nothing");
});

test("send: a declined line is not a strike toward the 3-rejects write-off", () => {
  const { planRefusalWriteoffs } = require("../lib/refusal-writeoff.cjs");
  // isRefusal counts only reasonless cancels; pine_declined carries a reason.
  const src = require("fs").readFileSync(require.resolve("../lib/refusal-writeoff.cjs"), "utf8");
  assert.match(src, /!rr\.cancelReason \|\| rr\.cancelReason === CENTRAL_DECLINED_REASON/);
  assert.equal(typeof planRefusalWriteoffs, "function");
});

test("send: a store account cannot send; a count too low refuses and releases the line; website-held units are not sendable", async () => {
  assert.equal((await sendPineDesigner({ db: world(), uid: "u2", lines: [{ requestId: "a", send: 1 }], nowIso: iso(NOW) })).error, "permission_denied");
  const db2 = world({ stock: { hub2: { g: { 7: cell(0) } } } });
  const r = await sendPineDesigner({ db: db2, uid: "u1", lines: [{ requestId: "a", send: 2 }], nowIso: iso(NOW) });
  assert.equal(r.results[0].error, "insufficient_stock");
  const a = readAt(db2.state.root, "refill_requests/a");
  assert.equal(a.status, "open");
  assert.equal(a.pineSending ?? null, null);
  const db3 = world({ online_reservations: { g: { 7: { o1: { locs: { hub2: 1 } } } } } });
  const r3 = await sendPineDesigner({ db: db3, uid: "u1", lines: [{ requestId: "a", send: 2 }], nowIso: iso(NOW) });
  assert.deepEqual([r3.results[0].error, r3.results[0].available], ["count_low", 1]);
});

test("send: a non-Pine row is refused", async () => {
  const db = world({ refill_requests: { z: { productId: "g", size: "7", qty: 1, requestingLocation: "hub1", status: "open", createdFrom: { via: "hub3_pull" } } } });
  const r = await sendPineDesigner({ db, uid: "u1", lines: [{ requestId: "z", send: 1 }], nowIso: iso(NOW) });
  assert.equal(r.results[0].error, "not_pine_designer");
});

// ── the scan's upkeep: mirror + the rollback switch ──
test("scan upkeep: mirror rebuilt from open rows; mode off withdraws every open row nobody is sending", async () => {
  const rr = {
    a: { productId: "g", size: "7", qty: 1, source: "hub2", requestingLocation: "hub3", status: "open", createdAt: iso(NOW), createdFrom: { via: "pine_designer" } },
    s: { productId: "g", size: "8", qty: 1, source: "hub2", requestingLocation: "hub3", status: "open", createdAt: iso(NOW), createdFrom: { via: "pine_designer" }, pineSending: { by: "u1", at: iso(Date.now()) } },
    x: { productId: "g", size: "9", qty: 1, requestingLocation: "hub1", status: "open", createdFrom: { via: "hub3_pull" } },
  };
  const db = makeFakeDb({ refill_requests: JSON.parse(JSON.stringify(rr)) });
  const on = await _applyPineDesigner({ db, config: {}, refillRequests: rr, movements: [], startedAt: iso(NOW), nowMs: Date.now() });
  assert.deepEqual([on.mode, on.open], ["on", 2]);
  assert.deepEqual(readAt(db.state.root, "refill_engine/pineDesigner/open/a"), { source: "hub2", productId: "g", size: "7", qty: 1, createdAt: iso(NOW) });
  assert.equal(readAt(db.state.root, "refill_engine/pineDesigner/open/x"), null, "an S30 row is not ours");
  const off = await _applyPineDesigner({ db, config: { pineDesigner: { mode: "off" } }, refillRequests: rr, movements: [], startedAt: iso(NOW), nowMs: Date.now() });
  assert.equal(off.withdrawn, 1);
  const a = readAt(db.state.root, "refill_requests/a");
  assert.deepEqual([a.status, a.cancelReason], ["cancelled", "pine_withdrawn"]);
  assert.equal(readAt(db.state.root, "refill_requests/s/status"), "open", "being sent: left alone");
  assert.equal(readAt(db.state.root, "refill_requests/x/status"), "open", "S30 row untouched");
  assert.deepEqual(Object.keys(readAt(db.state.root, "refill_engine/pineDesigner/open") || {}), ["s"]);
});

test("record shape: one row per size, Hub 3 asks the hub, never an engine lock", () => {
  const pick = { pid: "g", hub: "hub2" };
  const r = pd.pineRequestRecord({ pick, size: { size: "7.5", send: 2, keep: 1, hubHas: 3 }, batch: "b1", createdAt: iso(NOW) });
  assert.deepEqual([r.requestingLocation, r.source, r.qty, r.size, r.status, r.createdFrom.via, r.createdFrom.engine], ["hub3", "hub2", 2, "7.5", "open", "pine_designer", false]);
  assert.deepEqual(pd.openMirrorEntry(r), { source: "hub2", productId: "g", size: "7.5", qty: 2, createdAt: iso(NOW) });
});

// ── architect review fixes ──
test("send: a live claim by another call blocks even the SAME login (shared warehouse account)", async () => {
  const db = world();
  await db.ref("refill_requests/a/pineSending").set({ by: "u1", at: iso(Date.now()), token: "other-phone" });
  const r = await sendPineDesigner({ db, uid: "u1", lines: [{ requestId: "a", send: 0 }], nowIso: iso(Date.now()) });
  assert.equal(r.results[0].error, "being_sent");
  assert.equal(readAt(db.state.root, "refill_requests/a/status"), "open");
});

test("Free Size: a declined row blocks re-asking on the '_' cell", () => {
  const FS = { name: "Gucci slide", brand: "Gucci", categoryKey: "slides", sizes: ["Free Size"] };
  const declined = { d1: { productId: "f", size: "Free Size", qty: 1, status: "cancelled", cancelReason: "pine_declined", source: "hub2", requestingLocation: "hub3", createdFrom: { via: "pine_designer" }, pineDecidedAt: iso(NOW - DAY), hubQtyAfter: 2 } };
  const r = pd.selectPineDesigner({ nowMs: NOW, config: {}, products: { f: FS }, stock: { hub2: { f: { _: cell(2) } }, hub1: {}, hub3: {}, central: {} },
    movements: [], ledgerStartMs: NOW - 160 * DAY, refillRequests: declined, reservations: {} });
  assert.deepEqual(r.skipped.answered_no_change, ["f"]);
});

test("selection is never narrower than S30's demand window", () => {
  const r = select({ config: { hub3Pull: { demandDays: 40 } } });
  assert.equal(r.config.centralAskDays, 40);
  const ask = { x: { productId: "g", size: "6", status: "cancelled", cancelReason: "awaiting_upstream", requestingLocation: "hub2", source: "central", createdAt: iso(NOW - 38 * DAY), resolvedAt: iso(NOW - 37 * DAY) } };
  assert.deepEqual(select({ config: { hub3Pull: { demandDays: 40 } }, refillRequests: ask }).skipped.central_ask_30d, ["g"]);
});

test("scan upkeep never blanks rows raised after its snapshot", async () => {
  const fresh = { productId: "g", size: "7", qty: 1, source: "hub2", requestingLocation: "hub3", status: "open", createdAt: iso(NOW), createdFrom: { via: "pine_designer" } };
  const db = makeFakeDb({ refill_requests: { n1: fresh }, refill_engine: { pineDesigner: { open: { n1: pd.openMirrorEntry(fresh), gone: { source: "hub2", productId: "g", size: "8", qty: 1 } } } } });
  const out = await _applyPineDesigner({ db, config: {}, refillRequests: {}, movements: [], startedAt: iso(NOW), nowMs: Date.now() });
  assert.equal(out.open, 1);
  assert.deepEqual(Object.keys(readAt(db.state.root, "refill_engine/pineDesigner/open")), ["n1"]);
});
