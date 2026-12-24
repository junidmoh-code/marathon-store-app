// ─── A NEW PRODUCT IS NEVER REQUESTED AUTOMATICALLY — DRY RUN (Junid, 30 Nov 2026) ──
// WRITES NOTHING. Replays a concrete-division-dump snapshot through the scan's
// own planner twice, uncapped:
//   BEFORE  main's engine (--old <dir holding main's functions/lib>);
//   AFTER   this branch's engine (every category-policy leg carried-only,
//           central-fed carried-only).
// Same live config both times. Reports, per location and category: new
// requests each plan would raise, the ones only BEFORE raises, and — the
// failure case — any dropped request for a product the location already
// holds a cell for (a placed product must keep refilling exactly as today).
// Also counts the open requests each plan would withdraw, and the positive
// explicit /stock_targets rows at a location with no cell for the product.
//   node scripts/audit/concrete-division-dump.mjs <snapshot.json>
//   node scripts/audit/new-product-never-auto-dry-run.mjs <snapshot.json> --old <dir>
import { readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const argv = process.argv.slice(2);
const OLD = argv.includes("--old") ? argv[argv.indexOf("--old") + 1] : null;
if (!argv[0] || !OLD) { console.error("usage: new-product-never-auto-dry-run.mjs <snapshot.json> --old <dir>"); process.exit(2); }
const load = (root0) => { const root = resolve(root0); return ({
  engine: require(join(root, "functions/lib/refill-engine.cjs")),
  reg: require(join(root, "functions/lib/network-registry.cjs")),
  dv: require(join(root, "functions/lib/concrete-division.cjs")),
}); };
const NEW = load(ROOT), OLDL = load(OLD);
const d = JSON.parse(readFileSync(argv[0], "utf8"));
const movements = Object.values(d.movements || {});
const clone = (v) => JSON.parse(JSON.stringify(v));

const run = (L) => {
  const cfg = Object.assign(clone(d.config), { maxIntentsPerRun: 1e6, maxFootwearIntentsPerRun: 1e6, maxDivisionIntentsPerRun: 1e6 });
  const network = L.reg.normalizeNetwork(d.network);
  const seatPlan = L.dv.planSeats({ rawStock: d.stock, seats: d.seats, movements, releases: d.seatReleases || {}, nowIso: d.readAt, products: d.products });
  return L.engine.computeRefillPlan({ nowMs: Date.parse(d.readAt), config: cfg, targets: d.targets, stock: d.stock, products: d.products, openIndex: d.open,
    refillRequests: d.recentRequests, orders: d.orders || {}, movements, heldLines: d.held || {}, rejectStreak: d.rejectStreak || {}, retryState: d.retryState || {},
    locations: d.locations, network, seats: seatPlan.effective });
};
// "Placed" = the location holds a cell for the product in the RAW stock (any
// trust state) — the engine's own carriage test (storeCarries), unmasked.
// A division seat counts too, as in the engine's placedAt.
const placed = (loc, pid) => (!!d.stock?.[loc]?.[pid] && Object.keys(d.stock[loc][pid]).length > 0)
  || (!!d.seats?.[loc]?.[pid] && typeof d.seats[loc][pid] === "object");
const cat = (pid) => NEW.engine.policyCategoryKey(d.products?.[pid]) || "(none)";
const keyOf = (i) => `${i.dest}|${i.productId}|${i.sizeKey}`;

const before = run(OLDL), after = run(NEW);
const tally = (list) => {
  const o = {};
  for (const i of list) { const k = `${i.dest} · ${cat(i.productId)}`; o[k] = o[k] || { n: 0, units: 0 }; o[k].n++; o[k].units += i.qty || 0; }
  return Object.entries(o).sort((a, b) => b[1].n - a[1].n);
};
const afterKeys = new Set(after.intents.map(keyOf));
const beforeKeys = new Set(before.intents.map(keyOf));
const dropped = before.intents.filter((i) => !afterKeys.has(keyOf(i)));
const added = after.intents.filter((i) => !beforeKeys.has(keyOf(i)));
const droppedPlaced = dropped.filter((i) => i.passThrough ? false : placed(i.dest, i.productId));
const afterUnplaced = after.intents.filter((i) => !i.passThrough && !placed(i.dest, i.productId));

console.log(`# New product never auto-requested — dry run on snapshot ${d.readAt}`);
console.log(`receiving_session in config read: ${JSON.stringify(d.config?.receivingSession || null)} (the scan pauses on /receiving_session; this replay does not)`);
console.log(`\nnew requests: BEFORE ${before.intents.length} (${before.intents.reduce((t, i) => t + i.qty, 0)} u), AFTER ${after.intents.length} (${after.intents.reduce((t, i) => t + i.qty, 0)} u)`);
console.log(`dropped by this change: ${dropped.length}; added by it: ${added.length}`);
console.log(`\n## dropped, by location · category`);
for (const [k, v] of tally(dropped)) console.log(`- ${k}: ${v.n} requests, ${v.units} u`);
console.log(`\n## FAILURE CHECK — dropped requests for a product the location already holds a cell for: ${droppedPlaced.length}`);
for (const i of droppedPlaced.slice(0, 40)) console.log(`- ${i.dest} ${d.products[i.productId]?.name} [${i.productId}] ${i.sizeKey} ×${i.qty} from ${i.source}`);
console.log(`\n## AFTER — non-pass-through requests at a location with NO cell for the product: ${afterUnplaced.length}`);
for (const i of afterUnplaced.slice(0, 40)) console.log(`- ${i.dest} ${d.products[i.productId]?.name} [${i.productId}] ${i.sizeKey} ×${i.qty} from ${i.source}`);
console.log(`\n## pass-through legs: BEFORE ${before.intents.filter((i) => i.passThrough).length}, AFTER ${after.intents.filter((i) => i.passThrough).length}`);
// Expected additions: a Hub 2 pass-through FOR a placed shop, where Hub 2's own
// target came from a row or leg that no longer arms (the shop's need is then
// carried through its hub, the engine's normal shape); and, under a cap,
// placed products the freed room lets in. Anything else is a finding.
const addedOdd = added.filter((i) => !(i.passThrough && (i.forDests || []).some((d) => placed(d, i.productId))) && !placed(i.dest, i.productId));
console.log(`\n## added: ${added.length} (pass-through for a placed shop: ${added.filter((i) => i.passThrough && (i.forDests || []).some((d) => placed(d, i.productId))).length}; anything else unplaced: ${addedOdd.length})`);
for (const i of added.slice(0, 20)) console.log(`- ${JSON.stringify(i).slice(0, 240)}`);

const closeKey = (c) => `${c.dest}|${c.pid}|${c.sizeKey}|${c.refillId}|${c.cancelReason || c.reason}`;
const bc = new Set((before.closes || []).map(closeKey)), ac = (after.closes || []).filter((c) => !bc.has(closeKey(c)));
console.log(`\n## withdrawals of open requests only AFTER plans: ${ac.length}`);
const ct = {};
for (const c of ac) { const k = `${c.dest} · ${cat(c.pid)} · ${c.cancelReason || c.reason}${placed(c.dest, c.pid) ? " · PLACED!" : ""}`; ct[k] = (ct[k] || 0) + 1; }
for (const [k, n] of Object.entries(ct).sort((a, b) => b[1] - a[1])) console.log(`- ${n} × ${k}`);

let rows = 0, rowsIntents = 0;
const rowLocs = {};
for (const [loc, byPid] of Object.entries(d.targets || {})) for (const [pid, bySize] of Object.entries(byPid || {})) {
  if (placed(loc, pid)) continue;
  const pos = Object.values(bySize || {}).some((r) => r && typeof r.target === "number" && r.target > 0);
  if (!pos) continue;
  rows++; rowLocs[loc] = (rowLocs[loc] || 0) + 1;
  if (after.intents.some((i) => i.dest === loc && i.productId === pid && !i.passThrough)) rowsIntents++;
}
console.log(`\n## explicit /stock_targets: products with a POSITIVE row at a location holding no cell: ${rows} ${JSON.stringify(rowLocs)}; of those, raising a request of their own AFTER: ${rowsIntents}`);
