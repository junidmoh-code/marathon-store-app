// ─── BULK PRICING — REPRICE PRODUCTS THAT ALREADY HAVE PRICES ────────────────
// The admin "Pricing" section: search/filter the whole catalogue, select many,
// then either set an absolute stock/retail value or apply ONE signed
// percentage (a sale is usually a percentage; -20 = 20% off, rounded to the
// whole rand). Exactly like the Missing Prices bulk bar, nothing writes
// without the preview — current → new per product, honest skip lists — and
// every apply is ONE atomic audited batch, reversible by its batchId from the
// history panel below the list.
//
// Products currently ON SPECIAL are excluded from selection here by design:
// their retailPrice IS the special price and the pre-special price is parked
// on /specials/{id}/wasPrice — repricing them would strand that parked value.
// The store refuses such writes anyway (code "on_special"); this surface
// simply doesn't offer them, and says so on the row.

import PriceFlag from "./PriceFlag";
import { useEffect, useMemo, useState } from "react";
import { applyPriceBatch, restorePriceBatch, previewRestore, loadRecentBatches, loadSpecials, startSpecials } from "./priceStore";
import { buildBulkChangePlan } from "../../utils/bulkPricing";
import { buildSpecialStartPlan } from "../../utils/specials";
import { auth } from "../../firebase";
import { serverNowIso } from "../../utils/serverTime";
import BulkPricePreview from "./BulkPricePreview";
import { typeOf } from "../../utils/missingPrices";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
import { bulkPricingSearch } from "./adminSearch";
/*@engine*/
import {
  useBulkPricingEngine,
} from "./BulkPricingTab.engine.jsx";
/*@engine end*/

const fmt = (v) => (typeof v === "number" ? `R${v.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}` : "—");
/*@lifted core1: PAGE_SIZE (BulkPricingTab.engine.jsx)*/

const INPUT = { background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "8px 10px", fontSize: 12 };
const BTN = (on) => ({ background: on ? "#4A7FFF" : "rgba(255,255,255,.06)", border: "1px solid " + (on ? "#4A7FFF" : "rgba(255,255,255,.15)"), borderRadius: 8, color: on ? "#fff" : "rgba(255,255,255,.65)", padding: "8px 12px", fontSize: 12, fontWeight: 700, cursor: "pointer" });

const ACTION_LABEL = {
  single_edit: "Single edit", bulk_fill: "Bulk fill", bulk_change: "Bulk change",
  special_start: "Special started", special_end: "Special ended", restore: "Restore",
};

export default function BulkPricingTab({ products = [] }) {/*@lifted useBulkPricingEngine (BulkPricingTab.engine.jsx)*/
  const {
    search, setSearch, filter, setFilter, page, setPage, selected, setSelected, mode, setMode, stockDraft, setStockDraft, retailDraft, setRetailDraft,
    percentDraft, setPercentDraft, applyToStock, setApplyToStock, applyToRetail, setApplyToRetail, asSpecial, setAsSpecial, previewOpen, setPreviewOpen,
    busy, notice, setNotice, specials, guardDown, history, restoreCandidate, setRestoreCandidate, reloadSpecials, categories, list, totalPages,
    pageItems, toggleSelect, pageAllSelected, togglePage, canSpecial, special, plan, openPreview, applyPlan, openRestore, doRestore,
  } = useBulkPricingEngine({ products });/*@back*/

  // If live product changes invalidate the open plan, close the modal WITH a
  // message instead of letting it vanish silently (CodeRabbit, PR #355).
  useEffect(() => {
    if (previewOpen && plan && !plan.ok) {
      setPreviewOpen(false);
      setNotice({ kind: "err", text: "The selection changed and the plan is no longer valid: " + plan.error });
    }
  }, [previewOpen, plan]);

  return (
    <div style={{ padding: "0 14px 30px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0 8px" }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: "#fff" }}>Bulk Pricing</span>
        <span style={{ fontSize: 12, color: "rgba(255,255,255,.45)" }}>{list.length} products</span>
      </div>
      <div style={{ fontSize: 12, color: "rgba(255,255,255,.45)", marginBottom: 12 }}>
        Select products, then set a fixed price or apply a percentage change. Every change previews first and is undoable by batch from History.
      </div>

      {guardDown && (
        <div style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.35)", borderRadius: 10, padding: "9px 12px", marginBottom: 12, fontSize: 12, color: "#FBBF24", display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ flex: 1 }}>⚠ The on-special guard cannot read /specials (rule missing or read failing). Products on special are NOT marked and writes are NOT checked against them.</span>
          <button onClick={reloadSpecials} style={{ background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.2)", borderRadius: 8, color: "#fff", padding: "6px 12px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>Retry</button>
        </div>
      )}
      {notice && (
        <div style={{ background: notice.kind === "ok" ? "rgba(74,202,122,.08)" : "rgba(255,99,99,.08)", border: `1px solid ${notice.kind === "ok" ? "rgba(74,202,122,.35)" : "rgba(255,99,99,.4)"}`, borderRadius: 10, padding: "9px 12px", marginBottom: 12, fontSize: 12, color: notice.kind === "ok" ? "#4ACA7A" : "#FF8A8A", display: "flex", gap: 10 }}>
          <span style={{ flex: 1, overflowWrap: "anywhere" }}>{notice.text}</span>
          <button onClick={() => setNotice(null)} style={{ background: "none", border: "none", color: "rgba(255,255,255,.4)", cursor: "pointer" }}>✕</button>
        </div>
      )}

      {/* Filters */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
        {categories.map((c) => (
          <button key={c} onClick={() => { setFilter(c); setPage(1); }} style={BTN(filter === c)}>{c === "all" ? "All" : c}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, SKU, barcode…" style={{ ...INPUT, flex: 1, minWidth: 150, fontSize: 16 }} />
        <button onClick={togglePage} style={BTN(false)}>{pageAllSelected ? "Unselect page" : "Select page"}</button>
      </div>

      {/* Change bar */}
      {selected.size > 0 && (
        <div style={{ background: "rgba(74,127,255,.07)", border: "1px solid rgba(74,127,255,.35)", borderRadius: 10, padding: "10px", marginBottom: 12, display: "flex", flexDirection: "column", gap: 9 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: "#9DBCFF" }}>{selected.size} selected</span>
            <button onClick={() => setMode("percent")} style={BTN(mode === "percent")}>% change</button>
            <button onClick={() => setMode("absolute")} style={BTN(mode === "absolute")}>Set price</button>
            <button onClick={() => setSelected(new Set())} style={{ background: "none", border: "none", color: "rgba(255,255,255,.45)", fontSize: 12, cursor: "pointer", marginLeft: "auto" }}>Clear</button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {mode === "percent" ? (
              <>
                <input value={percentDraft} onChange={(e) => setPercentDraft(e.target.value)} placeholder="% e.g. -20" inputMode="decimal" style={{ ...INPUT, width: 100 }} />
                <label style={{ fontSize: 12, color: "#fff", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                  <input type="checkbox" checked={applyToRetail} onChange={(e) => setApplyToRetail(e.target.checked)} /> Retail
                </label>
                <label style={{ fontSize: 12, color: "#fff", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                  <input type="checkbox" checked={applyToStock} onChange={(e) => setApplyToStock(e.target.checked)} /> Stock
                </label>
              </>
            ) : (
              <>
                <input value={stockDraft} onChange={(e) => setStockDraft(e.target.value)} placeholder="Stock price (R)" inputMode="decimal" style={{ ...INPUT, width: 110 }} />
                <input value={retailDraft} onChange={(e) => setRetailDraft(e.target.value)} placeholder="Retail price (R)" inputMode="decimal" style={{ ...INPUT, width: 110 }} />
              </>
            )}
            {canSpecial && (
              <label title="The normal price is kept and comes back by itself the moment new stock is received from a supplier." style={{ fontSize: 12, color: "#FFD27A", display: "flex", alignItems: "center", gap: 5, cursor: "pointer" }}>
                <input type="checkbox" checked={asSpecial} onChange={(e) => setAsSpecial(e.target.checked)} /> Special — back to full price when new stock arrives
              </label>
            )}
            <button onClick={openPreview} style={{ background: "#4A7FFF", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>Preview…</button>
          </div>
        </div>
      )}

      {/* List */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {pageItems.map((p) => {
          const onSpecial = !!specials[p.id];
          const sel = selected.has(p.id);
          return (
            <div key={p.id}
              style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 10, opacity: onSpecial ? 0.55 : 1, background: sel ? "rgba(74,127,255,.08)" : "rgba(255,255,255,.03)", border: "1px solid " + (sel ? "rgba(74,127,255,.4)" : "rgba(255,255,255,.07)") }}>
              <input type="checkbox" checked={sel} disabled={onSpecial} onChange={() => toggleSelect(p.id)}
                aria-label={`Select ${p.name || p.id}`}
                style={{ width: 16, height: 16, accentColor: "#4A7FFF", cursor: onSpecial ? "default" : "pointer", flexShrink: 0 }} />
              {p.photoUrl
                ? <PrimaryPhoto product={p} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: "cover", background: "rgba(255,255,255,.08)", flexShrink: 0 }} />
                : <div style={{ width: 40, height: 40, borderRadius: 8, background: "rgba(255,255,255,.08)", flexShrink: 0 }} />}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                <div style={{ fontSize: 11, color: "rgba(255,255,255,.4)", marginTop: 2 }}>
                  {typeOf(p)} · SKU {p.sku || "—"}{onSpecial ? " · ON SPECIAL — end the special to reprice" : ""}
                </div>
                <PriceFlag pid={p.id} categoryKey={p.categoryKey} stockPrice={p.stockPrice} retailPrice={p.retailPrice} />
              </div>
              <div style={{ textAlign: "right", flexShrink: 0, fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
                <div style={{ color: "rgba(255,255,255,.55)" }}>Stock {fmt(typeof p.stockPrice === "number" && p.stockPrice > 0 ? p.stockPrice : null)}</div>
                <div style={{ color: "#fff", fontWeight: 700 }}>Retail {fmt(typeof p.retailPrice === "number" && p.retailPrice > 0 ? p.retailPrice : null)}</div>
              </div>
            </div>
          );
        })}
        {pageItems.length === 0 && <div style={{ textAlign: "center", padding: "40px 0", color: "rgba(255,255,255,.4)", fontSize: 13 }}>No products match.</div>}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, marginTop: 14 }}>
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} style={BTN(false)}>← Prev</button>
          <span style={{ fontSize: 12, color: "rgba(255,255,255,.5)" }}>Page {page} of {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages} style={BTN(false)}>Next →</button>
        </div>
      )}

      {/* History — every batch, restorable by id in one action */}
      <div style={{ marginTop: 26 }}>
        <div style={{ fontSize: 14, fontWeight: 800, color: "#fff", marginBottom: 8 }}>Price change history</div>
        {history === null && <div style={{ fontSize: 12, color: "rgba(255,255,255,.4)" }}>Loading…</div>}
        {history?.error && <div style={{ fontSize: 12, color: "#FF8A8A" }}>History unavailable: {history.error}</div>}
        {Array.isArray(history) && history.length === 0 && <div style={{ fontSize: 12, color: "rgba(255,255,255,.4)" }}>No price batches yet.</div>}
        {Array.isArray(history) && history.map((h) => (
          <div key={h.batchId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 10px", borderRadius: 9, background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.07)", marginBottom: 5 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12.5, color: "#fff", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {ACTION_LABEL[h.action] || h.action} · {h.label || "—"}
              </div>
              <div style={{ fontSize: 10.5, color: "rgba(255,255,255,.4)", marginTop: 1 }}>
                {h.count} product{h.count === 1 ? "" : "s"} · {h.at ? new Date(h.at).toLocaleString() : "—"} · {h.byEmail || h.by || "—"}
                {h.restoredAt ? ` · RESTORED ${new Date(h.restoredAt).toLocaleString()}` : ""}
              </div>
            </div>
            {!h.restoredAt && h.action !== "special_start" && h.action !== "special_end" && (
              <button onClick={() => openRestore(h.batchId)} disabled={busy}
                style={{ background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.15)", borderRadius: 8, color: "#fff", padding: "6px 12px", fontSize: 11.5, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>
                Restore
              </button>
            )}
          </div>
        ))}
      </div>

      {/* Preview modal */}
      {previewOpen && (
        <BulkPricePreview
          title={special ? `Put ${plan?.count ?? 0} products on special` : mode === "percent" ? `Apply ${percentDraft.trim()}% to ${plan?.count ?? 0} products` : "Set prices"}
          subtitle={special ? "Retail only. The normal price comes back by itself when new stock arrives." : undefined}
          plan={plan?.ok ? plan : null}
          busy={busy}
          confirmLabel="Apply"
          onConfirm={applyPlan}
          onCancel={() => setPreviewOpen(false)}
        />
      )}

      {/* Restore confirm — shows drift honestly before writing */}
      {restoreCandidate && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.78)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1100, padding: 16 }} onClick={busy ? undefined : () => setRestoreCandidate(null)}>
          <div style={{ background: "#111", border: "1px solid rgba(255,255,255,.15)", borderRadius: 14, padding: 18, maxWidth: 500, width: "100%", maxHeight: "80vh", overflowY: "auto" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>Restore batch</div>
            <div style={{ fontSize: 12, color: "rgba(255,255,255,.5)", marginTop: 4 }}>
              {restoreCandidate.record.label || restoreCandidate.batchId} — returns {restoreCandidate.record.count} product{restoreCandidate.record.count === 1 ? "" : "s"} to the exact prices they held before the batch.
            </div>
            {restoreCandidate.drift.length > 0 && (
              <div style={{ background: "rgba(251,191,36,.08)", border: "1px solid rgba(251,191,36,.3)", borderRadius: 9, padding: "8px 10px", fontSize: 11.5, color: "#FBBF24", marginTop: 10 }}>
                {restoreCandidate.drift.length} value{restoreCandidate.drift.length === 1 ? " was" : "s were"} edited again after this batch — restoring overwrites those edits too:
                <div style={{ marginTop: 5, color: "rgba(255,255,255,.75)" }}>
                  {restoreCandidate.drift.slice(0, 8).map((d, i) => (
                    <div key={i}>{d.name || d.pid} · {d.field === "stockPrice" ? "stock" : "retail"} is {fmt(d.current)}, batch set {fmt(d.expected)}</div>
                  ))}
                  {restoreCandidate.drift.length > 8 && <div>+{restoreCandidate.drift.length - 8} more</div>}
                </div>
              </div>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
              <button onClick={() => setRestoreCandidate(null)} disabled={busy} style={{ flex: 1, background: "rgba(255,255,255,.07)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 10, padding: "11px", fontSize: 13, fontWeight: 700, color: "#fff", cursor: "pointer" }}>Cancel</button>
              <button onClick={doRestore} disabled={busy} style={{ flex: 1, background: "#4A7FFF", border: "1px solid #4A7FFF", borderRadius: 10, padding: "11px", fontSize: 13, fontWeight: 700, color: "#fff", cursor: "pointer" }}>{busy ? "Restoring…" : "Restore"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
