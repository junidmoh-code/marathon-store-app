// S66 READ-ONLY census: sneaker brand patterns (Hub1 vs Hub2) and clothing
// brand+category+gender patterns (Marathon PE vs Trophy). Paged reads only.
import { createRequire } from "module";
import { writeFileSync } from "fs";
import { readMapPaged } from "./lib/rtdbPaged.mjs";
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const out = process.argv[2] || "/tmp/s66-census.json";
const products = await readMapPaged(db, "products", { pageSize: 400 });
const locs = ["central", "hub1", "hub2", "hub3", "marathon-pe", "trophy", "concrete", "marathon-pine"];
const stock = {};
for (const l of locs) stock[l] = await readMapPaged(db, `stock/${l}`, { pageSize: 400 });
const slim = {};
for (const [pid, p] of Object.entries(products)) {
  if (!p) continue;
  slim[pid] = { b: p.brand || null, c: p.category || null, ck: p.categoryKey || null, pt: p.productType || null, g: p.gender ?? null, ag: p.ageGroup ?? null, k: p.kids ?? p.isKids ?? null, sub: p.subcategory || null, n: p.name || "", d: p.deactivated || p.deactivatedAt || null, cr: p.createdBy?.at || p.createdAt || null, sizes: p.sizes || null };
}
const cells = {};
for (const l of locs) {
  cells[l] = {};
  for (const [pid, row] of Object.entries(stock[l] || {})) {
    let u = 0, n = 0;
    for (const [k, c] of Object.entries(row || {})) { if (k === "_meta") continue; n++; u += Math.max(Number(c?.qty) || 0, 0); }
    cells[l][pid] = [n, u];
  }
}
writeFileSync(out, JSON.stringify({ at: Date.now(), slim, cells }));
const keys = {};
for (const p of Object.values(products)) for (const k of Object.keys(p || {})) keys[k] = (keys[k] || 0) + 1;
console.log("products", Object.keys(products).length);
console.log(Object.entries(keys).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v}`).join(" "));
process.exit(0);
