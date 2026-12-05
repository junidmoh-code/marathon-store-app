// ─── Reserved for online: the I/O around lib/online-reserve.cjs ───────────────
// syncOrderReserve(db, orderId) brings ONE order's reservations up to date:
// reserve what was sent, finish what shipped, give back what a pack sale took
// twice, and return what was cancelled. Idempotent: every movement has a
// deterministic id (applyMovementAdmin no-ops a repeat), and one order is worked
// by one invocation at a time (a 60 s lease), so a double click on Sent, two
// triggers at once, or a retry after a crash deducts once.
//
// Nodes (server-only — no client rule; the root default-denies):
//   /online_reserved/{orderId}/{lineIndex}  the reservation record
//   /online_reserved_open/{orderId}         { at, n, wait? } — orders holding units out, for the sweep
//   /online_reserved_lock/{orderId}         the lease
//   /online_reserved_overdue                { at, items } — out more than 7 days (Jamie's evening report lists it)
//   /online_orders/{orderId}/reserveOut/{i} { pid, sizeKey, loc, qty, gen, at } — mirror the POS pack and the
//                                           Mac mini's hold rows read (present only while the unit is out)
// Hold rows: /online_reservations/{pid}/{sizeKey}/{orderId} gets `out` (+qty) and loses the unit from `locs`, the
// same shape the Mac mini's holdRowsFor writes once it reads reserveOut — so the walk-in guard, the router and Jamie
// (which count locs at a shelf) stop counting a unit the shelf no longer has, and the website push adds it back
// (Shopify still commits it until the order ships).

const { applyMovementAdmin } = require("../lib/admin-movement.cjs");
const { planOrder, movementFor, overdueOf } = require("../lib/online-reserve.cjs");

const ORDERS = "online_orders";
const RECS = "online_reserved";
const OPEN = "online_reserved_open";
const LOCK = "online_reserved_lock";
const OVERDUE = "online_reserved_overdue";
const SWITCH = "config/onlineOrders/reserveOnSent";
const DIRTY_PATHS = ["shopify_inventory_dirty", "shopify_inventory_dirty_concrete"]; // scripts/shopify/storeConfig.mjs storeNode
const LEASE_MS = 60e3;
const ACTIVE = new Set(["out", "packed"]);

const read = async (db, path) => (await db.ref(path).once("value")).val();

async function switchOn(db) {
  const v = await read(db, SWITCH);
  return !!(v && typeof v === "object" ? v.on === true : v === true);
}

async function takeLease(db, orderId, nowMs) {
  const token = `${nowMs}-${Math.random().toString(36).slice(2, 10)}`;
  let preRead = await read(db, `${LOCK}/${orderId}`);
  const res = await db.ref(`${LOCK}/${orderId}`).transaction((raw) => {
    const cur = raw === null ? preRead : raw;
    if (cur && typeof cur === "object" && nowMs - Number(cur.at || 0) < LEASE_MS && cur.token !== token) return undefined;
    return { token, at: nowMs };
  });
  preRead = null;
  return res.committed && res.snapshot.val() && res.snapshot.val().token === token ? token : null;
}
async function dropLease(db, orderId, token) {
  await db.ref(`${LOCK}/${orderId}`).transaction((cur) => (cur == null ? null : cur.token === token ? null : undefined)).catch(() => {});
}

/** The hold row the Mac mini keeps: move `qty` units between `locs[loc]` and `out`. sign +1 = taken out, −1 = put back. */
async function shiftHold(db, orderId, rec, sign) {
  const path = `online_reservations/${rec.pid}/${rec.sizeKey}/${orderId}`;
  const pre = await read(db, path);
  if (!pre) return; // no hold (packed, cancelled): the poller's next tick writes what is right
  await db.ref(path).transaction((raw) => {
    const cur = raw === null ? pre : raw;
    if (!cur || typeof cur !== "object") return null;
    const locs = { ...(cur.locs || {}) };
    let out = Number(cur.out) || 0;
    const q = Number(rec.qty) || 0;
    if (sign > 0) {
      locs[rec.loc] = Math.max(0, (Number(locs[rec.loc]) || 0) - q);
      if (!locs[rec.loc]) delete locs[rec.loc];
      out += q;
    } else {
      out = Math.max(0, out - q);
    }
    const next = { ...cur, locs: Object.keys(locs).length ? locs : null, out: out || null };
    return next;
  });
}

async function bumpDirty(db, pid, increment) {
  const inc = increment ? increment(1) : require("firebase-admin").database.ServerValue.increment(1);
  const up = {};
  for (const p of DIRTY_PATHS) up[`${p}/${pid}`] = inc;
  await db.ref().update(up).catch(() => {});
}

/**
 * Bring one order up to date. → { actions: [...applied], waiting, skipped? }
 * deps: { nowMs, log, on (override the switch), increment }
 */
async function syncOrderReserve(db, orderId, deps = {}) {
  const nowMs = deps.nowMs != null ? deps.nowMs : Date.now();
  const log = deps.log || (() => {});
  const id = String(orderId);
  const token = await takeLease(db, id, nowMs);
  if (!token) return { skipped: "locked", actions: [], waiting: [] };
  const applied = [];
  let waiting = [];
  try {
    const on = deps.on != null ? deps.on : await switchOn(db);
    for (let pass = 0; pass < 3; pass++) {
      const raw = await read(db, `${ORDERS}/${id}`);
      const recs = (await read(db, `${RECS}/${id}`)) || {};
      if (!raw) break;
      const order = { ...raw, id };
      const saleId = order.pack && order.pack.saleId ? String(order.pack.saleId) : null;
      const anyActive = Object.values(recs).some((r) => r && ACTIVE.has(r.state));
      const saleLines = saleId && anyActive ? await read(db, `pos/sales/${saleId}/lineItems`) : null;
      const rows = {};
      let plan = planOrder({ order, recs, saleLines, rows, on });
      for (let k = 0; k < 3 && plan.needRows.length; k++) {
        await Promise.all(plan.needRows.map(async (r) => { rows[r] = await read(db, `stock_movements/${r}`); }));
        plan = planOrder({ order, recs, saleLines, rows, on });
      }
      waiting = plan.waiting;
      const todo = plan.actions.filter((a) => a.kind !== "await_sold");
      if (!todo.length) break;
      const nowIso = new Date(nowMs).toISOString();
      for (const a of todo) {
        const path = `${RECS}/${id}/${a.i}`;
        const mv = movementFor(id, a, nowIso);
        let res = null;
        if (mv) {
          res = await applyMovementAdmin(db, mv, { nowIso });
        }
        if (a.kind === "reserve") {
          if (res && res.ok) {
            const rec = { pid: a.pid, size: a.size, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty, gen: a.gen, handKey: a.handKey,
              title: a.title, ref: a.ref, state: "out", at: nowMs, mvId: a.movementId };
            await db.ref().update({
              [path]: rec,
              [`${ORDERS}/${id}/reserveOut/${a.i}`]: { pid: a.pid, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty, gen: a.gen, at: nowMs },
            });
            await shiftHold(db, id, rec, +1);
            await bumpDirty(db, a.pid, deps.increment);
          } else {
            // Not enough on the shelf's books (two orders for the last pair, or a count already wrong): no deduction.
            // The pack sale deducts this one as before; it is never retried for the same hand-over.
            await db.ref(path).set({ pid: a.pid, size: a.size, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty, gen: a.gen, handKey: a.handKey,
              title: a.title, ref: a.ref, state: "short", at: nowMs, why: (res && res.reason) || "refused", available: res && res.available != null ? res.available : null });
          }
        } else {
          if (mv && !(res && res.ok)) { log(`online-reserve ${id} line ${a.i}: ${a.kind} refused (${res && res.reason})`); continue; }
          const state = a.kind === "return" ? "returned" : "sold";
          await db.ref().update({
            [`${path}/state`]: state,
            [`${path}/endedAt`]: nowMs,
            [`${path}/endKind`]: a.kind === "net" ? `net_${a.why}` : a.kind,
            [`${path}/endWhy`]: a.why || a.how || null,
            [`${path}/endMv`]: mv ? mv.movementId : null,
            [`${path}/netQty`]: a.kind === "net" ? a.qty : null,
            [`${path}/saleId`]: a.saleId || null,
            [`${ORDERS}/${id}/reserveOut/${a.i}`]: null,
          });
          if (a.kind === "return") await shiftHold(db, id, a.rec, -1);
          if (mv) await bumpDirty(db, a.rec.pid, deps.increment);
        }
        applied.push({ kind: a.kind, i: a.i, qty: a.kind === "net" ? a.qty : a.qty || (a.rec && a.rec.qty), mv: mv && mv.movementId, ok: res ? !!res.ok : true });
      }
    }
    // The open index: orders with a unit out (and whether the sweep must look soon).
    const after = (await read(db, `${RECS}/${id}`)) || {};
    const act = Object.values(after).filter((r) => r && ACTIVE.has(r.state));
    await db.ref(`${OPEN}/${id}`).set(act.length ? { at: Math.min(...act.map((r) => Number(r.at) || nowMs)), n: act.length, ...(waiting.length ? { wait: true } : {}) } : null);
  } finally {
    await dropLease(db, id, token);
  }
  return { actions: applied, waiting };
}

/** Recompute the overdue list from the open index. → items */
async function refreshOverdue(db, nowMs = Date.now()) {
  const open = (await read(db, OPEN)) || {};
  const entries = [];
  for (const orderId of Object.keys(open)) {
    const recs = (await read(db, `${RECS}/${orderId}`)) || {};
    for (const [i, rec] of Object.entries(recs)) entries.push({ orderId, i: Number(i), rec });
  }
  const items = overdueOf(entries, nowMs);
  const map = {};
  for (const it of items) map[`${it.orderId.replace(/[^A-Za-z0-9_-]/g, "_")}_${it.line}`] = it;
  await db.ref(OVERDUE).set({ at: nowMs, n: items.length, items: items.length ? map : null });
  return items;
}

module.exports = { syncOrderReserve, refreshOverdue, switchOn, RECS, OPEN, OVERDUE, SWITCH };
