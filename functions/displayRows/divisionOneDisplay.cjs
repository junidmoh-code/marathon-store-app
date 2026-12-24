// ─── S107-DOUBLEDISPLAY: ONE live display per product per division ───────────
// Junid: Marathon PE + Trophy are one division (section 2); Concrete + Pine are
// another (section 1). A new registration in a division replaces the old one:
// the old slot is cleared (a tombstone, never deleted), its open rows are closed
// "replaced" (a closed row stays = history). Pure of firebase-functions: takes an
// admin-like `db` (ref().once / ref().transaction).
"use strict";

const { claimClose, coldSafe, committedReal, siblingStores } = require("./lib.cjs");

const SAFE = /^[A-Za-z0-9_-]+$/;
const SLOTS = "settings/displaySlots";
const ROWS = "settings/displayRows";
const val = async (db, p) => (await db.ref(p).once("value")).val();
const live = (s) => !!s && typeof s.sizeKey === "string" && s.sizeKey.length > 0 && s.sizeKey !== "_";
const hasAt = (s) => !!s && typeof s.at === "string" && s.at.length > 0;

/** a beats b: newest `at`, a missing `at` loses, tie -> greater store id. */
function beats(a, b) {
  if (hasAt(a.slot) !== hasAt(b.slot)) return hasAt(a.slot);
  if (hasAt(a.slot) && a.slot.at !== b.slot.at) return a.slot.at > b.slot.at;
  return a.store > b.store;
}

/** Close the open rows of `store`/`pid` opened at or before `winnerAt`. Returns the paths closed. */
async function closeOlderRows(db, store, pid, winner, nowIso) {
  const closed = [];
  const rows = (await val(db, `${ROWS}/${store}/${pid}`)) || {};
  for (const [rowId, r] of Object.entries(rows)) {
    if (!r || r.status !== "open") continue;
    const opened = typeof r.openedAt === "string" ? r.openedAt : "";
    if (opened && opened > String(winner.slot.at || "")) continue; // opened AFTER the winner: never closed
    const path = `${ROWS}/${store}/${pid}/${rowId}`;
    const res = await db.ref(path).transaction(coldSafe((cur) => claimClose(cur, {
      at: nowIso, reason: "replaced", via: "division", movementId: `${winner.store}:${winner.slot.at}` })));
    if (committedReal(res)) closed.push(path);
  }
  return closed;
}

/**
 * → { skip } | { ok: true, winner, cleared: [stores], closedRows: [paths] }
 */
async function enforceOneDisplay(db, { store, productId, after, before, registry, nowIso }) {
  if (!live(after)) return { skip: "not_live" };
  if (live(before) && before.sizeKey === after.sizeKey && before.at === after.at) return { skip: "unchanged" };
  if (!SAFE.test(String(store)) || !SAFE.test(String(productId))) return { skip: "bad_path" };
  const sibs = siblingStores(registry, store);
  if (!sibs.length) return { skip: "no_siblings" };

  const cands = [{ store, slot: after }];
  const sibSlots = {};
  for (const s of sibs) {
    const sl = await val(db, `${SLOTS}/${s}/${productId}`);
    sibSlots[s] = sl;
    if (live(sl)) cands.push({ store: s, slot: sl });
  }
  let winner = cands[0];
  for (const c of cands.slice(1)) if (beats(c, winner)) winner = c;

  const cleared = [], closedRows = [];
  for (const c of cands) {
    if (c === winner) continue;
    const read = c.slot;
    const res = await db.ref(`${SLOTS}/${c.store}/${productId}`).transaction(coldSafe((cur) => {
      if (!live(cur) || cur.sizeKey !== read.sizeKey || cur.at !== read.at) return undefined; // gone or newer landed
      return { ...cur, size: null, sizeKey: null, source: "division_replaced", at: nowIso, by: "system:displayOnePerDivision",
        orderId: null, prevSize: cur.size || null, replacedBy: { store: winner.store, size: winner.slot.size ?? null, at: winner.slot.at ?? null } };
    }));
    if (committedReal(res)) {
      cleared.push(c.store);
      closedRows.push(...await closeOlderRows(db, c.store, productId, winner, nowIso));
    }
  }
  // The written slot won: any open sibling row without a live slot is still a second registration.
  if (winner.store === store) {
    for (const s of sibs) if (!live(sibSlots[s])) closedRows.push(...await closeOlderRows(db, s, productId, winner, nowIso));
  }
  return { ok: true, winner: { store: winner.store, size: winner.slot.size ?? null, at: winner.slot.at ?? null }, cleared, closedRows };
}

module.exports = { enforceOneDisplay, beats, live };
