// The assistant grid's order (Junid, 10 Dec 2026): the week's most ordered
// sneakers (functions/popularSneakers/core.cjs) first, then the newest
// products, then the rest — same cards, no heading. A shoe this shop has none
// of never takes a top place. While searching, only popular shoes whose name
// has every typed word move up (strict, so a loose fuzzy match never sits
// above the real one) and everything else keeps the search's own order.

export const TOP_BLOCK = 20;

/** Ids of the popular products that go on top of `list`, most ordered first. */
export function popularTopIds({ items, list, isOut = () => false, query = "", limit = TOP_BLOCK }) {
  const ranked = Array.isArray(items) ? items : Object.values(items || {});
  if (!ranked.length) return [];
  const byId = new Map(list.map((p) => [p.id, p]));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const item of ranked) {
    const p = item && byId.get(item.id);
    if (!p) continue;
    const name = String(p.name || "").toLowerCase();
    if (!words.every((w) => name.includes(w)) || isOut(p)) continue;
    out.push(p.id);
    if (out.length >= limit) break;
  }
  return out;
}

/** When the product was made: createdAt, else the time inside a "p<ms>" id. */
export function addedAt(p) {
  return Number(p?.createdAt) || Number(/^p(\d{13})/.exec(p?.id || "")?.[1]) || 0;
}

/** `list` with `topIds` first; the others newest first when `newestNext`. */
export function popularFirst(list, topIds, { newestNext = false } = {}) {
  const byId = new Map(list.map((p) => [p.id, p]));
  const top = topIds.map((id) => byId.get(id)).filter(Boolean);
  const onTop = new Set(top.map((p) => p.id));
  const rest = list.filter((p) => !onTop.has(p.id));
  if (newestNext) rest.sort((a, b) => addedAt(b) - addedAt(a));
  return [...top, ...rest];
}

/**
 * A typed search puts the name the person typed first (Junid, 20 Dec 2026:
 * "Jordan 4 pink" sat below pink Jordan 1s because it was out at that shop and
 * "unavailable last" ran after the ranking). Stable three-way split of `list`:
 * the product named exactly what was typed, then every product whose name holds
 * ALL the typed words, then the rest — each group keeps the order it came in
 * (popular first, unavailable last). No query, or a product code (digits only):
 * the list is returned untouched.
 */
export function nameMatchesFirst(list, query) {
  const arr = Array.isArray(list) ? list : [];
  const q = String(query || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!q || /^\d{3,}$/.test(q) || arr.length < 2) return arr;
  const words = q.split(" ");
  const exact = [], allWords = [], rest = [];
  for (const p of arr) {
    const name = String(p?.name || "").toLowerCase().replace(/\s+/g, " ").trim();
    // Whole words, so "4" is the Jordan 4, not a 14 or a 2024; the last word may
    // still be half typed ("pin" for "pink").
    const tokens = name.split(/[^a-z0-9]+/).filter(Boolean);
    const holds = (w, last) => tokens.some((t) => (last ? t.startsWith(w) : t === w));
    if (name === q) exact.push(p);
    else if (words.every((w, i) => holds(w, i === words.length - 1))) allWords.push(p);
    else rest.push(p);
  }
  if (!exact.length && !allWords.length) return arr;
  return [...exact, ...allWords, ...rest];
}
