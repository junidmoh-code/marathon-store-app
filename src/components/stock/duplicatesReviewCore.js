// ─── DUPLICATES REVIEW — pure helpers ────────────────────────────────────────
// [S127-DUPLICATES] The list on the Duplicates card is precomputed by the
// Mac-mini finder (/config/duplicates/ready). Everything here is pure: which
// groups to show, who to keep by default, what the confirm box says.

import { isMergedAway } from "../../utils/mergedProducts";
import { isDeactivated } from "../../utils/deactivation";
import { totalQty } from "./hubCleanupCore";

export const PAGE_SIZE = 10;

/** Groups object → array of { id, ...group }, with every group that can no longer
 *  be merged dropped (a pid missing from the catalogue, merged away, deactivated).
 *  Strongest first. Needs no extra read: `products` is the App catalogue. */
export function visibleGroups(groups, products) {
  const byId = new Map();
  for (const p of products || []) if (p && p.id) byId.set(p.id, p);
  const out = [];
  for (const [id, g] of Object.entries(groups || {})) {
    if (!g || typeof g !== "object") continue;
    const pids = Array.isArray(g.pids) ? g.pids : Object.values(g.pids || {});
    if (pids.length < 2) continue;
    const ok = pids.every((pid) => {
      const p = byId.get(pid);
      return p && !isMergedAway(p) && !isDeactivated(p);
    });
    if (!ok) continue;
    out.push({ ...g, id, pids });
  }
  out.sort((a, b) => (Number(b.strength) || 0) - (Number(a.strength) || 0) || (a.id < b.id ? -1 : 1));
  return out;
}

/** The highest-confidence pair of the group → { confidence, reason } or null. */
export function bestMatch(group) {
  let best = null;
  for (const m of Object.values(group?.pairs || {})) {
    if (m && (!best || (Number(m.confidence) || 0) > (Number(best.confidence) || 0))) best = m;
  }
  return best;
}

export function matchLine(group) {
  const m = bestMatch(group);
  if (!m) return "";
  const pct = Math.round((Number(m.confidence) || 0) * (Number(m.confidence) <= 1 ? 100 : 1));
  return `Opus: same product · ${pct}% sure${m.reason ? ` — ${m.reason}` : ""}`;
}

const styleCodeOf = (p) => (p && (p.styleCodeNormalised || p.styleCode)) || "";

/** Units a product holds across every location. stockOfPid = { [loc]: cells }. */
export function totalUnits(stockOfPid) {
  let n = 0;
  for (const cells of Object.values(stockOfPid || {})) n += Math.max(0, totalQty(cells || {}));
  return n;
}

// Older = smaller createdAt, else the first run of ≥10 digits in the pid.
function ageKey(p, pid) {
  const c = Number(p && (p.createdAt || p.created));
  if (c > 0) return c;
  const m = String(pid).match(/\d{10,}/);
  return m ? Number(m[0]) : Infinity;
}

/** Default keeper: has a style code → more stock → older. Returns a pid. */
export function defaultKeeper(group, stockByPid, products) {
  const byId = new Map((products || []).map((p) => [p.id, p]));
  const rows = (group.pids || []).map((pid) => {
    const p = byId.get(pid) || group.products?.[pid] || {};
    return { pid, code: styleCodeOf(byId.get(pid)) || (group.products?.[pid]?.code ? 1 : ""), units: totalUnits(stockByPid?.[pid]), age: ageKey(byId.get(pid) || p, pid) };
  });
  rows.sort((a, b) => (!!b.code - !!a.code) || (b.units - a.units) || (a.age - b.age));
  return rows[0]?.pid || null;
}

/** One plain-words line per non-keeper. */
export function whatWillHappen(group, keeperPid, nameOf) {
  const k = nameOf(keeperPid);
  return (group.pids || []).filter((p) => p !== keeperPid).map((p) => {
    const o = nameOf(p);
    return `Keep ${k}. ${o}'s stock moves into it at the same shops (nothing moves between shops). ${o} disappears from the catalogue; its barcodes and style codes will scan as ${k}.`;
  });
}

/** stockByPid { [pid]: { [loc]: cells } } → allStock { [loc]: { [pid]: cells } }. */
export function allStockFrom(stockByPid, pids) {
  const out = {};
  for (const pid of pids || Object.keys(stockByPid || {})) {
    for (const [loc, cells] of Object.entries(stockByPid?.[pid] || {})) {
      if (!cells) continue;
      (out[loc] = out[loc] || {})[pid] = cells;
    }
  }
  return out;
}

export function formatPrice(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "";
  return "R " + String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export function relativeTime(ms, now = Date.now()) {
  const t = Number(ms);
  if (!t) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 90) return "just now";
  const m = Math.round(s / 60);
  if (m < 90) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
