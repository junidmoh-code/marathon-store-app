// ─── TOTAL STOCK ON A BLACK FRIDAY ROW (Junid, 6 Dec 2026) ───────────────────
// "Total N" = every unit of the product across every location — Central, every hub, every shop — added up.
// No location names, no breakdown. Counted by the app's one rule for "our stock" (utils/onlinePool.js: every
// location except In Transit and the dead concrete-stockroom id; only the product's own sizes; a negative cell
// counts 0). A product record with no size list: every size cell it has.
// READS: per product, keyed — stock/{loc}/{pid} for each location and products/{pid}/sizes. Never a whole node
// (/locations is the ~10-row registry the server reads the same way).
import { onlineUnits, ONLINE_EXCLUDED_LOCATIONS } from "../../utils/onlinePool";

/** Units of one product across locations. byLoc: { loc: { sizeKey: cell } }; sizes: the record's own list. Pure. */
export function totalUnits(byLoc, sizes) {
  if (Array.isArray(sizes) && sizes.length) return onlineUnits(byLoc, sizes);
  let n = 0;
  for (const [loc, cells] of Object.entries(byLoc || {})) {
    if (ONLINE_EXCLUDED_LOCATIONS.includes(loc) || !cells || typeof cells !== "object") continue;
    for (const [key, cell] of Object.entries(cells)) {
      if (key.startsWith("_")) continue;
      const qty = cell !== null && typeof cell === "object" ? cell.qty : cell;
      n += Math.max(0, Number(qty) || 0);
    }
  }
  return n;
}

/** The row's stock line: "Total 12", "Total …" while it is read, "Total –" when it could not be read. Pure. */
export function totalText(v) {
  if (v === undefined) return "Total …";
  if (v === null || !Number.isFinite(Number(v))) return "Total –";
  return `Total ${Number(v)}`;
}

/**
 * A small store the rows on screen ask: fetch(pids) → Promise<{ pid: n | null }>. Asks are gathered for a moment
 * and sent together; an answer is kept ttlMs. subscribe(fn) is told when answers land.
 */
export function createTotalsStore(fetch, { ttlMs = 60_000, waitMs = 60, now = () => Date.now() } = {}) {
  const got = new Map(); // pid → { v, at }
  const asked = new Set();
  const subs = new Set();
  let timer = null;
  const flush = async () => {
    timer = null;
    const pids = [...asked];
    asked.clear();
    if (!pids.length) return;
    let res = {};
    try { res = (await fetch(pids)) || {}; } catch { res = {}; }
    const at = now();
    for (const pid of pids) got.set(pid, { v: Object.prototype.hasOwnProperty.call(res, pid) ? res[pid] : null, at });
    for (const fn of subs) fn();
  };
  return {
    /** The total (undefined = not read yet), asking for it when it is missing or old. */
    get(pid) {
      const h = got.get(pid);
      if (!h || now() - h.at > ttlMs) {
        if (!asked.has(pid)) { asked.add(pid); if (!timer) timer = setTimeout(flush, waitMs); }
      }
      return h ? h.v : undefined;
    },
    /** Forget every answer (a refresh): the rows ask again; the old number stays on screen until then. */
    stale() { for (const h of got.values()) h.at = -Infinity; for (const fn of subs) fn(); },
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
  };
}
