// ─── S27-HUBMOVE: Hub 2 → Marathon PE consolidation (Junid, 5 Dec 2026, 14:34/14:46) ──
// Junid: move every T-shirt, golf shirt and polo Hub 2's system shows to Marathon PE (every size, every unit), and
// soccer jerseys that first arrived at Hub 2 from about 25 Oct. Nothing else. Each line is a normal transfer through
// the server movement writer (functions/lib/admin-movement.cjs, transfer_out hub2 → marathon-pe) with the reason
// below, so every unit has a ledger row with before/after. No silent edit.
//
// SCOPE (decided from the data, one rule, listed in the plan):
//   T-SHIRT  categoryKey t-shirts | golf-t-shirts AND subcategory T-Shirts | Polos | "Clothing — Uncategorized",
//            unless the name says jersey (→ JERSEY rule) or belt / vest (→ UNCLEAR).
//   JERSEY   categoryKey soccer-jerseys with subcategory Jerseys | "Clothing — Uncategorized", or a T-SHIRT-key
//            product named "jersey": moves only if its FIRST ledger arrival at Hub 2 is on/after 2026-10-25.
//   anything else stays. Conflicting labels (e.g. a "T-Shirt" filed under hoodies) stay at Hub 2 and are LISTED.
//
// RESERVATIONS: on-hand (/stock qty) already EXCLUDES units handed for a website order (S22 online reserve), so a
// handed unit is not moved and its reservation is untouched. A website line still waiting on its Hub 2 pick holds a
// unit at Hub 2 (/online_reservations locs.hub2): such units are moved too, and the line is listed so it can follow.
//
// Modes:  --plan <out.json>                       dry run: reads only, writes the plan (and the rollback file body)
//         --execute <plan.json> --rollback <file> writes the rollback file FIRST, then moves each line
//         --undo <rollback.json> --execute        moves each landed line back (marathon-pe → hub2), same writer
import { readFileSync, writeFileSync, existsSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
export const REASON = "Hub 2 to Marathon PE consolidation, Junid 5 Dec";
const ACTOR = "system:s27-hubmove";
const FROM = "hub2", TO = "marathon-pe";
const JERSEY_FROM = "2026-10-25";

const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
const { applyMovementAdmin, stockCellKey } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const cellsOf = (node) => Array.isArray(node) ? Object.fromEntries(node.map((v, i) => [String(i), v]).filter(([, v]) => v)) : (node || {});

export function classify(p, firstArrival) {
  const ck = p.categoryKey, sc = p.subcategory, name = String(p.name || "");
  const tsKey = ck === "t-shirts" || ck === "golf-t-shirts";
  const tsSub = sc === "T-Shirts" || sc === "Polos" || sc === "Clothing — Uncategorized";
  const jerseySub = sc === "Jerseys" || sc === "Clothing — Uncategorized";
  const jerseyRule = () => (firstArrival && firstArrival.slice(0, 10) >= JERSEY_FROM
    ? { scope: "jersey_new", move: true } : { scope: "jersey_old", move: false, firstArrival: firstArrival || null });
  if (tsKey && tsSub) {
    if (/jersey/i.test(name)) return jerseyRule();
    if (/\bbelt\b|\bvest\b/i.test(name)) return { scope: "unclear", move: false, why: "filed as t-shirt but named belt/vest" };
    return { scope: ck === "golf-t-shirts" ? "golf_polo" : "t_shirt", move: true };
  }
  if (ck === "soccer-jerseys" && jerseySub) return jerseyRule();
  if (tsKey || ck === "soccer-jerseys" || sc === "T-Shirts" || sc === "Polos") return { scope: "unclear", move: false, why: `category ${ck || "none"} / ${sc || "none"} disagree` };
  if (p.category === "Clothing" && !ck) return { scope: "unclear", move: false, why: "clothing with no category" };
  return { scope: "out", move: false };
}

async function plan(out) {
  const arrivals = JSON.parse(readFileSync(opt("--arrivals"), "utf8"));   // { pid: firstArrivalIso } from the ledger scan
  const stock = cellsOf(await val(`stock/${FROM}`));
  const lines = [], unclear = [], jerseyOld = [];
  for (const pid of Object.keys(stock)) {
    const cells = cellsOf(stock[pid]);
    const units = Object.values(cells).reduce((n, c) => n + Math.max(0, Number(c && c.qty) || 0), 0);
    if (units <= 0) continue;
    const p = await val(`products/${pid}`);
    if (!p) continue;
    const c = classify(p, arrivals[pid]);
    if (c.scope === "unclear") { unclear.push({ pid, name: p.name, units, categoryKey: p.categoryKey || null, subcategory: p.subcategory || null, why: c.why }); continue; }
    if (c.scope === "jersey_old") { jerseyOld.push({ pid, name: p.name, units, firstArrival: c.firstArrival }); continue; }
    if (!c.move) continue;
    const holds = (await val(`online_reservations/${pid}`)) || {};
    for (const [sizeKey, cell] of Object.entries(cells)) {
      const qty = Number(cell && cell.qty) || 0;
      if (qty <= 0) continue;
      const held = Object.entries(holds[sizeKey] || {}).filter(([, r]) => r && r.locs && Number(r.locs[FROM]) > 0).map(([orderId, r]) => ({ orderId, ref: r.ref || null, qty: Number(r.locs[FROM]) }));
      const size = sizeKey === "_" ? "Free Size" : String(sizeKey).replace(/_/g, ".");
      lines.push({ pid, name: p.name, scope: c.scope, size: cell.size || size, sizeKey, qty, mvBefore: cell.mv || null, held,
        image: p.thumbUrl || p.imageThumb || p.image || p.imageUrl || (Array.isArray(p.images) ? p.images[0] : null) || null,
        movementId: `s27hub_${pid}_${sizeKey}` });
    }
  }
  const units = lines.reduce((n, l) => n + l.qty, 0);
  const products = new Set(lines.map((l) => l.pid)).size;
  writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), reason: REASON, from: FROM, to: TO, products, units, lines, unclear, jerseyOld }, null, 1));
  console.log(JSON.stringify({ products, units, lines: lines.length, heldLines: lines.filter((l) => l.held.length).length, unclear: unclear.length, jerseyOld: jerseyOld.length }));
}

async function execute(planFile, rollbackFile) {
  const P = JSON.parse(readFileSync(planFile, "utf8"));
  if (existsSync(rollbackFile)) throw new Error("rollback file exists — refusing to overwrite: " + rollbackFile);
  // ROLLBACK FIRST: every planned line, before anything moves; results appended as each lands.
  const rb = { at: new Date().toISOString(), reason: REASON, from: FROM, to: TO, undo: "node scripts/s27-hub2-to-pe.mjs --undo <this file> --execute", planned: P.lines.map((l) => ({ pid: l.pid, size: l.size, sizeKey: l.sizeKey, plannedQty: l.qty, movementId: l.movementId })), results: [] };
  writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  const nowIso = () => new Date().toISOString();
  for (const l of P.lines) {
    // move what Hub 2 holds NOW (a sale since the plan is never erased); the writer refuses to overdraw
    const cell = await val(`stock/${FROM}/${l.pid}/${l.sizeKey}`);
    const qty = Math.max(0, Number(cell && cell.qty) || 0);
    let r;
    if (qty <= 0) r = { ok: false, reason: "nothing_left" };
    else r = await applyMovementAdmin(db, { type: "transfer_out", productId: l.pid, size: l.size, sizeKey: l.sizeKey, qty, from: FROM, to: TO,
      reason: REASON, movementId: l.movementId, actor: ACTOR, actorRole: "admin", link: { s27: "hub2-to-pe-consolidation" } }, { nowIso: nowIso() });
    rb.results.push({ pid: l.pid, sizeKey: l.sizeKey, size: l.size, planned: l.qty, moved: r.ok && !r.idempotent ? qty : (r.idempotent ? "already" : 0), ...r });
    writeFileSync(rollbackFile, JSON.stringify(rb, null, 1));
  }
  const moved = rb.results.filter((x) => typeof x.moved === "number" && x.moved > 0);
  console.log(JSON.stringify({ lines: P.lines.length, movedLines: moved.length, unitsMoved: moved.reduce((n, x) => n + x.moved, 0), refused: rb.results.filter((x) => !x.ok).map((x) => [x.pid, x.sizeKey, x.reason]) }));
}

async function undo(rollbackFile) {
  const rb = JSON.parse(readFileSync(rollbackFile, "utf8"));
  for (const x of rb.results) {
    if (!(typeof x.moved === "number" && x.moved > 0)) continue;
    const r = await applyMovementAdmin(db, { type: "transfer_out", productId: x.pid, size: x.size, sizeKey: x.sizeKey, qty: x.moved, from: TO, to: FROM,
      reason: "Undo: " + REASON, movementId: `${x.movementId}_undo`, actor: ACTOR, actorRole: "admin", link: { s27: "hub2-to-pe-undo" } }, { nowIso: new Date().toISOString() });
    console.log(x.pid, x.sizeKey, x.moved, r.ok ? "back" : r.reason);
  }
}

if (opt("--plan")) await plan(opt("--plan"));
else if (opt("--undo") && argv.includes("--execute")) await undo(opt("--undo"));
else if (argv.includes("--execute") && opt("--execute") && opt("--rollback")) await execute(opt("--execute"), opt("--rollback"));
else console.log("usage: --plan out.json --arrivals a.json | --execute plan.json --rollback rb.json | --undo rb.json --execute");
process.exit(0);
