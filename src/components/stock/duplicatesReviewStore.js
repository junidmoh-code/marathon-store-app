// ─── DUPLICATES REVIEW — reads and the one callable ──────────────────────────
// [S127-DUPLICATES] ONE get() of /config/duplicates/ready, a tiny get() of
// /config/duplicates/stats, and NARROW stock reads /stock/{loc}/{pid} for the
// products on screen only. Never a whole /stock/{loc}.

import { ref, child, get } from "firebase/database";
import { httpsCallable } from "../../utils/callable.js";
import { database, functions } from "../../firebase";

const one = async (path) => (await get(child(ref(database), path))).val();

export const loadReady = () => one("config/duplicates/ready");
export const loadStats = () => one("config/duplicates/stats");

const stockCache = new Map();   // pid → Promise<{ [loc]: cells }>
export function loadStockForPid(pid, locs) {
  const key = `${pid}|${locs.join(",")}`;
  if (!stockCache.has(key)) {
    const p = Promise.all(locs.map(async (loc) => [loc, await one(`stock/${loc}/${pid}`)]))
      .then((pairs) => Object.fromEntries(pairs.filter(([, v]) => v)))
      .catch((e) => { stockCache.delete(key); throw e; });
    stockCache.set(key, p);
  }
  return stockCache.get(key);
}
export const clearStockCache = (pid) => { for (const k of [...stockCache.keys()]) if (!pid || k.startsWith(`${pid}|`)) stockCache.delete(k); };

const resolveFn = httpsCallable(functions, "duplicatesResolve");
export async function resolveGroup({ groupId, action, pid }) {
  const res = await resolveFn(pid ? { groupId, action, pid } : { groupId, action });
  return res.data;
}

/** Which of these products now carry mergedInto — narrow field reads, one per pid.
 *  A failed read counts as "not merged" (the group simply stays on the list). */
export async function loadMergedFlags(pids) {
  const out = new Set();
  await Promise.all((pids || []).map(async (pid) => {
    try { if (await one(`products/${pid}/mergedInto`)) out.add(pid); } catch { /* keep */ }
  }));
  return out;
}
