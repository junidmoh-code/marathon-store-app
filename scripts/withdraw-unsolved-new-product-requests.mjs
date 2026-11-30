// ─── WITHDRAW OPEN AUTO-REQUESTS FOR UNSOLVED NEW PRODUCTS (Junid, 30 Nov 2026) ──
// Junid: "A new product is never requested automatically, anywhere. It goes to
// a location only when I Solve it there." The engine no longer raises such a
// request (refill-engine.cjs: every category-policy leg carried-only, an
// explicit row arms only a placed product). This withdraws the ones it raised
// before that change.
//
// TARGET — every /refill_requests row from the last N days (default 5) that is
//   • OPEN, raised by the scan (createdFrom.engine === true), not a shadow preview;
//   • for a product NOT PLACED at the requesting location: no /stock cell there
//     and no division seat (a pass-through leg is placed when any shop it is
//     raised FOR is placed — that is a placed shop's normal refill);
//   • untouched: nothing sent (sentQty absent or the number 0), no pick in
//     progress (shop-source-rule.cjs requestUntouched / pickInProgress).
// A request already sent from or mid-pick is LISTED, never touched.
//
// THE WITHDRAWAL IS THE ENGINE'S OWN (refill-scan.cjs, the plan-close apply):
//   1. a shop leg's auto-refill order card is deleted by transaction, only while
//      no fulfilment has touched it (the engine's order-first rule);
//   2. the request is closed with refill-scan.cjs closeRequestTxn — imported,
//      not copied — status "cancelled", cancelReason
//      "unsolved_new_product_withdrawn", requireUntouched: a reason, so the
//      engine reads a WITHDRAWAL (no cooldown, no rejection learned), and a
//      pick that lands in the gap wins;
//   3. the engine lock is released by transaction, only while it still names
//      this request.
// Placement is re-read immediately before each withdrawal (a Solve landing
// while this runs keeps its request).
//
// READS — bounded: /refill_requests by push-key range (time-ordered keys), and
// per row only the paths it needs. Never a whole-node read.
//   node scripts/withdraw-unsolved-new-product-requests.mjs              # dry run (default)
//   node scripts/withdraw-unsolved-new-product-requests.mjs --execute [--days 5] [--json out.json]
import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const EXECUTE = argv.includes("--execute");
const DAYS = Number(opt("--days", 5)) || 5;
export const CANCEL_REASON = "unsolved_new_product_withdrawn";

const req = adminRequire(import.meta.url);
const { encodeSizeKey, policyCategoryKey } = req(join(ROOT, "functions", "lib", "refill-engine.cjs"));
const { requestUntouched, pickInProgress } = req(join(ROOT, "functions", "lib", "shop-source-rule.cjs"));
const { _closeRequestTxn: closeRequestTxn } = req(join(ROOT, "functions", "refill-scan.cjs"));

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

// The order card's own guard, byte-for-byte the engine's (refill-scan.cjs).
function orderDeleteTxn(cur) {
  if (!cur) return null;
  if (cur.clothingRefillStatus != null || cur.clothingPlanGen != null || !cur.autoRefill) return undefined;
  return null;
}

(async () => {
  const admin = req("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const once = async (p) => (await db.ref(p).once("value")).val();
  const nowMs = Date.now();
  const rows = await readWindow(db, pushKeyFloor(nowMs - DAYS * 86400e3), "-\uf8ff");

  const placedCache = new Map();
  const placed = async (loc, pid, fresh = false) => {
    const k = `${loc}|${pid}`;
    if (!fresh && placedCache.has(k)) return placedCache.get(k);
    const node = await once(`stock/${loc}/${pid}`);
    const seat = await once(`refill_engine/seats/${loc}/${pid}`);
    const v = (!!node && typeof node === "object" && Object.keys(node).length > 0) || (!!seat && typeof seat === "object");
    placedCache.set(k, v);
    return v;
  };
  const prodCache = new Map();
  const product = async (pid) => { if (!prodCache.has(pid)) prodCache.set(pid, await once(`products/${pid}`)); return prodCache.get(pid); };

  const targets = [], skipped = [];
  for (const [id, r] of Object.entries(rows)) {
    if (!r || typeof r !== "object" || r.status !== "open" || r.shadow) continue;
    if (r.createdFrom?.engine !== true || !r.productId || !r.requestingLocation) continue;
    const dest = r.requestingLocation;
    if (await placed(dest, r.productId)) continue;
    const forDests = Array.isArray(r.forDests) ? r.forDests : (Array.isArray(r.createdFrom?.forDests) ? r.createdFrom.forDests : []);
    let forPlaced = false;
    for (const d of forDests) if (await placed(d, r.productId)) { forPlaced = true; break; }
    if (forPlaced) continue;
    const p = await product(r.productId);
    const row = { id, dest, pid: r.productId, name: p?.name || null, category: policyCategoryKey(p) || "(none)", size: r.size, sizeKey: encodeSizeKey(r.size),
      qty: r.qty, source: r.createdFrom?.source || null, createdAt: r.createdAt, runId: r.createdFrom?.runId || null, sentQty: r.sentQty ?? null,
      passThrough: r.createdFrom?.passThrough || null, forDests };
    if (!requestUntouched(r, nowMs)) skipped.push({ ...row, why: pickInProgress(r, nowMs) ? "pick in progress" : `already sent ${r.sentQty}` });
    else targets.push(row);
  }

  const tally = (list) => { const o = {}; for (const t of list) { const k = `${t.dest} · ${t.category}`; o[k] = (o[k] || 0) + 1; } return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  console.log(`# Withdraw open auto-requests for unsolved new products — ${EXECUTE ? "EXECUTE" : "DRY RUN"}`);
  console.log(`window: last ${DAYS} days, ${Object.keys(rows).length} rows read`);
  console.log(`\nto withdraw: ${targets.length}`);
  for (const [k, n] of tally(targets)) console.log(`- ${n} × ${k}`);
  for (const t of targets) console.log(`  ${t.id} ${t.dest} ← ${t.source} | ${t.name} [${t.pid}] ${JSON.stringify(t.size)} ×${t.qty} | ${t.category} | raised ${t.createdAt}${t.passThrough ? ` | pass-through for ${t.forDests.join("+")}` : ""}`);
  console.log(`\nleft alone (already sent or mid-pick): ${skipped.length}`);
  for (const t of skipped) console.log(`  ${t.id} ${t.dest} | ${t.name} [${t.pid}] ${JSON.stringify(t.size)} ×${t.qty} | ${t.why}`);

  const results = [];
  if (EXECUTE) {
    const nowIso = new Date().toISOString();
    for (const t of targets) {
      // A Solve may have landed since the read: re-check placement fresh.
      if (await placed(t.dest, t.pid, true)) { results.push({ ...t, outcome: "kept — placed meanwhile" }); continue; }
      let shopPlaced = false;
      for (const d of t.forDests) if (await placed(d, t.pid, true)) { shopPlaced = true; break; }
      if (shopPlaced) { results.push({ ...t, outcome: "kept — a shop it is raised for was placed meanwhile" }); continue; }
      const lockPath = `refill_engine/open/${t.dest}/${t.pid}/${t.sizeKey}`;
      const lock = await once(lockPath);
      const ours = lock && lock.refillId === t.id;
      // A picker's claim keeps the order AND the request — the engine's own
      // backstop (refill-scan.cjs requestClaimed), read fresh; unreadable = claimed.
      let claimed = true;
      try { claimed = pickInProgress({ picking: await once(`refill_requests/${t.id}/picking`) }); } catch { claimed = true; }
      if (claimed) { results.push({ ...t, outcome: "kept — being picked" }); continue; }
      if (ours && lock.orderId) {
        const res = await db.ref(`orders/${lock.orderId}`).transaction(orderDeleteTxn);
        if (!res.committed) { results.push({ ...t, outcome: `kept — order ${lock.orderId} was touched` }); continue; }
      }
      const c = { dest: t.dest, pid: t.pid, sizeKey: t.sizeKey, refillId: t.id, reason: CANCEL_REASON, cancelReason: CANCEL_REASON, rrStatus: "cancelled", requireUntouched: true };
      const res = await db.ref(`refill_requests/${t.id}`).transaction((cur) => closeRequestTxn(cur, c, nowIso));
      const after = res.snapshot.val();
      if (!res.committed || after?.cancelReason !== CANCEL_REASON) { results.push({ ...t, outcome: `kept — ${after?.status || "gone"}${after?.picking ? " (being picked)" : ""}` }); continue; }
      // Cold-null safe (the #199 lesson): the first callback can see null with
      // the lock present; the pre-read stands in for it, and a real mismatch
      // re-runs the callback with the server value.
      if (ours) {
        const preLock = await once(lockPath);
        await db.ref(lockPath).transaction((raw) => { const cur = raw === null ? preLock : raw; return cur && cur.refillId === t.id ? null : (raw === null ? null : undefined); });
      }
      results.push({ ...t, outcome: "withdrawn", orderRemoved: ours && lock.orderId ? lock.orderId : null });
    }
    // Re-read every target and confirm.
    console.log(`\n## after — re-read`);
    let ok = 0;
    for (const r of results) {
      const rr = await once(`refill_requests/${r.id}`);
      const lock = await once(`refill_engine/open/${r.dest}/${r.pid}/${r.sizeKey}`);
      const confirmed = r.outcome === "withdrawn" ? rr?.status === "cancelled" && rr?.cancelReason === CANCEL_REASON && !(lock && lock.refillId === r.id) : true;
      if (r.outcome === "withdrawn" && confirmed) ok++;
      console.log(`  ${r.id} ${r.outcome}${r.orderRemoved ? ` (order ${r.orderRemoved} removed)` : ""} → status ${rr?.status}/${rr?.cancelReason || "-"}, lock ${lock ? `still ${lock.refillId}` : "gone"}${confirmed ? "" : "  ✗ NOT CONFIRMED"}`);
    }
    console.log(`\nconfirmed withdrawn: ${ok} of ${results.filter((r) => r.outcome === "withdrawn").length}`);
  }
  const out = opt("--json");
  if (out) writeFileSync(out, JSON.stringify({ at: new Date(nowMs).toISOString(), execute: EXECUTE, days: DAYS, targets, skipped, results }, null, 1));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
