// products.specials: Specials (C211, C212) (S145-REDESIGN, P21-pricing). Today's SpecialsTab, lifted word for word into
// useSpecialsEngine (components/admin/SpecialsTab.engine.jsx) and run once in SpecialsHost. Running specials can be ended,
// other products put on special; both show the preview sheet first and land as one batch (startSpecials / endSpecials).
import React from "react";
import { Button, Group, Page, Row, Search, Segmented, SkeletonRows } from "../kit";
import { CurrentAppRow, DateField, Field } from "../parts";
import { useSpecials } from "../hosts/P21-pricing.jsx";
import { ProductPic } from "./shared";
import { Note, Picked, PreviewSheet, ProductRow, Tick, fmt, mayWrite, plural } from "./P21-pricing-shared.jsx";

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
          <Picked text={`${adds} Selected`} onClear={() => S.setAddSelected(new Set())} />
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
    <Page title="Specials" under={<Search value={S.search} onChange={S.setSearch} placeholder="Find a product to put on special" />} stick={64} footer={foot}>
      <CurrentAppRow screen="products.specials" may={["specials.start", "specials.end"].map(mayWrite)} />
      {S.notice && <Note tone={S.notice.kind === "ok" ? "ok" : "bad"} onClose={() => S.setNotice(null)} testid="notice">{S.notice.text}</Note>}
      <Group header={`Running · ${S.active.length}`} footer="A special ends by itself, at the normal price, when new stock of it is received from a supplier. Otherwise end it here: the planned end date is a reminder only.">
        <Row button title="Refresh" data-act="refresh" onClick={S.refresh} />
      </Group>
      {S.specials === null ? <SkeletonRows n={3} photo={56} />
        : S.active.length === 0 ? <Group><Row title="No specials running." sub="Search above to put products on special." /></Group>
        : (
          <div>
            {S.active.map((e) => {
              const on = S.endSelected.has(e.pid), late = S.overdue(e);
              return (
                <ProductRow key={e.pid} on={on} act="tick-end" openLabel={`End special on ${e.name || e.pid}`} onOpen={() => S.toggleEnd(e.pid)}
                  tick={<Tick on={on} label={`End special on ${e.name || e.pid}`} onChange={() => S.toggleEnd(e.pid)} />}
                  photo={<ProductPic product={S.liveById.get(e.pid) || { id: e.pid, photoUrl: e.photoUrl }} size={56} />}
                  title={e.name}
                  sub={<>Started {day(e.startedAt)}{e.startedByEmail ? ` by ${e.startedByEmail}` : ""}{e.plannedEndAt ? ` · planned end ${String(e.plannedEndAt).slice(0, 10)}` : ""}{late && <b className="nx-yellow"> · Overdue</b>}</>}
                  foot={<span className="nx-t-fn nx-num"><b className="nx-green">{fmt(e.price)}</b><span className="nx-l2"> · was {fmt(e.wasPrice)}</span></span>} />
              );
            })}
          </div>
        )}

      <Group header="Put Products on Special" footer="The normal price is kept and comes back exactly when the special ends.">
        <Row title={S.search.trim() ? (S.candidates.length ? plural(S.candidates.length, "match", "matches") : "No matching products.") : "Search above for the products."}
          sub={S.search.trim() && !S.candidates.length ? "Those already on special are hidden." : undefined} />
      </Group>
      <div>
        {S.candidates.map((p) => {
          const on = S.addSelected.has(p.id);
          return (
            <ProductRow key={p.id} product={p} on={on} act="tick-add" openLabel={`Select ${p.name || p.id}`} onOpen={() => S.toggleAdd(p.id)}
              tick={<Tick on={on} label={`Select ${p.name || p.id}`} onChange={() => S.toggleAdd(p.id)} />}
              title={p.name}
              right={<span className="nx-tag">{fmt(typeof p.retailPrice === "number" && p.retailPrice > 0 ? p.retailPrice : null)}</span>} />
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
