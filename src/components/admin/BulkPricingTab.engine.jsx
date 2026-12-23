// ─── ENGINE of BulkPricingTab.jsx ───
// Moved out of BulkPricingTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBulkPricingEngine: repricing many products, with preview, history and restore
import { useEffect, useMemo, useState } from "react";
import { applyPriceBatch, restorePriceBatch, previewRestore, loadRecentBatches, loadSpecials, startSpecials } from "./priceStore";
import { buildBulkChangePlan } from "../../utils/bulkPricing";
import { buildSpecialStartPlan } from "../../utils/specials";
import { auth } from "../../firebase";
import { serverNowIso } from "../../utils/serverTime";
import { typeOf } from "../../utils/missingPrices";
import { bulkPricingSearch } from "./adminSearch";

/*@lift core1*/
const PAGE_SIZE = 50;/*@end core1*/

export {
  PAGE_SIZE,
};

export function useBulkPricingEngine({ products = [] }) {/*@lift useBulkPricingEngine*/
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(() => new Set());
  const [mode, setMode] = useState("percent"); // sales are usually percentages
  const [stockDraft, setStockDraft] = useState("");
  const [retailDraft, setRetailDraft] = useState("");
  const [percentDraft, setPercentDraft] = useState("");
  const [applyToStock, setApplyToStock] = useState(false);
  const [applyToRetail, setApplyToRetail] = useState(true);
  // S32: a price CUT can be a special — parked original price, back to it by
  // itself when new stock arrives (specialRevertOnReceipt). Off = a plain reprice.
  const [asSpecial, setAsSpecial] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { kind: "ok"|"err", text }
  const [specials, setSpecials] = useState({});
  // Standing (not transient) banner: true from the moment ANY operation ran
  // with the specials check unreadable, cleared only by a successful reload —
  // a bypassed guard must stay visible (CodeRabbit, PR #358).
  const [guardDown, setGuardDown] = useState(false);
  // History panel: recent batch metas (compact index only) + per-batch state.
  const [history, setHistory] = useState(null); // null = loading
  const [restoreCandidate, setRestoreCandidate] = useState(null); // { batchId, record, drift }

  const productsById = useMemo(() => Object.fromEntries(products.filter((p) => p && p.id).map((p) => [p.id, p])), [products]);

  const refreshHistory = () => {
    loadRecentBatches(15).then(setHistory).catch((e) => setHistory({ error: String(e?.message || e) }));
  };
  useEffect(() => { refreshHistory(); }, []);
  const reloadSpecials = () => loadSpecials().then((sp) => { setSpecials(sp); setGuardDown(false); }).catch(() => { setSpecials({}); setGuardDown(true); });
  useEffect(() => { reloadSpecials(); }, []);

  const categories = useMemo(() => {
    const set = new Set(products.filter((p) => p && p.id).map((p) => typeOf(p)));
    return ["all", ...[...set].sort()];
  }, [products]);

  const list = useMemo(() => {
    let items = products.filter((p) => p && p.id);
    if (filter !== "all") items = items.filter((p) => typeOf(p) === filter);
    return bulkPricingSearch(items, search);
  }, [products, filter, search]);

  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pageItems = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  // Live data can shrink the list under the pager — clamp so the operator is
  // never stranded on an empty page (CodeRabbit, PR #355).
  useEffect(() => { setPage((p) => Math.min(p, totalPages)); }, [totalPages]);

  const selectable = (p) => !specials[p.id];
  const toggleSelect = (id) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const pageAllSelected = pageItems.filter(selectable).length > 0 && pageItems.filter(selectable).every((p) => selected.has(p.id));
  const togglePage = () => setSelected((prev) => {
    const n = new Set(prev);
    for (const p of pageItems) { if (!selectable(p)) continue; pageAllSelected ? n.delete(p.id) : n.add(p.id); }
    return n;
  });

  const planInput = { products, selectedIds: [...selected], mode, stockDraft, retailDraft, percentDraft, applyToStock, applyToRetail };
  // A special only ever LOWERS retail: % must be negative, a set price is the sale price.
  const canSpecial = mode === "percent" ? (applyToRetail && Number(percentDraft) < 0) : String(retailDraft).trim() !== "";
  const special = asSpecial && canSpecial;
  const buildPlan = () => {
    if (!special) return buildBulkChangePlan(planInput);
    const user = auth.currentUser;
    return buildSpecialStartPlan({
      products, specials, selectedIds: [...selected], mode,
      percentDraft: String(Math.abs(Number(percentDraft))), priceDraft: retailDraft,
      startedAt: serverNowIso(), startedBy: user ? user.uid : null, startedByEmail: user?.email || null,
    });
  };
  const plan = useMemo(() => (previewOpen ? buildPlan() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewOpen, products, selected, mode, stockDraft, retailDraft, percentDraft, applyToStock, applyToRetail, special, specials]);

  const openPreview = () => {
    const probe = buildPlan();
    if (!probe.ok) { setNotice({ kind: "err", text: probe.error }); return; }
    setNotice(null);
    setPreviewOpen(true);
  };

  // The store's write/restore paths return {ok:false} rather than throwing,
  // but every handler still try/finally-resets busy so no rejection can strand
  // the controls disabled (CodeRabbit, PR #355).
  const applyPlan = async () => {
    if (!plan?.ok || busy) return;
    setBusy(true);
    try {
      const res = special ? await startSpecials(plan) : await applyPriceBatch({
        action: "bulk_change",
        lines: plan.lines,
        label: mode === "percent"
          ? `Bulk change ${percentDraft.trim()}% — ${plan.count} products`
          : `Bulk change to fixed price — ${plan.count} products`,
      });
      setPreviewOpen(false);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); return; }
      setSelected(new Set());
      setStockDraft(""); setRetailDraft(""); setPercentDraft(""); setAsSpecial(false);
      if (special) reloadSpecials();
      if (res.specialsCheckSkipped) setGuardDown(true);
      setNotice({ kind: "ok", text: special ? `On special: ${res.count} products — normal price parked; it comes back by itself when new stock arrives, or end it on the Specials card.` : `Repriced ${res.count} products — batch ${res.batchId}. Undo from History below.${res.specialsCheckSkipped ? " ⚠ The on-special check could not read /specials for this write." : ""}` });
      refreshHistory();
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const openRestore = async (batchId) => {
    let pv;
    try {
      pv = await previewRestore(batchId, productsById);
    } catch (e) {
      setNotice({ kind: "err", text: `Could not read batch ${batchId}: ${e?.message || e}` });
      return;
    }
    if (!pv.ok) { setNotice({ kind: "err", text: pv.message }); return; }
    setRestoreCandidate({ batchId, record: pv.record, drift: pv.drift });
  };

  const doRestore = async () => {
    if (!restoreCandidate || busy) return;
    setBusy(true);
    try {
      const res = await restorePriceBatch(restoreCandidate.batchId, productsById);
      setRestoreCandidate(null);
      if (!res.ok) { setNotice({ kind: "err", text: "Restore failed — nothing was changed: " + res.message }); return; }
      if (res.specialsCheckSkipped) setGuardDown(true);
      setNotice({ kind: "ok", text: `Restored ${res.count} products to their prior prices (batch ${res.restored}).${res.specialsCheckSkipped ? " ⚠ The on-special check could not read /specials for this write." : ""}` });
      refreshHistory();
    } catch (e) {
      setNotice({ kind: "err", text: "Restore failed — nothing was changed: " + (e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  // If live product changes invalidate the open plan, close the modal WITH a
  // message instead of letting it vanish silently (CodeRabbit, PR #355).
  useEffect(() => {
    if (previewOpen && plan && !plan.ok) {
      setPreviewOpen(false);
      setNotice({ kind: "err", text: "The selection changed and the plan is no longer valid: " + plan.error });
    }
  }, [previewOpen, plan]);/*@end useBulkPricingEngine*/
  return {
    search, setSearch, filter, setFilter, page, setPage, selected, setSelected, mode, setMode, stockDraft, setStockDraft, retailDraft, setRetailDraft,
    percentDraft, setPercentDraft, applyToStock, setApplyToStock, applyToRetail, setApplyToRetail, asSpecial, setAsSpecial, previewOpen, setPreviewOpen,
    busy, setBusy, notice, setNotice, specials, setSpecials, guardDown, setGuardDown, history, setHistory, restoreCandidate, setRestoreCandidate,
    productsById, refreshHistory, reloadSpecials, categories, list, totalPages, pageItems, selectable, toggleSelect, pageAllSelected, togglePage,
    planInput, canSpecial, special, buildPlan, plan, openPreview, applyPlan, openRestore, doRestore,
  };
}
