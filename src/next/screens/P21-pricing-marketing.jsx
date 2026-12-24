// products.marketing: Marketing Lists (C113-C115) (S145-REDESIGN, P21-pricing). Today's MarketingView, lifted word for word
// into useMarketingEngine (components/stock/MarketingView.engine.jsx) and run once in MarketingHost; one product's prices go
// through useMarketingPriceEditEngine (its PriceEditModal), the products.price.edit sheet here.
import React from "react";
import { asStoredPrice } from "../../utils/priceBatch";
import { useMarketingPriceEditEngine } from "../../components/stock/MarketingView.engine.jsx";
import { Button, Group, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow, Field } from "../parts";
import { useMarketing } from "../hosts/P21-pricing.jsx";
import { NOT_TESTED, Note, Picked, PreviewSheet, PriceFlagLine, ProductRow, Tick, WriteButton, fmt, gate, mayWrite, plural } from "./P21-pricing-shared.jsx";

const SKIPPED = " ⚠ The on-special check could not read /specials for this write.";

export function Marketing() {
  const M = useMarketing();
  if (!M) return <Page title="Marketing Lists"><SkeletonRows n={6} photo={56} /></Page>;
  const n = M.liveSelected.size, open = M.open;
  const lists = <Segmented label="List" options={M.lists.map((l) => [l.id, l.label, l.count])} value={open?.id} onChange={(id) => { M.setOpenListId(id); M.setSelected(new Set()); }} />;
  const foot = n > 0 && (
    <div className="nx-foot" data-testid="reprice-bar">
      <Picked text={`${n} Ticked`} onClear={() => M.setSelected(new Set())} />
      <Segmented label="Change" options={[["percent", "% Change"], ["absolute", "Set Price"]]} value={M.mode} onChange={M.setMode} />
      <div className="nx-form">
        {M.mode === "percent"
          ? <Field label="Change" placeholder="% e.g. -20" suffix="%" inputMode="decimal" value={M.percentDraft} onChange={M.setPercentDraft} data-testid="percent" />
          : <>
            <Field label="Stock" placeholder="Stock" prefix="R" inputMode="decimal" clear={false} value={M.stockDraft} onChange={M.setStockDraft} data-testid="stock" />
            <Field label="Retail" placeholder="Retail" prefix="R" inputMode="decimal" clear={false} value={M.retailDraft} onChange={M.setRetailDraft} data-testid="retail" />
          </>}
      </div>
      <Button data-act="preview" onClick={M.openPreview}>Preview</Button>
    </div>
  );

  return (
    <Page title="Marketing Lists" under={lists} stick={52} footer={foot}>
      <CurrentAppRow screen="products.marketing" may={["marketing.remove", "marketing.apply", "marketing.undo", "marketing.save"].map(mayWrite)} />
      <Group><Row title={open?.label} sub={`${open?.blurb || ""} · picked from Attention · tick to reprice`} /></Group>
      {M.guardDown && <Note tone="warn" action={{ text: "Try Again", act: "retry-guard", onClick: M.reloadSpecials }}>The on-special guard cannot read the specials list. Products on special are not marked here.</Note>}
      {M.error && <Note tone="bad">{M.error}</Note>}
      {M.notice && <Note tone={M.notice.kind === "ok" ? "ok" : "bad"} onClose={() => M.setNotice(null)} testid="notice">{M.notice.text}</Note>}
      {M.lastBatch && (
        <Note testid="undo-note" onClose={() => M.setLastBatch(null)} action={{ text: M.priceBusy ? "Undoing…" : "Undo", act: "undo", job: "marketing.undo", disabled: M.priceBusy, onClick: M.undoLastBatch }}>
          Prices changed on {plural(M.lastBatch.count, "product")}. Still undoable.
        </Note>
      )}

      {!M.ready ? <SkeletonRows n={6} photo={56} />
        : M.contents.length === 0 ? <State icon="megaphone" title={`Nothing in ${open?.label} Yet`} text="Pick products with the ✚ on any card in Attention." />
        : (
          <div>
            {M.contents.map((c) => {
              const onSpecial = !!(M.specials || {})[c.id], on = M.liveSelected.has(c.id), can = M.selectable(c);
              const retail = c.product ? asStoredPrice(c.product.retailPrice) : null, stock = c.product ? asStoredPrice(c.product.stockPrice) : null;
              return (
                <ProductRow key={c.id} product={c.product || { id: c.id, photoUrl: c.photo }} on={on}
                  act="edit-price" openLabel={`Edit the price of ${c.name}`} onOpen={c.missing ? undefined : () => M.setEditTarget(c.product)}
                  tick={can ? <Tick on={on} label={`Select ${c.name}`} onChange={() => M.toggleSelect(c.id)} /> : <Tick on={false} disabled label={`${c.name}: cannot be repriced here`} onChange={() => {}} />}
                  title={c.missing ? "Removed from catalogue" : c.name}
                  sub={c.missing ? <span className="nx-yellow">{c.id}</span> : <><b className={retail !== null ? undefined : "nx-yellow"}>{retail !== null ? fmt(retail) : "No price"}</b> · stock {fmt(stock)}{onSpecial && <b className="nx-green"> · On Special</b>}</>}
                  right={<>
                    {!mayWrite("marketing.remove") && <span className="nx-t-fn nx-l2" data-untested="marketing.remove">{NOT_TESTED}</span>}
                    <IconButton icon="close" size={18} label={mayWrite("marketing.remove") ? `Remove from ${open.label}` : `Remove from ${open.label}: ${NOT_TESTED}`} data-act="remove" data-job="marketing.remove" disabled={M.busy || !mayWrite("marketing.remove")} onClick={gate("marketing.remove", () => M.removeItem(c.id))} />
                  </>} />
              );
            })}
          </div>
        )}

      <PreviewSheet job="marketing.apply" open={M.previewOpen} title={M.mode === "percent" ? `Apply ${M.percentDraft.trim()}% to ${M.plan?.count ?? 0} products` : "Set prices"}
        plan={M.plan?.ok ? M.plan : null} busy={M.priceBusy} confirmLabel="Apply" onConfirm={M.applyPlan} onCancel={() => M.setPreviewOpen(false)} />
      {M.editTarget && <PriceEdit key={M.editTarget.id} M={M} />}
    </Page>
  );
}

/** products.price.edit from Marketing: the same props MarketingView gives its PriceEditModal, and the same onSaved. */
function PriceEdit({ M }) {
  const t = M.editTarget;
  const E = useMarketingPriceEditEngine({
    product: t,
    getCurrent: () => M.productsById[t.id] || t,
    onSpecial: !!(M.specials || {})[t.id],
    onClose: () => M.setEditTarget(null),
    onSaved: (msg, skipped) => {
      M.setEditTarget(null);
      if (skipped) M.setGuardDown(true);
      M.setNotice({ kind: "ok", text: msg + (skipped ? SKIPPED : "") });
    },
  });
  const onSpecial = !!(M.specials || {})[t.id];
  const close = () => { if (!E.saving) M.setEditTarget(null); };
  return (
    <Sheet open onClose={close} scrimCloses={!E.saving} title="Edit Price" detent="content" label={`Edit price: ${t.name || t.id}`}
      footer={<WriteButton job="marketing.save" data-act="save-price" busy={E.saving} onClick={E.save}>Save</WriteButton>}>
      <ProductRow product={t} title={<span className="nx-t-h">{t.name}</span>} sub={onSpecial ? <span className="nx-green">On special: retail is the special price. End the special to change the normal price.</span> : undefined} />
      <Group footer={E.err ? <Warn text={E.err} /> : <PriceFlagLine pid={t.id} categoryKey={t.categoryKey} stockPrice={E.stockDraft} retailPrice={E.retailDraft} />}>
        <Field label="Stock Price" prefix="R" inputMode="decimal" value={E.stockDraft} onChange={E.setStockDraft} onEnter={mayWrite("marketing.save") ? gate("marketing.save", E.save) : undefined} disabled={E.saving} data-testid="stock-price" />
        <Field label="Retail Price" prefix="R" inputMode="decimal" value={E.retailDraft} onChange={E.setRetailDraft} onEnter={mayWrite("marketing.save") ? gate("marketing.save", E.save) : undefined} disabled={E.saving} data-testid="retail-price" />
      </Group>
      {E.err && <PriceFlagLine pid={t.id} categoryKey={t.categoryKey} stockPrice={E.stockDraft} retailPrice={E.retailDraft} />}
    </Sheet>
  );
}
