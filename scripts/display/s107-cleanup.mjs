// ─── S107-DOUBLEDISPLAY cleanup (Junid, 18 Dec 2026) ──────────────────────────
// ONE display per product per division. Two steps, both reversible (rows are CLOSED = history,
// slots are TOMBSTONED with prevSize; nothing is deleted):
//   SOLD  — a display the till rule already judged sold (closeDisplayRowOnSale reached a verdict and
//           the transaction aborted on a cold cache, lease "every candidate row was taken…"): close it.
//   DOUBLE— a product live at both shops of a division: keep one by evidence, move the rest to history.
//           Evidence order: a size sold to zero at its booked hub after registration is not on display;
//           staff by hand beats the catch-up script / an unknown writer; the latest registration wins.
//           Where that cannot decide, keep the latest and LIST it.
//
//   node scripts/display/s107-cleanup.mjs                 # dry run → data/plan-<stamp>.json
//   node scripts/display/s107-cleanup.mjs --apply         # backup (new file) → write → undo log
//   node scripts/display/s107-cleanup.mjs --undo <undo-log.json> [--apply]
// Reads per product (never a whole node). Writes only settings/displaySlots/{store}/{pid} and
// settings/displayRows/{store}/{pid}/{rowId}. No stock, orders, requests, displaySent.
import fs from "fs";
import { createRequire } from "module";
import { db } from "../specials/_db.mjs";
const require = createRequire(import.meta.url);
const { claimClose } = require("../../functions/displayRows/lib.cjs");

const D = process.env.HOME + "/brain/workers/S107-DOUBLEDISPLAY/data";
const RB = process.env.HOME + "/marathon-rollbacks/2026-12-18-S107-DOUBLEDISPLAY";
fs.mkdirSync(RB, { recursive: true });
const APPLY = process.argv.includes("--apply");
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const val = async (p) => (await db.ref(p).once("value")).val();
const live = (s) => !!s && typeof s.sizeKey === "string" && s.sizeKey.length > 0 && s.sizeKey !== "_";
const writeNew = (file, obj) => { fs.writeFileSync(file, JSON.stringify(obj, null, 1), { flag: "wx" }); return file; };
const coldSafe = (fn) => (cur) => (cur === null ? null : fn(cur));
const DIV = { 2: ["marathon-pe", "trophy"], 1: ["concrete", "marathon-pine"] };
const BY = "system:s107-cleanup";

// ── UNDO ────────────────────────────────────────────────────────────────────
const undoFile = arg("--undo");
if (undoFile) {
  const log = JSON.parse(fs.readFileSync(undoFile, "utf8"));
  let restored = 0, skipped = 0;
  for (const e of log) for (const w of e.writes) {
    const cur = await val(w.path);
    if (JSON.stringify(cur) !== JSON.stringify(w.after)) { skipped++; console.log(`skip ${w.path}: changed since the cleanup`); continue; }
    if (APPLY) {
      const t = await db.ref(w.path).transaction(coldSafe((c) => (JSON.stringify(c) === JSON.stringify(w.after) ? w.before : undefined)));
      if (t.committed) restored++; else { skipped++; console.log(`skip ${w.path}: changed during undo`); }
    } else restored++;
  }
  console.log(`${APPLY ? "UNDO" : "UNDO DRY RUN"}: ${restored} path(s) ${APPLY ? "restored" : "would be restored"}, ${skipped} skipped`);
  process.exit(0);
}

// ── EVIDENCE ────────────────────────────────────────────────────────────────
const sales = JSON.parse(fs.readFileSync(D + "/sales-since-2026-11-01.json", "utf8"));
const SALES_FROM = "2026-11-01T00:00:00.000Z";
const salesBy = new Map();
for (const m of sales) { const k = `${m.pid}::${m.sizeKey}`; (salesBy.get(k) || salesBy.set(k, []).get(k)).push(m); }
/** The display's size sold to ZERO at its booked hub after it was registered (stock at the sale, from the movement). */
const soldAfter = (pid, sizeKey, hub, at) => (salesBy.get(`${pid}::${sizeKey}`) || []).find((m) =>
  hub && m.from === hub && m.ts > at && m.after && typeof m.after === "object" && m.after[hub] === 0) || null;
const isStaff = (r) => !!r && typeof r.openedBy === "string" && r.openedBy.length > 0 && !r.openedBy.startsWith("system:");

const plan = { sold: [], doubles: [], undecided: [], skipped: [] };

// SOLD: the till rule's own verdicts that the cold-cache abort threw away.
const leases = JSON.parse(fs.readFileSync(D + "/sold-to-zero-leases.json", "utf8"))
  .filter((h) => h.lease && /concurrent execution/.test(h.lease.refused || ""));
const soldKeys = new Set();
for (const h of leases) {
  const [mvId, mvTs] = h.mv[h.mv.length - 1];
  const slot = await val(`settings/displaySlots/${h.store}/${h.pid}`);
  const rows = (await val(`settings/displayRows/${h.store}/${h.pid}`)) || {};
  if (!live(slot) || slot.sizeKey !== h.size || !(slot.at < mvTs)) { plan.skipped.push({ ...h, why: "slot changed since the sale" }); continue; }
  const open = Object.values(rows).filter((r) => r && r.status === "open");
  const hit = open.filter((r) => r.sizeKey === h.size && (r.openedAt || "") < mvTs);
  if (!hit.length) { plan.skipped.push({ ...h, why: "no open row of that size from before the sale" }); continue; }
  const keepOpen = open.filter((r) => !hit.includes(r));
  plan.sold.push({ store: h.store, pid: h.pid, name: h.name, size: h.size, hub: h.hub, movementId: mvId, saleAt: mvTs,
    closeRows: hit.map((r) => r.rowId), clearSlot: keepOpen.length === 0, slotAt: slot.at });
  soldKeys.add(`${h.store}|${h.pid}`);
}

// DOUBLES: every product of data/doubles-rows.json, read FRESH.
const X = JSON.parse(fs.readFileSync(D + "/doubles-rows.json", "utf8"));
for (const e of Object.values(X)) {
  const shops = DIV[e.div];
  const cands = [];
  for (const s of shops) {
    if (soldKeys.has(`${s}|${e.pid}`)) continue;                       // the SOLD step takes this shop's registration
    const slot = await val(`settings/displaySlots/${s}/${e.pid}`);
    const rows = (await val(`settings/displayRows/${s}/${e.pid}`)) || {};
    const open = Object.values(rows).filter((r) => r && r.status === "open");
    if (!live(slot) && !open.length) continue;
    const size = live(slot) ? slot.sizeKey : open[0].sizeKey;
    const backing = open.filter((r) => r.sizeKey === size).sort((a, b) => String(b.openedAt).localeCompare(String(a.openedAt)))[0] || null;
    const at = (live(slot) && slot.at) || backing?.openedAt || "";
    const hub = (live(slot) && slot.bookedHub) || backing?.bookedHub || null;
    const sold = soldAfter(e.pid, size, hub, at);
    cands.push({ store: s, size, at, hub, staff: isStaff(backing), who: backing ? backing.openedBy : "slot-only",
      sold: sold ? { id: sold.id, ts: sold.ts } : null, slotLive: live(slot), slotAt: live(slot) ? slot.at : null,
      openRows: open.map((r) => r.rowId), name: (live(slot) && slot.productName) || backing?.productName || "" });
  }
  if (cands.length < 2) continue;                                       // no longer a double
  const rank = (a, b) => (a.at === b.at ? (a.store > b.store ? -1 : 1) : (a.at > b.at ? -1 : 1));
  let pool = cands.filter((c) => !c.sold);
  let reason, undecided = null;
  if (!pool.length) { pool = cands; reason = "every registration's size sold after it was registered; kept the latest"; undecided = reason; }
  else if (pool.length < cands.length) reason = "the other registration's size sold after it was registered";
  const staffPool = pool.filter((c) => c.staff);
  if (staffPool.length) {
    if (staffPool.length < pool.length && !reason) reason = "registered by staff by hand; the other by the catch-up script or an unknown writer";
    pool = staffPool;
  } else if (pool.length > 1 && !undecided) {
    undecided = "no staff registration among them (catch-up script / slot without a record); kept the latest";
  }
  pool.sort(rank);
  const keep = pool[0];
  if (!reason) reason = pool.length > 1 ? "latest staff registration wins" : "only registration left";
  if (pool.length > 1 && keep.at === pool[1].at && !undecided) undecided = "two registrations at the same instant; kept by shop order";
  const losers = cands.filter((c) => c !== keep);
  const entry = { div: e.div, pid: e.pid, name: keep.name || losers[0].name, keep, losers, reason,
    sameSize: losers.every((l) => l.size === keep.size) };
  plan.doubles.push(entry);
  if (undecided) plan.undecided.push({ pid: e.pid, name: entry.name, div: e.div, why: undecided,
    kept: `${keep.store} size ${keep.size} (${keep.at})`, moved: losers.map((l) => `${l.store} size ${l.size} (${l.at})`) });
}

const planFile = writeNew(`${D}/plan-${stamp}.json`, plan);
const diff = plan.doubles.filter((d) => !d.sameSize).length;
console.log(`plan: ${planFile}`);
console.log(`SOLD (till verdicts lost to the transaction bug): ${plan.sold.length} to close; skipped ${plan.skipped.length}`);
console.log(`DOUBLES: ${plan.doubles.length} products (different sizes ${diff}, same size ${plan.doubles.length - diff}); undecided ${plan.undecided.length}`);
const reasons = {}; for (const d of plan.doubles) reasons[d.reason] = (reasons[d.reason] || 0) + 1; console.log(reasons);
const aj = plan.doubles.find((d) => d.pid === "p1785158942026");
if (aj) console.log("AJ4 Black Red:", aj.keep.store, aj.keep.size, "←", aj.losers.map((l) => `${l.store} ${l.size}`).join(","), "|", aj.reason);
if (!APPLY) process.exit(0);

// ── APPLY ───────────────────────────────────────────────────────────────────
const now = new Date().toISOString();
const touched = new Set();
for (const s of plan.sold) { touched.add(`settings/displaySlots/${s.store}/${s.pid}`); for (const r of s.closeRows) touched.add(`settings/displayRows/${s.store}/${s.pid}/${r}`); }
for (const d of plan.doubles) for (const l of d.losers) { touched.add(`settings/displaySlots/${l.store}/${d.pid}`); for (const r of l.openRows) touched.add(`settings/displayRows/${l.store}/${d.pid}/${r}`); }
const backup = {}; for (const p of touched) backup[p] = await val(p);
console.log("backup:", writeNew(`${RB}/backup-${stamp}.json`, backup), Object.keys(backup).length, "paths");

const undo = [];
const closeRow = async (path, reason, via, ref) => {
  const before = backup[path];
  const t = await db.ref(path).transaction(coldSafe((cur) => claimClose(cur, { at: now, reason, via, movementId: ref })));
  const after = t.snapshot && t.snapshot.val();
  return t.committed && after && after.status === "closed" && after.closedAt === now ? { path, before, after } : null;
};
const clearSlot = async (path, expect, source, extra) => {
  const before = backup[path];
  const t = await db.ref(path).transaction(coldSafe((cur) => (!live(cur) || cur.sizeKey !== expect.sizeKey || cur.at !== expect.at ? undefined
    : { ...cur, size: null, sizeKey: null, source, at: now, by: BY, orderId: null, prevSize: cur.size || null, ...extra })));
  const after = t.snapshot && t.snapshot.val();
  return t.committed && after && after.sizeKey === null && after.at === now ? { path, before, after } : null;
};

for (const s of plan.sold) {
  const writes = [];
  for (const r of s.closeRows) { const w = await closeRow(`settings/displayRows/${s.store}/${s.pid}/${r}`, "sold", "s107_sale_replay", s.movementId); if (w) writes.push(w); }
  if (s.clearSlot && writes.length) {
    const w = await clearSlot(`settings/displaySlots/${s.store}/${s.pid}`, { sizeKey: s.size, at: s.slotAt }, "display_sold", { soldRef: s.movementId });
    if (w) writes.push(w);
  }
  undo.push({ step: "sold", pid: s.pid, name: s.name, store: s.store, sizesBefore: [s.size], sizesAfter: [],
    reason: `size ${s.size} sold to zero at ${s.hub} on ${s.saleAt} (till rule verdict, lost to the transaction bug)`, writes });
}
for (const d of plan.doubles) {
  const writes = [];
  for (const l of d.losers) {
    if (l.slotLive) {
      const w = await clearSlot(`settings/displaySlots/${l.store}/${d.pid}`, { sizeKey: l.size, at: l.slotAt }, "division_replaced",
        { replacedBy: { store: d.keep.store, size: d.keep.size, at: d.keep.at } });
      if (w) writes.push(w); else { console.log(`skip ${d.name} ${l.store}: slot changed since the plan`); continue; }
    }
    for (const r of l.openRows) { const w = await closeRow(`settings/displayRows/${l.store}/${d.pid}/${r}`, "replaced", "s107_division", `${d.keep.store}:${d.keep.at}`); if (w) writes.push(w); }
  }
  undo.push({ step: "double", pid: d.pid, name: d.name, div: d.div,
    sizesBefore: [`${d.keep.store}:${d.keep.size}`, ...d.losers.map((l) => `${l.store}:${l.size}`)], sizesAfter: [`${d.keep.store}:${d.keep.size}`],
    reason: d.reason, writes });
}
const undoPath = writeNew(`${RB}/undo-log-${stamp}.json`, undo);
console.log("undo log:", undoPath, "| writes:", undo.reduce((n, e) => n + e.writes.length, 0));
console.log(`undo: node scripts/display/s107-cleanup.mjs --undo ${undoPath} --apply`);
process.exit(0);
