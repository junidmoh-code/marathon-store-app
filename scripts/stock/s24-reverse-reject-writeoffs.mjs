// ─── REVERSE THE 304 CLEAN REJECT WRITE-OFFS, KEPT OFF THE WEBSITE (Junid, 5 Dec 2026) ───
//
// Junid's coded instruction of 11:43, 5 Dec: reverse the clean candidates of
// ~/brain/reports/S24-reject-zeroes.json (343 minus the 39 on its double-count
// list), each back at its location with the quantity removed, as a stock
// movement with the reason below; the restored units are UNVERIFIED and never
// offered on the website (/online_unverified, scripts/shopify/pickableStock.mjs).
//
//   node scripts/stock/s24-reverse-reject-writeoffs.mjs --list FILE                    dry run (default): what it would do
//   node scripts/stock/s24-reverse-reject-writeoffs.mjs --list FILE --rollback OUT     write the rollback file (every cell's before)
//   node scripts/stock/s24-reverse-reject-writeoffs.mjs --list FILE --apply --rollback-file OUT [--start N] [--count M]
//   node scripts/stock/s24-reverse-reject-writeoffs.mjs --undo RESULT_FILE --apply      undo what a run applied (cells untouched since)
//
// PER CELL, IN THIS ORDER (never stock before the mark):
//   1. re-check by exact key: same quantity as the list, not written since the
//      list was made (LIST_AT), no ledger row on it since (one ts-index read per
//      batch), no mark already. Anything else → SKIPPED, never written.
//   2. write the mark /online_unverified/{pid}/{cellKey}/{loc}.
//   3. add the quantity back: applyMovementAdmin adjustment `to` loc, guarded by
//      expectQty AND expectMv (a movement since the re-check refuses it).
//      Refused → the mark is removed again and the cell is SKIPPED.
//   4. read back the cell and the ledger row.

import { readFileSync, writeFileSync, existsSync } from "fs";
import { createRequire } from "module";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "../adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const { applyMovementAdmin, stockCellKey } = require(join(ROOT, "functions/lib/admin-movement.cjs"));

export const REASON = "reject write-off reversed, new 3-reject rule, Junid 5 Dec";
export const ACTOR = "system:s24-reversal";
export const LIST_AT = "2026-12-05T09:28:00.000Z";   // the list was made 11:28 SAST
export const UNVERIFIED_PATH = "online_unverified";

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const APPLY = argv.includes("--apply");

export function cleanList(doc) {
  const all = doc.candidates || [];
  return all.filter((r) => !r.doubleCountRisk).map((r) => ({
    writeoffId: r.writeoffId, loc: r.locationId, pid: r.productId, product: r.product, size: r.size,
    cellKey: stockCellKey(r.size), qty: Number(r.qtyRemoved), qtyAtList: r.since?.qtyToday,
    movementId: `s24rev_${r.writeoffId}`.replace(/[.#$/\[\]\s]/g, "_"),
  }));
}

/** Why this cell must not be written now, or null. PURE. */
export function skipReason(item, cell, mark, movedSince, rowExists = false) {
  // A mark this run wrote whose stock write never happened (killed between the two) is RESUMED, not skipped (architect, #1101).
  if (!(item.qty > 0)) return "nothing to put back";
  if (item.qtyAtList !== 0) return `the list showed ${item.qtyAtList} (only empty cells are reversed)`;
  const q = cell && typeof cell.qty === "number" ? cell.qty : 0;
  if (q !== item.qtyAtList) return `quantity changed since the list: now ${q}`;
  const up = cell?.updatedAt ? Date.parse(cell.updatedAt) : 0;
  if (up > Date.parse(LIST_AT)) return `the cell was written since the list (${cell.updatedAt})`;
  if (movedSince.length) return `stock movement since the list: ${movedSince.map((m) => `${m.type} ${m.qty} at ${m.ts}`).join("; ")}`;
  if (mark && !(mark.movementId === item.movementId && !rowExists)) return "already marked unverified";
  return null;
}

async function main() {
  const admin = adminRequire(import.meta.url)("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const get = async (p) => (await db.ref(p).once("value")).val();

  if (opt("--undo")) return undo(db, get, admin);

  const listFile = opt("--list");
  if (!listFile) throw new Error("--list FILE required");
  const items = cleanList(JSON.parse(readFileSync(listFile, "utf8")));
  const start = Number(opt("--start") || 0), count = Number(opt("--count") || items.length);
  const slice = items.slice(start, start + count);

  // Ledger rows since the list, by the ts index (one read), for these cells only.
  const since = (await db.ref("stock_movements").orderByChild("ts").startAt(LIST_AT).once("value")).val() || {};
  const movedSinceFor = (it) => Object.values(since).filter((m) => m && m.productId === it.pid && m.size != null
    && stockCellKey(m.size) === it.cellKey && (m.from === it.loc || m.to === it.loc));

  if (opt("--rollback")) {
    const rows = [];
    for (const it of items) {
      const [cell, mark] = await Promise.all([get(`stock/${it.loc}/${it.pid}/${it.cellKey}`), get(`${UNVERIFIED_PATH}/${it.pid}/${it.cellKey}/${it.loc}`)]);
      rows.push({ ...it, cellBefore: cell, markBefore: mark });
    }
    const out = { madeAt: new Date().toISOString(), listFile, count: rows.length, units: rows.reduce((s, r) => s + r.qty, 0), reason: REASON, actor: ACTOR, rows };
    writeFileSync(opt("--rollback"), JSON.stringify(out, null, 1));
    const back = JSON.parse(readFileSync(opt("--rollback"), "utf8"));
    console.log(`rollback written and read back: ${back.rows.length} cells, ${back.units} units → ${opt("--rollback")}`);
    return;
  }

  const results = [];
  if (APPLY && !(opt("--rollback-file") && existsSync(opt("--rollback-file")))) throw new Error("--apply needs --rollback-file (written first)");
  for (const it of slice) {
    const cellPath = `stock/${it.loc}/${it.pid}/${it.cellKey}`;
    const markPath = `${UNVERIFIED_PATH}/${it.pid}/${it.cellKey}/${it.loc}`;
    const [cell, mark, row] = await Promise.all([get(cellPath), get(markPath), get(`stock_movements/${it.movementId}`)]);
    if (row) { results.push({ ...it, outcome: "skipped", why: "already reversed (ledger row exists)" }); continue; }
    const why = skipReason(it, cell, mark, movedSinceFor(it), !!row);
    if (why) { results.push({ ...it, outcome: "skipped", why }); console.log(`SKIP ${it.loc} ${it.pid} ${it.size}: ${why}`); continue; }
    if (!APPLY) { results.push({ ...it, outcome: "would_reverse" }); continue; }
    // 2. the mark FIRST
    await db.ref(markPath).set({ qty: it.qty, at: admin.database.ServerValue.TIMESTAMP, reason: REASON, writeoffId: it.writeoffId, movementId: it.movementId, by: "S24-REJECT" });
    // 3. the stock, guarded
    let r;
    try {
      r = await applyMovementAdmin(db, {
        type: "adjustment", productId: it.pid, size: it.size, sizeKey: it.cellKey, qty: it.qty, to: it.loc,
        movementId: it.movementId, actor: ACTOR, actorRole: "system", reason: REASON,
        link: { refillId: null }, expectQty: cell && typeof cell.qty === "number" ? cell.qty : 0, expectMv: cell?.mv ?? null,
      }, { nowIso: new Date().toISOString() });
    } catch (e) { r = { ok: false, reason: `threw: ${String(e?.message || e)}` }; }
    if (!r?.ok) {
      await db.ref(markPath).remove();
      results.push({ ...it, outcome: "skipped", why: `stock write refused: ${r?.reason}` });
      console.log(`SKIP ${it.loc} ${it.pid} ${it.size}: write refused ${r?.reason}`);
      continue;
    }
    const [after, rowAfter, markNow] = await Promise.all([get(cellPath), get(`stock_movements/${it.movementId}`), get(markPath)]);
    const ok = after?.qty === (cell?.qty || 0) + it.qty && rowAfter?.type === "adjustment" && rowAfter?.reason === REASON && markNow?.qty === it.qty;
    results.push({ ...it, outcome: ok ? "reversed" : "CHECK", qtyAfter: after?.qty, rowOk: !!rowAfter, markOk: !!markNow });
    console.log(`${ok ? "OK  " : "CHECK"} ${it.loc} ${it.pid} ${it.size} +${it.qty} → ${after?.qty}`);
    if (!ok) break;   // stop at the first thing that looks off
  }
  const outFile = opt("--out") || `s24-reversal-result-${start}-${Date.now()}.json`;
  writeFileSync(outFile, JSON.stringify({ at: new Date().toISOString(), apply: APPLY, results }, null, 1));
  const n = (o) => results.filter((x) => x.outcome === o);
  console.log(`${APPLY ? "applied" : "dry run"}: ${n("reversed").length || n("would_reverse").length} cells, ${(APPLY ? n("reversed") : n("would_reverse")).reduce((s, x) => s + x.qty, 0)} units; skipped ${n("skipped").length}; check ${n("CHECK").length} → ${outFile}`);
}

async function undo(db, get, admin) {
  const doc = JSON.parse(readFileSync(opt("--undo"), "utf8"));
  for (const it of doc.results.filter((x) => x.outcome === "reversed")) {
    const cellPath = `stock/${it.loc}/${it.pid}/${it.cellKey}`;
    const cell = await get(cellPath);
    if (cell?.mv !== it.movementId) { console.log(`LEFT ${it.loc} ${it.pid} ${it.size}: moved since (mv ${cell?.mv})`); continue; }
    if (!APPLY) { console.log(`would undo ${it.loc} ${it.pid} ${it.size} -${it.qty}`); continue; }
    const r = await applyMovementAdmin(db, { type: "adjustment", productId: it.pid, size: it.size, sizeKey: it.cellKey, qty: it.qty, from: it.loc,
      movementId: `${it.movementId}_undo`, actor: ACTOR, actorRole: "system", reason: `undo: ${REASON}`, expectQty: cell.qty, expectMv: it.movementId }, { nowIso: new Date().toISOString() });
    if (r?.ok) await db.ref(`${UNVERIFIED_PATH}/${it.pid}/${it.cellKey}/${it.loc}`).remove();
    console.log(`${r?.ok ? "UNDONE" : "REFUSED"} ${it.loc} ${it.pid} ${it.size} ${r?.reason || ""}`);
  }
}

if (process.argv[1] && process.argv[1].endsWith("s24-reverse-reject-writeoffs.mjs")) {
  main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
}
