// ─── ENGINE: suggested categories to approve or reject, and undo ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useMemo } from "react";
import { ref, update } from "firebase/database";
import { database } from "../firebase";
import { reviewCategoriesFilter } from "../components/admin/adminSearch";
import { CATEGORY_TREE, UNCATEGORIZED, UNCATEGORIZED_TOP, topCategory } from "../utils/productCategory";

export function useCategoryReviewEngine({ products = [] }) {/*@lift useCategoryReviewEngine*/
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(() => new Set()); // selected product ids
  const [bulkSub, setBulkSub] = useState("");       // chosen target subcategory for the bulk assign
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingId, setSavingId] = useState(null);   // per-row single assign
  const [undo, setUndo] = useState(null);           // { items:[{id,prevSub,prevCat}], sub } — last action, reversible
  const [baseline, setBaseline] = useState(null);   // initial backlog size for the progress bar

  const SELECT_CAP = 2000; // safety cap on select-all (backlog is a few hundred; never mass-select the whole catalog)

  const subToTop = useMemo(() => {
    const m = {};
    for (const [top, subs] of Object.entries(CATEGORY_TREE)) for (const s of subs) m[s] = top;
    return m;
  }, []);

  // Full backlog (unfiltered) — drives progress + the confirm counts. Catches
  // both the "Clothing — Uncategorized" subcategory AND products with no real
  // top-level category at all, so a category-less product can actually be sorted
  // here rather than silently never appearing.
  const allUncat = useMemo(
    () => (products || []).filter(p => p && p.id && (p.subcategory === UNCATEGORIZED || topCategory(p) === UNCATEGORIZED_TOP)),
    [products]);
  const remaining = allUncat.length;

  // Capture the starting backlog once (first time data is present) so the progress
  // denominator stays stable as the list empties. Bump it up if the backlog ever
  // grows past the baseline (new imports) so "organised" can't go negative.
  useEffect(() => {
    // Re-baseline to null once the backlog fully clears, so a later import starts
    // a fresh "organised N of M" rather than inheriting the previous run's total.
    setBaseline(b => (remaining > 0 ? (b == null ? remaining : Math.max(b, remaining)) : null));
  }, [remaining]);

  // Prune ids that have left the backlog (e.g. sorted by another admin via live
  // RTDB) so sel only ever holds in-backlog products — keeps every selection
  // indicator (toolbar visibility, Clear count) consistent with what will be
  // assigned. Returns the same Set when nothing changed to avoid a render loop.
  useEffect(() => {
    const valid = new Set(allUncat.map(p => p.id));
    setSel(s => {
      let changed = false; const n = new Set();
      for (const id of s) { if (valid.has(id)) n.add(id); else changed = true; }
      return changed ? n : s;
    });
  }, [allUncat]);
  const organised = baseline == null ? 0 : Math.max(0, baseline - remaining);
  const pct = baseline ? Math.round((organised / baseline) * 100) : 0;

  // Search-filtered, name-sorted view.
  const list = useMemo(() => {
    return reviewCategoriesFilter(allUncat, q);
  }, [allUncat, q]);

  // Count of products currently sitting in a given subcategory (for before/after).
  const subCount = (sub) => (products || []).filter(p => p && p.subcategory === sub).length;

  const toggle = (id) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAllMatching = () => setSel(s => {
    const n = new Set(s);
    for (const p of list) { if (n.size >= SELECT_CAP) break; n.add(p.id); }
    return n;
  });
  const clearSel = () => setSel(new Set());
  // Derive from the FULL backlog (not the search-filtered list) so the selection —
  // and what actually gets written — never diverges from the toolbar count when
  // the search box is changed after selecting. Products that leave the backlog
  // (already sorted elsewhere) simply drop out, which is correct.
  const selectedList = useMemo(() => allUncat.filter(p => sel.has(p.id)), [allUncat, sel]);

  // If a live update empties the selection while the confirm dialog is open, close
  // it — there is nothing left to assign. (Declared AFTER selectedList to avoid a
  // temporal-dead-zone reference.)
  useEffect(() => {
    if (confirmOpen && selectedList.length === 0) setConfirmOpen(false);
  }, [confirmOpen, selectedList.length]);

  // Write subcategory + category for a set of products in ONE multi-path update,
  // recording prior values so the action can be undone.
  const applyAssign = async (items, sub) => {
    const top = subToTop[sub];
    if (!items.length || !sub || sub === UNCATEGORIZED || !top) return;
    const updates = {};
    const undoItems = [];
    for (const p of items) {
      updates[`products/${p.id}/subcategory`] = sub;
      updates[`products/${p.id}/category`] = top;
      undoItems.push({ id: p.id, prevSub: p.subcategory ?? null, prevCat: p.category ?? null });
    }
    setBusy(true);
    try {
      await update(ref(database), updates);
      setUndo({ items: undoItems, sub });
      // Deselect only what we just assigned — so a per-row quick assign doesn't
      // wipe an in-progress multi-selection (bulk assigns everything selected, so
      // this empties the set for that path anyway).
      setSel(s => { const n = new Set(s); for (const it of undoItems) n.delete(it.id); return n; });
      setConfirmOpen(false);
    } catch (e) { alert("Save failed: " + (e?.message || e)); }
    finally { setBusy(false); }
  };

  // Per-row single assign (instant, still reversible via undo).
  const assignOne = async (p, sub) => {
    if (!sub) return;
    setSavingId(p.id);
    try { await applyAssign([p], sub); }
    finally { setSavingId(null); }
  };

  const doUndo = async () => {
    if (!undo) return;
    const updates = {};
    for (const it of undo.items) {
      updates[`products/${it.id}/subcategory`] = it.prevSub;
      updates[`products/${it.id}/category`] = it.prevCat;
    }
    setBusy(true);
    try { await update(ref(database), updates); setUndo(null); }
    catch (e) { alert("Undo failed: " + (e?.message || e)); }
    finally { setBusy(false); }
  };/*@end useCategoryReviewEngine*/
  return {
    q, setQ, sel, setSel, bulkSub, setBulkSub, confirmOpen, setConfirmOpen, busy, setBusy, savingId, setSavingId, undo, setUndo, baseline, setBaseline,
    SELECT_CAP, subToTop, allUncat, remaining, organised, pct, list, subCount, toggle, selectAllMatching, clearSel, selectedList, applyAssign, assignOne,
    doUndo,
  };
}
