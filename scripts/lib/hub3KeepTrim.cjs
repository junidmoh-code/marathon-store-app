// The pure half of scripts/refill/hub3-keep-2-open-asks.mjs (Junid, 3 Dec 2026):
// Hub 3 keeps 2 per size, so an open Central → Hub 3 footwear request sized
// against the old 3 comes down to what 2 still needs.
//
// LOCKED requests are never planned here: the hourly scan resizes or withdraws
// its own (refill-engine.cjs AUTO-RESIZE). A Solve's request has no lock, so
// nothing would ever resize it.
//
// requests: { id: row } (open ones count as inbound, whatever their source)
// lockedIds: Set of request ids the engine holds a lock for
// movedIds: Set of request ids a stock movement already names (a pick happened)
// onHand(pid, sizeKey), targetFor(pid, size) → units, or null when nothing arms it
"use strict";
const { requestUntouched } = require("../../functions/lib/shop-source-rule.cjs");
const { encodeSizeKey } = require("../../functions/lib/refill-engine.cjs");
const { isDivisionFootwear } = require("../../functions/lib/concrete-division.cjs");

function planHub3Trim({ requests, products, lockedIds, movedIds, onHand, targetFor, nowMs }) {
  const byCell = new Map();
  for (const [id, r] of Object.entries(requests || {})) {
    if (!r || r.shadow || r.status !== "open" || r.requestingLocation !== "hub3") continue;
    if (!isDivisionFootwear(products?.[r.productId])) continue;
    const k = `${r.productId}|${encodeSizeKey(r.size)}`;
    if (!byCell.has(k)) byCell.set(k, []);
    byCell.get(k).push({ id, r });
  }
  const changes = [], left = [];
  for (const [k, rows] of byCell) {
    const [pid, sizeKey] = k.split("|");
    // Nothing arms the size: no number to trim to, so the request stands.
    const target = targetFor(pid, rows[0].r.size);
    const movable = (x) => !lockedIds.has(x.id) && !movedIds.has(x.id) && requestUntouched(x.r, nowMs)
      && (x.r.createdFrom?.source || "central") === "central";
    const fixed = rows.filter((x) => !movable(x));
    const remaining = (r) => Math.max((Number(r.qty) || 0) - (Number(r.sentQty) || 0), 0);
    let room = target == null ? null : Math.max(target - Math.max(onHand(pid, sizeKey), 0) - fixed.reduce((n, x) => n + remaining(x.r), 0), 0);
    for (const x of rows.filter(movable).sort((a, b) => String(a.r.createdAt).localeCompare(String(b.r.createdAt)))) {
      const from = Number(x.r.qty) || 0;
      const to = room == null ? from : Math.min(from, room);      // never grows
      if (room != null) room -= to;
      if (to === from) left.push(x.id);
      else changes.push({ id: x.id, pid, sizeKey, size: x.r.size, from, to });
    }
  }
  return { changes, left };
}

module.exports = { planHub3Trim };
