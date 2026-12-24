#!/usr/bin/env node
// STOP ONE WEBSITE ORDER (Junid, 4 Dec 2026): the pack screen says "do not hand to the courier", it can't be packed, and no
// retry books a courier for it (poll.mjs shipOrder). Stock, money, the order in Shopify and the customer are never touched.
//   node scripts/online-orders/courier-hold.mjs 2947                         what it would do; writes nothing
//   node scripts/online-orders/courier-hold.mjs 2947 --commit [--note "…"]   hold it (the note is shown to the packer)
//   node scripts/online-orders/courier-hold.mjs 2947 --clear --commit        lift it: the courier step is as it was before the hold (one that was pending is booked)
import { createRequire } from "node:module";
import "../shopify/env.mjs";
import { graphql } from "../shopify/client.mjs";
import { holdOrder, liftHold } from "../shopify/onlineOrders/courierHold.mjs";
import { takeShipLock, releaseShipLock } from "../shopify/onlineOrders/poll.mjs";

const args = process.argv.slice(2);
const n = String(args[0] || "").replace(/\D/g, "");
if (!n) { console.error("order number?"); process.exit(1); }
const note = args.includes("--note") ? String(args[args.indexOf("--note") + 1] || "") : "";
if (args.includes("--note") && (!note.trim() || note.startsWith("--"))) { console.error("--note needs its text"); process.exit(1); }
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");
admin.initializeApp({ projectId: "marathon-club", databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const found = (await graphql("query($q:String!){orders(first:1,query:$q){nodes{legacyResourceId name}}}", { q: `name:#${n}` })).orders.nodes.find((o) => o.name.replace(/\D/g, "") === n);
if (!found) { console.error(`#${n} is not in Shopify`); process.exit(1); }
const ref = admin.database().ref(`online_orders/${found.legacyResourceId}`);
const change = (o) => (args.includes("--clear") ? liftHold(o) : holdOrder(o, { note, now: Date.now() }));
const cur = (await ref.get()).val();
const next = cur && change(cur);
console.log(`#${n} is ${cur?.status || "not in the app"}, courier step "${cur?.fulfilState || "none"}", hold ${cur?.courierHold ? "on" : "off"} → ${next ? `"${next.fulfilState || "none"}", hold ${next.courierHold ? "on" : "off"}` : "no change"}`);
if (next && args.includes("--commit")) {
  // Under the ship lock: a booking under way finishes first, and is then seen here.
  const db = admin.database();
  let token = null;
  for (let i = 0; i < 24 && !(token = await takeShipLock(db, found.legacyResourceId, { owner: "courier-hold" })); i++) await new Promise((r) => setTimeout(r, 5000));
  if (!token) { console.error("NOT HELD: the courier is being booked for it right now; run this again in a minute"); process.exit(2); }
  let r;
  try { r = await ref.transaction((o) => (o == null ? null : change(o) ?? undefined)); }
  finally { await releaseShipLock(db, found.legacyResourceId, token); }
  const after = r.snapshot.val();
  console.log(r.committed && !!after?.courierHold === !args.includes("--clear") ? `done (waybill ${after.shipping?.waybill || "none"})` : "NOT WRITTEN: the order changed, run it again");
}
process.exit(0);
