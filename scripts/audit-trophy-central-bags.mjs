// ─── TROPHY ← CENTRAL BAG REQUESTS — READ-ONLY AUDIT (Junid, 30 Nov 2026) ────
// WRITES NOTHING. Junid saw refill requests for TROPHY sourced from CENTRAL
// appear when new bags were added, and he did not Solve them. This lists every
// /refill_requests row in the last N days (default 21) where
//   requestingLocation === "trophy"  and  source === "central"
// (source = createdFrom.source || row.source || config.routes.trophy — the
// same order the engine reads it, refill-engine.cjs ~1052) whose product is a
// bag (policyCategoryKey === "bags"), and says who/what wrote each one.
//
// READS — all bounded, never a whole-node read:
//   /refill_requests  orderByKey over a push-key RANGE (push keys are
//                     time-ordered: the window's first key is synthesised
//                     from its start time), paged 500 at a time;
//   /products/{pid}, /users/{uid}/(username|displayName|name|email),
//   /stock/{hub2|trophy|central}/{pid} — per row, by path.
//
//   node scripts/audit-trophy-central-bags.mjs [--days 21] [--json out.json] [--all-categories]
//        [--save-window F | --from-window F]   (save / reuse the raw window)
//
// FINDINGS, run 30 Nov 2026 (10,439 rows, 9–30 Nov):
//   • Trophy ← Central BAG rows: 0. None open, none closed.
//   • Trophy ← Central rows of ANY category: 36, all Missing Products Solves
//     on the 2POS account (tracksuits, 20/22/24 Nov); 23 already withdrawn by
//     first_batch_hub2_present, 13 open (EA7 grey + blue, BOSS navy).
//   • What a new bag DOES get from Central: a Hub 2 ← Central row from the
//     hourly scan within the hour (35 open, qty 4 each — categoryPolicy/bags
//     hub2 target 4 is an unscoped leg, so it needs no Solve and no seat).
import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { adminRequire } from "./adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const flag = (n) => argv.includes(n);
const DAYS = Number(opt("--days", 21)) || 21;

const req = adminRequire(import.meta.url);
const { policyCategoryKey } = req(join(ROOT, "functions", "lib", "refill-engine.cjs"));

// Firebase push-key alphabet; a key whose 8 time chars encode `ms` and whose
// 12 random chars are the lowest is the first key at or after that instant.
const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
export function pushKeyFloor(ms) {
  let t = Math.floor(ms); let s = "";
  for (let i = 0; i < 8; i++) { s = PUSH_CHARS.charAt(t % 64) + s; t = Math.floor(t / 64); }
  return s + "-".repeat(12);
}
export function pushKeyTime(key) {
  if (typeof key !== "string" || key.length !== 20) return null;
  let t = 0;
  for (let i = 0; i < 8; i++) { const v = PUSH_CHARS.indexOf(key[i]); if (v < 0) return null; t = t * 64 + v; }
  return t;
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
    process.stderr.write(`  page: +${added} (to ${cursor}, total ${Object.keys(out).length})\n`);
    if (added < pageSize) break;
  }
  return out;
}

(async () => {
  const admin = req("firebase-admin");
  admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  const db = admin.database();
  const nowMs = Date.now();
  const fromMs = nowMs - DAYS * 86400e3;
  const routes = (await db.ref("config/refillEngine/routes").once("value")).val() || {};
  // Push keys only (they start with "-" in this era); "-\uf8ff" closes the range.
  // --from-window F: reuse a window saved by --save-window (no second read).
  const fromWin = opt("--from-window");
  const rows = fromWin ? JSON.parse(readFileSync(fromWin, "utf8")) : await readWindow(db, pushKeyFloor(fromMs), "-\uf8ff");
  // Website-escalation rows (scripts/shopify/onlineOrders) are keyed web_…,
  // outside the push-key range: read that prefix too, then window by createdAt.
  const web = fromWin ? {} : await readWindow(db, "web_", "web_\uf8ff");
  for (const [k, r] of Object.entries(web)) if (r && Date.parse(r.createdAt || 0) >= fromMs) rows[k] = r;
  // Shadow previews (refill-scan.cjs shadowSyncUpdates, keyed SHDWrr-…) are
  // rewritten every scan: read the prefix as it stands now (Sonnet, #1041).
  const shadow = fromWin ? {} : await readWindow(db, "SHDWrr-", "SHDWrr-\uf8ff");
  for (const [k, r] of Object.entries(shadow)) if (r) rows[k] = r;
  const total = Object.keys(rows).length;
  if (opt("--save-window")) writeFileSync(opt("--save-window"), JSON.stringify(rows));

  const prodCache = new Map(); const userCache = new Map(); const stockCache = new Map();
  const product = async (pid) => {
    if (!prodCache.has(pid)) prodCache.set(pid, (await db.ref(`products/${pid}`).once("value")).val());
    return prodCache.get(pid);
  };
  const user = async (uid) => {
    if (!uid) return null;
    if (!userCache.has(uid)) {
      const g = async (f) => (await db.ref(`users/${uid}/${f}`).once("value")).val();
      userCache.set(uid, (await g("username")) || (await g("displayName")) || (await g("name")) || (await g("email")) || `(uid ${uid}, no name)`);
    }
    return userCache.get(uid);
  };
  const stockNode = async (loc, pid) => {
    const k = `${loc}/${pid}`;
    if (!stockCache.has(k)) stockCache.set(k, (await db.ref(`stock/${loc}/${pid}`).once("value")).val());
    return stockCache.get(k);
  };

  const hits = [];
  for (const [id, r] of Object.entries(rows)) {
    if (!r || typeof r !== "object" || r.requestingLocation !== "trophy") continue;
    const src = r.createdFrom?.source || r.source || routes.trophy || null;
    if (src !== "central") continue;
    const p = r.productId ? await product(r.productId) : null;
    const key = p ? policyCategoryKey({ ...p, id: r.productId }) : null;
    if (!flag("--all-categories") && key !== "bags") continue;
    const cf = r.createdFrom || null;
    const by = cf?.by || null;
    const writer = !cf ? "unknown (no createdFrom — a script or hand write)"
      : cf.via === "missing_products_solve" ? `Missing Products Solve${cf.direct ? " (direct)" : ""}`
      : cf.via ? `via ${cf.via}` : cf.engine ? "engine scan" : "unknown createdFrom";
    const hub2 = await stockNode("hub2", r.productId);
    hits.push({
      id, keyTimeIso: pushKeyTime(id) ? new Date(pushKeyTime(id)).toISOString() : null,
      productId: r.productId, name: p?.name || null, categoryKey: key, productCreatedAt: p?.createdAt || null,
      size: r.size, qty: r.qty, status: r.status, sentQty: r.sentQty ?? null, picking: r.picking || null,
      cancelReason: r.cancelReason || null, createdAt: r.createdAt || null, requestSource: r.requestSource || null,
      createdFrom: cf, writer, byUid: by, byName: await user(by), solveId: cf?.solveId || null,
      stamps: r.stamps || null, firstBatch: r.firstBatch || null,
      hub2Cells: hub2 ? Object.fromEntries(Object.entries(hub2).filter(([, c]) => c && typeof c === "object").map(([k, c]) => [k, { qty: c.qty, mv: c.mv || null, lastType: c.lastType || null, updatedAt: c.updatedAt || null, updatedBy: c.updatedBy || null }])) : null,
    });
  }
  hits.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  console.log(`# Trophy ← Central ${flag("--all-categories") ? "(all categories)" : "bag"} requests, last ${DAYS} days`);
  console.log(`window from ${new Date(fromMs).toISOString()}; ${total} /refill_requests rows read in the window; routes.trophy=${routes.trophy}`);
  console.log(`matches: ${hits.length}\n`);
  const group = (f) => { const m = {}; for (const h of hits) { const k = f(h); m[k] = (m[k] || 0) + 1; } return m; };
  console.log("## by writer", JSON.stringify(group((h) => h.writer), null, 1));
  console.log("## by creator", JSON.stringify(group((h) => h.byName || "(none)"), null, 1));
  console.log("## by status", JSON.stringify(group((h) => `${h.status}${h.cancelReason ? `/${h.cancelReason}` : ""}`), null, 1));
  console.log("## by solveId", JSON.stringify(group((h) => `${h.solveId} ${h.byName || ""} ${String(h.createdAt).slice(0, 16)}`), null, 1));
  console.log("\n## rows");
  for (const h of hits) {
    console.log(`- ${h.id} ${h.createdAt} | ${h.name} [${h.productId}] size ${JSON.stringify(h.size)} qty ${h.qty} | ${h.status}${h.cancelReason ? `/${h.cancelReason}` : ""} sent ${h.sentQty ?? 0}${h.picking ? " PICKING" : ""} | ${h.writer} by ${h.byName || "-"} solve ${h.solveId || "-"} | product created ${h.productCreatedAt || "?"}`);
    console.log(`    createdFrom ${JSON.stringify(h.createdFrom)}`);
    console.log(`    hub2 ${JSON.stringify(h.hub2Cells)}`);
  }
  // ── EVERY OTHER BAG ROW FROM CENTRAL (any requester) ─────────────────────
  // What "a request from Central for a new bag" can be when it is NOT Trophy's
  // own row: Hub 2's leg (the hourly scan, categoryPolicy/bags/hub2), Pine's,
  // Concrete's. Products fetched 60 at a time — one path read each.
  const centralRows = Object.entries(rows).filter(([, r]) => r && typeof r === "object" && r.productId
    && (r.createdFrom?.source || r.source || routes[r.requestingLocation] || null) === "central");
  const need = [...new Set(centralRows.map(([, r]) => r.productId))].filter((pid) => !prodCache.has(pid));
  for (let i = 0; i < need.length; i += 60) await Promise.all(need.slice(i, i + 60).map((pid) => product(pid)));
  const others = [];
  for (const [id, r] of centralRows) {
    if (r.requestingLocation === "trophy") continue;
    const p = prodCache.get(r.productId);
    if (!p || policyCategoryKey({ ...p, id: r.productId }) !== "bags") continue;
    others.push({ id, r, name: p.name });
  }
  const tally = {};
  for (const { r } of others) {
    const k = `${r.requestingLocation} ← central · ${r.createdFrom?.via || (r.createdFrom?.engine ? "engine scan" : "unknown")} · ${r.status}${r.cancelReason ? `/${r.cancelReason}` : ""}`;
    tally[k] = (tally[k] || 0) + 1;
  }
  console.log(`\n# Other bag rows from Central in the window (not Trophy): ${others.length}`);
  for (const [k, n] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`- ${n} × ${k}`);
  console.log("\n## open ones");
  for (const { id, r, name } of others.filter((o) => o.r.status === "open").sort((a, b) => String(a.r.createdAt).localeCompare(String(b.r.createdAt)))) {
    console.log(`- ${id} ${r.createdAt} | ${r.requestingLocation} | ${name} [${r.productId}] size ${JSON.stringify(r.size)} qty ${r.qty} | ${r.createdFrom?.via || (r.createdFrom?.engine ? `engine run ${r.createdFrom.runId}` : "?")}${r.createdFrom?.by ? ` by ${await user(r.createdFrom.by)}` : ""}`);
  }

  const out = opt("--json");
  if (out) { writeFileSync(out, JSON.stringify({ readAt: new Date(nowMs).toISOString(), days: DAYS, total, hits }, null, 1)); console.log(`\njson → ${out}`); }
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
