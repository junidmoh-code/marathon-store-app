// ─── A LIST THAT DOES NOT MOVE UNDER YOUR FINGER — the pure part ─────────────
// Junid (6 Dec 2026): "I keep tapping cards I did not mean to because the
// screen moves under my finger." The rules, for every list that changes while
// it is on screen:
//   • The order is FROZEN while the list is open (the idea of missingListCore's
//     createFrozenOrder / freezeOrder). A row keeps its place.
//   • A row that leaves the data (acted on here, or gone elsewhere) STAYS where
//     it is, greyed, until the list is merged or refreshed.
//   • A row never seen before is NOT put above anything: it waits behind the
//     "N new, tap to show" bar. The one exception is a row whose place is AFTER
//     every row still on the list (a "Load more" page, an oldest-first queue
//     growing at the end): it joins at the bottom at once, because nothing
//     above it moves.
//   • Tapping the bar merges: the greyed rows go, the waiting rows join at
//     their natural places, and the rows already shown keep their order.
// This file holds no React and no I/O: the state is a plain object the hook
// (useStableList.js) keeps in a ref.

/** A fresh frozen list. */
export function createStable() {
  return { order: [], last: new Map() };
}

const keysOf = (items, getKey) => {
  const keys = [];
  const by = new Map();
  for (const it of items || []) {
    const k = getKey(it);
    if (k == null || by.has(k)) continue;
    by.set(k, it);
    keys.push(k);
  }
  return { keys, by };
};

/**
 * Fold the latest data into the frozen order (mutates `st`; idempotent for the
 * same data). Returns { rows: [{ key, item, gone }], fresh: [key] } — `rows` in
 * the frozen order, `fresh` the keys waiting behind the bar (natural order).
 */
export function foldStable(st, items, getKey) {
  const { keys, by } = keysOf(items, getKey);
  if (st.order.length === 0) {
    // Nothing shown yet (first data, or a list that was empty): shown at once.
    st.order = keys.slice();
  } else {
    // Rows past every row still present join at the end straight away.
    const shown = new Set(st.order);
    const natural = new Map(keys.map((k, i) => [k, i]));
    let lastAt = -1;
    for (const k of st.order) if (natural.has(k)) lastAt = Math.max(lastAt, natural.get(k));
    for (let i = lastAt + 1; i < keys.length; i++) if (!shown.has(keys[i])) { st.order.push(keys[i]); shown.add(keys[i]); }
  }
  for (const k of keys) st.last.set(k, by.get(k));
  const inOrder = new Set(st.order);
  const rows = [];
  for (const k of st.order) {
    const live = by.has(k);
    const item = live ? by.get(k) : st.last.get(k);
    if (item === undefined) continue;
    rows.push({ key: k, item, gone: !live });
  }
  return { rows, fresh: keys.filter((k) => !inOrder.has(k)) };
}

/**
 * The order after a merge: the rows still present keep their frozen order; each
 * waiting row is put right after the nearest row that comes before it in the
 * data's own order (or first, when none does). Pure.
 */
export function mergeOrder(order, naturalKeys) {
  const present = new Set(naturalKeys);
  const out = order.filter((k) => present.has(k));
  const placed = new Set(out);
  naturalKeys.forEach((k, i) => {
    if (placed.has(k)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const idx = out.indexOf(naturalKeys[j]);
      if (idx !== -1) { at = idx + 1; break; }
    }
    out.splice(at, 0, k);
    placed.add(k);
  });
  return out;
}

/** Tap on the bar: greyed rows go, waiting rows join (mutates `st`). */
export function mergeStable(st, items, getKey) {
  const { keys } = keysOf(items, getKey);
  st.order = mergeOrder(st.order, keys);
  const keep = new Set(st.order);
  for (const k of [...st.last.keys()]) if (!keep.has(k)) st.last.delete(k);
}

/** Refresh: the data's own order, nothing greyed (mutates `st`). */
export function resetStable(st, items, getKey) {
  const { keys } = keysOf(items, getKey);
  st.order = keys;
  st.last = new Map();
}
