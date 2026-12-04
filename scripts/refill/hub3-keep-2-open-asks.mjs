// ─── ONE-OFF: open Hub 3 footwear requests come down to keep 2 (Junid, 3 Dec 2026) ─
// Rows the scan holds no lock for (a Solve's) and that nobody has started on.
// Resized through the scan's own resize transaction; one with no need left is
// withdrawn through the scan's own close transaction. Never grows a request,
// never touches stock, never creates anything. Dry run by default.
//   node scripts/refill/hub3-keep-2-open-asks.mjs [--apply]
// Refuses to run unless the live Hub 3 footwear keep is already 2.
import { createRequire } from "module";
import { mkdirSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { adminRequire } from "../adminRequire.mjs";
const require = createRequire(import.meta.url);
const admin = adminRequire(new URL("../adminRequire.mjs", import.meta.url).href)("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const { planHub3Trim } = require("../lib/hub3KeepTrim.cjs");
const { _applyResizes, _closeRequestTxn } = require("../../functions/refill-scan.cjs");
const { encodeSizeKey } = require("../../functions/lib/refill-engine.cjs");
const { locationPolicyFor } = require("../../functions/lib/policy-resolve.cjs");
const { policyCategoryKey } = require("../../functions/lib/refill-engine.cjs");

const APPLY = process.argv.includes("--apply");
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const config = await val("config/refillEngine");
const leg = config?.policyGroups?.["footwear-all"]?.policy?.hub3;
if (leg?.target !== 2) throw new Error(`Hub 3 footwear keep is ${leg?.target}, not 2 — stop`);
const nowMs = Date.now() + ((await val(".info/serverTimeOffset")) || 0);
const nowIso = new Date(nowMs).toISOString();

// Hub 3 went live on 9 Nov 2026; createdAt is indexed.
const requests = (await db.ref("refill_requests").orderByChild("createdAt").startAt("2026-11-09").once("value")).val() || {};
const mine = Object.entries(requests).filter(([, r]) => r?.status === "open" && r.requestingLocation === "hub3");
const open = (await val("refill_engine/open/hub3")) || {};
const lockedIds = new Set(Object.values(open).flatMap((bs) => Object.values(bs || {})).map((e) => e?.refillId).filter(Boolean));
const products = {}, stock = {}, rows = {}, movedIds = new Set();
for (const pid of new Set(mine.map(([, r]) => r.productId))) {
  [products[pid], stock[pid], rows[pid]] = await Promise.all([val(`products/${pid}`), val(`stock/hub3/${pid}`), val(`stock_targets/hub3/${pid}`)]);
}
// A pick writes the movement `rrf_{requestId}` before it writes sentQty.
await Promise.all(mine.map(async ([id]) => { if (await val(`stock_movements/rrf_${id}/type`)) movedIds.add(id); }));
const targetFor = (pid, size) => {
  const own = rows[pid]?.[encodeSizeKey(size)];
  if (own && typeof own.target === "number") return own.target > 0 ? own.target : null;   // an explicit row is left alone
  const p = locationPolicyFor(config, policyCategoryKey(products[pid]), "hub3");
  return p?.sizes ? (p.sizes[encodeSizeKey(size)]?.target ?? null) : (p?.target ?? null);
};
const plan = planHub3Trim({ requests: Object.fromEntries(mine), products, lockedIds, movedIds, nowMs, targetFor,
  onHand: (pid, sk) => Number(stock[pid]?.[sk]?.qty) || 0 });
for (const c of plan.changes) console.log(`${c.id} ${products[c.pid]?.name} · ${c.size}: ${c.from} -> ${c.to || "withdrawn"}`);
console.log(`open to Hub 3: ${mine.length}, locked (the scan's own): ${mine.filter(([id]) => lockedIds.has(id)).length}, to resize: ${plan.changes.filter((c) => c.to).length}, to withdraw: ${plan.changes.filter((c) => !c.to).length}, already fine: ${plan.left.length}`);
if (APPLY && plan.changes.length) {
  const dir = join(homedir(), "marathon-rollbacks");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `hub3-keep-2-open-asks-${nowMs}.json`);
  writeFileSync(file, JSON.stringify(Object.fromEntries(plan.changes.map((c) => [c.id, requests[c.id]])), null, 2));
  // No lock exists for these rows, so the lock write that follows a resize is a no-op.
  const r = await _applyResizes({ db, startedAt: nowIso, setFn: async () => true,
    resizes: plan.changes.filter((c) => c.to).map((c) => ({ dest: "hub3", pid: c.pid, sizeKey: c.sizeKey, refillId: c.id, orderId: null, from: c.from, to: c.to })) });
  let withdrawn = 0;
  for (const c of plan.changes.filter((x) => !x.to)) {
    const t = await db.ref(`refill_requests/${c.id}`).transaction((cur) => _closeRequestTxn(cur, { rrStatus: "cancelled", cancelReason: "no_longer_needed", requireUntouched: true }, nowIso));
    if (t.committed && t.snapshot.val()?.status === "cancelled") withdrawn++;
  }
  console.log("APPLIED", JSON.stringify(r), "withdrawn", withdrawn, "rollback", file);
} else if (!APPLY) console.log("dry run: nothing written");
process.exit(0);
