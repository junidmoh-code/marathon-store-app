// ─── COUNTED STOCK (P12-count: stock.count.review) ───────────────────────────
// Today: the Counted tab of the Stock console, src/components/stock/CountedStockReview.jsx, for actorRole "admin" only.
// Its read (useStockCells, every location, as today), filters, correct / move / clear / undo are lifted word for word
// into CountedStockReview.engine.jsx and run by the host (hosts/P12-count.jsx). Every change is the same applyMovement
// call as today. This file only draws.
import React from "react";
import { labelFor, transferTargets, wallAllowedLocations } from "../../components/stock/locations";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { ChoiceList, CurrentAppRow, Field } from "../parts";
import { Alert, Button, Group, Icon, Menu, Page, Row, Search, Sheet, SkeletonRows, State, ToastView, Warn, cx } from "../kit";
import { useScreen } from "../nav";
import { useCountedReview } from "../hosts/P12-count.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P12-count.js";

// Both filters keep one width whatever they say (nothing moves when a count lands), and two fit side by side at 320.
// Filters: each Menu in a box of flex "1 1 160px" (two side by side from a 328 px row, stacked below). The kit button
// (.nx-btn, width 100%) fills its box; the words cut with an ellipsis. The width follows the row, never the words,
// so a count landing moves nothing.
const FILTER_BOX = { flex: "1 1 160px", minWidth: 0 };
// The words fill the button (their box never changes size); centred inside it, as the kit draws a button.
const FILTER_TEXT = { flex: "1 1 0", minWidth: 0, textAlign: "center" };
const COUNTED_JOBS = ["countedSave", "countedMove", "countedClear", "countedUndo"];
import { Photos, ProductPic } from "./shared";

export function CountedReviewScreen() {
  const app = useRoot(), E = useCountedReview(), scr = useScreen();
  // Today StockView draws this tab only for actorRole === "admin" (ADMIN_ONLY_TABS).
  if (app && app.stockRole !== "admin") return <Page title="Counted Stock"><State icon="person" title="For Admins" text="Only a stock admin can review counted stock." /></Page>;
  if (!E) return <Page title="Counted Stock"><SkeletonRows n={6} photo={56} /></Page>;
  const nonZero = (g) => g.sizes.filter((s) => s.qty !== 0).length;
  const locText = E.locFilter === "all" ? `All (${E.totalCells})` : `${labelFor(E.locFilter, E.registry)} (${E.countByLoc(E.locFilter)})`;
  const filters = (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
      <div style={FILTER_BOX}><Menu label="Location" className="nx-btn nx-btn--grey" items={[["all", `All (${E.totalCells})`], ...E.locsWithCounts.map((l) => [l, `${labelFor(l, E.registry)} (${E.countByLoc(l)})`])]
        .map(([v, text]) => ({ key: v, text, icon: E.locFilter === v ? "check" : undefined, onClick: () => { E.setLocFilter(v); E.cancelEdit(); } }))}>
        <span className="nx-clip nx-num" data-testid="loc-filter" style={FILTER_TEXT}>{locText}</span></Menu></div>
      <div style={FILTER_BOX}><Menu label="Category" className="nx-btn nx-btn--grey" items={E.TYPE_CHIPS.map((v) => ({ key: v, text: v === "all" ? "All" : v, icon: E.typeFilter === v ? "check" : undefined, onClick: () => { E.setTypeFilter(v); E.cancelEdit(); } }))}>
        <span className="nx-clip" style={FILTER_TEXT}>{E.typeFilter === "all" ? "All Categories" : E.typeFilter}</span></Menu></div>
    </div>
  );
  const clearN = E.confirmClear ? nonZero(E.confirmClear) : 0;
  // Today the Undo bar and the message show together: an error message keeps the Undo button beside it.
  const undo = E.undo ? { text: E.busyKey === "undo" ? "Undoing…" : mayWrite("countedUndo") ? "Undo" : `Undo: ${NOT_TESTED}`, onClick: () => { if (!mayWrite("countedUndo")) return; E.doUndo(); } } : null;
  const toast = E.toast && E.toast.kind !== "ok" ? { bad: true, text: E.toast.text, action: undo }
    : E.undo ? { text: `Cleared ${E.undo.label} (${E.undo.items.length} size${E.undo.items.length === 1 ? "" : "s"}).`, action: undo }
    : E.toast ? { text: E.toast.text } : null;
  return (
    <>
      <Page title="Counted Stock" under={<><Search value={E.q} onChange={E.setQ} placeholder="Search product or barcode" />{filters}</>}>
        <CurrentAppRow screen="stock.count.review" may={COUNTED_JOBS.map((j) => mayWrite(j))} />
        <div className="nx-note nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px" }}>Every size that holds a quantity now. Clear sets a size to 0 (an adjustment that can be undone) and marks it uncounted, ready to count again. Only quantities change, never the product or its barcode.</div>
        {COUNTED_JOBS.some((j) => !mayWrite(j)) && <Group footer={<Warn text={`${NOT_TESTED}. Save, Move, Clear and Undo stay off until their same-writes test and review have passed.`} />}><Row icon="warning" title={NOT_TESTED} data-testid="not-tested" /></Group>}
        {E.filtered.length === 0
          ? <State icon="count" title={E.groups.length === 0 ? "No Counted Stock" : "No Results"} text={E.groups.length === 0 ? "Nothing has a quantity yet." : "No products match the filter."} />
          : <>
            <div className="nx-t-fn nx-l2 nx-num" style={{ padding: "4px var(--m-side) 6px" }}>{E.filtered.length} product{E.filtered.length === 1 ? "" : "s"} · {E.shownCells} size{E.shownCells === 1 ? "" : "s"} · {E.shownUnits} unit{E.shownUnits === 1 ? "" : "s"}</div>
            {E.filtered.map((g) => <Product key={`${g.loc}|${g.pid}`} E={E} g={g} counted={nonZero(g)} />)}
          </>}
      </Page>
      <MoveSheet E={E} />
      <Alert open={!!E.confirmClear} title="Clear Counted Stock?"
        message={E.confirmClear ? `This wipes all ${clearN} counted ${clearN === 1 ? "quantity" : "quantities"} for ${E.confirmClear.name} at ${labelFor(E.confirmClear.loc, E.registry)} and marks them uncounted. Barcodes are kept: you only count the size again, no reprint. You have 30 seconds to undo.` : ""}
        buttons={[{ text: "Cancel", onClick: () => { if (!E.busyKey) E.setConfirmClear(null); } }, { text: `Clear ${clearN}`, red: true, bold: true, disabled: !!E.busyKey || !mayWrite("countedClear"), onClick: () => { if (!mayWrite("countedClear")) return; E.clearProduct(E.confirmClear); } }]} />
      <Photos photos={E.lightbox ? [E.lightbox] : null} onClose={() => E.setLightbox(null)} />
      {scr.id != null && <ToastView t={toast} onClose={() => E.setToast(null)} />}
    </>
  );
}

function Product({ E, g, counted }) {
  const gk = `${g.loc}|${g.pid}`, open = E.expanded.has(gk);
  const units = g.sizes.reduce((s, x) => s + x.qty, 0);
  return (
    <>
      <div className="nx-item" style={{ "--nx-ph": "56px" }} data-group={gk}>
        <button type="button" className="nx-item__tap" aria-expanded={open} aria-label={g.name} data-act="expand" onClick={() => E.toggleExpand(gk)} />
        {g.photoUrl ? <button type="button" className="nx-live" aria-label={`Photo of ${g.name}`} onClick={() => E.setLightbox(g.photoUrl)}><ProductPic product={g.product} size={56} /></button> : <ProductPic product={g.product} size={56} />}
        {/* The name has the full width; Move and Clear sit on their own line under it (fits at 320). */}
        <span className="nx-row__t"><span className="nx-clip2">{g.name}</span><span className="nx-t-fn nx-l2"><span className="nx-amber">{labelFor(g.loc, E.registry)}</span> · {counted} counted · {units} units</span>
        <span className="nx-live" style={{ display: "flex", gap: 8, marginTop: 6 }}>
          <button type="button" className="nx-cap nx-cap--grey" data-act="move" disabled={!!E.busyKey || !mayWrite("countedMove")} onClick={() => { if (!mayWrite("countedMove")) return; E.setMoveGroup(g); E.setMoveLoc(""); }}>{E.busyKey === `move:${gk}` ? "Moving…" : "Move"}</button>
          <button type="button" className="nx-cap nx-cap--grey nx-red" data-act="clear" disabled={!!E.busyKey || !mayWrite("countedClear")} onClick={() => { if (!mayWrite("countedClear")) return; E.setConfirmClear(g); }}>{E.busyKey === `prod:${gk}` ? "Clearing…" : "Clear"}</button>
        </span></span>
        <Icon name="chevron" size={15} className="nx-row__c" style={{ transform: open ? "rotate(90deg)" : "none" }} />
      </div>
      {open && <Group>{g.sizes.map((s) => <SizeLine key={s.size} E={E} g={g} s={s} />)}</Group>}
    </>
  );
}

// C022: tap a number to correct it there and then (Enter saves, Escape cancels, as today).
function SizeLine({ E, g, s }) {
  const k = E.keyOf(g.loc, g.pid, s.size), busy = E.busyKey === k, label = `Size ${formatSize(s.size, g.product || g)}`;
  if (E.editKey === k) {
    return <Field label={label} value={E.editVal} onChange={E.setEditVal} inputMode="numeric" clear={false} autoFocus data-size={s.size} hint={s.barcode || undefined}
      onEnter={() => { if (!mayWrite("countedSave")) return; E.saveEdit(g, s); }} onKeyDown={(e) => { if (e.key === "Escape") E.cancelEdit(); }}
      suffix={<span style={{ display: "flex", gap: 6 }}><button type="button" className="nx-cap" data-act="save" disabled={busy || !mayWrite("countedSave")} onClick={() => { if (!mayWrite("countedSave")) return; E.saveEdit(g, s); }}>Save</button><button type="button" className="nx-cap nx-cap--grey" data-act="cancel" onClick={E.cancelEdit}>Cancel</button></span>} />;
  }
  return <Row title={label} sub={s.barcode || (s.qty === 0 ? "Not counted, tap to add" : undefined)} data-size={s.size} data-act="edit" disabled={!!E.busyKey}
    onClick={() => E.startEdit(g.loc, g.pid, s.size, s.qty)}
    right={<span className={cx("nx-t-h nx-num", s.qty === 0 ? "nx-l3" : s.qty < 0 ? "nx-red" : "nx-green")}>{s.qty}</span>} />;
}

// C023: move every counted size of one product to another place (each a transfer, as today).
function MoveSheet({ E }) {
  const g = E.moveGroup;
  const options = g ? wallAllowedLocations(transferTargets(E.registry), g.loc).filter((l) => l.id !== g.loc).map((l) => ({ value: l.id, label: labelFor(l.id, E.registry) })) : [];
  const close = () => { if (!E.busyKey) E.setMoveGroup(null); };
  return (
    <Sheet open={!!g} onClose={close} title="Move Counted Stock" detent="large"
      footer={<Button busy={!!E.busyKey} disabled={!E.moveLoc || !mayWrite("countedMove")} data-act="move-now" onClick={() => { if (!mayWrite("countedMove")) return; E.moveProduct(); }}>{E.moveLoc ? `Move to ${labelFor(E.moveLoc, E.registry)}` : "Choose Where To"}</Button>}>
      {g && <div className="nx-t-sub nx-l2" style={{ padding: "0 0 12px" }}>All counted quantities of {g.name}, from {labelFor(g.loc, E.registry)}. Counts and barcodes are kept, only the place changes.</div>}
      <ChoiceList options={options} value={E.moveLoc || null} onChange={(v) => E.setMoveLoc(v || "")} />
    </Sheet>
  );
}
