// ─── specialRevertOnReceipt — a special ends when new stock arrives (S32, S112) ─
// Fires on every new /stock_movements row. Only a SUPPLIER RECEIPT
// (supplierReceipt.cjs — an allow-list) for a product with a /specials or
// /special_cuts entry does anything: the entry is CLAIMED in a transaction (so
// one receipt — or a burst of them — ends the special once), then the price
// batch + /price_reverts log land in one atomic update. Transfers, sales,
// returns, counts, merges, refill/display registrations never match.
// S112 (Junid, 18 Dec): EVERY receive path counts — Central, hubs and shops.
// The opening-period guard replaces the old blanket shop exclusion: a plain
// receive at a hub/shop before /special_revert/openingUntilMs/{loc} is a load
// count and does not end a special; a location with no node yet starts its
// period (receipt time + 30 days) on its first plain receive. WhatsApp
// stock-in and Central receives always count.
// Deploy BY NAME (functions are shared with marathon-pos-app):
//   firebase deploy --only functions:specialRevertOnReceipt
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { isSupplierReceipt, isPlainReceiveAtBranch, OPENING_MS } = require("./supplierReceipt.cjs");
const { buildAutoRevert, specialSetAtOf, batchIdFor } = require("./revertCore.cjs");
const { buildPriceBatch } = require("./priceBatch.generated.cjs");
const { planCutRevert } = require("./cutTracker.cjs");
const { loadNetwork } = require("../lib/network-load.cjs");
const { locationOf } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

const CLAIM_TTL_MS = 5 * 60 * 1000;
const sameSpecial = (a, b) => !!a && !!b && a.startedAt === b.startedAt && (a.batchId ?? null) === (b.batchId ?? null)
  && a.price === b.price && (a.originalPrice ?? a.wasPrice) === (b.originalPrice ?? b.wasPrice);

// S74 (13 Dec): a receipt ends BOTH kinds of special — the Specials card's
// /specials entry (retail, below) and a special made as a plain price cut
// (/special_cuts, stock + retail: cutTracker.cjs). The card's flow runs first;
// the cut flow then re-reads the live prices, so the two never fight.
async function handleMovement(db, movementId, m, { nowMs = Date.now(), registry = null } = {}) {
  if (!m || m.type !== "received") return { skip: "not_received" };
  const reg = registry || await loadNetwork(db);
  const locOf = (id) => locationOf(reg, id);
  let until = null;
  // a skip at a hub/shop is recorded only for a product on special (architect review): Junid can see why
  const logIfOnSpecial = async (why) => {
    const pid = m.productId;
    const [cuts, card] = await Promise.all([`special_cuts/${pid}`, `specials/${pid}`].map((p) => db.ref(p).once("value").then((x) => x.val())));
    if (cuts || card) await db.ref(`price_reverts/skipped_${movementId}_cut`).set({ kind: "skipped", source: why, pid, why, movementId, atMs: nowMs });
  };
  if (isPlainReceiveAtBranch(m, locOf)) {
    // one tiny leaf read, only for a plain hub/shop receive. A failed read fails CLOSED (no revert), logged.
    const leaf = db.ref(`special_revert/openingUntilMs/${m.to}`);
    let v;
    try { v = (await leaf.once("value")).val(); } catch (e) {
      console.error(`specialRevertOnReceipt ${movementId}: opening_check_failed at ${m.to}: ${String(e?.message || e)}`);
      return { skip: "opening_check_failed" };
    }
    if (typeof v === "number") until = v;
    else {
      // a new location: its first plain receive starts the opening period and is not new stock itself
      const receiptMs = Date.parse(m.ts || m.appliedAt || "");
      const start = (Number.isFinite(receiptMs) ? receiptMs : nowMs) + OPENING_MS;
      await leaf.transaction((cur) => (cur === null || cur === undefined ? start : undefined), undefined, false);
      await logIfOnSpecial("opening_period_started");
      return { skip: "opening_period_started" };
    }
  }
  if (!isSupplierReceipt(m, locOf, until === null ? undefined : () => until)) {
    if (until !== null && isPlainReceiveAtBranch(m, locOf)) {
      // inside the opening period: a load count, not new stock
      await logIfOnSpecial("opening_period");
      return { skip: "opening_period" };
    }
    return { skip: "not_supplier_receipt" };
  }
  const card = await handleCardSpecial(db, movementId, m, { nowMs });
  const cut = await handleCutSpecial(db, movementId, m, { nowMs });
  if (card.reverted) return { ...card, cut, card };
  if (cut.reverted) return { ...cut, cut, card };
  return { skip: card.skip === "not_on_special" ? cut.skip : card.skip, card, cut };
}

async function handleCutSpecial(db, movementId, m, { nowMs = Date.now() } = {}) {
  const pid = m.productId;
  const cuts = (await db.ref(`special_cuts/${pid}`).once("value")).val();
  if (!cuts) return { skip: "not_on_special" };
  const skip = async (why) => {
    await db.ref(`price_reverts/skipped_${movementId}_cut`).set({ kind: "skipped", source: "price_cut", pid, why, movementId, atMs: nowMs });
    return { skip: why };
  };
  const readLive = () => Promise.all(["stockPrice", "retailPrice", "name"].map((f) => db.ref(`products/${pid}/${f}`).once("value").then((x) => x.val())))
    .then(([stockPrice, retailPrice, name]) => ({ stockPrice, retailPrice, name }));
  const receiptMs = Date.parse(m.ts || m.appliedAt || "");
  const live = await readLive();
  const plan = planCutRevert({ cuts, live, receiptMs });
  if (plan.skip) {
    // a tracked field that moved since its cut no longer counts: drop it so it never reverts later by surprise
    // compare-and-set (architect review): only if the node is still exactly what we planned against
    if (plan.skip === "price_changed_since_special") {
      await db.ref(`special_cuts/${pid}`).transaction((cur) => (cur === null ? null : JSON.stringify(cur) === JSON.stringify(cuts) ? null : cur), undefined, false).catch(() => {});
    }
    return skip(plan.skip);
  }
  const claimRef = db.ref(`price_reverts/claims/${pid}_cut_${plan.setAtMs ?? "unset"}`);
  const tx = await claimRef.transaction((cur) =>
    (cur && !cur.done && nowMs - Number(cur.atMs) < CLAIM_TTL_MS) || (cur && cur.done) ? undefined : { movementId, atMs: nowMs });
  if (!tx.committed) return { skip: "already_ended" };
  const [nowCuts, nowLive] = await Promise.all([db.ref(`special_cuts/${pid}`).once("value").then((x) => x.val()), readLive()]);
  const again = planCutRevert({ cuts: nowCuts, live: nowLive, receiptMs });
  if (again.skip || JSON.stringify(again.to) !== JSON.stringify(plan.to) || JSON.stringify(again.from) !== JSON.stringify(plan.from)) {
    await claimRef.remove().catch(() => {});
    return skip("special_changed_during_revert");
  }
  const at = new Date(nowMs).toISOString();
  const batchId = batchIdFor(nowMs, `${movementId}c`);
  const where = m.to ? ` into ${m.to}` : "";
  // bulk_change (not special_end): the Price History card can undo it like any batch.
  const built = buildPriceBatch({
    batchId, action: "bulk_change", at, atMs: nowMs, by: null, byEmail: null,
    label: `Back to full price — new stock received${where}`,
    lines: { [pid]: { name: live.name || "", from: plan.from, to: plan.to } },
  });
  const log = {
    kind: "auto", source: "price_cut", pid, name: live.name || "", fields: plan.fields,
    from: plan.from, to: plan.to, specialSetAtMs: plan.setAtMs, movementId,
    receivedAt: m.ts || null, receivedAt_location: m.to || null, receivedQty: Number(m.qty) || null, receivedSize: m.size || null,
    batchId, at, atMs: nowMs,
  };
  try {
    // only the fields put back: a newer cut of the other field stays tracked (architect review)
    const clear = Object.fromEntries(plan.fields.map((f) => [`special_cuts/${pid}/${f}`, null]));
    await db.ref().update({ ...built.updates, ...clear, [`price_reverts/autocut_${movementId}`]: log,
      [`price_reverts/claims/${pid}_cut_${plan.setAtMs ?? "unset"}/done`]: true });
  } catch (e) {
    await claimRef.remove().catch(() => {});
    throw e;
  }
  return { reverted: true, pid, batchId, from: plan.from, to: plan.to };
}

async function handleCardSpecial(db, movementId, m, { nowMs = Date.now() } = {}) {
  const pid = m.productId;

  // One small read first: almost no receipt is for a product on special.
  const peek = (await db.ref(`specials/${pid}`).once("value")).val();
  if (!peek) return { skip: "not_on_special" };

  const skip = async (why) => {
    await db.ref(`price_reverts/skipped_${movementId}`).set({ kind: "skipped", pid, why, movementId, atMs: nowMs });
    return { skip: why };
  };
  // Only stock received AFTER the special was set ends it (Fable review): a
  // receipt booked seconds before, or an offline device syncing an older one,
  // must not undo a special Junid has just started.
  const setAt = specialSetAtOf(peek);
  const ts = Date.parse(m.ts || m.appliedAt || "");
  if (setAt !== null && Number.isFinite(ts) && ts <= setAt) return skip("receipt_before_special");

  // Decide BEFORE claiming anything — a skip leaves the special exactly as it was.
  const currentRetail = (await db.ref(`products/${pid}/retailPrice`).once("value")).val();
  const plan = buildAutoRevert({ pid, entry: peek, currentRetail, movementId, movement: m, atMs: nowMs });
  if (plan.skip) return skip(plan.skip);

  // CLAIM with a marker (never by deleting the special): one claim per special,
  // keyed by when it was set, so concurrent receipts revert once and a crash
  // before the write leaves the special intact. The atomic update below then
  // removes the /specials entry together with the price change. A null guess
  // returns the claim; if the marker really exists the server re-runs us with
  // it and we abort.
  // A claim older than CLAIM_TTL_MS whose special is still standing was
  // abandoned by a dead instance (CodeRabbit, #1144): it may be taken over.
  // The TTL is well past this function's 60 s timeout, so the worker that
  // made it can no longer be running — that is the fence against a double
  // revert.
  const claimRef = db.ref(`price_reverts/claims/${pid}_${setAt ?? "unset"}`);
  const tx = await claimRef.transaction((cur) =>
    (cur && !cur.done && nowMs - Number(cur.atMs) < CLAIM_TTL_MS) || (cur && cur.done) ? undefined : { movementId, atMs: nowMs });
  if (!tx.committed) return { skip: "already_ended" };
  // Re-check RIGHT before the write (CodeRabbit, #1144): the special must still
  // be the one we planned against and the till must still charge its price.
  // An admin who ended it and started a new one meanwhile wins.
  const [nowEntry, nowRetail] = await Promise.all([
    db.ref(`specials/${pid}`).once("value").then((x) => x.val()),
    db.ref(`products/${pid}/retailPrice`).once("value").then((x) => x.val()),
  ]);
  if (!sameSpecial(nowEntry, peek) || nowRetail !== currentRetail) {
    await claimRef.remove().catch(() => {});
    return skip("special_changed_during_revert");
  }
  try {
    await db.ref().update({ ...plan.updates, [`price_reverts/claims/${pid}_${setAt ?? "unset"}/done`]: true });
  } catch (e) {
    await claimRef.remove().catch(() => {});
    throw e;
  }
  return { reverted: true, pid, batchId: plan.batchId, from: plan.log.fromPrice, to: plan.log.toPrice };
}

const specialRevertOnReceipt = onValueCreated(
  { ref: "/stock_movements/{mvId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 60, retry: false },
  async (event) => {
    try {
      const r = await handleMovement(admin.database(), event.params.mvId, event.data.val());
      if (r && r.card && r.card.reverted) console.log(`specialRevertOnReceipt: ${r.card.pid} R${r.card.from} → R${r.card.to} (${r.card.batchId})`);
      if (r && r.cut && r.cut.reverted) console.log(`specialRevertOnReceipt (price cut): ${r.cut.pid} ${JSON.stringify(r.cut.from)} → ${JSON.stringify(r.cut.to)} (${r.cut.batchId})`);
    } catch (e) {
      console.error(`specialRevertOnReceipt ${event.params.mvId}: ${String(e?.message || e)}`);
    }
  }
);

module.exports = { specialRevertOnReceipt, handleMovement, handleCardSpecial, handleCutSpecial };
