// ─── WAIT FOR THE SLOWEST CELL, NOT FOR EVERY CELL IN TURN ───────────────────
// (S25-FASTSAVE, Junid 5 Dec 2026: "every action must feel instant".)
//
// Receiving 4 sizes, counting 6, sending a 3-line transfer: each size is its
// own stock cell and its own applyMovement (read the cell, write cell + ledger
// row atomically, retry on a version clash). Run one after another on a weak
// phone signal that is 1-1.5 s PER SIZE (live, 5 Dec). Different cells never
// touch each other, so they can be written at the same time: the wait becomes
// the slowest single write.
//
// NOTHING ABOUT THE STOCK CHANGES: the same function writes the same cell and
// the same ledger row with the same movement id. Two entries on the SAME cell
// (same key) still run one after the other, in order, so a cell never races
// itself. Results come back in the input order.
export const PER_CELL_CONCURRENCY = 4;

export async function runPerCell(items, keyOf, run, { concurrency = PER_CELL_CONCURRENCY } = {}) {
  const results = new Array(items.length);
  // One lane per key, in input order; lanes run `concurrency` at a time.
  const lanes = new Map();
  items.forEach((item, i) => {
    const k = String(keyOf(item));
    if (!lanes.has(k)) lanes.set(k, []);
    lanes.get(k).push(i);
  });
  const queue = [...lanes.values()];
  const worker = async () => {
    for (let lane = queue.shift(); lane; lane = queue.shift()) {
      for (const i of lane) {
        try { results[i] = await run(items[i], i); }
        catch (err) { results[i] = { ok: false, reason: "write_failed", error: String((err && err.message) || err) }; }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, queue.length)) }, worker));
  return results;
}
