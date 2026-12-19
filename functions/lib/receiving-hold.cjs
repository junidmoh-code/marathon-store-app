"use strict";
// CENTRAL RECEIVE HOLD (S125 Part 3, Junid 19 Dec 2026).
// While Central is receiving, the scan keeps running. Only legs whose SOURCE is
// Central are held, plus any hub cell Central's own distribution credited this
// session (those units may still be in boxes). Everything else flows as normal.
// Pure helpers: the engine and hub3-pull take the sets in their snapshot.

const CENTRAL = "central";

/** Cells credited by a Central send this session: Set("dest|pid|sizeKey").
 *  A movement counts when it left Central for a real location (not in_transit),
 *  after the session opened. Includes the Initial Distribution Wizard
 *  (to = the destination shelf directly). */
function centralFedCells({ movements, openedAtMs, encodeSizeKey, central = CENTRAL }) {
  const out = new Set();
  if (!Number.isFinite(openedAtMs)) return out;
  for (const m of movements || []) {
    if (!m || m.from !== central || !m.to || m.to === central || m.to === "in_transit") continue;
    if (!(Number(m.qty) > 0)) continue;
    const t = Date.parse(m.ts || "");
    if (!Number.isFinite(t) || t < openedAtMs) continue;
    out.add(`${m.to}|${m.productId}|${encodeSizeKey(m.size)}`);
  }
  return out;
}

/** When the session opened, as ms. The guards must never switch themselves off: an
 *  unreadable open time falls back to 12 h ago (the same cap the session limit uses). */
function sessionOpenedMs(openedAt, nowMs) {
  const t = Date.parse(openedAt || "");
  return Number.isFinite(t) ? t : nowMs - 12 * 3600e3;
}

/** Products received INTO Central this session: Set(pid). */
function receivedPids({ movements, openedAtMs, central = CENTRAL }) {
  const out = new Set();
  if (!Number.isFinite(openedAtMs)) return out;
  for (const m of movements || []) {
    if (!m || m.type !== "received" || m.to !== central || !m.productId) continue;
    const t = Date.parse(m.ts || "");
    if (Number.isFinite(t) && t >= openedAtMs) out.add(m.productId);
  }
  return out;
}

/** The run-record summary of what was held and why (small; samples capped). */
function holdSummary({ session, held, extras = {} }) {
  const byDest = {}, closesByReason = {};
  let passThrough = 0, hubCell = 0;
  for (const i of held.intents || []) {
    byDest[i.dest] = (byDest[i.dest] || 0) + 1;
    if (i.passThrough) passThrough++;
    if (i.heldReason === "hub_cell_fed_by_central_this_session") hubCell++;
  }
  for (const c of held.closes || []) closesByReason[c.source] = (closesByReason[c.source] || 0) + 1;
  return {
    openedAt: session.openedAt || null,
    closesItselfBy: Number.isFinite(session.deadlineMs) ? new Date(session.deadlineMs).toISOString() : null,
    source: CENTRAL,
    intents: (held.intents || []).length, byDest, passThrough, hubCellGuard: hubCell,
    locksLeftAlone: (held.closes || []).length, locksBySource: closesByReason,
    satisfiedLeftAlone: (held.satisfied || []).length,
    ...extras,
    sample: (held.intents || []).slice(0, 25).map((i) => ({ dest: i.dest, source: i.source, pid: i.productId, sizeKey: i.sizeKey, qty: i.qty, reason: i.heldReason })),
  };
}

/** Keep previous Central-sourced shadow entries a live-receive run did not recompute. */
function freezeCentralShadow(prevShadow, shadowNode, central = CENTRAL) {
  let n = 0;
  for (const [dest, byPid] of Object.entries(prevShadow || {})) {
    for (const [pid, bySize] of Object.entries(byPid || {})) {
      for (const [sk, e] of Object.entries(bySize || {})) {
        if (e && e.source === central && !shadowNode?.[dest]?.[pid]?.[sk]) {
          (((shadowNode[dest] ||= {})[pid] ||= {})[sk]) = e;
          n++;
        }
      }
    }
  }
  return n;
}

module.exports = { CENTRAL, sessionOpenedMs, receivedPids, centralFedCells, holdSummary, freezeCentralShadow };
