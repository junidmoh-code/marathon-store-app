// ─── ENGINE of MarketingView.jsx ───
// Moved out of MarketingView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useMarketingEngine: the Marketing and Display lists, and repricing from them
// useMarketingPriceEditEngine: one product's prices from a Marketing list
import { useEffect, useMemo, useState } from "react";
import { onValue, ref } from "firebase/database";
import { database } from "../../firebase";
import { LISTS, resolveListProducts } from "./attentionLists";
import { useAttentionLists } from "./useAttentionLists";
import { applyPriceBatch, restorePriceBatch } from "../admin/priceStore";
import { buildBulkChangePlan } from "../../utils/bulkPricing";
import { asStoredPrice } from "../../utils/priceBatch";
import { saveProductPrices, planProductPriceEdit } from "../admin/productPriceSave";


export function useMarketingEngine({ products, onExit }) {/*@lift useMarketingEngine*/
  const [openListId, setOpenListId] = useState(LISTS[0].id);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const { lists, removeFromList, ready } = useAttentionLists();

  // ── Pricing state ──
  // null = first snapshot not in yet (nothing tickable during that window)
  const [specials, setSpecials] = useState(null);
  const [guardDown, setGuardDown] = useState(false);
  const [specialsSubGen, setSpecialsSubGen] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [mode, setMode] = useState("percent");
  const [percentDraft, setPercentDraft] = useState("");
  const [stockDraft, setStockDraft] = useState("");
  const [retailDraft, setRetailDraft] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [priceBusy, setPriceBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { kind, text }
  const [lastBatch, setLastBatch] = useState(null); // { batchId, count } → Undo
  const [editTarget, setEditTarget] = useState(null); // product being edited one-by-one

  // LIVE subscription, not a one-shot: /specials is a compact purpose-built
  // node (~9 KB at 20 active specials), so holding it open is cheap — and it
  // means a special started on another device drops its tile out of the
  // selection here within moments. A read error (missing rule) flips the
  // standing guardDown banner; Retry re-arms the subscription.
  useEffect(() => onValue(
    ref(database, "specials"),
    (snap) => { setSpecials(snap.val() || {}); setGuardDown(false); },
    () => { setSpecials({}); setGuardDown(true); },
  ), [specialsSubGen]);
  const reloadSpecials = () => setSpecialsSubGen((g) => g + 1);

  const productsById = useMemo(() => {
    const out = {};
    for (const p of products || []) if (p?.id) out[p.id] = p;
    return out;
  }, [products]);

  const open = lists.find((l) => l.id === openListId) || lists[0];
  const contents = useMemo(() => resolveListProducts(open, productsById), [open, productsById]);

  // Selection only ever holds products that are present and not on special.
  // The /specials subscription above keeps this genuinely live: a special
  // started elsewhere drops its product out of the selection on the next
  // snapshot. Until the FIRST snapshot arrives nothing is tickable — the brief
  // pre-load window must not offer on-special products.
  const selectable = (c) => specials !== null && !c.missing && !specials[c.id];
  const liveSelected = useMemo(() => {
    const ids = new Set(contents.filter((c) => selectable(c)).map((c) => c.id));
    return new Set([...selected].filter((id) => ids.has(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, contents, specials]);
  const toggleSelect = (id) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const removeItem = async (productId) => {
    setBusy(true); setError(null);
    try { await removeFromList(open.id, productId); }
    catch (err) { console.warn("Marketing: write failed:", err); setError(err?.message || "Could not save."); }
    finally { setBusy(false); }
  };

  // ── Bulk reprice ──
  const planInput = { products: products || [], selectedIds: [...liveSelected], mode, stockDraft, retailDraft, percentDraft, applyToStock: false, applyToRetail: true };
  const plan = useMemo(() => (previewOpen ? buildBulkChangePlan(planInput) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [previewOpen, products, liveSelected, mode, stockDraft, retailDraft, percentDraft]);

  const openPreview = () => {
    const probe = buildBulkChangePlan(planInput);
    if (!probe.ok) { setNotice({ kind: "err", text: probe.error }); return; }
    setNotice(null);
    setPreviewOpen(true);
  };
  useEffect(() => {
    if (previewOpen && plan && !plan.ok) {
      setPreviewOpen(false);
      setNotice({ kind: "err", text: "The selection changed and the plan is no longer valid: " + plan.error });
    }
  }, [previewOpen, plan]);

  const applyPlan = async () => {
    if (!plan?.ok || priceBusy) return;
    setPriceBusy(true);
    try {
      const res = await applyPriceBatch({
        action: "bulk_change",
        lines: plan.lines,
        label: mode === "percent"
          ? `Marketing price drop ${percentDraft.trim()}% — ${plan.count} products`
          : `Marketing reprice — ${plan.count} products`,
      });
      setPreviewOpen(false);
      if (!res.ok) { setNotice({ kind: "err", text: "Nothing was written: " + res.message }); return; }
      if (res.specialsCheckSkipped) setGuardDown(true);
      setSelected(new Set());
      setPercentDraft(""); setStockDraft(""); setRetailDraft("");
      setLastBatch({ batchId: res.batchId, count: res.count });
      setNotice({ kind: "ok", text: `Repriced ${res.count} product${res.count === 1 ? "" : "s"}.${res.specialsCheckSkipped ? " ⚠ The on-special check could not read /specials for this write." : ""}` });
    } catch (e) {
      setNotice({ kind: "err", text: "Nothing was written: " + (e?.message || e) });
    } finally {
      setPriceBusy(false);
    }
  };

  const undoLastBatch = async () => {
    if (!lastBatch || priceBusy) return;
    setPriceBusy(true);
    try {
      const res = await restorePriceBatch(lastBatch.batchId, productsById);
      if (!res.ok) { setNotice({ kind: "err", text: "Undo failed — nothing was changed: " + res.message }); return; }
      if (res.specialsCheckSkipped) setGuardDown(true);
      setLastBatch(null);
      setNotice({ kind: "ok", text: `Prices restored (${res.count} product${res.count === 1 ? "" : "s"}).` });
    } catch (e) {
      setNotice({ kind: "err", text: "Undo failed — nothing was changed: " + (e?.message || e) });
    } finally {
      setPriceBusy(false);
    }
  };/*@end useMarketingEngine*/
  return {
    openListId, setOpenListId, error, setError, busy, setBusy, lists, removeFromList, ready, specials, setSpecials, guardDown, setGuardDown,
    specialsSubGen, setSpecialsSubGen, selected, setSelected, mode, setMode, percentDraft, setPercentDraft, stockDraft, setStockDraft, retailDraft,
    setRetailDraft, previewOpen, setPreviewOpen, priceBusy, setPriceBusy, notice, setNotice, lastBatch, setLastBatch, editTarget, setEditTarget,
    reloadSpecials, productsById, open, contents, selectable, liveSelected, toggleSelect, removeItem, planInput, plan, openPreview, applyPlan,
    undoLastBatch,
  };
}

export function useMarketingPriceEditEngine({ product, getCurrent, onSpecial, onClose, onSaved }) {/*@lift useMarketingPriceEditEngine*/
  const asField = (v) => (asStoredPrice(v) !== null ? String(asStoredPrice(v)) : "");
  // What the fields opened with: only a field the operator CHANGED is saved, so
  // a price another session set meanwhile is never overwritten by a stale value.
  const [opened] = useState(() => ({ stockPrice: asField(product.stockPrice), retailPrice: asField(product.retailPrice) }));
  const [stockDraft, setStockDraft] = useState(opened.stockPrice);
  const [retailDraft, setRetailDraft] = useState(opened.retailPrice);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);

  const save = async () => {
    if (saving) return;
    // Compare against the LIVE record, not the snapshot captured when the
    // modal opened — a price changed elsewhere while it sat open must not
    // produce a stale audit `from` or a phantom no-op (Kimi review, PR #360).
    const live = { ...(getCurrent ? getCurrent() : product), id: product.id, name: product.name };
    // THE product price save (productPriceSave.js) — the one copy the admin
    // product page, Missing prices and the New Arrivals card use too.
    const drafts = {};
    if (stockDraft !== opened.stockPrice) drafts.stockPrice = stockDraft;
    if (retailDraft !== opened.retailPrice) drafts.retailPrice = retailDraft;
    const plan = planProductPriceEdit(live, drafts);
    if (!plan.ok) { setErr(plan.error); return; }
    if (Object.keys(plan.to).length === 0) { onClose(); return; }
    setSaving(true);
    setErr(null);
    try {
      const label = `Marketing edit: ${product.name || product.id}`;
      let res = await saveProductPrices(live, drafts, { label, apply: applyPriceBatch });
      if (!res.ok && res.needsConfirm) {
        if (!window.confirm(res.error)) return;
        res = await saveProductPrices(live, drafts, { label, confirmed: true, apply: applyPriceBatch });
      }
      if (!res.ok) { setErr(res.error); return; }
      onSaved(`Saved ${product.name || product.id}.`, res.specialsCheckSkipped === true);
    } catch (e) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  };/*@end useMarketingPriceEditEngine*/
  return {
    asField, opened, stockDraft, setStockDraft, retailDraft, setRetailDraft, saving, setSaving, err, setErr, save,
  };
}
