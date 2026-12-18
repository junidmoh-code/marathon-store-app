// ─── Stale website holds release by themselves (S115-RESERVED, 18 Dec 2026) ───
// A website order that ends (cancelled / closed / fulfilled elsewhere) must stop
// reserving its units at the shelf. Hold rows are online_reservations/{pid}/{sizeKey}/{orderId}.
// Pure decisions only; the I/O is functions/onlineReservationRelease/index.cjs.
//
// NOT "packed": a packed order still holds the lines it resolves. A row with `out` units is left
// alone — those units are off the shelf and onlineReserveSweep gives them back.
const { cellKey } = require("./online-reserve.cjs");

const TERMINAL = ["cancelled", "closed", "fulfilled_elsewhere"];
const ORDER_ID_RE = /^[A-Za-z0-9_-]{1,120}$/;
const SAFE_KEY_RE = /^[A-Za-z0-9_-]{1,200}$/;

const isTerminalStatus = (s) => TERMINAL.includes(s);
const orderIdOk = (id) => typeof id === "string" && ORDER_ID_RE.test(id);

const linesOf = (order) => {
  const ls = order && order.lines;
  if (Array.isArray(ls)) return ls.filter((l) => l && typeof l === "object");
  if (ls && typeof ls === "object") return Object.values(ls).filter((l) => l && typeof l === "object");
  return [];
};

/** Distinct { pid, sizeKey } cells the order's lines name, in first-seen order. */
function cellsOfOrder(order) {
  const seen = new Set();
  const out = [];
  for (const l of linesOf(order)) {
    const pid = l.pid || l.productId;
    if (typeof pid !== "string" || !SAFE_KEY_RE.test(pid)) continue;
    const sizeKey = typeof l.sizeKey === "string" && l.sizeKey ? l.sizeKey : cellKey(l.size);
    if (!SAFE_KEY_RE.test(sizeKey)) continue;
    const k = `${pid}/${sizeKey}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ pid, sizeKey });
  }
  return out;
}

const outUnits = (row) => Number(row && row.out) || 0;

/** May this exact row be removed? Only an existing row with no `out` units. */
const rowRemovable = (row) => !!row && typeof row === "object" && !(outUnits(row) > 0);

/**
 * order: { status, lines }, rows: { "pid/sizeKey": row|null } (exact reads).
 * -> { remove: [{ pid, sizeKey, row }], keep: [{ pid, sizeKey, why }] }; nothing when not terminal.
 */
function planRelease(order, rows) {
  const plan = { remove: [], keep: [] };
  if (!order || !isTerminalStatus(order.status)) return plan;
  for (const { pid, sizeKey } of cellsOfOrder(order)) {
    const row = rows ? rows[`${pid}/${sizeKey}`] : null;
    if (!row) continue;
    if (rowRemovable(row)) plan.remove.push({ pid, sizeKey, row });
    else plan.keep.push({ pid, sizeKey, why: "out" });
  }
  return plan;
}

module.exports = { TERMINAL, ORDER_ID_RE, isTerminalStatus, orderIdOk, cellsOfOrder, rowRemovable, planRelease };
