// Which of the week's popular sneakers (functions/popularSneakers/core.cjs) to
// put on top of the assistant search. Only shoes this screen already offers:
// `pool` is the shop's own catalogue, and a shoe with nothing to sell is left
// out. While typing, only the popular ones whose name has every typed word —
// strict on purpose, so a loose fuzzy match never sits above the real one.

export const POPULAR_SHOWN = 10;

export function pickPopular({ items, pool, unavailableIds, query = "", limit = POPULAR_SHOWN }) {
  const list = Array.isArray(items) ? items : Object.values(items || {});
  if (!list.length) return [];
  const byId = new Map(pool.map((p) => [p.id, p]));
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  for (const item of list) {
    const p = item && byId.get(item.id);
    if (!p || unavailableIds?.has(p.id)) continue;
    const name = String(p.name || "").toLowerCase();
    if (!words.every((w) => name.includes(w))) continue;
    out.push(p);
    if (out.length >= limit) break;
  }
  return out;
}
