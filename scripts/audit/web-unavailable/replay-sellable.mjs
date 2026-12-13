// ─── S76-WEBSTOCK — the website-sellable quantity, replayed over 30 days ─────
//
//   node scripts/audit/web-unavailable/replay-sellable.mjs <cacheDir> <outDir> [--since YYYY-MM-DD] [--failures s74.csv] [--fetch]
//
// Junid's question (13 Dec 2026): if the website had shown the "sellable"
// quantity instead of raw on-hand, how many "item not available" lines would
// never have been sold, and how many good sales would the website have hidden?
// The goal is 60–70% of failures prevented; under 50% means stop and report.
//
// For every website line's FIRST pick since --since (default: 30 days before
// the newest order in the cache), this rebuilds what each place online orders
// pick from held when the order came in (the ledger's own before/after, as
// replay-routing.mjs does), takes off what other open website orders held
// there, and runs the SAME pure function the Shopify push runs
// (scripts/shopify/pickableStock.mjs sellableQty) with each setting in the grid.
// If the sum over the places is 0, the website would have shown the size sold
// out and the line would never have been sold:
//   prevented   = a line that failed (out of stock / not found) and summed to 0
//   hidden      = a line that was picked fine and summed to 0 (a good sale lost)
//
// READ ONLY. Works on the collector's cache (collect.mjs). The cache holds
// stock cells only for products that had a failed line; --fetch reads the
// stock/{loc}/{pid} cells of the other products on the replayed lines (exact
// paths, bytes printed) so "hidden" covers every line. Without --fetch those
// lines are counted under "unknown".
//
// THE CACHE MUST START 30+ DAYS BEFORE --since: the stale rule asks "any stock
// movement in the last 30 days", so collect with --from 31+ days earlier, e.g.
//   node scripts/audit/web-unavailable/collect.mjs ~/s76-cache --from 2026-10-12
//   node scripts/audit/web-unavailable/replay-sellable.mjs ~/s76-cache ~/s76-out --since 2026-11-13 --fetch
//
// --failures: the S74 list of failed lines (CSV with a header). Columns are
// found by name: order (order / orderNumber / order_number / ref), product
// (productId / pid), size. When given, a replayed line counts as FAILED when it
// matches a row (order number + product + size), whatever the cache says, and
// rows that match no replayed line are listed so nothing is silently dropped.
//
// WHAT IT DOES NOT REPLAY: the live push's earlier steps (shelf holds, unverified units, the 60-day old-single rule),
// which already hid some of these lines; so "prevented" is what the NEW rules add on top of raw on-hand, read with that.
//
// WHAT IT CANNOT KNOW:
//   • store customer-order holds before 13 Dec 2026 (the node did not exist);
//     they are counted as 0, so the replay slightly UNDER-states prevention;
//   • a shelf check that moved nothing (it stamps checkedAt on the cell but
//     writes no ledger row) — only the cell's current stamp is seen; this makes
//     the stale rule look slightly harsher than it will be live.
import { mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { parseRefOwner, parseCheckKey } from "./model.mjs";
import { ROUTED_LOCATIONS } from "../../shopify/onlineOrders/routing.mjs";
import { sellableQty, sellableRulesFrom, FOOTWEAR_ROUTE_LOCATIONS, OTHER_ROUTE_LOCATIONS } from "../../shopify/pickableStock.mjs";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const positional = argv.filter((a, i) => !a.startsWith("--") && !(i > 0 && ["--since", "--failures"].includes(argv[i - 1])));
const [CACHE, OUT] = positional;
const FETCH = argv.includes("--fetch");
if (!CACHE || !OUT) { console.error("usage: replay-sellable.mjs <cacheDir> <outDir> [--since YYYY-MM-DD] [--failures s74.csv] [--fetch]"); process.exit(2); }
mkdirSync(OUT, { recursive: true });

const R = (f, d = {}) => { try { return JSON.parse(readFileSync(f.startsWith("/") ? f : join(CACHE, f), "utf8")); } catch { return d; } };
const orders = R("online_orders.json"), refs = R("online_order_refs.json"), hubOrders = R("hub_orders.json"), checks = R("display_checks.json");
const stockNow = R("stock_now.json", { stock: {} });
const stockExtra = R("stock_extra.json", { stock: {} });
const movementsRaw = R("movements.json");
const sk = (s) => { const v = String(s ?? "").trim(); return v === "" ? "_" : v.replace(/\./g, "_"); };
const ms = (v) => (typeof v === "number" ? v : v ? Date.parse(v) : null);
const DAY = 864e5;

// ── The ledger, by product/size ─────────────────────────────────────────────
const mvBy = new Map();
for (const [id, m] of Object.entries(movementsRaw)) {
  const key = `${m.productId}|${sk(m.size)}`;
  if (!mvBy.has(key)) mvBy.set(key, []);
  mvBy.get(key).push({ id, ...m, t: ms(m.ts) });
}
for (const list of mvBy.values()) list.sort((a, b) => a.t - b.t);
const mvTimes = Object.values(movementsRaw).map((m) => ms(m.ts)).filter(Number.isFinite);
const LEDGER_START = mvTimes.length ? Math.min(...mvTimes) : Infinity;

const cellsOf = (pid) => stockNow.stock?.[pid] || stockExtra.stock?.[pid] || null;
const cellNow = (pid, size, loc) => cellsOf(pid)?.[loc]?.[sk(size)] ?? null;
const qtyOf = (c) => (c == null ? 0 : typeof c === "object" ? Number(c.qty) || 0 : Number(c) || 0);
const touches = (m, loc) => m.from === loc || m.to === loc || (m.after && m.after[loc] != null);

/** On hand at `loc` at time T: the last ledger row's after, else the next row's before, else today's cell. null = unknown. */
function stockAt(pid, size, loc, T) {
  const list = mvBy.get(`${pid}|${sk(size)}`) || [];
  let last = null;
  for (const m of list) { if (m.t > T) break; if (m.after && m.after[loc] != null) last = m; }
  if (last) return Math.max(0, Number(last.after[loc]) || 0);
  const next = list.find((m) => m.t > T && m.before && m.before[loc] != null);
  if (next) return Math.max(0, Number(next.before[loc]) || 0);
  if (!cellsOf(pid)) return null;
  return Math.max(0, qtyOf(cellNow(pid, size, loc)));
}

/** The last time anything moved this product/size at `loc` before T (the live rule's updatedAt/checkedAt). */
function touchAt(pid, size, loc, T) {
  let touch = null;
  for (const m of mvBy.get(`${pid}|${sk(size)}`) || []) { if (m.t > T) break; if (touches(m, loc)) touch = m.t; }
  if (touch == null) {
    const c = cellNow(pid, size, loc);
    for (const s of [ms(c?.updatedAt), ms(c?.checkedAt)]) if (s != null && s < T && (touch == null || s > touch)) touch = s;
  }
  return touch; // null: nothing seen since the ledger starts → stale under every setting (as live: no stamp = stale)
}

// ── First picks (same reconstruction as replay-routing.mjs) ─────────────────
const orderAt = (id) => ms(orders[id]?.createdAt);
const endOf = (o) => ms(o?.pack?.at) || ms(o?.shopifyCancelledAt) || (["packed", "cancelled", "closed", "fulfilled_elsewhere"].includes(o?.status) ? ms(o.updatedAt) : Infinity);
const attempts = [];
for (const [code, h] of Object.entries(hubOrders)) {
  const owner = parseRefOwner(refs[code]?.orderId);
  const base = { orderId: String(h.onlineOrderId), line: Number(h.onlineLineIndex), gen: owner.gen, pid: h.productId, size: sk(h.size), loc: h.hub, name: h.productName };
  if (h.status === "out_of_stock") attempts.push({ ...base, ok: false, at: ms(h.outOfStockAt) });
  else if (h.status === "ready" || h.status === "collected") attempts.push({ ...base, ok: true, at: ms(h.readyAt) || ms(h.collectedAt) || ms(h.updatedAt) });
}
for (const [path, c] of Object.entries(checks)) {
  if (c.kind !== "online_pick") continue;
  const key = parseCheckKey(c.dedupeKey) || {};
  const base = { orderId: String(c.orderId), line: Number(c.lineIndex), gen: key.gen || 0, pid: c.productId, size: sk(c.sizeKey ?? c.size), loc: path.split("/")[0], name: c.productName };
  if (c.result === "not_found") attempts.push({ ...base, ok: false, at: c.completedAt });
  else if (c.result === "handed") attempts.push({ ...base, ok: true, at: c.completedAt });
}
const orderTimes = Object.keys(orders).map(orderAt).filter(Number.isFinite);
const NEWEST = orderTimes.length ? Math.max(...orderTimes) : Date.now();
const SINCE = opt("--since") ? Date.parse(`${opt("--since")}T00:00:00+02:00`) : NEWEST - 30 * DAY;
const first = attempts.filter((a) => a.gen === 0 && a.pid && orderAt(a.orderId) >= SINCE);

// --failures: the S74 list decides which lines failed.
let s74 = null;
const s74Unmatched = [];
if (opt("--failures")) {
  const rows = parseCsv(readFileSync(opt("--failures"), "utf8"));
  const head = rows.shift().map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const cO = col("order", "ordernumber", "order_number", "ref", "order number"), cP = col("productid", "pid", "product_id"), cS = col("size", "sizekey");
  if (cO < 0 || cP < 0 || cS < 0) { console.error(`--failures: need order, productId and size columns; found ${head.join(", ")}`); process.exit(2); }
  s74 = new Map();
  for (const r of rows) {
    if (!r.length || r.every((x) => !x.trim())) continue;
    const k = `${String(r[cO]).replace(/^#/, "").trim()}|${r[cP].trim()}|${sk(r[cS])}`;
    s74.set(k, { row: r, matched: false });
  }
}
const s74Key = (a) => `${orders[a.orderId]?.orderNumber}|${a.pid}|${a.size}`;
if (s74) for (const a of first) { const hit = s74.get(s74Key(a)); if (hit) { a.ok = false; hit.matched = true; } }
if (s74) for (const [k, v] of s74) if (!v.matched) s74Unmatched.push(k);

/** Units other open website orders' first picks held at `loc` when this order came in. */
function heldByOthers(pid, size, loc, T, self) {
  let n = 0;
  for (const a of first) {
    if (a.orderId === self || a.pid !== pid || a.size !== size || a.loc !== loc) continue;
    if (orderAt(a.orderId) <= T && Math.min(endOf(orders[a.orderId]), a.ok ? Infinity : a.at ?? Infinity) > T) n += 1;
  }
  return n;
}

// ── --fetch: the stock cells of products the cache has none for ─────────────
const need = new Set(first.filter((a) => !cellsOf(a.pid)).map((a) => a.pid));
if (need.size && FETCH) {
  const { adminRequire } = await import("../../adminRequire.mjs");
  const admin = adminRequire(import.meta.url)("firebase-admin");
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  let bytes = 0;
  for (const pid of need) {
    stockExtra.stock[pid] = {};
    for (const loc of ROUTED_LOCATIONS) {
      const v = (await admin.database().ref(`stock/${loc}/${pid}`).get()).val();
      bytes += JSON.stringify(v ?? null).length;
      if (v) stockExtra.stock[pid][loc] = v;
    }
  }
  writeFileSync(join(CACHE, "stock_extra.json"), JSON.stringify(stockExtra));
  console.log(`fetched the stock cells of ${need.size} product(s): ${bytes} bytes`);
  await admin.app().delete();
} else if (need.size) {
  console.log(`${need.size} product(s) on replayed lines have no stock cells in the cache (run with --fetch): lines with no ledger row either are counted as "unknown"`);
}

// ── The replay ───────────────────────────────────────────────────────────────
/** Footwear or not: the order line's own flag (what routing used); the place it went decides when the flag is missing. */
function isFootwearLine(a) {
  const L = orders[a.orderId]?.lines;
  const line = Array.isArray(L) ? L[a.line] : L?.[a.line];
  if (typeof line?.isFootwear === "boolean") return line.isFootwear;
  return ["hub1", "hub3"].includes(a.loc) ? true : a.loc !== "hub2" ? false : false;
}

/**
 * What the website would have listed for this line's size at its order time, under `rules`. null = unknown.
 * Summed over the places the live push sums (pickableStock.mjs routableTree: the footwear or the other chain).
 * `fallback` says the line's own place had no ledger row around T, so today's cell (or the forced 1) stood in.
 */
function listedAt(a, rules) {
  const T = orderAt(a.orderId);
  if (!cellsOf(a.pid) && !(mvBy.get(`${a.pid}|${a.size}`) || []).length) return null;
  let total = 0, fallback = false;
  const why = {};
  for (const loc of isFootwearLine(a) ? FOOTWEAR_ROUTE_LOCATIONS : OTHER_ROUTE_LOCATIONS) {
    let q = stockAt(a.pid, a.size, loc, T) ?? 0;
    // The order WAS routed here, so the system showed at least one here then.
    if (loc === a.loc) {
      const fromLedger = (mvBy.get(`${a.pid}|${a.size}`) || []).some((m) => (m.after && m.after[loc] != null) || (m.before && m.before[loc] != null));
      if (!fromLedger || q < 1) fallback = true;
      q = Math.max(1, q);
    }
    if (q <= 0) continue;
    const held = heldByOthers(a.pid, a.size, loc, T, a.orderId);
    const r = sellableQty({ loc, qty: q, held, customer: 0, touchMs: touchAt(a.pid, a.size, loc, T), nowMs: T }, rules);
    total += r.sellable;
    if (r.why) why[loc] = r.why;
  }
  return { total, why, fallback };
}

const SETTINGS = [];
for (const staleDays of [30, 21, 14]) for (const centralDays of [14, 7]) SETTINGS.push({ name: `stale ${staleDays}d, central ${centralDays}d`, config: { staleDays, centralDays } });
// Each rule on its own, at the spec's defaults (what each one buys).
SETTINGS.push({ name: "only: a single unit counts 0", config: { staleOff: true, centralOff: true, buffer: {} } });
SETTINGS.push({ name: "only: stale 30d", config: { singleOff: true, centralOff: true, buffer: {} } });
SETTINGS.push({ name: "only: Central unscanned 14d", config: { singleOff: true, staleOff: true, buffer: {} } });
SETTINGS.push({ name: "only: Hub 2 / PE minus 1", config: { singleOff: true, staleOff: true, centralOff: true } });
SETTINGS.push({ name: "none (raw on-hand minus website holds)", config: { off: true } });

const pct = (n, d) => (d ? Math.round((1000 * n) / d) / 10 : null);
const results = [];
let unknown = 0;
const failedLines = first.filter((a) => !a.ok), okLines = first.filter((a) => a.ok);
for (const s of SETTINGS) {
  const rules = sellableRulesFrom(s.config);
  let prevented = 0, failedKnown = 0, hidden = 0, okKnown = 0, fallbackLines = 0;
  const byWhy = {};
  const examples = [];
  unknown = 0;
  for (const a of first) {
    const l = listedAt(a, rules);
    if (!l) { unknown += 1; continue; }
    if (a.ok) okKnown += 1; else failedKnown += 1;
    if (l.fallback) fallbackLines += 1;
    if (l.total >= 1) continue;
    if (a.ok) hidden += 1; else prevented += 1;
    const w = Object.values(l.why).join("+") || "none";
    byWhy[w] = (byWhy[w] || 0) + 1;
    if (examples.length < 40) examples.push({ order: orders[a.orderId]?.orderNumber, product: a.name, size: a.size, picked: a.loc, was: a.ok ? "picked" : "failed", why: l.why });
  }
  results.push({
    setting: s.name, config: s.config,
    failed: failedKnown, prevented, preventedPct: pct(prevented, failedKnown),
    picked: okKnown, hidden, hiddenPct: pct(hidden, okKnown),
    reasons: byWhy, examples, fallbackLines,
  });
}
const defaults = results.find((r) => r.setting === "stale 30d, central 14d");
const summary = {
  window: { since: new Date(SINCE).toISOString(), newestOrder: new Date(NEWEST).toISOString(), ledgerStarts: Number.isFinite(LEDGER_START) ? new Date(LEDGER_START).toISOString() : null },
  ledgerCoversStaleRule: Number.isFinite(LEDGER_START) && LEDGER_START <= SINCE - 30 * DAY,
  firstPicks: first.length, failedLines: failedLines.length, pickedLines: okLines.length, unknown,
  s74: s74 ? { rows: s74.size, matched: s74.size - s74Unmatched.length, unmatched: s74Unmatched.slice(0, 50) } : null,
  atSpecDefaults: defaults ? { preventedPct: defaults.preventedPct, hiddenPct: defaults.hiddenPct } : null,
  goal: "60–70% prevented; under 50% at every setting = stop and report",
  reachesFifty: results.some((r) => r.config.off !== true && (r.preventedPct ?? 0) >= 50),
  // Lines whose own place had no ledger row around the order (today's cell, or a forced 1, stood in): read the
  // grid with these in mind; a large share means collect with an earlier --from.
  linesOnFallback: results[0]?.fallbackLines ?? 0,
  grid: results.map((r) => ({ setting: r.setting, preventedPct: r.preventedPct, prevented: r.prevented, failed: r.failed, hiddenPct: r.hiddenPct, hidden: r.hidden, picked: r.picked })),
};
writeFileSync(join(OUT, "replay-sellable.json"), JSON.stringify({ summary, results }, null, 1));
if (!summary.ledgerCoversStaleRule) console.log("WARNING: the cached ledger starts less than 30 days before --since; collect with an earlier --from or the stale rule over-hides.");
console.log(JSON.stringify(summary, null, 1));
console.log(`\nwritten: ${join(OUT, "replay-sellable.json")}`);

function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
