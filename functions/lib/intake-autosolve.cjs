// ─── S66 AUTO-SOLVE AT INTAKE — sneakers (Junid, 10 Dec 2026 22:22 + 22:29) ──
//
// ── S68 (Junid, 11 Dec 2026 10:25 + 10:47) — ON THE SPOT, NEVER IN SOURCE ──
// "New product at intake: the refill happens ON THE SPOT. When a product is
// saved at Central, its first distribution to the shops (and the hub
// leftover) is pulled and moved right there, during intake. A new product
// NEVER also gets a request in Source." Until S68 each tap below RAISED a
// refill request ("goes to Source at once"), so a product the staff had just
// carried across also sat in Source waiting to be picked a second time (the G
// star 5221 card, 11 Dec 10:25). Now each tap MOVES that size Central → the
// step's place (moveNow, a transfer_out by the server writer with a fixed id)
// and no request is written anywhere in this file. Auto-solved products and
// staff-chosen ones (the Marathon/Trophy question) run the same taps. The Hub
// 2 leftover is step 3 of the same pop-up, confirmed by whoever carries it.
//
//   1. intakeAutoSolve (onValueCreated /products/{pid}) DECIDES where the
//      product goes and PLANS the moves — it moves nothing:
//        kids sneaker            → Hub 1, always
//        adult sneaker           → its brand's hub (pattern / forced brands)
//        clothing                → Marathon PE or Trophy by pattern, else staff
//                                  choose (intakeAutoSolveChoose)
//      The decision and the per-size plan are written to
//      settings/autosolve/intake/{pid} and the saving device shows the pop-up.
//   2. intakeAutoSolveConfirm (callable) moves ONE size per staff tap. The
//      quantity is re-checked at the tap: never above policy less what the
//      place already holds, never above what Central holds right now.
//
// DISTRIBUTION (Junid 22:29 — "they all belong to one mother, and the mother
// feeds every kid evenly"): the Marathon hub and Hub 3 each get their policy
// when Central has enough. When it is short:
//   • stock that covers only one side's policy goes WHOLE to one side, and the
//     next such product of that brand goes to the other side (alternating);
//   • otherwise it is split EVENLY, size by size, the odd pair alternating
//     between the sides so neither is favoured.
// The alternation is kept per brand, so no side is anchored on one brand.
//
// PURE helpers first (node-tested), then the two database entry points.
"use strict";

const ROOT = "settings/autosolve";
const INTAKE = `${ROOT}/intake`;
const PATTERNS = `${ROOT}/patterns`;
const BLOCKED = `${ROOT}/blocked`;
const SOLVED_ROOT = "settings/missingProductsSolved";
const ALTERNATE = "refill_engine/autosolve/alternate";   // server-only
const SEATS = "refill_engine/seats";
const CENTRAL = "central";
const HUB3 = "hub3";
const MARATHON_HUBS = Object.freeze(["hub1", "hub2"]);
const MIN_PATTERN = 5;
// JUNID'S FORCED BRANDS (11 Dec 2026 07:19 §3): adult sneakers of these brands
// go to the named hub whatever the pattern says; kids still go to Hub 1.
const FORCED_SNEAKER_HUB = Object.freeze({ adidas: "hub2" });
// LONE STRAYS (11 Dec 2026 07:19 §4, every brand): one item at a hub while the
// other side holds 20 or more of that same product is a mistake — the product
// belongs to the side holding the 20+, and the stray never splits a pattern.
const STRAY_MAX = 1;
const STRAY_OTHER_MIN = 20;
const strayFree = (mine, other) => mine <= STRAY_MAX && other >= STRAY_OTHER_MIN;
// A product counts as "just saved" for this long after createdBy.at — a merge,
// restore or script that recreates an old record must never pop a sheet.
const FRESH_MS = 15 * 60 * 1000;
const CLAIM_STALE_MS = 60 * 1000;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// THE canonical cell key (src/utils/sizeKey.js stockSizeKey), byte for byte.
const ILLEGAL = /[.#$[\]/\s]/g;
const ILLEGAL_ONE = /[.#$[\]/\s]/;
function sizeKeyOf(size) {
  if (size == null || size === "" || size === "Free Size") return "_";
  return String(size).replace(ILLEGAL, "_");
}
const sizeRank = (s) => { const n = Number.parseFloat(String(s).replace("_", ".")); return Number.isFinite(n) ? n : 999; };

/** A brand as a safe, case-free key: "Dr. Martens" → "dr_ martens" → "dr__martens". */
function brandKeyOf(brand) {
  const b = String(brand || "").trim().toLowerCase();
  return b ? b.replace(ILLEGAL, "_") : null;
}

// src/utils/kidsSizeChart.js isKidsSneaker, ported unchanged.
const KIDS_EU = new Set(["24", "25", "26", "27", "28", "29", "30", "31", "32", "33", "34", "35"]);
const KIDS_WORD = /\bkids?\b/i;
function isKidsSneaker(p) {
  if (!p) return false;
  if (p.productType === "clothing" || p.category === "Clothing") return false;
  if (String(p.categoryKey || "").trim() === "kids-shoes") return true;
  if (p.category === "Accessories" || p.category === "Perfume") return false;
  if (!(p.category === "Footwear" || p.productType === "sneaker")) return false;
  if (KIDS_WORD.test(String(p.name || ""))) return true;
  const sizes = realSizes(p);
  return sizes.length > 0 && sizes.every((s) => KIDS_EU.has(s));
}
function realSizes(p) {
  return (Array.isArray(p?.sizes) ? p.sizes : isObj(p?.sizes) ? Object.values(p.sizes) : [])
    .map((s) => String(s ?? "").trim()).filter((s) => s && s !== "_" && s !== "Free Size");
}
const isSneaker = (p) => !!p && p.category === "Footwear" && p.productType !== "clothing";
const isDeactivated = (p) => !!(p && (p.deactivated === true || p.deactivatedAt));

/**
 * WHERE THIS SNEAKER GOES. → { auto: true, hub, reason, pattern? } or
 * { auto: false, reason } (Missing Products, as today).
 * `pattern` is settings/autosolve/patterns/sneakers/{brandKey}:
 *   { hub, n, of, brand } — n of `of` placed products of the brand sit at `hub`.
 */
// S67 (Junid, 11 Dec 2026 — "when a sneaker is saved today, nothing is asked:
// it saves and is gone"): every sneaker now gets the same pop-up clothing gets,
// Marathon first (its sneaker hub), then Concrete (Hub 3). A brand that is not
// 100% one hub no longer goes to Missing Products: it follows the EXISTING
// routing — the hub holding most of the brand (the pattern's own majority),
// and for a brand with no history (or no brand) the network registry's
// sneaker hub for Marathon PE (`defaultHub`, Hub 1 today). Only a brand Junid
// himself undid an auto-solve for still goes to him.
function sneakerDecision({ product, pattern, blocked, defaultHub = "hub1" }) {
  const brand = String(product?.brand || "").trim();
  const dflt = MARATHON_HUBS.includes(defaultHub) ? defaultHub : "hub1";
  if (isKidsSneaker(product)) return { auto: true, hub: "hub1", kids: true, reason: "Kids sneakers always go to Hub 1" };
  if (!brand) return { auto: true, hub: dflt, routed: true, reason: `No brand on the product — Marathon sneakers go to ${hubName(dflt)}` };
  if (blocked) return { auto: false, reason: `${brand}: Junid undid an auto-solve — Missing Products until its history is clean` };
  const forced = FORCED_SNEAKER_HUB[brandKeyOf(brand)];
  if (forced) return { auto: true, hub: forced, forced: true, reason: `${brand} adult sneakers always go to ${hubName(forced)} (Junid, 11 Dec)`, pattern: { hub: forced, n: num(pattern?.n), of: num(pattern?.of) } };
  const hub = pattern && MARATHON_HUBS.includes(pattern.hub) ? pattern.hub : null;
  const n = num(pattern?.n), of = num(pattern?.of);
  if (!hub || of <= 0) return { auto: true, hub: dflt, routed: true, reason: `${brand}: new brand — Marathon sneakers go to ${hubName(dflt)}` };
  if (n !== of || of < MIN_PATTERN) return { auto: true, hub, routed: true, reason: `${brand} to ${hubName(hub)}, where most of it is (${n} of ${of})`, pattern: { hub, n, of } };
  return { auto: true, hub, reason: `${brand} to ${hubName(hub)}, ${n} of ${of}${pattern.by === "manual" ? " (Junid's solves, 60 days)" : ""}`, pattern: { hub, n, of } };
}
const hubName = (h) => ({ hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" }[h] || h);

/**
 * THE SPLIT. `lines` = [{ size, key, avail, wantA, wantB }] (avail = Central's
 * FREE units of that size). `first` = "a" | "b": the side the whole product
 * goes to, or that gets the first odd pair, this time (alternates per brand).
 * → { a: [{size,key,qty,want}], b: [...], mode: "full" | "whole" | "even" }.
 * `wholeWhenOneCovers` (clothing only): stock that covers no more than one
 * side's policy goes whole to `first`.
 * Never more than a side's policy, never more than Central has; a size with
 * nothing for a side is left out of that side entirely.
 */
function splitTwo(lines, first = "a", { wholeWhenOneCovers = false } = {}) {
  const L = (lines || []).map((l) => ({ ...l, avail: Math.max(Math.floor(num(l.avail)), 0), wantA: Math.max(Math.floor(num(l.wantA)), 0), wantB: Math.max(Math.floor(num(l.wantB)), 0) }))
    .sort((x, y) => sizeRank(x.size) - sizeRank(y.size));
  const sumA = L.reduce((t, l) => t + l.wantA, 0), sumB = L.reduce((t, l) => t + l.wantB, 0);
  const usable = L.reduce((t, l) => t + Math.min(l.avail, l.wantA + l.wantB), 0);
  const out = { a: [], b: [], mode: "full" };
  const push = (side, l, qty, want) => { if (qty > 0 && want > 0) out[side].push({ size: l.size, key: l.key, qty, want }); };
  const full = L.every((l) => l.avail >= l.wantA + l.wantB);
  if (full) {
    for (const l of L) { push("a", l, l.wantA, l.wantA); push("b", l, l.wantB, l.wantB); }
    return out;
  }
  // Only one side's policy covered (Junid: "6 pieces in, policy 6") — whole to
  // one side; what that side cannot take in a size goes to the other.
  // Sneakers never take this branch: Junid's sneaker example (16 pairs, more
  // policy than that → 8 and 8) is always an even split. Clothing does (his
  // "6 pieces in, policy 6" → whole to one side, the next to the other).
  const wholeOnly = wholeWhenOneCovers && sumA > 0 && sumB > 0 && usable <= Math.min(sumA, sumB);
  if (wholeOnly || sumA === 0 || sumB === 0) {
    out.mode = "whole";
    const w = sumB === 0 ? "a" : sumA === 0 ? "b" : first;
    const o = w === "a" ? "b" : "a";
    for (const l of L) {
      const ww = w === "a" ? l.wantA : l.wantB, wo = w === "a" ? l.wantB : l.wantA;
      const qw = Math.min(l.avail, ww);
      const qo = Math.min(l.avail - qw, wo);
      push(w, l, qw, ww); push(o, l, qo, wo);
    }
    return out;
  }
  out.mode = "even";
  let odd = first;   // who gets the next odd pair
  for (const l of L) {
    if (l.avail >= l.wantA + l.wantB) { push("a", l, l.wantA, l.wantA); push("b", l, l.wantB, l.wantB); continue; }
    const half = Math.floor(l.avail / 2), extra = l.avail % 2;
    let qa = half + (extra && odd === "a" ? 1 : 0);
    let qb = half + (extra && odd === "b" ? 1 : 0);
    if (extra) odd = odd === "a" ? "b" : "a";
    // Neither side above its policy: what one cannot take goes to the other.
    if (qa > l.wantA) { qb += qa - l.wantA; qa = l.wantA; }
    if (qb > l.wantB) { qa += qb - l.wantB; qb = l.wantB; }
    qa = Math.min(qa, l.wantA); qb = Math.min(qb, l.wantB);
    push("a", l, qa, l.wantA); push("b", l, qb, l.wantB);
  }
  return out;
}

/** Per-size policy maps for one sneaker: { hub: {KEY: n}, hub3: {KEY: n} }. */
// The adult hub run comes from the ARMED footwear-all group (the live footwear
// policy since #646: config/refillEngine/policyGroups/footwear-all/policy/{hub}
// .sizes); the legacy footwearRunByLocation only where the group names no size.
const legTarget = (leg, k) => (isObj(leg?.sizes) ? num(leg.sizes[k]?.target) : num(leg?.target));
async function loadSneakerPolicy(db, kids) {
  const [footwearRun, group, kidsPolicy] = await Promise.all([
    val(db, "config/refillEngine/footwearRunByLocation"),
    val(db, "config/refillEngine/policyGroups/footwear-all"),
    kids ? val(db, "config/refillEngine/categoryPolicy/kids-shoes") : Promise.resolve(null),
  ]);
  const groupPolicy = group && group.armed !== false ? group.policy || null : null;
  return { footwearRun, groupPolicy, hub3Leg: groupPolicy?.[HUB3] || null, kidsPolicy };
}
function sneakerPolicies({ product, hub, kids, footwearRun, groupPolicy, hub3Leg, kidsPolicy }) {
  const sizes = realSizes(product);
  const hubRun = {}, hub3Run = {};
  for (const s of sizes) {
    const k = sizeKeyOf(s);
    if (kids) {
      const own = kidsPolicy?.[hub];
      const t = isObj(own?.sizes) ? num(own.sizes[k]?.target) : num(own?.target);
      if (t > 0) hubRun[k] = t;
      const own3 = kidsPolicy?.[HUB3];
      const t3 = isObj(own3?.sizes) ? num(own3.sizes[k]?.target) : num(own3?.target);
      if (t3 > 0) hub3Run[k] = t3;
    } else {
      const t = legTarget(groupPolicy?.[hub], k) || num(footwearRun?.[hub]?.[k]);
      if (t > 0) hubRun[k] = t;
      const t3 = legTarget(hub3Leg, k);
      if (t3 > 0) hub3Run[k] = t3;
    }
  }
  return { hubRun, hub3Run };
}

/**
 * Central's FREE units per cell key: what the shelf holds. S68 (Junid, 11 Dec
 * 2026 10:49): "NO RESERVES, except for real customer orders" — an open refill
 * request never holds stock, so it is not subtracted (a website unit sent for
 * its order has already left the cell, online_reserve). `openRequests` is
 * accepted and ignored so older callers need no change.
 */
function freeAtCentral(centralRow, openRequests) {   // eslint-disable-line no-unused-vars
  const out = {};
  for (const [k, c] of Object.entries(centralRow || {})) {
    if (k === "_meta") continue;
    out[k] = Math.max(num(c?.qty), 0);
  }
  return out;
}

// ═══ ONLY WHAT REALLY EXISTS (Junid, 13 Dec 2026 15:56) ══════════════════════
// "The intake must only ever split what really exists." Central's count can
// hold old units that are not on the shelf (the Lacoste bucket hat khaki: 4 old
// units on paper + 15 received = 19 split, but only 15 existed). So a clothing
// intake splits its BUDGET: what was just added at Central —
//   • a new product: its opening stock at the Save (it held nothing before);
//   • a restock: the units RECEIVED at Central for this product (the receive's
//     own stock movement, type received/opening, read on the ts index),
// never more than Central holds now. Older Central stock stays at Central for
// the normal refill. Every step and every tap draws from what is left of it.
const RECEIPT_TYPES = Object.freeze(["received", "opening"]);
const RECEIPT_WINDOW_MS = 2 * 3600e3;
// A receipt's ts is the receiving phone's clock; a phone a little ahead of the
// server must not drop out of the window.
const RECEIPT_CLOCK_SLACK_MS = 60e3;
const budgetOf = (centralRow) => freeAtCentral(centralRow);
async function receivedAtCentral({ db, pid, sinceMs, nowMs }) {
  const a = new Date(Math.max(num(sinceMs), nowMs - RECEIPT_WINDOW_MS)).toISOString(), b = new Date(nowMs + RECEIPT_CLOCK_SLACK_MS).toISOString();
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(a).endAt(b).once("value");
  const out = {};
  for (const m of Object.values(snap.val() || {})) {
    if (!m || m.productId !== pid || m.to !== CENTRAL || !RECEIPT_TYPES.includes(m.type) || m.from) continue;
    if (!(String(m.ts) >= a && String(m.ts) <= b)) continue;
    const q = Math.floor(num(m.qty));
    if (q > 0) out[sizeKeyOf(m.size)] = (out[sizeKeyOf(m.size)] || 0) + q;
  }
  return out;
}
/** Like receivedAtCentral, but skips receipt movements already counted and
 *  returns the ids it counted — the watermark a record keeps, so a retried
 *  call never counts a receipt twice and a real second receive seconds later
 *  is never missed (architect review, 15 Dec). */
async function receiptsAtCentral({ db, pid, sinceMs, nowMs, counted = [] }) {
  const a = new Date(Math.max(num(sinceMs), nowMs - RECEIPT_WINDOW_MS)).toISOString(), b = new Date(nowMs + RECEIPT_CLOCK_SLACK_MS).toISOString();
  const skip = new Set(Array.isArray(counted) ? counted : Object.keys(counted || {}));
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(a).endAt(b).once("value");
  const by = {}, ids = [];
  for (const [id, m] of Object.entries(snap.val() || {})) {
    if (skip.has(id) || !m || m.productId !== pid || m.to !== CENTRAL || !RECEIPT_TYPES.includes(m.type) || m.from) continue;
    if (!(String(m.ts) >= a && String(m.ts) <= b)) continue;
    const q = Math.floor(num(m.qty));
    if (q > 0) { by[sizeKeyOf(m.size)] = (by[sizeKeyOf(m.size)] || 0) + q; ids.push(id); }
  }
  return { by, ids };
}
const countedOf = (rec) => (Array.isArray(rec?.budgetIds) ? rec.budgetIds : []);
/** Central's row with each size capped at the intake's budget (no budget → unchanged). */
function capToBudget(centralRow, budget) {
  if (!isObj(budget)) return centralRow || {};
  const out = {};
  for (const [k, c] of Object.entries(centralRow || {})) {
    if (k === "_meta") continue;
    out[k] = { ...(isObj(c) ? c : {}), qty: Math.min(Math.max(num(c?.qty), 0), Math.max(num(budget[k]), 0)) };
  }
  return out;
}
/** What is left of this size's budget for `loc`, after every other place's moves on this record. */
function budgetLeft(rec, key, loc) {
  if (!isObj(rec?.budget)) return Infinity;
  let used = 0;
  for (const [l, sizes] of Object.entries(rec.done || {})) {
    if (l === loc) continue;
    const d = sizes?.[key];
    if (!d) continue;
    used += Math.max(num(d.qty), num(d.plan?.qty), 0);
  }
  return Math.max(num(rec.budget[key]) - used, 0);
}
const sumOf = (m) => Object.values(m || {}).reduce((t, n) => t + Math.max(num(n), 0), 0);

// ═══ S68 ON THE SPOT (Junid, 11 Dec 2026 10:25 + 10:47) ══════════════════════
// "New product at intake: the refill happens ON THE SPOT … A new product NEVER
// also gets a request in Source." Each staff tap is the size physically taken
// there now, so it is a STOCK MOVE Central → destination, written by the
// server writer (admin-movement.cjs) — never a refill request. The movement id
// is fixed per (product, place, size), so a retried tap can never move twice.
const MOVE_REASON = "Moved on the spot at intake (Junid, 11 Dec 2026)";
// A RESTOCK of a product already distributed once is round 1, 2, … (S69): its
// moves get their own ids, so the first intake's ledger rows never answer for it.
const intakeMovementId = (pid, loc, key, round = 0) => (num(round) > 0 ? `intake_${pid}_r${num(round)}_${loc}_${key}` : `intake_${pid}_${loc}_${key}`);
/**
 * Move `qty` of one size from Central to `loc`, now. → { ok, qty, movementId }
 * or { ok:false, reason } (insufficient_stock when Central no longer has it).
 * A movement already in the ledger answers with ITS qty (a retry after a
 * half-finished tap records what really moved).
 */
async function moveNow(db, { pid, size, key, qty, loc, uid, nowIso, round = 0 }) {
  const movementId = intakeMovementId(pid, loc, key, round);
  const landed = await val(db, `stock_movements/${movementId}`);
  if (landed) {
    // A move whose dispatch row was lost (instance died after the ledger row):
    // write it now — create-once, so a repeat is harmless.
    await writeCentralDispatch(db, { pid, size, qty: num(landed.qty), loc, movementId, uid, nowIso }).catch((e) => console.warn("intake dispatch row failed", pid, e?.message));
    return { ok: true, qty: num(landed.qty), movementId, idempotent: true };
  }
  const { applyMovementAdmin } = require("./admin-movement.cjs");
  // TRUST (stock-trust.cjs): this is a Solve placement, so the destination
  // cell must carry trustedVia "solve" as the Solve's seed always did — at a
  // "solved products only" place (Pine) an untrusted cell is never refilled
  // and its sales are not deducted. A hand transfer never trusts, so the
  // marker is laid as the qty-0 seed of THIS size only, created if absent,
  // and the move lands on it (the writer keeps the cell's other fields).
  const cellPath = `stock/${loc}/${pid}/${key}`;
  const seedCell = { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", updatedAt: nowIso, updatedBy: uid || "system:intake", trusted: true, trustedVia: "solve", trustedAt: nowIso };
  const pre = await val(db, cellPath);
  let seeded = false;
  if (pre == null) {
    const t = await db.ref(cellPath).transaction((cur) => (cur == null ? seedCell : undefined));
    seeded = t.committed && t.snapshot.val()?.mv === "seed";
  }
  let res;
  try {
    res = await applyMovementAdmin(db, {
      type: "transfer_out", productId: pid, size: String(size), sizeKey: key, qty, from: CENTRAL, to: loc,
      movementId, actor: uid || "system:intake", actorRole: "intake", reason: MOVE_REASON,
      link: { intake: pid },
    }, { nowIso });
  } catch (e) {
    res = { ok: false, reason: "write_failed", error: e };   // the fresh seed is taken back below, then the error rethrown (CodeRabbit, S68)
  }
  if (!res.ok && seeded) {
    // Nothing moved: take back the seed this call laid (only while it is
    // still that untouched seed), so no empty cell places the product there.
    // Cold-null safe (admin-movement.cjs): the first callback may see null
    // with the cell present; the pre-read stands in, a mismatch re-runs it.
    const laid = await val(db, cellPath);
    const untouchedSeed = (c) => !!c && c.mv === "seed" && num(c.qty) === 0 && num(c.v) === 0;
    await db.ref(cellPath).transaction((raw) => { const cur = raw === null ? laid : raw; return untouchedSeed(cur) ? null : (raw === null ? null : undefined); }).catch(() => {});
  }
  if (res.ok && pre && pre.trusted !== true && !(num(pre.qty) > 0)) {
    // An EMPTY untrusted cell was already there (CodeRabbit, S68): the units
    // that just landed are the intake's own, counted at the Central save, so
    // the Solve trust goes on — AFTER the move, and only while this move was
    // the cell's last writer and the cell holds exactly what it moved. A hand
    // transfer that slipped in meanwhile brings units nobody counted: no trust.
    // Only the server's own value is stamped: a cold-null first callback
    // answers null (a no-op guess the server re-runs with the real cell), so a
    // cell a merge removed meanwhile is never written back (CodeRabbit, S68).
    const ours = (c) => !!c && c.trusted !== true && c.mv === movementId && num(c.qty) === Math.max(num(pre.qty), 0) + num(qty);   // a negative base is cleared by the writer (clampsNegativeBase)
    await db.ref(cellPath).transaction((raw) => {
      if (raw === null) return null;
      return ours(raw) ? { ...raw, trusted: true, trustedVia: "solve", trustedAt: nowIso } : undefined;
    }).catch((e) => console.warn("intake trust stamp failed", pid, e?.message));
  }
  if (res.error) throw res.error;
  if (res.ok) await writeCentralDispatch(db, { pid, size, qty, loc, movementId, uid, nowIso }).catch((e) => console.warn("intake dispatch row failed", pid, e?.message));
  return res.ok ? { ok: true, qty, movementId } : { ok: false, reason: res.reason, available: res.available };
}

// S69 (Opus review): a manual transfer out of Central also writes one
// append-only central_dispatch/{movementId} row (src/components/stock/
// applyMovement.js centralDispatchOf — the record inter-company invoicing will
// read). The server writer does not, so the intake move writes the same row
// here, create-once, best effort: it never holds up or undoes the stock move.
async function writeCentralDispatch(db, { pid, size, qty, loc, movementId, uid, nowIso }) {
  const networkRegistry = require("./network-registry.cjs");
  const { loadNetwork } = require("./network-load.cjs");
  const network = await loadNetwork(db);
  const dest = networkRegistry.locationOf(network, loc);
  if (!dest || dest.type === "central") return;
  const c = await val(db, `products/${pid}/stockPrice`);
  const unitCost = typeof c === "number" && Number.isFinite(c) && c > 0 ? c : null;
  const row = { productId: pid, size: String(size), qty, unitCost, costValue: unitCost === null ? null : Math.round(unitCost * qty * 100) / 100,
    from: CENTRAL, to: dest.id, section: dest.section ?? null, ts: nowIso, actor: uid || "system:intake", movementId };
  await db.ref(`central_dispatch/${movementId}`).transaction((cur) => (cur == null ? row : undefined));
}

/** The whole plan for one sneaker. → { hub: [lines], hub3: [lines], mode }. */
function planSneaker({ product, hub, policies, free, first = "a" }) {
  const lines = realSizes(product).map((s) => {
    const key = sizeKeyOf(s);
    return { size: s, key, avail: num(free?.[key]), wantA: num(policies.hubRun[key]), wantB: num(policies.hub3Run[key]) };
  });
  const sp = splitTwo(lines, first);
  return { [hub]: sp.a, [HUB3]: sp.b, mode: sp.mode };
}

const linesMap = (lines) => Object.fromEntries((lines || []).map((l) => [l.key, { size: l.size, qty: l.qty, want: l.want }]));

/** Is every planned line of the record answered? */
function stepConfirmed(rec, step) {
  for (const k of Object.keys(step?.lines || {})) { const d = rec?.done?.[step.loc]?.[k]; if (!d || d.claiming) return false; }
  return true;
}
// A clothing shop step behind Hub 2 (Marathon PE / Trophy) raises its rows in
// ONE write once every size is confirmed — see raiseShopBatch (since S68 a
// finished-marker only: every size moved on its own tap).
const batchedStep = (rec, step) => rec?.kind === "clothing" && CLOTHING_SHOPS.includes(step?.loc);
const stepNeedsBatch = (rec, step) => batchedStep(rec, step) && Object.keys(step.lines || {}).some((k) => num(rec?.done?.[step.loc]?.[k]?.qty) > 0);
// Every step confirmed (and every shop step's finished-marker written).
function stepsComplete(rec) {
  for (const step of Object.values(rec?.steps || {})) {
    if (!stepConfirmed(rec, step)) return false;
    if (stepNeedsBatch(rec, step) && !(rec?.batch?.[step.loc]?.at && !rec.batch[step.loc].claiming)) return false;
  }
  return true;
}
// S68: the Hub 2 leftover is step 3 (planned with the record), so a record is
// finished when every step is. No server-raised leg follows any more.
// S70: a division-flow sneaker also waits for staff to choose Hub 1 or Hub 2
// (then Hub 3 follows); until that choice it is never finished.
const needsHubChoice = (rec) => rec?.flow === DIVISION_FLOW && rec?.kind === "sneaker" && (!rec?.hubChoice || !!rec.hubChoice.claiming);
function intakeComplete(rec) {
  return !needsHubChoice(rec) && stepsComplete(rec);
}

// ═══ THE HUB 2 LEG AT INTAKE (S67, Junid 11 Dec 2026; on the spot since S68) ══
// "After the Marathon and Concrete distribution, whatever quantity remains …
// goes to Hub 2 up to Hub 2's engine policy for that product, capped by what
// is left: if 3 remain, send 3; if 100 remain, send only Hub 2's policy."
//
// S67 raised that share as a Hub 2 REQUEST the moment the shop and the
// Concrete side were in. S68 (Junid 10:47: "its first distribution to the
// shops (and the hub leftover) is pulled and moved right there, during
// intake"): the leftover is STEP 3 of the same pop-up — planned with the
// other two steps (planClothingRecord), confirmed size by size by the person
// who carries it, and moved Central → Hub 2 on each tap like any other step.
// The server never moves a unit nobody confirmed carrying.
/**
 * PURE. The hub leg's quantities. `wants` = { KEY: { size, want } } (the hub's
 * engine targets), `hubRow` = the hub's stock row, `free` = Central's units
 * left per key after the shop and Concrete steps.
 * → [{ key, size, qty, want, have, free }] with qty > 0 only.
 */
// HUB 2'S OWN POLICY AT INTAKE (Junid, 13 Dec 2026 15:23). Hub 2's engine
// targets were set when Marathon PE and Trophy were stocked only from Hub 2, so
// they hold the shop's policy too (caps-beanies: Hub 2 10 = Marathon PE 5 +
// Hub 2's own 5). At intake the shop has just had its own policy straight from
// Central (step 1), so step 3 takes Hub 2's OWN part only: Hub 2's target less
// the chosen shop's policy for that size, never below 0. The engine targets
// themselves are untouched. `shopPolicy` = { key: { want } } (the shop's
// policy, before anything it already holds is taken off).
const { trophyFirstSize, TROPHY_FIRST_SHOP, TROPHY_FIRST_SIDE } = require("./trophy-first.cjs");
const HUB2_OWN = "hub2";
function hubOwnWants(wants, shopPolicy) {
  const out = {};
  for (const [key, w] of Object.entries(wants || {})) {
    const own = Math.max(num(w.want) - Math.max(num(shopPolicy?.[key]?.want), 0), 0);
    if (own > 0) out[key] = { ...w, want: own, target: num(w.want) };
  }
  return out;
}

function hubLegLines({ wants, hubRow, free, queued = new Set(), cap = 20 }) {
  const out = [];
  for (const [key, w] of Object.entries(wants || {})) {
    if (queued.has(key)) continue;
    const have = Math.max(num(hubRow?.[key]?.qty), 0);
    const f = Math.max(num(free?.[key]), 0);
    const qty = Math.max(Math.min(num(w.want) - have, f, cap), 0);
    if (qty > 0) out.push({ key, size: w.size, qty, want: num(w.want), have, free: f, ...(w.target != null ? { target: num(w.target) } : {}) });
  }
  return out.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
}

/**
 * Step 3's lines: the hub behind `shop` (hubForShop — Hub 2 for Marathon PE and
 * Trophy) gets min(its engine target − what it holds, what Central has left
 * after steps 1 and 2, the engine's per-intent cap). Nothing when the hub has
 * no route from Central, the engine is off for it, or it is paused.
 * → { hub, lines: [...] } | { hub, none }
 */
async function planHubLeg({ db, pid, product, shop, central, plannedOut, config, network, shopPolicy = null, open = NO_OPEN }) {
  const engine = require("./refill-engine.cjs");
  const networkRegistry = require("./network-registry.cjs");
  const { hubForShop } = require("./first-batch.cjs");
  const { isLocationPaused } = require("./paused-locations.cjs");
  const hub = hubForShop(network, shop, product, pid);
  if (!hub || !networkRegistry.autoRouteAllowed(network, CENTRAL, hub)) return { hub: hub || null, none: "no_route" };
  const cfg = config || {};
  if (cfg.enabled !== true || (cfg.mode && engine.networkRouting(cfg, network).modeOf(hub) !== "live")) return { hub, none: "engine_off" };
  if (isLocationPaused(cfg, hub)) return { hub, none: "location_paused" };
  const hubRow = withOpen((await val(db, `stock/${hub}/${pid}`)) || {}, open.to?.[hub]);
  const hubWants = clothingWants({ engine, config: cfg, network, product, pid, loc: hub, centralRow: central || {}, targetRow: await val(db, `stock_targets/${hub}/${pid}`) });
  // Hub 2 only: its targets are the old shop + Hub 2 numbers. A caller that
  // does not pass the shop's policy (the S69 repair script) gets it read here.
  let wants = hubWants;
  if (hub === HUB2_OWN && CLOTHING_SHOPS.includes(shop)) {
    const sp = shopPolicy || clothingWants({ engine, config: cfg, network, product, pid, loc: shop, centralRow: central || {}, targetRow: await val(db, `stock_targets/${shop}/${pid}`) });
    wants = hubOwnWants(hubWants, sp);
  }
  const left = {};
  for (const [k, f] of Object.entries(freeAtCentral(central))) left[k] = Math.max(f - num(plannedOut?.[k]), 0);
  const cap = num(cfg.maxUnitsPerIntent) > 0 ? num(cfg.maxUnitsPerIntent) : 20;
  return { hub, lines: hubLegLines({ wants, hubRow, free: left, cap }) };
}

// MARATHON PE / TROPHY: since S68 each size moves on its own tap. The step's
// "batch" is now only the marker that the step is finished — pop-ups still on
// an older build wait for it before showing the next step. One writer.
async function raiseShopBatch({ db, pid, step, uid, nowMs }) {
  const ref = db.ref(`${INTAKE}/${pid}/batch/${step.loc}`);
  const won = await ref.transaction((cur) => {
    if (!cur) return { claiming: true, at: nowMs, by: uid };
    return cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS ? { claiming: true, at: nowMs, by: uid } : undefined;
  });
  if (!won.committed) return false;
  // S69 (Opus review): a pop-up opened under the OLD code confirmed this shop
  // step's sizes one by one but HELD them (done {qty} with no request) until
  // the step was finished, when this function raised them all. Since S68 it
  // raises nothing, so those held sizes would show "moved" and never move.
  // Move each such size now — the staff confirmed carrying it — with the same
  // fixed movement id a tap uses, capped by what Central holds.
  const rec = await val(db, `${INTAKE}/${pid}`);
  const nowIso = new Date(nowMs).toISOString();
  let moved = 0;
  for (const [key, line] of Object.entries(step.lines || {})) {
    const d = rec?.done?.[step.loc]?.[key];
    if (!d || d.claiming || !(num(d.qty) > 0) || d.movementId || d.requestId || d.none) continue;
    const mvId = intakeMovementId(pid, step.loc, key, rec?.round);
    // eslint-disable-next-line no-await-in-loop
    const cell = await val(db, `stock/${CENTRAL}/${pid}/${key}`);
    const landed = await val(db, `stock_movements/${mvId}`);   // eslint-disable-line no-await-in-loop
    // A batch that died after Central's leg (the cell carries this move's
    // stamp): the held qty IS the plan — resume it, never re-judge it.
    const halfApplied = !landed && !!cell && (cell.relMv === mvId || cell.lastRelMv === mvId);
    // The first run moved min(held, Central then) — relBefore is "Central then".
    const firstQty = typeof cell?.relBefore === "number" ? Math.min(num(d.qty), Math.max(cell.relBefore, 0)) : num(d.qty);
    const qty = landed ? num(landed.qty) : halfApplied ? firstQty : Math.min(num(d.qty), Math.max(num(cell?.qty), 0));
    const res = qty > 0 ? await moveNow(db, { pid, size: line.size, key, qty, loc: step.loc, uid, nowIso, round: rec?.round }) : { ok: false, reason: "insufficient_stock" };   // eslint-disable-line no-await-in-loop
    const patch = res.ok ? { qty: res.qty, movementId: res.movementId } : { qty: 0, none: "nothing free at Central" };
    await db.ref(`${INTAKE}/${pid}/done/${step.loc}/${key}`).update(patch);   // eslint-disable-line no-await-in-loop
    if (res.ok) moved += res.qty;
  }
  await ref.set({ at: nowMs, by: uid, requests: 0, moved: true, ...(moved ? { heldMoved: moved } : {}) });
  return {};
}

// ═══ CLOTHING (Junid 22:22 §2 + 22:29) ════════════════════════════════════════
// Marathon PE or Trophy, auto only where brand + category is 100% one shop
// over at least 5 products (products carry no gender field, so a category key
// that names one — ladies-tracksuits — is its own pattern, and anything
// gender-split is simply not 100%). Otherwise the pop-up asks staff, two taps,
// and the answer is saved. Then the Concrete side: Pine follows Trophy,
// Concrete follows Marathon — never both.
// ORDER (22:29 §1): the shop gets its policy from Central first, the Concrete
// side second, and Hub 2 takes what is left up to its policy — that last leg
// is the existing first-batch Hub 2 leg (lib/first-batch.cjs), raised by the
// server once the shop's request is picked. Short stock is split evenly
// between the shop and the Concrete side; stock that covers only one side's
// policy goes whole to one side, alternating per brand + category.
const CLOTHING_SHOPS = Object.freeze(["marathon-pe", "trophy"]);
// S70 (Junid, 11 Dec 2026): every save first asks "Marathon or Trophy?" —
// sneakers and clothing alike, no auto-guess. Records made this way carry
// flow "division"; records opened before S70 keep their old steps and finish
// on them unchanged.
const DIVISION_FLOW = "division";
const SHOP_LOCS = Object.freeze(["marathon-pe", "concrete", "trophy", "marathon-pine"]);
const SIDE_OF = Object.freeze({ "marathon-pe": "concrete", trophy: "marathon-pine" });
const LOC_NAME = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", "marathon-pe": "Marathon PE", trophy: "Trophy", concrete: "Concrete", "marathon-pine": "Pine" };
const locName = (l) => LOC_NAME[l] || l;

// EVERY NON-SNEAKER CATEGORY (Junid, 15 Dec 2026 12:42): a perfume (category
// "Perfume", no productType — the taxonomy writes none for it) and an iPhone
// (Accessories, no productType) were skipped as "not a sneaker or clothing",
// so the Marathon-or-Trophy question never opened. Anything with a category
// that is not a sneaker is distributed by the pop-up — including a category
// added to the registry later. Twin: src/components/stock/intakeKinds.js.
const hasCategory = (p) => typeof p?.category === "string" && p.category.trim() !== "";
const isClothingProduct = (p) => !!p && !isSneaker(p) && (hasCategory(p) || p.productType === "clothing");
function clothingPatternKey(product) {
  const bk = brandKeyOf(product?.brand);
  const ck = String(product?.categoryKey || "").trim().toLowerCase().replace(ILLEGAL, "_");
  return bk && ck ? `${bk}__${ck}` : null;
}

/** → { auto: true, shop, reason } or { auto: false, reason } (ask staff). */
function clothingDecision({ product, pattern, blocked }) {
  const label = `${String(product?.brand || "").trim()} ${String(product?.categoryKey || "").replace(/-/g, " ")}`.trim();
  if (!clothingPatternKey(product)) return { auto: false, reason: "No brand or category — staff choose" };
  if (blocked) return { auto: false, reason: `${label}: Junid undid an auto-solve — staff choose` };
  const shop = pattern && CLOTHING_SHOPS.includes(pattern.shop) ? pattern.shop : null;
  const n = num(pattern?.n), of = num(pattern?.of);
  if (!shop || of <= 0) return { auto: false, reason: `${label}: no history yet — staff choose` };
  if (n !== of) return { auto: false, reason: `${label}: split between Marathon PE and Trophy (${n} of ${of}) — staff choose` };
  if (of < MIN_PATTERN) return { auto: false, reason: `${label}: only ${of} before (needs ${MIN_PATTERN}) — staff choose` };
  return { auto: true, shop, reason: `${label} to ${locName(shop)}, ${n} of ${of}` };
}

/** The engine's own targets for this product at `loc`, as if it were seeded there. */
function clothingWants({ engine, config, network, product, pid, loc, centralRow, targetRow = null }) {
  const { resolveTarget } = engine;
  const { withPolicyTemplates } = require("./policy-template.cjs");
  const { divisionContext } = require("./concrete-division.cjs");
  const sizes = realSizes(product);
  const keys = sizes.length ? sizes : ["_"];
  const seeded = Object.fromEntries(keys.map((s) => [sizeKeyOf(s), { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", trusted: true, trustedVia: "solve" }]));
  const ctx = {
    config: withPolicyTemplates(config || {}, network),
    network,
    products: { [pid]: product },
    // The place's own explicit /stock_targets row, as the scan reads it (CodeRabbit, S68).
    targets: targetRow ? { [loc]: { [pid]: targetRow } } : {},
    stock: { [loc]: { [pid]: seeded }, central: { [pid]: centralRow || {} } },
    division: divisionContext({ config: config || {}, seats: { [loc]: { [pid]: { via: "solve", at: "1970-01-01T00:00:00.000Z" } } } }),
  };
  const out = {};
  // A one-size product is asked about its "_" cell, as the scan asks (stock
  // cell "_", catalogue size "_"); before 11 Dec it was asked about size null,
  // which the subcategory rule refuses, so a watch resolved nothing at Trophy.
  // Null stays the fallback for a product whose catalogue lists no size at all.
  for (const s of (sizes.length ? sizes : ["_"])) {
    let t = null;
    try { t = resolveTarget(ctx, loc, pid, s); } catch { t = null; }
    if (!(t && num(t.target) > 0) && s === "_") {
      try { t = resolveTarget(ctx, loc, pid, null); } catch { t = null; }
    }
    if (!(t && num(t.target) > 0) && s === "_") t = oneSizeOfPerSizePolicy({ engine, ctx, loc, pid, product });
    if (t && num(t.target) > 0) out[sizeKeyOf(s)] = { size: s == null ? "_" : s, want: Math.floor(num(t.target)) };
  }
  return out;
}

// ── A ONE-SIZE PRODUCT UNDER A "PER SIZE" CATEGORY POLICY (Junid 14 Dec 12:05) ──
// Belts are kept at Trophy and Pine, but Trophy's belts policy (and Hub 2's)
// is written "per size" with one flat number. The engine refuses the one-size
// "_" cell under a per-size policy, so every one-size belt resolved NOTHING at
// Trophy and the intake pop-up never asked Trophy, while Pine (Concrete
// division, 5 per design) was asked. The intake reads the location's own flat
// number as the per-design count for a one-size product — the same number a
// sized product gets per size. Intake only: the engine and its policies are
// untouched. Never a per-size MAP (its rows name real sizes), never Pine or
// Concrete (the division answers there), never a product the location never
// keeps or a deactivated one.
const ONE_SIZE_POLICY_LOCS = Object.freeze(["marathon-pe", "trophy", "hub2"]);
function oneSizeOfPerSizePolicy({ engine, ctx, loc, pid, product }) {
  if (!ONE_SIZE_POLICY_LOCS.includes(loc) || isDeactivated(product)) return null;
  // An explicit row for the cell (a 0 is Junid's stop) always stands.
  const row = ctx.targets?.[loc]?.[pid]?.["_"];
  if (row && typeof row.target === "number") return null;
  if (typeof engine.categoryPolicyEntry !== "function") return null;
  const { divisionNeverKeeps } = require("./concrete-division.cjs");
  if (divisionNeverKeeps(loc, product)) return null;
  const entry = engine.categoryPolicyEntry(ctx.config, ctx.products, ctx.stock, pid, loc);
  if (!entry || !entry.perSize || entry.sizes) return null;
  const target = num(entry.target);
  return Number.isFinite(target) && target > 0 ? { target, source: "category_policy_one_size" } : null;
}

function planClothing({ product, shop, side, wantsShop, wantsSide, free, first, sneaker = false }) {
  const keys = [...new Set([...Object.keys(wantsShop), ...Object.keys(wantsSide)])];
  const lines = keys.map((key) => ({ size: (wantsShop[key] || wantsSide[key]).size, key, avail: num(free?.[key]), wantA: num(wantsShop[key]?.want), wantB: num(wantsSide[key]?.want) }));
  // Trophy chosen (clothing): Trophy first, then Pine, one piece at a time,
  // size by size (Junid 15 Dec 11:52) — replaces the even split and the
  // alternating lone piece for this pair. Marathon PE / Concrete unchanged.
  if (!sneaker && shop === TROPHY_FIRST_SHOP && side === TROPHY_FIRST_SIDE) {
    const a = [], b = [];
    for (const l of [...lines].sort((x, y) => sizeRank(x.size) - sizeRank(y.size))) {
      const sh = trophyFirstSize(l.avail, l.wantA, l.wantB);
      if (sh.trophy > 0 && l.wantA > 0) a.push({ size: l.size, key: l.key, qty: sh.trophy, want: l.wantA });
      if (sh.pine > 0 && l.wantB > 0) b.push({ size: l.size, key: l.key, qty: sh.pine, want: l.wantB });
    }
    return { [shop]: a, [side]: b, mode: "trophy_first" };
  }
  const sp = splitTwo(lines, first, { wholeWhenOneCovers: true });
  return { [shop]: sp.a, [side]: sp.b, mode: sp.mode };
}

/** { KEY: { size, want } } less what `row` already holds of each size (never below 0). */
function lessOnHand(wants, row) {
  const out = {};
  for (const [k, w] of Object.entries(wants || {})) out[k] = { ...w, want: Math.max(num(w.want) - Math.max(num(row?.[k]?.qty), 0), 0) };
  return out;
}
// ── RECEIVE: NEVER THE SAME STOCK TWICE (Junid, 15 Dec 2026 14:15) ──────────
// "Each place is offered only what it is short of its own live policy, after
// counting what it holds and what is already on an open request." Open refill
// requests for one product (refill_requests, read on productId): what is on
// its way to each place, and what is drawn from Central. Clothing-kind records
// only (every non-sneaker category); the sneaker hub flow is unchanged.
const openKeyOf = (size) => (size === null || size === undefined || String(size).trim() === "" ? "_" : sizeKeyOf(size));
async function openRequestsOf(db, pid) {
  const all = (await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value")).val() || {};
  const to = {}, fromCentral = {};
  for (const r of Object.values(all)) {
    if (!r || r.status !== "open") continue;
    const k = openKeyOf(r.size);
    const q = Math.max(num(r.qty), 0);
    if (typeof r.requestingLocation === "string") { to[r.requestingLocation] ||= {}; to[r.requestingLocation][k] = (to[r.requestingLocation][k] || 0) + q; }
    if ((r.source || r.createdFrom?.source) === CENTRAL) fromCentral[k] = (fromCentral[k] || 0) + q;
  }
  return { to, fromCentral };
}
/** A stock row with what is already on its way there added to each cell. */
function withOpen(row, open) {
  if (!open || !Object.keys(open).length) return row;
  const out = { ...(row || {}) };
  for (const [k, q] of Object.entries(open)) out[k] = { ...(out[k] || {}), qty: Math.max(num(out[k]?.qty), 0) + num(q) };
  return out;
}
/** Central's row less what open requests already draw from it. */
function lessOpenFromCentral(row, fromCentral) {
  if (!fromCentral || !Object.keys(fromCentral).length) return row;
  const out = { ...(row || {}) };
  for (const [k, q] of Object.entries(fromCentral)) if (out[k]) out[k] = { ...out[k], qty: Math.max(num(out[k].qty) - num(q), 0) };
  return out;
}
const NO_OPEN = Object.freeze({ to: Object.freeze({}), fromCentral: Object.freeze({}) });
/** A policy run { KEY: n } less what `row` already holds. */
function runLessOnHand(run, row) {
  const out = {};
  for (const [k, n] of Object.entries(run || {})) out[k] = Math.max(num(n) - Math.max(num(row?.[k]?.qty), 0), 0);
  return out;
}
const stepsHaveLines = (steps) => Object.values(steps || {}).some((st) => Object.keys(st?.lines || {}).length > 0);
async function planClothingRecord({ db, pid, product, shop, central: centralRaw, sneaker = false, budget = null }) {
  const open = sneaker ? NO_OPEN : await openRequestsOf(db, pid);
  const central = capToBudget(lessOpenFromCentral(centralRaw, open.fromCentral), budget);
  const engine = require("./refill-engine.cjs");
  const { loadNetwork } = require("./network-load.cjs");
  const [config, network] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db)]);
  const side = SIDE_OF[shop];
  // What the place already holds counts against its policy (S69: a restock of
  // a product the shops already stock; a new product holds nothing anywhere).
  // Each place's own explicit /stock_targets row reaches the plan (CodeRabbit, S68).
  const [shopRow, sideRow, tShop, tSide] = await Promise.all([val(db, `stock/${shop}/${pid}`), val(db, `stock/${side}/${pid}`), val(db, `stock_targets/${shop}/${pid}`), val(db, `stock_targets/${side}/${pid}`)]);
  const shopPolicy = clothingWants({ engine, config, network, product, pid, loc: shop, centralRow: central, targetRow: tShop });
  const wantsShop = lessOnHand(shopPolicy, withOpen(shopRow, open.to[shop]));
  const wantsSide = lessOnHand(clothingWants({ engine, config, network, product, pid, loc: side, centralRow: central, targetRow: tSide }), withOpen(sideRow, open.to[side]));
  const altKey = sneaker ? `${ALTERNATE}/sneakerShops/${brandKeyOf(product?.brand) || "_none"}` : `${ALTERNATE}/clothing/${clothingPatternKey(product) || "_none"}`;
  let first = "a";
  await db.ref(altKey).transaction((cur) => { first = cur === "b" ? "b" : "a"; return first === "a" ? "b" : "a"; });
  const plan = planClothing({ product, shop, side, wantsShop, wantsSide, free: freeAtCentral(central), first, sneaker });
  // Step 3 (S68): Hub 2 takes what is left after steps 1 and 2, on the spot.
  const plannedOut = {};
  for (const l of [...plan[shop], ...plan[side]]) plannedOut[l.key] = (plannedOut[l.key] || 0) + num(l.qty);
  let leg = { hub: null, none: "not_planned" };
  // S70: a sneaker's hub leg is staff's choice (Hub 1 / Hub 2) after the shop
  // steps, then Hub 3 — planned by chooseSneakerHub, never here.
  if (!sneaker) try { leg = await planHubLeg({ db, pid, product, shop, central, plannedOut, config, network, shopPolicy, open }); } catch (e) { console.warn("intake hub leg plan failed", pid, e?.message); }
  const steps = {
    s1: { loc: shop, title: `Take to ${locName(shop)} now`, lines: linesMap(plan[shop]) },
    s2: { loc: side, title: `Take to ${locName(side)} now`, lines: linesMap(plan[side]) },
  };
  if (!sneaker && leg.lines && leg.lines.length) steps.s3 = { loc: leg.hub, title: `Take to ${locName(leg.hub)} now`, lines: linesMap(leg.lines) };
  // The chosen shop has no number for this category (Junid 15 Dec: Trophy has
  // no perfume policy): never fail silently — the pop-up says so plainly.
  // Every place already full (it holds its number or has it on an open
  // request), or Central has nothing free: said plainly, never a silent close
  // (Junid 15 Dec 14:15) — and distinct from "no number set".
  const notice = sneaker ? null
    : !Object.keys(shopPolicy).length ? noPolicyNotice({ product, shop, steps })
    : stepsHaveLines(steps) ? null
    : sumOf(freeAtCentral(central)) <= 0 ? NOTHING_FREE_NOTICE : FULL_NOTICE;
  return {
    shop, side, mode: plan.mode, firstSide: first, steps, ...(notice ? { notice } : {}),
    ...(sneaker ? {} : { hubLeg: { planned: true, hub: leg.hub || null, ...(leg.none ? { none: leg.none } : {}) } }),
  };
}

const FULL_NOTICE = "Every place is already full: each one holds its number or has it on an open request. Nothing to move — the stock stays at Central.";
const NOTHING_FREE_NOTICE = "Nothing free at Central: what it holds is already on open requests or was not just received. Nothing to move.";
const categoryWord = (product) => String(product?.categoryKey || product?.subcategory || product?.category || "this item").replace(/-/g, " ");
function noPolicyNotice({ product, shop, steps }) {
  const shopName = locName(shop);
  const anywhere = stepsHaveLines(steps);
  return `${shopName} has no ${categoryWord(product)} number set — nothing goes to ${shopName}.` + (anywhere ? "" : " No other place has a number either: it all stays at Central.") + " Junid decides the number.";
}

async function decideClothing({ db, pid, product, nowMs, central, units, extra = {} }) {
  const pk = clothingPatternKey(product);
  const [pattern, blocked] = pk ? await Promise.all([val(db, `${PATTERNS}/clothing/${pk}`), val(db, `${BLOCKED}/clothing/${pk}`)]) : [null, null];
  const d = clothingDecision({ product, pattern, blocked });
  const base = {
    pid, kind: "clothing", name: String(product.name || pid).slice(0, 200), brand: product.brand || null, categoryKey: product.categoryKey || null,
    photo: product.photoUrl || product.photo || null, at: nowMs, units,
    by: { uid: product.createdBy?.uid || null, deviceId: product.createdBy?.deviceId || null },
    ...extra,
    reason: d.reason, auto: d.auto, ...(pk ? { patternKey: pk } : {}),
  };
  if (!d.auto) {
    await createOnce(db, `${INTAKE}/${pid}`, { ...base, status: "ask" });
    return { decided: "ask", reason: d.reason };
  }
  const planned = await planClothingRecord({ db, pid, product, shop: d.shop, central, budget: base.budget || null });
  const rec = { ...base, status: "pending", hub: d.shop, ...planned };
  if (!stepsHaveLines(planned.steps)) rec.status = "nothing";
  if (!(await createOnce(db, `${INTAKE}/${pid}`, rec))) return { skipped: "already decided" };
  return { decided: rec.status, shop: d.shop, side: planned.side, mode: planned.mode };
}

/** Staff answered "Marathon or Trophy" (two taps on the pop-up). */
async function chooseClothingShop({ db, uid, isSuper = false, data, nowMs }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const shop = data?.shop;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid) || !CLOTHING_SHOPS.includes(shop)) throw new IntakeError("invalid-argument", "Which product and shop?");
  const ref = db.ref(`${INTAKE}/${pid}`);
  const claim = await ref.child("answer").transaction((cur) => {
    if (!cur) return { shop, by: uid, at: nowMs, claiming: true };
    // a claim left by an instance that died mid-plan is taken over after a minute
    return cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS ? { shop, by: uid, at: nowMs, claiming: true } : undefined;
  });
  if (!claim.committed) return { ok: true, already: true, inProgress: !!claim.snapshot.val()?.claiming };
  try {
    const rec = await val(db, `${INTAKE}/${pid}`);
    const sneaker = rec?.kind === "sneaker" && rec?.flow === DIVISION_FLOW;
    if (!rec || !(rec.kind === "clothing" || sneaker) || rec.status !== "ask") throw new IntakeError("failed-precondition", "This product is not waiting for a shop.");
    const product = await val(db, `products/${pid}`);
    if (!product || isDeactivated(product)) throw new IntakeError("failed-precondition", "This product was deactivated.");
    const central = await val(db, `stock/${CENTRAL}/${pid}`);
    const planned = await planClothingRecord({ db, pid, product, shop, central: central || {}, sneaker, budget: rec.kind === "clothing" && isObj(rec.budget) ? rec.budget : null });
    const empty = !stepsHaveLines(planned.steps);
    const division = shop === "trophy" ? "Trophy" : "Marathon";
    await ref.update({
      ...planned, status: sneaker ? "pending" : empty ? "nothing" : "pending",
      // A sneaker's hub is chosen after the shop steps (S70); clothing's "hub" stays its shop.
      ...(sneaker ? { shop } : { hub: shop }),
      answer: { shop, by: uid, at: nowMs },
      reason: rec.flow === DIVISION_FLOW ? `Staff chose ${division}` : `${rec.reason.replace(/ — staff choose$/, "")} — staff chose ${locName(shop)}`,
    });
    // The answer is history: the system learns it (Junid 22:22 §2b).
    await db.ref(`${ROOT}/answers/${sneaker ? "sneakers" : "clothing"}/${pid}`).set({ shop, by: uid, at: nowMs, patternKey: rec.patternKey || null });
    // Nothing for either shop: the hub choice comes up at once.
    return { ok: true, shop, side: planned.side, ...(planned.notice ? { notice: planned.notice } : {}) };
  } catch (e) {
    await ref.child("answer").remove().catch(() => {});
    throw e;
  }
}

/**
 * S70 (Junid, 11 Dec 2026 §3–4): after a sneaker's shop steps, staff choose
 * Hub 1 or Hub 2 (two buttons). That hub gets its policy run (less what it
 * holds) capped by what Central holds now; Hub 3 then follows automatically,
 * its policy run capped by what is left after the chosen hub. Both are steps
 * of the same pop-up, moved on the spot at each tap like every other step.
 */
const PLAN_HUB_CLAIM_MS = CLAIM_STALE_MS;
async function chooseSneakerHub({ db, uid, isSuper = false, data, nowMs }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const hub = data?.hub;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid) || !MARATHON_HUBS.includes(hub)) throw new IntakeError("invalid-argument", "Which product and hub?");
  const ref = db.ref(`${INTAKE}/${pid}`);
  const claim = await ref.child("hubChoice").transaction((cur) => {
    if (!cur) return { hub, by: uid, at: nowMs, claiming: true };
    return cur.claiming && nowMs - num(cur.at) > PLAN_HUB_CLAIM_MS ? { hub, by: uid, at: nowMs, claiming: true } : undefined;
  });
  if (!claim.committed) return { ok: true, already: true, inProgress: !!claim.snapshot.val()?.claiming };
  try {
    const rec = await val(db, `${INTAKE}/${pid}`);
    if (!rec || rec.kind !== "sneaker" || rec.flow !== DIVISION_FLOW || rec.status !== "pending") throw new IntakeError("failed-precondition", "This product is not waiting for a hub.");
    for (const id of ["s1", "s2"]) {
      const st = rec.steps?.[id];
      if (st && !stepConfirmed(rec, st)) throw new IntakeError("failed-precondition", `${locName(st.loc)} first, then the hub.`);
    }
    const product = await val(db, `products/${pid}`);
    if (!product || isDeactivated(product)) throw new IntakeError("failed-precondition", "This product was deactivated.");
    const kids = isKidsSneaker(product);
    const policies = sneakerPolicies({ product, hub, kids, ...(await loadSneakerPolicy(db, kids)) });
    const [central, hubRow, hub3Row] = await Promise.all([val(db, `stock/${CENTRAL}/${pid}`), val(db, `stock/${hub}/${pid}`), val(db, `stock/${HUB3}/${pid}`)]);
    const lines = planHubThenHub3({ product, free: freeAtCentral(central || {}), hubRun: runLessOnHand(policies.hubRun, hubRow), hub3Run: runLessOnHand(policies.hub3Run, hub3Row) });
    const upd = {
      hub, hubChoice: { hub, by: uid, at: nowMs },
      "steps/s3": { loc: hub, title: `Take to ${hubName(hub)} now`, lines: linesMap(lines.hub) },
      "steps/s4": { loc: HUB3, title: "Take to Hub 3 now", lines: linesMap(lines.hub3) },
      reason: `${rec.reason || "Staff chose"} · ${hubName(hub)}`,
    };
    // Only while the claim is still OURS (Opus review): a slow call whose claim
    // another device took over after a minute never overwrites that plan.
    const mine = (c) => !!c && c.claiming && c.by === uid && num(c.at) === nowMs;
    const seenClaim = await val(db, `${INTAKE}/${pid}/hubChoice`);
    const still = await ref.child("hubChoice").transaction((raw) => { const cur = raw === null ? seenClaim : raw; return mine(cur) ? { ...cur, writing: true } : (raw === null ? null : undefined); });
    if (!still.committed || !mine(still.snapshot.val())) return { ok: true, already: true };
    await ref.update(upd);
    await db.ref(`${ROOT}/answers/sneakers/${pid}/hub`).set(hub).catch(() => {});
    await finishIntake({ db, pid, uid, nowMs }).catch((e) => console.warn("intake close after hub failed", pid, e?.message));
    return { ok: true, hub, hubUnits: lines.hub.reduce((t, l) => t + l.qty, 0), hub3Units: lines.hub3.reduce((t, l) => t + l.qty, 0) };
  } catch (e) {
    // Take back only our own claim — never a choice another device saved.
    // Cold-null safe: the first callback may see null with the claim present.
    const ownClaim = (c) => !!c && c.claiming && c.by === uid && num(c.at) === nowMs;
    const seen = await val(db, `${INTAKE}/${pid}/hubChoice`).catch(() => null);
    await ref.child("hubChoice").transaction((raw) => { const cur = raw === null ? seen : raw; return ownClaim(cur) ? null : (raw === null ? null : undefined); }).catch(() => {});
    throw e;
  }
}
/** PURE. Chosen hub first (policy less on hand, capped by Central), Hub 3 from what is left. */
function planHubThenHub3({ product, free, hubRun, hub3Run }) {
  const out = { hub: [], hub3: [] };
  for (const s of realSizes(product).sort((a, b) => sizeRank(a) - sizeRank(b))) {
    const key = sizeKeyOf(s);
    let left = Math.max(Math.floor(num(free?.[key])), 0);
    const wh = Math.max(Math.floor(num(hubRun?.[key])), 0), w3 = Math.max(Math.floor(num(hub3Run?.[key])), 0);
    const qh = Math.min(wh, left); left -= qh;
    const q3 = Math.min(w3, left);
    if (qh > 0) out.hub.push({ size: s, key, qty: qh, want: wh });
    if (q3 > 0) out.hub3.push({ size: s, key, qty: q3, want: w3 });
  }
  return out;
}

// ── DATABASE ENTRY POINTS ────────────────────────────────────────────────────
const val = async (db, path) => (await db.ref(path).once("value")).val();
// Create a record only if none exists (a redelivered trigger never overwrites
// one, nor the sizes already confirmed under it). Cold pass hands back `rec`;
// the server then aborts it if the node exists.
async function createOnce(db, path, rec) {
  const res = await db.ref(path).transaction((cur) => (cur ? undefined : rec));
  return res.committed;
}

/**
 * The trigger's work for ONE new product. Writes at most one record (plus the
 * alternation counter). Returns what it decided, for the log.
 */
async function decideIntake({ db, pid, product, nowMs, extra = {}, retries = 0, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const clothing = isClothingProduct(product);
  if ((!isSneaker(product) && !clothing) || isDeactivated(product)) return { skipped: "not a sneaker or clothing" };
  const createdAt = num(product?.createdBy?.at);
  if (!createdAt || nowMs - createdAt > FRESH_MS) return { skipped: "not a fresh save" };
  if ((await val(db, `${ROOT}/enabled`)) === false) return { skipped: "switched off" };
  const existing = await val(db, `${INTAKE}/${pid}`);
  if (existing) return { skipped: "already decided" };
  // Opening stock can land a moment after the product (a save that writes
  // them separately): the trigger looks again a few times before giving up.
  let central = {}, units = 0;
  for (let i = 0; i <= retries; i++) {
    // eslint-disable-next-line no-await-in-loop
    central = (await val(db, `stock/${CENTRAL}/${pid}`)) || {};
    units = Object.entries(central).filter(([k]) => k !== "_meta").reduce((t, [, c]) => t + Math.max(num(c?.qty), 0), 0);
    if (units > 0 || i === retries) break;
    // eslint-disable-next-line no-await-in-loop
    await sleep(delayMs);
  }
  if (units <= 0) return { skipped: "nothing received at Central" };
  if (clothing && (await val(db, `${ROOT}/clothingEnabled`)) === false) return { skipped: "clothing switched off" };
  if (clothing) {
    // The budget: a restock's receipts (computed by restockIntake), or a new
    // product's opening stock — never more than Central holds now.
    const raw = isObj(extra.budget) ? extra.budget : budgetOf(central);
    const budget = {};
    for (const [k, n] of Object.entries(raw)) { const q = Math.min(Math.max(Math.floor(num(n)), 0), Math.max(num(central?.[k]?.qty), 0)); if (q > 0) budget[k] = q; }
    const centralUnits = units;
    units = sumOf(budget);
    extra = { ...extra, budget, centralUnits };
    if (units <= 0) {
      await createOnce(db, `${INTAKE}/${pid}`, { pid, kind: "clothing", name: String(product.name || pid).slice(0, 200), brand: product.brand || null, at: nowMs, units: 0, ...extra, status: "nothing", auto: false, reason: "No receipt found at Central for this product — nothing new to split; the stock already at Central stays there" });
      return { decided: "nothing", reason: "no receipt" };
    }
  }
  // S70 (Junid, 11 Dec 2026): the FIRST step of every save is "Marathon or
  // Trophy?" — staff answer, no pattern or auto-guess replaces it.
  if ((await val(db, `${ROOT}/divisionAsk`)) !== false) {
    const rec = {
      pid, kind: clothing ? "clothing" : "sneaker", flow: DIVISION_FLOW, name: String(product.name || pid).slice(0, 200), brand: product.brand || null,
      ...(clothing ? { categoryKey: product.categoryKey || null, ...(clothingPatternKey(product) ? { patternKey: clothingPatternKey(product) } : {}) } : {}),
      photo: product.photoUrl || product.photo || null, at: nowMs, units,
      by: { uid: product.createdBy?.uid || null, deviceId: product.createdBy?.deviceId || null },
      ...extra, reason: "Staff choose Marathon or Trophy", auto: false, status: "ask",
    };
    if (!(await createOnce(db, `${INTAKE}/${pid}`, rec))) return { skipped: "already decided" };
    return { decided: "ask", flow: DIVISION_FLOW };
  }
  if (clothing) {
    if ((await val(db, `${ROOT}/clothingEnabled`)) === false) return { skipped: "clothing switched off" };
    return decideClothing({ db, pid, product, nowMs, central, units, extra });
  }

  const bk = brandKeyOf(product.brand);
  const [pattern, blocked] = bk ? await Promise.all([val(db, `${PATTERNS}/sneakers/${bk}`), val(db, `${BLOCKED}/sneakers/${bk}`)]) : [null, null];
  // The registry's sneaker hub for Marathon PE (Hub 1 today) — the existing
  // routing a brand with no history follows.
  let defaultHub = "hub1";
  try {
    const { loadNetwork } = require("./network-load.cjs");
    defaultHub = require("./network-registry.cjs").backStockFor(await loadNetwork(db), "marathon-pe", "sneakers", pid) || "hub1";
  } catch { defaultHub = "hub1"; }
  const d = sneakerDecision({ product, pattern, blocked, defaultHub });
  const base = {
    pid, kind: "sneaker", name: String(product.name || pid).slice(0, 200), brand: product.brand || null,
    photo: product.photoUrl || product.photo || null, at: nowMs, units,
    by: { uid: product.createdBy?.uid || null, deviceId: product.createdBy?.deviceId || null },
    ...extra,
    reason: d.reason, auto: d.auto,
  };
  if (!d.auto) {
    await createOnce(db, `${INTAKE}/${pid}`, { ...base, status: "missing" });
    return { decided: "missing", reason: d.reason };
  }
  const polSrc = await loadSneakerPolicy(db, !!d.kids);
  const policies = sneakerPolicies({ product, hub: d.hub, kids: !!d.kids, ...polSrc });
  // Alternate per brand: whose turn is it to get the whole product / odd pair?
  const altKey = `${ALTERNATE}/sneakers/${bk || "_kids"}`;
  let first = "a";
  await db.ref(altKey).transaction((cur) => { first = cur === "b" ? "b" : "a"; return first === "a" ? "b" : "a"; });
  const [hubRow, hub3Row] = await Promise.all([val(db, `stock/${d.hub}/${pid}`), val(db, `stock/${HUB3}/${pid}`)]);
  const held = { ...policies, hubRun: runLessOnHand(policies.hubRun, hubRow), hub3Run: runLessOnHand(policies.hub3Run, hub3Row) };
  const plan = planSneaker({ product, hub: d.hub, policies: held, free: freeAtCentral(central), first });
  const steps = {
    // Marathon first, then Concrete — the clothing pop-up's order. Sneakers
    // sell from the hubs (shops hold none), so each side's step IS its hub.
    s1: { loc: d.hub, title: `Marathon — take to ${hubName(d.hub)} now`, lines: linesMap(plan[d.hub]) },
    s2: { loc: HUB3, title: "Concrete — take to Hub 3 now", lines: linesMap(plan[HUB3]) },
  };
  const rec = { ...base, status: "pending", hub: d.hub, mode: plan.mode, firstSide: first, steps, ...(d.pattern ? { pattern: d.pattern } : {}) };
  if (!Object.keys(steps.s1.lines).length && !Object.keys(steps.s2.lines).length) rec.status = "nothing";
  if (!(await createOnce(db, `${INTAKE}/${pid}`, rec))) return { skipped: "already decided" };
  return { decided: rec.status, hub: d.hub, mode: plan.mode, s1: plan[d.hub].length, s2: plan[HUB3].length };
}

// ═══ S69 RESTOCK AT CENTRAL (Junid 11 Dec 12:36) ═════════════════════════════
// The pop-up ran only when a NEW product was created (the trigger above). Stock
// received at Central into an EXISTING sneaker or clothing product opened the
// old "Initial distribution / Start Distribution" wizard instead — the flow
// Junid stopped using. Now the receiving phone calls this right after the
// receive lands: the same decision, plan, pop-up and move-on-Confirm as a new
// product. An earlier, finished record of the product is archived first (its
// History row stays), and the new record is round N+1 so its moves carry their
// own movement ids. A record still waiting (pending / ask) is left alone — the
// pop-up already shows it. A product saved in the last 15 minutes is the
// trigger's (no double record).
const ARCHIVE = `${ROOT}/intakeArchive`;
const RESTOCKS = `${ROOT}/intakeRestocks`;
const RESTOCK_TTL_MS = 6 * 3600e3;
const ROUNDS = `${ROOT}/intakeRound`;
const STALE_WAIT_MS = 2 * 3600e3;
async function restockIntake({ db, uid, isSuper = false, data, nowMs }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const deviceId = typeof data?.deviceId === "string" && /^[-A-Za-z0-9_]{6,64}$/.test(data.deviceId) ? data.deviceId : null;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid)) throw new IntakeError("invalid-argument", "Which product?");
  const product = await val(db, `products/${pid}`);
  if (!product) throw new IntakeError("not-found", "Product not found.");
  if ((!isSneaker(product) && !isClothingProduct(product)) || isDeactivated(product)) return { skipped: "not a sneaker or clothing" };
  const existing = await val(db, `${INTAKE}/${pid}`);
  // A fresh save is the trigger's — until the trigger has made its record. A
  // receive minutes after the save (the Diesel tee 11 Dec, the Calvin Klein
  // watch 12 Dec) then joins the save's open question, or, once that was
  // answered, is asked about afresh: only what arrived after it (Junid 15 Dec).
  if (nowMs - num(product?.createdBy?.at) <= FRESH_MS && !existing) return { skipped: "new product — the save trigger handles it" };
  // A record still being worked is left alone. One staff left ("leave it"),
  // or untouched for 2 hours, no longer shows anyone anything: it is archived
  // and the stock still at Central is planned afresh (on-hand counted).
  const waiting = existing && (existing.status === "pending" || existing.status === "ask");
  if (waiting && !existing.left && nowMs - Math.max(num(existing.at), num(existing.restock?.at)) < STALE_WAIT_MS) {
    // A second receive while the question is still unanswered: what it added
    // joins the same question (one pop-up, never two for the same stock).
    // Once answered, the next receive asks afresh for what arrived after it.
    if (existing.status === "ask" && existing.kind === "clothing" && existing.budget) {
      const counted = countedOf(existing);
      const got = await receiptsAtCentral({ db, pid, sinceMs: num(existing.at) - RECEIPT_CLOCK_SLACK_MS, nowMs, counted });
      const more = got.by;
      if (got.ids.length && sumOf(more) > 0) {
        const r = await db.ref(`${INTAKE}/${pid}`).transaction((raw) => {
          const cur = raw === null ? existing : raw;
          if (!cur || cur.status !== "ask" || num(cur.at) !== num(existing.at) || countedOf(cur).length !== counted.length) return undefined;
          const b = { ...(cur.budget || {}) };
          for (const [k, q] of Object.entries(more)) b[k] = num(b[k]) + num(q);
          return { ...cur, budget: b, budgetIds: [...counted, ...got.ids], units: sumOf(b) };
        });
        if (r.committed) return { skipped: "already waiting — the new receipt joined it", status: "ask", added: more };
      }
    }
    // Already answered and being carried: this receipt is asked about once
    // that question is finished (the 30-minute check follows it up).
    if (existing.kind === "clothing") await db.ref(`${FOLLOWUP}/${pid}`).set({ at: nowMs, deviceId: deviceId || existing.by?.deviceId || null, after: num(existing.at) });
    return { skipped: "already waiting", status: existing.status, ...(existing.kind === "clothing" ? { followUp: true } : {}) };
  }
  // The round only ever goes UP (a counter per product, never the live record),
  // so a restock's movement ids can never repeat an earlier round's.
  let round = 1;
  await db.ref(`${ROUNDS}/${pid}`).transaction((cur) => { round = Math.max(num(cur), num(existing?.round)) + 1; return round; });
  if (existing) {
    // Archive, then clear — only while the record is still the one we read.
    await db.ref(`${ARCHIVE}/${pid}/${num(existing.at) || nowMs}`).set(existing);
    const cleared = await db.ref(`${INTAKE}/${pid}`).transaction((raw) => {
      const cur = raw === null ? existing : raw;
      return cur && num(cur.at) === num(existing.at) && cur.status === existing.status ? null : undefined;
    });
    if (!cleared.committed) return { skipped: "changed meanwhile" };
  }
  const view = { ...product, createdBy: { uid, deviceId, at: nowMs } };
  // What was just received at Central — the only stock this pop-up splits
  // (Junid 13 Dec 15:56). Receipts already split by the earlier record are not
  // counted again: the window starts after it.
  // The previous record budgeted the receipts made BEFORE it was created; a
  // receipt after that (even while it was still open) is new. A "nothing"
  // record that found no receipt budgeted nothing, so it sets no bound — a
  // receipt that landed just after it is still found (the 2-hour cap bounds it).
  // A record remembers the receipt movements it counted (budgetIds); the next
  // window starts a clock-slack before that record and skips those ids — a
  // retried call never counts a receipt twice, a real second receive seconds
  // later is never missed.
  // Receipts the previous record counted (its movement ids) are never counted
  // again; an older record without ids bounds the window by its time.
  const prevIds = countedOf(existing);
  const since = !existing || (existing.status === "nothing" && !(num(existing.units) > 0)) ? 0 : prevIds.length ? num(existing.at) - RECEIPT_CLOCK_SLACK_MS : num(existing.at);
  const got = isClothingProduct(product) ? await receiptsAtCentral({ db, pid, sinceMs: since, nowMs, counted: prevIds }) : null;
  const budget = got ? got.by : null;
  // round + restock ride IN the record's create, so no tap can see it without them.
  const out = await decideIntake({ db, pid, product: view, nowMs, extra: { round, restock: { at: nowMs, by: uid, round }, ...(budget ? { budget, budgetIds: [...new Set([...prevIds, ...got.ids])].slice(-200) } : {}) } });
  // The pop-up watches only the newest records by product id; an older
  // product's restock is listed here (pruned after 6 hours) so it shows too.
  if (out && !out.skipped) {
    const list = (await val(db, RESTOCKS)) || {};
    const upd = { [pid]: { at: nowMs, deviceId: deviceId || null } };
    for (const [k, v] of Object.entries(list)) if (nowMs - num(v?.at) > RESTOCK_TTL_MS) upd[k] = null;
    await db.ref(RESTOCKS).update(upd);
  }
  return { ...(out || {}), round };
}

// ── RAISE THE POP-UP AGAIN FOR A PRODUCT IT SKIPPED (Junid, 15 Dec 2026 12:42) ──
// A product whose question was never asked (a perfume before the fix) gets a
// fresh pop-up on the phone that loaded it, planned from what Central holds
// NOW. It only asks: stock moves when staff tap. Skipped — nothing raised —
// when the product already reached a shop, has an open request, has nothing
// at Central, is already waiting, or is one of the 23 belts raised on 14 Dec.
// The record is registered under RERAISE so the sweep below keeps it showing
// until staff answer it (the phone's restock list drops entries after 6 h).
const RERAISE = `${ROOT}/reraise`;
const FOLLOWUP = `${ROOT}/intakeFollowUp`;   // receipts that landed while a question was being carried
const RERAISE_REFRESH_MS = 4 * 3600e3;            // well inside the phone's 6 h window
const RERAISE_MAX_PER_PHONE = 15;                   // the phone watches its 20 newest restock entries
const BELTS_REPAIR_BY = "system:s66-belts";
const reachedShop = async (db, pid) => {
  for (const loc of SHOP_LOCS) {
    // eslint-disable-next-line no-await-in-loop
    const row = await val(db, `stock/${loc}/${pid}`);
    if (Object.entries(row || {}).some(([k, c]) => k !== "_meta" && num(c?.qty) > 0)) return loc;
  }
  return null;
};
const openRequestFor = async (db, pid) => {
  const all = (await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value")).val() || {};
  return Object.keys(all).find((id) => all[id]?.status === "open") || null;
};
// RECEIVE (Junid 15 Dec 14:15): an existing product received at Central is
// normally in the shops already and may have open requests — that is no
// reason to skip it. It is asked about unless EVERY place is full: holds its
// number or has it on an open request (the same netting the plan uses).
const SHORT_CHECK_LOCS = Object.freeze(["marathon-pe", "concrete", "trophy", "marathon-pine", HUB2_OWN]);
async function everyPlaceFull({ db, pid, product }) {
  const engine = require("./refill-engine.cjs");
  const { loadNetwork } = require("./network-load.cjs");
  const [config, network, central, open] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db), val(db, `stock/${CENTRAL}/${pid}`), openRequestsOf(db, pid)]);
  const peWants = clothingWants({ engine, config, network, product, pid, loc: "marathon-pe", centralRow: central || {}, targetRow: await val(db, `stock_targets/marathon-pe/${pid}`) });
  for (const loc of SHORT_CHECK_LOCS) {
    // eslint-disable-next-line no-await-in-loop
    let wants = clothingWants({ engine, config, network, product, pid, loc, centralRow: central || {}, targetRow: await val(db, `stock_targets/${loc}/${pid}`) });
    if (loc === HUB2_OWN) wants = hubOwnWants(wants, peWants);
    // eslint-disable-next-line no-await-in-loop
    const short = lessOnHand(wants, withOpen((await val(db, `stock/${loc}/${pid}`)) || {}, open.to[loc]));
    if (Object.values(short).some((w) => num(w.want) > 0)) return false;
  }
  return true;
}
/** Why this product must NOT be asked again right now, or null. */
async function reraiseBlock({ db, pid, rec, mode = "new" }) {
  if (rec?.repair?.by === BELTS_REPAIR_BY) return "belt already raised (14 Dec)";
  if (mode === "receive") {
    const product = await val(db, `products/${pid}`);
    const clothing = !!product && isClothingProduct(product);
    const open = clothing ? await openRequestsOf(db, pid) : NO_OPEN;
    const free = freeAtCentral(lessOpenFromCentral((await val(db, `stock/${CENTRAL}/${pid}`)) || {}, open.fromCentral));
    if (!(sumOf(free) > 0)) return "nothing at Central";
    if (clothing && await everyPlaceFull({ db, pid, product })) return "every place is full or covered by open requests";
    return null;
  }
  const shop = await reachedShop(db, pid);
  if (shop) return `already at ${locName(shop)}`;
  const req = await openRequestFor(db, pid);
  if (req) return "has an open request";
  const free = freeAtCentral((await val(db, `stock/${CENTRAL}/${pid}`)) || {});
  if (!(sumOf(free) > 0)) return "nothing at Central";
  return null;
}
// `sinceMs`: when the stock that was never asked about arrived. A record made
// at or after it means the question WAS asked (answered, closed or undone):
// never brought back. A record staff left ("leave it") is never brought back.
async function reraiseIntake({ db, pid, deviceId, sinceMs = 0, uid = "system:s66-reraise", nowMs, why = "never asked", mode = "new" }) {
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid)) return { skipped: "bad id" };
  if (!(typeof deviceId === "string" && /^[-A-Za-z0-9_]{6,64}$/.test(deviceId))) return { skipped: "loading phone unknown" };
  const product = await val(db, `products/${pid}`);
  if (!product || isDeactivated(product) || (!isSneaker(product) && !isClothingProduct(product))) return { skipped: "not distributed by the pop-up" };
  const existing = await val(db, `${INTAKE}/${pid}`);
  if (existing && (existing.status === "pending" || existing.status === "ask") && !existing.left) return { skipped: "already waiting" };
  if (existing?.repair?.by === BELTS_REPAIR_BY) return { skipped: "belt already raised (14 Dec)" };
  if (existing?.left) return { skipped: "staff left it" };
  if (existing && !(num(existing.at) < num(sinceMs))) return { skipped: "already asked" };
  const waitingHere = Object.values((await val(db, RERAISE)) || {}).filter((e) => e?.deviceId === deviceId).length;
  if (waitingHere >= RERAISE_MAX_PER_PHONE) return { skipped: `that phone already has ${RERAISE_MAX_PER_PHONE} waiting` };
  const block = await reraiseBlock({ db, pid, rec: existing, mode });
  if (block) return { skipped: block };
  // A receive splits only what that receive brought in, never more than
  // Central holds now (Junid 13 Dec 15:56 / 15 Dec 14:15).
  let received = null;
  if (mode === "receive" && isClothingProduct(product)) {
    // the receive at sinceMs (its movements, within 10 minutes of it)
    received = await receivedAtCentral({ db, pid, sinceMs: Math.max(num(sinceMs) - 1, 0), nowMs: num(sinceMs) + 10 * 60e3 });
    if (!received || !(sumOf(received) > 0)) return { skipped: "no receipt found" };
  }
  let round = 1;
  await db.ref(`${ROUNDS}/${pid}`).transaction((cur) => { round = Math.max(num(cur), num(existing?.round)) + 1; return round; });
  if (existing) {
    await db.ref(`${ARCHIVE}/${pid}/${num(existing.at) || nowMs}`).set(existing);
    const cleared = await db.ref(`${INTAKE}/${pid}`).transaction((raw) => {
      const cur = raw === null ? existing : raw;
      return cur && num(cur.at) === num(existing.at) && cur.status === existing.status ? null : undefined;
    });
    if (!cleared.committed) return { skipped: "changed meanwhile" };
  }
  const central = (await val(db, `stock/${CENTRAL}/${pid}`)) || {};
  const view = { ...product, createdBy: { uid: product.createdBy?.uid || null, deviceId, at: nowMs } };
  const budget = received ? capToBudget(central, received) : budgetOf(central);
  const out = await decideIntake({ db, pid, product: view, nowMs, extra: { round, reraise: { at: nowMs, by: uid, why, mode }, ...(isClothingProduct(product) ? { budget: received ? budgetOf(budget) : budget } : {}) } });
  if (!out || out.skipped) return { skipped: out?.skipped || "not decided", round };
  await db.ref().update({
    [`${RESTOCKS}/${pid}`]: { at: nowMs, deviceId },
    [`${RERAISE}/${pid}`]: { at: nowMs, refreshedAt: nowMs, round, deviceId, why, mode },
  });
  return { ...out, round };
}
/** A receipt that landed while its product's question was being carried is
 *  asked about once that question is finished — through the receive path,
 *  which counts only receipts after the finished record. Dropped after 2 h. */
async function followUpSweep({ db, nowMs }) {
  const list = (await val(db, FOLLOWUP)) || {};
  const out = { asked: 0, waiting: 0, dropped: 0 };
  for (const [pid, f] of Object.entries(list)) {
    // eslint-disable-next-line no-await-in-loop
    const rec = await val(db, `${INTAKE}/${pid}`);
    const busy = rec && (rec.status === "pending" || rec.status === "ask") && !rec.left && nowMs - Math.max(num(rec.at), num(rec.restock?.at)) < STALE_WAIT_MS;
    if (busy && nowMs - num(f?.at) < RECEIPT_WINDOW_MS) { out.waiting++; continue; }
    if (!busy) {
      // eslint-disable-next-line no-await-in-loop
      const r = await restockIntake({ db, uid: "system:s66-followup", isSuper: true, data: { pid, deviceId: f?.deviceId || null }, nowMs }).catch((e) => ({ skipped: String(e?.message || e) }));
      if (!r.skipped) out.asked++;
    } else out.dropped++;
    // eslint-disable-next-line no-await-in-loop
    await db.ref(`${FOLLOWUP}/${pid}`).remove();
  }
  return out;
}
/** Every 30 min: keep each re-raised pop-up showing until it is answered; stop
 *  by itself once staff answer, skip ("leave it") or undo it, once Central has
 *  none left, or once the product reached a shop or has an open request. */
async function reraiseSweep({ db, nowMs }) {
  const list = (await val(db, RERAISE)) || {};
  const out = { kept: 0, refreshed: 0, stopped: {} };
  for (const [pid, e] of Object.entries(list)) {
    // eslint-disable-next-line no-await-in-loop
    const rec = await val(db, `${INTAKE}/${pid}`);
    const answered = !rec || num(rec.round) !== num(e?.round) || rec.left || !(rec.status === "ask" || rec.status === "pending") || !!rec.answer || Object.keys(rec.done || {}).length > 0;
    // eslint-disable-next-line no-await-in-loop
    const block = answered ? null : await reraiseBlock({ db, pid, rec, mode: e?.mode === "receive" ? "receive" : "new" });
    if (answered || block) {
      // An unanswered question with nothing left to share is closed, saying
      // why — only while it is still unanswered (a tap in between wins).
      if (!answered && rec.status === "ask") {
        // eslint-disable-next-line no-await-in-loop
        await db.ref(`${INTAKE}/${pid}`).transaction((raw) => {
          const cur = raw === null ? rec : raw;
          if (!cur || cur.status !== "ask" || cur.answer || cur.left || num(cur.round) !== num(e?.round)) return undefined;
          return { ...cur, status: "nothing", reason: `Not asked again — ${block}` };
        });
      }
      // eslint-disable-next-line no-await-in-loop
      await db.ref(`${RERAISE}/${pid}`).remove();
      out.stopped[pid] = answered ? "answered or closed" : block;
      continue;
    }
    out.kept++;
    if (nowMs - num(e?.refreshedAt) >= RERAISE_REFRESH_MS) {
      // eslint-disable-next-line no-await-in-loop
      await db.ref().update({ [`${RESTOCKS}/${pid}`]: { at: nowMs, deviceId: e.deviceId || null }, [`${RERAISE}/${pid}/refreshedAt`]: nowMs });
      out.refreshed++;
    }
  }
  return out;
}

const STEP_IDS = Object.freeze(["s1", "s2", "s3", "s4"]);
class IntakeError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

async function assertMayConfirm(db, uid, isSuper) {
  if (!uid) throw new IntakeError("unauthenticated", "Sign in first.");
  const user = await val(db, `users/${uid}`);
  if (!user && !isSuper) throw new IntakeError("permission-denied", "Your staff record was not found.");
  // The people who Save products (product_admin) or move stock (stockRole).
  const perms = Array.isArray(user?.permissions) ? user.permissions : [];
  if (!isSuper && !user?.stockRole && !perms.includes("product_admin")) throw new IntakeError("permission-denied", "You need product or stock access to confirm a refill.");
  return user;
}

/**
 * One staff tap: ONE size of one step is taken there now — moved Central →
 * the step's place on the spot (S68). Idempotent per (pid, loc, size): the
 * claim at done/{loc}/{key} is taken first and the movement id is fixed, so a
 * double tap moves once.
 */
async function confirmIntakeSize({ db, uid, isSuper = false, data, nowMs }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const key = typeof data?.key === "string" ? data.key : "";
  const stepId = STEP_IDS.includes(data?.step) ? data.step : null;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid) || !key || key.length > 40 || ILLEGAL_ONE.test(key) || !stepId) throw new IntakeError("invalid-argument", "Which product and size?");
  const rec = await val(db, `${INTAKE}/${pid}`);
  if (!rec || (rec.kind !== "sneaker" && rec.kind !== "clothing") || rec.status !== "pending") throw new IntakeError("failed-precondition", "This product is not waiting for a refill.");
  const clothing = rec.kind === "clothing";
  const step = rec.steps?.[stepId];
  const line = step?.lines?.[key];
  if (!line) throw new IntakeError("failed-precondition", "That size is not on the refill.");
  const loc = step.loc;
  // In order: every earlier step's sizes first (Marathon, then Concrete, then Hub 2).
  const doneOk = (d) => !!d && !d.claiming;
  for (const prev of STEP_IDS.slice(0, STEP_IDS.indexOf(stepId))) {
    const st = rec.steps?.[prev];
    if (st && Object.keys(st.lines || {}).some((k) => !doneOk(rec.done?.[st.loc]?.[k]))) throw new IntakeError("failed-precondition", `${locName(st.loc)} first, then ${locName(loc)}.`);
  }
  const product = await val(db, `products/${pid}`);
  if (!product || isDeactivated(product)) throw new IntakeError("failed-precondition", "This product was deactivated — nothing is raised for it.");

  // Claim the size (a double tap, or two devices, raise it once). A claim left
  // by an instance that died mid-flight is taken over after a minute, so a
  // phone is never stuck behind a size nobody can confirm.
  const claimRef = db.ref(`${INTAKE}/${pid}/done/${loc}/${key}`);
  // S69 (Opus review): the claim carries the PLANNED qty once it is known, so
  // a tap that died between the writer's Central leg and its destination leg
  // resumes with the same qty — never re-judged against Central's already
  // reduced count (which would lose the units in between).
  let priorPlan = null;
  const claim = await claimRef.transaction((cur) => {
    if (!cur) { priorPlan = null; return { claiming: true, at: nowMs, by: uid }; }
    if (cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS) {
      priorPlan = isObj(cur.plan) ? cur.plan : null;
      return { claiming: true, at: nowMs, by: uid, ...(priorPlan ? { plan: priorPlan } : {}) };
    }
    return undefined;
  });
  if (!claim.committed) {
    // Already confirmed (or mid-flight): finish any batch / close a failed
    // earlier attempt left undone, so a repeat tap is the way to resume.
    if (!claim.snapshot.val()?.claiming) await finishIntake({ db, pid, uid, nowMs }).catch((e) => console.warn("intake resume failed", pid, e?.message));
    return { ok: true, already: true };
  }

  let updates, qty = 0, movementId = null, none = null;
  try {
    const central = await val(db, `stock/${CENTRAL}/${pid}`);
    const open = rec.kind === "clothing" ? await openRequestsOf(db, pid) : NO_OPEN;
    let want = 0, pineCap = Infinity;
    // A shop step (clothing, or a division-flow sneaker's shop) is judged on
    // the engine's own target there; a sneaker hub step on its policy run.
    if (clothing || SHOP_LOCS.includes(loc)) {
      const engine = require("./refill-engine.cjs");
      const { loadNetwork } = require("./network-load.cjs");
      const [config, network] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db)]);
      const wants = clothingWants({ engine, config, network, product, pid, loc, centralRow: central || {}, targetRow: await val(db, `stock_targets/${loc}/${pid}`) });
      // A clothing record's hub step (Hub 2) is held to Hub 2's OWN policy here
      // too, so a pop-up planned before 13 Dec never sends the combined number.
      const hubStep = clothing && rec.kind === "clothing" && loc === HUB2_OWN && CLOTHING_SHOPS.includes(rec.shop);
      const shopPolicy = hubStep ? clothingWants({ engine, config, network, product, pid, loc: rec.shop, centralRow: central || {}, targetRow: await val(db, `stock_targets/${rec.shop}/${pid}`) }) : null;
      want = num((hubStep ? hubOwnWants(wants, shopPolicy) : wants)[key]?.want);
      // PINE'S NUMBER COMES FROM THE SAME SHARED COUNT (Junid 15 Dec 11:52): on
      // a Trophy record Pine's tap is judged again, Trophy first — the pool is
      // what Trophy took of this size on this record plus what is still free
      // here, and Pine gets only its turn of it. A pop-up planned before the
      // rule (even split, a lone piece to Pine) is held to it the same way;
      // Trophy's share never moves to Pine, whether Trophy's step moved it,
      // was skipped or held its policy already — it stays at Central.
      if (clothing && rec.kind === "clothing" && rec.shop === TROPHY_FIRST_SHOP && loc === TROPHY_FIRST_SIDE) {
        const tWants = clothingWants({ engine, config, network, product, pid, loc: TROPHY_FIRST_SHOP, centralRow: central || {}, targetRow: await val(db, `stock_targets/${TROPHY_FIRST_SHOP}/${pid}`) });
        const tDone = rec.done?.[TROPHY_FIRST_SHOP]?.[key];
        const tTook = Math.max(num(tDone?.qty), tDone?.claiming ? num(tDone?.plan?.qty) : 0);
        const tHeldBefore = Math.max(num(await val(db, `stock/${TROPHY_FIRST_SHOP}/${pid}/${key}/qty`)), 0) + num(open.to[TROPHY_FIRST_SHOP]?.[key]) - tTook;
        const pHeld = Math.max(num(await val(db, `stock/${loc}/${pid}/${key}/qty`)), 0) + num(open.to[loc]?.[key]);
        const pool = tTook + Math.min(Math.max(num(freeAtCentral(central)[key]) - num(open.fromCentral[key]), 0), budgetLeft(rec, key, loc));
        pineCap = trophyFirstSize(pool, Math.max(num(tWants[key]?.want) - Math.max(tHeldBefore, 0), 0), Math.max(want - pHeld, 0)).pine;
      }
    } else {
      const kids = isKidsSneaker(product);
      const pol = sneakerPolicies({ product, hub: rec.hub, kids, ...(await loadSneakerPolicy(db, kids)) });
      want = num((loc === HUB3 ? pol.hub3Run : pol.hubRun)[key]);
    }
    // Never more than is left of what this intake added (Junid 13 Dec 15:56),
    // nor more than Central holds less its open requests (Junid 15 Dec 14:15).
    const free = Math.min(Math.max(num(freeAtCentral(central)[key]) - num(open.fromCentral[key]), 0), budgetLeft(rec, key, loc));
    // What the destination already holds of this size, and what is already on
    // an open request to it, counts against its policy (never sent twice).
    const onHand = Math.max(num((await val(db, `stock/${loc}/${pid}/${key}/qty`))), 0) + num(open.to[loc]?.[key]);
    // A move of this very size that already landed (a tap whose bookkeeping
    // failed) is what moved — never re-judged against the new on-hand.
    const mvId = intakeMovementId(pid, loc, key, rec.round);
    const landed = await val(db, `stock_movements/${mvId}`);
    // A half-applied move of this id (Central's cell carries its stamp) resumes
    // with the qty planned for it.
    const centralCell = central?.[key];
    const halfApplied = !landed && priorPlan && num(priorPlan.qty) > 0 && !!centralCell && (centralCell.relMv === mvId || centralCell.lastRelMv === mvId);
    qty = landed ? num(landed.qty) : halfApplied ? num(priorPlan.qty) : Math.max(Math.min(num(line.qty), want - onHand, free, pineCap), 0);
    const nowIso = new Date(nowMs).toISOString();
    updates = {};
    if (qty > 0 && !landed) await claimRef.update({ plan: { qty } });
    if (qty > 0) {
      const res = await moveNow(db, { pid, size: line.size, key, qty, loc, uid, nowIso, round: rec.round });
      if (res.ok) { movementId = res.movementId; qty = res.qty; } else { none = res.reason === "insufficient_stock" ? "nothing free at Central" : `not moved (${res.reason})`; qty = 0; }
    } else {
      none = free <= 0 ? "nothing free at Central" : pineCap <= 0 && want - onHand > 0 ? "kept for Trophy (Trophy first)" : "already holds its policy or has it on an open request";
    }
    if (qty > 0 && !clothing && loc === HUB3) {
      // Hub 3's seat, as the Missing Sneakers Solve's division leg writes it
      // (seatDivisionSolve): the product belongs to Hub 3's division, so the
      // sizes moved here are refilled after they sell. No qty-0 seeds for the
      // sizes NOT sent (S68, Sonnet review): an empty seed reads as "placed,
      // 0 on hand" and the scan would raise a Source request for a product
      // that was just added — exactly what Junid ruled out.
      const seat = await val(db, `${SEATS}/${HUB3}/${pid}`);
      if (!seat) updates[`${SEATS}/${HUB3}/${pid}`] = { via: "solve", at: nowIso, by: uid, solveId: `in_${pid}` };
    }
    updates[`${INTAKE}/${pid}/done/${loc}/${key}`] = { qty, at: nowMs, by: uid, ...(movementId ? { movementId } : {}), ...(none ? { none } : {}) };
    await db.ref().update(updates);
  } catch (e) {
    // Let the tap be retried at once (the move id makes a retry safe). A claim
    // that already carries its plan is kept, marked stale, so the retry
    // resumes with the planned qty (S69).
    const cur = await val(db, `${INTAKE}/${pid}/done/${loc}/${key}`).catch(() => null);
    if (cur?.claiming && isObj(cur.plan)) await claimRef.update({ at: 0 }).catch(() => {});
    else await claimRef.remove().catch(() => {});
    throw e;
  }
  // Written. Finished? Close the record and write the History row — a failure
  // here never takes back the claim of a size that was raised.
  try {
    await finishIntake({ db, pid, uid, nowMs });
  } catch (e) { console.warn("intake close/history failed", pid, e?.message); }
  return { ok: true, qty, movementId, ...(none ? { none } : {}) };
}

/**
 * S131 (Junid 21 Dec 2026): staff cancel ONE location's step of the pop-up
 * (the X + "Are you sure?"). Nothing is raised or pulled for it: since S68 a
 * size only moves on its own tap, so every size of the step not yet taken is
 * simply answered "cancelled, 0" — the same shape as a size with nothing to
 * send — and the stock stays at Central. A size already taken stays taken
 * (never pretended otherwise). It is NOT a hub reject: no request, no reject
 * row, nothing the 3-rejects rule counts. Who/when is kept at cancelled/{loc}.
 * Idempotent: a repeat finds every size answered and changes nothing.
 */
async function cancelIntakeStep({ db, uid, isSuper = false, data, nowMs }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const stepId = STEP_IDS.includes(data?.step) ? data.step : null;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid) || !stepId) throw new IntakeError("invalid-argument", "Which product and location?");
  const rec = await val(db, `${INTAKE}/${pid}`);
  if (!rec || (rec.kind !== "sneaker" && rec.kind !== "clothing") || rec.status !== "pending") throw new IntakeError("failed-precondition", "This product is not waiting for a refill.");
  const step = rec.steps?.[stepId];
  if (!step || !step.loc) throw new IntakeError("failed-precondition", "That location is not on the refill.");
  const loc = step.loc;
  // Who/when first, only once (a retry never overwrites it), so a record that
  // closes on the last cancel always carries it into History.
  const user = await val(db, `users/${uid}`);
  const who = { at: nowMs, by: uid, ...(user?.name || user?.displayName ? { byName: String(user.name || user.displayName).slice(0, 60) } : {}) };
  await db.ref(`${INTAKE}/${pid}/cancelled/${loc}`).transaction((cur) => (cur ? undefined : who));
  let cancelled = 0, kept = 0;
  for (const key of Object.keys(step.lines || {})) {
    // eslint-disable-next-line no-await-in-loop
    const r = await db.ref(`${INTAKE}/${pid}/done/${loc}/${key}`).transaction((cur) => {
      if (!cur) return { qty: 0, at: nowMs, by: uid, cancelled: true, none: "cancelled by staff" };
      return undefined;   // a size being taken at this moment, or already taken, is left alone
    });
    if (r.committed) cancelled++; else kept++;
  }
  try { await finishIntake({ db, pid, uid, nowMs }); } catch (e) { console.warn("intake close after cancel failed", pid, e?.message); }
  return { ok: true, cancelled, kept };
}

// Mark any shop step now fully confirmed (or whose marker claim went stale),
// then close the record if everything is in. Safe to run again and again.
async function finishIntake({ db, pid, uid, nowMs }) {
  let after = await val(db, `${INTAKE}/${pid}`);
  for (const st of Object.values(after?.steps || {})) {
    const b = after?.batch?.[st.loc];
    const open = !b || (b.claiming && nowMs - num(b.at) > CLAIM_STALE_MS);
    if (after?.status === "pending" && stepNeedsBatch(after, st) && stepConfirmed(after, st) && open) {
      // eslint-disable-next-line no-await-in-loop
      await raiseShopBatch({ db, pid, step: st, uid, nowMs });
      // eslint-disable-next-line no-await-in-loop
      after = await val(db, `${INTAKE}/${pid}`);
    }
  }
  if (after && after.status === "pending" && intakeComplete(after)) await closeIntake(db, pid, after, nowMs);
  return {};
}

// Close a finished record: ONE writer (claims historyKey), and the History
// row and status "done" land in the same write — never done without its row.
async function closeIntake(db, pid, rec, nowMs) {
  if (rec.historyKey) return false;
  const key = historyKeyFor(nowMs);
  // One closer; a closer that died mid-way is taken over after a minute.
  const won = await db.ref(`${INTAKE}/${pid}/closing`).transaction((cur) => {
    if (!cur) return { at: nowMs, key };
    return nowMs - num(cur.at) > CLAIM_STALE_MS ? { at: nowMs, key } : undefined;
  });
  if (!won.committed) return false;
  try {
    await db.ref().update({ [`${SOLVED_ROOT}/${key}`]: historyRow(pid, rec, nowMs), [`${INTAKE}/${pid}/historyKey`]: key, [`${INTAKE}/${pid}/status`]: "done", [`${INTAKE}/${pid}/doneAt`]: nowMs });
  } catch (e) {
    await db.ref(`${INTAKE}/${pid}/closing`).remove().catch(() => {});   // let the next tap close it
    throw e;
  }
  return true;
}
function historyKeyFor(nowMs) {
  const tail = Array.from({ length: 6 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
  return `k${String(Math.floor(nowMs)).padStart(14, "0")}${tail}`;
}

/** One History row in the Solved tab: product, where it went, why, when. */
async function writeHistory(db, pid, rec, nowMs) {
  const key = historyKeyFor(nowMs);
  await db.ref(`${SOLVED_ROOT}/${key}`).set(historyRow(pid, rec, nowMs));
  await db.ref(`${INTAKE}/${pid}`).update({ historyKey: key });
}
function historyRow(pid, rec, nowMs) {
  const ids = [], moves = [], units = {};
  for (const [loc, bySize] of Object.entries(rec.done || {})) {
    for (const d of Object.values(bySize || {})) {
      if (d?.requestId) ids.push(d.requestId);
      if (d?.movementId) moves.push(d.movementId);
      units[loc] = (units[loc] || 0) + num(d?.qty);
    }
  }
  const where = Object.entries(units).filter(([, n]) => n > 0).map(([l, n]) => `${n} to ${locName(l)}`).join(", ") || (Object.keys(rec.cancelled || {}).length ? "nothing" : "nothing free at Central");
  const seedPaths = [];
  for (const [where2, keys] of Object.entries(rec.seeds || {})) for (const k of Object.keys(keys || {})) seedPaths.push(`stock/${where2}/${pid}/${k}`);
  const clothing = rec.kind === "clothing";
  const blockKey = clothing ? rec.patternKey : brandKeyOf(rec.brand);
  return {
    pid, name: rec.name || pid, ...(rec.photo ? { photo: String(rec.photo).slice(0, 600) } : {}),
    at: nowMs, by: rec.by?.uid || "intake", byName: "Auto-solve at intake", status: "done", division: 2,
    kind: "autosolve", autoKind: rec.kind, hub: rec.hub, reason: rec.reason || null,
    ...(blockKey ? { blockPath: `${BLOCKED}/${clothing ? "clothing" : "sneakers"}/${blockKey}` } : {}),
    // S68: what moved on the spot (stock_movements ids). Undo stops the
    // pattern; stock that was physically carried stays where it went.
    requestIds: ids, movementIds: moves, seedPaths,
    seat: !clothing && units[HUB3] > 0 ? { location: HUB3, pid, solveId: `in_${pid}` } : null,
    msg: `${rec.reason}. ${moves.length ? "Moved on the spot" : "Sent"}: ${where}.${Object.keys(rec.cancelled || {}).length ? ` Cancelled by staff: ${Object.keys(rec.cancelled).map(locName).join(", ")}.` : ""}`,
  };
}

// ── BRAND PATTERNS (settings/autosolve/patterns/sneakers/{brandKey}) ─────────
// Where each adult brand's products sit today: a product counts at a hub when
// it has units there. 100% at one hub with ≥5 products is a pattern. Built
// from the two Marathon hubs' own stock rows (paged) and, per product found
// there, a few small keyed field reads — never /products whole.
// JUNID'S MANUAL SOLVES WEIGH ABOVE WHERE STOCK SITS (22:22 §1a: "judged on
// the last 60 days, with Junid's manual solves weighted above where stock
// currently sits"). `manual` = { pid: { hub1: n, hub2: n } } — his Missing
// Sneakers Solve rows (via "missing_sneakers", never intake) of the last 60
// days. For a brand he solved in that window:
//   • all his solves to ONE hub → that hub is the brand's hub; a product of the
//     brand still sitting at the other hub (older placement) does not break it;
//   • solves to BOTH hubs → split, never certain.
// A brand he did not solve in 60 days is judged on where its stock sits.
function buildSneakerPatterns({ hubRows, products, manual = {} }) {
  const by = {};
  const pids = new Set([...Object.keys(hubRows.hub1 || {}), ...Object.keys(hubRows.hub2 || {}), ...Object.keys(manual || {})]);
  const units = (row) => Object.entries(row || {}).filter(([k]) => k !== "_meta").reduce((t, [, c]) => t + Math.max(num(c?.qty), 0), 0);
  for (const pid of pids) {
    const p = products[pid];
    if (!p || !isSneaker(p) || isDeactivated(p) || isKidsSneaker(p)) continue;
    const bk = brandKeyOf(p.brand);
    if (!bk) continue;
    const o = (by[bk] ||= { brand: String(p.brand).trim(), hub1: 0, hub2: 0, both: 0, items: [], m1: 0, m2: 0, strays: 0 });
    const u1 = units(hubRows.hub1?.[pid]), u2 = units(hubRows.hub2?.[pid]);
    // A lone stray (≤1 at one hub, 20+ at the other) is a mistake: neither its
    // stock nor a Solve that sent it there counts for that hub.
    const stray1 = strayFree(u1, u2), stray2 = strayFree(u2, u1);
    const m = manual?.[pid];
    const sm1 = num(m?.hub1) > 0 && !stray1, sm2 = num(m?.hub2) > 0 && !stray2;
    if ((u1 > 0 || num(m?.hub1) > 0) && stray1) o.strays++;
    if ((u2 > 0 || num(m?.hub2) > 0) && stray2) o.strays++;
    if (sm1) o.m1++;
    if (sm2) o.m2++;
    const at1 = u1 > 0 && !stray1, at2 = u2 > 0 && !stray2;
    o.items.push({ at1, at2, m1: sm1, m2: sm2 });
    if (!at1 && !at2) continue;
    if (at1 && at2) o.both++; else if (at1) o.hub1++; else o.hub2++;
  }
  const out = {};
  for (const [bk, o] of Object.entries(by)) {
    // Lone stray at BRAND level (§4, the Adidas case: 1 Solve to Hub 1 beside
    // 48 to Hub 2): one product or Solve on one side while the other holds 20+
    // is a mistake too, and is dropped before the brand is judged.
    // The 20+ on the other side may be Solves or products stocked there.
    const onlyAt1 = o.items.filter((it) => it.at1 && !it.at2).length, onlyAt2 = o.items.filter((it) => it.at2 && !it.at1).length;
    if (o.m1 === 1 && Math.max(o.m2, onlyAt2) >= STRAY_OTHER_MIN) { o.m1 = 0; o.strays++; for (const it of o.items) it.m1 = false; }
    else if (o.m2 === 1 && Math.max(o.m1, onlyAt1) >= STRAY_OTHER_MIN) { o.m2 = 0; o.strays++; for (const it of o.items) it.m2 = false; }
    if (!o.both && o.hub1 === 1 && o.hub2 >= STRAY_OTHER_MIN) { o.hub1 = 0; o.strays++; for (const it of o.items) if (it.at1 && !it.at2) it.at1 = false; }
    else if (!o.both && o.hub2 === 1 && o.hub1 >= STRAY_OTHER_MIN) { o.hub2 = 0; o.strays++; for (const it of o.items) if (it.at2 && !it.at1) it.at2 = false; }
    const stockOf = o.hub1 + o.hub2 + o.both;
    const base = { brand: o.brand, hub1: o.hub1, hub2: o.hub2, both: o.both, manual1: o.m1, manual2: o.m2, ...(o.strays ? { strays: o.strays } : {}), ...(FORCED_SNEAKER_HUB[bk] ? { forced: FORCED_SNEAKER_HUB[bk] } : {}) };
    if (o.m1 > 0 && o.m2 > 0) {
      // Junid himself sent this brand to both hubs: split.
      out[bk] = { ...base, hub: o.m1 >= o.m2 ? "hub1" : "hub2", n: Math.max(o.m1, o.m2), of: o.m1 + o.m2, by: "manual" };
      continue;
    }
    if (o.m1 > 0 || o.m2 > 0) {
      const hub = o.m1 > 0 ? "hub1" : "hub2";
      const own = hub === "hub1" ? "1" : "2", other = own === "1" ? "2" : "1";
      const mine = o.items.filter((it) => it[`m${own}`] || it[`at${own}`]).length;
      // Products of the brand sitting ONLY at the other hub, that he did not solve there.
      const contrary = o.items.filter((it) => !it[`m${own}`] && !it[`at${own}`] && it[`at${other}`]).length;
      const manualN = own === "1" ? o.m1 : o.m2;
      // His recent solves outweigh older placements only when they are at least
      // as many: 2 solves to Hub 2 beat 1 old pair at Hub 1; 1 solve never beats 100.
      out[bk] = contrary <= manualN
        ? { ...base, hub, n: mine, of: mine, overridden: contrary, by: "manual" }
        : { ...base, hub, n: mine, of: mine + contrary, by: "manual" };
      continue;
    }
    if (!stockOf) continue;
    const hub = o.hub1 >= o.hub2 ? "hub1" : "hub2";
    out[bk] = { ...base, hub, n: hub === "hub1" ? o.hub1 : o.hub2, of: stockOf, by: "stock" };
  }
  return out;
}
const qualifies = (pt) => !!pt && (!!pt.forced || (pt.n === pt.of && pt.of >= MIN_PATTERN));

async function readRowsPaged(db, path, pageSize = 300) {
  const out = {};
  let last = null;
  for (;;) {
    let q = db.ref(path).orderByKey();
    if (last) q = q.startAt(last);
    // eslint-disable-next-line no-await-in-loop
    const snap = await q.limitToFirst(pageSize + (last ? 1 : 0)).once("value");
    const keys = [];
    snap.forEach((c) => { keys.push(c.key); if (c.key !== last) out[c.key] = c.val(); });
    const fresh = last ? keys.slice(1) : keys;
    if (fresh.length < pageSize) break;
    last = keys[keys.length - 1];
  }
  return out;
}

const MANUAL_WINDOW_MS = 60 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;
// A Solve the seat guard refused, or one undone, is not a solve.
const NOT_A_SOLVE = /undo|seated_at_other_marathon_hub/i;
/** Junid's Missing Sneakers Solves of the last 60 days, per product and hub:
 *  { pid: { hub1: n, hub2: n } }. Read one day at a time on the live
 *  refill_requests createdAt index — never the whole node — so a solved
 *  product is found whether or not it has a hub stock row. */
async function manualSneakerSolves({ db, nowMs }) {
  const out = {};
  for (let t = nowMs - MANUAL_WINDOW_MS; t < nowMs; t += DAY_MS) {
    const a = new Date(t).toISOString(), b = new Date(Math.min(t + DAY_MS, nowMs)).toISOString();
    // eslint-disable-next-line no-await-in-loop
    const snap = await db.ref("refill_requests").orderByChild("createdAt").startAt(a).endAt(b).once("value");
    for (const r of Object.values(snap.val() || {})) {
      const cf = r && r.createdFrom;
      if (!cf || cf.via !== "missing_sneakers" || cf.intake === true || !r.productId) continue;
      if (!(String(r.createdAt) >= a && String(r.createdAt) < b)) continue;   // each day once (endAt is inclusive)
      if (!MARATHON_HUBS.includes(r.requestingLocation)) continue;
      if (r.status === "cancelled" && NOT_A_SOLVE.test(String(r.cancelReason || ""))) continue;
      (out[r.productId] ||= { hub1: 0, hub2: 0 })[r.requestingLocation]++;
    }
  }
  return out;
}

async function refreshSneakerPatterns({ db, nowMs }) {
  const hubRows = { hub1: await readRowsPaged(db, "stock/hub1"), hub2: await readRowsPaged(db, "stock/hub2") };
  const manual = await manualSneakerSolves({ db, nowMs });
  const pids = [...new Set([...Object.keys(hubRows.hub1), ...Object.keys(hubRows.hub2), ...Object.keys(manual)])];
  const products = {};
  const FIELDS = ["brand", "category", "productType", "categoryKey", "name", "sizes", "deactivated", "deactivatedAt"];
  for (let i = 0; i < pids.length; i += 50) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(pids.slice(i, i + 50).map(async (pid) => {
      const vals = await Promise.all(FIELDS.map((f) => val(db, `products/${pid}/${f}`)));
      if (vals.every((v) => v == null)) return;
      products[pid] = Object.fromEntries(FIELDS.map((f, j) => [f, vals[j]]).filter(([, v]) => v != null));
    }));
  }
  const patterns = buildSneakerPatterns({ hubRows, products, manual });
  await db.ref(`${PATTERNS}/sneakers`).set(patterns);
  await db.ref(`${PATTERNS}/meta/sneakers`).set({ at: nowMs, brands: Object.keys(patterns).length, qualifying: Object.values(patterns).filter(qualifies).length });
  return patterns;
}

// Clothing: where each brand + category is CARRIED today (a stock cell at the
// shop — carriage is what a clothing Solve leaves). 100% one shop, ≥5 products.
function buildClothingPatterns({ shopRows, products }) {
  const by = {};
  const pids = new Set([...Object.keys(shopRows["marathon-pe"] || {}), ...Object.keys(shopRows.trophy || {})]);
  const carried = (row) => !!row && typeof row === "object" && Object.keys(row).some((k) => k !== "_meta");
  const units = (row) => Object.entries(row || {}).filter(([k]) => k !== "_meta").reduce((t, [, c]) => t + Math.max(num(c?.qty), 0), 0);
  for (const pid of pids) {
    const p = products[pid];
    if (!p || !isClothingProduct(p) || isDeactivated(p)) continue;
    const pk = clothingPatternKey(p);
    if (!pk) continue;
    let m = carried(shopRows["marathon-pe"]?.[pid]), t = carried(shopRows.trophy?.[pid]);
    if (!m && !t) continue;
    const o = (by[pk] ||= { brand: String(p.brand).trim(), categoryKey: p.categoryKey, m: 0, t: 0, both: 0, strays: 0, mStocked: 0, tStocked: 0 });
    // Lone stray (§4): carried at both, ≤1 at one shop and 20+ at the other.
    if (m && t) {
      const um = units(shopRows["marathon-pe"][pid]), ut = units(shopRows.trophy[pid]);
      if (strayFree(um, ut)) { m = false; o.strays++; } else if (strayFree(ut, um)) { t = false; o.strays++; }
    }
    if (m && !t && units(shopRows["marathon-pe"][pid]) > 0) o.mStocked++;
    if (t && !m && units(shopRows.trophy[pid]) > 0) o.tStocked++;
    if (m && t) o.both++; else if (m) o.m++; else o.t++;
  }
  const out = {};
  for (const [pk, o] of Object.entries(by)) {
    // Brand level (§4): one product at one shop beside 20+ at the other.
    // The 20+ must be products actually STOCKED there — a seed or sold-out
    // cell (qty 0) is carriage, not evidence (CodeRabbit, PR #1175).
    if (!o.both && o.m === 1 && o.tStocked >= STRAY_OTHER_MIN) { o.m = 0; o.strays++; }
    else if (!o.both && o.t === 1 && o.mStocked >= STRAY_OTHER_MIN) { o.t = 0; o.strays++; }
    const of = o.m + o.t + o.both;
    const shop = o.m >= o.t ? "marathon-pe" : "trophy";
    out[pk] = { brand: o.brand, categoryKey: o.categoryKey, shop, n: shop === "marathon-pe" ? o.m : o.t, of, m: o.m, t: o.t, both: o.both, ...(o.strays ? { strays: o.strays } : {}) };
  }
  return out;
}

async function readProductFields(db, pids, fields) {
  const products = {};
  for (let i = 0; i < pids.length; i += 50) {
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(pids.slice(i, i + 50).map(async (pid) => {
      const vals = await Promise.all(fields.map((f) => val(db, `products/${pid}/${f}`)));
      if (vals.every((v) => v == null)) return;
      products[pid] = Object.fromEntries(fields.map((f, j) => [f, vals[j]]).filter(([, v]) => v != null));
    }));
  }
  return products;
}

async function refreshClothingPatterns({ db, nowMs }) {
  const shopRows = { "marathon-pe": await readRowsPaged(db, "stock/marathon-pe"), trophy: await readRowsPaged(db, "stock/trophy") };
  const pids = [...new Set([...Object.keys(shopRows["marathon-pe"]), ...Object.keys(shopRows.trophy)])];
  const products = await readProductFields(db, pids, ["brand", "category", "productType", "categoryKey", "deactivated", "deactivatedAt"]);
  const patterns = buildClothingPatterns({ shopRows, products });
  await db.ref(`${PATTERNS}/clothing`).set(patterns);
  await db.ref(`${PATTERNS}/meta/clothing`).set({ at: nowMs, patterns: Object.keys(patterns).length, qualifying: Object.values(patterns).filter((p) => p.n === p.of && p.of >= MIN_PATTERN).length });
  return patterns;
}

module.exports = {
  ROOT, INTAKE, PATTERNS, BLOCKED, ALTERNATE, MIN_PATTERN, FRESH_MS, FORCED_SNEAKER_HUB, STRAY_MAX, STRAY_OTHER_MIN,
  sizeKeyOf, brandKeyOf, isKidsSneaker, realSizes, isSneaker,
  sneakerDecision, splitTwo, sneakerPolicies, freeAtCentral, planSneaker, intakeComplete, stepsComplete, raiseShopBatch, finishIntake, hubLegLines, hubOwnWants, planHubLeg, receivedAtCentral, capToBudget, budgetLeft, restockIntake, lessOnHand, runLessOnHand, moveNow, intakeMovementId, MOVE_REASON,
  clothingWantsForTest: (a) => clothingWants(a),
  oneSizeOfPerSizePolicy, ONE_SIZE_POLICY_LOCS, reraiseIntake, reraiseSweep, reraiseBlock, RERAISE, noPolicyNotice, openRequestsOf, FULL_NOTICE, NOTHING_FREE_NOTICE, everyPlaceFull, followUpSweep, FOLLOWUP,
  decideIntake, confirmIntakeSize, cancelIntakeStep, IntakeError, writeHistory, closeIntake, loadSneakerPolicy, chooseClothingShop, chooseSneakerHub, planHubThenHub3, DIVISION_FLOW, clothingDecision, clothingPatternKey, planClothing, isClothingProduct, CLOTHING_SHOPS, SIDE_OF,
  buildSneakerPatterns, manualSneakerSolves, qualifies, refreshSneakerPatterns, buildClothingPatterns, refreshClothingPatterns,
};
