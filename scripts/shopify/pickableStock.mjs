// ─── WHAT THE WEBSITE MAY COUNT: pieces a shop or hub can actually pick ──────
//
// Junid, 24 Nov 2026 (docs/audits/web-unavailable-2026-11-24/REPORT.md). Since
// order #1768, 231 of 1,285 website lines were rejected at least once, and 46
// of the failures were the SAME size sold again from a shelf that had already
// said "not here": a hub's Out of Stock or a shop's Not found on a website pick
// changed nothing, so the app went on showing the piece and the website went
// on selling it.
//
// THE RULE. When a place rejects a website pick, the pieces the app shows at
// that one cell (product, size, place) are NOT counted for the website and are
// NOT routed to, until something touches the cell again: a sale, a delivery, a
// transfer, a count. Any of those means a person handled that shelf after the
// rejection, and the count is trusted again. Nothing here changes a count:
// stock still leaves a location only through a sale. The hold is a note beside
// the stock, read by the two things that promise a piece to a web customer
// (the website quantity and the order router).
//
//   /online_cell_holds/{pid}/{sizeKey}/{locationId} =
//       { at, kind: "hub_out_of_stock" | "shop_not_found", orderId, line, qty?, by? }
//
// `at` is server time. The hold STANDS while the cell still shows a piece and
// its own `updatedAt` stamp (written by every stock movement) is not later
// than `at`. It needs no clean-up to stop applying: the next movement on the
// cell ends it by itself. cell-holds.mjs --prune removes the dead rows.
//
// Kill switch: /config/onlineOrders/pickable/holdsOff = true (read by every
// tick; a long-running process picks it up within a minute).
//
// THE OLD SINGLE PIECE WITH NOTHING BEHIND IT (Junid's rule, 24 Nov 2026 — it
// REPLACES the 14-day Marathon PE "lone stale piece" rule PR #980 shipped, which
// took 249 sizes off sale in Black Friday week). A size stops being sold on the
// website only when ALL of these hold:
//   1. every place that holds it shows a SINGLE piece;
//   2. each of those pieces has been untouched for `days` or more (60);
//   3. there is no refill pipeline behind it: nothing at Central, at a hub, in
//      a stockroom or in transit. (An open refill request with nothing behind
//      it has nothing to send, and one already sent shows as stock in transit
//      or as a movement on the shelf — which ends rule 2 by itself — so the
//      request list is not read; that keeps this module out of request data.)
// A place is "a shop" when it is in SHOP_LOCATIONS; any other location holding
// a piece is the pipeline. Measured (docs/audits/web-unavailable-2026-11-24,
// "Single pieces by time untouched"): a lone piece fails 12% of the time when
// it moved in the last 14 days and about 40% from 14 days on, with no further
// rise at 60 or 90 — so 60 days is not a sharper line than 14; what makes this
// rule narrow is conditions 1 and 3, which leave the piece on sale whenever
// any other piece or any refill could still serve the order.
// It comes back by itself the moment a shelf is touched or stock arrives.
// Such a piece is not COUNTED for the website; routing still sends to it (a
// doubtful shelf is asked last, routing.mjs).
//   /config/onlineOrders/pickable/oldSingle = { off?: true, days?: 60 }
//
// PURE. The readers are at the bottom; a failed read never stops a push or a
// route (the hold is then not applied — today's behaviour — and it is logged).

export const CELL_HOLDS_PATH = "online_cell_holds";
export const PICKABLE_CONFIG_PATH = "config/onlineOrders/pickable";
// Website rejections write the first three; every other rejection (a store customer's order Out of Stock, a refill
// refused, a display check's No Stock, …) writes its own kind (functions/lib/shelf-rejects.cjs, Junid 24 Nov 2026
// evening). Every kind holds the shelf the same way: until it next moves or is checked.
export const HOLD_KINDS = Object.freeze(["hub_out_of_stock", "shop_not_found", "shelf_check", "store_order_oos", "shop_refill_rej", "stock_depleted", "refill_refused", "display_no_stock"]);

/** Units a stock cell shows (a bare number is tolerated for old data). */
export const cellQty = (cell) => Math.max(0, Number(cell !== null && typeof cell === "object" ? cell.qty : cell) || 0);

/** When the cell last moved, in ms; null when it carries no stamp. */
export function cellStampMs(cell) {
  const t = cell !== null && typeof cell === "object" ? Date.parse(cell.updatedAt) : NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * Does this hold still take the cell's pieces off the website?
 * Not when the cell is empty (nothing to hide) or has moved since the rejection.
 * A cell with no stamp at all has never been moved by the ledger: the hold stands.
 */
export function holdStands(hold, cell) {
  const at = Number(hold?.at);
  if (!Number.isFinite(at) || at <= 0) return false;
  if (cellQty(cell) <= 0) return false;
  const stamp = cellStampMs(cell);
  return stamp == null || stamp <= at;
}

/** /config/onlineOrders/pickable → the rules in force. Absent = the defaults. */
export const OLD_SINGLE_DEFAULT = Object.freeze({ days: 60 });
/** The places a customer-facing piece sits on a floor. Anything else holding a piece is the refill pipeline. */
export const SHOP_LOCATIONS = Object.freeze(["marathon-pe", "trophy", "concrete", "marathon-pine"]);

export function rulesFrom(config) {
  const c = config && typeof config === "object" ? config : {};
  const os = c.oldSingle && typeof c.oldSingle === "object" ? c.oldSingle : {};
  const days = Number(os.days);
  return {
    holds: c.holdsOff !== true,
    // Retired 24 Nov 2026 (see the header). The key stays so an old caller reads "no such rule".
    staleSingle: null,
    oldSingle: os.off === true ? null : { days: Number.isFinite(days) && days >= 1 ? days : OLD_SINGLE_DEFAULT.days },
    routableOnly: c.unroutableOff !== true,
    // Website-sellable quantity (S76, Junid 13 Dec 2026) — see "WHAT THE WEBSITE MAY SELL" below.
    sellable: sellableRulesFrom(c.sellable),
  };
}

// ── ONLY WHAT A ROUTE CAN PICK (Junid's brief of 30 Nov 2026, JOB 3) ─────────
// The website was told every piece at every shop and hub, but the order router only ever sends a line along its chain
// (onlineOrders/routing.mjs): footwear → Hub 1, Hub 2, Hub 3, Central; everything else → Marathon PE, Trophy, Hub 2,
// Concrete, Pine, Central. A sneaker on a shop floor (a display pair) or a T-shirt at Hub 1 / Hub 3 was sold on the
// website and then "routed nowhere": since order #1768, 33 lines on 31 orders, 14 of them after the 24 Nov fixes went
// live (docs/audits/web-unavailable-2026-11-30). Such pieces are NOT counted for the website. Nothing here changes a
// count, a deduction, a refill or a request: the cell keeps its number; only the website quantity leaves it out, exactly
// as the router already does.
//   footwear = the catalogue says so (src/utils/footwearLine.js productIsFootwear), passed in by the caller; null (the
//              product could not be read) → nothing is left out (today's behaviour, fail open).
// Kill switch: /config/onlineOrders/pickable/unroutableOff = true.
export const FOOTWEAR_ROUTE_LOCATIONS = Object.freeze(["hub1", "hub2", "hub3", "marathon-pe", "trophy", "concrete", "marathon-pine", "central"]); // shops since 1 Dec 2026 (routing.mjs)
export const OTHER_ROUTE_LOCATIONS = Object.freeze(["marathon-pe", "trophy", "hub2", "concrete", "marathon-pine", "central"]);

/**
 * One product's stock tree without the cells no route picks from. PURE.
 * → { tree, hidden: [{ loc, sizeKey, qty, why: "unroutable" }] }; `tree` is the input itself when nothing is hidden.
 */
export function routableTree(tree, pid, footwear, rules = rulesFrom(null), { centralOff = false } = {}) {
  const hidden = [];
  if (!tree || !rules?.routableOnly || (footwear !== true && footwear !== false)) return { tree, hidden };
  // Central is a route step only while the router may use it (/config/onlineOrders/routing/centralOff, routing.mjs).
  const allowed = new Set((footwear ? FOOTWEAR_ROUTE_LOCATIONS : OTHER_ROUTE_LOCATIONS).filter((l) => !(centralOff && l === "central")));
  const out = {};
  for (const [loc, perProduct] of Object.entries(tree)) {
    const cells = perProduct?.[pid];
    if (allowed.has(loc) || !cells || typeof cells !== "object") { out[loc] = perProduct; continue; }
    const next = {};
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const q = cellQty(cell);
      if (q > 0) hidden.push({ loc, sizeKey, qty: q, why: "unroutable" });
      next[sizeKey] = cell !== null && typeof cell === "object" ? { ...cell, qty: 0 } : 0;
    }
    out[loc] = { ...perProduct, [pid]: next };
  }
  return hidden.length ? { tree: out, hidden } : { tree, hidden };
}

export const CENTRAL_OFF_PATH = "config/onlineOrders/routing/centralOff";
let centralOffCache = null; // { at, off } — read at most once a minute per process, like the rules
/** The router's Central switch; unreadable → false (Central counted, today's behaviour). */
export async function readCentralOff(get, nowMs = Date.now()) {
  if (centralOffCache && nowMs - centralOffCache.at < 60e3) return centralOffCache.off;
  let off = false;
  try {
    off = (await get(CENTRAL_OFF_PATH)) === true;
  } catch {
    off = false;
  }
  centralOffCache = { at: nowMs, off };
  return off;
}
export function forgetCentralOff() { centralOffCache = null; }

/**
 * THE ONE PLACE both website push paths (inventorySync.mjs desiredFor and reconcile.mjs's publish/relist) leave out the
 * shelves no route picks, so the two can never disagree (architect review of PR #1048, 1).
 * → { tree, hidden }
 */
export async function routableFor(get, tree, pid, rules, isFootwear, nowMs = Date.now()) {
  if (!rules?.routableOnly) return { tree, hidden: [] };
  const [footwear, centralOff] = await Promise.all([readFootwear(get, pid, isFootwear), readCentralOff(get, nowMs)]);
  return routableTree(tree, pid, footwear, rules, { centralOff });
}

/** Is the product footwear? Two tiny exact reads (categoryKey, category); a failed read → null (fail open). */
export async function readFootwear(get, pid, isFootwear) {
  try {
    const [categoryKey, category] = await Promise.all([get(`products/${pid}/categoryKey`), get(`products/${pid}/category`)]);
    if (categoryKey == null && category == null) return null;
    return !!isFootwear({ categoryKey, category });
  } catch (e) {
    console.error(`  ⚠ products/${pid} category unreadable (${String(e?.message || e)}) — every shelf counted`);
    return null;
  }
}

/**
 * The sizes of one product that are old single pieces with nothing behind them. PURE.
 *   tree  { [locationId]: { [pid]: { [sizeKey]: cell } } }
 * → Map(sizeKey → [{ loc, at }])  the shop cells to leave out, per size
 * A cell with no `updatedAt` gives no evidence of its age: its size is not caught.
 */
export function oldSingleSizes(tree, pid, rule, nowMs) {
  const out = new Map();
  if (!rule || !tree || !Number.isFinite(nowMs)) return out;
  const bySize = new Map();
  for (const [loc, perProduct] of Object.entries(tree)) {
    const cells = perProduct?.[pid];
    if (!cells || typeof cells !== "object") continue;
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const qty = cellQty(cell);
      if (qty <= 0) continue;
      if (!bySize.has(sizeKey)) bySize.set(sizeKey, []);
      bySize.get(sizeKey).push({ loc, qty, at: cellStampMs(cell) });
    }
  }
  for (const [sizeKey, holders] of bySize) {
    const caught = holders.every((h) => SHOP_LOCATIONS.includes(h.loc) && h.qty === 1 && h.at != null && nowMs - h.at >= rule.days * 864e5);
    if (caught) out.set(sizeKey, holders.map((h) => ({ loc: h.loc, at: h.at })));
  }
  return out;
}

/**
 * One product's stock tree with the unpickable cells emptied.
 *   tree       { [locationId]: { [pid]: { [sizeKey]: cell } } } — what networkTotals takes
 *   holdsNode  /online_cell_holds/{pid}
 * → { tree, hidden: [{ loc, sizeKey, qty, why, at }] }. `tree` is a new object
 * (the input is not mutated) and is the input itself when nothing is hidden.
 */
export function pickableTree(tree, pid, holdsNode, rules = rulesFrom(null), nowMs = Date.now(), pipeline = null) {
  const hidden = [];
  const holds = rules?.holds && holdsNode && typeof holdsNode === "object" ? holdsNode : null;
  // `pipeline`: the cells the website never counts (in transit, a stockroom) — read only to answer "is anything
  // behind this size?". They are judged with the tree and never returned in it.
  const old = pipeline === PIPELINE_UNKNOWN ? new Map() : oldSingleSizes(pipeline ? { ...pipeline, ...tree } : tree, pid, rules?.oldSingle || null, nowMs);
  if (!tree || (!holds && !old.size)) return { tree, hidden };
  const out = {};
  for (const [loc, perProduct] of Object.entries(tree)) {
    const cells = perProduct?.[pid];
    if (!cells || typeof cells !== "object") { out[loc] = perProduct; continue; }
    let next = cells;
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const hold = holds?.[sizeKey]?.[loc];
      const held = !!hold && holdStands(hold, cell);
      const lone = !held && (old.get(sizeKey) || []).some((h) => h.loc === loc);
      if (!held && !lone) continue;
      if (next === cells) next = { ...cells };
      next[sizeKey] = typeof cell === "object" ? { ...cell, qty: 0 } : 0;
      hidden.push(held
        ? { loc, sizeKey, qty: cellQty(cell), why: hold.kind || "rejected", at: Number(hold.at) }
        : { loc, sizeKey, qty: 1, why: "old_single", at: cellStampMs(cell) });
    }
    out[loc] = next === cells ? perProduct : { ...perProduct, [pid]: next };
  }
  return hidden.length ? { tree: out, hidden } : { tree, hidden };
}

/** Where the daily shelf check looks for lone pieces: the shop floors and the hubs (functions/webShelf/lib.cjs). */
export const CHECK_SINGLE_LOCATIONS = Object.freeze([...SHOP_LOCATIONS, "hub1", "hub2", "hub3"]);

/**
 * The lone pieces of one product, for the daily shelf-check list. PURE.
 * → [{ loc, sizeKey, at }] — a shop or hub cell showing exactly one piece of a size the listing carries, with a stamp.
 */
export function loneCells(tree, pid, sizes) {
  const out = [];
  const listed = new Set(sizes || []);
  for (const loc of CHECK_SINGLE_LOCATIONS) {
    const cells = tree?.[loc]?.[pid];
    if (!cells || typeof cells !== "object") continue;
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const at = cellStampMs(cell);
      if (cellQty(cell) === 1 && at != null && listed.has(sizeKey)) out.push({ loc, sizeKey, at });
    }
  }
  return out;
}

/** Where the daily shelf check looks for shelves that hold stock but are not selling: the floors, the hubs and Central. */
export const CHECK_HELD_LOCATIONS = Object.freeze([...CHECK_SINGLE_LOCATIONS, "central"]);

/**
 * Every shelf of one product showing stock, for the "not selling" source of the daily shelf check (Junid, 24 Nov
 * 2026 evening). PURE. → [{ loc, sizeKey, qty, at }]
 */
export function heldCells(tree, pid) {
  const out = [];
  for (const loc of CHECK_HELD_LOCATIONS) {
    const cells = tree?.[loc]?.[pid];
    if (!cells || typeof cells !== "object") continue;
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const qty = cellQty(cell);
      if (qty > 0 && keyOk(sizeKey)) out.push({ loc, sizeKey, qty, at: cellStampMs(cell) });
    }
  }
  return out;
}

/** Is one cell under a standing hold? (the router's question, one size at a time) */
export function cellHeld(holdsForSize, loc, cell, rules = rulesFrom(null)) {
  if (!rules?.holds) return false;
  const hold = holdsForSize && typeof holdsForSize === "object" ? holdsForSize[loc] : null;
  return !!hold && holdStands(hold, cell);
}

const keyOk = (k) => typeof k === "string" && k !== "" && !/[.#$[\]/]/.test(k);

/** The row a rejection writes, or null when it cannot be keyed. */
export function holdRow({ pid, sizeKey, loc, at, kind, orderId, line, qty = null, by = null }) {
  if (!keyOk(pid) || !keyOk(sizeKey) || !keyOk(loc) || !HOLD_KINDS.includes(kind)) return null;
  const t = Number(at);
  if (!Number.isFinite(t) || t <= 0) return null;
  const value = { at: t, kind, orderId: String(orderId ?? ""), line: Number(line) || 0 };
  if (Number.isFinite(Number(qty)) && qty != null) value.qty = Number(qty);
  if (by) value.by = String(by);
  return { path: `${CELL_HOLDS_PATH}/${pid}/${sizeKey}/${loc}`, value };
}

// ── Readers (exact paths, tiny nodes) ────────────────────────────────────────
let rulesCache = null; // { at, rules } — the config is read at most once a minute per process

/** The rules in force, read from the config node (cached for a minute). */
export async function readPickableRules(get, nowMs = Date.now()) {
  if (rulesCache && nowMs - rulesCache.at < 60e3) return rulesCache.rules;
  let rules;
  try {
    rules = rulesFrom(await get(PICKABLE_CONFIG_PATH));
  } catch (e) {
    console.error(`  ⚠ ${PICKABLE_CONFIG_PATH} unreadable (${String(e?.message || e)}) — the default rules apply`);
    rules = rulesFrom(null);
  }
  rulesCache = { at: nowMs, rules };
  return rules;
}

/** Test seam: forget the cached rules. */
export function forgetPickableRules() { rulesCache = null; }

/** The places the website never counts but that ARE a refill pipeline (inventory.mjs UNSELLABLE_LOCATIONS). */
export const PIPELINE_ONLY_LOCATIONS = Object.freeze(["in_transit", "concrete-stockroom"]);

/**
 * { [loc]: { [pid]: cells } } for the pipeline-only places: two exact reads per product, only while the old-single
 * rule is on. A failed read counts as "something is behind it" for every size (the rule then hides nothing).
 */
export async function readPipeline(get, pid, rules) {
  if (!rules?.oldSingle) return null;
  const out = {};
  for (const loc of PIPELINE_ONLY_LOCATIONS) {
    try { const cells = await get(`stock/${loc}/${pid}`); if (cells) out[loc] = { [pid]: cells }; }
    catch (e) { console.error(`  ⚠ ${pid}: ${loc} unreadable (${String(e?.message || e)}) — the old-single rule is not applied to it`); return PIPELINE_UNKNOWN; }
  }
  return out;
}
/** Passed as `pipeline` when it could not be read: pickableTree then leaves the old-single rule off for the product. */
export const PIPELINE_UNKNOWN = Object.freeze({ unknown: true });

/** /online_cell_holds/{pid}; null when there are none or the read failed (logged). */
export async function readCellHolds(get, pid) {
  try {
    return (await get(`${CELL_HOLDS_PATH}/${pid}`)) || null;
  } catch (e) {
    console.error(`  ⚠ ${pid}: shelf holds unreadable (${String(e?.message || e)}) — counted without them`);
    return null;
  }
}

// ── UNVERIFIED UNITS: counted by us, never offered on the website (Junid, 5 Dec 2026) ──
// The reject write-offs reversed on 5 Dec put units back on our own books (POS,
// store app, refill engine see the full count), but "nobody is sure the rejects
// were wrong", so the website must not sell them. Beside the stock they describe:
//
//   /online_unverified/{pid}/{cellKey}/{locationId} =
//       { qty, at (server ms), reason, writeoffId, movementId, by }
//
// WEBSITE QUANTITY for a size = what every rule above leaves, minus the
// unverified units of that size at each location it counts, never below 0.
// Nothing else changes: the cell keeps its number.
//
// A mark ENDS only when that size is confirmed for real at that location: a
// person's till sale, a person's transfer out (picked and sent), or a person's
// count adjustment there (functions/lib/unverified-stock.cjs deletes it), or a
// shelf check that stamps the cell's `checkedAt` after the mark (read here). The
// reversal's own movement, an online reserve and every other system write leave
// it standing. A new reject write-off of the size deletes it too (nothing left).
//
// FAIL CLOSED. Unlike the holds above, an unreadable mark node never means "no
// marks": readUnverified throws, and the caller pushes nothing for that product
// this tick (it stays queued). A website that cannot see the marks must not
// guess that there are none.
export const UNVERIFIED_PATH = "online_unverified";

/** /online_unverified/{pid} → the node; THROWS when unreadable (fail closed). */
export async function readUnverified(get, pid) {
  const v = await get(`${UNVERIFIED_PATH}/${pid}`);
  return v && typeof v === "object" ? v : null;
}

/** Does this mark still hold units back at this cell? A shelf check after it confirms the size. */
export function unverifiedStands(mark, cell) {
  const q = Math.floor(Number(mark?.qty));
  if (!Number.isFinite(q) || q <= 0) return 0;
  const at = Number(mark?.at);
  const checked = cell !== null && typeof cell === "object" ? Date.parse(cell.checkedAt) : NaN;
  if (Number.isFinite(at) && Number.isFinite(checked) && checked > at) return 0;
  return q;
}

/**
 * One product's tree with the unverified units taken off each marked cell. PURE.
 * → { tree, hidden: [{ loc, sizeKey, qty, why: "unverified" }] }; `tree` is the input when nothing is taken.
 */
export function withoutUnverified(tree, pid, node) {
  const hidden = [];
  if (!tree || !node || typeof node !== "object") return { tree, hidden };
  const out = { ...tree };
  for (const [sizeKey, byLoc] of Object.entries(node)) {
    if (!byLoc || typeof byLoc !== "object") continue;
    for (const [loc, mark] of Object.entries(byLoc)) {
      const cells = out[loc]?.[pid];
      if (!cells || typeof cells !== "object") continue;
      const cell = cells[sizeKey];
      const have = cellQty(cell);
      const take = Math.min(have, unverifiedStands(mark, cell));
      if (take <= 0) continue;
      hidden.push({ loc, sizeKey, qty: take, why: "unverified" });
      const next = { ...cells, [sizeKey]: cell !== null && typeof cell === "object" ? { ...cell, qty: have - take } : have - take };
      out[loc] = { ...out[loc], [pid]: next };
    }
  }
  return hidden.length ? { tree: out, hidden } : { tree, hidden };
}

// ── WHAT THE WEBSITE MAY SELL (S76-WEBSTOCK, Junid 13 Dec 2026) ──────────────
// The steps above leave out shelves that said "not here", shelves no route picks
// and unverified units. This last step turns what is left into the number a web
// customer may buy, per product, size and location, and the website is told the
// SUM over the locations online orders pick from (routableFor already dropped the
// rest). It is the ONE function that decides it: both push paths
// (inventorySync.mjs desiredFor, reconcile.mjs publish/relist) call
// sellableFor, and the 30-day replay (scripts/audit/web-unavailable/
// replay-sellable.mjs) calls the same pure sellableQty, so the replay measures
// exactly what ships.
//
// Per location, in this order (all thresholds in /config/onlineOrders/pickable/sellable):
//   free  = on hand − website-order holds there − store customer-order holds there
//   Hub 2, Marathon PE  free − 1                          (buffer, before the rules below)
//   Central             0 unless scanned/counted there in the last centralDays (14)
//   any location        0 when untouched for staleDays (30) — no sale, scan in,
//                        transfer in or out, count or shelf check — until it next moves
//   any location        0 when exactly 1 is left
// never below 0.
//
// "Touched" = the later of the cell's `updatedAt` (stamped by every stock movement
// and by the shelf check) and `checkedAt`. A cell with no stamp has never been
// moved by the ledger: it counts as untouched. At Central every movement is a scan
// (receiving, picking, transfer in) or a count, so the same stamp answers "scanned
// or counted"; Central never sells.
//
// THE ARITHMETIC WITH WEBSITE HOLDS. The pushed on_hand later loses this store's
// own website holds (onlineHoldAdjustment, netted against Shopify's committed)
// and other stores' holds (withoutForeignHolds). Those units must therefore STAY
// in the cell here, or they would be taken off twice: a cell leaves this step at
//   min(on hand, website-held there) + sellable
// Store customer-order holds are not subtracted anywhere else, so they are simply
// never added back. The tills, the refill engine and every count still see the
// real on-hand: nothing here writes a cell.
//
// Fail closed: an unreadable customer-order hold node throws (no push for that
// product this tick), like readUnverified.
export const SELLABLE_DEFAULT = Object.freeze({
  single: true,
  staleDays: 30,
  centralDays: 14,
  centralLocations: Object.freeze(["central"]),
  buffer: Object.freeze({ hub2: 1, "marathon-pe": 1 }),
});

const posInt = (v, dflt) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 ? n : dflt; };

/** /config/onlineOrders/pickable/sellable → the rules in force. Absent = the defaults (ON). */
export function sellableRulesFrom(config) {
  const c = config && typeof config === "object" ? config : {};
  if (c.off === true) return null;
  let buffer = SELLABLE_DEFAULT.buffer;
  if (c.buffer && typeof c.buffer === "object") {
    buffer = {};
    for (const [loc, n] of Object.entries(c.buffer)) { const b = Math.floor(Number(n)); if (keyOk(loc) && Number.isFinite(b) && b > 0) buffer[loc] = b; }
  }
  const centralLocations = Array.isArray(c.centralLocations) ? c.centralLocations.filter(keyOk) : SELLABLE_DEFAULT.centralLocations;
  return {
    single: c.singleOff !== true,
    staleDays: c.staleOff === true ? null : posInt(c.staleDays, SELLABLE_DEFAULT.staleDays),
    centralDays: c.centralOff === true ? null : posInt(c.centralDays, SELLABLE_DEFAULT.centralDays),
    centralLocations,
    buffer,
  };
}

/** When a cell was last touched (a movement or a shelf check), in ms; null when it carries no stamp. */
export function cellTouchMs(cell) {
  if (cell === null || typeof cell !== "object") return null;
  const a = Date.parse(cell.updatedAt), b = Date.parse(cell.checkedAt);
  const t = Math.max(Number.isFinite(a) ? a : -Infinity, Number.isFinite(b) ? b : -Infinity);
  return Number.isFinite(t) ? t : null;
}

/**
 * THE rule, one cell. PURE. Shared with the replay.
 *   qty        units on hand after the earlier steps
 *   held       units website orders hold at this location (they stay counted — see the header)
 *   customer   units store customer orders hold at this location
 *   touchMs    cellTouchMs(cell) — or, in the replay, the last movement before the order
 * → { sellable, why } where why is null (nothing taken) or the last rule that took units off
 *   ("customer_order" | "buffer" | "central_unscanned" | "stale" | "single").
 */
export function sellableQty({ loc, qty, held = 0, customer = 0, touchMs = null, nowMs }, rules = sellableRulesFrom(null)) {
  const onHand = Math.max(0, Math.floor(Number(qty) || 0));
  const free = onHand - Math.max(0, Number(held) || 0) - Math.max(0, Number(customer) || 0);
  if (!rules) return { sellable: Math.max(0, free), why: free <= 0 && customer > 0 && onHand > 0 ? "customer_order" : null };
  if (free <= 0) return { sellable: 0, why: customer > 0 && onHand > 0 ? "customer_order" : null };
  const after = free - (Number(rules.buffer?.[loc]) || 0);
  if (after <= 0) return { sellable: 0, why: "buffer" };
  const age = touchMs == null || !Number.isFinite(nowMs) ? Infinity : nowMs - touchMs;
  if (rules.centralDays != null && rules.centralLocations.includes(loc) && age > rules.centralDays * 864e5) return { sellable: 0, why: "central_unscanned" };
  if (rules.staleDays != null && age > rules.staleDays * 864e5) return { sellable: 0, why: "stale" };
  if (rules.single && after === 1) return { sellable: 0, why: "single" };
  return { sellable: after, why: after < free ? "buffer" : customer > 0 ? "customer_order" : null };
}

/** Units a hold cell (/online_reservations or /customer_order_holds, one size) keeps at one location, released rows excluded. */
export function holdUnitsAt(holdCell, loc) {
  let n = 0;
  for (const row of Object.values(holdCell || {})) {
    // A `released` row (Shopify already fulfilled the order) is still on its shelf until the pack, so it is
    // still held here; onlineHoldAdjustment takes it off the pushed total afterwards (architect review, S76).
    if (!row || typeof row !== "object") continue;
    const q = Number(row.locs?.[loc]);
    if (Number.isFinite(q) && q > 0) n += q;
  }
  return n;
}

/**
 * One product's tree with every cell set to what the website may sell. PURE.
 *   webHolds       /online_reservations/{pid}
 *   customerHolds  /customer_order_holds/{pid}
 * → { tree, hidden: [{ loc, sizeKey, qty, why }] } — qty is the units the rules took off (holds excluded).
 */
export function sellableTree(tree, pid, webHolds, customerHolds, rules, nowMs) {
  const hidden = [];
  if (!tree) return { tree, hidden };
  const out = {};
  for (const [loc, perProduct] of Object.entries(tree)) {
    const cells = perProduct?.[pid];
    if (!cells || typeof cells !== "object") { out[loc] = perProduct; continue; }
    const next = {};
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const qty = cellQty(cell);
      const held = Math.min(qty, holdUnitsAt(webHolds?.[sizeKey], loc));
      const customer = holdUnitsAt(customerHolds?.[sizeKey], loc);
      const { sellable, why } = sellableQty({ loc, qty, held, customer, touchMs: cellTouchMs(cell), nowMs }, rules);
      const keep = held + sellable;
      if (keep < qty && why) hidden.push({ loc, sizeKey, qty: qty - keep, why });
      next[sizeKey] = keep === qty ? cell : cell !== null && typeof cell === "object" ? { ...cell, qty: keep } : keep;
    }
    out[loc] = { ...perProduct, [pid]: next };
  }
  return { tree: out, hidden };
}

export const CUSTOMER_ORDER_HOLDS_PATH = "customer_order_holds";

/** /customer_order_holds/{pid} → the node; THROWS when unreadable (fail closed: a reserved unit must never be offered). */
export async function readCustomerHolds(get, pid) {
  const v = await get(`${CUSTOMER_ORDER_HOLDS_PATH}/${pid}`);
  return v && typeof v === "object" ? v : null;
}

/**
 * THE ONE PLACE both website push paths apply the sellable step (last, after withoutUnverified).
 * Customer-order holds come off even when the sellable rules are switched off: a reserved unit is never offered.
 */
export async function sellableFor(get, tree, pid, webHolds, rules, nowMs = Date.now()) {
  const customer = await readCustomerHolds(get, pid);
  return sellableTree(tree, pid, webHolds, customer, rules?.sellable ?? null, nowMs);
}
