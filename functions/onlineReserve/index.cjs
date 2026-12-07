// ─── Reserved for online: triggers and the sweep (Junid, 5 Dec 2026) ──────────
// docs/ONLINE-ORDERS.md "Reserved for online". Logic: lib/online-reserve.cjs; I/O: ./sync.cjs.
//
// DEPLOY (scoped — NEVER a bare --only functions, the POS shares this project):
//   firebase deploy --only functions:onlineReserveLine,functions:onlineReserveOrder,functions:onlineReserveSweep,functions:onlineReservePackRelease
//
// Switch: /config/onlineOrders/reserveOnSent = { on: true }. Off stops NEW reservations; the ones already out still
// finish (ship, cancel, give back), so turning it off never strands a unit.

const { onValueWritten } = require("firebase-functions/v2/database");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { syncOrderReserve, releaseForPack, refreshOverdue, OPEN, DIRTY } = require("./sync.cjs");
const { canPackWebOrders } = require("../lib/web-order-packer.cjs");

const OPTS = { instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: false };
const HOLDING = ["new", "picking", "ready", "needs_attention"];
const keyOk = (k) => typeof k === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(k);

async function run(orderId, why) {
  if (!keyOk(orderId)) return;
  try {
    const r = await syncOrderReserve(admin.database(), orderId, { log: (m) => console.log(m) });
    if (r.skipped) { console.log(`onlineReserve ${orderId} (${why}): busy, the sweep will look again`); return; }
    if (r.actions.length) console.log(`onlineReserve ${orderId} (${why}): ${r.actions.map((a) => `${a.kind} l${a.i}${a.ok ? "" : " REFUSED"}`).join(", ")}`);
  } catch (e) {
    console.error(`onlineReserve ${orderId} (${why}): ${String((e && e.message) || e)}`);
  }
}

// A line's status changed: sent (handed), cancelled, credited, re-routed, marked unavailable at packing.
exports.onlineReserveLine = onValueWritten({ ...OPTS, ref: "/online_orders/{orderId}/lines/{i}/source/status" }, async (event) => {
  const b = event.data.before.val();
  const a = event.data.after.val();
  if (b === a) return;
  if (a !== "handed" && b !== "handed") return; // only a hand-over, or the end of one, can change a reservation
  await run(event.params.orderId, `line ${event.params.i} ${b}→${a}`);
});

// The order's status changed: packed (it ships), cancelled, rung by hand, closed.
exports.onlineReserveOrder = onValueWritten({ ...OPTS, ref: "/online_orders/{orderId}/status" }, async (event) => {
  const b = event.data.before.val();
  const a = event.data.after.val();
  if (b === a || a == null) return;
  // Only an order with a unit out (or released for its pack) can change here: a line becoming sent is the line
  // trigger's. One exact-path read of the open index decides.
  if (!keyOk(event.params.orderId)) return;
  const open = (await admin.database().ref(`${OPEN}/${event.params.orderId}`).once("value")).val();
  if (!open) return;
  await run(event.params.orderId, `order ${b}→${a}`);
});

// Every 5 minutes: orders still waiting (a pack sale's stock row not in yet, a packing write-off mid-way). At :50
// each hour, before the refill scan on the hour: every open order (status query, the indexed field) so nothing a
// trigger missed stays uncounted, and the overdue list for Jamie's evening report.
exports.onlineReserveSweep = onSchedule({ schedule: "*/5 * * * *", timeZone: "Africa/Johannesburg", region: "europe-west1", memory: "256MiB", timeoutSeconds: 300 }, async () => {
  const db = admin.database();
  const open = (await db.ref(OPEN).once("value")).val() || {};
  const minute = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Johannesburg", minute: "2-digit" }).format(new Date()));
  const full = minute >= 50 && minute < 55;
  const ids = new Set(Object.entries(open).filter(([, v]) => full || (v && v.wait)).map(([k]) => k));
  // Orders a trigger found busy (another pass held them): small node, cleared by the pass that works them.
  for (const k of Object.keys((await db.ref(DIRTY).once("value")).val() || {})) ids.add(k);
  if (full) {
    for (const st of HOLDING) {
      const snap = await db.ref("online_orders").orderByChild("status").equalTo(st).once("value");
      snap.forEach((c) => {
        const ls = (c.val() && c.val().lines) || {};
        const any = Object.values(ls).some((l) => l && l.source && l.source.status === "handed");
        if (any) ids.add(c.key);
      });
    }
  }
  for (const id of ids) await run(id, full ? "hourly" : "waiting");
  if (full) {
    const items = await refreshOverdue(db);
    if (items.length) console.log(`onlineReserve: ${items.length} reservation(s) out more than 7 days`);
  }
});

// The Pack (POS packOnlineOrder step 4b): put this order's sent units back on their shelves just before the pack sale
// deducts them, so the sale's own `sold` is the one deduction. Same gate as the order node: the online-orders
// permission flag (or Junid). Keyed to the order's pack claim, so nothing else can release a reservation.
exports.onlineReservePackRelease = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 30 }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
  const db = admin.database();
  // The SAME people the order node's write rule admits — including whoever is signed in on Marathon PE Till 2
  // (S42-PACKFIX: the flag-only gate refused the packer and stopped every pack with reserved units).
  if (!(await canPackWebOrders(db, uid, request.auth.token))) throw new HttpsError("permission-denied", "Website orders are not on this login (sign in on Marathon PE Till 2).");
  const orderId = String((request.data && request.data.orderId) || "");
  const saleId = String((request.data && request.data.saleId) || "");
  if (!keyOk(orderId) || !/^[A-Za-z0-9_-]{1,64}$/.test(saleId)) throw new HttpsError("invalid-argument", "Which order?");
  const r = await releaseForPack(db, orderId, saleId, { log: (m) => console.log(m) });
  if (r.skipped) throw new HttpsError("unavailable", "The order is busy — tap Pack again.");
  if (r.error) throw new HttpsError("failed-precondition", `The stock could not be got ready (${r.error}).`);
  if (r.released) console.log(`onlineReserve ${orderId}: ${r.released} unit(s) released for pack ${saleId}`);
  return { released: r.released || 0, already: !!r.already };
});
