"use strict";
// CENTRAL RECEIVE HOLD — AUTOMATIC, PER PRODUCT (S125, Junid 20 Dec 2026).
// There is no receiving session, button or flag any more. Each scan looks at what
// was RECEIVED INTO Central in the last HOLD_WINDOW_MS and holds back only the legs
// that depend on those products: Central-sourced legs for them, Hub 3 pulls for
// them, and hub cells Central's own distribution credited for them (those units may
// still be in boxes). Everything else flows every hour. The engine is stateless, so
// the held legs are simply raised by the first scan after the window passes.
// Window: 2 h from a product's LATEST receive. Measured on 15-19 Dec (2,690
// intake distributions): 99.96% followed their receive within 10 minutes.
// Pure helpers: the engine and hub3-pull take the sets in their snapshot.

const CENTRAL = "central";
const HOLD_WINDOW_MS = 2 * 3600e3;

/** Products received INTO Central inside the window: Set(pid). A future-dated
 *  movement counts (the safe direction). */
function receivedPids({ movements, nowMs, central = CENTRAL, windowMs = HOLD_WINDOW_MS }) {
  const out = new Set();
  if (!Number.isFinite(nowMs)) return out;
  for (const m of movements || []) {
    if (!m || m.type !== "received" || m.to !== central || !m.productId) continue;
    const t = Date.parse(m.ts || "");
    if (Number.isFinite(t) && t >= nowMs - windowMs) out.add(m.productId);
  }
  return out;
}

/** Cells Central credited from a just-received product: Set("dest|pid|sizeKey").
 *  A send from Central to a real location (not in_transit) counts only when its
 *  product had a `received` into Central in the window before that send. Without
 *  that, every ordinary auto-refill send would hold its destination for 2 h. */
function centralFedCells({ movements, nowMs, encodeSizeKey, central = CENTRAL, windowMs = HOLD_WINDOW_MS }) {
  const out = new Set();
  if (!Number.isFinite(nowMs)) return out;
  const recvTimes = new Map();   // pid -> [ms] of receives into Central
  for (const m of movements || []) {
    if (!m || m.type !== "received" || m.to !== central || !m.productId) continue;
    const t = Date.parse(m.ts || "");
    if (Number.isFinite(t)) (recvTimes.get(m.productId) || recvTimes.set(m.productId, []).get(m.productId)).push(t);
  }
  if (!recvTimes.size) return out;
  for (const m of movements || []) {
    if (!m || m.from !== central || !m.to || m.to === central || m.to === "in_transit") continue;
    if (!(Number(m.qty) > 0)) continue;
    const t = Date.parse(m.ts || "");
    if (!Number.isFinite(t) || t < nowMs - windowMs) continue;
    const rt = recvTimes.get(m.productId);
    if (rt && rt.some((r) => r >= nowMs - windowMs && r >= t - windowMs && r <= t)) out.add(`${m.to}|${m.productId}|${encodeSizeKey(m.size)}`);
  }
  return out;
}

/** "source|pid" pairs for the engine's per-product source hold. */
function holdSourcePids(holdPids, central = CENTRAL) {
  const out = new Set();
  for (const pid of holdPids || []) out.add(`${central}|${pid}`);
  return out;
}

/** The run-record summary of what was held and why (small; samples capped). */
function holdSummary({ windowMs = HOLD_WINDOW_MS, holdPids, holdCells, held = {}, extras = {} }) {
  const byDest = {}, closesByReason = {};
  let passThrough = 0, hubCell = 0;
  for (const i of held.intents || []) {
    byDest[i.dest] = (byDest[i.dest] || 0) + 1;
    if (i.passThrough) passThrough++;
    if (i.heldReason === "hub_cell_fed_by_central_receive") hubCell++;
  }
  for (const c of held.closes || []) closesByReason[c.source] = (closesByReason[c.source] || 0) + 1;
  const pids = [...(holdPids || [])];
  return {
    windowHours: windowMs / 3600e3,
    productsReceived: pids.length, pids: pids.slice(0, 25), cellsFed: (holdCells || new Set()).size,
    intents: (held.intents || []).length, byDest, passThrough, hubCellGuard: hubCell,
    locksLeftAlone: (held.closes || []).length, locksBySource: closesByReason,
    satisfiedLeftAlone: (held.satisfied || []).length,
    ...extras,
    sample: (held.intents || []).slice(0, 25).map((i) => ({ dest: i.dest, source: i.source, pid: i.productId, sizeKey: i.sizeKey, qty: i.qty, reason: i.heldReason })),
  };
}

/** Keep previous Central-sourced shadow entries for just-received products that this run did not recompute. */
function freezeCentralShadow(prevShadow, shadowNode, holdPids, central = CENTRAL) {
  let n = 0;
  if (!holdPids || !holdPids.size) return n;
  for (const [dest, byPid] of Object.entries(prevShadow || {})) {
    for (const [pid, bySize] of Object.entries(byPid || {})) {
      if (!holdPids.has(pid)) continue;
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

module.exports = { CENTRAL, HOLD_WINDOW_MS, receivedPids, centralFedCells, holdSourcePids, holdSummary, freezeCentralShadow };
