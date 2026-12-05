// S27 read-only: state of the 16 part-sent Central->shop rows and every request/lock/stock cell for the same pid+size.
import { readFileSync, writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
const ids = JSON.parse(readFileSync(process.argv[2], "utf8"));
const out = [];
for (const id of ids) {
  const r = await val(`refill_requests/${id}`);
  const sk = String(r.size);
  const all = (await db.ref("refill_requests").orderByChild("productId").equalTo(r.productId).once("value")).val() || {};
  const same = Object.entries(all).filter(([k, x]) => x && String(x.size) === sk).map(([k, x]) => ({ id: k, loc: x.requestingLocation, src: x.createdFrom?.source || x.source || null, status: x.status, qty: x.qty, sentQty: x.sentQty || 0, createdAt: x.createdAt, via: x.createdFrom?.via || x.requestSource || null, cancelReason: x.cancelReason || null }));
  const [lockPe, lockHub2, lockTr, sC, sH, sP, sT] = await Promise.all(["marathon-pe", "hub2", "trophy"].map((l) => val(`refill_engine/open/${l}/${r.productId}/${sk}`)).concat(["central", "hub2", "marathon-pe", "trophy"].map((l) => val(`stock/${l}/${r.productId}/${sk}`))));
  const prod = await val(`products/${r.productId}/name`);
  out.push({ id, row: r, name: prod, same, locks: { pe: lockPe, hub2: lockHub2, trophy: lockTr }, stock: { central: sC?.qty ?? null, hub2: sH?.qty ?? null, pe: sP?.qty ?? null, trophy: sT?.qty ?? null } });
}
writeFileSync(process.argv[3], JSON.stringify(out, null, 1));
console.log("read", out.length);
process.exit(0);
