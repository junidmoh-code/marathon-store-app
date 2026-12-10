// ─── ORDERS THE LOCAL COPY HAS NOT CAUGHT UP WITH YET (S46, 10 Dec 2026) ─────
//
// WHAT JUNID SAW (9 Dec 10:19, Warehouse, Hub 1). Incoming said "No orders in
// the last 3 days" with today's orders in the database, about 50 order numbers
// were missing from All, and Order Tracking's Recent Orders were refill lines
// R023/R024 from the evening before. Every one of those screens reads /orders
// from this device's offline mirror, and the mirror's copy is only as current
// as its last successful change-feed catch-up:
//
//   · a phone opened in the morning serves last night's copy until the
//     catch-up has re-read, ONE CHILD AT A TIME, every record written
//     overnight on every node (on 9 Dec: 960 orders, ~1,000 refill records,
//     ~700 stock cells);
//   · one slow child read abandons the whole page (changeFeed.js), the cursor
//     stays put and the next scheduled pass waits PASS_BACKOFF_MS (5 min);
//   · only after FEED_STALE_MS (15 min) does the screen stop being served from
//     the copy.
//
// The server side was checked and is complete: every order created on 9 and
// 10 Dec has its /mirror_changes record. The lag is all on the device.
//
// WHAT THIS DOES. Everything at or before the mirror's cursor is in the local
// copy; everything after it is not yet. So the order keys named by
// /mirror_changes records AFTER the cursor are read live, one child each, and
// laid over the copy until the mirror's own cursor passes them. Then they are
// dropped and the copy is the answer again.
//
//   · Steady state (mirror current): nothing runs at all. The reader starts
//     only while the mirror's last good feed read is older than
//     ACTIVE_IF_FEED_OLDER_MS (useOrdersGap.js), and stops once the mirror has
//     caught up with everything it was holding. (An always-on second stream
//     would cost what the mirror's own signal costs, ~925 KB a day a device —
//     11,345 records of ~82 bytes on 9 Dec — so it is not left running.)
//     Even while running, an order the mirror applies within GRACE_MS is
//     never read here.
//   · Behind (morning open, a stuck page, a benched feed): the orders named in
//     the gap are read once each (~1 KB an order) and are on screen in
//     seconds, whatever the mirror is doing.
//   · The gap is floored at MAX_GAP_MS: a device closed for days reads at most
//     the last day and a half of order changes here, and the mirror's own
//     catch-up does the rest.
//
// No whole-node read, no new index, no rule. Nothing is written.
//
// The core (createOrdersGap) is pure: the firebase stream, the child read, the
// cursor and the clock are injected, so it is tested without a database.

export const GRACE_MS = 2500;
export const MAX_GAP_MS = 36 * 60 * 60 * 1000;
export const READ_TIMEOUT_MS = 10 * 1000;
// The mirror's floor cadence is a pass a minute (bootstrap PASS_INTERVAL_MS),
// and a live signal runs one within a second of any write. A feed not read for
// longer than this is behind, and the reader starts.
export const ACTIVE_IF_FEED_OLDER_MS = 90 * 1000;

/**
 * @param {object} io
 *   subscribeChanges(afterKey, onRecord) → unsubscribe
 *       stream every /mirror_changes record with key > afterKey; onRecord(key, rec)
 *   readOrder(orderKey) → Promise<order | null>      one child, live
 *   getCursor() → Promise<string | null>             the mirror's committed feed cursor
 *   floorKey(nowMs) → string                         push key for nowMs - MAX_GAP_MS
 *   now() → ms, setTimeoutFn, clearTimeoutFn
 *   onChange()                                       rows changed
 */
export function createOrdersGap({
  subscribeChanges, readOrder, getCursor, floorKey,
  now = Date.now, setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout,
  graceMs = GRACE_MS, onChange = () => {},
}) {
  let cursor = null;
  let stopped = false;
  let unsub = null;
  let timer = null;
  let flushing = false;
  let again = false;
  const pending = new Map();   // orderKey → newest change key not yet read
  const rows = new Map();      // orderKey → { value, changeKey }
  let snapshot = new Map();

  const publish = () => { snapshot = new Map([...rows].map(([k, r]) => [k, r.value])); onChange(); };

  function dropCovered() {
    if (!cursor) return false;
    let changed = false;
    for (const [k, r] of rows) if (r.changeKey <= cursor) { rows.delete(k); changed = true; }
    for (const [k, ck] of pending) if (ck <= cursor) pending.delete(k);
    return changed;
  }

  async function refreshCursor() {
    try {
      const c = await getCursor();
      if (typeof c === "string" && c && (!cursor || c > cursor)) cursor = c;
    } catch { /* no cursor this time: keep the last one */ }
  }

  function schedule() {
    if (stopped || timer) return;
    timer = setTimeoutFn(() => { timer = null; flush(); }, graceMs);
  }

  async function flush() {
    if (stopped) return;
    if (flushing) { again = true; return; }
    flushing = true;
    try {
      await refreshCursor();
      let changed = dropCovered();
      const batch = [...pending];
      await Promise.all(batch.map(async ([k, ck]) => {
        let value;
        try { value = await readOrder(k); } catch { return; }   // left pending: the next record or flush retries it
        if (stopped) return;
        if (cursor && ck <= cursor) { if (pending.get(k) === ck) pending.delete(k); return; }
        rows.set(k, { value: value ?? null, changeKey: ck });
        if (pending.get(k) === ck) pending.delete(k);
        changed = true;
      }));
      if (changed && !stopped) publish();
    } finally {
      flushing = false;
      if (again || pending.size) { again = false; schedule(); }
    }
  }

  function onRecord(changeKey, rec) {
    if (stopped || !rec || rec.n !== "orders" || typeof rec.k !== "string" || !rec.k) return;
    if (cursor && changeKey <= cursor) return;
    const had = pending.get(rec.k);
    if (!had || changeKey > had) pending.set(rec.k, changeKey);
    schedule();
  }

  async function start() {
    await refreshCursor();
    if (stopped) return;
    const floor = floorKey(now());
    const after = cursor && cursor > floor ? cursor : floor;
    unsub = subscribeChanges(after, onRecord);
  }

  return {
    start,
    /** The mirror applied something: its cursor may have moved past rows held here. */
    async cursorMoved() {
      await refreshCursor();
      if (!stopped && dropCovered()) publish();
    },
    rows: () => snapshot,
    /** Holding or waiting on anything the copy does not have yet? */
    busy: () => rows.size > 0 || pending.size > 0,
    stop() {
      stopped = true;
      if (timer) clearTimeoutFn(timer);
      timer = null;
      try { if (unsub) unsub(); } catch { /* already gone */ }
      unsub = null;
      pending.clear(); rows.clear(); snapshot = new Map();
    },
  };
}

/**
 * The mirror's order rows with the gap's live rows laid over them. A live row
 * that read back null was deleted (or left this scope) upstream and is removed.
 * Returns the same object when there is nothing to lay over.
 */
export function applyOrdersGap(mirrorValue, gapRows) {
  if (!gapRows || gapRows.size === 0) return mirrorValue;
  const out = { ...(mirrorValue || {}) };
  for (const [k, v] of gapRows) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}
