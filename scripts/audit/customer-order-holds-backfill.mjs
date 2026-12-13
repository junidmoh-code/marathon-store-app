// ─── STORE CUSTOMER-ORDER HOLDS — ONE-OFF BACKFILL (S76-WEBSTOCK, Junid 13 Dec 2026) ───
// Orders placed before customerOrderHold was deployed get their hold the next
// time they change. This gives every open one its hold now, through the SAME
// code the trigger runs (functions/customerOrderHolds syncOrderHold), so the
// backfill can never disagree with the live writer.
//
//   node scripts/audit/customer-order-holds-backfill.mjs            # dry run: lists open orders, writes nothing
//   node scripts/audit/customer-order-holds-backfill.mjs --apply    # writes the holds
//
// Reads /orders one shop at a time with the destShop index (orderByChild +
// equalTo), never the whole node. Run on the Mac mini (Application Default
// Credentials), after the two functions are deployed.
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { createRequire } from "module";
import { adminRequire } from "../adminRequire.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const req = (() => { try { const r = createRequire(join(ROOT, "functions", "package.json")); r.resolve("firebase-admin"); return r; } catch { return adminRequire(import.meta.url); } })();
const admin = req("firebase-admin");
const L = req(join(ROOT, "functions/lib/customer-order-holds.cjs"));
const apply = process.argv.includes("--apply");
const shopsArg = (() => { const i = process.argv.indexOf("--shops"); return i < 0 ? null : process.argv[i + 1]; })();
// The shops that place customer orders (destShop values). Override with --shops a,b,c.
const SHOPS = shopsArg ? shopsArg.split(",") : ["hub1", "hub2", "hub3", "marathon-pe", "trophy", "marathon-pine", "concrete"];
const OPEN = new Set([...L.HOLD_STATUSES, L.SENT_STATUS]);

admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const { _syncOrderHold } = apply ? req(join(ROOT, "functions/customerOrderHolds/index.cjs")) : {};

let open = 0, held = 0, released = 0, failed = 0;
for (const shop of SHOPS) {
  const snap = await db.ref("orders").orderByChild("destShop").equalTo(shop).once("value");
  const rows = Object.entries(snap.val() || {}).filter(([id, o]) => L.orderIdHoldable(id) && o && OPEN.has(o.status));
  for (const [id, o] of rows) {
    open++;
    if (!apply) { console.log(`${shop}\t#${id}\t${o.status}\t${o.productId} ${o.sentSize || o.size}\tfrom ${L.sourceOf(o)}`); continue; }
    try {
      const r = await _syncOrderHold(db, id, { log: (m) => console.log(m) });
      if (r.hold) held++; else if (r.changed) released++;
    } catch (e) { failed++; console.error(`#${id}: ${String(e?.message || e)}`); }
  }
}
console.log(apply ? `open ${open}, held ${held}, released ${released}, failed ${failed}` : `open ${open} (dry run — nothing written; add --apply)`);
process.exit(failed ? 1 : 0);
