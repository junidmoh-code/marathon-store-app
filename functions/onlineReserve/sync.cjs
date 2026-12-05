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
const { planOrder, planPackRelease, movementFor, overdueOf } = require("../lib/online-reserve.cjs");

const ORDERS = "online_orders";
const RECS = "online_reserved";
const OPEN = "online_reserved_open";
const LOCK = "online_reserved_lock";
const OVERDUE = "online_reserved_overdue";
const SWITCH = "config/onlineOrders/reserveOnSent";
const DIRTY_PATHS = ["shopify_inventory_dirty", "shopify_inventory_dirty_concrete"]; // scripts/shopify/storeConfig.mjs storeNode
const LEASE_MS = 150e3; // longer than the 120 s function timeout: a slow run is never taken over mid-way
const DIRTY = "online_reserved_dirty";
const HOLDING_STATUSES = new Set(["new", "picking", "ready", "needs_attention"]);
const ACTIVE = new Set(["out", "released", "reserving"]);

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

const recBase = (a) => ({ pid: a.pid, size: a.size, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty, gen: a.gen, handKey: a.handKey, title: a.title, ref: a.ref });

/** A reservation whose movement may have landed before a crash: settle it from the ledger first. */
async function settleReserving(db, id, recs, deps) {
  for (const [k, rec] of Object.entries(recs)) {
    if (!rec || rec.state !== "reserving") continue;
    const path = `${RECS}/${id}/${k}`;
    const row = await read(db, `stock_movements/${rec.mvId}`);
    if (row) {
      await db.ref().update({ [`${path}/state`]: "out", [`${path}/mv`]: null, [`${path}/prev`]: null, [`${ORDERS}/${id}/reserveOut/${k}`]: { pid: rec.pid, sizeKey: rec.sizeKey, loc: rec.loc, qty: rec.qty, gen: rec.gen, at: rec.at } });
      await shiftHold(db, id, rec, +1);
      await bumpDirty(db, rec.pid, deps.increment);
      recs[k] = { ...rec, state: "out" };
    } else {
      // No ledger row: the movement may have stamped the cell and stopped before its row. Replay it with the same id
      // (applyMovementAdmin resumes a stamped leg, or applies it fresh): then it is out, and the planner returns it if
      // the line is no longer sent. Refused (shelf at 0, nothing stamped) → it never moved: as if never tried.
      const res = rec.mv ? await applyMovementAdmin(db, rec.mv, { nowIso: new Date(deps.nowMs != null ? deps.nowMs : Date.now()).toISOString() }) : null;
      if (res && res.ok) {
        const { prev: _p, mv: _m, ...keep } = rec;
        const out = { ...keep, state: "out" };
        await db.ref().update({ [path]: out, [`${ORDERS}/${id}/reserveOut/${k}`]: { pid: rec.pid, sizeKey: rec.sizeKey, loc: rec.loc, qty: rec.qty, gen: rec.gen, at: rec.at } });
        await shiftHold(db, id, rec, +1);
        await bumpDirty(db, rec.pid, deps.increment);
        recs[k] = out;
      } else {
        const prev = rec.prev && typeof rec.prev === "object" ? rec.prev : null;
        await db.ref(path).set(prev);
        if (prev) recs[k] = prev; else delete recs[k];
      }
    }
  }
}

async function applyAction(db, id, a, nowMs, deps) {
  const path = `${RECS}/${id}/${a.i}`;
  const nowIso = new Date(nowMs).toISOString();
  const mv = movementFor(id, a, nowIso);
  if (a.kind === "reserve") {
    // Pending FIRST: a crash between the movement and the record must not leave a unit off the shelf with no record.
    await db.ref(path).set({ ...recBase(a), state: "reserving", at: nowMs, mvId: a.movementId, mv, prev: a.prevRec || null });
    const res = await applyMovementAdmin(db, mv, { nowIso });
    if (res && res.ok) {
      const rec = { ...recBase(a), state: "out", at: nowMs, mvId: a.movementId };
      await db.ref().update({ [path]: rec, [`${ORDERS}/${id}/reserveOut/${a.i}`]: { pid: a.pid, sizeKey: a.sizeKey, loc: a.loc, qty: a.qty, gen: a.gen, at: nowMs } });
      await shiftHold(db, id, rec, +1);
      await bumpDirty(db, a.pid, deps.increment);
      return { ok: true, mv: a.movementId };
    }
    // Not enough on the shelf's books (two orders for the last pair, or a count already wrong): no deduction. The pack
    // deducts this one as before; it is never retried for the same hand-over.
    await db.ref(path).set({ ...recBase(a), state: "short", at: nowMs, why: (res && res.reason) || "refused", available: res && res.available != null ? res.available : null });
    return { ok: false, short: true };
  }
  let res = null;
  if (mv) {
    res = await applyMovementAdmin(db, mv, { nowIso });
    if (!(res && res.ok)) { (deps.log || (() => {}))(`online-reserve ${id} line ${a.i}: ${a.kind} refused (${res && res.reason})`); return { ok: false }; }
  }
  const state = a.kind === "release" ? "released" : a.kind === "return" || a.kind === "end" ? (a.state || "returned") : "sold";
  await db.ref().update({
    [`${path}/state`]: state,
    [`${path}/${a.kind === "release" ? "releasedAt" : "endedAt"}`]: nowMs,
    ...(a.kind === "release" ? { [`${path}/releaseSaleId`]: a.saleId, [`${path}/releaseMv`]: mv.movementId } : {
      [`${path}/endKind`]: a.kind === "net" ? `net_${a.why}` : a.kind,
      [`${path}/endWhy`]: a.why || a.how || null,
      [`${path}/endMv`]: mv ? mv.movementId : null,
      [`${path}/netQty`]: a.kind === "net" ? a.qty : null,
      [`${path}/saleId`]: a.saleId || null,
    }),
    [`${ORDERS}/${id}/reserveOut/${a.i}`]: null,
  });
  if (a.rec && a.rec.state === "out" && (a.kind === "return" || a.kind === "release" || a.kind === "end")) await shiftHold(db, id, a.rec, -1);
  if (mv) await bumpDirty(db, a.rec.pid, deps.increment);
  return { ok: true, mv: mv ? mv.movementId : null };
}

async function writeOpenIndex(db, id, waiting, nowMs) {
  const after = (await read(db, `${RECS}/${id}`)) || {};
  const act = Object.values(after).filter((r) => r && ACTIVE.has(r.state));
  await db.ref(`${OPEN}/${id}`).set(act.length ? { at: Math.min(...act.map((r) => Number(r.at) || nowMs)), n: act.length, ...(waiting.length ? { wait: true } : {}) } : null);
}

async function leased(db, id, nowMs, fn, { waitMs = 0 } = {}) {
  let token = await takeLease(db, id, nowMs);
  for (let t = 0; !token && t < waitMs; t += 250) {
    await new Promise((r) => setTimeout(r, 250));
    token = await takeLease(db, id, Date.now());
  }
  if (!token) return { skipped: "locked" };
  try { return await fn(); } finally { await dropLease(db, id, token); }
}

/**
 * Bring one order up to date. → { actions: [...applied], waiting, skipped? }
 * deps: { nowMs, log, on (override the switch), increment }
 */
async function syncOrderReserve(db, orderId, deps = {}) {
  const nowMs = deps.nowMs != null ? deps.nowMs : Date.now();
  const id = String(orderId);
  const out = await leased(db, id, nowMs, async () => {
    const applied = [];
    let waiting = [];
    const on = deps.on != null ? deps.on : await switchOn(db);
    // A pass skipped while this lease was held leaves a dirty mark: cleared before reading, and if a new one lands
    // during the run, the run goes round once more before letting go.
    await db.ref(`${DIRTY}/${id}`).set(null);
    for (let pass = 0; pass < 4; pass++) {
      if (pass > 0 && applied.length === 0 && !(await read(db, `${DIRTY}/${id}`))) break;
      if (pass > 0) await db.ref(`${DIRTY}/${id}`).set(null);
      const raw = await read(db, `${ORDERS}/${id}`);
      const recs = (await read(db, `${RECS}/${id}`)) || {};
      if (!raw) break;
      await settleReserving(db, id, recs, deps);
      const order = { ...raw, id };
      const saleId = order.pack && order.pack.saleId ? String(order.pack.saleId) : null;
      const anyOut = Object.values(recs).some((r) => r && (r.state === "out" || r.state === "released"));
      const saleLines = saleId && anyOut ? await read(db, `pos/sales/${saleId}/lineItems`) : null;
      const rows = {};
      let plan = planOrder({ order, recs, saleLines, rows, on, nowMs });
      for (let k = 0; k < 3 && plan.needRows.length; k++) {
        await Promise.all(plan.needRows.map(async (r) => { rows[r] = await read(db, `stock_movements/${r}`); }));
        plan = planOrder({ order, recs, saleLines, rows, on, nowMs });
      }
      waiting = plan.waiting;
      const todo = plan.actions.filter((a) => a.kind !== "await_sold");
      if (!todo.length) { if (await read(db, `${DIRTY}/${id}`)) continue; break; }
      // An "end" then a "reserve" on the same line (a pack that never landed): the end first, the new reservation
      // remembers nothing it needs from the old record.
      for (const a of todo) {
        const r = await applyAction(db, id, a, nowMs, deps);
        applied.push({ kind: a.kind, i: a.i, qty: a.kind === "net" ? a.qty : a.qty || (a.rec && a.rec.qty), mv: r.mv || null, ok: !!r.ok });
      }
    }
    await writeOpenIndex(db, id, waiting, nowMs);
    return { actions: applied, waiting };
  });
  if (out.skipped) {
    // Another pass holds the order and may have read it before this change: ask the 5-minute sweep to look again.
    await db.ref(`${DIRTY}/${id}`).set(nowMs).catch(() => {});
    return { skipped: out.skipped, actions: [], waiting: [] };
  }
  return out;
}

/**
 * The Pack (POS packOnlineOrder step 4b) is about to sell this order under claim `saleId`: put every unit out back on
 * its shelf so the pack sale deducts it once. Refuses unless the order's claim is that sale id and it is not packed.
 * → { released, already }
 */
async function releaseForPack(db, orderId, saleId, deps = {}) {
  const nowMs = deps.nowMs != null ? deps.nowMs : Date.now();
  const id = String(orderId);
  const out = await leased(db, id, nowMs, async () => {
    const raw = await read(db, `${ORDERS}/${id}`);
    if (!raw) return { error: "not-found" };
    if (!raw.packClaim || String(raw.packClaim.saleId || "") !== String(saleId)) return { error: "no-claim" };
    if (raw.pack && raw.pack.saleId) return { released: 0, already: true };
    // Cancelled / rung by hand / closed since the till read it: no sale may go ahead.
    if (!HOLDING_STATUSES.has(raw.status)) return { error: `order-${raw.status || "gone"}` };
    const recs = (await read(db, `${RECS}/${id}`)) || {};
    await settleReserving(db, id, recs, deps);
    const acts = planPackRelease({ order: { ...raw, id }, recs, saleId: String(saleId) });
    let released = 0;
    for (const a of acts) {
      const r = await applyAction(db, id, a, nowMs, deps);
      if (!r.ok) {
        // All or nothing: the pack will not go ahead, so whatever this call released goes off the shelf again now
        // (the planner re-reserves a released line at once when the claim is gone; the POS gives the claim back).
        await writeOpenIndex(db, id, acts.slice(0, released).map((x) => x.i), nowMs);
        return { error: "release-refused", line: a.i, released };
      }
      released++;
    }
    // wait: the 5-minute sweep follows it to the sale (finish) or, if the till gave up, back off the shelf.
    await writeOpenIndex(db, id, acts.map((a) => a.i), nowMs);
    return { released };
  }, { waitMs: deps.waitMs != null ? deps.waitMs : 8000 });
  return out;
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

module.exports = { syncOrderReserve, releaseForPack, refreshOverdue, DIRTY, switchOn, RECS, OPEN, OVERDUE, SWITCH };
