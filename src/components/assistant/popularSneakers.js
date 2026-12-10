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
