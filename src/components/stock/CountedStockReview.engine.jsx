// ─── ENGINE of CountedStockReview.jsx ───
// Moved out of CountedStockReview.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCountedReviewEngine: every counted cell: correct, move, clear and undo
import { useState, useMemo, useEffect } from "react";
import { applyMovement } from "./applyMovement";
import { useStockCells } from "./useStock";
import { labelFor } from "./locations";
import { barcodeSizeKey } from "./barcode";
import { TOP_CATEGORIES, UNCATEGORIZED_TOP, topCategory } from "../../utils/productCategory";
import { productMatchesQuery } from "../../utils/productSearch";

/*@lift core1*/

const DEFAULT_LOCATION = "marathon-pe";/*@end core1*/

export {
  DEFAULT_LOCATION,
};

export function useCountedReviewEngine({ products = [], registry, actorRole }) {/*@lift useCountedReviewEngine*/
  const cells = useStockCells();          // { loc: { pid: { size: cell } } } — ALL locations
  // Filters persist across refresh so you return to the same view.
  const [locFilter, setLocFilterRaw] = useState(() => localStorage.getItem("countedLoc") || DEFAULT_LOCATION);
  // Chip values are "all" | a real category | "Uncategorized". Reject any stale
  // persisted "sneaker"/"clothing" (the old chip set) so a returning user doesn't
  // land on a filter that matches nothing.
  const TYPE_CHIPS = ["all", ...TOP_CATEGORIES, UNCATEGORIZED_TOP];
  const [typeFilter, setTypeFilterRaw] = useState(() => {
    const saved = localStorage.getItem("countedType");
    return saved && TYPE_CHIPS.includes(saved) ? saved : "all";
  });
  const setLocFilter = (v) => { try { localStorage.setItem("countedLoc", v); } catch { /* ignore */ } setLocFilterRaw(v); };
  const setTypeFilter = (v) => { try { localStorage.setItem("countedType", v); } catch { /* ignore */ } setTypeFilterRaw(v); };
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState(() => new Set());     // product keys with size grid open
  const [busyKey, setBusyKey] = useState(null);   // cell key being cleared/edited, or "prod:…"
  const [editKey, setEditKey] = useState(null);   // size-cell key whose qty is being edited
  const [editVal, setEditVal] = useState("");
  const [confirmClear, setConfirmClear] = useState(null);   // group awaiting clear confirmation
  const [moveGroup, setMoveGroup] = useState(null);  // group being relocated to another location
  const [moveLoc, setMoveLoc] = useState("");        // chosen destination for the move
  const [undo, setUndo] = useState(null);          // { label, items:[{loc,pid,size,qty}] } — 30s window
  const [lightbox, setLightbox] = useState(null);  // full-screen photo url
  const [toast, setToast] = useState(null);
  const toggleExpand = (key) => setExpanded(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });

  // The undo offer lasts 30 seconds, then disappears.
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 30000);
    return () => clearTimeout(t);
  }, [undo]);
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3600); };

  const prodById = useMemo(() => {
    const m = {}; for (const p of products || []) if (p?.id) m[p.id] = p; return m;
  }, [products]);

  const barcodeFor = (p, size) => {
    const b = p?.barcodes; if (!b) return null;
    return b[barcodeSizeKey(size)] ?? b[size] ?? null;
  };

  // Group by product × location: ONE card per product that has at least one counted
  // size at a location. The card lists the product's FULL size set — sizes that were
  // never counted show as 0 so they can be added/adjusted right there.
  const groups = useMemo(() => {
    const arr = [];
    for (const loc of Object.keys(cells || {})) {
      const byPid = cells[loc] || {};
      for (const pid of Object.keys(byPid)) {
        const bySize = byPid[pid] || {};
        const qtyOf = (s) => { const c = bySize[s]; return c && typeof c.qty === "number" ? c.qty : 0; };
        // Only products with at least one COUNTED size at this location.
        const countedSizes = Object.keys(bySize).filter(s => qtyOf(s) !== 0);
        if (!countedSizes.length) continue;
        const p = prodById[pid];
        // Full size set = the product's configured sizes ∪ any sizes that have a cell,
        // so nothing is hidden and missing sizes appear (as 0) to be added.
        const productSizes = (p && Array.isArray(p.sizes)) ? p.sizes.map(String) : [];
        const allSizes = [...new Set([...productSizes, ...Object.keys(bySize)])];
        const sizes = allSizes.map(size => ({ size, qty: qtyOf(size), barcode: barcodeFor(p, size) }))
          .sort((a, b) => String(a.size).localeCompare(String(b.size), undefined, { numeric: true }));
        arr.push({ loc, pid, name: p?.name || pid, photoUrl: p?.photoUrl || null, product: p,
                   // `type` feeds the append-only movement audit — left untouched.
                   // `displayCat` is DISPLAY ONLY (the chip filter below).
                   type: (p?.productType === "clothing" ? "clothing" : "sneaker"),
                   displayCat: topCategory(p), sizes });
      }
    }
    return arr.sort((a, b) => a.loc.localeCompare(b.loc) || a.name.localeCompare(b.name));
  }, [cells, prodById]);

  // Counts reflect COUNTED sizes only (qty !== 0), not the 0-placeholders.
  const countByLoc = (loc) => groups.filter(g => g.loc === loc).reduce((n, g) => n + g.sizes.filter(s => s.qty !== 0).length, 0);
  // Locations that actually hold counts — the quick-switch chips at the top.
  const locsWithCounts = useMemo(() => [...new Set(groups.map(g => g.loc))]
    .sort((a, b) => labelFor(a, registry).localeCompare(labelFor(b, registry))), [groups, registry]);

  // Forgiving search on the grouped rows: fuzzy name + per-size barcodes (productSearch.js).
  const filtered = useMemo(() => {
    const term = q.trim();
    return groups.filter(g =>
      (locFilter === "all" || g.loc === locFilter) &&
      (typeFilter === "all" || g.displayCat === typeFilter) &&
      (!term || productMatchesQuery({ name: g.name, barcodes: g.sizes.map(s => s.barcode).filter(Boolean) }, term)));
  }, [groups, locFilter, typeFilter, q]);

  const shownCells = filtered.reduce((n, g) => n + g.sizes.filter(s => s.qty !== 0).length, 0);
  const shownUnits = filtered.reduce((n, g) => n + g.sizes.reduce((s, x) => s + x.qty, 0), 0);
  const totalCells = groups.reduce((n, g) => n + g.sizes.filter(s => s.qty !== 0).length, 0);
  const keyOf = (loc, pid, size) => `${loc}|${pid}|${size}`;

  // Inline qty correction — SET a size to the typed value (reconcile to the real count)
  // at its location, via a signed adjustment. Marks it live (counted).
  const startEdit = (loc, pid, size, qty) => { if (busyKey) return; setEditKey(keyOf(loc, pid, size)); setEditVal(String(qty)); };
  const cancelEdit = () => { setEditKey(null); setEditVal(""); };
  const saveEdit = async (g, s) => {
    const target = parseInt(String(editVal).trim(), 10);
    if (!Number.isFinite(target) || target < 0) return flash("err", "Enter a whole number (0 or more).");
    const delta = target - s.qty;
    if (delta === 0) return cancelEdit();
    setBusyKey(keyOf(g.loc, g.pid, s.size));
    try {
      const res = await applyMovement({
        type: "adjustment", productId: g.pid, size: s.size, qty: Math.abs(delta),
        to: delta > 0 ? g.loc : null, from: delta < 0 ? g.loc : null,
        reason: "recount: corrected on the spot", cellState: "live", trust: "count", actorRole,
      });
      if (res.ok) flash("ok", `Set ${g.name} · ${s.size} @ ${labelFor(g.loc, registry)} → ${target}.`);
      else flash("err", `Couldn't update: ${res.reason || res.error || "unknown"}`);
    } catch (e) {
      flash("err", `Couldn't update: ${String(e?.message || e)}`);
    } finally {
      setBusyKey(null); cancelEdit();
    }
  };

  // Clear ALL sizes of one product (at its location) → uncounted, so it's re-counted.
  // Runs only after the inline confirmation; captures prior qtys for the 30s undo.
  const clearProduct = async (g) => {
    setConfirmClear(null);
    if (busyKey) return;
    const items = g.sizes.map(s => ({ loc: g.loc, pid: g.pid, size: s.size, qty: s.qty })).filter(i => i.qty !== 0);
    setBusyKey(`prod:${g.loc}|${g.pid}`);
    let fail = 0; const cleared = [];   // only the sizes that actually zeroed → safe to undo
    for (const it of items) {
      try { (await zeroCell(it.loc, it.pid, it.size, it.qty, "recount: product cleared")).ok ? cleared.push(it) : fail++; }
      catch { fail++; }
    }
    setBusyKey(null);
    if (cleared.length) setUndo({ label: `${g.name} @ ${labelFor(g.loc, registry)}`, items: cleared });
    flash(fail ? "err" : "ok", `${g.name}: cleared ${cleared.length}${fail ? `, ${fail} failed` : ""} → uncounted.`);
  };

  // Relocate a product's counted stock to another location (e.g. counted at Marathon PE
  // but it belongs at Hub 1). Each size moves via a transfer (from → to). cellState
  // "live" marks BOTH touched cells counted — the source as a confirmed 0 and the
  // destination with the moved qty. (Intentional: a move means the source is genuinely
  // empty now, NOT awaiting re-count — unlike Clear, which marks "untracked".) Counts
  // and barcodes are preserved.
  const moveProduct = async () => {
    const g = moveGroup, to = moveLoc;
    if (!g || !to || to === g.loc || busyKey) return;
    setBusyKey(`move:${g.loc}|${g.pid}`);
    let ok = 0, fail = 0;
    for (const s of g.sizes) {
      if (!(s.qty > 0)) continue;   // only positive counted stock can be moved
      try {
        const res = await applyMovement({
          type: "transfer_out", productId: g.pid, size: s.size, qty: s.qty,
          from: g.loc, to, cellState: "live", actorRole, link: { reason: "recount: relocated" },
        });
        res.ok ? ok++ : fail++;
      } catch { fail++; }
    }
    setBusyKey(null); setMoveGroup(null); setMoveLoc("");
    if (ok === 0) { flash("err", fail ? `Move failed (${fail}).` : `Nothing to move — ${g.name} has no positive counted stock.`); return; }
    // Jump the view to the destination so the moved product is visible where it landed
    // (it left the previous location's filtered list — it isn't lost).
    setLocFilter(to);
    flash(fail ? "err" : "ok", `Moved ${ok} size(s) of ${g.name} → ${labelFor(to, registry)}${fail ? ` · ${fail} failed` : ""}. Now showing ${labelFor(to, registry)}.`);
  };

  // Undo a clear within the 30s window — restore each size's prior quantity (live).
  const doUndo = async () => {
    if (!undo || busyKey) return;
    const items = undo.items; setUndo(null);
    setBusyKey("undo");
    let ok = 0, fail = 0;
    for (const it of items) {
      try {
        const res = await applyMovement({
          type: "adjustment", productId: it.pid, size: it.size, qty: Math.abs(it.qty),
          to: it.qty > 0 ? it.loc : null, from: it.qty < 0 ? it.loc : null,
          reason: "recount: undo clear", cellState: "live", actorRole,
        });
        res.ok ? ok++ : fail++;
      } catch { fail++; }
    }
    setBusyKey(null);
    flash(fail ? "err" : "ok", `Restored ${ok} size(s)${fail ? `, ${fail} failed` : ""}.`);
  };

  // The single zeroing primitive: debit a positive cell (or credit a negative one) to 0
  // and set its state back to untracked — one atomic, reversible movement.
  function zeroCell(loc, pid, size, qty, reason) {
    return applyMovement({
      type: "adjustment", productId: pid, size, qty: Math.abs(qty),
      from: qty > 0 ? loc : null, to: qty < 0 ? loc : null,
      reason, cellState: "untracked", actorRole,
    });
  }/*@end useCountedReviewEngine*/
  return {
    cells, locFilter, setLocFilterRaw, TYPE_CHIPS, typeFilter, setTypeFilterRaw, setLocFilter, setTypeFilter, q, setQ, expanded, setExpanded, busyKey,
    setBusyKey, editKey, setEditKey, editVal, setEditVal, confirmClear, setConfirmClear, moveGroup, setMoveGroup, moveLoc, setMoveLoc, undo, setUndo,
    lightbox, setLightbox, toast, setToast, toggleExpand, flash, prodById, barcodeFor, groups, countByLoc, locsWithCounts, filtered, shownCells,
    shownUnits, totalCells, keyOf, startEdit, cancelEdit, saveEdit, clearProduct, moveProduct, doUndo, zeroCell,
  };
}
