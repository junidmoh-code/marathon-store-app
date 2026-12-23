// ─── ENGINE: products with no price, setting them in a batch, and undoing the last batch ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useMemo } from "react";
import { missingPricesFilter } from "../components/admin/adminSearch";
import { draftsFor, outOfLineWithKind } from "../utils/priceCarryOver";
import { needsCost, needsAny, typeOf, validatePrices, emptyKind, clampPage } from "../utils/missingPrices";
import { applyPriceBatch, restorePriceBatch } from "../components/admin/priceStore";
import { saveMissingPrice } from "../components/admin/missingPriceSave";
import { buildBulkFillPlan } from "../utils/bulkPricing";
import {
  MISSING_PRICE_FILTERS,
} from "./core";

export function useMissingPricesEngine({ products = [] }) {/*@lift useMissingPricesEngine*/
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest"); // "newest" | "oldest"
  const [filter, setFilter] = useState("all"); // "all" | a TOP_CATEGORIES value | "Uncategorized"
  const [pageWanted, setPage] = useState(1);
  const [editProduct, setEditProduct] = useState(null); // product being priced
  const [costDraft, setCostDraft] = useState("");
  const [retailDraft, setRetailDraft] = useState("");
  const [saving, setSaving] = useState(false);
  // Photo expand toggle — holds { url, name } of the product photo being viewed
  // large, or null. Tapping the small photo opens it; tapping the large photo
  // (or ✕ / backdrop) closes it again.
  const [photoView, setPhotoView] = useState(null);
  // ── Bulk fill: select many, apply ONE stock and/or ONE retail price to all.
  // The plan is previewed (current → new, count, skips) and only the confirmed
  // plan is written — as one audited batch, undoable by its batchId.
  const [selected, setSelected] = useState(() => new Set());
  const [bulkStock, setBulkStock] = useState("");
  const [bulkRetail, setBulkRetail] = useState("");
  const [bulkOverwrite, setBulkOverwrite] = useState(false); // default SKIP already-priced
  const [bulkPreviewOpen, setBulkPreviewOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [lastBatch, setLastBatch] = useState(null); // { batchId, count } → Undo banner
  const PAGE_SIZE = 50;

  const CATEGORY_FILTERS = MISSING_PRICE_FILTERS;

  const list = useMemo(() => {
    let items = (products || []).filter(p => p && p.id && needsAny(p));
    if (filter !== "all") items = items.filter(p => typeOf(p) === filter);
    return missingPricesFilter(items, search, sort);
  }, [products, filter, search, sort]);

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = clampPage(pageWanted, totalPages); // a list that got shorter never leaves a blank page
  const pageItems = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Category summary counts (across ALL missing-price products, before filter)
  const summary = useMemo(() => {
    const items = (products || []).filter(p => p && p.id && needsAny(p));
    const counts = { all: items.length };
    for (const [k] of CATEGORY_FILTERS.slice(1)) counts[k] = items.filter(p => typeOf(p) === k).length;
    return counts;
  }, [products]);

  const empty = emptyKind({ productCount: (products || []).length, rowCount: list.length, missingCount: summary.all });

  const fmtDate = (ts) => {
    if (!ts) return "—";
    const d = new Date(ts);
    return d.toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
  };

  const openEdit = (p) => {
    setEditProduct(p);
    const d = draftsFor(p);
    setCostDraft(d.cost);
    setRetailDraft(d.retail);
  };

  const savePrice = async () => {
    if (saving) return;
    // The missing-prices save (missingPriceSave.js), which writes through THE
    // product price save (productPriceSave.js). Asks before saving a retail
    // price below cost.
    let confirmed = false;
    const first = validatePrices(editProduct, costDraft, retailDraft);
    if (!first.ok) {
      if (first.needsConfirm) {
        if (!window.confirm(first.error)) return;
        confirmed = true;
      } else {
        alert(first.error);
        return;
      }
    }
    // Ask before saving a stock price far from the usual for its own kind.
    if (needsCost(editProduct)) {
      const hit = outOfLineWithKind({ product: editProduct, stockPrice: Number(costDraft), products });
      if (hit && !window.confirm(`R${Number(costDraft)} is far from the usual R${hit.median} for the ${hit.count} other ${hit.kindLabel} from this upload. Save R${Number(costDraft)} anyway?`)) return;
    }

    setSaving(true);
    try {
      const res = await saveMissingPrice(editProduct, costDraft, retailDraft, { confirmed });
      if (!res.ok) { alert("Save failed: " + res.error); return; } // finally resets saving
      // Open the next missing-price product for continuous entry.
      // Use openEdit so drafts are derived from the next product (preserves
      // the retail<cost confirmation for single-missing-price products).
      const idx = list.findIndex(p => p.id === editProduct.id);
      let next = idx >= 0 ? list[idx + 1] || null : null;
      // Skip products that no longer need any price (stale snapshot).
      let nextIdx = idx + 1;
      while (next && !needsAny(next)) {
        nextIdx++;
        next = list[nextIdx] || null;
      }
      if (next) {
        openEdit(next);
      } else {
        setEditProduct(null);
        setCostDraft("");
        setRetailDraft("");
        setPage(p => Math.min(p, totalPages));
      }
    } catch (e) {
      alert("Save failed: " + (e?.message || e));
    } finally {
      setSaving(false);
    }
  };

  // ── Bulk fill machinery ──
  const productsById = useMemo(() => Object.fromEntries((products || []).filter(p => p && p.id).map(p => [p.id, p])), [products]);
  // Selection survives paging but drops ids that left the missing list (priced
  // meanwhile) so the count over the button never overstates.
  const listIds = useMemo(() => new Set(list.map(p => p.id)), [list]);
  const liveSelected = useMemo(() => new Set([...selected].filter(id => listIds.has(id))), [selected, listIds]);
  const toggleSelect = (id) => setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pageAllSelected = pageItems.length > 0 && pageItems.every(p => liveSelected.has(p.id));
  const togglePage = () => setSelected(prev => {
    const n = new Set(prev);
    for (const p of pageItems) pageAllSelected ? n.delete(p.id) : n.add(p.id);
    return n;
  });

  const bulkPlan = useMemo(() => (bulkPreviewOpen
    ? buildBulkFillPlan({ products, selectedIds: [...liveSelected], stockDraft: bulkStock, retailDraft: bulkRetail, overwrite: bulkOverwrite })
    : null), [bulkPreviewOpen, products, liveSelected, bulkStock, bulkRetail, bulkOverwrite]);

  const openBulkPreview = () => {
    const probe = buildBulkFillPlan({ products, selectedIds: [...liveSelected], stockDraft: bulkStock, retailDraft: bulkRetail, overwrite: bulkOverwrite });
    if (!probe.ok) { alert(probe.error); return; }
    setBulkPreviewOpen(true);
  };

  // try/finally so no rejection can strand the busy flag (CodeRabbit, PR #355).
  const applyBulkFill = async () => {
    if (!bulkPlan?.ok || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await applyPriceBatch({
        action: "bulk_fill",
        lines: bulkPlan.lines,
        label: `Missing Prices bulk fill — ${bulkPlan.count} products`,
      });
      if (!res.ok) { alert("Nothing was written: " + res.message); return; }
      setBulkPreviewOpen(false);
      setSelected(new Set());
      setBulkStock(""); setBulkRetail(""); setBulkOverwrite(false);
      setLastBatch({ batchId: res.batchId, count: res.count });
    } catch (e) {
      alert("Nothing was written: " + (e?.message || e));
    } finally {
      setBulkBusy(false);
    }
  };

  const undoLastBatch = async () => {
    if (!lastBatch || bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await restorePriceBatch(lastBatch.batchId, productsById);
      if (!res.ok) { alert("Undo failed — nothing was changed: " + res.message); return; }
      setLastBatch(null);
    } catch (e) {
      alert("Undo failed — nothing was changed: " + (e?.message || e));
    } finally {
      setBulkBusy(false);
    }
  };/*@end useMissingPricesEngine*/
  return {
    search, setSearch, sort, setSort, filter, setFilter, pageWanted, setPage, editProduct, setEditProduct, costDraft, setCostDraft, retailDraft,
    setRetailDraft, saving, setSaving, photoView, setPhotoView, selected, setSelected, bulkStock, setBulkStock, bulkRetail, setBulkRetail, bulkOverwrite,
    setBulkOverwrite, bulkPreviewOpen, setBulkPreviewOpen, bulkBusy, setBulkBusy, lastBatch, setLastBatch, PAGE_SIZE, CATEGORY_FILTERS, list, totalPages,
    page, pageItems, summary, empty, fmtDate, openEdit, savePrice, productsById, listIds, liveSelected, toggleSelect, pageAllSelected, togglePage,
    bulkPlan, openBulkPreview, applyBulkFill, undoLastBatch,
  };
}
