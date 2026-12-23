// ─── ENGINE of AssignCategoriesTab.jsx ───
// Moved out of AssignCategoriesTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useAssignCategoriesEngine: the new-category backlog: assign, stamp sneakers, undo
import { useCallback, useEffect, useMemo, useState } from "react";
import { ref, update } from "firebase/database";
import { database } from "../../firebase.js";
import { assignCategoriesFilter } from "./adminSearch";
import { groupedCategories, allCategories, labelForKey, isAssignable, needsAssignment, isLegacySneaker, isAssigned } from "../../utils/productTaxonomy.js";

/*@lift core1*/

// Safety cap on "select all matching" — the largest legacy bucket is ~390, so
// this is a runaway guard, not a workflow limit.
const SELECT_CAP = 2000;
// RTDB multi-path updates are chunked: one 1,166-key write is a single 400-ish KB
// payload that either lands or doesn't. Chunks keep each write small and let a
// partial failure be reported honestly.
const WRITE_CHUNK = 250;
// Rows rendered at once. The queue is ~2,600 today; everything above this waits
// behind "Show more" rather than being built into the DOM up front.
const PAGE_SIZE = 40;
// Search debounce. Filtering re-renders the visible page, so it must not run on
// every keystroke while a thumb is mid-word.
const SEARCH_DEBOUNCE_MS = 220;

const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};/*@end core1*/

export {
  SELECT_CAP, WRITE_CHUNK, PAGE_SIZE, SEARCH_DEBOUNCE_MS, chunk,
};

export function useAssignCategoriesEngine({ products = [], registry }) {/*@lift useAssignCategoriesEngine*/
  const [q, setQ] = useState("");
  // What the input shows (`q`) is separate from what filters (`qDebounced`), so
  // typing stays instant while the list recomputes at most every 220ms.
  const [qDebounced, setQDebounced] = useState("");
  const [legacyFilter, setLegacyFilter] = useState("");   // legacy top-level or "sub:<leaf>"
  const [brandFilter, setBrandFilter] = useState("");
  const [sel, setSel] = useState(() => new Set());
  const [bulkKey, setBulkKey] = useState("");
  const [confirm, setConfirm] = useState(null);           // { kind:"bulk"|"sneakers", items, key }
  const [busy, setBusy] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [undo, setUndo] = useState(null);                 // { items:[{id, prev}] }
  const [baseline, setBaseline] = useState(null);
  const [msg, setMsg] = useState("");
  // Photo viewer. A 52px thumbnail is not enough to tell a hoodie from a
  // sweater or a slide from a loafer, which is exactly the call this page asks
  // you to make — so the photo opens full-size, with the picker alongside it so
  // the decision can be made and applied without closing and hunting for the row
  // again.
  const [photoView, setPhotoView] = useState(null);       // the product being viewed
  // How many rows are currently built into the DOM (see PAGE_SIZE).
  const [shown, setShown] = useState(PAGE_SIZE);
  // The row whose category picker is open. One picker exists at a time — that is
  // the whole reason 80,000 <option> nodes are gone.
  const [pickFor, setPickFor] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [q]);

  const cats = useMemo(() => allCategories(registry), [registry]);
  const groups = useMemo(() => groupedCategories(registry), [registry]);

  // ── The backlog (unfiltered) — drives the remaining count and the progress bar.
  const queue = useMemo(() => (products || []).filter(needsAssignment), [products]);
  const remaining = queue.length;

  // Legacy sneakers still lacking a stamped key — what the Auto-assign button writes.
  const unstampedSneakers = useMemo(
    () => (products || []).filter((p) => p && p.id && isLegacySneaker(p) && !isAssigned(p)),
    [products]);

  // Stable progress denominator: capture the starting backlog, re-baseline once
  // it fully clears so a later import starts a fresh count rather than inheriting.
  useEffect(() => {
    setBaseline((b) => (remaining > 0 ? (b == null ? remaining : Math.max(b, remaining)) : null));
  }, [remaining]);
  const done = baseline == null ? 0 : Math.max(0, baseline - remaining);
  const pct = baseline ? Math.round((done / baseline) * 100) : 0;

  // ── Filter options, derived from the backlog itself so they never offer a
  //    filter that would return nothing.
  const legacyOptions = useMemo(() => {
    const tops = new Map();     // top → Map(sub → count)
    for (const p of queue) {
      const top = p.category || "— no category —";
      const sub = p.subcategory || "— no subcategory —";
      if (!tops.has(top)) tops.set(top, new Map());
      const m = tops.get(top);
      m.set(sub, (m.get(sub) || 0) + 1);
    }
    return [...tops.entries()]
      .map(([top, subs]) => ({
        top,
        count: [...subs.values()].reduce((a, b) => a + b, 0),
        subs: [...subs.entries()].sort((a, b) => b[1] - a[1]),
      }))
      .sort((a, b) => b.count - a.count);
  }, [queue]);

  const brandOptions = useMemo(() => {
    const m = new Map();
    for (const p of queue) if (p.brand) m.set(p.brand, (m.get(p.brand) || 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [queue]);

  // ── The visible, filtered list.
  const list = useMemo(() => {
    return assignCategoriesFilter(queue, { query: qDebounced, brandFilter, legacyFilter });
  }, [queue, qDebounced, legacyFilter, brandFilter]);

  // The rows actually rendered. Everything past this waits behind "Show more".
  const visible = useMemo(() => list.slice(0, shown), [list, shown]);
  // A new filter/search means a new list — start it from the top again, or the
  // user would land mid-way through a page count that no longer means anything.
  useEffect(() => { setShown(PAGE_SIZE); }, [qDebounced, legacyFilter, brandFilter]);

  // Prune selections that have left the backlog (assigned on another device) so
  // the toolbar count can never promise more than the write will touch.
  useEffect(() => {
    const valid = new Set(queue.map((p) => p.id));
    setSel((s) => {
      let changed = false;
      const n = new Set();
      for (const id of s) { if (valid.has(id)) n.add(id); else changed = true; }
      return changed ? n : s;
    });
  }, [queue]);

  const selectedList = useMemo(() => queue.filter((p) => sel.has(p.id)), [queue, sel]);

  // Esc closes the photo viewer, and the confirm dialog when no photo is open.
  useEffect(() => {
    if (!photoView && !confirm && !pickFor) return;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (pickFor) setPickFor(null);
      else if (photoView) setPhotoView(null);
      else if (!busy) setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [photoView, confirm, pickFor, busy]);

  // Keep the open photo in sync with live data, and drop it once the product
  // leaves the queue — otherwise assigning it on another device would leave a
  // stale card open offering to assign something already done.
  useEffect(() => {
    if (!photoView) return;
    const fresh = queue.find((p) => p.id === photoView.id);
    if (!fresh) setPhotoView(null);
    else if (fresh !== photoView) setPhotoView(fresh);
  }, [queue, photoView]);

  useEffect(() => {
    if (confirm?.kind === "bulk" && selectedList.length === 0) setConfirm(null);
  }, [confirm, selectedList.length]);

  // Same rule the photo viewer follows: if the product was assigned on another
  // device while its picker was open, close it rather than offer a dead choice.
  useEffect(() => {
    if (pickFor && !queue.some((p) => p.id === pickFor.id)) setPickFor(null);
  }, [queue, pickFor]);

  // Stable identities — a memoised row that receives a fresh function on every
  // parent render is not memoised at all.
  const toggle = useCallback((id) => {
    setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }, []);
  const selectAllMatching = () => setSel((s) => {
    const n = new Set(s);
    for (const p of list) { if (n.size >= SELECT_CAP) break; n.add(p.id); }
    return n;
  });

  // ── THE WRITE. categoryKey only, chunked, with the prior value recorded.
  //
  // LAST-WRITE-WINS IS NOT ACCEPTABLE HERE. A batch can be confirmed over a
  // thousand rows and pressed seconds later, while a second admin is working the
  // same queue. So the batch is re-filtered against the CURRENT live data at
  // write time (`stillUnassigned`), not against the snapshot taken when the
  // dialog opened: a product someone else categorised in the meantime is skipped
  // rather than silently overwritten. The count reported back is what was
  // actually written, and any skips are stated.
  const applyAssign = async (items, key, label) => {
    if (!items.length || !key || !isAssignable(registry, key)) {
      setMsg("That category is no longer available — pick another.");
      setConfirm(null);
      return;
    }
    // Re-read from the live products list, not the captured items. Anything
    // assigned since the dialog opened is another admin's decision — skip it.
    const live = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const writable = items.map((p) => live.get(p.id)).filter((p) => p && !isAssigned(p));
    const skipped = items.length - writable.length;

    if (!writable.length) {
      setConfirm(null);
      setSel(new Set());
      setMsg(`Nothing to write — all ${items.length} were categorised by someone else first.`);
      return;
    }

    setBusy(true);
    setMsg("");
    const undoItems = writable.map((p) => ({ id: p.id, prev: p.categoryKey ?? null, wrote: key }));
    let written = 0;
    try {
      for (const part of chunk(writable, WRITE_CHUNK)) {
        const updates = {};
        for (const p of part) updates[`products/${p.id}/categoryKey`] = key;
        await update(ref(database), updates);
        written += part.length;
      }
      setUndo({ items: undoItems.slice(0, written) });
      setSel((s) => { const n = new Set(s); for (const it of undoItems) n.delete(it.id); return n; });
      setConfirm(null);
      setMsg(`Assigned ${written} product${written === 1 ? "" : "s"} to ${label || labelForKey(registry, key)}.`
        + (skipped ? ` ${skipped} skipped — already categorised by someone else.` : ""));
    } catch (e) {
      // Chunked writes mean a mid-run failure leaves earlier chunks applied —
      // say so plainly rather than implying the whole batch rolled back.
      setUndo(written ? { items: undoItems.slice(0, written) } : null);
      setMsg(`Save failed after ${written} of ${writable.length}: ${e?.message || e}.`
        + (written ? ` The ${written} already written can be undone.` : ""));
    } finally {
      setBusy(false);
    }
  };

  const assignOne = async (p, key) => {
    setSavingId(p.id);
    try { await applyAssign([p], key); }
    finally { setSavingId(null); }
  };

  // Undo reverts ONLY the rows that still hold exactly what this action wrote.
  // If someone re-categorised a product afterwards, undoing here would quietly
  // destroy THEIR decision — so those rows are left alone and reported.
  const doUndo = async () => {
    if (!undo) return;
    const live = new Map((products || []).filter((p) => p && p.id).map((p) => [p.id, p]));
    const revertable = undo.items.filter((it) => {
      const p = live.get(it.id);
      return p && (p.categoryKey ?? null) === it.wrote;
    });
    const held = undo.items.length - revertable.length;

    if (!revertable.length) {
      setUndo(null);
      setMsg(`Nothing to undo — all ${undo.items.length} have been changed again since.`);
      return;
    }

    setBusy(true);
    try {
      for (const part of chunk(revertable, WRITE_CHUNK)) {
        const updates = {};
        // `null` DELETES the key, correctly restoring "never assigned" rather
        // than storing a literal null.
        for (const it of part) updates[`products/${it.id}/categoryKey`] = it.prev;
        await update(ref(database), updates);
      }
      setUndo(null);
      setMsg(`Undone ${revertable.length}.` + (held ? ` ${held} left alone — changed again since.` : ""));
    } catch (e) { setMsg("Undo failed: " + (e?.message || e)); }
    finally { setBusy(false); }
  };

  // ── styles ────────────────────────────────────────────────────────────────
  const field = {
    background: "#08090C", border: "2px solid rgba(74,127,255,.28)", borderRadius: 11,
    padding: "11px 13px", color: "#fff", fontSize: 14, fontWeight: 600, outline: "none",
    width: "100%", boxSizing: "border-box", minHeight: 46,
  };
  const pickerStyle = { ...field, appearance: "auto", WebkitAppearance: "menulist", cursor: "pointer", fontSize: 16 };/*@end useAssignCategoriesEngine*/
  return {
    q, setQ, qDebounced, setQDebounced, legacyFilter, setLegacyFilter, brandFilter, setBrandFilter, sel, setSel, bulkKey, setBulkKey, confirm,
    setConfirm, busy, setBusy, savingId, setSavingId, undo, setUndo, baseline, setBaseline, msg, setMsg, photoView, setPhotoView, shown, setShown,
    pickFor, setPickFor, cats, groups, queue, remaining, unstampedSneakers, done, pct, legacyOptions, brandOptions, list, visible, selectedList, toggle,
    selectAllMatching, applyAssign, assignOne, doUndo, field, pickerStyle,
  };
}
