// Concrete Products and All Products (S145-REDESIGN, P22).
// products.concrete: today #concrete-products (ConcreteProductsCard), for whoever may verify Concrete (owner, stockRole admin).
// products.concrete.all: today Product Admin > All products (AllProductsList): every product admin may look, only canVerify may change.
// Lists, filters, saves and Undo are the old screens' (their .engine.jsx); this file only draws them.
import React, { useEffect, useState } from "react";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { Plates } from "./P22-photos-styles";
import { topCategory } from "../../utils/productCategory";
import { isConcreteProduct, isOnConcrete, needsBrandCheck } from "../../utils/concreteListing";
import { subcategoryOf, CARD_PAGE } from "../../components/concrete/ConcreteProductsCard.engine.jsx";
import { PAGE } from "../../components/concrete/AllProductsList.engine.jsx";
import { Chips } from "./P22-photos-chips";
import { Alert, Button, Group, Icon, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, Switch, Warn, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic } from "./shared";
import { useConcrete, useConcreteAll } from "../hosts/P22-photos.jsx";
import { NOT_TESTED, Untested, anyOff, gate, mayWrite } from "./P22-photos-live";
import { CONCRETE_SHOW, REMOVE_CONCRETE } from "./P22-photos-more";
const offNote = (what) => <div style={{ padding: "0 var(--m-side) 10px" }}><Warn text={`${NOT_TESTED}. ${what} stays off here until this screen's same-writes test passes.`} /></div>;

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function ConcreteProducts() {
  // The Concrete plates (C299/C300) live here (homes.tsv), shown only to the owner, as on House Styles today.
  const app = useRoot(), front = useNav().tab === "products", [plates, setPlates] = useState(false);
  const E = useConcrete();
  // The old card's Undo bar (6 s), as the app's one message at the top.
  const t = E?.toast;
  useEffect(() => {
    if (!t || !E) return;
    showToast({ icon: "check", text: `${t.name} ${t.on ? "is now Concrete-only." : "is back on Marathon."}`, action: { text: "Undo", onClick: () => { if (!mayWrite("concrete.flip")) return; showToast(null); E.flip(t.product, !t.on, { fromUndo: true }); } } }, 6000);
  }, [t]);   // eslint-disable-line react-hooks/exhaustive-deps
  const under = E && (
    <>
      <Search value={E.q} onChange={(v) => { E.setQ(v); E.resetPage(); }} placeholder="Search name, code, barcode" />
      <Segmented label="Show" options={[["all", "All"], ["on", "On"], ["off", "Off"]]} value={E.mode} onChange={(v) => { E.setMode(v); E.resetPage(); }} />
    </>
  );
  if (!E) return <Page title="Concrete Products"><SkeletonRows n={6} photo={56} /></Page>;
  return (
    <Page title="Concrete Products" under={under} context={<div className="nx-t-sub nx-l2">Switch on = Concrete-only (sold on the Concrete website only) · {E.onCount} on</div>}>
      {anyOff("concrete.flip", "concrete.confirm-brand") && offNote("The Concrete switch")}
      <CurrentAppRow screen="products.concrete" may={["concrete.flip", "concrete.confirm-brand"].map((j) => mayWrite(j))} />
      {app?.isSuperAdmin === true && <Group><Row title="Concrete Plates" sub="The fixed backgrounds every Concrete photo uses" icon="photos" chevron data-act="open-plates" onClick={() => setPlates(true)} /></Group>}
      <Sheet open={plates && front && app?.isSuperAdmin === true} onClose={() => setPlates(false)} title="Concrete Plates" detent="large">
        {plates && front && app?.isSuperAdmin === true && <Plates off={anyOff("plates.upload", "plates.approve", "plates.make", "plates.test", "plates.discard")} />}
      </Sheet>
      <Group footer={E.err ? <Warn text={E.err} /> : `${plural(E.list.length, "product")}`}>
        <Chips label="Category" value={E.category} onChange={(v) => { E.setCategory(v); E.setSub("all"); E.resetPage(); }}
          options={E.cats.map((c) => [c, c === "all" ? "Every category" : c])} />
        <Chips label="Subcategory" value={E.sub} onChange={(v) => { E.setSub(v); E.resetPage(); }}
          options={E.subs.map((s) => [s, s === "all" ? "Every subcategory" : s])} />
      </Group>
      {!E.list.length ? <State icon="search" title="Nothing Matches" text="Try another search or filter." />
        : <div>
          {E.page.map((p) => {
            const on = p.id in E.overrides ? E.overrides[p.id] : isConcreteProduct(p);
            const unconfirmed = on && isConcreteProduct(p) && needsBrandCheck(p, p.id);
            return (
              <div key={p.id} className="nx-item" data-pid={p.id} style={{ "--nx-ph": "56px" }}>
                <ProductPic product={p} size={56} />
                <span className="nx-row__t">
                  <span className="nx-clip2">{p.name || p.id}</span>
                  <span className="nx-t-fn nx-l2 nx-clip">{topCategory(p)} · {subcategoryOf(p, E.registry)}</span>
                  {unconfirmed && <button type="button" className="nx-live nx-t-fn nx-yellow" data-act="confirm-brand" disabled={!!E.busy[p.id] || !mayWrite("concrete.confirm-brand")} onClick={gate("concrete.confirm-brand", () => E.confirm(p))} style={{ minHeight: 44, textAlign: "left", fontWeight: 600 }}>Brand not confirmed yet. Tap to confirm</button>}
                  {unconfirmed && <Untested job="concrete.confirm-brand" />}
                  <Untested job="concrete.flip" />
                </span>
                <span className="nx-live" style={{ display: "grid", placeItems: "center", minWidth: 51, minHeight: 44 }}>
                  <Switch on={on} disabled={!!E.busy[p.id] || !mayWrite("concrete.flip")} label={`Concrete only: ${p.name || p.id}`} onChange={gate("concrete.flip", (next) => E.flip(p, next))} />
                </span>
              </div>
            );
          })}
          {E.shown < E.list.length && <div ref={E.sentinel} style={{ padding: "8px var(--m-side)" }}><Button kind="grey" onClick={() => E.setShown((n) => n + CARD_PAGE)}>Show More ({E.list.length - E.shown} left)</Button></div>}
        </div>}
    </Page>
  );
}

export function ConcreteAllProducts() {
  const E = useConcreteAll();
  if (!E) return <Page title="All Products"><SkeletonRows n={6} photo={48} /></Page>;
  const c = E.confirm;
  const bar = E.selected.size > 0 && E.canVerify && (
    <div className="nx-foot" style={{ display: "grid", gap: 8 }}>
      <div className="nx-t-fn nx-l2" style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
        <b className="nx-clip">{E.selected.size} selected</b>
        <span style={{ display: "flex", gap: 4 }}>
          <button type="button" className="nx-cap nx-cap--grey nx-live" onClick={() => E.setSelected(new Set(E.page.map((p) => p.id)))}>Select Shown</button>
          <button type="button" className="nx-cap nx-cap--grey nx-live" onClick={() => E.setSelected(new Set())}>Clear</button>
        </span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <div><Button kind="grey" data-act="remove-concrete" disabled={E.busy || !mayWrite("concrete.all")} onClick={gate("concrete.all", () => E.setConfirm({ on: false, ids: [...E.selected] }))}>{REMOVE_CONCRETE}</Button><Untested job="concrete.all" /></div>
        <div><Button data-act="add-concrete" disabled={E.busy || !mayWrite("concrete.all")} onClick={gate("concrete.all", () => E.setConfirm({ on: true, ids: [...E.selected] }))}>Add to Concrete</Button><Untested job="concrete.all" /></div>
      </div>
    </div>
  );
  const under = (
    <>
      <Search value={E.q} onChange={(v) => { E.setQ(v); E.setShown(PAGE); }} placeholder="Search name, code, barcode" />
      <Segmented label="Show" options={CONCRETE_SHOW} value={E.concrete} onChange={(v) => { E.setConcrete(v); E.setShown(PAGE); }} />
    </>
  );
  return (
    <Page title="All Products" under={under} footer={bar}>
      {E.canVerify && !mayWrite("concrete.all") && offNote("Adding to or removing from Concrete")}
      {E.canVerify && <CurrentAppRow screen="products.list" may={[mayWrite("concrete.all")]} />}
      <Group footer={!E.canVerify ? "Only the owner or a stock admin can change which products are Concrete-only." : E.msg ? (E.msg.ok ? E.msg.text : <Warn text={E.msg.text} />) : `${plural(E.list.length, "product")}`}>
        <Chips label="Category" value={E.category} onChange={(v) => { E.setCategory(v); E.setShown(PAGE); }} options={E.cats.map((x) => [x, x === "all" ? "All" : x])} />
      </Group>
      {!E.list.length ? <State icon="search" title="No Results" text="Nothing matches this search and filter." />
        : <div>
          {E.page.map((p) => {
            const on = isOnConcrete(p), sel = E.selected.has(p.id);
            return (
              <div key={p.id} className="nx-item" style={{ "--nx-ph": "48px" }}>
                <button type="button" className="nx-item__tap" aria-pressed={sel} aria-label={`${sel ? "Unselect" : "Select"} ${p.name || p.id}`} onClick={() => E.toggleSel(p.id)} />
                <Icon name="check" size={20} className="nx-amber" style={{ visibility: sel ? "visible" : "hidden", flex: "none" }} /><ProductPic product={p} size={48} />
                <span className="nx-row__t">
                  <span className="nx-clip">{p.name || p.id}</span>
                  <span className="nx-t-fn nx-l2 nx-clip">{topCategory(p)}{p.brand ? ` · ${p.brand}` : ""}</span>
                  {E.canVerify && <Untested job="concrete.all" />}
                </span>
                <span className="nx-live" style={{ display: "grid", placeItems: "center", minWidth: 51, minHeight: 44 }}>
                  <Switch on={on} disabled={E.busy || !E.canVerify || !mayWrite("concrete.all")} label={`Concrete only: ${p.name || p.id}`} onChange={gate("concrete.all", (next) => E.run([p.id], next))} />
                </span>
              </div>
            );
          })}
          {E.shown < E.list.length && <div style={{ padding: "8px var(--m-side)" }}><Button kind="grey" onClick={() => E.setShown((n) => n + PAGE)}>Show More ({E.list.length - E.shown} left)</Button></div>}
        </div>}
      <Alert open={!!c} title={c ? `${c.on ? "Add" : "Remove"} ${plural(c.ids.length, "product")} ${c.on ? "to" : "from"} Concrete?` : ""}
        message={c ? (c.on
          ? "They become Concrete-only: they come off marathonclub.co.za (within a couple of minutes, in trading hours) and appear in the Concrete publishing tab, ready to publish. Missing Products lists them under Concrete."
          : "They go back to Marathon. Any that are live on the Concrete store are switched off there. Marathon does not republish them by itself: publish them from the Marathon tab.") : ""}
        buttons={[{ text: "Cancel", disabled: E.busy, onClick: () => { if (!E.busy) E.setConfirm(null); } },
          { text: !mayWrite("concrete.all") ? NOT_TESTED : E.busy ? "Saving…" : c ? `Yes, ${c.on ? "Add" : "Remove"} ${c.ids.length}` : "", bold: true, disabled: E.busy || !mayWrite("concrete.all"), onClick: gate("concrete.all", () => E.run(c.ids, c.on)) }]} />
    </Page>
  );
}
