// The arithmetic of LongList (S145-REDESIGN). No React, no page: tested on its own.
// Heights are kept per row key, so a row keeps its height when the list around it changes.

/** sections: [{ label, items, open }]. sizes: Map(key → measured height). estimate: number or (item) => number.
 *  Everything is in list coordinates: 0 is the top of the list. */
export function layoutList(sections, keyOf, sizes, estimate = 60, headH = 44, gap = 0) {
  const keys = [], items = [], tops = [], heights = [], at = new Map(), secs = []; let y = 0;
  const guess = typeof estimate === "function" ? estimate : () => estimate;
  sections.forEach((s, n) => {
    if (n && gap) y += gap;
    const sec = { s, key: s.key ?? n, top: y, head: s.label != null ? headH : 0, first: keys.length, end: 0, bottom: 0 };
    y += sec.head;
    if (s.open !== false) for (const item of s.items || []) {
      let k = String(keyOf(item)); if (at.has(k)) { let i = 2; while (at.has(`${k}~${i}`)) i++; k = `${k}~${i}`; }   // two rows with one key still draw
      const h = sizes.get(k) ?? guess(item);
      at.set(k, keys.length); keys.push(k); items.push(item); tops.push(y); heights.push(h); y += h;
    }
    sec.end = keys.length; sec.bottom = y; secs.push(sec);
  });
  return { keys, items, tops, heights, at, secs, total: y };
}
/** The first row that ends below y (the number of rows when there is none). */
export function rowAt(m, y) {
  let lo = 0, hi = m.keys.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (m.tops[mid] + m.heights[mid] > y) hi = mid; else lo = mid + 1; }
  return lo;
}
/** Rows that touch from…to, as [first, end). */
export function visibleRange(m, from, to) {
  const a = rowAt(m, from); let lo = a, hi = m.keys.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (m.tops[mid] >= to) hi = mid; else lo = mid + 1; }
  return [a, lo];
}
/** What the person is looking at: the row at y, and how far its top is from the top of the glass (glass is in list coordinates). */
export function anchorAt(m, y, glass = y) { const i = rowAt(m, y); return i < m.keys.length ? { key: m.keys[i], offset: m.tops[i] - glass } : null; }
/** The same row in a changed list. If it left, the next one that is still there, else the one before. */
export function keepAnchor(m, was, anchor) {
  if (!anchor) return null; if (m.at.has(anchor.key)) return anchor;
  const i = was?.at.get(anchor.key); if (i == null) return null;
  for (let j = i + 1; j < was.keys.length; j++) if (m.at.has(was.keys[j])) return { key: was.keys[j], offset: anchor.offset };
  for (let j = i - 1; j >= 0; j--) if (m.at.has(was.keys[j])) return { key: was.keys[j], offset: anchor.offset - was.heights[j] };
  return null;
}
/** How far to scroll so that the anchor is where it was. */
export const drift = (m, anchor, glass) => (anchor && m.at.has(anchor.key) ? m.tops[m.at.get(anchor.key)] - anchor.offset - glass : 0);
