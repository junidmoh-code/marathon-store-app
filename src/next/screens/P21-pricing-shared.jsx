// Pieces the P21-pricing screens share (S145-REDESIGN). Drawing only: every number, plan and write comes from the
// old engines (priceStore.js through the lifted hooks); these draw what they return. Kit and parts classes only.
import React from "react";
import { usePriceFlagEngine } from "../../components/admin/PriceFlag.engine.jsx";
import { Button, Group, Icon, IconButton, Row, Sheet, State, SwitchRow, Warn } from "../kit";
import { useNav } from "../nav";
import { writeSwitch } from "../writes";
import { LongList } from "../parts";
import { ProductPic } from "./shared";

/** A price as today's screens write it: R1 299, or a dash. */
export const fmt = (v) => (typeof v === "number" ? `R${v.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}` : "—");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Reads that sit inside a drawn row (the price-ceiling flag) only while the Products tab is in front. */
export const useFront = () => useNav().tab === "products";

// ── The one write switch (src/next/writes.js): a button that writes stays off, with "Not tested yet", until its
// same-writes job (scripts/diag/newapp/writes/P21-pricing.mjs) and its review have passed. Then, and only then, its
// key goes in PASSED as `"prices.save": true`. One key per write job. The made-up-data build turns all on by itself. ──
const PASSED = {
  "categories.sort": true, // P21-pricing-s/uncategorised: move one, then Undo; P21-pricing-s/uncategorised: two ticked, reviewed, then assigned | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "marketing.apply": true, // P21-pricing-t/marketing: -10% on two products, Apply, then Undo; P21-pricing-t/marketing: set one price on a product | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "marketing.remove": true, // P21-pricing-t/marketing: take a product off the Marketing list; P21-pricing-t/marketing: take a product off the Display list | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "marketing.save": true, // P21-pricing-t/marketing: change one product's stock and retail price | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "marketing.undo": true, // P21-pricing-t/marketing: -10% on two products, Apply, then Undo | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "prices.undo": true, // P21-pricing-t/missing prices: one stock price on two products, Apply, then Undo | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "pricing.apply": true, // P21-pricing/bulk pricing: -10% on one product, preview then Apply; P21-pricing-t/bulk pricing: set a stock and a retail price on two products; P21-pricing-t/bulk pricing: -20% on retail and stock; P21-pricing-t/bulk pricing: -20% as a special that ends with new stock; P21-pricing-t/bulk pricing: apply a change, then restore it from the history | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "pricing.restore": true, // P21-pricing-t/bulk pricing: apply a change, then restore it from the history | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "specials.start": true, // P21-pricing-t/specials: start one at 20% off with a planned end; P21-pricing-t/specials: start one at a sale price, no planned end | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
  "specials.end": true, // P21-pricing/specials: end one running special | run 51461979195 (batch 3, provisional; batch-4 run id goes here) | review: S145E per-key code review PASS (keyreview/P21.tsv)
};
export const mayWrite = writeSwitch(PASSED);
/** A handler that writes: does nothing while its job may not write, so Enter or a double tap cannot get round it. */
export const gate = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn?.(...a); };
export const NOT_TESTED = "Not tested yet";
/** A full-width button that writes: off, and saying so, until its job is tested. */
export function WriteButton({ job, disabled, children, onClick, ...p }) {
  const on = mayWrite(job);
  return (
    <>
      <Button {...p} data-job={job} disabled={disabled || !on} onClick={gate(job, onClick)}>{children}</Button>
      {!on && <span className="nx-t-fn nx-l2" data-untested={job}>{NOT_TESTED}</span>}
    </>
  );
}

/** A line at the top of a screen: what just happened, with what can be done about it. */
export function Note({ tone = "ok", onClose, action, children, testid }) {
  const icon = tone === "ok" ? "check" : "warning";
  const cls = tone === "bad" ? "nx-red" : tone === "warn" ? "nx-yellow" : "nx-green";
  const off = action?.job && !mayWrite(action.job);
  const press = action?.job ? gate(action.job, action.onClick) : action?.onClick;
  return (
    <div className="nx-note" role="status" data-testid={testid}>
      <Icon name={icon} size={20} className={cls} />
      <span className="nx-row__t nx-t-sub">
        <span>{children}</span>
        {action && <span><button type="button" className="nx-cap nx-cap--tint" data-act={action.act} data-job={action.job} disabled={action.disabled || off} onClick={press}>{action.text}</button>{off && <span className="nx-t-fn nx-l2" data-untested={action.job}> {NOT_TESTED}</span>}</span>}
      </span>
      {onClose && <IconButton icon="close" size={16} label="Dismiss" onClick={onClose} disabled={action?.disabled} />}
    </div>
  );
}

/** The round tick on the left of a row that can be chosen. Its own 44px target, apart from the row's tap. */
export function Tick({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="checkbox" aria-checked={!!on} aria-label={label} className="nx-ib nx-live" data-act="tick" disabled={disabled} onClick={onChange}>
      <span className="nx-tick" data-on={on ? "" : undefined}><Icon name="check" size={16} /></span>
    </button>
  );
}

/** "Price looks wrong" (PriceFlag.jsx): the same words, from the same reads, as a red line. */
function FlagLine({ pid, categoryKey, stockPrice, retailPrice }) {
  const { why } = usePriceFlagEngine({ pid, categoryKey, stockPrice, retailPrice });
  if (!why) return null;
  return <span role="alert" className="nx-t-fn nx-red">{why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.</span>;
}
export function PriceFlagLine(props) { return useFront() ? <FlagLine {...props} /> : null; }

/** Previous, page n of m, Next under a list of 50 a page, as today. */
export function Pager({ page, totalPages, onPage, note }) {
  if (totalPages <= 1) return null;
  return (
    <Group footer={note}>
      <Row title={`Page ${page} of ${totalPages}`} right={<>
        <button type="button" className="nx-cap nx-cap--grey" data-act="prev" disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}>Previous</button>
        <button type="button" className="nx-cap nx-cap--grey" data-act="next" disabled={page === totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>Next</button>
      </>} />
    </Group>
  );
}

/** The line at the top of a bar at the bottom: how many are ticked, and Clear. */
export function Picked({ text, onClear, clearText = "Clear", disabled }) {
  return <Row title={<span className="nx-t-h nx-num">{text}</span>} right={<button type="button" className="nx-cap nx-cap--grey" data-act="clear" disabled={disabled} onClick={onClear}>{clearText}</button>} />;
}

/** A product row: tick, photo, words, something on the right. The whole row is one tap (onOpen). */
// A wrapped name breaks even a long word with no spaces at 320 px (no kit class for this; next.css is shared).
const WRAP = { overflowWrap: "anywhere", minWidth: 0 };
/** wrap: the whole title shows, over as many lines as it needs (no two-line cut), where pricing the wrong product is the risk. */
export function ProductRow({ product, photo, title, sub, foot, right, tick, onOpen, openLabel, act, dim, on, glide, wrap }) {
  return (
    <div className="nx-item" data-on={on ? "" : undefined} data-glide={glide} data-row={product?.id}>
      {onOpen && <button type="button" className="nx-item__tap" aria-label={openLabel} data-act={act} onClick={onOpen} />}
      {tick}
      {photo || <ProductPic product={product} size={56} dim={dim} />}
      <span className={dim ? "nx-row__t nx-l2" : "nx-row__t"}>
        <span className={wrap ? undefined : "nx-clip2"} style={wrap ? WRAP : undefined}>{title}</span>
        {sub && <span className="nx-t-fn nx-l2 nx-clip2">{sub}</span>}
        {foot}
      </span>
      {right}
    </div>
  );
}

// ── The bulk price preview (BulkPricePreview.jsx): every change shown before anything is written ──
function Delta({ label, from, to }) {
  if (to === undefined) return null;
  return <span className="nx-num"><span className="nx-l3">{label} </span><span className="nx-l2">{fmt(from)}</span><span className="nx-l3"> → </span><b className="nx-green">{fmt(to)}</b> </span>;
}
function PlanRow({ name, pid, photoUrl, badge, fromStock, toStock, fromRetail, toRetail, wrap }) {
  return (
    <div className="nx-row nx-row--2">
      <ProductPic product={{ id: pid, photoUrl }} size={36} />
      <span className="nx-row__t">
        <span className={wrap ? undefined : "nx-clip"} style={wrap ? WRAP : undefined}>{name}{badge ? <span className="nx-yellow nx-t-fn"> {badge}</span> : null}</span>
        <span className="nx-t-fn"><Delta label="Stock" from={fromStock} to={toStock} /><Delta label="Retail" from={fromRetail} to={toRetail} /></span>
      </span>
    </div>
  );
}
const some = (list, pick) => `${list.slice(0, 5).map(pick).join(", ")}${list.length > 5 ? ` +${list.length - 5} more` : ""}`;

/** No plan, nothing shown (BulkPricePreview returns null). onCancel is not offered while it writes, as today.
 *  wrap: each product's whole name shows, over as many lines as it needs (no one-line cut). */
export function PreviewSheet({ job, open, title, subtitle, plan, busy, overwrite = null, onOverwriteChange = null, confirmLabel = "Apply", onConfirm, onCancel, wrap }) {
  const rows = plan?.rows || [], skipped = plan?.skippedAlready || [], missing = plan?.missingPrice || [], noop = plan?.noop || [], above = plan?.aboveRetail || [];
  const counts = [subtitle, `${plural(rows.length, "product")} will change`, skipped.length && `${skipped.length} kept as is`, missing.length && `${missing.length} missing a price`, noop.length && `${noop.length} already there`, above.length && `${above.length} would cost more`].filter(Boolean).join(" · ");
  const items = rows.map((r) => ({ id: r.pid, name: r.name, pid: r.pid, photoUrl: r.photoUrl || null, badge: r.badge || (r.overwrites ? "overwrites" : ""), fromStock: r.fromStock, toStock: r.toStock, fromRetail: r.fromRetail, toRetail: r.toRetail, wrap: !!wrap }));
  const kept = `${plural(skipped.length, "selected product")} ${skipped.length === 1 ? "already has" : "already have"} a price and will be kept as is.`;
  return (
    <Sheet open={open && !!plan} onClose={() => { if (!busy) onCancel(); }} scrimCloses={!busy} title="Check Before Saving" detent="large" label={title}
      footer={<WriteButton job={job} data-act="confirm" busy={busy} disabled={!rows.length} onClick={onConfirm}>{`${confirmLabel} · ${rows.length}`}</WriteButton>}>
      <Group><Row title={<span className="nx-t-h">{title}</span>} sub={counts} /></Group>
      <Group>
        {skipped.length > 0 && <Row title={<Warn text={kept} />} />}
        {skipped.length > 0 && onOverwriteChange && <SwitchRow title="Overwrite Existing Prices" sub="With the values entered" on={overwrite === true} disabled={busy} onChange={onOverwriteChange} />}
        {above.length > 0 && <Row title={<Warn text={`Skipped: the sale price is above their current retail. A special never raises a price: ${some(above, (m) => `${m.name} (R${m.cur})`)}`} />} />}
        {missing.length > 0 && <Row title={<Warn text={`No price to change on ${some(missing, (m) => m.name)}. A percentage can only move an existing price. Use Missing Prices to set one first.`} />} />}
      </Group>
      {rows.length ? <LongList grouped items={items} Row={PlanRow} estimate={60} label="Changes" />
        : <State title="Nothing to Write" text="Nothing to write with the current choice." />}
    </Sheet>
  );
}
