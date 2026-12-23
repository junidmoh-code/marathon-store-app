// products.specials: Specials (C211, C212) (S145-REDESIGN, P21-pricing). Today's SpecialsTab, lifted word for word into
// useSpecialsEngine (components/admin/SpecialsTab.engine.jsx) and run once in SpecialsHost. Running specials can be ended,
// other products put on special; both show the preview sheet first and land as one batch (startSpecials / endSpecials).
import React from "react";
import { Button, Group, Page, Row, Search, Segmented, SkeletonRows } from "../kit";
import { DateField, Field } from "../parts";
import { useSpecials } from "../hosts/P21-pricing.jsx";
import { ProductPic } from "./shared";
import { Note, PreviewSheet, ProductRow, Tick, fmt, plural } from "./P21-pricing-shared.jsx";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString() : "—");

export function Specials() {
  const S = useSpecials();
  if (!S) return <Page title="Specials"><SkeletonRows n={6} photo={56} /></Page>;
  const ends = S.endSelected.size, adds = S.addSelected.size;
  const foot = (ends > 0 || adds > 0) && (
    <div className="nx-foot" data-testid="specials-bar">
      {ends > 0 && <Button kind="red" data-act="end" disabled={S.busy} onClick={S.openEndPreview}>End Special on {plural(ends, "Product")}…</Button>}
      {adds > 0 && (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span className="nx-t-h nx-num" style={{ flex: 1 }}>{adds} Selected</span>
            <button type="button" className="nx-cap nx-cap--grey" data-act="clear" onClick={() => S.setAddSelected(new Set())}>Clear</button>
          </div>
          <span className="nx-t-fn nx-l2 nx-clip">{S.selectedProducts.slice(0, 4).map((p) => (p.name || "").slice(0, 22)).join(" · ")}{adds > 4 ? ` · +${adds - 4} more` : ""}</span>
          <Segmented label="Special price" options={[["percent", "% Off"], ["absolute", "Sale Price"]]} value={S.mode} onChange={S.setMode} />
          <div className="nx-form">
            {S.mode === "percent"
              ? <Field label="" placeholder="% off, e.g. 20" suffix="%" inputMode="decimal" value={S.percentDraft} onChange={S.setPercentDraft} data-testid="percent" />
              : <Field label="" placeholder="Sale price" prefix="R" inputMode="decimal" value={S.priceDraft} onChange={S.setPriceDraft} data-testid="price" />}
            <DateField label="Planned End" value={S.plannedEnd} onChange={S.setPlannedEnd} clear />
          </div>
          <Button data-act="preview" onClick={S.openStartPreview}>Preview</Button>
        </>
      )}
    </div>
  );

  return (
    <Page title="Specials" footer={foot}>
      {S.notice && <Note tone={S.notice.kind === "ok" ? "ok" : "bad"} onClose={() => S.setNotice(null)} testid="notice">{S.notice.text}</Note>}
      <Group header={`Running · ${S.active.length}`} footer="A special ends by itself, at the normal price, when new stock of it is received from a supplier. Otherwise end it here: the planned end date is a reminder only.">
        <Row button title="Refresh" data-act="refresh" onClick={S.refresh} />
      </Group>
      {S.specials === null ? <SkeletonRows n={3} photo={56} />
        : S.active.length === 0 ? <p className="nx-t-sub nx-l2" style={{ margin: "0 16px 28px" }}>No specials running. Search below to put products on special.</p>
        : (
          <div style={{ marginBottom: 28 }}>
            {S.active.map((e) => {
              const on = S.endSelected.has(e.pid), late = S.overdue(e);
              return (
                <ProductRow key={e.pid} on={on} act="tick-end" openLabel={`End special on ${e.name || e.pid}`} onOpen={() => S.toggleEnd(e.pid)}
                  tick={<Tick on={on} label={`End special on ${e.name || e.pid}`} onChange={() => S.toggleEnd(e.pid)} />}
                  photo={<ProductPic product={S.liveById.get(e.pid) || { id: e.pid, photoUrl: e.photoUrl }} size={56} />}
                  title={e.name}
                  sub={<>Started {day(e.startedAt)}{e.startedByEmail ? ` by ${e.startedByEmail}` : ""}{e.plannedEndAt ? ` · planned end ${String(e.plannedEndAt).slice(0, 10)}` : ""}{late && <b className="nx-yellow"> · Overdue</b>}</>}
                  right={<span className="nx-num" style={{ flex: "none", textAlign: "right" }}><b className="nx-green">{fmt(e.price)}</b><br /><span className="nx-t-fn nx-l2" style={{ textDecoration: "line-through" }}>{fmt(e.wasPrice)}</span></span>} />
              );
            })}
          </div>
        )}

      <h2 className="nx-t-t3" style={{ margin: "8px var(--m-side) 2px" }}>Put Products on Special</h2>
      <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 4px" }}>The normal price is kept and comes back exactly when the special ends.</p>
      <div className="nx-under"><Search value={S.search} onChange={S.setSearch} placeholder="Name, SKU or barcode" /></div>
      {S.search.trim() && S.candidates.length === 0 && <p className="nx-t-sub nx-l2" style={{ margin: "8px 16px 20px" }}>No matching products. Those already on special are hidden.</p>}
      <div style={{ paddingBottom: 24 }}>
        {S.candidates.map((p) => {
          const on = S.addSelected.has(p.id);
          return (
            <ProductRow key={p.id} product={p} on={on} act="tick-add" openLabel={`Select ${p.name || p.id}`} onOpen={() => S.toggleAdd(p.id)}
              tick={<Tick on={on} label={`Select ${p.name || p.id}`} onChange={() => S.toggleAdd(p.id)} />}
              title={p.name}
              right={<span className="nx-num nx-l2" style={{ flex: "none" }}>{fmt(typeof p.retailPrice === "number" && p.retailPrice > 0 ? p.retailPrice : null)}</span>} />
          );
        })}
      </div>

      <PreviewSheet job="specials.start" open={!!S.startPreview}
        title={S.mode === "percent" ? `Start special: ${S.percentDraft.trim()}% off` : `Start special at ${fmt(Number(S.priceDraft))}`}
        subtitle={S.plannedEnd.trim() ? `Planned end ${S.plannedEnd.trim()} (reminder only)` : "No planned end: runs until you end it"}
        plan={S.startPreview} busy={S.busy} confirmLabel="Start Special" onConfirm={S.doStart} onCancel={() => S.setStartPreview(null)} />
      <PreviewSheet job="specials.end" open={!!S.endPreview} title="End special: normal prices come back"
        plan={S.endPreview} busy={S.busy} confirmLabel="End Special" onConfirm={S.doEnd} onCancel={() => S.setEndPreview(null)} />
    </Page>
  );
}
