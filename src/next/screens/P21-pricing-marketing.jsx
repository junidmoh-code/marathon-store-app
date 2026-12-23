// products.marketing: Marketing Lists (C113-C115) (S145-REDESIGN, P21-pricing). Today's MarketingView, lifted word for word
// into useMarketingEngine (components/stock/MarketingView.engine.jsx) and run once in MarketingHost; one product's prices go
// through useMarketingPriceEditEngine (its PriceEditModal), the products.price.edit sheet here.
import React from "react";
import { asStoredPrice } from "../../utils/priceBatch";
import { useMarketingPriceEditEngine } from "../../components/stock/MarketingView.engine.jsx";
import { Button, Group, IconButton, Page, Segmented, Sheet, SkeletonRows, State, Warn } from "../kit";
import { Field } from "../parts";
import { useMarketing } from "../hosts/P21-pricing.jsx";
import { ProductPic } from "./shared";
import { NOT_TESTED, Note, PreviewSheet, PriceFlagLine, ProductRow, Tick, WriteButton, fmt, live, plural } from "./P21-pricing-shared.jsx";

const SKIPPED = " ⚠ The on-special check could not read /specials for this write.";

export function Marketing() {
  const M = useMarketing();
  if (!M) return <Page title="Marketing Lists"><SkeletonRows n={6} photo={56} /></Page>;
  const n = M.liveSelected.size, open = M.open;
  const lists = <Segmented label="List" options={M.lists.map((l) => [l.id, l.label, l.count])} value={open?.id} onChange={(id) => { M.setOpenListId(id); M.setSelected(new Set()); }} />;
  const foot = n > 0 && (
    <div className="nx-foot" data-testid="reprice-bar">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span className="nx-t-h nx-num" style={{ flex: 1 }}>{n} Ticked</span><button type="button" className="nx-cap nx-cap--grey" data-act="clear" onClick={() => M.setSelected(new Set())}>Clear</button></div>
      <Segmented label="Change" options={[["percent", "% Change"], ["absolute", "Set Price"]]} value={M.mode} onChange={M.setMode} />
      {M.mode === "percent"
        ? <div className="nx-form"><Field label="" placeholder="% e.g. -20" aria-label="Percentage change" suffix="%" inputMode="decimal" value={M.percentDraft} onChange={M.setPercentDraft} data-testid="percent" /></div>
        : (
          <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8 }}>
            <div className="nx-form"><Field label="" placeholder="Stock" aria-label="New stock price" prefix="R" inputMode="decimal" clear={false} value={M.stockDraft} onChange={M.setStockDraft} data-testid="stock" /></div>
            <div className="nx-form"><Field label="" placeholder="Retail" aria-label="New retail price" prefix="R" inputMode="decimal" clear={false} value={M.retailDraft} onChange={M.setRetailDraft} data-testid="retail" /></div>
          </div>
        )}
      <Button data-act="preview" onClick={M.openPreview}>Preview</Button>
    </div>
  );

  return (
    <Page title="Marketing Lists" under={lists} stick={52} footer={foot}>
      <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 12px" }}>{open?.blurb} · picked from Attention · tick to reprice</p>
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
                  tick={can ? <Tick on={on} label={`Select ${c.name}`} onChange={() => M.toggleSelect(c.id)} /> : <span style={{ width: 22, flex: "none" }} />}
                  title={c.missing ? "Removed from catalogue" : c.name}
                  sub={c.missing ? <span className="nx-yellow">{c.id}</span> : <><b className={retail !== null ? undefined : "nx-yellow"}>{retail !== null ? fmt(retail) : "No price"}</b> · stock {fmt(stock)}{onSpecial && <b className="nx-green"> · On Special</b>}</>}
                  right={<IconButton icon="close" size={18} label={live("marketing.remove") ? `Remove from ${open.label}` : `Remove from ${open.label}: ${NOT_TESTED}`} data-act="remove" data-job="marketing.remove" disabled={M.busy || !live("marketing.remove")} onClick={() => M.removeItem(c.id)} style={{ color: "var(--m-l2)", marginRight: -10 }} />} />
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
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "0 0 16px" }}>
        <ProductPic product={t} size={48} />
        <span className="nx-row__t"><span className="nx-t-h nx-clip2">{t.name}</span>{onSpecial && <span className="nx-t-fn nx-green">On special: retail is the special price. End the special to change the normal price.</span>}</span>
      </div>
      <Group footer={E.err ? <Warn text={E.err} /> : <PriceFlagLine pid={t.id} categoryKey={t.categoryKey} stockPrice={E.stockDraft} retailPrice={E.retailDraft} />}>
        <Field label="Stock Price" prefix="R" inputMode="decimal" value={E.stockDraft} onChange={E.setStockDraft} onEnter={live("marketing.save") ? E.save : undefined} disabled={E.saving} data-testid="stock-price" />
        <Field label="Retail Price" prefix="R" inputMode="decimal" value={E.retailDraft} onChange={E.setRetailDraft} onEnter={live("marketing.save") ? E.save : undefined} disabled={E.saving} data-testid="retail-price" />
      </Group>
      {E.err && <PriceFlagLine pid={t.id} categoryKey={t.categoryKey} stockPrice={E.stockDraft} retailPrice={E.retailDraft} />}
    </Sheet>
  );
}
