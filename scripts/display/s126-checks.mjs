// S126 read-only before/after evidence: stock cells of every product the reset touches, the open display-request
// index, the newest orders. usage: node s126-checks.mjs snap <out.json> | compare <before.json>
import fs from "fs";
import { db, admin } from "../specials/_db.mjs";
import { shallowKeys } from "../lib/rtdbPaged.mjs";
const val = async (p) => (await db.ref(p).once("value")).val();
async function pool(items, n, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { for (;;) { const k = i++; if (k >= items.length) return; out[k] = await fn(items[k]); } })); return out; }
async function snap() {
  const a = admin.app();
  const pids = new Set();
  for (const s of ["marathon-pe", "trophy"]) for (const n of ["displaySlots", "displayRows"]) for (const k of await shallowKeys(a, `settings/${n}/${s}`)) pids.add(k);
  for (const k of await shallowKeys(a, "settings/displaySent/division_2")) pids.add(k);
  const list = [...pids];
  const stock = {};
  await pool(list, 20, async (pid) => {
    for (const hub of ["hub1", "hub2"]) {
      const c = await val(`stock/${hub}/${pid}`);
      if (c) stock[`${hub}/${pid}`] = Object.fromEntries(Object.entries(c).map(([sz, x]) => [sz, [x && x.qty, x && x.v]]));
    }
  });
  const open = {};
  for (const k of ["division_2", "marathon-pe", "trophy"]) open[k] = await val(`display_requests_open/${k}`);
  const last = await db.ref("orders").orderByKey().limitToLast(30).once("value");
  const orderKeys = Object.keys(last.val() || {});
  return { at: new Date().toISOString(), products: list.length, stock, open, lastOrderKeys: orderKeys };
}
const [mode, file] = process.argv.slice(2);
if (mode === "snap") { const s = await snap(); fs.writeFileSync(file, JSON.stringify(s)); console.log("snap", s.products, "products,", Object.keys(s.stock).length, "stock products,", "open index sizes", Object.fromEntries(Object.entries(s.open).map(([k, v]) => [k, v ? Object.keys(v).length : 0]))); }
else if (mode === "compare") {
  const b = JSON.parse(fs.readFileSync(file, "utf8")); const a = await snap();
  const diffs = [];
  for (const k of new Set([...Object.keys(b.stock), ...Object.keys(a.stock)])) {
    const x = b.stock[k] || {}, y = a.stock[k] || {};
    for (const sz of new Set([...Object.keys(x), ...Object.keys(y)])) if ((x[sz] || [])[0] !== (y[sz] || [])[0]) diffs.push({ cell: `${k}/${sz}`, before: (x[sz] || [])[0], after: (y[sz] || [])[0], vBefore: (x[sz] || [])[1], vAfter: (y[sz] || [])[1] });
  }
  const openSame = JSON.stringify(b.open) === JSON.stringify(a.open);
  const newOrders = a.lastOrderKeys.filter((k) => !b.lastOrderKeys.includes(k));
  console.log(JSON.stringify({ before: b.at, after: a.at, stockCellsChanged: diffs.length, diffs: diffs.slice(0, 40), openRequestIndexIdentical: openSame, newOrdersSince: newOrders }, null, 1));
}
process.exit(0);
