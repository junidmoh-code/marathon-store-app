// ─── Which Central → Hub 2 bag fulfil may be reversed (Junid, 30 Nov 2026) ────
// Pure; used by scripts/reverse-unsolved-hub2-bags.mjs. A line is reversed only
// when the bag was NEVER placed at Hub 2 before the refill and nothing has
// touched Hub 2's cell since: the Hub 2 node holds exactly one cell, its last
// write is this refill's movement and its v is 0 (applyMovement creates a cell
// at v 0 and bumps v on every later write, so a Solve seed underneath would
// read 1), it still holds exactly what the refill put there, and Hub 2 has no
// /stock_targets row and no seat for the product.
// `policyCategoryKey` and `stockCellKey` are handed in (the engine's and the
// server writer's own), so this file imports nothing.
export function judgeReversalLine({ rr, movement, hub2Node, hub2Target, hub2Seat, product, policyCategoryKey, stockCellKey }) {
  if (!rr || rr.status !== "fulfilled") return { ok: false, why: "not fulfilled" };
  if (rr.reversal) return { ok: false, why: "already reversed", done: true };
  if (rr.requestingLocation !== "hub2" || (rr.createdFrom?.source || rr.source) !== "central" || rr.createdFrom?.engine !== true) return { ok: false, why: "not a scan-raised Hub 2 ← Central request" };
  if (policyCategoryKey(product) !== "bags") return { ok: false, why: "not a bag" };
  const mvId = rr.fulfilledBy?.movementId;
  if (!mvId || !movement) return { ok: false, why: "no fulfil movement on record" };
  if (movement.type !== "transfer_out" || movement.from !== "central" || movement.to !== "hub2") return { ok: false, why: `fulfil went ${movement.from}→${movement.to}, not Central→Hub 2` };
  const qty = Number(movement.qty);
  if (!(qty > 0)) return { ok: false, why: "fulfil moved nothing" };
  if (hub2Target) return { ok: false, why: "Hub 2 has a /stock_targets row for it — placed by hand" };
  if (hub2Seat) return { ok: false, why: "Hub 2 has a seat for it" };
  const cells = Object.entries(hub2Node || {}).filter(([, c]) => c && typeof c === "object");
  const key = stockCellKey(movement.size);
  if (cells.length !== 1 || cells[0][0] !== key) return { ok: false, why: `Hub 2 holds ${cells.length} cell(s) for it — placed before or since` };
  const c = cells[0][1];
  if (c.mv !== mvId) return { ok: false, why: `Hub 2's cell changed after the refill (now ${c.mv}) — a sale, move or count; left as it is` };
  if (c.v !== 0) return { ok: false, why: `Hub 2 held this bag before the refill (its cell has ${c.v} earlier write${c.v === 1 ? "" : "s"}, e.g. a Solve seed) — a genuine refill, kept` };
  if (c.qty !== qty) return { ok: false, why: `Hub 2 holds ${c.qty}, the refill put ${qty} — reversal would not return it exactly` };
  return { ok: true, qty, mvId, key, centralBefore: movement.before?.central ?? null };
}
