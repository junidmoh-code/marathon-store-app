// S27-HUBMOVE read-only: Hub 2 stock node + each product by exact key. No writes.
import { writeFileSync } from "fs";
import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const stock = (await db.ref("stock/hub2").once("value")).val() || {};
const pids = Object.keys(stock);
const products = {};
for (let i = 0; i < pids.length; i += 50) {
  await Promise.all(pids.slice(i, i + 50).map(async (p) => {
    const v = (await db.ref("products/" + p).once("value")).val();
    if (v) products[p] = { name: v.name, category: v.category, subcategory: v.subcategory, categoryKey: v.categoryKey, productType: v.productType, type: v.type, brand: v.brand, image: v.image || v.imageUrl || (Array.isArray(v.images) ? v.images[0] : null), thumb: v.thumbUrl || v.thumbnail || null, createdAt: v.createdAt, styleCodeNormalised: v.styleCodeNormalised };
  }));
}
writeFileSync(process.argv[2], JSON.stringify({ at: new Date().toISOString(), stock, products }));
console.log("pids", pids.length, "products", Object.keys(products).length);
process.exit(0);
