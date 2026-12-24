// ─── A RECEIVE AT CENTRAL → THE NEW ARRIVALS QUEUE (Junid, 5 Dec 2026) ───────
// newArrivalsOnReceive  onValueCreated stock_movements/{movementId}
//
// Every `received` movement INTO Central is recorded (restock.cjs) and puts
// its product in the New Arrivals queue — the very queue the Black Friday
// card's "New Arrivals" tab and the New Arrivals card show — so Junid sees
// what came in today and advertises it with the photo / approve / post flow
// that new uploads already use. Nothing new is built in that flow.
//
//   no queue item yet         → one is made, lane "new" (like an upload)
//   in New already            → stays where it is (the list shows the receive)
//   SKIPPED before this receive → back to New: a new receive is a new decision
//   DONE, or POSTED, before this receive → back to New (lane "ready" when it
//                               has its photo): advertised again only when
//                               Junid approves again. The earlier lap is kept on
//                               the item as lastLap. "Posted" is the groups leg
//                               on the item OR the Black Friday poster's record
//                               (bf_campaign_2026/posted/{pid}) — since 19 Nov the
//                               posts go out through Black Friday, and the item's
//                               own marker is never written (0 of 362 done items).
//   approved, not yet posted  → left alone: it is already on its way
//   chaining (Shopify)        → left alone: never moved mid-chain
//
// IT ONLY LISTS: no refill request, no policy or target, no stock movement, no
// photo is generated and nothing is posted or sent to any group.
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const core = require("./core.cjs");
const restock = require("./restock.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const val = async (db, path) => (await db.ref(path).once("value")).val();
// The Black Friday poster's record of a post (functions/blackFriday: bf-brain writes posted/{pid}.at).
const BF_POSTED = "bf_campaign_2026/posted";
const PAPER_BAG = (p) => String((p && p.categoryKey) || "") === "packaging" || /paper\s*-?\s*bag/i.test(String((p && p.name) || ""));

/**
 * What a receive at `at` does to the queue item. Pure.
 * → { action: "none" | "create" | "reopen", to?, fields? }
 */
function reopenPlan(item, at, { restock = true, bfPosted = false } = {}) {
  if (!item || !item.status) return { action: "create" };
  const s = item.status;
  if (core.NEW_LANES.includes(s)) return { action: "none", why: "already in New" };
  // The rest of a first delivery (the next morning's sizes) is still the new arrival Junid already decided on.
  if (!restock) return { action: "none", why: "part of the first delivery" };
  if (s === "skipped") {
    if (!(Number(item.skippedAt) < at)) return { action: "none", why: "skipped after this receive" };
    const to = item.skippedFrom === "ready" || item.skippedFrom === "rejected" ? item.skippedFrom : "new";
    return { action: "reopen", from: "skipped", to, fields: { skippedAt: null, skippedBy: null, skippedFrom: null, restockAt: at, reopenedAt: at, reopenedFrom: "skipped" } };
  }
  if (s === "approved" || s === "done") {
    const posted = !!(item.destinations && item.destinations.groups) || bfPosted === true;
    if (s === "approved" && !posted) return { action: "none", why: "approved, not yet posted" };
    if (!(Number(item.approvedAt) < at)) return { action: "none", why: "approved after this receive" };
    // Back to its own photo: "Use current photo" gives back what it had before (as un-approve does).
    const back = item.useCurrentPhoto ? (item.beforeUseCurrent || {}) : null;
    const generatedUrl = back ? back.generatedUrl || null : item.generatedUrl || null;
    const to = generatedUrl || core.currentGenUrl(item) ? "ready" : "new";
    return {
      action: "reopen", from: s, to,
      fields: {
        lastLap: { status: s, approvedAt: item.approvedAt || null, approvedBy: item.approvedBy || null, destinations: item.destinations || null, useCurrentPhoto: item.useCurrentPhoto || null },
        approvedAt: null, approvedBy: null, destinations: null, chain: null, useCurrentPhoto: null, beforeUseCurrent: null,
        ...(back ? { generatedUrl, generatedPath: back.generatedPath || null } : {}),
        restockAt: at, reopenedAt: at, reopenedFrom: s,
      },
    };
  }
  return { action: "none", why: `${s} — left alone` };
}

/** Put the product of a receive in the New Arrivals queue. → { action, why? } */
async function queueForReceive(db, pid, at, nowMs = Date.now(), { restock: isRestock = true } = {}) {
  if (!core.PID_RE.test(String(pid || ""))) return { action: "none", why: "not a product id" };
  const [item, bfPostedAt] = await Promise.all([val(db, `${core.ITEMS}/${pid}`), val(db, `${BF_POSTED}/${pid}/at`)]);
  const bfPosted = Number(bfPostedAt) > 0;
  const plan = reopenPlan(item, at, { restock: isRestock, bfPosted });
  if (plan.action === "none") {
    // Still mark the item with its latest receive (one scalar; never creates an item).
    if (isRestock && item && item.status && !(Number(item.restockAt) >= at)) await db.ref(`${core.ITEMS}/${pid}/restockAt`).set(at);
    return plan;
  }
  if (plan.action === "create") {
    const [name, categoryKey, category, mergedInto] = await Promise.all(["name", "categoryKey", "category", "mergedInto"].map((k) => val(db, `products/${pid}/${k}`)));
    if (name === null && categoryKey === null) return { action: "none", why: "no product record" };
    if (mergedInto) return { action: "none", why: "merged record" };
    if (category === "Price Products") return { action: "none", why: "price record" };
    if (PAPER_BAG({ name, categoryKey })) return { action: "none", why: "paper bag" };
    const built = { ...core.buildItem(pid, { name, categoryKey }, at), fromReceive: true, ...(isRestock ? { restockAt: at } : {}) };
    const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => (cur ? undefined : built));
    if (!res.committed) {
      const cur = res.snapshot && res.snapshot.val();
      if (cur && cur.status) await db.ref(core.ROOT).update(core.indexMove(pid, null, cur.status, cur.enqueuedAt));
      return { action: "none", why: "already queued" };
    }
    await db.ref(core.ROOT).update(core.indexMove(pid, null, "new", built.enqueuedAt));
    return { action: "create" };
  }
  // reopen: a transaction that checks the status it moves FROM (core.moveMutator), then the index.
  const out = {};
  const res = await db.ref(`${core.ITEMS}/${pid}`).transaction((cur) => {
    if (cur) {
      const again = reopenPlan(cur, at, { restock: isRestock, bfPosted });
      if (again.action !== "reopen" || again.to !== plan.to) { out.refusal = again.why || "changed meanwhile"; return undefined; }
      return core.moveMutator({ from: [again.from], to: again.to, fields: again.fields, at: nowMs }, out)(cur);
    }
    return core.moveMutator({ from: [plan.from], to: plan.to, fields: plan.fields, at: nowMs }, out)(cur);
  });
  const moved = core.moved(res, plan.to);
  if (!moved) return { action: "none", why: out.refusal || "not moved" };
  await db.ref(core.ROOT).update(core.indexMove(pid, out.from, plan.to, moved.enqueuedAt));
  return { action: "reopen", from: out.from, to: plan.to };
}

/** One movement: record it, then queue its product. → { rec, queued } */
async function handleMovement(db, mvId, mv, nowMs = Date.now(), { seenMs = null } = {}) {
  const { rec } = await restock.recordReceive(db, mvId, mv, seenMs);
  if (!rec) return { rec, queued: null };
  // The queue step runs whether or not this movement changed the record: it is idempotent (an item already
  // in New, or decided after the receive, is left alone), so a run that died half-way is repaired by a
  // replay or the backfill (architect review).
  // Only a receive inside the window lists the product (an old movement replayed lists nothing).
  if (!(await restock.inWindow(db, rec.firstAt, nowMs))) return { rec, queued: { action: "none", why: "outside the window" } };
  const queued = await queueForReceive(db, rec.pid, Number(rec.firstAt), nowMs, { restock: rec.restock === true });
  return { rec, queued };
}

const newArrivalsOnReceive = onValueCreated(
  { ref: "/stock_movements/{movementId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    const mv = event.data.val();
    if (!restock.receiveOf(mv)) return;
    const db = admin.database();
    try {
      // The server's clock for when the receive was recorded (a Hide is stamped by the server too).
      const out = await handleMovement(db, event.params.movementId, mv, Date.now(), { seenMs: Date.now() });
      if (out.queued && out.queued.action !== "none") console.log(`newArrivalsOnReceive: ${mv.productId} ${out.queued.action}${out.queued.to ? ` → ${out.queued.to}` : ""}`);
      if (Math.random() < 0.05) await restock.prune(db).catch((e) => console.error(`newArrivalsOnReceive: prune — ${e.message}`));
    } catch (e) {
      console.error(`newArrivalsOnReceive: ${event.params.movementId} not recorded — ${e.message}`);
    }
  },
);

module.exports = { newArrivalsOnReceive, _internals: { reopenPlan, queueForReceive, handleMovement } };
