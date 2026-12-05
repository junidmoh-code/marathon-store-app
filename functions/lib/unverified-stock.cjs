// ─── UNVERIFIED UNITS: WHEN A SIZE IS CONFIRMED FOR REAL (Junid, 5 Dec 2026) ──
//
// The reject write-offs reversed on 5 Dec put units back on our books but kept
// them off the website as UNVERIFIED (/online_unverified/{pid}/{cellKey}/{loc},
// read by every website quantity path through scripts/shopify/pickableStock.mjs
// withoutUnverified). Junid: "A unit stops being unverified when that size is
// confirmed for real: it is picked and sent for a refill, sold at a till, or
// recounted at that location." One such event clears the whole mark for that
// size at that location (S0's reading, put to Junid).
//
// A stock movement CONFIRMS the cell at `loc` when a PERSON made it (the actor
// is a user id, not "system:…") and it is
//   • sold          from loc   — a till sale (the POS pack sale of a website line included)
//   • transfer_out / transfer_in from loc — picked and sent
//   • adjustment    at loc (from or to) — a count or correction by staff
// and, separately, a refusal_writeoff of the cell (the 3-reject rule zeroed it
// again: nothing is left to hide, the mark goes with it).
// NOTHING ELSE clears it: the reversal's own adjustment (system:s24-reversal),
// an online reserve (online_reserve*, system:online-reserve), received, return,
// web_not_found / web_found, replays, sweeps, count resets — every system write.
//
// After a clear the product is marked dirty for the website (both stores, when
// live there), so the next push shows the size as normal.

"use strict";

const { stockCellKey } = require("./admin-movement.cjs");

const UNVERIFIED_PATH = "online_unverified";
const isPerson = (actor) => typeof actor === "string" && actor.length > 0 && !actor.startsWith("system:");

/** The locations whose mark this movement clears (PURE). */
function confirmedLocations(m) {
  if (!m || typeof m !== "object" || !m.productId || m.size == null) return [];
  if (m.type === "refusal_writeoff") return m.from ? [m.from] : [];
  if (!isPerson(m.actor)) return [];
  if (m.type === "sold") return m.from ? [m.from] : [];
  if (m.type === "transfer_out" || m.type === "transfer_in") return m.from && m.from !== m.to ? [m.from] : [];
  if (m.type === "adjustment") return [...new Set([m.from, m.to].filter(Boolean))];
  return [];
}

const isLiveOn = (node) => node?.state === "live" && node?.liveState === "on";

/**
 * deps: { db, increment, log }. One movement → at most a couple of point reads
 * and deletes. Returns { cleared: [loc…] }.
 */
async function clearOnMovement({ db, increment, log = () => {} }, { mvId, movement }) {
  const locs = confirmedLocations(movement);
  if (!locs.length) return { cleared: [] };
  const pid = movement.productId;
  const cellKey = stockCellKey(movement.size);
  const cleared = [];
  for (const loc of locs) {
    if (loc === "in_transit") continue;
    const path = `${UNVERIFIED_PATH}/${pid}/${cellKey}/${loc}`;
    const mark = (await db.ref(path).once("value")).val();
    if (!mark) continue;
    await db.ref(path).remove();
    cleared.push(loc);
    log(`unverified cleared: ${pid} ${cellKey} ${loc} by ${movement.type} ${mvId}`);
  }
  if (cleared.length && increment) {
    // Tell the website pushes (the stock write's own marker may have run before this clear).
    const [m, c] = await Promise.all([
      db.ref(`shopify_publish/${pid}`).once("value").then((s) => s.val()).catch(() => null),
      db.ref(`shopify_publish_concrete/${pid}`).once("value").then((s) => s.val()).catch(() => null),
    ]);
    if (isLiveOn(m)) await db.ref(`shopify_inventory_dirty/${pid}`).set(increment(1));
    if (isLiveOn(c)) await db.ref(`shopify_inventory_dirty_concrete/${pid}`).set(increment(1));
  }
  return { cleared };
}

module.exports = { UNVERIFIED_PATH, confirmedLocations, clearOnMovement, isPerson };
