// Pieces the P21-pricing screens share (S145-REDESIGN). Drawing only: every number, plan and write comes from the
// old engines (priceStore.js through the lifted hooks); these draw what they return.
import React from "react";
import { usePriceFlagEngine } from "../../components/admin/PriceFlag.engine.jsx";
import { Button, Group, Icon, IconButton, Sheet, SwitchRow, Warn, cx } from "../kit";
import { useNav } from "../nav";
import { LongList } from "../parts";
import { ProductPic } from "./shared";

/** A price as today's screens write it: R1 299, or a dash. */
export const fmt = (v) => (typeof v === "number" ? `R${v.toLocaleString("en-ZA", { maximumFractionDigits: 2 })}` : "—");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Reads that sit inside a drawn row (the price-ceiling flag) only while the Products tab is in front. */
export const useFront = () => useNav().tab === "products";

// ── Price writes go live one by one (lead, 23 Dec 22:55): a button that changes a price stays off, with "Not tested
// yet", until its same-writes job (scripts/diag/newapp/writes/P21-pricing.mjs) has passed. Add its name here then. ──
export const TESTED = new Set([]);
export const NOT_TESTED = "Not tested yet";
// The same-writes test must press the buttons it proves. It may switch them on only where the database is the made-up
// one: window.__qa exists only in the QA build (scripts/diag/signal-studio/database.js), never on the preview or live.
const qaWrites = () => { try { return typeof window !== "undefined" && !!window.__qa && window.localStorage.getItem("qa.p21.writes") === "1"; } catch { return false; } };
export const live = (job) => TESTED.has(job) || qaWrites();
/** A full-width button that writes a price: off, and saying so, until its job is tested. */
export function WriteButton({ job, disabled, children, ...p }) {
  const on = live(job);
  return (
    <>
      <Button {...p} data-job={job} disabled={disabled || !on}>{children}</Button>
      {!on && <span className="nx-t-fn nx-l2" style={{ display: "block", textAlign: "center", marginTop: 6 }} data-untested={job}>{NOT_TESTED}</span>}
    </>
  );
}

/** A line at the top of a screen: what just happened, with what can be done about it. */
export function Note({ tone = "ok", onClose, action, children, testid }) {
  const icon = tone === "bad" ? "warning" : tone === "warn" ? "warning" : "check";
  const cls = tone === "bad" ? "nx-red" : tone === "warn" ? "nx-yellow" : "nx-green";
  return (
    <div className="nx-note" role="status" data-testid={testid}>
      <Icon name={icon} size={20} className={cls} />
      <div className="nx-t-sub" style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
        {children}
        {action && <div style={{ marginTop: 10 }}><button type="button" className="nx-cap nx-cap--tint" data-act={action.act} data-job={action.job} disabled={action.disabled || (action.job && !live(action.job))} onClick={action.onClick}>{action.text}</button>{action.job && !live(action.job) && <span className="nx-t-fn nx-l2" data-untested={action.job}> {NOT_TESTED}</span>}</div>}
      </div>
      {onClose && <IconButton icon="close" size={16} label="Dismiss" onClick={onClose} disabled={action?.disabled} style={{ margin: "-12px -12px -12px 0", color: "var(--m-l2)" }} />}
    </div>
  );
}

/** The round tick on the left of a row that can be chosen. Its own 44px target, apart from the row's tap. */
export function Tick({ on, onChange, label, disabled }) {
  return (
    <button type="button" role="checkbox" aria-checked={!!on} aria-label={label} className="nx-ib nx-live" data-act="tick" disabled={disabled} onClick={onChange} style={{ margin: "0 -10px 0 -12px", opacity: disabled ? 0.35 : 1 }}>
      <span className="nx-tick" data-on={on ? "" : undefined}><Icon name="check" size={16} /></span>
    </button>
  );
}

/** "Price looks wrong" (PriceFlag.jsx): the same words, from the same reads, as a red line. */
function FlagLine({ pid, categoryKey, stockPrice, retailPrice }) {
  const { why } = usePriceFlagEngine({ pid, categoryKey, stockPrice, retailPrice });
  if (!why) return null;
  return <span role="alert" className="nx-t-fn nx-red" style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{why[0].toUpperCase() + why.slice(1)}. It can’t be approved, posted or put on the website until this is fixed.</span>;
}
export function PriceFlagLine(props) { return useFront() ? <FlagLine {...props} /> : null; }

/** ← Prev, page n of m, Next → under a list of 50 a page, as today. */
export function Pager({ page, totalPages, onPage, note }) {
  if (totalPages <= 1) return null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 8, padding: "12px 16px 20px" }}>
      <Button kind="grey" data-act="prev" disabled={page === 1} onClick={() => onPage(Math.max(1, page - 1))}>Previous</Button>
      <span className="nx-t-fn nx-l2 nx-num" style={{ textAlign: "center" }}>Page {page} of {totalPages}{note ? <><br />{note}</> : null}</span>
      <Button kind="grey" data-act="next" disabled={page === totalPages} onClick={() => onPage(Math.min(totalPages, page + 1))}>Next</Button>
    </div>
  );
}

/** A product row: tick, photo, words, something on the right. The whole row is one tap (onOpen). */
export function ProductRow({ product, photo, title, sub, foot, right, tick, onOpen, openLabel, act, dim, on, glide }) {
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px", minHeight: 76 }} data-on={on ? "" : undefined} data-glide={glide} data-row={product?.id}>
      {onOpen && <button type="button" className="nx-item__tap" aria-label={openLabel} data-act={act} onClick={onOpen} />}
      {tick}
      {photo || <ProductPic product={product} size={56} dim={dim} />}
      <span className="nx-row__t" style={{ opacity: dim ? 0.6 : 1 }}>
        <span className="nx-clip2">{title}</span>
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
  return <span className="nx-num"><span className="nx-l3">{label} </span><span className="nx-l2" style={{ textDecoration: "line-through" }}>{fmt(from)}</span><span className="nx-l3"> → </span><b className="nx-green">{fmt(to)}</b></span>;
}
function PlanRow({ name, pid, photoUrl, badge, fromStock, toStock, fromRetail, toRetail }) {
  return (
    <div className="nx-row nx-row--2" style={{ minHeight: 60 }}>
      <ProductPic product={{ id: pid, photoUrl }} size={36} />
      <span className="nx-row__t">
        <span className="nx-clip">{name}{badge ? <span className="nx-yellow nx-t-fn"> {badge}</span> : null}</span>
        <span className="nx-t-fn" style={{ display: "flex", flexWrap: "wrap", columnGap: 12 }}><Delta label="Stock" from={fromStock} to={toStock} /><Delta label="Retail" from={fromRetail} to={toRetail} /></span>
      </span>
    </div>
  );
}
const some = (list, pick) => `${list.slice(0, 5).map(pick).join(", ")}${list.length > 5 ? ` +${list.length - 5} more` : ""}`;

/** open with plan null shows nothing to write. onCancel is not offered while it writes, as today. */
export function PreviewSheet({ job, open, title, subtitle, plan, busy, overwrite = null, onOverwriteChange = null, confirmLabel = "Apply", onConfirm, onCancel }) {
  const rows = plan?.rows || [], skipped = plan?.skippedAlready || [], missing = plan?.missingPrice || [], noop = plan?.noop || [], above = plan?.aboveRetail || [];
  const counts = [subtitle, `${plural(rows.length, "product")} will change`, skipped.length && `${skipped.length} kept as is`, missing.length && `${missing.length} missing a price`, noop.length && `${noop.length} already there`, above.length && `${above.length} would cost more`].filter(Boolean).join(" · ");
  const items = rows.map((r) => ({ id: r.pid, name: r.name, pid: r.pid, photoUrl: r.photoUrl || null, badge: r.badge || (r.overwrites ? "overwrites" : ""), fromStock: r.fromStock, toStock: r.toStock, fromRetail: r.fromRetail, toRetail: r.toRetail }));
  return (
    <Sheet open={open} onClose={() => { if (!busy) onCancel(); }} scrimCloses={!busy} title="Check Before Saving" detent="large" label={title}
      footer={<WriteButton job={job} data-act="confirm" busy={busy} disabled={!rows.length} onClick={onConfirm}>{`${confirmLabel} · ${rows.length}`}</WriteButton>}>
      <div style={{ padding: "0 0 12px" }}><div className="nx-t-h">{title}</div><div className="nx-t-fn nx-l2">{counts}</div></div>
      {skipped.length > 0 && (
        <Group footer={<Warn text={`${plural(skipped.length, "selected product")} ${skipped.length === 1 ? "already has" : "already have"} a price and will be kept as is.`} />}>
          {onOverwriteChange && <SwitchRow title="Overwrite Existing Prices" sub="With the values entered" on={overwrite === true} disabled={busy} onChange={onOverwriteChange} />}
        </Group>
      )}
      {skipped.length > 0 && !onOverwriteChange && <div style={{ padding: "0 0 16px" }}><Warn text={`${plural(skipped.length, "selected product")} ${skipped.length === 1 ? "already has" : "already have"} a price and will be kept as is.`} /></div>}
      {above.length > 0 && <div style={{ padding: "0 0 16px" }}><Warn text={`Skipped: the sale price is above their current retail. A special never raises a price: ${some(above, (m) => `${m.name} (R${m.cur})`)}`} /></div>}
      {missing.length > 0 && <div style={{ padding: "0 0 16px" }}><Warn text={`No price to change on ${some(missing, (m) => m.name)}. A percentage can only move an existing price. Use Missing Prices to set one first.`} /></div>}
      {rows.length ? <LongList grouped items={items} Row={PlanRow} estimate={60} label="Changes" />
        : <div className={cx("nx-t-sub nx-l2")} style={{ textAlign: "center", padding: "26px 0" }}>Nothing to write with the current choice.</div>}
    </Sheet>
  );
}
