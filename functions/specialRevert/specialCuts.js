// ─── specialCutOnPriceBatch — remember specials made as plain price cuts (S74) ─
// Fires on every new /price_history batch and updates /special_cuts/{pid} for
// each product in it (cutTracker.cjs decides). Deploy BY NAME:
//   firebase deploy --only functions:specialCutOnPriceBatch
//
// Safe to run twice (CodeRabbit #1195): nextCuts ignores a batch it has already
// applied and any batch older than the newest one applied, so the event is
// retried when a tracking write fails (retry: true, for at most an hour) instead of leaving a cut untracked.
//
// A delivery can land in the seconds between the price cut and this write; the
// receipt trigger then found nothing to end. So after a cut is recorded, the
// supplier receipts since the cut started are looked at (ts index, a window of
// at most RECONCILE_WINDOW_MS, 30 min) and the first one ends the special — through the
// same handleCutSpecial, whose claim makes a double revert impossible.
"use strict";

const { onValueCreated } = require("firebase-functions/v2/database");
const admin = require("firebase-admin");
const { nextCuts, PRICE_FIELDS } = require("./cutTracker.cjs");
const { isSupplierReceipt, isPlainReceiveAtBranch } = require("./supplierReceipt.cjs");
const { handleCutSpecial } = require("./specialRevert.js");
const { loadNetwork } = require("../lib/network-load.cjs");
const { locationOf } = require("../lib/network-registry.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}

// The race is seconds wide; a receipt older than this ran after tracking existed (architect review).
const RECONCILE_WINDOW_MS = 30 * 60 * 1000;
const RETRY_FOR_MS = 60 * 60 * 1000;

/** Supplier receipts of pid since sinceMs (ts index, bounded window). */
async function receiptsSince(db, pid, sinceMs, nowMs, registry) {
  if (!(nowMs - sinceMs <= RECONCILE_WINDOW_MS)) return [];
  const snap = await db.ref("stock_movements").orderByChild("ts").startAt(new Date(sinceMs).toISOString()).once("value");
  const locOf = (id) => locationOf(registry, id);
  const rows = [];
  snap.forEach((ch) => {
    const m = ch.val();
    if (m && m.productId === pid) rows.push([ch.key, m]);
  });
  // S112: a plain hub/shop receive counts only after that location's opening period (a missing node = not counting here;
  // only the live trigger starts a period; every existing hub/shop was seeded by scripts/specials/s112-seed-opening.mjs
  // before deploy, so this agrees with the trigger). One leaf read per distinct location.
  const until = new Map();
  for (const loc of new Set(rows.filter(([, m]) => isPlainReceiveAtBranch(m, locOf)).map(([, m]) => m.to))) {
    const v = (await db.ref(`special_revert/openingUntilMs/${loc}`).once("value")).val();
    until.set(loc, typeof v === "number" ? v : null);
  }
  const out = rows.filter(([, m]) => isSupplierReceipt(m, locOf, (id) => until.get(id)));
  return out.sort((a, b) => String(a[1].ts).localeCompare(String(b[1].ts)));
}

async function handleBatch(db, batchId, rec, { nowMs = Date.now(), registry = null } = {}) {
  if (!rec || typeof rec !== "object" || !rec.lines || typeof rec.lines !== "object") return { skip: "no_lines" };
  const atMs = Number(rec.atMs) || Date.parse(rec.at || "") || nowMs;
  const done = [], failed = [], reconciled = [];
  const entries = Object.entries(rec.lines).filter(([pid]) => /^[A-Za-z0-9_-]+$/.test(pid));
  for (let i = 0; i < entries.length; i += 25) {
    const res = await Promise.allSettled(entries.slice(i, i + 25).map(async ([pid, line]) => {
      let out = null;
      // Never abort (architect review): "no change" returns what it was given.
      const tx = await db.ref(`special_cuts/${pid}`).transaction((cur) => {
        const r = nextCuts({ pid, cur, line, action: rec.action, atMs, batchId });
        out = r;
        return r.changed ? r.value : (cur === undefined ? null : cur);
      }, undefined, false);
      if (out && out.changed) done.push(pid);
      // Reconcile from the COMMITTED record, not from "changed this time" (architect review): a retry whose
      // tracking write is a replay must still reconcile. handleCutSpecial's claim stops a second revert.
      // a cut of this batch now tracked → was the delivery quicker than us?
      const now = tx && tx.snapshot ? tx.snapshot.val() : out.value;
      const starts = PRICE_FIELDS.map((f) => now && now[f] && now[f].batchId === batchId ? Number(now[f].setAtMs) : NaN).filter(Number.isFinite);
      if (!starts.length) return;
      // Reconcile errors are logged, never retried (architect review): only the tracking write is retried.
      try {
        const reg = registry || await loadNetwork(db);
        // Every receipt in the window, in order (CodeRabbit #1196): a receipt may put back only the field cut
        // before it, and a later one the other field. Each field-set is claimed once, so this never reverts twice.
        let any = false;
        for (const [mvId, m] of await receiptsSince(db, pid, Math.min(...starts), nowMs, reg)) {
          const r = await handleCutSpecial(db, mvId, m, { nowMs });
          if (r.reverted) any = true;
          if (r.skip === "not_on_special") break; // nothing tracked any more
        }
        if (any) reconciled.push(pid);
      } catch (e) {
        console.error(`specialCutOnPriceBatch ${batchId} ${pid}: reconcile failed: ${String(e?.message || e)}`);
      }
    }));
    res.forEach((r, k) => { if (r.status === "rejected") failed.push([entries[i + k][0], String(r.reason?.message || r.reason)]); });
  }
  return { updated: done, failed, reconciled };
}

const specialCutOnPriceBatch = onValueCreated(
  { ref: "/price_history/{batchId}", instance: "marathon-club-default-rtdb", region: "europe-west1", memory: "256MiB", timeoutSeconds: 120, retry: true },
  async (event) => {
    const ageMs = Date.now() - Date.parse(event.time || "");
    if (Number.isFinite(ageMs) && ageMs > RETRY_FOR_MS) { console.error(`specialCutOnPriceBatch ${event.params.batchId}: gave up retrying after an hour`); return; }
    const r = await handleBatch(admin.database(), event.params.batchId, event.data.val());
    if (r.updated && r.updated.length) console.log(`specialCutOnPriceBatch ${event.params.batchId}: ${r.updated.join(", ")}`);
    if (r.reconciled && r.reconciled.length) console.log(`specialCutOnPriceBatch ${event.params.batchId}: delivery came first, special ended for ${r.reconciled.join(", ")}`);
    if (r.failed && r.failed.length) throw new Error(`specialCutOnPriceBatch ${event.params.batchId}: ${r.failed.length} line(s) failed (${r.failed.map(([p, e]) => `${p}: ${e}`).join("; ").slice(0, 300)}) — retried`);
  }
);

module.exports = { specialCutOnPriceBatch, handleBatch, receiptsSince, RECONCILE_WINDOW_MS, RETRY_FOR_MS };
