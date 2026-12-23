#!/usr/bin/env node
// ORDERS THAT SHIP TOGETHER (Junid, 21 Dec 2026): one packing entry, one parcel, one Courier Guy booking, the waybill on
// every order. Stock, money, Shopify and the customer are not touched by marking.
//   node scripts/online-orders/ship-together.mjs 3320 3335                what it would do; writes nothing
//   node scripts/online-orders/ship-together.mjs 3320 3335 --commit       mark them
//   node scripts/online-orders/ship-together.mjs 3320 3335 --clear --commit   part them again (before anything is booked)
// A courier hold on a member stays and stops the pack: lift it first (courier-hold.mjs <n> --clear --commit).
import { createRequire } from "node:module";
import "../shopify/env.mjs";
import { graphql } from "../shopify/client.mjs";
import { groupProblems, groupRecord, groupIds, hasBooking } from "../shopify/onlineOrders/shipGroup.mjs";
import { takeShipLock, releaseShipLock } from "../shopify/onlineOrders/poll.mjs";

const args = process.argv.slice(2);
const numbers = args.filter((a) => /^#?\d+$/.test(a)).map((a) => a.replace("#", ""));
const clear = args.includes("--clear"), commit = args.includes("--commit");
if (numbers.length < 2) { console.error("at least two order numbers"); process.exit(1); }
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");
admin.initializeApp({ projectId: "marathon-club", databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const entries = [];
for (const n of numbers) {
  const found = (await graphql("query($q:String!){orders(first:1,query:$q){nodes{legacyResourceId name}}}", { q: `name:#${n}` })).orders.nodes.find((o) => o.name.replace(/\D/g, "") === n);
  if (!found) { console.error(`#${n} is not in Shopify`); process.exit(1); }
  const id = String(found.legacyResourceId);
  entries.push({ id, order: (await db.ref(`online_orders/${id}`).get()).val() });
}
const read = () => Promise.all(entries.map(async (e) => ({ id: e.id, order: (await db.ref(`online_orders/${e.id}`).get()).val() })));
const problems = (list) => (clear
  ? list.flatMap((e) => (!e.order?.shipGroup ? [`#${e.order?.orderNumber ?? e.id} is not marked`]
    : groupIds(e.order).some((id) => !list.some((x) => x.id === id)) ? [`name every order of its group (#${Object.values(e.order.shipGroup.members).join(", #")})`]
      : e.order.shipping?.waybill || e.order.shipping?.partial || hasBooking(e.order) ? [`#${e.order.orderNumber} already has a courier booking`] : []))
  : groupProblems(list, { differentAddressOk: args.includes("--different-address-ok") }));
let wrong = problems(entries);
if (wrong.length) { console.error(`NOT ${clear ? "PARTED" : "MARKED"}: ${wrong.join("; ")}`); process.exit(1); }
for (const e of entries) console.log(`#${e.order.orderNumber} ${e.order.status}${e.order.courierHold ? " (courier hold on)" : ""}`);
if (!commit) { console.log(`would ${clear ? "part" : "mark"} these ${entries.length} orders; add --commit`); process.exit(0); }
// Under every member's ship lock, on a fresh read, in one write: the group is whole or absent.
const locks = [];
try {
  for (const e of [...entries].sort((a, b) => a.id.localeCompare(b.id))) {
    const token = await takeShipLock(db, e.id, { owner: "ship-together" });
    if (!token) throw new Error("an order is being shipped right now; run it again in a minute");
    locks.push([e.id, token]);
  }
  const fresh = await read();
  wrong = problems(fresh);
  if (wrong.length) throw new Error(wrong.join("; "));
  const record = clear ? null : groupRecord(fresh, { at: Date.now(), by: "ship-together" });
  await db.ref("online_orders").update(Object.fromEntries(fresh.map((e) => [`${e.id}/shipGroup`, record])));
  console.log("done");
} catch (err) {
  console.error(`NOT ${clear ? "PARTED" : "MARKED"}: ${err.message}`);
  process.exitCode = 1;
} finally {
  for (const [id, token] of locks) await releaseShipLock(db, id, token);
}
process.exit();
