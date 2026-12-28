// ─── NOTHING MOVES UNDER HIS FINGER (Junid, 6 Dec 2026) ─────────────────────
// "I keep tapping things I didn't mean to." The Black Friday card's rows now hold
// still between his own deliberate refreshes:
//   • the order of a tab is FROZEN while he is on it: a row the server moves
//     elsewhere, or a new row that would land above, is NOT drawn in — a small
//     "N new, tap to show" bar says so;
//   • rows that come in further down (the next page as he scrolls) join at the end,
//     below everything he can see;
//   • a row he approved / rejected / sent back stays exactly where it was, greyed
//     out with "Approved ✓" and Undo (settled), until he leaves the tab, taps
//     refresh or pulls to refresh;
//   • a row whose height would change (a new line appearing on it) keeps its old
//     look until then too — unless it is a row he acted on himself (a Generate,
//     a photo change): those show their new state at once.
// Pure: the screen keeps `fz` in a ref per tab and calls stableView every render.

/** The lines a row draws, as one string: two rows with the same shape have the same height. Pure. */
export function rowShape(r) {
  if (!r) return "";
  return [
    r.tab || "",
    r.uploadedAt ? 1 : 0,
    r.receive && Number(r.receive.at) > 0 ? 1 : 0,
    r.changedSinceApproval ? 1 : 0,
    r.failed && r.tab !== "approved" ? 1 : 0,
    r.postedN > 0 ? `n${Array.isArray(r.postedGroups) && r.postedGroups.length ? 1 : 0}` : r.posted ? "p" : "",
    r.sendingAt ? 1 : 0,
    r.repostQueued ? 1 : 0,
  ].join("|");
}

// The block a row is drawn in is decided when it is frozen: a row whose count crosses 30 does not jump to another
// block under him. THE PRICE IS NEVER HELD (Junid, 11 Dec 2026): a row that gets a price (or a new one) shows it at
// once, with Approve — "No price, set price first" never outlives the price being set.
const BLOCK_KEYS = ["big", "na"];
const PRICE_KEYS = ["price", "noPrice"];
const withPrice = (row, cur) => { const out = { ...row }; for (const k of PRICE_KEYS) if (k in cur) out[k] = cur[k]; else delete out[k]; return out; };
const keepBlock = (cur, was) => {
  if (!was) return cur;
  const out = { ...cur };
  for (const k of BLOCK_KEYS) if (k in was) out[k] = was[k]; else delete out[k];
  return out;
};

/** A fresh frozen order from the rows as they are now. Pure. */
export function freeze(rows, { cached = false } = {}) {
  return { order: (rows || []).map((r) => r.pid), snap: new Map((rows || []).map((r) => [r.pid, r])), cached };
}

/**
 * What the tab draws. fz: the frozen order (or null: frozen now from rows). rows: the tab's rows as the data
 * holds them now. settled: Map pid → { label, undo, row }. touched: Set of pids he acted on (their new state
 * shows at once).
 * paged: pids that came as a
 * further page of the list. They join at the end even when the card's own sorting puts them higher: held back as "new"
 * they left the list ending in nothing, with "98 new" on the bar (Junid, 27 Dec 2026).
 * → { rows: [row (+ _settled | _gone)], fresh: n new rows held back, changed: n rows held back, fz }
 */
export function stableView(fz, rows, { settled = null, touched = null, paged = null } = {}) {
  const cur = rows || [];
  if (!fz) fz = freeze(cur);
  const curBy = new Map(cur.map((r, i) => [r.pid, { r, i }]));
  const order = fz.order.slice();
  const snap = new Map(fz.snap);
  const inOrder = new Set(order);
  // A new row that the data puts BELOW every row on screen joins at the end (the next page, a row sorted last);
  // one that would land above is held back for the bar.
  let lastIdx = -1;
  for (const pid of order) { const c = curBy.get(pid); if (c && c.i > lastIdx) lastIdx = c.i; }
  let fresh = 0;
  for (let i = 0; i < cur.length; i++) {
    const r = cur[i];
    if (inOrder.has(r.pid)) continue;
    if (settled && settled.has(r.pid)) continue; // (a settled row is drawn where it was)
    if (i > lastIdx || order.length === 0 || (paged && paged.has(r.pid))) { order.push(r.pid); inOrder.add(r.pid); snap.set(r.pid, r); }
    else fresh++;
  }
  let changed = 0;
  const out = [];
  for (const pid of order) {
    const s = settled && settled.get(pid);
    const was = snap.get(pid);
    if (s) { out.push({ ...(s.row || was || { pid, name: pid }), _settled: s }); continue; }
    const c = curBy.get(pid);
    if (!c) {
      if (!was) continue;
      changed++;
      out.push({ ...was, _gone: true });
      continue;
    }
    if ((touched && touched.has(pid)) || rowShape(c.r) === rowShape(was)) {
      const row = keepBlock(c.r, was);
      snap.set(pid, row);
      out.push(row);
    } else {
      changed++;
      // NO FROZEN CARD (S38, Junid 7 Dec 2026 22:31): a held row keeps its old look, but never an old "a photo is
      // being made" — that one flag disables Approve, Generate, Find box and Upload box, and it does not change the
      // row's height. A row held from while its photo was being made would otherwise stay frozen until the bar.
      out.push(withPrice(was.generating === c.r.generating ? was : { ...was, generating: c.r.generating }, c.r));
    }
  }
  return { rows: out, fresh, changed, fz: { order, snap, cached: fz.cached } };
}

/** The bar's words, or null when nothing is held back. Pure. */
export function barText(fresh, changed) {
  if (fresh > 0 && changed > 0) return `${fresh} new · ${changed} updated, tap to show`;
  if (fresh > 0) return `${fresh} new, tap to show`;
  if (changed > 0) return `${changed} updated, tap to show`;
  return null;
}

/** The label a settled row shows, from where the tap sent it. Pure. */
export function settledLabel(row, rejected) {
  if (rejected) return "Rejected ✓";
  const t = row && row.tab;
  if (t === "approved") return row.repostQueued ? "Repost queued ✓" : "Approved ✓";
  if (t === "posted") return "Posted ✓";
  if (t === "review") return "Back to To review ✓";
  if (t === "newArrivals") return "Back to New Arrivals ✓";
  return "Done ✓";
}
