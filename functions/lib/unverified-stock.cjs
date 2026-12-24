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
// A stock movement CONFIRMS the cell at `loc` when a PERSON made it and it is
//   • sold          from loc   — a till sale (the POS pack sale of a website line included)
//   • transfer_out / transfer_in from loc — picked and sent
//   • adjustment    at loc (from or to) — a count or correction by staff
// and, separately, a refusal_writeoff of the cell (the 3-reject rule zeroed it
// again: nothing is left to hide, the mark goes with it).
// "A person" is an ALLOW-LIST, never "not system:": the actor must look like an
// account id (no ":" or "/", 20–40 letters/digits) AND /users/{actor}/role must
// exist (one exact-key read, made only when a mark exists). Scripts and repairs
// that use other prefixes (script:…, sections-return-repair, …) do NOT clear it
// (architect review, PR #1101).
// NOTHING ELSE clears it: the reversal's own adjustment (system:s24-reversal),
// an online reserve (online_reserve*, system:online-reserve), received, return,
// web_not_found / web_found, replays, sweeps, count resets — every system write.
//
// After a clear the product is marked dirty for the website (both stores, when
// live there), so the next push shows the size as normal.

"use strict";

const { stockCellKey } = require("./admin-movement.cjs");

const UNVERIFIED_PATH = "online_unverified";
/** Could this actor be a staff account id? (PURE; confirmed against /users before any clear.) */
const isPerson = (actor) => typeof actor === "string" && /^[A-Za-z0-9]{20,40}$/.test(actor);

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
  let staff = null;   // looked up once, only when a mark is actually there
  for (const loc of locs) {
    if (loc === "in_transit") continue;
    const path = `${UNVERIFIED_PATH}/${pid}/${cellKey}/${loc}`;
    const mark = (await db.ref(path).once("value")).val();
    if (!mark) continue;
    if (movement.type !== "refusal_writeoff") {
      if (staff === null) staff = (await db.ref(`users/${movement.actor}/role`).once("value")).val() != null;
      if (!staff) { log(`unverified kept: ${pid} ${cellKey} ${loc}: actor ${movement.actor} is not a staff account`); continue; }
    }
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
