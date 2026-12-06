// ─── PINE DESIGNER MOVE: old designer shoes, Hub 1 / Hub 2 → Hub 3 ───────────
// (Junid, 5 Dec 2026 21:33.) Marathon Pine is getting a Trophy-style designer
// feel. Old designer shoes that are not selling at Hub 1 or Hub 2 go to Hub 3
// (Pine's hub) for a chance to sell there. The reverse of S30's leg
// (lib/hub3-pull.cjs). Junid lifted the "no refill/request-logic changes" rule
// for this ONE Hub 1 / Hub 2 → Hub 3 designer move only; every other leg,
// policy number and window stays as it is.
//
// This module is PURE. scripts/pine-designer-raise.mjs reads the inputs, runs
// selectPineDesigner (dry run → the list; --live → the rows), and writes the
// rows. Hub staff answer them on the "Concrete" tab of Hub 1's / Hub 2's
// warehouse order management (pineDesignerSend). The hourly scan keeps the
// tab's small mirror honest and carries the rollback switch.
//
// WHAT IS PICKED (thresholds chosen from the live data on 5 Dec 2026; the
// report gives the numbers behind them):
//   • DESIGNER: the Designer Shoes category key, or a shoe in Junid's sneaker
//     group whose brand is a luxury house (the app's own LUXURY_BRANDS list in
//     fit-rules.cjs plus the houses it lacks that the hubs stock). Only 5
//     products at the hubs carry the Designer Shoes key; the designer pairs
//     Junid means are filed under Sneakers.
//   • OLD: the first unit reached the hub ≥ ageDays (60) ago, and nothing has
//     arrived there for quietInDays (30) — no new arrivals, no fresh restock.
//   • NOT SELLING: no sale of the product on the Marathon side (the hub,
//     Marathon PE, Trophy — their sales deduct from the hubs) for noSaleDays
//     (45). 45, not S30's 30: a product that sold 31 days ago is borderline,
//     and 45 keeps every pick clear of S30's 30-day demand window.
//   • SKIPPED: Central holds any of it; an open website reservation; any open
//     refill request for it (an S30 Hub 3 pull row included); a hub ← Central
//     ask for it at that hub inside S30's 30-day demand window (so S30 has no
//     "real demand" to send it straight back — see the proof in the tests).
//   • ONE HUB PER PRODUCT: the hub with more pairs (ties: Hub 2, the bigger).
//   • SPLIT ("split it", Junid): up to 3 pairs, all go. Above 3, the hub keeps
//     a third, rounded up, spread evenly through its size run; Hub 3 gets the
//     rest. 4 → 2 + 2, 6 → 2 kept + 4, 11 → 4 kept + 7.
//
// A REJECTED OR SHORT SIZE cancels that line (cancelReason pine_declined —
// never a strike toward the 3-rejects write-off, which counts reasonless
// cancels only) and is not asked again until the hub's stock of that size
// changes: its count differs from the one recorded at the answer, or a
// movement touched the cell since.

"use strict";

const { encodeSizeKey, policyCategoryKey } = require("./refill-engine.cjs");
// The stock CELL key (admin-movement.cjs): "Free Size" and "" fold to "_".
const { stockCellKey } = require("./admin-movement.cjs");
const { LUXURY_BRANDS } = require("./fit-rules.cjs");
// The one exclusion list shared with the Hub 3 pull (no product bounces).
const { hub3PineGuard } = require("./hub3-pine-guard.cjs");

const HUB3 = "hub3";
const SOURCES = Object.freeze(["hub1", "hub2"]);
const VIA = "pine_designer";
const DECLINE_REASON = "pine_declined";
const WITHDRAW_REASON = "pine_withdrawn";
const OPEN_PATH = "refill_engine/pineDesigner/open";
const RUNS_PATH = "refill_engine/pineDesigner/runs";
const CONFIG_KEY = "pineDesigner";
// Marathon side: the hubs and the shops whose sales deduct from them.
const MARATHON_SIDE = Object.freeze(["hub1", "hub2", "marathon-pe", "trophy"]);
const SNEAKER_KEYS = Object.freeze(["boots", "designer-shoes", "kids-shoes", "loafers", "running-shoes", "slides", "sneakers"]);
// Houses the hubs stock that the stylist's luxury list does not name.
const EXTRA_HOUSES = Object.freeze(["Loro Piana", "Hermès", "Brunello Cucinelli", "Giuseppe Zanotti", "Miu Miu", "Dsquared2", "Moncler"]);
const HOUSE_ALIASES = Object.freeze([[/\blouboutin\b/i, "Christian Louboutin"], [/\bmc\s*queen\b/i, "Alexander McQueen"], [/\bdolce\b|\bgab+an+a\b|\bd\s*&\s*g\b/i, "Dolce & Gabbana"], [/\bhermes\b/i, "Hermès"]]);
const DEFAULTS = Object.freeze({ ageDays: 60, quietInDays: 30, noSaleDays: 45, centralAskDays: 30, splitAbove: 3 });
const DAY = 864e5;
const ARRIVAL_TYPES = new Set(["received", "transfer_out", "transfer_in"]);
// A send claim (pineDesignerSend) younger than this is live; older is abandoned.
const CLAIM_MS = 2 * 60e3;

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const tsMs = (v) => { const t = typeof v === "number" ? v : Date.parse(v || ""); return Number.isFinite(t) ? t : 0; };
const claimLive = (r, nowMs) => !!(r && r.pineSending && nowMs - tsMs(r.pineSending.at) < CLAIM_MS);

/** /config/refillEngine/pineDesigner → { mode: "on" | "off" }. "off" is the rollback: every open row is withdrawn. */
function pineDesignerConfig(config) {
  const c = isObj(config?.[CONFIG_KEY]) ? config[CONFIG_KEY] : {};
  return { mode: c.mode === "off" ? "off" : "on" };
}

function houseOf(product) {
  const text = [product?.brand, product?.name].filter(Boolean).join(" ");
  for (const [re, house] of HOUSE_ALIASES) if (re.test(text)) return house;
  const low = text.toLowerCase();
  return [...LUXURY_BRANDS, ...EXTRA_HOUSES].find((b) => low.includes(b.toLowerCase())) || null;
}

function isDesignerShoe(product) {
  if (!product) return false;
  const key = policyCategoryKey(product);
  if (key === "designer-shoes") return true;
  return !!key && SNEAKER_KEYS.includes(key) && !!houseOf(product);
}

const isPineDesignerRow = (r) => !!r && isObj(r.createdFrom) && r.createdFrom.via === VIA;

const sizeNum = (s) => { const n = parseFloat(String(s).replace(/[^0-9.]/g, "")); return Number.isFinite(n) ? n : 999; };
const bySize = (a, b) => sizeNum(a.size) - sizeNum(b.size) || String(a.size).localeCompare(String(b.size));

/**
 * The split. cells: [{ size, qty }] the hub holds (qty > 0).
 * → [{ size, send, keep }] in size order; sizes sending 0 are left out.
 */
function splitSend(cells, splitAbove = DEFAULTS.splitAbove) {
  const list = (cells || []).filter((c) => c && num(c.qty) > 0).map((c) => ({ size: String(c.size), qty: Math.floor(num(c.qty)) })).sort(bySize);
  const total = list.reduce((t, c) => t + c.qty, 0);
  if (!total) return [];
  if (total <= splitAbove) return list.map((c) => ({ size: c.size, send: c.qty, keep: 0 }));
  const keep = Math.ceil(total / 3);
  // Units in size order; the hub keeps `keep` of them at evenly spaced places,
  // so both the hub and Hub 3 keep a spread of sizes.
  const units = list.flatMap((c) => Array.from({ length: c.qty }, () => c.size));
  const kept = new Set(Array.from({ length: keep }, (_, i) => Math.floor(((i + 0.5) * total) / keep)));
  const out = new Map(list.map((c) => [c.size, { size: c.size, send: 0, keep: 0 }]));
  units.forEach((size, i) => { if (kept.has(i)) out.get(size).keep += 1; else out.get(size).send += 1; });
  return [...out.values()].filter((x) => x.send > 0);
}

// Units held for website orders: /online_reservations/{pid}/{sizeKey}/{orderId}.locs[loc].
function reservedUnits(reservations, pid) {
  const bySz = reservations?.[pid];
  if (!isObj(bySz)) return 0;
  let t = 0;
  for (const byOrder of Object.values(bySz)) {
    if (!isObj(byOrder)) continue;
    for (const row of Object.values(byOrder)) if (isObj(row) && isObj(row.locs)) for (const q of Object.values(row.locs)) t += Math.max(num(q), 0);
  }
  return t;
}

const cellsOf = (stock, loc, pid) => Object.entries(isObj(stock?.[loc]?.[pid]) ? stock[loc][pid] : (Array.isArray(stock?.[loc]?.[pid]) ? Object.assign({}, stock[loc][pid]) : {}))
  .filter(([, c]) => c && num(c.qty) > 0).map(([sk, c]) => ({ sizeKey: sk, qty: Math.floor(num(c.qty)) }));
const unitsAt = (stock, loc, pid) => cellsOf(stock, loc, pid).reduce((t, c) => t + c.qty, 0);
const cellQty = (stock, loc, pid, sk) => num(stock?.[loc]?.[pid]?.[sk]?.qty);

/**
 * snapshot: {
 *   nowMs, config, products,
 *   stock,          // { hub1, hub2, hub3, central } raw cells
 *   movements,      // [{ id, ts, type, from, to, productId, size, qty, link }] — long enough to see ageDays
 *   ledgerStartMs,  // the first movement the read could see; older arrivals are "at least that old"
 *   refillRequests, // { id: row } — every row for the candidate products
 *   reservations,   // { [pid]: /online_reservations/{pid} }
 * }
 * → { picks: [{ pid, name, brand, hub, sizes:[{size, sizeKey, send, keep, hubHas}], send, hubUnits, firstInAt, lastInAt, lastSaleAt, hub3Holds }], skipped }
 */
function selectPineDesigner(snapshot) {
  const { nowMs, config, products = {}, stock = {}, movements = [], ledgerStartMs = 0, refillRequests = {}, reservations = {} } = snapshot;
  const c = { ...DEFAULTS, ...(isObj(config?.[CONFIG_KEY]?.select) ? config[CONFIG_KEY].select : {}) };
  // Never narrower than S30's own demand window (config hub3Pull.demandDays),
  // so S30 can find no Central ask or hub sale the selection did not see.
  const s30Demand = Number(config?.hub3Pull?.demandDays) > 0 ? Number(config.hub3Pull.demandDays) : 30;
  c.centralAskDays = Math.max(num(c.centralAskDays), s30Demand);
  c.noSaleDays = Math.max(num(c.noSaleDays), s30Demand);
  const skipped = {};
  const skip = (pid, why) => { (skipped[why] ||= []).push(pid); };

  // Ledger digests, per product.
  const firstIn = new Map(), lastIn = new Map(), lastSale = new Map(), cellMoves = new Map();
  for (const m of movements || []) {
    if (!m || !m.productId) continue;
    const ms = tsMs(m.ts || m.appliedAt);
    if (m.type === "sold" && MARATHON_SIDE.includes(m.from)) lastSale.set(m.productId, Math.max(lastSale.get(m.productId) || 0, ms));
    // An ARRIVAL is stock received or transferred in — not a count correction
    // (adjustment) and not a customer return.
    if (SOURCES.includes(m.to) && ARRIVAL_TYPES.has(m.type)) {
      const k = `${m.to}|${m.productId}`;
      if (!firstIn.has(k) || ms < firstIn.get(k)) firstIn.set(k, ms);
      lastIn.set(k, Math.max(lastIn.get(k) || 0, ms));
    }
    for (const loc of [m.from, m.to]) {
      if (!SOURCES.includes(loc)) continue;
      const k = `${loc}|${m.productId}|${stockCellKey(m.size)}`;
      (cellMoves.get(k) || cellMoves.set(k, []).get(k)).push({ ms, id: m.id || m.movementId || null, refillId: m.link?.refillId || null });
    }
  }

  // Requests, per product.
  const openOf = new Set(), centralAsk = new Set(), lastAnswer = new Map();
  for (const [id, r] of Object.entries(refillRequests || {})) {
    if (!r || !r.productId || r.shadow) continue;
    if (r.status === "open") { openOf.add(r.productId); continue; }
    const src = (isObj(r.createdFrom) && r.createdFrom.source) || r.source || "central";
    if (SOURCES.includes(r.requestingLocation) && src === "central"
      && (nowMs - tsMs(r.createdAt) <= c.centralAskDays * DAY || nowMs - tsMs(r.resolvedAt) <= c.centralAskDays * DAY)) centralAsk.add(`${r.requestingLocation}|${r.productId}`);
    if (isPineDesignerRow(r) && ((r.status === "cancelled" && r.cancelReason === DECLINE_REASON) || (r.status === "fulfilled" && r.pineShort === true))) {
      const k = `${r.source}|${r.productId}|${stockCellKey(r.size)}`;
      const prev = lastAnswer.get(k);
      if (!prev || tsMs(r.pineDecidedAt) > tsMs(prev.r.pineDecidedAt)) lastAnswer.set(k, { id, r });
    }
  }
  // Not asked again until the hub's stock of that size changes.
  const answeredBlocks = (hub, pid, sk) => {
    const hit = lastAnswer.get(`${hub}|${pid}|${sk}`);
    if (!hit) return false;
    const at = tsMs(hit.r.pineDecidedAt);
    if (cellQty(stock, hub, pid, sk) !== num(hit.r.hubQtyAfter)) return false;
    return !(cellMoves.get(`${hub}|${pid}|${sk}`) || []).some((mv) => mv.ms > at && mv.refillId !== hit.id && mv.id !== `pd_${hit.id}`);
  };

  // A product a Hub 3 pull moved to a hub is never sent back to Hub 3
  // (lib/hub3-pine-guard.cjs, Junid 6 Dec 2026).
  const { hub3Pulled } = hub3PineGuard({ refillRequests, movements });
  const pids = [...new Set(SOURCES.flatMap((h) => Object.keys(stock?.[h] || {})))].sort();
  const picks = [];
  for (const pid of pids) {
    const p = products?.[pid];
    if (!isDesignerShoe(p)) continue;
    if (p.deactivated) { skip(pid, "deactivated"); continue; }
    const held = SOURCES.map((h) => [h, unitsAt(stock, h, pid)]).filter(([, u]) => u > 0);
    if (!held.length) continue;
    // One hub per product: more pairs wins; a tie goes to Hub 2.
    const [hub, hubUnits] = held.sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0];
    const fi = firstIn.get(`${hub}|${pid}`) || 0;
    const li = lastIn.get(`${hub}|${pid}`) || 0;
    // No arrival in the ledger: on the shelf since before it began.
    const firstAt = fi || ledgerStartMs;
    if (!firstAt || nowMs - firstAt < c.ageDays * DAY) { skip(pid, "new_arrival"); continue; }
    if (li && nowMs - li < c.quietInDays * DAY) { skip(pid, "arrived_recently"); continue; }
    const ls = lastSale.get(pid) || 0;
    if (ls && nowMs - ls < c.noSaleDays * DAY) { skip(pid, "selling"); continue; }
    if (unitsAt(stock, "central", pid) > 0) { skip(pid, "central_holds"); continue; }
    if (reservedUnits(reservations, pid) > 0) { skip(pid, "website_reservation"); continue; }
    if (hub3Pulled.has(pid)) { skip(pid, "hub3_pulled"); continue; }
    if (openOf.has(pid)) { skip(pid, "open_request"); continue; }
    if (centralAsk.has(`${hub}|${pid}`)) { skip(pid, "central_ask_30d"); continue; }
    const cells = cellsOf(stock, hub, pid).filter((x) => !answeredBlocks(hub, pid, x.sizeKey));
    if (!cells.length) { skip(pid, "answered_no_change"); continue; }
    // The size as the catalogue spells it (a cell key folds "." and spaces to "_").
    const sizeOf = (sk) => {
      const named = (Array.isArray(p.sizes) ? p.sizes : []).find((s) => encodeSizeKey(s) === sk);
      if (named != null) return String(named);
      if (sk === "_" || sk === "Free_Size") return "";
      return /^\d+_\d+$/.test(sk) ? sk.replace("_", ".") : String(sk);
    };
    const split = splitSend(cells.map((x) => ({ size: x.sizeKey, qty: x.qty })), c.splitAbove);
    if (!split.length) { skip(pid, "nothing_to_send"); continue; }
    const sizes = split.map((s) => ({ size: sizeOf(s.size), sizeKey: s.size, send: s.send, keep: s.keep, hubHas: cellQty(stock, hub, pid, s.size) }));
    picks.push({
      pid, name: p.name || pid, brand: houseOf(p) || p.brand || null, categoryKey: policyCategoryKey(p), hub, hubUnits,
      send: sizes.reduce((t, s) => t + s.send, 0), sizes,
      firstInAt: fi ? new Date(fi).toISOString() : null, firstInBeforeLedger: !fi, lastInAt: li ? new Date(li).toISOString() : null,
      lastSaleAt: ls ? new Date(ls).toISOString() : null,
      hub3Holds: Object.fromEntries(cellsOf(stock, HUB3, pid).map((x) => [x.sizeKey, x.qty])),
    });
  }
  picks.sort((a, b) => a.hub.localeCompare(b.hub) || String(a.brand).localeCompare(String(b.brand)) || a.name.localeCompare(b.name));
  return { config: c, picks, skipped };
}

/** One /refill_requests row per size of a pick (pure). */
function pineRequestRecord({ pick, size, batch, createdAt }) {
  return {
    productId: pick.pid, size: size.size, qty: size.send, requestingLocation: HUB3,
    status: "open", source: pick.hub,
    createdFrom: { engine: false, source: pick.hub, via: VIA, batch, hubHave: num(size.hubHas), hubKeeps: num(size.keep) },
    requestSource: VIA,   // lib/request-source.cjs REQUEST_SOURCE.PINE — the guard checks the batch is registered
    createdAt,
  };
}

/** The mirror entry the Concrete tab reads for one open row (pure). */
function openMirrorEntry(r) {
  return { source: r.source, productId: r.productId, size: r.size == null ? "" : String(r.size), qty: Math.max(Math.floor(num(r.qty)), 1), createdAt: r.createdAt || null };
}

/**
 * Transaction body for one hub answer on one row (pineDesignerSend). Pure.
 * send: units the hub sends (0 = reject). Returns the new row, or undefined to abort.
 */
function answerTxn(cur, { send, nowIso, uid, hubQtyAfter, movementId }) {
  if (cur == null) return null;   // cold pass — the caller pre-reads
  if (!isPineDesignerRow(cur) || cur.status !== "open") return undefined;
  const asked = Math.max(Math.floor(num(cur.qty)), 1);
  const n = Math.max(0, Math.min(Math.floor(num(send)), asked));
  const base = { ...cur, pineDecidedAt: nowIso, pineDecidedBy: uid || null, hubQtyAfter: num(hubQtyAfter), resolvedAt: nowIso };
  delete base.pineSending;
  if (n === 0) return { ...base, status: "cancelled", cancelReason: DECLINE_REASON, rejectedBy: cur.source || null };
  return {
    ...base, status: "fulfilled", sentQty: n, fulfilledQty: n, fulfilledAt: nowIso, fulfilledBy: uid || null,
    ...(movementId ? { movementId } : {}),
    ...(n < asked ? { pineShort: true } : {}),
  };
}

/**
 * The scan's upkeep (pure): the mirror of open rows, and — with the switch
 * "off" — the rows to withdraw. A row being sent, or already sent (its
 * movement is in the ledger), is never withdrawn.
 * → { mirror, withdrawals: [id] }
 */
function planUpkeep({ config, refillRequests, movedRefillIds = new Set(), nowMs }) {
  const { mode } = pineDesignerConfig(config);
  const mirror = {}, withdrawals = [];
  let oldestOpenDays = 0;
  for (const [id, r] of Object.entries(refillRequests || {})) {
    if (!isPineDesignerRow(r) || r.status !== "open" || r.shadow) continue;
    oldestOpenDays = Math.max(oldestOpenDays, Math.floor((nowMs - tsMs(r.createdAt)) / DAY));
    if (mode === "off" && !claimLive(r, nowMs) && !(num(r.sentQty) > 0) && !movedRefillIds.has(id)) { withdrawals.push(id); continue; }
    mirror[id] = openMirrorEntry(r);
  }
  // Open rows hold their pairs at the hub (the engine counts them spoken for)
  // until answered or rolled back; the run record carries the oldest one's age.
  return { mode, mirror, withdrawals, oldestOpenDays };
}

module.exports = {
  HUB3, SOURCES, VIA, DECLINE_REASON, WITHDRAW_REASON, OPEN_PATH, RUNS_PATH, CONFIG_KEY, DEFAULTS, CLAIM_MS, MARATHON_SIDE, EXTRA_HOUSES,
  claimLive, pineDesignerConfig, houseOf, isDesignerShoe, isPineDesignerRow, splitSend, reservedUnits,
  selectPineDesigner, pineRequestRecord, openMirrorEntry, answerTxn, planUpkeep,
};
