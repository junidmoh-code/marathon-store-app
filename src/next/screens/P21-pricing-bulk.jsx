// products.pricing: Bulk Pricing (C190-C193) (S145-REDESIGN, P21-pricing). Today's BulkPricingTab, lifted word for word
// into useBulkPricingEngine (components/admin/BulkPricingTab.engine.jsx) and run once in BulkPricingHost: select, a
// percentage or a fixed price (or a special), the preview sheet, then ONE audited batch; the history below restores any batch.
import React, { useState } from "react";
import { typeOf } from "../../utils/missingPrices";
import { ActionSheet, Button, Group, IconButton, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { CheckRow, Field } from "../parts";
import { useBulkPricing } from "../hosts/P21-pricing.jsx";
import { Note, Pager, PreviewSheet, PriceFlagLine, ProductRow, Tick, WriteButton, fmt, plural } from "./P21-pricing-shared.jsx";

// The names today's history list gives each kind of batch.
const KIND = { single_edit: "Single Edit", bulk_fill: "Bulk Fill", bulk_change: "Bulk Change", special_start: "Special Started", special_end: "Special Ended", restore: "Restore" };
const price = (v) => fmt(typeof v === "number" && v > 0 ? v : null);
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

export function BulkPricing() {
  const B = useBulkPricing(); const [filters, setFilters] = useState(false);
  if (!B) return <Page title="Bulk Pricing"><SkeletonRows n={8} photo={56} /></Page>;
  const n = B.selected.size;
  const search = (
    <Search value={B.search} onChange={(t) => { B.setSearch(t); B.setPage(1); }} placeholder="Name, SKU or barcode">
      <IconButton icon="sliders" label={`Show: ${B.filter === "all" ? "All" : B.filter}`} data-on={B.filter !== "all" ? "" : undefined} data-act="filter" onClick={() => setFilters(true)} />
    </Search>
  );
  const foot = n > 0 && (
    <div className="nx-foot" data-testid="change-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-h nx-num" style={{ flex: 1 }}>{n} Selected</span><button type="button" className="nx-cap nx-cap--grey" data-act="clear" onClick={() => B.setSelected(new Set())}>Clear</button></div>
      <Segmented label="Change" options={[["percent", "% Change"], ["absolute", "Set Price"]]} value={B.mode} onChange={B.setMode} />
      {B.mode === "percent" ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto auto", gap: 8, alignItems: "center" }}>
          <div className="nx-form"><Field label="" placeholder="% e.g. -20" suffix="%" inputMode="decimal" value={B.percentDraft} onChange={B.setPercentDraft} data-testid="percent" /></div>
          <div className="nx-form"><CheckRow title="Retail" on={B.applyToRetail} onChange={B.setApplyToRetail} /></div>
          <div className="nx-form"><CheckRow title="Stock" on={B.applyToStock} onChange={B.setApplyToStock} /></div>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8 }}>
          <div className="nx-form"><Field label="" placeholder="Stock price" prefix="R" inputMode="decimal" clear={false} value={B.stockDraft} onChange={B.setStockDraft} data-testid="stock" /></div>
          <div className="nx-form"><Field label="" placeholder="Retail price" prefix="R" inputMode="decimal" clear={false} value={B.retailDraft} onChange={B.setRetailDraft} data-testid="retail" /></div>
        </div>
      )}
      {B.canSpecial && <div className="nx-form"><CheckRow title="Special" sub="Back to full price when new stock arrives" on={B.asSpecial} onChange={B.setAsSpecial} /></div>}
      <Button data-act="preview" onClick={B.openPreview}>Preview</Button>
    </div>
  );
  const pct = B.percentDraft.trim();

  return (
    <Page title="Bulk Pricing" under={search} stick={64} footer={foot}>
      {B.guardDown && <Note tone="warn" action={{ text: "Try Again", act: "retry-guard", onClick: B.reloadSpecials }}>The on-special guard cannot read the specials list. Products on special are not marked and writes are not checked against them.</Note>}
      {B.notice && <Note tone={B.notice.kind === "ok" ? "ok" : "bad"} onClose={() => B.setNotice(null)} testid="notice">{B.notice.text}</Note>}

      <Group header={`${B.filter === "all" ? "All" : B.filter} · ${plural(B.list.length, "product")}`} footer="Every change shows first and can be undone, batch by batch, from History below.">
        <Row button title={B.pageAllSelected ? "Unselect This Page" : "Select This Page"} data-act="select-page" onClick={B.togglePage} />
      </Group>
      {B.pageItems.length === 0 ? <State icon="search" title="No Results" text="No products match." /> : (
        <div>
          {B.pageItems.map((p) => {
            const on = B.selected.has(p.id), off = !B.selectable(p);
            return (
              <ProductRow key={p.id} product={p} on={on} dim={off} act="tick-row" openLabel={`Select ${p.name || p.id}`} onOpen={off ? undefined : () => B.toggleSelect(p.id)}
                tick={<Tick on={on} disabled={off} label={`Select ${p.name || p.id}`} onChange={() => B.toggleSelect(p.id)} />}
                title={p.name}
                sub={`${typeOf(p)} · SKU ${p.sku || "—"}${off ? " · On special: end the special to reprice" : ""}`}
                foot={<PriceFlagLine pid={p.id} categoryKey={p.categoryKey} stockPrice={p.stockPrice} retailPrice={p.retailPrice} />}
                right={<span className="nx-t-fn nx-num" style={{ flex: "none", textAlign: "right" }}><span className="nx-l2">Stock {price(p.stockPrice)}</span><br /><b>Retail {price(p.retailPrice)}</b></span>} />
            );
          })}
        </div>
      )}
      <Pager page={B.page} totalPages={B.totalPages} onPage={B.setPage} />

      <History B={B} />

      <ActionSheet open={filters} onClose={() => setFilters(false)} title="Show"
        items={B.categories.map((c) => ({ key: c, text: c === "all" ? "All" : c, check: B.filter === c, onClick: () => { B.setFilter(c); B.setPage(1); } }))} />
      <PreviewSheet job="pricing.apply" open={B.previewOpen}
        title={B.special ? `Put ${B.plan?.count ?? 0} products on special` : B.mode === "percent" ? `Apply ${pct}% to ${B.plan?.count ?? 0} products` : "Set prices"}
        subtitle={B.special ? "Retail only. The normal price comes back by itself when new stock arrives." : undefined}
        plan={B.plan?.ok ? B.plan : null} busy={B.busy} confirmLabel="Apply" onConfirm={B.applyPlan} onCancel={() => B.setPreviewOpen(false)} />
      <RestoreSheet B={B} />
    </Page>
  );
}

/** Price change history: the last 15 batches; one that is not restored yet can be put back. */
function History({ B }) {
  const h = B.history;
  return (
    <Group header="Price Change History" footer={h?.error ? <Warn text={`History unavailable. ${h.error}`} /> : Array.isArray(h) && !h.length ? "No price batches yet." : undefined}>
      {h === null && <Row title="Loading…" />}
      {Array.isArray(h) && h.map((b) => (
        <Row key={b.batchId} title={<span className="nx-clip2">{KIND[b.action] || b.action} · {b.label || "—"}</span>}
          sub={`${plural(b.count, "product")} · ${when(b.at)} · ${b.byEmail || b.by || "—"}${b.restoredAt ? ` · Restored ${when(b.restoredAt)}` : ""}`}
          right={!b.restoredAt && b.action !== "special_start" && b.action !== "special_end"
            ? <button type="button" className="nx-cap nx-cap--tint" data-act="restore" disabled={B.busy} onClick={() => B.openRestore(b.batchId)}>Restore</button> : null} />
      ))}
    </Group>
  );
}

/** Restore one batch: what it puts back, and honestly which values were changed again since. */
function RestoreSheet({ B }) {
  const c = B.restoreCandidate, close = () => { if (!B.busy) B.setRestoreCandidate(null); };
  const drift = c?.drift || [];
  return (
    <Sheet open={!!c} onClose={close} scrimCloses={!B.busy} title="Restore Batch" detent="content"
      footer={<WriteButton job="pricing.restore" data-act="confirm-restore" busy={B.busy} onClick={B.doRestore}>Restore</WriteButton>}>
      {c && (
        <>
          <p className="nx-t-sub nx-l2" style={{ margin: "0 0 16px" }}>{c.record.label || c.batchId}: returns {plural(c.record.count, "product")} to the exact prices they held before the batch.</p>
          {drift.length > 0 && (
            <Group header={`${drift.length} ${drift.length === 1 ? "value was" : "values were"} changed again after this batch`} footer={<Warn text="Restoring overwrites those changes too." />}>
              {drift.slice(0, 8).map((d, i) => <Row key={i} title={<span className="nx-clip">{d.name || d.pid}</span>} sub={`${d.field === "stockPrice" ? "Stock" : "Retail"} is ${fmt(d.current)}, the batch set ${fmt(d.expected)}`} />)}
              {drift.length > 8 && <Row title={`+${drift.length - 8} more`} />}
            </Group>
          )}
        </>
      )}
    </Sheet>
  );
}
