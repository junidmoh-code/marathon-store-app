// ─── ONE SHARED EXCLUSION LIST: Hub 3 pulls vs the Pine designer move ────────
// (Junid, 6 Dec 2026 16:06.) Two legs move sneakers in opposite directions:
//   • S30 Hub 3 pull (lib/hub3-pull.cjs): Hub 3 → Hub 1 / Hub 2, raised by the
//     hourly scan (steps 1–3 and the zero-size rule);
//   • S34 Pine designer move (lib/pine-designer.cjs): old, non-selling designer
//     shoes Hub 1 / Hub 2 → Hub 3, raised by scripts/pine-designer-raise.mjs.
// Without a wall between them one product could bounce: the Pine move sends a
// size to Hub 3, the zero-size rule sees the hub now has none and pulls it
// straight back, undoing Junid's Pine plan (and the reverse).
//
// This module is the ONE list both legs read (pure; derived from the rows and
// the ledger the callers already hold, so it can never drift from them):
//   pineTouched  products the Pine move has moved, or has an open row for →
//                no Hub 3 pull rule may ask for them, and any open Hub 3 pull
//                row for them is withdrawn;
//   hub3Pulled   products a Hub 3 pull has moved to a hub → the Pine move (or
//                any other automatic leg into Hub 3) never sends them back.
// A product in both (moved both ways before this wall existed) stays in both:
// neither leg touches it again — a person decides.

"use strict";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const PINE_VIA = "pine_designer";
const HUB3_VIA = "hub3_pull";
const viaOf = (r) => (isObj(r) && isObj(r.createdFrom) ? r.createdFrom.via : null);
// Units left the sender, whatever the row's status now (a partial send later
// cancelled still moved stock) — the ledger window can roll off, the row stays.
const moved = (r) => num(r.sentQty) > 0 || num(r.fulfilledQty) > 0 || !!r.movementId;

/**
 * refillRequests: { id: row } (the scan reads the whole node; the raise script
 * reads it too). movements: optional ledger rows — a send whose row was never
 * closed still counts (its movement id is pd_{rowId} / h3p_{rowId}).
 * → { pineTouched: Map(pid → why), hub3Pulled: Map(pid → why) }
 */
function hub3PineGuard({ refillRequests = {}, movements = [] } = {}) {
  const pineTouched = new Map();
  const hub3Pulled = new Map();
  const rowPid = new Map();
  for (const [id, r] of Object.entries(refillRequests || {})) {
    if (!isObj(r) || r.shadow || !r.productId) continue;
    const via = viaOf(r);
    if (via === PINE_VIA) {
      rowPid.set(`pd_${id}`, [PINE_VIA, r.productId]);
      if (r.status === "open") { if (!pineTouched.has(r.productId)) pineTouched.set(r.productId, "pine_open"); }
      else if (moved(r)) pineTouched.set(r.productId, "pine_moved");
    } else if (via === HUB3_VIA) {
      rowPid.set(`h3p_${id}`, [HUB3_VIA, r.productId]);
      if (moved(r)) hub3Pulled.set(r.productId, "hub3_pulled");
    }
  }
  for (const m of movements || []) {
    const id = m && (m.movementId || m.id);
    const hit = id ? rowPid.get(String(id)) : null;
    if (!hit) continue;
    if (hit[0] === PINE_VIA) pineTouched.set(hit[1], "pine_moved");
    else hub3Pulled.set(hit[1], "hub3_pulled");
  }
  return { pineTouched, hub3Pulled };
}

module.exports = { hub3PineGuard };
