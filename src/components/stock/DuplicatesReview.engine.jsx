// ─── ENGINE of DuplicatesReview.jsx ───
// Moved out of DuplicatesReview.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useDuplicatesReviewEngine: the list of possible duplicates: its reads, keepers, not-the-same and what follows a merge
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocations } from "./useStock";
import { allLocationIds } from "./locations";
import { PAGE_SIZE, visibleGroups, defaultKeeper, allStockFrom } from "./duplicatesReviewCore";
import { loadReady, loadStats, loadStockForPid, clearStockCache, resolveGroup, loadMergedFlags } from "./duplicatesReviewStore";


export function useDuplicatesReviewEngine({ products = [] }) {/*@lift useDuplicatesReviewEngine*/
  const registry = useLocations();
  const locs = useMemo(() => allLocationIds(registry), [registry]);
  const [ready, setReady] = useState(undefined);   // undefined = loading, null = none/unreadable
  const [stats, setStats] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [gone, setGone] = useState(() => new Set());
  const [picked, setPicked] = useState({});
  const [stockByPid, setStockByPid] = useState({});
  const [loadedPids, setLoadedPids] = useState(() => new Set());   // read OK
  const [failedPids, setFailedPids] = useState(() => new Set());   // read failed — never "empty"
  const [merge, setMerge] = useState(null);   // { group, keeper, loser }
  const [mergedLocal, setMergedLocal] = useState(() => new Set());   // pids seen merged since the catalogue last updated
  const [zoom, setZoom] = useState(null);
  const [busy, setBusy] = useState({});
  const [errors, setErrors] = useState({});
  const requested = useRef(new Set());
  const locsKey = locs.join(",");
  const locsKeyRef = useRef(locsKey);
  locsKeyRef.current = locsKey;
  // Everything per-product about stock is keyed by pid AND the locations read, so a
  // registry that arrives with more locations re-reads instead of trusting a short read.
  const kOf = (pid) => `${pid}|${locsKey}`;
  const isLoaded = (pid) => loadedPids.has(kOf(pid));
  const isFailed = (pid) => failedPids.has(kOf(pid));

  useEffect(() => {
    clearStockCache();   // fresh stock each visit
    let off = false;
    loadReady().then((v) => { if (!off) setReady(v || null); })
      .catch((e) => { if (!off) { setReady(null); setLoadError(String(e?.message || e)); } });
    loadStats().then((v) => { if (!off) setStats(v || null); }).catch(() => {});
    return () => { off = true; };
  }, []);

  const productById = useMemo(() => new Map((products || []).map((p) => [p.id, p])), [products]);
  const groups = useMemo(() => visibleGroups(ready?.groups, products, mergedLocal).filter((g) => !gone.has(g.id)), [ready, products, gone, mergedLocal]);
  const shown = groups.slice(0, limit);

  // One narrow read of a product's stock. A FAILED read is recorded as failed —
  // never as loaded/empty. Resolves true on success.
  const readPid = useCallback((pid) => {
    const key = `${pid}|${locsKey}`;
    requested.current.add(key);
    return loadStockForPid(pid, locs)
      .then((st) => {
        if (locsKeyRef.current === locsKey) setStockByPid((m) => ({ ...m, [pid]: st }));
        setFailedPids((f) => { const n = new Set(f); n.delete(key); return n; });
        setLoadedPids((l) => new Set(l).add(key));
        return true;
      })
      .catch(() => {
        clearStockCache(pid);
        setFailedPids((f) => new Set(f).add(key));
        return false;
      });
  }, [locs, locsKey]);

  // Forget everything known about these pids (for every location set) so they are read afresh.
  const forgetPids = (pids) => {
    const mine = (k) => pids.some((p) => k.startsWith(`${p}|`));
    for (const pid of pids) clearStockCache(pid);
    for (const k of [...requested.current]) if (mine(k)) requested.current.delete(k);
    setStockByPid((m) => { const n = { ...m }; for (const p of pids) delete n[p]; return n; });
    setLoadedPids((l) => new Set([...l].filter((k) => !mine(k))));
    setFailedPids((f) => new Set([...f].filter((k) => !mine(k))));
  };
  const retryPid = (pid) => { forgetPids([pid]); readPid(pid); };

  // Lazy narrow stock reads for the groups on screen only.
  useEffect(() => {
    // [S127 review] wait for the locations registry: reading with no locations
    // would cache "no stock anywhere" for these products.
    if (!locs.length) return;
    for (const g of shown) for (const pid of g.pids) {
      if (!requested.current.has(`${pid}|${locsKey}`)) readPid(pid);
    }
  }, [shown, locs, locsKey, readPid]);

  const allStock = useMemo(() => allStockFrom(stockByPid), [stockByPid]);
  const keeperOf = (g) => (picked[g.id] && g.pids.includes(picked[g.id]) ? picked[g.id] : defaultKeeper(g, stockByPid, products));

  const hide = (id) => setGone((s) => new Set(s).add(id));
  const setBusyFor = (id, v) => setBusy((b) => ({ ...b, [id]: v }));
  const setErr = (id, v) => setErrors((e) => ({ ...e, [id]: v }));

  const call = useCallback(async (g, args, okMsg) => {
    setErr(g.id, ""); setBusyFor(g.id, true);
    try {
      const r = await resolveGroup({ groupId: g.id, ...args });
      if (r && r.ok === false && r.reason === "changed") {
        setErr(g.id, "This group changed — please look again");
        loadReady().then((v) => setReady(v || null)).catch(() => {});
        return false;
      }
      if (r && r.ok === false) { setErr(g.id, `${okMsg}: ${r.reason === "not-merged" ? "the products are not merged yet" : (r.reason || "refused")}`); return false; }
      return true;
    }
    catch (e) { setErr(g.id, `${okMsg}: ${String(e?.message || e)}`); return false; }
    finally { setBusyFor(g.id, false); }
  }, []);

  const notSame = async (g) => {
    hide(g.id);                       // optimistic
    const ok = await call(g, { action: "dismissed" }, "Could not save “not the same”");
    if (!ok) setGone((s) => { const n = new Set(s); n.delete(g.id); return n; });
  };
  const notThisOne = async (g, pid) => {
    const ok = await call(g, { action: "exclude", pid }, "Could not remove that product");
    if (ok) { // reload the ready list so the group reflects the change
      loadReady().then((v) => setReady(v || null)).catch(() => {});
    }
  };

  const groupReady = (g) => g.pids.every((p) => isLoaded(p) && !isFailed(p));
  const startMerge = (g) => {
    if (!groupReady(g)) return;   // never open the merge on a stock picture missing a product
    const keeper = keeperOf(g);
    setMerge({ group: g, keeper, loser: g.pids.find((p) => p !== keeper) });
  };
  // After ANY successful merge: close the overlay, re-read the group's stock, find out
  // what is merged now. A group that still shows ≥2 products stays on the list (tap
  // MERGE again — the keeper default recomputes); only when <2 remain is it resolved.
  const afterMerged = async () => {
    const g = merge.group;
    setMerge(null);
    forgetPids(g.pids);
    const flags = await loadMergedFlags(g.pids);
    const gone2 = new Set([...mergedLocal, ...flags]);
    setMergedLocal(gone2);
    const left = visibleGroups({ [g.id]: g }, products, gone2);
    if (left.length) { for (const pid of left[0].pids) readPid(pid); return; }
    hide(g.id);
    const ok = await call(g, { action: "merged" }, "Merged, but the list was not updated");
    if (!ok) setGone((x) => { const n = new Set(x); n.delete(g.id); return n; });   // un-hide
  };/*@end useDuplicatesReviewEngine*/
  return {
    registry, locs, ready, setReady, stats, setStats, loadError, setLoadError, limit, setLimit, gone, setGone, picked, setPicked, stockByPid,
    setStockByPid, loadedPids, setLoadedPids, failedPids, setFailedPids, merge, setMerge, mergedLocal, setMergedLocal, zoom, setZoom, busy, setBusy,
    errors, setErrors, requested, locsKey, locsKeyRef, kOf, isLoaded, isFailed, productById, groups, shown, readPid, forgetPids, retryPid, allStock,
    keeperOf, hide, setBusyFor, setErr, call, notSame, notThisOne, groupReady, startMerge, afterMerged,
  };
}
