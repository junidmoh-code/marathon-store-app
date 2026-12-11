// ─── S66 AUTO-SOLVE AT INTAKE — sneakers (Junid, 10 Dec 2026 22:22 + 22:29) ──
//
// Junid asked for this himself and lifted the request-creation rule for
// exactly this change: when staff Save a new sneaker that came into Central,
// it is solved and refilled on the spot.
//
//   1. intakeAutoSolve (onValueCreated /products/{pid}) DECIDES where the shoe
//      goes and PLANS the refill — it raises nothing:
//        kids sneaker            → Hub 1, always
//        adult, brand pattern    → the one hub holding 100% of that brand's
//                                  products, at least 5 of them
//        anything else           → Missing Products for Junid, as today
//      The decision and the per-size plan are written to
//      settings/autosolve/intake/{pid} and the saving device shows the pop-up.
//   2. intakeAutoSolveConfirm (callable) raises ONE size per staff tap, in the
//      shape the Missing Sneakers Solve writes (requestSource "solve", via
//      "missing_sneakers"), so every existing guard — the source guard, the
//      Hub 1/Hub 2 seat claim — judges it exactly like Junid's own Solve. The
//      quantity is re-checked at the tap: never above policy, never above
//      what Central has free right now.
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
const INTAKE_ROWS = "refill_engine/autosolve/intakeRows";   // server-only: {requestId: {pid, loc, at}}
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
const INSTANT_REASON = "Solved at intake — goes to Source at once (Junid, 10 Dec 2026)";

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

/** Central's FREE units per cell key: shelf qty less what open requests still owe. */
function freeAtCentral(centralRow, openRequests) {
  const owed = {};
  for (const r of openRequests || []) {
    if (!r || r.status !== "open" || r.shadow) continue;
    const k = sizeKeyOf(r.size);
    owed[k] = (owed[k] || 0) + Math.max(num(r.qty) - num(r.sentQty), 0);
  }
  const out = {};
  for (const [k, c] of Object.entries(centralRow || {})) {
    if (k === "_meta") continue;
    out[k] = Math.max(Math.max(num(c?.qty), 0) - (owed[k] || 0), 0);
  }
  return out;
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
// ONE write once every size is confirmed — see raiseShopBatch.
const batchedStep = (rec, step) => rec?.kind === "clothing" && CLOTHING_SHOPS.includes(step?.loc);
const stepNeedsBatch = (rec, step) => batchedStep(rec, step) && Object.keys(step.lines || {}).some((k) => num(rec?.done?.[step.loc]?.[k]?.qty) > 0);
// Every step confirmed and every shop batch raised — the shop and the Concrete
// side are in. (Clothing's hub leg comes after this; see intakeComplete.)
function stepsComplete(rec) {
  for (const step of Object.values(rec?.steps || {})) {
    if (!stepConfirmed(rec, step)) return false;
    if (stepNeedsBatch(rec, step) && !(rec?.batch?.[step.loc]?.at && !rec.batch[step.loc].claiming)) return false;
  }
  return true;
}
const hubLegNeeded = (rec) => rec?.kind === "clothing" && CLOTHING_SHOPS.includes(rec?.hub);
const hubLegDone = (rec) => !!(rec?.hubLeg?.at && !rec.hubLeg.claiming);
function intakeComplete(rec) {
  if (!stepsComplete(rec)) return false;
  // S67: a clothing record is finished only once its hub leg (Hub 2 takes
  // what is left) has been raised or found nothing to raise.
  if (hubLegNeeded(rec) && !hubLegDone(rec)) return false;
  return true;
}

// ═══ S67 THE HUB 2 LEG AT INTAKE (Junid, 11 Dec 2026) ══════════════════════════
// "After the Marathon and Concrete distribution, whatever quantity remains must
// automatically raise a Hub 2 request up to Hub 2's engine policy for that
// product, capped by what is left: if 3 remain, send 3; if 100 remain, send
// only Hub 2's policy quantity." Junid asked for this request-creation change
// himself (S67-DISTRIB prompt).
//
// WHAT WAS WRONG: S66 left this leg to the first-batch trigger
// (lib/first-batch.cjs), which raises the shop's hub leg only once Central has
// PICKED the shop's row — so at intake no Hub 2 request appeared at all, and
// the engine's half-hourly scan raised one later on its own.
//
// NOW: the moment the shop and the Concrete side are in, Hub 2 (the shop's
// back-stock hub — hubForShop, Hub 2 for Marathon PE and Trophy) gets, size by
// size, min(Hub 2's engine target − what Hub 2 holds, what Central still has
// FREE after every open request, the engine's per-intent cap). It is written in
// EXACTLY the first-batch hub leg's shape (lib/first-batch.cjs: the request
// "via first_batch_hub2_leg", an engine lock under the same first-batch runId,
// the qty-0 seed), so:
//   • the engine bookkeeps it like any leg (resize, close on fulfil) and never
//     raises a second hub2←central row beside it (the lock);
//   • when Central later picks the shop row, the first-batch trigger finds its
//     own runId's finished lock and records "already_finalised" — no second leg;
//   • it is stamped AFTER the shop rows, so neither the trigger's nor the
//     engine's hub-presence rule reads it as "Hub 2 held it before".
// A size whose Hub 2 cell is already bookkept (an engine lock, an open Hub 2
// row) is left to that request. Engine off / hub not live / paused → nothing.
const HUB_LEG_WAIT = { tries: 10, ms: 1000 };   // tests set tries 0
const FIRST_BATCH_RUN = (pid) => `first_batch:in_${pid}`;   // first-batch.cjs firstBatchRunId(`in_${pid}`)
/**
 * PURE. The hub leg's quantities. `wants` = { KEY: { size, want } } (the hub's
 * engine targets), `hubRow` = the hub's stock row, `free` = Central's free
 * units per key, `queued` = Set of keys already bookkept at the hub.
 * → [{ key, size, qty, want, have, free }] with qty > 0 only.
 */
function hubLegLines({ wants, hubRow, free, queued = new Set(), cap = 20 }) {
  const out = [];
  for (const [key, w] of Object.entries(wants || {})) {
    if (queued.has(key)) continue;
    const have = Math.max(num(hubRow?.[key]?.qty), 0);
    const f = Math.max(num(free?.[key]), 0);
    const qty = Math.max(Math.min(num(w.want) - have, f, cap), 0);
    if (qty > 0) out.push({ key, size: w.size, qty, want: num(w.want), have, free: f });
  }
  return out.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
}

async function raiseHubLeg({ db, pid, rec, product, uid, nowMs, newId, waitTries = HUB_LEG_WAIT.tries, waitMs = HUB_LEG_WAIT.ms, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const ref = db.ref(`${INTAKE}/${pid}/hubLeg`);
  const won = await ref.transaction((cur) => {
    if (!cur) return { claiming: true, at: nowMs, by: uid || null };
    return cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS ? { claiming: true, at: nowMs, by: uid || null } : undefined;
  });
  if (!won.committed) return null;
  const finish = (fields) => ref.set({ at: nowMs, by: uid || null, ...fields });
  try {
    const engine = require("./refill-engine.cjs");
    const { loadNetwork } = require("./network-load.cjs");
    const networkRegistry = require("./network-registry.cjs");
    const { hubForShop, seedIfAbsent } = require("./first-batch.cjs");
    const { isLocationPaused } = require("./paused-locations.cjs");
    const shop = rec.hub;
    const [config, network] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db)]);
    const hub = hubForShop(network, shop, product, pid);
    if (!hub || !networkRegistry.autoRouteAllowed(network, CENTRAL, hub)) { await finish({ none: "no_route", hub: hub || null }); return {}; }
    const cfg = config || {};
    if (cfg.enabled !== true || (cfg.mode && engine.networkRouting(cfg, network).modeOf(hub) !== "live")) { await finish({ none: "engine_off", hub }); return {}; }
    if (isLocationPaused(cfg, hub)) { await finish({ none: "location_paused", hub }); return {}; }
    // Sonnet review (S67): the first-batch trigger judges each new shop row's
    // hub presence BEFORE it claims the shop lock; were the product-index flag
    // on, an open Hub 2 row (an id, undated) would read as presence and
    // withdraw the shop row. So the leg waits — a few seconds at most — until
    // every open intake shop row holds its lock (the trigger has judged it).
    let judged = false;
    for (let i = 0; i <= waitTries; i++) {
      // eslint-disable-next-line no-await-in-loop
      const rows = (await openRequestsFor(db, pid)).filter((r) => r.requestingLocation === shop && r.createdFrom?.intake === true);
      // eslint-disable-next-line no-await-in-loop
      const locks = await Promise.all(rows.map((r) => val(db, `refill_engine/open/${shop}/${pid}/${engine.encodeSizeKey(r.size)}/refillId`)));
      if (rows.every((r, j) => locks[j] === r.id || r.firstBatch?.lock)) { judged = true; break; }
      if (i < waitTries) await sleep(waitMs);   // eslint-disable-line no-await-in-loop
    }
    // Still unjudged with the flag ON: raising now could withdraw a shop row
    // (CodeRabbit, S67). Raise nothing — the engine's scan raises Hub 2's
    // share from the seeded cells, as it did before S67.
    if (!judged && cfg.refillRequestsProductIdIndex === true) { await finish({ none: "shop_rows_unjudged", hub }); return {}; }
    const [central, open, hubRow, hubLocks] = await Promise.all([
      val(db, `stock/${CENTRAL}/${pid}`), openRequestsFor(db, pid), val(db, `stock/${hub}/${pid}`), val(db, `refill_engine/open/${hub}/${pid}`),
    ]);
    const wants = clothingWants({ engine, config: cfg, network, product, pid, loc: hub, centralRow: central || {} });
    const free = freeAtCentral(central, open);
    const queued = new Set();
    for (const r of open) if (r.requestingLocation === hub) queued.add(sizeKeyOf(r.size));
    const runId = FIRST_BATCH_RUN(pid);
    // A pending lock of OUR run with no request is a crashed earlier attempt:
    // ours to finish, never "already bookkept" (Sonnet review, S67).
    const ownPending = (l) => !!l && l.runId === runId && !l.refillId;
    for (const k of Object.keys(wants)) { const l = hubLocks && hubLocks[engine.encodeSizeKey(wants[k].size)]; if (l && !ownPending(l)) queued.add(k); }
    const cap = num(cfg.maxUnitsPerIntent) > 0 ? num(cfg.maxUnitsPerIntent) : 20;
    const lines = hubLegLines({ wants, hubRow, free, queued, cap });
    const nowIso = new Date(nowMs).toISOString();
    const ids = {};
    const updates = {};
    for (const l of lines) {
      const lockPath = `refill_engine/open/${hub}/${pid}/${engine.encodeSizeKey(l.size)}`;
      // The engine's own create-if-absent claim; a lock that lands first wins.
      // eslint-disable-next-line no-await-in-loop
      const claim = await db.ref(lockPath).transaction((cur) => (cur && !ownPending(cur) ? undefined : { qty: l.qty, source: CENTRAL, createdAt: nowIso, runId, pending: true }));
      if (!claim.committed) continue;
      // eslint-disable-next-line no-await-in-loop
      // The Undo marker lands BEFORE the seed (CodeRabbit, S67): a seed whose
      // final update failed is still named on the retry. Undo only removes a
      // cell that is still the untouched seed, so an extra name is harmless.
      // eslint-disable-next-line no-await-in-loop
      if (!(hubRow && hubRow[l.key] != null)) await db.ref(`${INTAKE}/${pid}/seeds/${hub}/${l.key}`).set(true);
      // eslint-disable-next-line no-await-in-loop
      await seedIfAbsent(db, `stock/${hub}/${pid}/${l.key}`, nowIso, network);
      const id = newId();
      ids[l.key] = id;
      updates[`refill_requests/${id}`] = {
        productId: pid, size: l.size, qty: l.qty, requestingLocation: hub, status: "open", createdAt: nowIso,
        createdFrom: { firstBatch: true, solveId: `in_${pid}`, source: CENTRAL, store: shop, via: "first_batch_hub2_leg", intake: true, by: uid || "intake" },
        requestSource: "solve",
        earlyRelease: { at: nowIso, by: uid || "intake", reason: INSTANT_REASON },
      };
      updates[lockPath] = { qty: l.qty, source: CENTRAL, createdAt: nowIso, runId, refillId: id, orderId: null, orderCreatedAt: null };
      updates[`${INTAKE}/${pid}/done/${hub}/${l.key}`] = { qty: l.qty, at: nowMs, by: uid || "intake", requestId: id, want: l.want };
      updates[`${INTAKE_ROWS}/${id}`] = { pid, loc: hub, at: nowMs };
    }
    updates[`${INTAKE}/${pid}/hubLeg`] = { at: nowMs, by: uid || null, hub, requests: Object.keys(ids).length, units: lines.filter((l) => ids[l.key]).reduce((t, l) => t + l.qty, 0) };
    await db.ref().update(updates);
    return { [hub]: ids };
  } catch (e) {
    await ref.remove().catch(() => {});
    throw e;
  }
}

// MARATHON PE / TROPHY CLOTHING ROWS IN ONE WRITE (Sonnet review, S66). The
// first-batch trigger (first-batch.cjs) withdraws a shop row that finds Hub 2
// cells stamped BEFORE it, or another size's open Hub 2 leg — exactly what a
// size-by-size raise would leave behind. So the taps confirm sizes, and the
// step's rows and seeds land together with one stamp, as the clothing Solve
// writes them (buildFirstBatchSolveUpdate). One writer: the batch claim.
async function raiseShopBatch({ db, pid, rec, step, product, uid, nowMs, newId }) {
  const loc = step.loc;
  const ref = db.ref(`${INTAKE}/${pid}/batch/${loc}`);
  const won = await ref.transaction((cur) => {
    if (!cur) return { claiming: true, at: nowMs, by: uid };
    return cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS ? { claiming: true, at: nowMs, by: uid } : undefined;
  });
  if (!won.committed) return false;
  try {
    const nowIso = new Date(nowMs).toISOString();
    const updates = {};
    const sizes = realSizes(product).length ? realSizes(product) : ["_"];
    for (const where of ["hub2", loc]) {
      const row = (await val(db, `stock/${where}/${pid}`)) || {};   // eslint-disable-line no-await-in-loop
      for (const s of sizes) {
        const k = sizeKeyOf(s);
        if (row[k] != null) continue;
        updates[`stock/${where}/${pid}/${k}`] = { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", updatedAt: nowIso, updatedBy: uid, trusted: true, trustedVia: "solve", trustedAt: nowIso };
        updates[`${INTAKE}/${pid}/seeds/${where}/${k}`] = true;
      }
    }
    // Re-check every deferred size NOW: policy less what the shop holds, and
    // what Central still has free (stock and requests may have moved since).
    const [central, open, config, network, shopRow] = await Promise.all([
      val(db, `stock/${CENTRAL}/${pid}`), openRequestsFor(db, pid), val(db, "config/refillEngine"),
      require("./network-load.cjs").loadNetwork(db), val(db, `stock/${loc}/${pid}`),
    ]);
    const wants = clothingWants({ engine: require("./refill-engine.cjs"), config, network, product, pid, loc, centralRow: central || {} });
    const free = freeAtCentral(central, open);
    const ids = {};
    for (const [k, line] of Object.entries(step.lines || {})) {
      const queued = open.some((r) => r.requestingLocation === loc && sizeKeyOf(r.size) === k);
      const qty = queued ? 0 : Math.max(Math.min(num(rec.done?.[loc]?.[k]?.qty), num(wants[k]?.want) - Math.max(num(shopRow?.[k]?.qty), 0), num(free[k])), 0);
      if (num(rec.done?.[loc]?.[k]?.qty) > 0 && qty !== num(rec.done[loc][k].qty)) updates[`${INTAKE}/${pid}/done/${loc}/${k}/qty`] = qty;
      if (qty <= 0) continue;
      const id = newId();
      ids[k] = id;
      updates[`refill_requests/${id}`] = {
        productId: pid, size: line.size, qty, requestingLocation: loc, status: "open", createdAt: nowIso,
        requestSource: "solve",
        createdFrom: { firstBatch: true, solveId: `in_${pid}`, source: CENTRAL, store: loc, hub: "hub2", via: "missing_products_solve", intake: true, by: uid },
        earlyRelease: { at: nowIso, by: uid, reason: INSTANT_REASON },
      };
      updates[`${INTAKE}/${pid}/done/${loc}/${k}/requestId`] = id;
      // The proof first-batch.cjs reads to let this row past a shop switched
      // off for first batches: client-unwritable (refill_engine .write false).
      updates[`${INTAKE_ROWS}/${id}`] = { pid, loc, at: nowMs };
    }
    updates[`${INTAKE}/${pid}/batch/${loc}`] = { at: nowMs, by: uid, requests: Object.keys(ids).length };
    await db.ref().update(updates);
    return ids;
  } catch (e) {
    await ref.remove().catch(() => {});
    throw e;
  }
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
const SIDE_OF = Object.freeze({ "marathon-pe": "concrete", trophy: "marathon-pine" });
const LOC_NAME = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3", "marathon-pe": "Marathon PE", trophy: "Trophy", concrete: "Concrete", "marathon-pine": "Pine" };
const locName = (l) => LOC_NAME[l] || l;

const isClothingProduct = (p) => !!p && !isSneaker(p) && (p.category === "Clothing" || p.productType === "clothing");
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
function clothingWants({ engine, config, network, product, pid, loc, centralRow }) {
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
    targets: {},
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
    if (t && num(t.target) > 0) out[sizeKeyOf(s)] = { size: s == null ? "_" : s, want: Math.floor(num(t.target)) };
  }
  return out;
}

function planClothing({ product, shop, side, wantsShop, wantsSide, free, first }) {
  const keys = [...new Set([...Object.keys(wantsShop), ...Object.keys(wantsSide)])];
  const lines = keys.map((key) => ({ size: (wantsShop[key] || wantsSide[key]).size, key, avail: num(free?.[key]), wantA: num(wantsShop[key]?.want), wantB: num(wantsSide[key]?.want) }));
  const sp = splitTwo(lines, first, { wholeWhenOneCovers: true });
  return { [shop]: sp.a, [side]: sp.b, mode: sp.mode };
}

async function planClothingRecord({ db, pid, product, shop, central, open }) {
  const engine = require("./refill-engine.cjs");
  const { loadNetwork } = require("./network-load.cjs");
  const [config, network] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db)]);
  const side = SIDE_OF[shop];
  const wantsShop = clothingWants({ engine, config, network, product, pid, loc: shop, centralRow: central });
  const wantsSide = clothingWants({ engine, config, network, product, pid, loc: side, centralRow: central });
  const altKey = `${ALTERNATE}/clothing/${clothingPatternKey(product) || "_none"}`;
  let first = "a";
  await db.ref(altKey).transaction((cur) => { first = cur === "b" ? "b" : "a"; return first === "a" ? "b" : "a"; });
  const plan = planClothing({ product, shop, side, wantsShop, wantsSide, free: freeAtCentral(central, open), first });
  return {
    shop, side, mode: plan.mode, firstSide: first,
    steps: {
      s1: { loc: shop, title: `${locName(shop)} refill required`, lines: linesMap(plan[shop]) },
      s2: { loc: side, title: `${locName(side)} refill required`, lines: linesMap(plan[side]) },
    },
  };
}

async function decideClothing({ db, pid, product, nowMs, central, units }) {
  const pk = clothingPatternKey(product);
  const [pattern, blocked] = pk ? await Promise.all([val(db, `${PATTERNS}/clothing/${pk}`), val(db, `${BLOCKED}/clothing/${pk}`)]) : [null, null];
  const d = clothingDecision({ product, pattern, blocked });
  const base = {
    pid, kind: "clothing", name: String(product.name || pid).slice(0, 200), brand: product.brand || null, categoryKey: product.categoryKey || null,
    photo: product.photoUrl || product.photo || null, at: nowMs, units,
    by: { uid: product.createdBy?.uid || null, deviceId: product.createdBy?.deviceId || null },
    reason: d.reason, auto: d.auto, ...(pk ? { patternKey: pk } : {}),
  };
  if (!d.auto) {
    await createOnce(db, `${INTAKE}/${pid}`, { ...base, status: "ask" });
    return { decided: "ask", reason: d.reason };
  }
  const open = await openRequestsFor(db, pid);
  const planned = await planClothingRecord({ db, pid, product, shop: d.shop, central, open });
  const rec = { ...base, status: "pending", hub: d.shop, ...planned };
  if (!Object.keys(planned.steps.s1.lines).length && !Object.keys(planned.steps.s2.lines).length) rec.status = "nothing";
  if (!(await createOnce(db, `${INTAKE}/${pid}`, rec))) return { skipped: "already decided" };
  // S67: nothing for the shop or the Concrete side — Hub 2 still takes what is
  // left, at once (no staff tap: there is nothing for staff to confirm).
  if (rec.status === "nothing") await finishIntake({ db, pid, product, uid: product.createdBy?.uid || null, nowMs, newId: newIdFor(db) }).catch((e) => console.warn("intake hub leg failed", pid, e?.message));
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
    if (!rec || rec.kind !== "clothing" || rec.status !== "ask") throw new IntakeError("failed-precondition", "This product is not waiting for a shop.");
    const product = await val(db, `products/${pid}`);
    if (!product || isDeactivated(product)) throw new IntakeError("failed-precondition", "This product was deactivated.");
    const [central, open] = await Promise.all([val(db, `stock/${CENTRAL}/${pid}`), openRequestsFor(db, pid)]);
    const planned = await planClothingRecord({ db, pid, product, shop, central: central || {}, open });
    const empty = !Object.keys(planned.steps.s1.lines).length && !Object.keys(planned.steps.s2.lines).length;
    await ref.update({
      ...planned, hub: shop, status: empty ? "nothing" : "pending",
      answer: { shop, by: uid, at: nowMs },
      reason: `${rec.reason.replace(/ — staff choose$/, "")} — staff chose ${locName(shop)}`,
    });
    // The answer is history: the system learns it (Junid 22:22 §2b).
    await db.ref(`${ROOT}/answers/clothing/${pid}`).set({ shop, by: uid, at: nowMs, patternKey: rec.patternKey || null });
    if (empty) await finishIntake({ db, pid, product, uid, nowMs, newId: newIdFor(db) }).catch((e) => console.warn("intake hub leg failed", pid, e?.message));   // S67: Hub 2 takes what is left
    return { ok: true, shop, side: planned.side };
  } catch (e) {
    await ref.child("answer").remove().catch(() => {});
    throw e;
  }
}

// ── DATABASE ENTRY POINTS ────────────────────────────────────────────────────
const newIdFor = (db) => () => db.ref("refill_requests").push().key;
const val = async (db, path) => (await db.ref(path).once("value")).val();
// Create a record only if none exists (a redelivered trigger never overwrites
// one, nor the sizes already confirmed under it). Cold pass hands back `rec`;
// the server then aborts it if the node exists.
async function createOnce(db, path, rec) {
  const res = await db.ref(path).transaction((cur) => (cur ? undefined : rec));
  return res.committed;
}
async function openRequestsFor(db, pid) {
  // Indexed (refill_requests .indexOn productId) — never a whole-node read.
  const snap = await db.ref("refill_requests").orderByChild("productId").equalTo(pid).once("value");
  return Object.entries(snap.val() || {}).map(([id, r]) => ({ id, ...r })).filter((r) => r.status === "open");
}

/**
 * The trigger's work for ONE new product. Writes at most one record (plus the
 * alternation counter). Returns what it decided, for the log.
 */
async function decideIntake({ db, pid, product, nowMs, retries = 0, delayMs = 5000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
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
  if (clothing) {
    if ((await val(db, `${ROOT}/clothingEnabled`)) === false) return { skipped: "clothing switched off" };
    return decideClothing({ db, pid, product, nowMs, central, units });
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
    reason: d.reason, auto: d.auto,
  };
  if (!d.auto) {
    await createOnce(db, `${INTAKE}/${pid}`, { ...base, status: "missing" });
    return { decided: "missing", reason: d.reason };
  }
  const [polSrc, open] = await Promise.all([loadSneakerPolicy(db, !!d.kids), openRequestsFor(db, pid)]);
  const policies = sneakerPolicies({ product, hub: d.hub, kids: !!d.kids, ...polSrc });
  // Alternate per brand: whose turn is it to get the whole product / odd pair?
  const altKey = `${ALTERNATE}/sneakers/${bk || "_kids"}`;
  let first = "a";
  await db.ref(altKey).transaction((cur) => { first = cur === "b" ? "b" : "a"; return first === "a" ? "b" : "a"; });
  const plan = planSneaker({ product, hub: d.hub, policies, free: freeAtCentral(central, open), first });
  const steps = {
    // Marathon first, then Concrete — the clothing pop-up's order. Sneakers
    // sell from the hubs (shops hold none), so each side's step IS its hub.
    s1: { loc: d.hub, title: `Marathon — ${hubName(d.hub)} refill required`, lines: linesMap(plan[d.hub]) },
    s2: { loc: HUB3, title: "Concrete — Hub 3 refill required", lines: linesMap(plan[HUB3]) },
  };
  const rec = { ...base, status: "pending", hub: d.hub, mode: plan.mode, firstSide: first, steps, ...(d.pattern ? { pattern: d.pattern } : {}) };
  if (!Object.keys(steps.s1.lines).length && !Object.keys(steps.s2.lines).length) rec.status = "nothing";
  if (!(await createOnce(db, `${INTAKE}/${pid}`, rec))) return { skipped: "already decided" };
  return { decided: rec.status, hub: d.hub, mode: plan.mode, s1: plan[d.hub].length, s2: plan[HUB3].length };
}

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
 * One staff tap: raise ONE size of one step. Idempotent per (pid, loc, size):
 * the claim at done/{loc}/{key} is taken first, so a double tap raises once.
 */
async function confirmIntakeSize({ db, uid, isSuper = false, data, nowMs, newId }) {
  await assertMayConfirm(db, uid, isSuper);
  const pid = typeof data?.pid === "string" ? data.pid : "";
  const key = typeof data?.key === "string" ? data.key : "";
  const stepId = data?.step === "s2" ? "s2" : data?.step === "s1" ? "s1" : null;
  if (!/^[-A-Za-z0-9_]{1,64}$/.test(pid) || !key || key.length > 40 || ILLEGAL_ONE.test(key) || !stepId) throw new IntakeError("invalid-argument", "Which product and size?");
  const rec = await val(db, `${INTAKE}/${pid}`);
  if (!rec || (rec.kind !== "sneaker" && rec.kind !== "clothing") || rec.status !== "pending") throw new IntakeError("failed-precondition", "This product is not waiting for a refill.");
  const clothing = rec.kind === "clothing";
  const step = rec.steps?.[stepId];
  const line = step?.lines?.[key];
  if (!line) throw new IntakeError("failed-precondition", "That size is not on the refill.");
  const loc = step.loc;
  if (stepId === "s2") {
    const s1 = rec.steps?.s1?.lines || {};
    const doneOk = (d) => !!d && !d.claiming;
    if (Object.keys(s1).some((k) => !doneOk(rec.done?.[rec.steps.s1.loc]?.[k]))) throw new IntakeError("failed-precondition", `${locName(rec.steps.s1.loc)} first, then ${locName(loc)}.`);
  }
  const product = await val(db, `products/${pid}`);
  if (!product || isDeactivated(product)) throw new IntakeError("failed-precondition", "This product was deactivated — nothing is raised for it.");

  // Claim the size (a double tap, or two devices, raise it once). A claim left
  // by an instance that died mid-flight is taken over after a minute, so a
  // phone is never stuck behind a size nobody can confirm.
  const claimRef = db.ref(`${INTAKE}/${pid}/done/${loc}/${key}`);
  const claim = await claimRef.transaction((cur) => {
    if (!cur) return { claiming: true, at: nowMs, by: uid };
    return cur.claiming && nowMs - num(cur.at) > CLAIM_STALE_MS ? { claiming: true, at: nowMs, by: uid } : undefined;
  });
  if (!claim.committed) {
    // Already confirmed (or mid-flight): finish any batch / close a failed
    // earlier attempt left undone, so a repeat tap is the way to resume.
    if (!claim.snapshot.val()?.claiming) await finishIntake({ db, pid, product, uid, nowMs, newId }).catch((e) => console.warn("intake resume failed", pid, e?.message));
    return { ok: true, already: true };
  }

  let updates, requestId = null, qty = 0, already = false;
  try {
    const [central, open] = await Promise.all([val(db, `stock/${CENTRAL}/${pid}`), openRequestsFor(db, pid)]);
    let want = 0;
    if (clothing) {
      const engine = require("./refill-engine.cjs");
      const { loadNetwork } = require("./network-load.cjs");
      const [config, network] = await Promise.all([val(db, "config/refillEngine"), loadNetwork(db)]);
      want = num(clothingWants({ engine, config, network, product, pid, loc, centralRow: central || {} })[key]?.want);
    } else {
      const kids = isKidsSneaker(product);
      const pol = sneakerPolicies({ product, hub: rec.hub, kids, ...(await loadSneakerPolicy(db, kids)) });
      want = num((loc === HUB3 ? pol.hub3Run : pol.hubRun)[key]);
    }
    const free = num(freeAtCentral(central, open)[key]);
    // What the destination already holds of this size counts against its
    // policy (stock that landed after the plan was made is never re-requested).
    const onHand = Math.max(num((await val(db, `stock/${loc}/${pid}/${key}/qty`))), 0);
    already = open.some((r) => r.requestingLocation === loc && sizeKeyOf(r.size) === key);
    qty = already ? 0 : Math.max(Math.min(num(line.qty), want - onHand, free), 0);
    const nowIso = new Date(nowMs).toISOString();
    updates = {};
    const seedAt = async (where, sizes) => {
      const row = (await val(db, `stock/${where}/${pid}`)) || {};
      for (const s of sizes) {
        const k = sizeKeyOf(s);
        if (row[k] != null || updates[`stock/${where}/${pid}/${k}`]) continue;
        updates[`stock/${where}/${pid}/${k}`] = { qty: 0, v: 0, mv: "seed", lastType: "count", state: "live", updatedAt: nowIso, updatedBy: uid, trusted: true, trustedVia: "solve", trustedAt: nowIso };
        updates[`${INTAKE}/${pid}/seeds/${where}/${k}`] = true;   // for Undo: exactly the cells this wrote
      }
    };
    if (qty > 0) {
      requestId = newId();
      if (clothing && CLOTHING_SHOPS.includes(loc)) {
        // Marathon PE / Trophy: this tap CONFIRMS the size; the step's rows
        // are raised together once every size is confirmed (raiseShopBatch).
        requestId = null;
      } else if (clothing) {
        // Concrete / Pine: the clothing Solve's direct row, straight from
        // Central (firstBatchCore.js buildFirstBatchSolveUpdate, direct: true).
        await seedAt(loc, [line.size]);
        updates[`refill_requests/${requestId}`] = {
          productId: pid, size: line.size, qty, requestingLocation: loc, status: "open", createdAt: nowIso,
          requestSource: "solve",
          createdFrom: { firstBatch: true, solveId: `in_${pid}`, source: CENTRAL, store: loc, hub: null, direct: true, via: "missing_products_solve", intake: true, by: uid },
          earlyRelease: { at: nowIso, by: uid, reason: INSTANT_REASON },
        };
      } else {
        if (loc === HUB3) {
          // Hub 3's seat and its qty-0 seeds, exactly as the Missing Sneakers
          // Solve's division leg writes them (seatDivisionSolve + seeds).
          const seat = await val(db, `${SEATS}/${HUB3}/${pid}`);
          if (!seat) updates[`${SEATS}/${HUB3}/${pid}`] = { via: "solve", at: nowIso, by: uid, solveId: `in_${pid}` };
          await seedAt(HUB3, realSizes(product));
        }
        updates[`refill_requests/${requestId}`] = {
          productId: pid, size: line.size, qty, requestingLocation: loc, status: "open", createdAt: nowIso,
          createdFrom: { manual: true, source: CENTRAL, via: "missing_sneakers", intake: true, by: uid, ...(loc === HUB3 ? { divisionSolve: true } : {}) },
          requestSource: "solve",
          earlyRelease: { at: nowIso, by: uid, reason: INSTANT_REASON },
        };
      }
    }
    updates[`${INTAKE}/${pid}/done/${loc}/${key}`] = { qty, at: nowMs, by: uid, ...(requestId ? { requestId } : {}), ...(qty === 0 ? { none: already ? "already queued" : free <= 0 ? "nothing free at Central" : "already holds its policy" } : {}) };
    await db.ref().update(updates);
  } catch (e) {
    await claimRef.remove().catch(() => {});   // nothing was written: let the tap be retried
    throw e;
  }
  // Written. Finished? Close the record and write the History row — a failure
  // here never takes back the claim of a size that was raised.
  try {
    const ids = await finishIntake({ db, pid, product, uid, nowMs, newId });
    if (ids?.[loc]?.[key]) requestId = ids[loc][key];
  } catch (e) { console.warn("intake close/history failed", pid, e?.message); }
  return { ok: true, qty, requestId };
}

// Raise any shop step now fully confirmed (or whose batch claim went stale),
// then close the record if everything is in. Safe to run again and again.
async function finishIntake({ db, pid, product, uid, nowMs, newId }) {
  let after = await val(db, `${INTAKE}/${pid}`);
  const out = {};
  for (const st of Object.values(after?.steps || {})) {
    const b = after?.batch?.[st.loc];
    const open = !b || (b.claiming && nowMs - num(b.at) > CLAIM_STALE_MS);
    if (after?.status === "pending" && stepNeedsBatch(after, st) && stepConfirmed(after, st) && open) {
      // eslint-disable-next-line no-await-in-loop
      const ids = await raiseShopBatch({ db, pid, rec: after, step: st, product, uid, nowMs, newId });
      if (ids) out[st.loc] = ids;
      // eslint-disable-next-line no-await-in-loop
      after = await val(db, `${INTAKE}/${pid}`);
    }
  }
  // S67: the shop and the Concrete side are in → Hub 2 takes what is left.
  const legOpen = !after?.hubLeg || (after.hubLeg.claiming && nowMs - num(after.hubLeg.at) > CLAIM_STALE_MS);
  if (after && (after.status === "pending" || after.status === "nothing") && hubLegNeeded(after) && stepsComplete(after) && legOpen) {
    let ids = null;
    try { ids = await raiseHubLeg({ db, pid, rec: after, product, uid, nowMs, newId }); } catch (e) {
      // One more go: no staff tap follows a finished pop-up (Sonnet review, S67).
      console.warn("intake hub leg retry", pid, e?.message);
      ids = await raiseHubLeg({ db, pid, rec: after, product, uid, nowMs, newId });
    }
    if (ids) Object.assign(out, ids);
    after = await val(db, `${INTAKE}/${pid}`);
  }
  // A "nothing" record whose hub leg raised rows closes too — its History row
  // then names the Hub 2 units (Sonnet review, S67).
  const closable = after && (after.status === "pending" || (after.status === "nothing" && num(after.hubLeg?.requests) > 0));
  if (closable && intakeComplete(after)) await closeIntake(db, pid, after, nowMs);
  return out;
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
  const ids = [], units = {};
  for (const [loc, bySize] of Object.entries(rec.done || {})) {
    for (const d of Object.values(bySize || {})) {
      if (d?.requestId) ids.push(d.requestId);
      units[loc] = (units[loc] || 0) + num(d?.qty);
    }
  }
  const where = Object.entries(units).filter(([, n]) => n > 0).map(([l, n]) => `${n} to ${locName(l)}`).join(", ") || "nothing free at Central";
  const seedPaths = [];
  for (const [where2, keys] of Object.entries(rec.seeds || {})) for (const k of Object.keys(keys || {})) seedPaths.push(`stock/${where2}/${pid}/${k}`);
  const clothing = rec.kind === "clothing";
  const blockKey = clothing ? rec.patternKey : brandKeyOf(rec.brand);
  return {
    pid, name: rec.name || pid, ...(rec.photo ? { photo: String(rec.photo).slice(0, 600) } : {}),
    at: nowMs, by: rec.by?.uid || "intake", byName: "Auto-solve at intake", status: "done", division: 2,
    kind: "autosolve", autoKind: rec.kind, hub: rec.hub, reason: rec.reason || null,
    ...(blockKey ? { blockPath: `${BLOCKED}/${clothing ? "clothing" : "sneakers"}/${blockKey}` } : {}),
    requestIds: ids, seedPaths,
    seat: !clothing && units[HUB3] > 0 ? { location: HUB3, pid, solveId: `in_${pid}` } : null,
    msg: `${rec.reason}. Sent ${where}.`,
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
  ROOT, INTAKE, PATTERNS, BLOCKED, ALTERNATE, INTAKE_ROWS, MIN_PATTERN, FRESH_MS, INSTANT_REASON, FORCED_SNEAKER_HUB, STRAY_MAX, STRAY_OTHER_MIN,
  sizeKeyOf, brandKeyOf, isKidsSneaker, realSizes, isSneaker,
  sneakerDecision, splitTwo, sneakerPolicies, freeAtCentral, planSneaker, intakeComplete, stepsComplete, raiseShopBatch, finishIntake, hubLegLines, raiseHubLeg, HUB_LEG_WAIT,
  clothingWantsForTest: (a) => clothingWants(a),
  decideIntake, confirmIntakeSize, IntakeError, writeHistory, closeIntake, loadSneakerPolicy, chooseClothingShop, clothingDecision, clothingPatternKey, planClothing, isClothingProduct, CLOTHING_SHOPS, SIDE_OF,
  buildSneakerPatterns, manualSneakerSolves, qualifies, refreshSneakerPatterns, buildClothingPatterns, refreshClothingPatterns,
};
