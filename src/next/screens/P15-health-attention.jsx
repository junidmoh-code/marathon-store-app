// ─── ATTENTION: LOW, OVER, DEAD (P15-health) ─────────────────────────────────
// Today: src/components/stock/AttentionView.jsx. Its first part (reads, filter state, rows, totals, paging, the
// movement read for Dead Stock and its Refresh) is lifted word for word into AttentionView.engine.jsx as
// useAttentionEngine and runs in the host (hosts/P15-health.jsx) while this screen is open. Filing a product into
// Marketing or Display is useAddToListEngine, lifted from AddToList in the same way. This file only draws.
import React, { useEffect } from "react";
import { DEAD_MIN_STEPS, DEAD_WINDOWS, DEFAULT_DEAD_MIN, DEFAULT_LOW_STEP, DEFAULT_OVER_STEP, LOW_STEPS, OVER_STEPS, SORTS, VIEW_DEAD, VIEW_LOW, VIEW_OVER, findSort, findStep, locationBreakdown } from "../../components/stock/attentionCore";
import { PAGE, useAddToListEngine } from "../../components/stock/AttentionView.engine.jsx";
import { TOP_CATEGORIES, UNCATEGORIZED_TOP } from "../../utils/productCategory";
import { useAttention } from "../hosts/P15-health.jsx";
import { Button, Group, Icon, IconButton, Menu, Page, Row, Search, Segmented, Sheet, SkeletonRows, State, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic } from "./shared";
import { NotTested, mayWrite } from "./P15-health.jsx";

const fmt = (n) => new Intl.NumberFormat("en-ZA").format(n || 0);
const CATS = [{ id: "all", label: "All categories" }, ...[...TOP_CATEGORIES, UNCATEGORIZED_TOP].map((c) => ({ id: c, label: c }))];

/** A filter that shows its own value and opens its choices: the same two taps as today's picker. */
function Pick({ id, label, value, options, selected, onPick }) {
  return (
    <Menu label={`${label}: ${value}`} className="nx-cap nx-cap--grey" items={options.map((o) => ({ key: o.id, text: o.label, icon: o.id === selected ? "check" : undefined, onClick: () => onPick(o.id) }))}>
      <span data-pick={id} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span className="nx-l2" style={{ fontWeight: 400 }}>{label}</span>{value}<Icon name="down" size={12} /></span>
    </Menu>
  );
}

export function Attention() {
  const E = useAttention();
  const [open, setOpen] = React.useState(null);            // the row whose places and sizes are shown
  if (!E) return <Page title="Attention"><SkeletonRows n={7} photo={76} /></Page>;
  const { view, dead, busy, rows, shown, stats, search } = E;

  const filters = (
    // One line that scrolls sideways and never changes height, as today's filter bar.
    <div className="nx-picks" style={{ display: "flex", gap: 8, overflowX: "auto", flexWrap: "nowrap", scrollbarWidth: "none", margin: "0 calc(-1 * var(--m-side))", padding: "8px var(--m-side)", minHeight: 48, boxSizing: "border-box" }}>
      {view === VIEW_LOW && <Pick id="qty" label="Qty" value={findStep(LOW_STEPS, E.lowStepId, DEFAULT_LOW_STEP).label} options={LOW_STEPS} selected={E.lowStepId} onPick={E.setLowStepId} />}
      {view === VIEW_OVER && <Pick id="qty" label="Qty" value={findStep(OVER_STEPS, E.overStepId, DEFAULT_OVER_STEP).label} options={OVER_STEPS} selected={E.overStepId} onPick={E.setOverStepId} />}
      {dead && <Pick id="period" label="Period" value={`${E.days}d`} options={DEAD_WINDOWS.map((w) => ({ id: String(w.days), label: w.label }))} selected={String(E.days)} onPick={(id) => E.setDays(Number(id))} />}
      {dead && <Pick id="min" label="Min qty" value={findStep(DEAD_MIN_STEPS, E.deadMinId, DEFAULT_DEAD_MIN).label} options={DEAD_MIN_STEPS} selected={E.deadMinId} onPick={E.setDeadMinId} />}
      <Pick id="category" label="Category" value={E.category === "all" ? "All" : E.category} options={CATS} selected={E.category} onPick={E.setCategory} />
      <Pick id="sort" label="Sort" value={findSort(E.effectiveSort).label} options={SORTS} selected={E.effectiveSort} onPick={E.setSortId} />
      {dead && <button type="button" className="nx-cap nx-cap--grey" aria-pressed={E.hideJustArrived} data-act="exclude-new" title="Stock delivered inside the window hasn't had a chance to sell yet" onClick={() => E.setHideJustArrived((v) => !v)}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Icon name="check" size={14} style={{ opacity: E.hideJustArrived ? 1 : 0 }} />Exclude New</span></button>}
    </div>
  );
  const under = <>
    <Search value={search} onChange={E.setSearch} placeholder="Search products" />
    <Segmented label="View" options={[[VIEW_LOW, "Low Stock"], [VIEW_OVER, "Overstock"], [VIEW_DEAD, "Dead Stock"]]} value={view} onChange={(v) => { E.setView(v); E.setSortId(null); }} />
    {filters}
  </>;
  // Today's Refresh asks for the period's sales again (Dead Stock); it waits while loading.
  const refresh = <IconButton icon="refresh" label={busy ? "Loading" : "Refresh"} disabled={busy} data-act="refresh" onClick={() => E.setReloadToken((n) => n + 1)} />;
  const deadMin = findStep(DEAD_MIN_STEPS, E.deadMinId, DEFAULT_DEAD_MIN).label;

  return (
    <Page title="Attention" trail={refresh} under={under}>
      <CurrentAppRow screen="stock.attention" may={E.lists.map((l) => mayWrite(`list-${l.id}`))} />
      <div ref={E.resultsRef} style={{ scrollMarginTop: 120 }} />
      <div className="nx-t-fn nx-l2 nx-num" style={{ padding: "0 var(--m-side) 6px" }} data-testid="attention-totals">{E.activeView?.blurb}: {busy ? "…" : `${fmt(stats.styles)} styles, ${fmt(stats.units)} units`}</div>
      {E.movementsError && dead ? <State icon="warning" title="Sales Did Not Load" text={`Couldn\u2019t load the movement history${E.movementsError.message ? `: ${E.movementsError.message}` : ""}.`} action={{ text: "Try Again", onClick: () => E.setReloadToken((n) => n + 1) }} />
        : busy ? <SkeletonRows n={7} photo={76} />
        : rows.length === 0 ? <State icon={search.trim() ? "search" : "check"} title={search.trim() ? "No Results" : "Nothing Here"}
          text={search.trim() ? `Nothing matches \u201c${search.trim()}\u201d.` : dead ? `Nothing with ${deadMin} has sat unsold for ${E.days} days.` : "Nothing in this range. Try a different quantity."} />
        : <>
          <div role="list">{shown.map((r) => <AttentionRow key={r.id} r={r} view={view} lists={E.lists} onAdd={E.addToList} onRemove={E.removeFromList} onOpen={() => setOpen(r)} />)}</div>
          {rows.length > shown.length && <div style={{ padding: "16px var(--m-side)" }}><Button kind="tint" data-act="more" onClick={() => E.setLimit((n) => n + PAGE)}>{`Show More, ${fmt(rows.length - shown.length)} Left`}</Button></div>}
        </>}
      <Places row={open} onClose={() => setOpen(null)} />
    </Page>
  );
}

/** One product: photo, name, what it is, how many, and where. The whole row opens its places and sizes. */
function AttentionRow({ r, view, lists, onAdd, onRemove, onOpen }) {
  const L = useAddToListEngine({ productId: r.id, lists, onAdd, onRemove });
  useEffect(() => { if (L.error) showToast({ bad: true, text: `Not saved. ${L.error}` }); }, [L.error]);
  const locations = React.useMemo(() => locationBreakdown(r.entry.byLocation), [r.entry]);
  const tone = view === VIEW_LOW ? "nx-red" : view === VIEW_OVER ? "nx-amber" : "";
  return (
    <div role="listitem" className="nx-item nx-prow" style={{ "--nx-ph": "76px" }} data-product={r.id}>
      <button type="button" className="nx-item__tap" aria-label={`${r.name}, ${r.total} units. Where it is`} data-act="places" onClick={onOpen} />
      <ProductPic product={r.product} size={76} />
      <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
        <span className="nx-clip2" style={{ lineHeight: "1.3125rem" }}>{r.name}</span>
        <span className="nx-t-fn nx-l2 nx-clip">{[r.brand, r.subcategory || r.category].filter(Boolean).join(" · ")}{r.justArrived ? " · New" : ""}</span>
        <span className="nx-t-fn nx-clip nx-num"><b className={tone}>{fmt(r.total)} {r.total === 1 ? "unit" : "units"}</b><span className="nx-l2">{locations.length ? `  ${locations.slice(0, 3).map((l) => `${l.qty} ${l.label}`).join(", ")}${locations.length > 3 ? ", …" : ""}` : ""}</span></span>
      </span>
      {!lists.every((l) => mayWrite(`list-${l.id}`)) && <NotTested />}
      <span className="nx-live" style={{ marginRight: -12 }}>
        <Menu label={L.inAny ? "Picked. Tap to change" : "Add to Marketing or Display"} icon={L.inAny ? "check" : "plus"}
          items={lists.map((l) => ({ key: l.id, text: `${l.label} (${l.count})`, icon: L.holding.has(l.id) ? "check" : undefined, disabled: L.busy || !mayWrite(`list-${l.id}`), onClick: () => { if (!mayWrite(`list-${l.id}`)) return; L.toggle(l.id); } }))} />
      </span>
    </div>
  );
}

/** Where a product's stock sits, and its sizes there: today's size panel on a location chip, as a sheet. */
function Places({ row, onClose }) {
  const locations = React.useMemo(() => (row ? locationBreakdown(row.entry.byLocation) : []), [row]);
  return (
    <Sheet open={!!row} onClose={onClose} title={row?.name || " "} detent="medium" label="Where it is">
      {locations.length === 0 ? <State icon="box" title="No Sizes Recorded" /> : locations.map((l) => (
        <Group key={l.loc} header={`${l.label}, ${l.qty} ${l.qty === 1 ? "unit" : "units"}`}>
          {l.sizes.length === 0 ? <Row title="No sizes recorded" /> : l.sizes.map((s) => <Row key={s.size} title={String(s.size)} value={s.qty} />)}
        </Group>
      ))}
    </Sheet>
  );
}
