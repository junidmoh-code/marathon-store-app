// ─── S70 BACKFILL: sent division displays that no shop has registered ────────
// A division "Display refill" (displayOnArrival.js) names no shop, so its Send
// wrote no slot and the assistant view drew no marker until a wall walk. From
// S70 the Send records /settings/displaySent/division_{n}/{pid}; this writes
// the same entry for the sends made before it, using the orders that still
// hold them (ids recycle daily, so only recent sends are recoverable).
//
//   node scripts/display/s70-backfill-display-sent.mjs            # dry run
//   node scripts/display/s70-backfill-display-sent.mjs --apply
//
// Reads /orders in pages of 400 (keys only kept for display requests), the
// displaySlots node, and the division store list from the location registry.
// Writes only absent/older displaySent entries. Undo: delete the listed paths.
import { adminRequire } from "../adminRequire.mjs";
const require = adminRequire(import.meta.url);
const admin = require("firebase-admin");
admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const APPLY = process.argv.includes("--apply");
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const SAFE = /^[^.#$/[\]\s]+$/;
const sizeKey = (s) => String(s).trim().replace(/\./g, "_");
const live = (s) => s && typeof s.sizeKey === "string" && s.sizeKey && s.sizeKey !== "_";

const get = async (p) => (await db.ref(p).get()).val();
const slots = (await get("settings/displaySlots")) || {};
// Division → its shops. Section 2: Marathon PE + Trophy; Section 1: Pine + Concrete.
const DIVISION_STORES = { 1: ["marathon-pine", "concrete"], 2: ["marathon-pe", "trophy"] };

const sends = new Map();   // `${div}|${pid}` → newest send
let last = null;
for (;;) {
  let q = db.ref("orders").orderByKey().limitToFirst(400);
  if (last) q = q.startAfter(last);
  const page = (await q.get()).val() || {};
  const keys = Object.keys(page);
  if (!keys.length) break;
  for (const id of keys) {
    const o = page[id];
    if (!o || o.destShop || o.displayPairRequest === true) continue;
    if (o.displayDivision === null || o.displayDivision === undefined) continue;
    if (o.displayRefillStatus !== "refilled" || !o.displayRefillSize || !o.productId) continue;
    const k = `${o.displayDivision}|${o.productId}`;
    const cur = sends.get(k);
    if (!cur || String(o.displayRefilledAt) > String(cur.displayRefilledAt)) sends.set(k, { id, ...o });
  }
  last = keys[keys.length - 1];
  if (keys.length < 400) break;
}

const now = Date.now();
const writes = {};
const report = [];
for (const o of sends.values()) {
  const div = o.displayDivision;
  const stores = DIVISION_STORES[div] || [];
  const at = o.displayRefilledAt;
  if (!at || now - Date.parse(at) > MAX_AGE_MS) { report.push(["skip-old", o.id, o.productName, at]); continue; }
  const sk = sizeKey(o.displayRefillSize);
  if (stores.some((s) => live(slots?.[s]?.[o.productId]) && slots[s][o.productId].sizeKey === sk)) { report.push(["registered", o.id, o.productName]); continue; }
  if (!SAFE.test(o.productId)) continue;
  const path = `settings/displaySent/division_${div}/${o.productId}`;
  const existing = await get(path);
  if (existing && String(existing.at) >= String(at)) { report.push(["exists", o.id, o.productName]); continue; }
  const size = String(o.displayRefillSize);
  writes[path] = { productId: o.productId, productName: o.productName || "", size, sizeKey: sizeKey(size),
                   bookedHub: o.displayRefillHub || o.placedAtHub || o.hub || null, orderId: o.id, at, backfill: "s70" };
  report.push(["WRITE", `division ${div}`, o.id, o.productName, `size ${size}`, `sent ${at}`]);
}
for (const r of report) console.log(r.join(" · "));
console.log(`${Object.keys(writes).length} entr${Object.keys(writes).length === 1 ? "y" : "ies"} ${APPLY ? "written" : "would be written (dry run)"}`);
// One transaction per path: a live Send (newer `at`) or an Undo landing while
// this runs always wins over the backfill. (CodeRabbit, PR #1193.)
if (APPLY) {
  for (const [path, entry] of Object.entries(writes)) {
    // eslint-disable-next-line no-await-in-loop
    const r = await db.ref(path).transaction((cur) => (cur && String(cur.at) >= String(entry.at) ? undefined : entry));
    console.log(r.committed ? "written" : "kept newer", path);
  }
}
process.exit(0);
