// ─── REVERSE CENTRAL → HUB 2 BAG FULFILS NOBODY SOLVED (Junid, 30 Nov 2026) ──
// Junid asked for these to be reversed: the scan raised a Hub 2 ← Central
// request for every new bag Central received (categoryPolicy/bags hub2, an
// unscoped leg), and on 30 Nov Central fulfilled some of them. A new product
// goes to a location only when Junid Solves it there.
//
// TARGET — every FULFILLED /refill_requests row since --since (default
// 2026-11-26T00:00Z) that is
//   • Hub 2 ← Central, raised by the scan (createdFrom.engine === true), a bag
//     (policyCategoryKey === "bags");
//   • for a bag NEVER placed at Hub 2 before this refill: the Hub 2 node holds
//     exactly one cell, that cell's last write IS this refill's movement and
//     its v is 0 (applyMovement creates a new cell at v 0 and bumps v on every
//     later write — a Solve seed underneath would have made it 1), and there
//     is no Hub 2 /stock_targets row and no seat for it.
//
// THE REVERSAL, per line:
//   1. the units go back the way they came through the server movement writer
//      (functions/lib/admin-movement.cjs applyMovementAdmin): transfer_out
//      Hub 2 → Central, the original qty, reason "unsolved_new_product_reversal",
//      link.refillId = the original request, movementId "rrfrev_<request id>"
//      (idempotent — a re-run moves nothing twice). Never past zero: a unit
//      that has since sold or moved on refuses the line (listed, not forced);
//      the pre-check also requires the Hub 2 cell to still hold exactly what
//      the refill put there, untouched since.
//   2. Hub 2 must read NOT PLACED afterwards, or the next scan re-arms it: the
//      engine's carriage test is "Hub 2 holds a cell" (storeCarries), and a
//      cell is never deleted by a movement. So the one cell THIS refill created
//      is removed by transaction, only while it holds 0 and its last write is
//      this reversal's own movement — a sale, count or arrival in between
//      keeps it. Nothing else under /stock is touched.
//   3. the refill's engine lock (refill_engine/open/hub2/{pid}/{size}) is
//      released by transaction, only while it still names this request.
//   4. the request keeps status "fulfilled" (it was) and gains a `reversal`
//      record { movementId, qty, at, reason } — a cancel would read to the
//      engine as a human rejection.
// No sale is touched. Central's quantity returns to what it was before the refill.
//
// Also writes the handover sheet for Central staff (product, size, qty,
// request id) as Markdown — `--sheet <path.md>`.
//
//   node scripts/reverse-unsolved-hub2-bags.mjs                 # dry run (default)
//   node scripts/reverse-unsolved-hub2-bags.mjs --execute [--since ISO] [--sheet out.md] [--json out.json]
import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";
import { judgeReversalLine } from "./lib/unsolvedBagReversal.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const EXECUTE = argv.includes("--execute");
const SINCE = opt("--since", "2026-11-26T00:00:00.000Z");
export const REVERSAL_REASON = "unsolved_new_product_reversal";
const ACTOR = "system:reverse-unsolved-hub2-bags";

const req = adminRequire(import.meta.url);
const { policyCategoryKey } = req(join(ROOT, "functions", "lib", "refill-engine.cjs"));
const { applyMovementAdmin, stockCellKey } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
const judgeLine = (input) => judgeReversalLine({ ...input, policyCategoryKey, stockCellKey });

const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
function pushKeyFloor(ms) {
  let t = Math.floor(ms); let s = "";
  for (let i = 0; i < 8; i++) { s = PUSH_CHARS.charAt(t % 64) + s; t = Math.floor(t / 64); }
  return s + "-".repeat(12);
}
async function readWindow(db, startKey, endKey, pageSize = 500) {
  const out = {};
  let cursor = startKey; let first = true;
  for (;;) {
    const snap = await db.ref("refill_requests").orderByKey().startAt(cursor).endAt(endKey).limitToFirst(pageSize + (first ? 0 : 1)).once("value");
    const keys = []; snap.forEach((c) => { keys.push(c.key); });
    let added = 0;
    for (const k of keys) { if (!first && k === cursor) continue; out[k] = snap.child(k).val(); added++; }
    if (!added) break;
    cursor = keys[keys.length - 1]; first = false;
    if (added < pageSize) break;
  }
  return out;
}

(async () => {
  const admin = req("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const once = async (p) => (await db.ref(p).once("value")).val();
  const rows = await readWindow(db, pushKeyFloor(Date.parse(SINCE)), "-\uf8ff");
  // The reversal's three follow-up steps, shared by a fresh line and a resumed one.
  const finish = async ({ id, pid, key, revId, qty, nowIso }) => {
    const pre = await once(`stock/hub2/${pid}/${key}`);
    const cleared = await db.ref(`stock/hub2/${pid}/${key}`).transaction((raw) => {
      const cur = raw === null ? pre : raw;
      if (!cur) return null;
      if (cur.qty !== 0 || cur.mv !== revId) return undefined;   // touched since the reversal — keep it
      return null;
    });
    // Cold-null safe (the #199 lesson): a pre-read stands in for the first
    // null callback; a lock naming another request is kept.
    const lockPath = `refill_engine/open/hub2/${pid}/${key}`;
    const preLock = await once(lockPath);
    await db.ref(lockPath).transaction((raw) => { const cur = raw === null ? preLock : raw; return cur && cur.refillId === id ? null : (raw === null ? null : undefined); });
    await db.ref(`refill_requests/${id}`).transaction((cur) => {
      if (cur === null) return null;
      if (cur.status !== "fulfilled" || cur.reversal) return undefined;
      return { ...cur, reversal: { movementId: revId, qty, at: nowIso, reason: REVERSAL_REASON, by: ACTOR } };
    });
    return cleared.committed && cleared.snapshot.val() === null;
  };

  // RESUME (Sonnet review, #1043): a reversal whose movement landed but whose
  // follow-up steps did not (a crash, a refused cell delete) would fail the
  // judge on a re-run — its cell now carries the reversal's id — and leave the
  // zero cell that reads "placed". A line whose rrfrev_ movement exists and
  // whose request carries no reversal record is finished here instead.
  // Two half-finished shapes, both resumed with the SAME movement id:
  //   • the ledger row exists (the movement completed) — finish the follow-up;
  //   • no ledger row, but Hub 2's cell carries the reversal id (relMv / mv):
  //     the debit leg landed and the credit leg or the row did not —
  //     applyMovementAdmin resumes legs by that stamp, then the follow-up.
  const resumable = [];
  const resumedIds = new Set();
  for (const [id, rr] of Object.entries(rows)) {
    if (!rr || rr.status !== "fulfilled" || rr.requestingLocation !== "hub2" || rr.reversal || !rr.productId) continue;
    const revId = `rrfrev_${id}`;
    const mv = await once(`stock_movements/${revId}`);
    if (mv && mv.reason === REVERSAL_REASON) {
      resumable.push({ id, pid: rr.productId, key: stockCellKey(mv.size), revId, qty: Number(mv.qty) || 0, size: mv.size, inFlight: false, name: (await once(`products/${rr.productId}/name`)) || rr.productId });
      continue;
    }
    const fulfil = rr.fulfilledBy?.movementId ? await once(`stock_movements/${rr.fulfilledBy.movementId}`) : null;
    if (!fulfil) continue;
    const key = stockCellKey(fulfil.size);
    const c = await once(`stock/hub2/${rr.productId}/${key}`);
    if (c && (c.relMv === revId || c.mv === revId || c.lastRelMv === revId)) {
      resumable.push({ id, pid: rr.productId, key, revId, qty: Number(fulfil.qty) || 0, size: fulfil.size, inFlight: true, mvIdOrig: rr.fulfilledBy.movementId, name: (await once(`products/${rr.productId}/name`)) || rr.productId });
    }
  }
  if (resumable.length) {
    console.log(`\nreversals to RESUME (started, not finished): ${resumable.length}`);
    for (const r of resumable) console.log(`  ${r.id} | ${r.name} ×${r.qty} | ${r.revId}${r.inFlight ? " (movement in flight)" : ""}`);
    if (EXECUTE) {
      for (const r of resumable) {
        const nowIso = new Date().toISOString();
        if (r.inFlight) {
          const res = await applyMovementAdmin(db, {
            type: "transfer_out", productId: r.pid, size: r.size, qty: r.qty, from: "hub2", to: "central",
            reason: REVERSAL_REASON, movementId: r.revId, actor: ACTOR, actorRole: "admin", link: { refillId: r.id, reversalOf: r.mvIdOrig },
          }, { nowIso });
          if (!res.ok) { console.log(`  ${r.id} resume refused: ${res.reason}`); continue; }
        }
        console.log(`  ${r.id} resumed — Hub 2 cell cleared: ${await finish({ ...r, nowIso })}`);
        resumedIds.add(r.id);
      }
    }
  }

  const lines = [];
  const resumableIds = new Set(resumable.map((r) => r.id));
  for (const [id, rr] of Object.entries(rows)) {
    if (resumableIds.has(id)) continue;
    if (!rr || rr.status !== "fulfilled" || rr.requestingLocation !== "hub2" || rr.createdFrom?.engine !== true) continue;
    if ((rr.createdFrom?.source || rr.source) !== "central" || !rr.productId) continue;
    const product = await once(`products/${rr.productId}`);
    if (policyCategoryKey(product) !== "bags") continue;
    const movement = rr.fulfilledBy?.movementId ? await once(`stock_movements/${rr.fulfilledBy.movementId}`) : null;
    const hub2Node = await once(`stock/hub2/${rr.productId}`);
    const hub2Target = await once(`stock_targets/hub2/${rr.productId}`);
    const hub2Seat = await once(`refill_engine/seats/hub2/${rr.productId}`);
    const v = judgeLine({ rr, movement, hub2Node, hub2Target, hub2Seat, product });
    lines.push({ id, pid: rr.productId, name: product?.name || rr.productId, size: rr.size, createdAt: rr.createdAt, fulfilledAt: movement?.appliedAt || rr.resolvedAt, by: movement?.by?.personName || rr.resolvedBy || null, ...v });
  }
  lines.sort((a, b) => String(a.fulfilledAt).localeCompare(String(b.fulfilledAt)));
  const todo = lines.filter((l) => l.ok);
  console.log(`# Reverse Central → Hub 2 bag fulfils nobody Solved — ${EXECUTE ? "EXECUTE" : "DRY RUN"}`);
  console.log(`since ${SINCE}: ${Object.keys(rows).length} requests read; fulfilled scan-raised Hub 2 bag lines: ${lines.length}`);
  console.log(`\nto reverse: ${todo.length} lines, ${todo.reduce((t, l) => t + l.qty, 0)} units back to Central`);
  for (const l of todo) console.log(`  ${l.id} | ${l.name} [${l.pid}] ${JSON.stringify(l.size)} ×${l.qty} | fulfilled ${l.fulfilledAt} by ${l.by}`);
  console.log(`\nleft as they are: ${lines.length - todo.length}`);
  for (const l of lines.filter((x) => !x.ok)) console.log(`  ${l.id} | ${l.name} [${l.pid}] ${JSON.stringify(l.size)} | ${l.why}`);

  const results = [];
  if (EXECUTE) {
    const nowIso = new Date().toISOString();
    for (const l of todo) {
      // Re-judge on a fresh read right before moving anything.
      const rr = await once(`refill_requests/${l.id}`);
      const movement = await once(`stock_movements/${l.mvId}`);
      const product = await once(`products/${l.pid}`);
      const v = judgeLine({ rr, movement, hub2Node: await once(`stock/hub2/${l.pid}`), hub2Target: await once(`stock_targets/hub2/${l.pid}`), hub2Seat: await once(`refill_engine/seats/hub2/${l.pid}`), product });
      if (!v.ok) { results.push({ ...l, outcome: `skipped — ${v.why}` }); continue; }
      const revId = `rrfrev_${l.id}`;
      const res = await applyMovementAdmin(db, {
        type: "transfer_out", productId: l.pid, size: movement.size, qty: v.qty, from: "hub2", to: "central",
        reason: REVERSAL_REASON, movementId: revId, actor: ACTOR, actorRole: "admin",
        link: { refillId: l.id, reversalOf: l.mvId },
      }, { nowIso });
      if (!res.ok) { results.push({ ...l, outcome: `skipped — movement refused: ${res.reason}${res.available != null ? ` (Hub 2 holds ${res.available})` : ""}` }); continue; }
      // Hub 2 must read NOT PLACED: remove the one cell this refill created
      // (only while 0 and last written by this reversal), release the lock,
      // stamp the request.
      const cleared = await finish({ id: l.id, pid: l.pid, key: v.key, revId, qty: v.qty, nowIso });
      results.push({ ...l, outcome: "reversed", revId, cellCleared: cleared });
    }
    console.log(`\n## after — re-read`);
    for (const r of results) {
      const rr = await once(`refill_requests/${r.id}`);
      const hub2 = await once(`stock/hub2/${r.pid}`);
      const central = await once(`stock/central/${r.pid}/${r.key || "_"}`);
      const lock = await once(`refill_engine/open/hub2/${r.pid}/${r.key || "_"}`);
      const mv = r.revId ? await once(`stock_movements/${r.revId}`) : null;
      const ok = r.outcome !== "reversed" || (!!mv && !hub2 && !(lock && lock.refillId === r.id) && rr?.reversal?.movementId === r.revId && central?.qty === (r.centralBefore ?? central?.qty));
      r.confirmed = ok; r.centralAfter = central?.qty ?? null;
      console.log(`  ${r.id} ${r.name} ×${r.qty}: ${r.outcome} → Hub 2 node ${hub2 ? JSON.stringify(hub2) : "gone"}, Central ${central?.qty} (before the refill ${r.centralBefore}), lock ${lock ? lock.refillId : "gone"}, reversal ${rr?.reversal?.movementId || "-"}${ok ? "" : "  ✗ NOT CONFIRMED"}`);
    }
  }

  const sheet = opt("--sheet");
  if (sheet) {
    const done = EXECUTE ? results.filter((r) => r.outcome === "reversed") : todo;
    const left = EXECUTE ? results.filter((r) => r.outcome !== "reversed").concat(lines.filter((l) => !l.ok)) : lines.filter((l) => !l.ok);
    const md = [
      EXECUTE ? `# Bags sent to Hub 2 without a Solve — reversed in the app` : `# DRY RUN — bags sent to Hub 2 without a Solve, to be reversed (nothing changed yet)`,
      ``,
      `Prepared ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC for Central. Junid's rule (30 Nov 2026): a new product goes to a location only when Junid Solves it there.`,
      ``,
      EXECUTE
        ? `These Central → Hub 2 refills were raised automatically for new bags nobody Solved to Hub 2, and were sent on 30 Nov. In the app the units are **back at Central** and Hub 2 no longer shows these bags. The physical bags may still be at Hub 2: either bring them back to Central, or tell Junid if they should stay (he will Solve them to Hub 2 and the app will match).`
        : `These Central → Hub 2 refills were raised automatically for new bags nobody Solved to Hub 2, and were sent on 30 Nov. **This is a preview: the app has not been changed.** When the reversal runs, the units will be put back at Central in the app and Hub 2 will stop showing these bags.`,
      ``,
      `| # | Product | Size | Qty | Sent | Original request |`,
      `|---|---|---|---|---|---|`,
      ...done.map((r, i) => `| ${i + 1} | ${r.name} | ${r.size === "_" || r.size === "" ? "one size" : r.size} | ${r.qty} | ${String(r.fulfilledAt).slice(0, 16).replace("T", " ")} UTC by ${r.by || "?"} | \`${r.id}\` |`),
      ``,
      `**Total: ${done.length} lines, ${done.reduce((t, r) => t + r.qty, 0)} bags.**`,
      ...(left.length ? [``, `## Not reversed (left as they are)`, ``, `| Product | Size | Why | Request |`, `|---|---|---|---|`,
        ...left.map((r) => `| ${r.name} | ${r.size === "_" || r.size === "" ? "one size" : r.size} | ${String(r.outcome || r.why).replace(/\|/g, "/")} | \`${r.id}\` |`)] : []),
      ``,
    ].join("\n");
    writeFileSync(sheet, md);
    console.log(`\nhandover sheet → ${sheet}`);
  }
  const out = opt("--json");
  if (out) writeFileSync(out, JSON.stringify({ since: SINCE, execute: EXECUTE, lines, results }, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
