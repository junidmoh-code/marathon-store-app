// ─── HUB 1 / HUB 2 PULL SNEAKERS FROM HUB 3 (Junid, 5 Dec 2026) ──────────────
// Step one of a bigger plan. Some sneakers are sold out at Hub 1 or Hub 2,
// Central has none, but Hub 3 holds them and they never move. Junid asked for
// ONE new leg — Hub 3 → Hub 1 and Hub 3 → Hub 2, footwear only — and lifted the
// "no request-logic changes" rule and the section wall for that leg alone.
// Everything else in the refill engine stays exactly as it is.
//
// This module is PURE: it plans. functions/refill-scan.cjs reads the plan's
// inputs (all already in the scan's snapshot, plus keyed reads of the website
// reservations for the candidate products) and applies it: shadow rows or
// live /refill_requests rows, after the normal plan has been applied.
//
// WHEN A REQUEST TO HUB 3 IS RAISED (all must hold):
//   • Hub 1 or Hub 2 is at its ask point for a size of a product it holds.
//     That judgement is the engine's own: computeRefillPlan hands over its
//     below-target cells (past the reorder-point gate, target from the same
//     policy) with nothing inbound and no intent raised this scan. Never both
//     hubs for one product (the Solve rule): one hub per product.
//   • Central's available stock of that size (on hand minus website
//     reservations) is 0. Central always comes first.
//   • Hub 3 may give under the GIVE RULE, after website reservations and
//     units already promised to open requests from Hub 3 are subtracted.
//   • Quantity: up to the hub's normal deficit for that size, capped by what
//     Hub 3 may give.
//
// HUB 3 GIVE RULE (Junid's own words):
//   1. Hub 3 has 2 or 3 of a size → it gives 1 per size and keeps the rest —
//      toward real Marathon demand only: the hub sold the product in
//      `demandDays`, or the size has a real Central ask (see realDemand).
//      (4 or more is not in his words; it is treated the same — 1 — so Hub 3
//      only ever gives more once demand is proven by step 2.)
//   2. The hub that took that stock sold those sizes before Hub 3 sold its own
//      of that product → clear Marathon demand: Hub 3 sends everything it has
//      of those sizes. Proven per (hub, product, size) and remembered
//      (/refill_engine/hub3Pull/proven) so the proof outlives the ledger window.
//   3. Hub 3 has only 1 of a size, has not sold that product in `longTimeDays`,
//      and the Marathon side has 0 of it with REAL DEMAND (in `demandDays`: a
//      sale of that size at the hub, or a hub ← Central request for it that
//      Central refused, withdrew for lack of stock, or still holds open) →
//      Hub 3 sends that last 1.
//
// A DECLINED OR SHORT-SENT SIZE (hub3PullSend) cancels that line, never counts
// toward Hub 3's 3-rejects write-off (it carries a cancelReason), and is not
// asked again until Hub 3's stock of that size CHANGES: its count differs from
// the count recorded when Hub 3 answered, or a movement touched the cell after.
//
// ZERO-SIZE RULE (Junid, 6 Dec 2026 16:06 — "it should ask for sizes it doesn't
// have entirely ... strip those sizes away from Hub 3 and bring them here"):
//   The hub holds the product (≥ 1 unit of any size; the one hub chosen for
//   it, never both) and has 0 of a size that Hub 3 has, and Central's
//   available stock of that size is 0 → ask Hub 3 for EVERYTHING it may give
//   of that size (after website reservations and units promised to other
//   open rows), up to the hub's normal deficit (its target), even when Hub 3
//   holds only 1. No 30-day product-sale check, no "Hub 3 hasn't sold it"
//   check, no per-size demand check. Recorded as step 4 (evidence
//   hub_has_none). Raised first within each hub's maxPerHub cap.
//   An open step 1/2/3 row on such a cell that asks for less (raised by the
//   old rules before this one) is withdrawn (superseded_zero_size) and raised
//   again for the full amount — only when the new row fits the cap.
//   Sizes the hub DOES hold keep steps 1/2/3 unchanged.
//   /config/refillEngine/hub3Pull.zeroSize: "off" (default) | "shadow" (the
//   list it would raise, at /refill_engine/hub3Pull/zeroShadow; the old rules
//   decide those cells meanwhile) | "live".
//
// PINE WALL (lib/hub3-pine-guard.cjs, the one list both legs read): a product
// the Pine designer move has moved, or has an open row for, is never asked by
// ANY rule here, and an open row for it is withdrawn (pine_designer_product).
//
// CENTRAL COMES FIRST, LATER TOO: an open, untouched Hub 3 row whose cell
// Central can now supply is withdrawn (cancelReason central_has_stock), so the
// normal Central leg takes over on the next scan.

"use strict";

const { encodeSizeKey, policyCategoryKey } = require("./refill-engine.cjs");
const { hub3PineGuard } = require("./hub3-pine-guard.cjs");

const HUB3 = "hub3";
const DESTS = Object.freeze(["hub1", "hub2"]);
// Junid's seven-category sneaker group (soccer boots are not in it).
const SNEAKER_KEYS = Object.freeze(["boots", "designer-shoes", "kids-shoes", "loafers", "running-shoes", "slides", "sneakers"]);
const VIA = "hub3_pull";
const DECLINE_REASON = "hub3_declined";
const CENTRAL_FIRST_REASON = "central_has_stock";
const PROVEN_PATH = "refill_engine/hub3Pull/proven";
const SHADOW_PATH = "refill_engine/hub3Pull/shadow";
const ZERO_SHADOW_PATH = "refill_engine/hub3Pull/zeroShadow";
const ZERO_STEP = 4;
const ZERO_EVIDENCE = "hub_has_none";
const SUPERSEDED_REASON = "superseded_zero_size";
const PINE_REASON = "pine_designer_product";
// The open Hub 3 rows, mirrored small so the Hub 3 tab never downloads the
// whole /refill_requests node: rebuilt by every scan, entry removed on answer.
const OPEN_PATH = "refill_engine/hub3Pull/open";
// maxPerHub (Junid, 5 Dec 2026 17:50): at most 40 new requests per scan for
// Hub 1 AND 40 for Hub 2, counted separately — one hub never uses the other's
// share. It replaced a single maxPerRun of 40 shared by both hubs; a config
// still carrying only maxPerRun applies that number to each hub.
const DEFAULTS = Object.freeze({ mode: "off", longTimeDays: 30, demandDays: 30, maxPerHub: 40 });
const DAY = 864e5;
// A Hub 3 send claim (hub3PullSend) younger than this is live; older is abandoned.
const CLAIM_MS = 2 * 60e3;
const claimLive = (r, nowMs) => !!(r && r.hub3Sending && nowMs - tsMs(r.hub3Sending.at) < CLAIM_MS);
// Central → hub request outcomes that ARE demand (an allowlist): a person at
// Central refused it (cancelled with no reason — handled inline), or the engine
// withdrew it because Central had none to give.
const CENTRAL_SHORT = new Set(["awaiting_upstream", "unfillable", "first_batch_central_declined"]);

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) ? Number(v) : 0);
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const isNode = (v) => !!v && typeof v === "object";   // a stock product node: object, or an array when RTDB sees integer size keys
const tsMs = (v) => { const t = typeof v === "number" ? v : Date.parse(v || ""); return Number.isFinite(t) ? t : 0; };

// ledgerDays: the scan's movement window. A lookback longer than the ledger
// cannot be proven from it ("no sale seen" would only mean "not in the slice"),
// so both day thresholds are clamped inside it.
function hub3PullConfig(config, ledgerDays = 45) {
  const c = isObj(config?.hub3Pull) ? config.hub3Pull : {};
  const mode = c.mode === "live" || c.mode === "shadow" ? c.mode : "off";
  const pos = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  const nonNeg = (v, d) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);
  return {
    mode,
    zeroSize: c.zeroSize === "live" || c.zeroSize === "shadow" ? c.zeroSize : "off",
    longTimeDays: Math.min(pos(c.longTimeDays, DEFAULTS.longTimeDays), Math.max(ledgerDays - 1, 1)),
    demandDays: Math.min(pos(c.demandDays, DEFAULTS.demandDays), Math.max(ledgerDays - 1, 1)),
    maxPerHub: Object.fromEntries(DESTS.map((d) => [d,
      // 0 is allowed here: that hub gets no new Hub 3 requests this scan.
      Math.floor(nonNeg(isObj(c.maxPerHub) ? c.maxPerHub[d] : undefined, pos(c.maxPerRun, DEFAULTS.maxPerHub)))])),
  };
}

function isSneaker(product) {
  if (!product) return false;
  const key = policyCategoryKey(product);
  return !!key && SNEAKER_KEYS.includes(key);
}

const isHub3PullRow = (r) => !!r && isObj(r.createdFrom) && r.createdFrom.via === VIA;
const cellQ = (stock, loc, pid, sk) => num(stock?.[loc]?.[pid]?.[sk]?.qty);

// Units held for website orders at a shelf: /online_reservations/{pid}/{sizeKey}/{orderId}.locs[loc].
// The engine (encodeSizeKey) and the client cell key (stockCellKey) fold
// "Free Size" differently ("Free_Size" vs "_"); a reservation row may be keyed
// either way, so both are read as one size.
const foldKey = (k) => (k === "Free_Size" || k === "Free Size" ? "_" : String(k));
function reservedAt(reservations, pid, sk, loc) {
  const bySize = reservations?.[pid];
  if (!isNode(bySize)) return 0;   // integer size keys → RTDB hands back an array
  let t = 0;
  for (const [k, byOrder] of Object.entries(bySize)) {
    if (foldKey(k) !== foldKey(sk) || !isObj(byOrder)) continue;
    for (const row of Object.values(byOrder)) if (isObj(row) && isObj(row.locs)) t += Math.max(num(row.locs[loc]), 0);
  }
  return t;
}

// Ledger helpers. A sale is a `sold` row FROM the location.
const isSaleAt = (m, loc) => m && m.type === "sold" && m.from === loc;
const touches = (m, loc) => m && (m.from === loc || m.to === loc);

/**
 * snapshot: {
 *   nowMs, config,                      // /config/refillEngine (hub3Pull block inside)
 *   products, stock,                    // RAW stock for hub1, hub2, hub3, central
 *   candidates,                         // engine plan.hub3PullCandidates: [{ dest, pid, size, sizeKey, have, target, deficit }]
 *   refillRequests, openIndex, movements,
 *   reservations,                       // { [pid]: /online_reservations/{pid} } for candidate pids
 *   proven,                             // /refill_engine/hub3Pull/proven
 * }
 * → { mode, intents, withdrawals, provenWrites, skipped, considered }
 */
function planHub3Pull(snapshot) {
  const { nowMs, config, products = {}, stock = {}, candidates = [], refillRequests = {}, openIndex = {}, movements = [], reservations = {}, proven = {}, ledgerDays = 45, idle = false,
    // CENTRAL RECEIVE HOLD (S125, automatic and per product): a product received into
    // Central in the last 2 h has a temporarily high Central cell. holdPids = those
    // products: the central_has_stock WITHDRAWAL of an open Hub 3 row for one stays off
    // (the row stays inbound; the normal withdrawal happens once the window passes) and
    // Hub 3 does not pull it. holdCells = Set of "source|pid|sizeKey" cells Central's
    // distribution credited for such a product: a Hub 3 cell in it is not pulled from.
    // Defaults: no change.
    holdCells = new Set(), holdPids = new Set() } = snapshot;
  const cfg = hub3PullConfig(config, ledgerDays);
  const staleMs = (num(config?.staleIntentHours) || 48) * 3600e3;
  const nowIso = new Date(nowMs).toISOString();
  const skipped = {};
  const skip = (why) => { skipped[why] = (skipped[why] || 0) + 1; };

  const centralAvail = (pid, sk) => cellQ(stock, "central", pid, sk) - reservedAt(reservations, pid, sk, "central");

  // ── what Hub 3 has already promised: open locks sourced from Hub 3, and open Hub 3 rows ──
  const hub3Promised = new Map();
  const bump = (m, k, q) => m.set(k, (m.get(k) || 0) + q);
  for (const byPid of Object.values(openIndex || {})) {
    for (const [pid, bySize] of Object.entries(byPid || {})) {
      for (const [sk, e] of Object.entries(bySize || {})) if (e && e.source === HUB3) bump(hub3Promised, `${pid}|${sk}`, Math.max(num(e.qty) || 1, 1));
    }
  }
  const openPullByCell = new Map();       // dest|pid|sk → [id, row]
  const openPullHubOfPid = new Map();     // pid → dest of an open row
  const lastAnswerByCell = new Map();     // dest|pid|sk → the latest answered Hub 3 row
  const fulfilledPulls = [];
  for (const [id, r] of Object.entries(refillRequests || {})) {
    if (!isHub3PullRow(r) || r.shadow || !r.productId || r.size == null) continue;
    const sk = encodeSizeKey(r.size);
    const key = `${r.requestingLocation}|${r.productId}|${sk}`;
    if (r.status === "open") {
      openPullByCell.set(key, [id, r]);
      openPullHubOfPid.set(r.productId, r.requestingLocation);
      bump(hub3Promised, `${r.productId}|${sk}`, Math.max(num(r.qty) || 1, 1));
      continue;
    }
    const answered = (r.status === "cancelled" && r.cancelReason === DECLINE_REASON) || (r.status === "fulfilled" && r.hub3Short === true);
    if (answered) {
      const prev = lastAnswerByCell.get(key);
      if (!prev || tsMs(r.hub3DecidedAt) > tsMs(prev.r.hub3DecidedAt)) lastAnswerByCell.set(key, { id, r });
    }
    if (r.status === "fulfilled" && num(r.sentQty) > 0) fulfilledPulls.push({ id, r, sk, at: tsMs(r.hub3DecidedAt || r.fulfilledAt || r.resolvedAt) });
  }
  const guard = hub3PineGuard({ refillRequests, movements });
  // The hub "holds" the product: at least one unit of any size there.
  // A product node whose size keys are small integers ("6"…"11") comes back
  // from RTDB as an ARRAY, not an object — both are read the same way here.
  const holds = (loc, pid) => isNode(stock?.[loc]?.[pid]) && Object.values(stock[loc][pid]).some((cell) => num(cell?.qty) > 0);
  const hub3Avail = (pid, sk) => cellQ(stock, HUB3, pid, sk) - reservedAt(reservations, pid, sk, HUB3) - (hub3Promised.get(`${pid}|${sk}`) || 0);

  // ── ledger digests ──
  const hub3LastSale = new Map();          // pid → last Hub 3 sale ms (any size)
  const hub3SalesOfPid = new Map();        // pid → [ms]
  const destSales = new Map();             // dest|pid|sk → [ms]
  const destSalesOfPid = new Map();        // dest|pid → count (window)
  const destSalesTs = new Map();           // dest|pid → [ms]
  const hub3CellMoves = new Map();         // pid|sk → [{ ms, id }]
  for (const m of movements || []) {
    if (!m || !m.productId) continue;
    const ms = tsMs(m.ts || m.appliedAt);
    const sk = encodeSizeKey(m.size);
    if (isSaleAt(m, HUB3)) {
      if (ms > (hub3LastSale.get(m.productId) || 0)) hub3LastSale.set(m.productId, ms);
      (hub3SalesOfPid.get(m.productId) || hub3SalesOfPid.set(m.productId, []).get(m.productId)).push(ms);
    }
    for (const d of DESTS) {
      if (isSaleAt(m, d)) {
        const k = `${d}|${m.productId}|${sk}`;
        (destSales.get(k) || destSales.set(k, []).get(k)).push(ms);
        bump(destSalesOfPid, `${d}|${m.productId}`, 1);
        (destSalesTs.get(`${d}|${m.productId}`) || destSalesTs.set(`${d}|${m.productId}`, []).get(`${d}|${m.productId}`)).push(ms);
      }
    }
    if (touches(m, HUB3)) {
      const k = `${m.productId}|${sk}`;
      (hub3CellMoves.get(k) || hub3CellMoves.set(k, []).get(k)).push({ ms, id: m.movementId || m.id || null, refillId: m.link?.refillId || null });
    }
  }

  // ── STEP 2 proof: the hub sold a pulled size before Hub 3 sold its own of the product ──
  const provenWrites = {};
  const isProven = (dest, pid, sk) => !!(proven?.[dest]?.[pid]?.[sk]) || !!provenWrites[`${dest}/${pid}/${sk}`];
  for (const { id, r, sk, at } of fulfilledPulls) {
    const dest = r.requestingLocation;
    if (!DESTS.includes(dest) || !at || isProven(dest, r.productId, sk)) continue;
    // The pulled unit itself must have sold: more sales of the size after the
    // send than the hub held when the ask was raised (its own older units first).
    const heldBefore = Math.max(Math.floor(num(r.createdFrom?.destHave)), 0);
    const after = (destSales.get(`${dest}|${r.productId}|${sk}`) || []).filter((t) => t > at).sort((a, b) => a - b);
    const firstDestSale = after[heldBefore];
    if (!firstDestSale) continue;
    const hub3SoldFirst = (hub3SalesOfPid.get(r.productId) || []).some((t) => t > at && t < firstDestSale);
    if (hub3SoldFirst) continue;
    provenWrites[`${dest}/${r.productId}/${sk}`] = { at: new Date(firstDestSale).toISOString(), requestId: id, recordedAt: nowIso };
  }

  // ── real demand at the hub for one cell (step 3) ──
  const demandFrom = nowMs - cfg.demandDays * DAY;
  const centralRowsByCell = new Map();
  for (const r of Object.values(refillRequests || {})) {
    if (!r || r.shadow || !DESTS.includes(r.requestingLocation) || !r.productId || r.size == null || isHub3PullRow(r)) continue;
    const k = `${r.requestingLocation}|${r.productId}|${encodeSizeKey(r.size)}`;
    (centralRowsByCell.get(k) || centralRowsByCell.set(k, []).get(k)).push(r);
  }
  const realDemand = (dest, pid, sk) => {
    if ((destSales.get(`${dest}|${pid}|${sk}`) || []).some((t) => t >= demandFrom)) return "sale";
    for (const r of centralRowsByCell.get(`${dest}|${pid}|${sk}`) || []) {
      const src = (isObj(r.createdFrom) && r.createdFrom.source) || r.source || "central";
      if (src !== "central") continue;
      if (tsMs(r.createdAt) < demandFrom && tsMs(r.resolvedAt) < demandFrom) continue;
      if (r.status === "open") return "waiting_on_central";
      if (r.status === "cancelled" && !r.cancelReason) return "central_rejected";          // a person at Central said no
      if (r.status === "cancelled" && CENTRAL_SHORT.has(r.cancelReason)) return `central_${r.cancelReason}`;
    }
    return null;
  };

  // ── re-ask gate after a decline / short send ──
  const answeredBlocks = (dest, pid, sk) => {
    const hit = lastAnswerByCell.get(`${dest}|${pid}|${sk}`);
    if (!hit) return false;
    const { id, r } = hit;
    const at = tsMs(r.hub3DecidedAt);
    const qtyThen = num(r.hub3QtyAfter);
    if (cellQ(stock, HUB3, pid, sk) !== qtyThen) return false;                       // count changed
    // The send itself (movement linked to this request) is not a change.
    const moved = (hub3CellMoves.get(`${pid}|${sk}`) || []).some((mv) => mv.ms > at && mv.refillId !== id && mv.id !== `h3p_${id}`);
    return !moved;
  };

  // ── A ROW WHOSE SEND LANDED BUT WAS NEVER CLOSED (hub3PullSend crashed between
  // the movement and the close): the ledger is the truth — it is closed as sent
  // with the ledger's quantity, never withdrawn as if unanswered.
  const sentByRefill = new Map();
  for (const m of movements || []) {
    const rid = m && m.link && m.link.refillId;
    if (rid && m.from === HUB3 && (m.type === "transfer_out" || m.type === "transfer_in")) sentByRefill.set(String(rid), Math.max(num(m.qty), 1));
  }
  const finalize = [];
  for (const [, [id, r]] of openPullByCell) {
    if (sentByRefill.has(id) && !claimLive(r, nowMs)) finalize.push({ refillId: id, qty: sentByRefill.get(id), pid: r.productId, size: r.size });
  }

  // ── withdraw open, untouched Hub 3 rows that should no longer be answered ──
  //   central_has_stock  Central can supply again (Central comes first)
  //   no_longer_needed   the hub got the units another way, or reached its target
  //   hub3_empty         Hub 3's count of the size is gone
  //   hub3_unanswered    open longer than staleIntentHours (the engine stops
  //                      counting it as inbound then); the next scan re-decides
  const withdrawals = [];
  for (const [key, [id, r]] of openPullByCell) {
    const [dest, pid, sk] = key.split("|");
    if (num(r.sentQty) > 0 || r.picking || claimLive(r, nowMs) || sentByRefill.has(id)) continue;
    const destNow = Math.max(cellQ(stock, dest, pid, sk), 0);
    const cf = isObj(r.createdFrom) ? r.createdFrom : {};
    const asked = Math.max(Math.floor(num(r.qty)), 1);
    let why = null;
    if (guard.pineTouched.has(pid)) why = PINE_REASON;
    else if (!holdPids.has(pid) && centralAvail(pid, sk) > 0) why = CENTRAL_FIRST_REASON;
    else if ((cf.target != null && destNow >= num(cf.target)) || destNow - Math.max(num(cf.destHave), 0) >= asked) why = "no_longer_needed";
    else if (cellQ(stock, HUB3, pid, sk) <= 0) why = "hub3_empty";
    else if (nowMs - tsMs(r.createdAt) > staleMs) why = "hub3_unanswered";
    if (why) withdrawals.push({ refillId: id, dest, pid, sizeKey: sk, cancelReason: why });
  }

  // ── one hub per product ──
  const candByPid = new Map();
  for (const c of candidates || []) {
    if (!c || !DESTS.includes(c.dest) || !c.pid) continue;
    (candByPid.get(c.pid) || candByPid.set(c.pid, []).get(c.pid)).push(c);
  }
  const hubFor = (pid, cands) => {
    const open = openPullHubOfPid.get(pid);
    if (open) return open;
    const hubs = [...new Set(cands.map((c) => c.dest))];
    if (hubs.length === 1) return hubs[0];
    const seatedAt = hubs.filter((h) => isNode(stock?.[h]?.[pid]) && Object.values(stock[h][pid]).some((cell) => cell != null));
    if (seatedAt.length === 1) return seatedAt[0];
    const sales = (h) => destSalesOfPid.get(`${h}|${pid}`) || 0;
    return hubs.sort((a, b) => sales(b) - sales(a) || a.localeCompare(b))[0];
  };

  const intents = [];
  const zeroShadow = [];
  let considered = 0;
  // Idle (leg off or Hub 3 paused): nothing is raised this scan, so nothing
  // may be superseded either — a withdrawn row would never be replaced.
  const zeroOn = cfg.zeroSize !== "off" && !idle;
  // An open step 1/2/3 row on a cell the zero-size rule now owns, asking for
  // less than the rule would: superseded (withdrawn + raised again in full).
  // The engine sees the open row as inbound, so the cell is not a candidate
  // while it stands — it is judged here, from the row.
  const withdrawing = new Set(withdrawals.map((w) => w.refillId));
  if (zeroOn) {
    for (const [key, [id, r]] of openPullByCell) {
      const [dest, pid, sk] = key.split("|");
      if (withdrawing.has(id) || num(r.createdFrom?.step) === ZERO_STEP) continue;
      if (num(r.sentQty) > 0 || r.picking || claimLive(r, nowMs) || sentByRefill.has(id)) continue;
      const product = products?.[pid];
      if (!isSneaker(product) || product?.deactivated || guard.pineTouched.has(pid)) continue;
      if (cellQ(stock, dest, pid, sk) > 0 || !holds(dest, pid) || centralAvail(pid, sk) > 0) continue;
      // CENTRAL RECEIVE HOLD: no bigger replacement from a Hub 3 cell Central fed, or for a product being received.
      if ((holdCells.size && holdCells.has(`${HUB3}|${pid}|${sk}`)) || (holdPids.size && holdPids.has(pid))) continue;
      const asked = Math.max(Math.floor(num(r.qty)), 1);
      const target = Math.floor(num(r.createdFrom?.target));
      if (!(target > 0)) continue;
      const free = hub3Avail(pid, sk) + asked;               // its own promise freed
      const qty = Math.min(target, free);
      if (!(qty > asked)) continue;
      const intent = {
        dest, source: HUB3, productId: pid, size: r.size, sizeKey: sk, qty, step: ZERO_STEP,
        hub3Have: cellQ(stock, HUB3, pid, sk), hub3Free: free, destHave: 0, target, deficit: target,
        hub3LastSaleAt: hub3LastSale.get(pid) ? new Date(hub3LastSale.get(pid)).toISOString() : null,
        evidence: ZERO_EVIDENCE, supersedes: id, supersededQty: asked,
      };
      if (cfg.zeroSize === "live") { bump(hub3Promised, `${pid}|${sk}`, qty - asked); intents.push(intent); }
      else zeroShadow.push(intent);
    }
  }
  for (const [pid, cands] of candByPid) {
    const product = products?.[pid];
    if (!isSneaker(product)) { skip("not_sneaker_group"); continue; }
    if (product?.deactivated) { skip("deactivated"); continue; }
    if (guard.pineTouched.has(pid)) { skip(PINE_REASON); continue; }
    const dest = hubFor(pid, cands);
    for (const c of cands) {
      if (c.dest !== dest) { skip("other_marathon_hub"); continue; }
      considered++;
      const sk = c.sizeKey || encodeSizeKey(c.size);
      const deficit = Math.floor(num(c.deficit));
      if (deficit <= 0) { skip("no_deficit"); continue; }
      if (openPullByCell.has(`${dest}|${pid}|${sk}`)) { skip("already_open"); continue; }
      if (centralAvail(pid, sk) > 0) { skip("central_has_stock"); continue; }
      // CENTRAL RECEIVE HOLD: Hub 3's units here were credited by Central's distribution
      // this session; they may still be in boxes. Not pulled from, takes no hub slot.
      if (holdCells.size && holdCells.has(`${HUB3}|${pid}|${sk}`)) { skip("hub3_received_from_central_this_session"); continue; }
      // A product Central is receiving right now: its Central cell may still read 0 (not scanned in yet)
      // while the wizard is about to send it to the hubs. No Hub 3 pull for it until the session closes.
      if (holdPids.size && holdPids.has(pid)) { skip("central_receiving_this_product"); continue; }
      const h3 = hub3Avail(pid, sk);
      if (h3 <= 0) { skip("hub3_none"); continue; }
      if (answeredBlocks(dest, pid, sk)) { skip("hub3_answered_no_change"); continue; }
      const destHave = Math.max(cellQ(stock, dest, pid, sk), 0);
      let step = null, give = 0, evidence = null;
      // ZERO-SIZE RULE: the hub holds the product, has none of this size,
      // Central has none (checked above), Hub 3 has some → all of it, up to the
      // deficit. Shadow: recorded only; the old rules below decide the cell.
      const zero = zeroOn && destHave === 0 && holds(dest, pid);
      if (zero && cfg.zeroSize === "shadow") {
        zeroShadow.push({
          dest, source: HUB3, productId: pid, size: c.size, sizeKey: sk, qty: Math.min(deficit, h3), step: ZERO_STEP,
          hub3Have: cellQ(stock, HUB3, pid, sk), hub3Free: h3, destHave, target: num(c.target), deficit, evidence: ZERO_EVIDENCE,
        });
      }
      if (zero && cfg.zeroSize === "live") { step = ZERO_STEP; give = h3; evidence = ZERO_EVIDENCE; }
      else if (isProven(dest, pid, sk)) { step = 2; give = h3; evidence = "hub sold a pulled size first"; }
      else if (h3 >= 2) {
        // Step 1 moves stock only toward Marathon demand (dry run, 5 Dec 2026:
        // 29 of 272 step-1 lines went to a hub that had not sold the product in
        // 30 days — 6 of them were selling at Hub 3). The hub sold the product
        // (any size) in demandDays, or this size has a real Central ask.
        const hubSold = (destSalesTs.get(`${dest}|${pid}`) || []).some((t) => t >= demandFrom);
        const demand = hubSold ? "hub_sold_product" : realDemand(dest, pid, sk);
        if (!demand) { skip("step1_no_hub_demand"); continue; }
        step = 1; give = 1; evidence = demand;
      }
      else {
        const lastSale = hub3LastSale.get(pid) || 0;
        const quiet = !lastSale || nowMs - lastSale >= cfg.longTimeDays * DAY;
        const demand = destHave === 0 ? realDemand(dest, pid, sk) : null;
        if (!quiet) { skip("step3_hub3_sold_recently"); continue; }
        if (destHave > 0) { skip("step3_hub_not_empty"); continue; }
        const otherHub = dest === "hub1" ? "hub2" : "hub1";
        if (cellQ(stock, otherHub, pid, sk) > 0) { skip("step3_other_hub_has_it"); continue; }
        if (!demand) { skip("step3_no_real_demand"); continue; }
        step = 3; give = 1; evidence = demand;
      }
      const qty = Math.min(deficit, give);
      if (qty <= 0) { skip("nothing_to_give"); continue; }
      bump(hub3Promised, `${pid}|${sk}`, qty);
      intents.push({
        dest, source: HUB3, productId: pid, size: c.size, sizeKey: sk, qty, step,
        hub3Have: cellQ(stock, HUB3, pid, sk), hub3Free: h3, destHave, target: num(c.target), deficit,
        hub3LastSaleAt: hub3LastSale.get(pid) ? new Date(hub3LastSale.get(pid)).toISOString() : null,
        ...(evidence ? { evidence } : {}),
      });
    }
  }
  // Zero-size rows first (Junid, 6 Dec), then step 2 (proven demand), then by
  // product/size — deterministic.
  const rank = (i) => (i.step === ZERO_STEP ? 2 : i.step === 2 ? 1 : 0);
  const order = (a, b) => (rank(b) - rank(a))
    || String(a.productId).localeCompare(String(b.productId)) || String(a.sizeKey).localeCompare(String(b.sizeKey))
    || String(a.dest).localeCompare(String(b.dest));
  intents.sort(order);
  zeroShadow.sort(order);
  // The cap, per hub: each hub's first maxPerHub[hub] in that order.
  const taken = { hub1: 0, hub2: 0 };
  const cappedByHub = { hub1: 0, hub2: 0 };
  const kept = [];
  for (const i of intents) {
    if (taken[i.dest] < cfg.maxPerHub[i.dest]) { taken[i.dest]++; kept.push(i); } else cappedByHub[i.dest]++;
  }
  const capped = cappedByHub.hub1 + cappedByHub.hub2;
  // A superseding row that fits the cap withdraws the row it replaces (the
  // apply path raises it only once that withdrawal has committed).
  for (const i of kept) if (i.supersedes) withdrawals.push({ refillId: i.supersedes, dest: i.dest, pid: i.productId, sizeKey: i.sizeKey, cancelReason: SUPERSEDED_REASON });
  return { mode: cfg.mode, config: cfg, intents: kept, capped, cappedByHub, withdrawals, finalize, provenWrites, skipped, considered, zeroShadow,
    pineExcluded: [...guard.pineTouched.keys()].sort() };
}

/** The mirror entry the Hub 3 tab reads for one open row (pure). */
function openMirrorEntry(r) {
  return { dest: r.requestingLocation, productId: r.productId, size: r.size == null ? "" : String(r.size), qty: Math.max(Math.floor(num(r.qty)), 1),
    step: num(r.createdFrom?.step) || null, createdAt: r.createdAt || null };
}

/** The live /refill_requests row for one intent (pure). The scan is its only requester. */
function pullRequestRecord({ intent, startedAt, runId }) {
  return {
    productId: intent.productId, size: intent.size, qty: intent.qty, requestingLocation: intent.dest,
    status: "open", source: HUB3,
    createdFrom: { engine: true, runId, source: HUB3, via: VIA, step: intent.step, destHave: num(intent.destHave), target: num(intent.target), ...(intent.evidence ? { evidence: intent.evidence } : {}), ...(intent.supersedes ? { supersedes: intent.supersedes } : {}) },
    requestSource: "scan",
    createdAt: startedAt,
  };
}

/**
 * Transaction body for one Hub 3 answer on one request (hub3PullSend). Pure.
 * send: units Hub 3 sends (0 = reject). Returns the new row, or undefined to abort.
 */
function answerTxn(cur, { send, nowIso, uid, hub3QtyAfter, movementId }) {
  if (cur == null) return null;   // cold pass — the caller pre-reads
  if (!isHub3PullRow(cur) || cur.status !== "open") return undefined;
  const asked = Math.max(Math.floor(num(cur.qty)), 1);
  const n = Math.max(0, Math.min(Math.floor(num(send)), asked));
  const base = { ...cur, hub3DecidedAt: nowIso, hub3DecidedBy: uid || null, hub3QtyAfter: num(hub3QtyAfter), resolvedAt: nowIso };
  delete base.hub3Sending;
  if (n === 0) return { ...base, status: "cancelled", cancelReason: DECLINE_REASON, rejectedBy: "hub3" };
  return {
    ...base, status: "fulfilled", sentQty: n, fulfilledQty: n, fulfilledAt: nowIso, fulfilledBy: uid || null,
    ...(movementId ? { movementId } : {}),
    ...(n < asked ? { hub3Short: true } : {}),
  };
}

module.exports = {
  HUB3, DESTS, SNEAKER_KEYS, VIA, CLAIM_MS, ZERO_STEP, ZERO_EVIDENCE, ZERO_SHADOW_PATH, SUPERSEDED_REASON, PINE_REASON, claimLive, DECLINE_REASON, CENTRAL_FIRST_REASON, PROVEN_PATH, SHADOW_PATH, OPEN_PATH, DEFAULTS, openMirrorEntry,
  hub3PullConfig, isSneaker, isHub3PullRow, reservedAt, planHub3Pull, pullRequestRecord, answerTxn,
};
