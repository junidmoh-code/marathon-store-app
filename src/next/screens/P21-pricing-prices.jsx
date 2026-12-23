// products.prices: Missing Prices (A021-A024, C205), and its price sheet products.price.edit (A022) (S145-REDESIGN, P21-pricing).
// Everything is today's MissingPricesTab, lifted word for word into useMissingPricesEngine (engine/missingPrices.jsx) and
// run once in MissingPricesHost. One product: Save and Next goes through saveMissingPrice; many: the preview sheet shows
// every change first, then applyPriceBatch writes it as one batch that Undo restores (restorePriceBatch).
import React, { useState } from "react";
import { needsCost, needsRetail, createdAt, updatedAt } from "../../utils/missingPrices";
import { ActionSheet, Button, Group, IconButton, Menu, Page, Row, Search, Sheet, SkeletonRows, State } from "../kit";
import { Field } from "../parts";
import { useMissingPrices } from "../hosts/P21-pricing.jsx";
import { Photos, ProductPic } from "./shared";
import { Note, Pager, PreviewSheet, PriceFlagLine, ProductRow, Tick, WriteButton, live, plural } from "./P21-pricing-shared.jsx";

const missingWord = (p) => (needsCost(p) && needsRetail(p) ? "No Cost or Retail" : needsCost(p) ? "No Cost" : "No Retail");

export function MissingPrices() {
  const M = useMissingPrices(); const [filters, setFilters] = useState(false);
  if (!M) return <Page title="Missing Prices"><SkeletonRows n={8} photo={56} /></Page>;
  const label = (M.CATEGORY_FILTERS.find(([k]) => k === M.filter) || [])[1] || "All";
  const sel = M.liveSelected.size;

  const sort = <Menu label="Sort" icon="updown" items={[["newest", "Newest First"], ["oldest", "Oldest First"]].map(([k, t]) => ({ text: t, icon: M.sort === k ? "check" : undefined, onClick: () => { M.setSort(k); M.setPage(1); } }))} />;
  const search = (
    <Search value={M.search} onChange={(t) => { M.setSearch(t); M.setPage(1); }} placeholder="Name, SKU or barcode">
      <IconButton icon="sliders" label={`Show: ${label}`} data-on={M.filter !== "all" ? "" : undefined} data-act="filter" onClick={() => setFilters(true)} />
    </Search>
  );
  const foot = sel > 0 && (
    <div className="nx-foot" data-testid="bulk-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-h nx-num" style={{ flex: 1 }}>{sel} Selected</span><button type="button" className="nx-cap nx-cap--grey" data-act="clear" onClick={() => M.setSelected(new Set())}>Clear</button></div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8 }}>
        <div className="nx-form"><Field label="" placeholder="Stock price" prefix="R" inputMode="decimal" clear={false} value={M.bulkStock} onChange={M.setBulkStock} data-testid="bulk-stock" /></div>
        <div className="nx-form"><Field label="" placeholder="Retail price" prefix="R" inputMode="decimal" clear={false} value={M.bulkRetail} onChange={M.setBulkRetail} data-testid="bulk-retail" /></div>
      </div>
      <Button data-act="preview" onClick={M.openBulkPreview}>Preview</Button>
    </div>
  );

  return (
    <Page title="Missing Prices" trail={sort} under={search} stick={64} footer={foot}>
      {M.lastBatch && (
        <Note testid="undo-note" onClose={() => M.setLastBatch(null)} action={{ text: M.bulkBusy ? "Undoing…" : "Undo", act: "undo", job: "prices.undo", disabled: M.bulkBusy, onClick: M.undoLastBatch }}>
          Prices applied to {plural(M.lastBatch.count, "product")}.
        </Note>
      )}
      {M.empty === "loading" ? <SkeletonRows n={8} photo={56} />
        : M.empty === "noMatch" ? <State icon="search" title="No Results" text="Nothing here matches. Other products still need a price: show All or clear the search." />
        : M.empty ? <State icon="check" title="All Products Have Prices" />
        : (
          <>
            <Group header={`${label} · ${plural(M.list.length, "product")} without a price`} footer="Saving opens the next one by itself. Tick several to give them all one price.">
              <Row button title={M.pageAllSelected ? "Unselect This Page" : "Select This Page"} data-act="select-page" onClick={M.togglePage} />
            </Group>
            <div>
              {M.pageItems.map((p) => {
                const on = M.liveSelected.has(p.id);
                return (
                  <ProductRow key={p.id} product={p} on={on} act="edit" openLabel={`Set the price of ${p.name || p.id}`} onOpen={() => M.openEdit(p)}
                    tick={<Tick on={on} label={`Select ${p.name || p.id}`} onChange={() => M.toggleSelect(p.id)} />}
                    title={p.name}
                    sub={`${p.brand ? `${p.brand} · ` : ""}${p.category || "—"} · SKU ${p.sku || "—"}`}
                    foot={<span className="nx-t-c1 nx-l3">Created {M.fmtDate(createdAt(p))} · Updated {M.fmtDate(updatedAt(p))}</span>}
                    right={<span className="nx-t-fn nx-amber" style={{ flex: "none", textAlign: "right", maxWidth: 76 }}>{missingWord(p)}</span>} />
                );
              })}
            </div>
            <Pager page={M.page} totalPages={M.totalPages} onPage={M.setPage} note={plural(M.list.length, "product")} />
          </>
        )}

      <ActionSheet open={filters} onClose={() => setFilters(false)} title="Show"
        items={M.CATEGORY_FILTERS.map(([k, l]) => ({ key: k, text: `${l} (${M.summary[k] ?? 0})`, check: M.filter === k, onClick: () => { M.setFilter(k); M.setPage(1); } }))} />
      <PriceSheet M={M} />
      <Photos photos={M.photoView ? [M.photoView.url] : null} onClose={() => M.setPhotoView(null)} />
      <PreviewSheet job="prices.fill" open={M.bulkPreviewOpen} title="Fill Missing Prices"
        subtitle={[M.bulkStock.trim() && `Stock R${M.bulkStock.trim()}`, M.bulkRetail.trim() && `Retail R${M.bulkRetail.trim()}`].filter(Boolean).join(" · ")}
        plan={M.bulkPlan?.ok ? M.bulkPlan : null} overwrite={M.bulkOverwrite} onOverwriteChange={M.setBulkOverwrite} busy={M.bulkBusy}
        confirmLabel="Apply" onConfirm={M.applyBulkFill} onCancel={() => M.setBulkPreviewOpen(false)} />
    </Page>
  );
}

/** products.price.edit: only the price(s) this product is missing; Enter or Save and Next saves and opens the next one. */
function PriceSheet({ M }) {
  const p = M.editProduct;
  return (
    <Sheet open={!!p} onClose={() => M.setEditProduct(null)} title="Set Price" detent="content" label="Set price"
      footer={<WriteButton job="prices.save" data-act="save-next" busy={M.saving} onClick={M.savePrice}>Save and Next</WriteButton>}>
      {p && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 0 16px" }}>
            {p.photoUrl
              ? <button type="button" aria-label="Show the photo large" data-act="photo" onClick={() => M.setPhotoView({ url: p.photoUrl, name: p.name })} style={{ borderRadius: 10 }}><ProductPic product={p} size={56} /></button>
              : <ProductPic product={p} size={56} />}
            <span className="nx-row__t"><span className="nx-t-h nx-clip2">{p.name}</span><span className="nx-t-fn nx-l2 nx-clip">{p.brand ? `${p.brand} · ` : ""}{p.category || "—"}</span></span>
          </div>
          <Group header="Pricing (ZAR)" footer={<PriceFlagLine pid={p.id} categoryKey={p.categoryKey} stockPrice={M.costDraft} retailPrice={M.retailDraft} />}>
            {needsCost(p) && <Field key={`c${p.id}`} label="Stock Price" prefix="R" inputMode="decimal" placeholder="0.00" value={M.costDraft} onChange={M.setCostDraft} onEnter={live("prices.save") ? M.savePrice : undefined} autoFocus data-testid="cost" />}
            {needsRetail(p) && <Field key={`r${p.id}`} label="Retail Price" prefix="R" inputMode="decimal" placeholder="0.00" value={M.retailDraft} onChange={M.setRetailDraft} onEnter={live("prices.save") ? M.savePrice : undefined} autoFocus={!needsCost(p)} data-testid="retail" />}
          </Group>
        </>
      )}
    </Sheet>
  );
}
