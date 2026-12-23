// ─── ENGINE of AttentionView.jsx ───
// Moved out of AttentionView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAttentionEngine: the Attention lists: reads, filters, rows and totals
// useAddToListEngine: filing one product into the Marketing or Display list
import { useEffect, useMemo, useRef, useState } from "react";
import { get, orderByChild, query, ref, startAt } from "firebase/database";
import { database } from "../../firebase";
import { useStockCells } from "./useStock";
import { buildAttentionIndex, selectAttentionRows, summarise, soldUnitsByProduct, receivedProductIds, defaultSortFor, VIEW_LOW, VIEW_OVER, VIEW_DEAD, DEFAULT_LOW_STEP, DEFAULT_OVER_STEP, DEFAULT_DEAD_MIN, DEAD_WINDOWS } from "./attentionCore";
import { listsHolding } from "./attentionLists";
import { useAttentionLists } from "./useAttentionLists";

/*@lift core1*/

const DAY_MS = 86400000;
const PAGE = 48;

const VIEWS = [
  { id: VIEW_LOW,  label: "Low Stock",  blurb: "Below reorder level" },
  { id: VIEW_OVER, label: "Overstock",  blurb: "Above target holding" },
  { id: VIEW_DEAD, label: "Dead Stock", blurb: "No sales in the period" },
];/*@end core1*/
/*@lift core2*/

// ── Movement ledger, windowed ────────────────────────────────────────────────
// One-shot, and only for the Not-moving view. A live subscription to the whole
// append-only ledger would be far more than a buying screen needs. The range
// query runs server-side on `ts` (the node carries .indexOn: "ts"), and `ts` is
// an ISO string — hence the ISO bound.
function useSoldWindow({ enabled, days, reloadToken }) {
  const [state, setState] = useState({ movements: null, sinceMs: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);

    const sinceMs = Date.now() - days * DAY_MS;
    get(query(ref(database, "stock_movements"), orderByChild("ts"), startAt(new Date(sinceMs).toISOString())))
      .then((snap) => {
        if (cancelled) return;
        setState({ movements: snap.val() || {}, sinceMs });
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn("Attention: movement read failed:", err);
        setError(err);
        setLoading(false);
      });

    return () => { cancelled = true; };
  }, [enabled, days, reloadToken]);

  // Filtered against the SAME cutoff the query used, so the sold set can never
  // include a movement from outside the window.
  const soldMap = useMemo(() => soldUnitsByProduct(state.movements, state.sinceMs), [state]);
  const arrivedSet = useMemo(() => receivedProductIds(state.movements, state.sinceMs), [state]);
  return { soldMap, arrivedSet, ready: state.movements !== null, loading, error };
}/*@end core2*/

export {
  DAY_MS, PAGE, VIEWS, useSoldWindow,
};

export function useAttentionEngine({ products, onExit }) {/*@lift useAttentionEngine*/
  const [view, setView] = useState(VIEW_LOW);
  const [lowStepId, setLowStepId] = useState(DEFAULT_LOW_STEP);
  const [overStepId, setOverStepId] = useState(DEFAULT_OVER_STEP);
  const [deadMinId, setDeadMinId] = useState(DEFAULT_DEAD_MIN);
  const [category, setCategory] = useState("all");
  const [sortId, setSortId] = useState(null);         // null = the view's own default
  const [search, setSearch] = useState("");
  const [days, setDays] = useState(DEAD_WINDOWS[0].days);
  const [hideJustArrived, setHideJustArrived] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [reloadToken, setReloadToken] = useState(0);
  const resultsRef = useRef(null);
  // Picking only. The lists themselves are REVIEWED in the Marketing
  // workspace — this screen just files products into them.
  const { lists, addToList, removeFromList } = useAttentionLists();

  const dead = view === VIEW_DEAD;
  const stockTree = useStockCells();
  const { soldMap, arrivedSet, ready: movementsReady, loading: movementsLoading, error: movementsError } =
    useSoldWindow({ enabled: dead, days, reloadToken });

  const productsById = useMemo(() => {
    const out = {};
    for (const p of products || []) if (p?.id) out[p.id] = p;
    return out;
  }, [products]);

  const index = useMemo(() => buildAttentionIndex(stockTree), [stockTree]);
  const stockReady = stockTree && Object.keys(stockTree).length > 0;
  const effectiveSort = sortId || defaultSortFor(view);

  const rows = useMemo(() => {
    if (!stockReady) return [];
    if (dead && !movementsReady) return [];
    return selectAttentionRows({
      index, productsById, view, lowStepId, overStepId, deadMinId,
      category, search, sortId: effectiveSort,
      soldMap, arrivedSet, hideJustArrived,
    });
  }, [stockReady, dead, movementsReady, index, productsById, view, lowStepId, overStepId,
      deadMinId, category, search, effectiveSort, soldMap, arrivedSet, hideJustArrived]);

  const stats = useMemo(() => summarise(rows), [rows]);

  // Changing a filter resets paging and scrolls the grid back into view. Without
  // the scroll, picking an option while deep in a long list left the viewport
  // parked past the new (shorter) results — the page HAD updated, but from where
  // the operator was sitting it looked like nothing had happened. `search` is
  // excluded deliberately: scrolling on every keystroke is hostile.
  useEffect(() => {
    setLimit(PAGE);
    resultsRef.current?.scrollIntoView({ block: "start" });
  }, [view, lowStepId, overStepId, deadMinId, category, sortId, days, hideJustArrived]);

  useEffect(() => { setLimit(PAGE); }, [search]);

  const busy = !stockReady || (dead && movementsLoading);
  const shown = rows.slice(0, limit);
  const activeView = VIEWS.find((v) => v.id === view);/*@end useAttentionEngine*/
  return {
    view, setView, lowStepId, setLowStepId, overStepId, setOverStepId, deadMinId, setDeadMinId, category, setCategory, sortId, setSortId, search,
    setSearch, days, setDays, hideJustArrived, setHideJustArrived, limit, setLimit, reloadToken, setReloadToken, resultsRef, lists, addToList,
    removeFromList, dead, stockTree, soldMap, arrivedSet, movementsReady, movementsLoading, movementsError, productsById, index, stockReady,
    effectiveSort, rows, stats, busy, shown, activeView,
  };
}

export function useAddToListEngine({ productId, lists, onAdd, onRemove }) {/*@lift useAddToListEngine*/
  const [rect, setRect] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const open = rect !== null;

  const holding = useMemo(() => listsHolding(lists, productId), [lists, productId]);
  const inAny = holding.size > 0;
  const close = () => { setRect(null); setError(null); };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === "Escape") close(); };
    const onScroll = () => close();
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [open]);

  // Every write is awaited and its failure surfaced. A pick that silently
  // failed to save is worse than one that never appeared to.
  const toggle = async (listId) => {
    setBusy(true); setError(null);
    try {
      if (holding.has(listId)) await onRemove(listId, productId);
      else await onAdd(listId, productId);
    } catch (err) {
      console.warn("Attention: list write failed:", err);
      setError(err?.message || "Could not save.");
    } finally { setBusy(false); }
  };/*@end useAddToListEngine*/
  return {
    rect, setRect, busy, setBusy, error, setError, open, holding, inAny, close, toggle,
  };
}
