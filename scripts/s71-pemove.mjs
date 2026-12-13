#!/usr/bin/env node
// S71-PEMOVE (Junid, 11 Dec 2026, coded release 13:58 of his 12:33 + 12:36 corrections).
// T-shirts and golfers refilled Central -> Hub 2 between 3 Dec 00:00 and 11 Dec 10:00 SAST (by the time of the refill
// movement) that are STILL ON HAND at Hub 2 are booked over to Marathon PE. Booking transfer only (the stock is already
// physically at Marathon PE): no pick, no refill request, no pull page.
//   per product+size: qty = min(units refilled Central->Hub 2 in the window, Hub 2 on hand now - units held there)
// SKIPPED and listed: units held for a website order at Hub 2 (/online_reservations locs.hub2), units in an open
// order at Hub 2 (in-store or Shop Refill order still to be sent), units promised to an open Hub 2 -> shop request
// (refill engine lock whose source is hub2), and any product whose category is unclear. Central -> Hub 2 moves AFTER
// 11 Dec 10:00 stay at Hub 2 and are listed. Nothing else is touched: no policy, target, route or request.
// Same server writer as S27-HUBMOVE (functions/lib/admin-movement.cjs, transfer_out hub2 -> marathon-pe), fixed
// movement ids (idempotent), reason below. Reads: the ts index for the window, then by key (product, cell, holds, locks)
// and orders by the destShop index. No whole-node read.
//   --plan out.json                                 dry run, no writes
//   --execute plan.json --rollback rb.json           rollback file written BEFORE any move
//   --undo rb.json --execute [--only pid,pid]       moves each landed line back marathon-pe -> hub2
//   --check rb.json                                 prints Hub 2 and Marathon PE counts for every moved line
import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
export const REASON = "Central->Hub 2 refills 3-11 Dec 10:00 to Marathon PE, Junid 11 Dec";
const ACTOR = "system:s71-pemove", FROM = "hub2", TO = "marathon-pe";
const WIN_START = "2026-12-02T22:00:00.000Z";   // 3 Dec 00:00 SAST
const WIN_END = "2026-12-11T08:00:00.000Z";     // 11 Dec 10:00 SAST (exclusive)
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
const { applyMovementAdmin, stockCellKey } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const num = (v) => Number(v) || 0;
const serverNowMs = async () => num(await val(".info/serverTimeOffset")) + Date.now();
const nowIso = async () => new Date(await serverNowMs()).toISOString();
const heldAt = (holds, loc) => Object.values(holds || {}).reduce((n, h) => n + Math.max(0, num(h && h.locs && h.locs[loc])), 0);
const sast = (iso) => new Date(Date.parse(iso) + 2 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

// T-shirt / golfer, or unclear. Same labels S27 used on 5 Dec, minus jerseys (not part of this job).
export function classify(p) {
  const ck = p.categoryKey, sc = p.subcategory, name = String(p.name || "");
  const tsKey = ck === "t-shirts" || ck === "golf-t-shirts";
  const okSub = ck === "golf-t-shirts" ? (sc === "Polos" || sc === "T-Shirts" || sc === "Clothing — Uncategorized" || sc === "Golfers")
    : (sc === "T-Shirts" || sc === "Clothing — Uncategorized");
  if (tsKey && okSub) {
    if (/jersey/i.test(name)) return { scope: "unclear", why: "filed as t-shirt/golfer but named jersey" };
    if (/\bbelt\b|\bvest\b|hoodie|sweatshirt|tracksuit|\bshorts\b|\bpants?\b|jean|\bcap\b|beanie|jacket|dress|\bset\b|sneaker|shoe|\bbag\b|sock/i.test(name))
      return { scope: "unclear", why: "filed as t-shirt/golfer but the name says otherwise" };
    return { scope: ck === "golf-t-shirts" ? "golfer" : "t_shirt" };
  }
  if (tsKey || sc === "T-Shirts" || sc === "Polos" || sc === "Golfers" || /\b(t-?shirt|tee|golfer|golf shirt|polo)\b/i.test(name))
    return { scope: "unclear", why: `category ${ck || "none"} / ${sc || "none"} disagree` };
  return { scope: "out" };
}

async function windowRows() {
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(WIN_START).once("value");
  const inWin = [], after = [];
  snap.forEach((c) => {
    const m = c.val(); if (!m || m.to !== FROM) return;
    const refill = (m.type === "transfer_out" && m.from === "central" && m.reason === "hub2_auto_refill")
      || (m.type === "received" && !m.from && m.reason === "hub2_refill_uncounted");
    const centralMove = m.type === "transfer_out" && m.from === "central";
    if (m.ts < WIN_END) { if (refill) inWin.push({ id: c.key, ...m }); }
    else if (refill || centralMove) after.push({ id: c.key, ...m });
  });
  return { inWin, after };
}

async function plan(out) {
  const { inWin, after } = await windowRows();
  // An uncounted leg counts only if its refill request really came from Central (read by key).
  const unc = inWin.filter((m) => m.type === "received");
  const uncSrc = {};
  await Promise.all(unc.map(async (m) => { const rr = m.link && m.link.refillId ? await val(`refill_requests/${m.link.refillId}`) : null; uncSrc[m.id] = rr ? (rr.createdFrom && rr.createdFrom.source) || rr.source || null : null; }));
  // Only a leg whose request is VERIFIED central counts; anything else is listed, not moved.
  const notCentral = unc.filter((m) => uncSrc[m.id] !== "central").map((m) => ({ id: m.id, pid: m.productId, size: m.size, qty: num(m.qty), src: uncSrc[m.id] || "unverified" }));
  const refills = inWin.filter((m) => m.type !== "received" || uncSrc[m.id] === "central");
  const pids = [...new Set([...refills, ...after].map((m) => m.productId))];
  const prod = {};
  for (let i = 0; i < pids.length; i += 40) await Promise.all(pids.slice(i, i + 40).map(async (pid) => { prod[pid] = await val(`products/${pid}`); }));
  const byLine = new Map();
  for (const m of refills) {
    const k = m.productId + "|" + stockCellKey(String(m.size));
    const e = byLine.get(k) || { pid: m.productId, size: String(m.size), sizeKey: stockCellKey(String(m.size)), refilled: 0, refillMvs: 0, first: m.ts, last: m.ts };
    e.refilled += num(m.qty); e.refillMvs++; if (m.ts < e.first) e.first = m.ts; if (m.ts > e.last) e.last = m.ts;
    byLine.set(k, e);
  }
  const unclear = new Map(), out_ = new Set();
  const cand = [];
  for (const e of byLine.values()) {
    const p = prod[e.pid];
    if (!p) { unclear.set(e.pid, { pid: e.pid, name: null, why: "product record missing", units: 0 }); continue; }
    const c = classify(p);
    if (c.scope === "out") { out_.add(e.pid); continue; }
    if (c.scope === "unclear") { const u = unclear.get(e.pid) || { pid: e.pid, name: p.name, categoryKey: p.categoryKey || null, subcategory: p.subcategory || null, why: c.why, refilled: 0 }; u.refilled += e.refilled; unclear.set(e.pid, u); continue; }
    cand.push({ ...e, name: p.name, scope: c.scope });
  }
  // Which shops Hub 2 sends to (engine routes) — read by key.
  const routes = (await val("config/refillEngine/routes")) || {};
  const hub2Dests = Object.entries(routes).filter(([, s]) => s === FROM).map(([d]) => d);
  const dests = [...new Set([...hub2Dests, "marathon-pe", "trophy", "marathon-pine", "hub3", "hub1"])];
  // Open orders sitting at Hub 2 (in-store customer orders, manual Shop Refill orders): destShop index, per shop.
  const DONE = new Set(["sent", "completed", "complete", "cancelled", "canceled", "collected", "delivered", "done", "rejected", "refunded", "returned", "closed"]);
  const openOrders = {};
  const orderStatuses = {};
  for (const shop of ["marathon-pe", "trophy", "marathon-pine"]) {
    const snap = await db.ref("orders").orderByChild("destShop").equalTo(shop).once("value");
    snap.forEach((c) => {
      const o = c.val(); if (!o || !o.productId || o.size == null) return;
      // hub1/hub2 orders key on `hub`, hub3/hubC on `placedAtHub` (order-push.cjs): either naming hub2 holds a unit.
      if (o.hub !== FROM && o.placedAtHub !== FROM) return;
      const st = String(o.status || "");
      if (DONE.has(st.toLowerCase()) || o.clothingRefillStatus != null || o.sentAt || o.cancelledAt) return;
      orderStatuses[st] = (orderStatuses[st] || 0) + 1;
      const k = o.productId + "|" + stockCellKey(String(o.size));
      (openOrders[k] = openOrders[k] || []).push({ orderId: c.key, status: st, qty: num(o.qty) || 1, kind: o.customerName === "Shop Refill" ? "shop_refill_order" : "customer_order", destShop: shop, createdAt: o.createdAt || null });
    });
  }
  const held = (await val(`settings/stockHold/held/${FROM}`)) || {};
  const lines = [], skipped = [];
  for (let i = 0; i < cand.length; i += 25) await Promise.all(cand.slice(i, i + 25).map(async (e) => {
    const [cell, holds, peCell, ...locks] = await Promise.all([val(`stock/${FROM}/${e.pid}/${e.sizeKey}`), val(`online_reservations/${e.pid}/${e.sizeKey}`), val(`stock/${TO}/${e.pid}/${e.sizeKey}`),
      ...dests.map((d) => val(`refill_engine/open/${d}/${e.pid}/${e.sizeKey}`))]);
    const onHand = num(cell && cell.qty);
    const web = heldAt(holds, FROM);
    const reqs = locks.map((l, j) => (l && (l.source || routes[dests[j]]) === FROM ? { dest: dests[j], qty: Math.max(num(l.qty) - num(l.sentQty), 0) || 1, refillId: l.refillId || null, orderId: l.orderId || null } : null)).filter(Boolean);
    const reqQty = reqs.reduce((n, r) => n + r.qty, 0);
    const ords = (openOrders[e.pid + "|" + e.sizeKey] || []).filter((o) => !reqs.some((r) => r.orderId && r.orderId === o.orderId));
    const ordQty = ords.reduce((n, o) => n + o.qty, 0);
    const free = Math.max(0, onHand - web - reqQty - ordQty);
    const qty = Math.max(0, Math.min(e.refilled, free));
    const notMoved = Math.min(e.refilled, Math.max(onHand, 0)) - qty;
    const l = { ...e, onHandHub2: onHand, webHeld: web, openRequests: reqs, openOrders: ords, peBefore: peCell ? num(peCell.qty) : null, qty, movementId: `s71pe_${e.pid}_${e.sizeKey}` };
    if (qty > 0) lines.push(l);
    const reasons = [];
    if (onHand <= 0) reasons.push("none left on hand at Hub 2");
    else if (onHand < e.refilled) reasons.push(`only ${onHand} on hand of ${e.refilled} refilled`);
    if (web) reasons.push(`${web} held for website order`);
    if (reqQty) reasons.push(`${reqQty} in open Hub 2 -> ${reqs.map((r) => r.dest).join("/")} request`);
    if (ordQty) reasons.push(`${ordQty} in open order ${ords.map((o) => o.orderId).join(",")}`);
    if (qty < e.refilled) skipped.push({ pid: e.pid, name: e.name, size: e.size, refilled: e.refilled, onHandHub2: onHand, moving: qty, notMoved: e.refilled - qty, blockedByHoldOrRequest: notMoved, why: reasons.join("; ") });
  }));
  lines.sort((a, b) => (a.name || "").localeCompare(b.name || "") || a.sizeKey.localeCompare(b.sizeKey));
  skipped.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const afterLines = after.map((m) => ({ id: m.id, ts: m.ts, sast: sast(m.ts), pid: m.productId, name: prod[m.productId] && prod[m.productId].name, size: m.size, qty: num(m.qty), reason: m.reason || null,
    scope: prod[m.productId] ? classify(prod[m.productId]).scope : "unknown" })).filter((x) => x.scope !== "out");
  const units = lines.reduce((n, l) => n + l.qty, 0);
  const res = { at: await nowIso(), reason: REASON, from: FROM, to: TO, window: { start: WIN_START, end: WIN_END },
    refillMovementsInWindow: refills.length, refillUnitsInWindowAllCategories: refills.reduce((n, m) => n + num(m.qty), 0), uncountedNotCentral: notCentral,
    candidateLines: cand.length, candidateUnitsRefilled: cand.reduce((n, e) => n + e.refilled, 0),
    products: new Set(lines.map((l) => l.pid)).size, lineCount: lines.length, units, hub2Dests, orderStatuses, heldInTransitHub2: held,
    lines, skipped, unclear: [...unclear.values()], afterCutoff: afterLines };
  writeFileSync(out, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ refillMovementsInWindow: res.refillMovementsInWindow, candidateLines: cand.length, candidateUnitsRefilled: res.candidateUnitsRefilled, products: res.products, lines: lines.length, units,
    skippedLines: skipped.length, unclearProducts: unclear.size, afterCutoff: afterLines.length, hub2Dests, orderStatuses, uncountedNotCentral: notCentral.length }));
}

async function execute(planFile, rollbackFile) {
  const P = JSON.parse(readFileSync(planFile, "utf8"));
  if (existsSync(rollbackFile)) throw new Error("rollback file exists — refusing to overwrite: " + rollbackFile);
  // ROLLBACK FIRST: one entry per planned line with its movement id, before anything moves.
  const rb = { at: await nowIso(), reason: REASON, from: FROM, to: TO, undo: `node scripts/s71-pemove.mjs --undo ${rollbackFile} --execute [--only pid,pid]`,
    entries: P.lines.map((l) => ({ pid: l.pid, name: l.name, size: l.size, sizeKey: l.sizeKey, plannedQty: l.qty, movementId: l.movementId, moved: 0, status: "planned" })) };
  writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  const routes = (await val("config/refillEngine/routes")) || {};
  const dests = [...new Set([...Object.entries(routes).filter(([, s]) => s === FROM).map(([d]) => d), "marathon-pe", "trophy", "marathon-pine", "hub3", "hub1"])];
  for (const [i, l] of P.lines.entries()) {
    let r = { ok: false, reason: "planned_zero" }, qty = 0, row = await val(`stock_movements/${l.movementId}`);
    // Re-run safety: a line that already landed is recorded from its ledger row, never re-moved or lost from the rollback.
    if (row) { Object.assign(rb.entries[i], { moved: num(row.qty), status: "moved", before: row.before, after: row.after, error: null, alreadyLanded: true }); writeFileSync(rollbackFile, JSON.stringify(rb, null, 1)); continue; }
    for (let a = 0; a < 3 && l.qty > 0; a++) {
      // Re-read now: a sale, hold or new request since the plan is never overridden; never more than the plan.
      const [cell, holds, ...locks] = await Promise.all([val(`stock/${FROM}/${l.pid}/${l.sizeKey}`), val(`online_reservations/${l.pid}/${l.sizeKey}`), ...dests.map((d) => val(`refill_engine/open/${d}/${l.pid}/${l.sizeKey}`))]);
      const reqQty = locks.reduce((n, lk, j) => n + (lk && (lk.source || routes[dests[j]]) === FROM ? (Math.max(num(lk.qty) - num(lk.sentQty), 0) || 1) : 0), 0);
      const ordQty = (l.openOrders || []).reduce((n, o) => n + o.qty, 0);
      qty = Math.max(0, Math.min(l.qty, num(cell && cell.qty) - heldAt(holds, FROM) - reqQty - ordQty));
      if (qty <= 0) { r = { ok: false, reason: "nothing_free_now" }; break; }
      try {
        r = await applyMovementAdmin(db, { type: "transfer_out", productId: l.pid, size: l.size, sizeKey: l.sizeKey, qty, from: FROM, to: TO,
          reason: REASON, movementId: l.movementId, actor: ACTOR, actorRole: "admin", link: { s71: "pemove" } }, { nowIso: await nowIso() });
      } catch (e) { r = { ok: false, reason: "threw", error: String(e && e.message || e).slice(0, 300) }; break; }
      if (r.ok || r.reason !== "insufficient_stock") break;
    }
    if (r.ok) row = await val(`stock_movements/${l.movementId}`);
    Object.assign(rb.entries[i], { moved: row ? num(row.qty) : 0, status: r.ok ? "moved" : r.reason, before: row ? row.before : null, after: row ? row.after : null, error: r.error || null });
    writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  }
  const m = rb.entries.filter((x) => x.moved > 0);
  console.log(JSON.stringify({ lines: P.lines.length, movedLines: m.length, unitsMoved: m.reduce((n, x) => n + x.moved, 0), notFull: rb.entries.filter((x) => x.moved < x.plannedQty).map((x) => [x.name, x.size, x.plannedQty - x.moved, x.status]) }));
}

async function undo(rollbackFile) {
  const rb = JSON.parse(readFileSync(rollbackFile, "utf8"));
  const only = opt("--only") ? new Set(opt("--only").split(",")) : null;
  for (const x of rb.entries) {
    if (!(x.moved > 0) || (only && !only.has(x.pid))) continue;
    const r = await applyMovementAdmin(db, { type: "transfer_out", productId: x.pid, size: x.size, sizeKey: x.sizeKey, qty: x.moved, from: TO, to: FROM,
      reason: "Undo: " + REASON, movementId: `${x.movementId}_undo`, actor: ACTOR, actorRole: "admin", link: { s71: "pemove-undo" } }, { nowIso: await nowIso() });
    console.log(x.pid, x.sizeKey, x.moved, r.ok ? "back at hub2" : r.reason);
  }
}

async function check(rollbackFile) {
  const rb = JSON.parse(readFileSync(rollbackFile, "utf8"));
  const out = [];
  for (const x of rb.entries.filter((e) => e.moved > 0)) {
    const [h, p, mv] = await Promise.all([val(`stock/${FROM}/${x.pid}/${x.sizeKey}`), val(`stock/${TO}/${x.pid}/${x.sizeKey}`), val(`stock_movements/${x.movementId}`)]);
    out.push({ name: x.name, size: x.size, moved: x.moved, hub2Now: h ? num(h.qty) : null, peNow: p ? num(p.qty) : null, ledger: mv ? `${mv.qty} ${mv.from}->${mv.to} before ${JSON.stringify(mv.before)} after ${JSON.stringify(mv.after)}` : "MISSING", negative: (h && num(h.qty) < 0) || (p && num(p.qty) < 0) });
  }
  console.log(JSON.stringify({ lines: out.length, ledgerMissing: out.filter((o) => o.ledger === "MISSING").length, negative: out.filter((o) => o.negative).length, rows: out }, null, 1));
}

if (opt("--plan")) await plan(opt("--plan"));
else if (opt("--undo") && argv.includes("--execute")) await undo(opt("--undo"));
else if (opt("--check")) await check(opt("--check"));
else if (opt("--execute") && opt("--rollback")) await execute(opt("--execute"), opt("--rollback"));
else console.log("usage: --plan out.json | --execute plan.json --rollback rb.json | --undo rb.json --execute [--only p1,p2] | --check rb.json");
process.exit(0);
