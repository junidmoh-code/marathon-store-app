// ─── S129-DISPLAYREQUESTED: register ONE shoe as on the wall and close its open request (Junid, 20 Dec 2026) ───
// Adidas Campus Dark Green Cream (p1778142227332), Marathon PE, size 5, request #853.
// Writes EXACTLY what the card's "On the wall" now writes (same openRowPlan + registerClosePatch + slot shape):
//   settings/displayRows/marathon-pe/{pid}/{rowId}      the new open row (size 5, tied to #853)
//   settings/displaySlots/marathon-pe/{pid}              the sign the assistant view reads (fenced transaction)
//   orders/853/{displayRefill*,updatedAt,stamps}         the request resolved ("refilled")
// No stock, no new order, nothing else. Dry run unless --apply. Before-state saved first (wx = never overwritten).
//   node scripts/display/s129-register-campus.mjs            # dry run
//   node scripts/display/s129-register-campus.mjs --apply
//   node scripts/display/s129-register-campus.mjs --restore <before-state.json> --apply
import fs from "fs";
import { db } from "../specials/_db.mjs";
import { openRowPlan } from "../../src/components/stock/displayRowCore.js";
import { registerClosePatch } from "../../src/components/stock/displayRequestCore.js";

const PID = "p1778142227332", STORE = "marathon-pe", ORDER = "853", SIZE = "5";
const APPLY = process.argv.includes("--apply");
const ri = process.argv.indexOf("--restore");
const RB = process.env.HOME + "/marathon-rollbacks/2026-12-20-S129-DISPLAYREQUESTED";
fs.mkdirSync(RB, { recursive: true });
const val = async (p) => (await db.ref(p).once("value")).val();
const BY = "system:s129-register-campus";
const ROWS = `settings/displayRows/${STORE}/${PID}`, SLOT = `settings/displaySlots/${STORE}/${PID}`;

if (ri > 0) {                                    // ── RESTORE ──
  const b = JSON.parse(fs.readFileSync(process.argv[ri + 1], "utf8"));
  const up = { [`orders/${ORDER}`]: b.order };
  // restore only the fields this script wrote on the order, and remove the row it created
  const o = {};
  for (const k of ["displayRefillStatus", "displayRefilledAt", "displayRefillStockDepletedAt", "displayRefilledBy", "updatedAt", "displayRefillSize"]) o[`orders/${ORDER}/${k}`] = b.order?.[k] ?? null;
  for (const k of b.writtenStampKeys || []) o[`orders/${ORDER}/stamps/${k}`] = null;
  if (b.newRowId) o[`${ROWS}/${b.newRowId}`] = null;
  console.log(APPLY ? "RESTORE" : "RESTORE DRY RUN", Object.keys(o));
  if (APPLY) { await db.ref().update(o); await db.ref(SLOT).set(b.slot ?? null); }
  process.exit(0);
}

const order = await val(`orders/${ORDER}`);
const slot = await val(SLOT);
const rows = (await val(ROWS)) || {};
const prod = await val(`products/${PID}`);
const cell = await val(`stock/hub2/${PID}/${SIZE}`);
const problems = [];
if (!order || order.productId !== PID || order.requestDisplayPartner !== true) problems.push("order 853 is not the Campus display request");
if (order && (order.displayRefillStatus || order.cancelled)) problems.push(`order 853 already resolved: ${order.displayRefillStatus}`);
if (order && order.destShop !== STORE) problems.push(`order 853 destShop is ${order.destShop}`);
if (Object.values(rows).some((r) => r && r.status === "open")) problems.push("the Campus already has an open row at marathon-pe");
if (slot && typeof slot.sizeKey === "string" && slot.sizeKey && slot.sizeKey !== "_") problems.push("the Campus already has a live slot");
if (!prod || !(prod.sizes || []).map(String).includes(SIZE)) problems.push("size 5 is not a size of the product");
console.log("order", JSON.stringify({ id: order?.id, status: order?.status, destShop: order?.destShop, createdAt: order?.createdAt, displayRefillStatus: order?.displayRefillStatus }));
console.log("slot now", JSON.stringify(slot), "| hub2 size 5 qty", cell?.qty);
if (problems.length) { console.log("REFUSED:", problems); process.exit(1); }

const at = new Date().toISOString();
const req = { id: ORDER, createdAt: order.createdAt, destShop: order.destShop };
const stampKey = `${Date.now()}_s129`;
const orderPatch = {
  ...registerClosePatch(req, { size: SIZE, now: at, by: "display_registration" }),
  [`orders/${ORDER}/stamps/${stampKey}`]: { deviceId: "s129-script", personName: "S129 (Junid's instruction, 20 Dec)", atMs: Date.now(), action: "display-registered" },
};
const plan = openRowPlan({ rows, store: STORE, productId: PID, productName: order.productName || prod.name, size: SIZE,
  bookedHub: cell && Number(cell.qty) > 0 ? "hub2" : null, rowId: `r${at.replace(/[^0-9]/g, "")}`, at, by: BY, via: "wall_walk",
  orderId: ORDER, requestedAt: order.createdAt, orderPatch });
if (!plan.ok) { console.log("REFUSED:", plan.message); process.exit(1); }
const slotNext = { productId: PID, productName: order.productName || prod.name, size: SIZE, sizeKey: "5", bookedHub: cell && Number(cell.qty) > 0 ? "hub2" : null,
  source: "registration", at, by: BY, orderId: null, prevSize: null };
// the write must touch only these paths
const bad = Object.keys(plan.updates).filter((k) => !(k.startsWith(`${ROWS}/`) || k.startsWith(`orders/${ORDER}/`)));
if (bad.length) { console.log("REFUSED: unexpected paths", bad); process.exit(1); }
console.log("PLAN", JSON.stringify({ paths: Object.keys(plan.updates), slotNext }, null, 1));
if (!APPLY) { console.log("DRY RUN — nothing written"); process.exit(0); }

const before = { at, order, slot, rowsBefore: rows, newRowId: plan.rowId, writtenStampKeys: [stampKey] };
const f = `${RB}/before-state-${at.replace(/[:.]/g, "-")}.json`;
fs.writeFileSync(f, JSON.stringify(before, null, 1), { flag: "wx" });
console.log("before-state saved", f);
await db.ref().update(plan.updates);
const tx = await db.ref(SLOT).transaction((cur) => (cur && typeof cur.at === "string" && cur.at > at ? undefined : slotNext));
console.log("slot committed:", tx.committed);
console.log("AFTER order", JSON.stringify(pick(await val(`orders/${ORDER}`))));
console.log("AFTER slot", JSON.stringify(await val(SLOT)));
console.log("AFTER rows", JSON.stringify(Object.fromEntries(Object.entries(await val(ROWS)).map(([k, r]) => [k, [r.status, r.size]]))));
function pick(o) { return { displayRefillStatus: o.displayRefillStatus, displayRefillSize: o.displayRefillSize, displayRefilledAt: o.displayRefilledAt, status: o.status }; }
process.exit(0);
