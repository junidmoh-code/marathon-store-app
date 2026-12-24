// ─── HUB COUNT (P12-count: stock.count) ──────────────────────────────────────
// Today: src/components/stock/HubSneakerCount.jsx, opened from the Hub Count card (Duplicates > Hub count & displays >
// Full list & variance). Every read, sum and write is that file's own code, lifted word for word into
// HubSneakerCount.engine.jsx and run once by the host (hosts/P12-count.jsx). The switches are CountModeToggle.jsx and
// EnginePauseToggle.jsx, lifted the same way. This file only draws.
import React from "react";
import { labelFor } from "../../components/stock/locations";
import { COUNT_MODE_HUBS } from "../../components/stock/hubCountStore";
import { cellKey, countsAllCategories } from "../../components/stock/hubCountCore";
import { relTime, useHubCountHistoryEngine, useHubCountRowEngine, useHubCountSizeEngine } from "../../components/stock/HubSneakerCount.engine.jsx";
import { useCountModeEngine } from "../../components/stock/CountModeToggle.engine.jsx";
import { useEnginePauseEngine } from "../../components/stock/EnginePauseToggle.engine.jsx";
import { primaryPhotoUrl } from "../../utils/primaryPhoto";
import { Field } from "../parts";
import { Group, Icon, IconButton, Menu, NavRow, Page, Row, Search, Segmented, SkeletonRows, State, Switch, ToastView, Warn, cx } from "../kit";
import { useScreen } from "../nav";
import { SCREENS } from "../registry";
import { CART_FIRST, useLeave } from "./lead-exits";
import { useRoot } from "../engine";
import { useHubCount } from "../hosts/P12-count.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P12-count.js";

const HUB_JOBS = ["hubSession", "hubConfirm", "hubAdjust", "hubRecord", "hubApply", "countMode", "enginePause"];
import { Photos, ProductPic } from "./shared";

export function HubCount() {
  const H = useHubCount(), scr = useScreen(), app = useRoot(), { held, leave } = useLeave();
  // Today a hub counter lands on Duplicates home with "Hub count & displays" (App.jsx 13129, the same hubCountRouteOpen
  // as this screen): Hub Clean-up (P13) is that place here. Shown only when it is built and this person may open it.
  const cleanup = SCREENS["stock.cleanup"] && app?.access?.canOpen("stock.cleanup") ? <Group><NavRow to="stock.cleanup" icon="count" title="Hub Clean-up" sub="Register displays, count, clear leftovers" /></Group> : null;
  if (!H) return <Page title="Hub Count"><SkeletonRows n={6} photo={56} /></Page>;
  const ready = !!H.hub && !H.loadError && !H.loading && !!H.snapshot;
  return (
    <>
      <Page title="Hub Count" under={<HubPicker H={H} />}
        trail={ready ? <IconButton icon="restock" label="Refresh" data-act="refresh" onClick={H.refreshRecorded} /> : null}>
        {HUB_JOBS.some((j) => !mayWrite(j)) && <Group footer={<Warn text={`${NOT_TESTED}. Confirm, Adjust, Record, Apply and the two switches stay off until their same-writes test and review have passed. Opening a hub starts a count session in today's data, so the hub list stays closed too. Count in the current app meanwhile.`} />}><Row icon="warning" title={NOT_TESTED} data-testid="not-tested" /></Group>}
        <div className="nx-note nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px" }}>A count for now: every count is saved, and every correction is kept on record.</div>
        <Head H={H} />
        {cleanup}
        {!H.hub ? <State icon="building" title="Pick a Hub" text="The count list loads once and stays put. Nothing changes by itself while you count." />
          : !mayWrite("hubSession") ? <State icon="warning" title={NOT_TESTED} text={`This hub's list opens once its same-writes test and review have passed.${held ? ` ${CART_FIRST}` : ""}`} action={held ? null : { text: "Open in the Current App", onClick: () => leave("stock.count") }} />
          : H.loadError ? <State icon="warning" title="This Hub Did Not Load" text={H.loadError} />
          : !ready ? <SkeletonRows n={6} photo={56} />
          : <Body H={H} />}
      </Page>
      <Photos photos={H.photo ? [H.photo] : null} onClose={() => H.setPhoto(null)} />
      {scr.id != null && <ToastView t={H.toast ? { bad: H.toast.kind !== "ok", text: H.toast.text } : null} onClose={() => H.setToast(null)} />}
    </>
  );
}

/** Today: one button per hub, one tap. Four or fewer fit a segmented control; more go in a menu. */
function HubPicker({ H }) {
  if (H.hubs.length <= 4) return <Segmented label="Hub" options={H.hubs.map((h) => [h.id, h.label])} value={H.hub} onChange={H.setHub} />;
  const cur = H.hubs.find((h) => h.id === H.hub);
  return <Menu label="Hub" className="nx-btn nx-btn--grey" items={H.hubs.map((h) => ({ text: h.label, icon: h.id === H.hub ? "check" : undefined, onClick: () => H.setHub(h.id) }))}>{cur ? cur.label : "Choose a Hub"}</Menu>;
}

function Head({ H }) {
  const p = H.progress, all = H.hub && countsAllCategories(H.hub);
  return (
    <>
      <Group>
        {/* Drawn from the first frame, the same two lines with or without a hub, so nothing below it moves when one is picked.
            The Pine switch comes before the Hub 3 one: changing hubs adds or drops that row only below it. */}
        {H.hub ? <Row icon="count" title={<span className="nx-num"><span className={p.done === p.total && p.total > 0 ? "nx-green" : "nx-amber"}>{p.done} of {p.total}</span> sizes counted</span>}
          sub={`${labelFor(H.hub, H.registry)}${all ? ", every category" : ", sneakers"}${H.session?.sessionId ? ` · Session ${H.session.sessionId.slice(-6)}` : ""}`} />
          : <Row icon="count" title="No hub chosen" sub="Pick a hub above" />}
        {H.canAdjust && <EnginePause loc="marathon-pine" label="Pine shop" />}
        {H.hub && COUNT_MODE_HUBS.includes(H.hub) && H.canAdjust && <CountMode hub={H.hub} />}
      </Group>
      {/* For a counter who is not an admin this is how it works, not a failure: said once, at the door, as today. */}
      {!H.canAdjust && <div className="nx-note nx-t-fn nx-l2" data-testid="counter-note" style={{ padding: "0 var(--m-side) 12px" }}>Count freely: nothing you enter here moves stock. Where your count matches, tap Confirm. Where it differs, type what is really on the shelf and tap Record. An admin applies the correction afterwards.</div>}
    </>
  );
}

/** C019: the same switch, the same one-shot read and write (CountModeToggle.engine.jsx). */
function CountMode({ hub }) {
  const E = useCountModeEngine({ hub });
  const text = !mayWrite("countMode") ? NOT_TESTED : E.msg ? E.msg : !E.state ? "Reading…" : E.mixed ? "Mixed: one is on, one is off. Switch on to set both." : E.on ? "On. Switch off when the count is finished." : "Off";
  return <Row icon="pulse" title="Hub 3 Counting" sub={<span className={E.msg ? "nx-red" : E.on ? "nx-amber" : undefined}>{text}</span>} data-testid="count-mode-toggle"
    right={<Switch on={E.on} onChange={() => { if (!mayWrite("countMode")) return; E.flip(); }} label="Hub 3 counting: engine paused, uncounted sales not deducted" disabled={E.busy || !E.state || !mayWrite("countMode")} />} />;
}
/** C036: the same switch for the Pine shop (EnginePauseToggle.engine.jsx). On means PAUSED, as today. */
function EnginePause({ loc, label }) {
  const E = useEnginePauseEngine({ loc, label });
  const text = !mayWrite("enginePause") ? NOT_TESTED : E.msg ? E.msg : !E.state ? "Reading…" : E.on ? "Paused: no new refill requests for the Pine shop. Switch off when the count is finished." : "Engine on for the Pine shop";
  return <Row icon="clock" title={`${label} Counting`} sub={<span className={E.msg ? "nx-red" : E.on ? "nx-amber" : undefined}>{text}</span>} data-testid="engine-pause-toggle"
    right={<Switch on={E.on} onChange={() => { if (!mayWrite("enginePause")) return; E.flip(); }} label={`${label} counting: refill requests paused`} disabled={E.busy || !E.state || !mayWrite("enginePause")} />} />;
}

function Body({ H }) {
  const pending = H.pendingApply && H.canAdjust ? H.pendingApply : null;
  return (
    <>
      <div className="nx-under">
        <Segmented label="List" value={H.tab} onChange={H.setTab}
          options={[["count", "Count"], ["history", pending ? `History, ${pending} to Apply` : "History", H.history.length || null]]} />
      </div>
      {H.writesBlocked && <Group footer={<Warn text={`Counting is paused. The off-shelf picture (displays at shops, waiting orders) did not load${H.offError ? ` (${H.offError})` : ""}, so nothing is recorded against bare booked totals. Tap Refresh to try again.`} />}><Row icon="warning" title="Counting Paused" /></Group>}
      {H.tab === "count" ? <CountList H={H} /> : <History H={H} />}
    </>
  );
}

// ── C097: the list, 50 to a page as today ──
function CountList({ H }) {
  const q = H.query.trim(), add = H.addQuery.trim();
  return (
    <>
      <Search value={H.query} onChange={(v) => { H.setQuery(v); H.setPage(0); }} placeholder="Filter this hub's list: name or code" />
      <Search value={H.addQuery} onChange={H.setAddQuery} placeholder="On the shelf but not listed? Add it" data-testid="add-search" />
      {add && (H.addMatches.length === 0
        ? <Group footer={`No product matches "${add}" that is not already listed.`}><Row title="No Match" /></Group>
        : <Group header="Add From Zero">{H.addMatches.map((p) => (
          <div key={p.id} className="nx-item" style={{ "--nx-ph": "44px", minHeight: 60 }}>
            <button type="button" className="nx-item__tap" aria-label={`Add ${p.name}`} data-act="add" onClick={() => H.addProduct(p)} />
            <ProductPic product={p} size={44} />
            <span className="nx-row__t"><span className="nx-clip">{p.name}</span><span className="nx-t-fn nx-l2">No stock cell at this hub, starts from 0</span></span>
          </div>))}</Group>)}
      {H.filtered.length === 0
        ? (q ? <State icon="search" title="No Results" text={`Nothing on this hub's list matches "${q}".`} /> : <State icon="box" title="Nothing to Count" text="No products hold stock cells here." />)
        : <div data-testid="count-list">{H.visible.map((row) => <ProductRow key={row.id} H={H} row={row} />)}</div>}
      {H.pageCount > 1 && (
        <div className="nx-under" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <button type="button" className="nx-cap nx-cap--grey" disabled={H.safePage === 0} onClick={() => H.setPage(H.safePage - 1)}>Previous</button>
          <span className="nx-t-fn nx-l2 nx-num" style={{ textAlign: "center" }}>Page {H.safePage + 1} of {H.pageCount} · {H.filtered.length} products</span>
          <button type="button" className="nx-cap nx-cap--grey" disabled={H.safePage >= H.pageCount - 1} onClick={() => H.setPage(H.safePage + 1)}>Next</button>
        </div>
      )}
    </>
  );
}

// ── C097/C098: one product, closed until tapped ──
function ProductRow({ H, row }) {
  const open = H.openRow === row.id;
  const E = useHubCountRowEngine({ row, counted: H.counted });
  const url = primaryPhotoUrl(row);
  const bits = [row.code, `${row.sizes.length} size${row.sizes.length === 1 ? "" : "s"}`];
  return (
    <>
      <div className="nx-item" style={{ "--nx-ph": "56px", opacity: E.settled && !open ? 0.55 : 1 }} data-row={row.id}>
        <button type="button" className="nx-item__tap" aria-expanded={open} aria-label={row.name} data-act="row" onClick={() => H.setOpenRow(open ? "" : row.id)} />
        {url ? <button type="button" className="nx-live" aria-label={`Photo of ${row.name}`} onClick={() => H.setPhoto(url)}><ProductPic product={H.productsById.get(row.id) || row} size={56} /></button> : <ProductPic product={row} size={56} />}
        <span className="nx-row__t">
          <span className="nx-clip2">{E.settled && <Icon name="check" size={15} className="nx-green" />} {row.name}</span>
          <span className="nx-t-fn nx-l2">{bits.filter(Boolean).join(" · ")}
            {row.seeded && <span className="nx-amber"> · added from zero</span>}
            {E.doneCount > 0 && !E.settled && <span> · {E.doneCount} done</span>}
            {E.staleCount > 0 && <span className="nx-amber"> · {E.staleCount} changed since counting, recount</span>}</span>
        </span>
        <span style={{ display: "grid", justifyItems: "end", flex: "none" }}><span className="nx-t-h nx-num">{row.displayTotal}</span><span className="nx-t-c1 nx-l2">on hand</span></span>
      </div>
      {open && <Group>{row.sizes.map((size) => <SizeRow key={size.sizeKey} H={H} row={row} size={size} />)}</Group>}
    </>
  );
}

// ── C098: one size. The button is Confirm until the number differs, then Adjust (admin) or Record (counter) ──
function SizeRow({ H, row, size }) {
  const key = cellKey(row.id, size.sizeKey), record = H.counted[key], busy = H.busyCell === key;
  const off = H.offFor ? H.offFor(row, size) : { total: 0, parts: [] }, value = H.inputs[key] ?? "";
  const E = useHubCountSizeEngine({ size, record, recounting: H.recounting.has(key), canAdjust: H.canAdjust, off, value });
  if (E.done) {
    const tone = record.settled === false ? "nx-red" : E.pendingFlag ? "nx-amber" : E.recDelta === 0 ? "nx-green" : "nx-amber";
    const word = record.settled === false ? "Re-check shelf:" : "Counted";
    return (
      <Row title={`Size ${size.label}`} data-size={size.sizeKey}
        sub={<span className={tone}>{word} {record.actual}{Number(record.offShelf) > 0 && ` (+${record.offShelf} off-shelf)`}{E.recDelta !== 0 && ` (${E.recDelta > 0 ? "+" : ""}${E.recDelta})`}
          {E.pendingFlag && " · waiting for an admin to apply"}{record.settled === false && ` · cell now reads ${record.live}`}</span>}
        right={<button type="button" className="nx-cap nx-cap--grey" data-act="recount" disabled={busy} onClick={() => H.onRecount(row, size)}>Recount</button>} />
    );
  }
  const notNumber = E.typed !== "" && E.parsed == null, needsCount = E.negative && E.parsed == null;
  const act = E.isMismatch ? (H.canAdjust ? "Adjust" : "Record") : "Confirm";
  const job = { Adjust: "hubAdjust", Record: "hubRecord", Confirm: "hubConfirm" }[act];
  const go = () => { if (!mayWrite(job)) return undefined; return E.isMismatch ? (H.canAdjust ? H.onAdjust(row, size, E.parsed) : H.onFlag(row, size, E.parsed)) : H.onConfirm(row, size); };
  const notes = [];
  if (E.stale) notes.push(`Counted ${record.actual} on ${String(record.at || "").slice(0, 10)}, then +${Number(record.staleDelta) || 0} landed from a released shipment${record.staleAt ? ` on ${String(record.staleAt).slice(0, 10)}` : ""}. Count this shelf again.`);
  if (off.total > 0) notes.push(`${Math.max(0, Number(size.expected))} booked${off.parts.map((p) => ` · ${p.qty} ${p.label}`).join("")} · expect ${E.expDisp} here${off.parts.some((p) => !p.verified) ? " · the display's shop is not on record, count only this shelf" : ""}`);
  return (
    <div data-size={size.sizeKey}>
      <Field label={`Size ${size.label}`} value={value} onChange={(v) => H.setInputs((i) => ({ ...i, [key]: v }))} inputMode="numeric" clear={false}
        placeholder={E.stale ? "Recount" : "On shelf"} autoFocus={H.recounting.has(key)} hint={`${E.expDisp} on shelf${needsCount ? ". Type a real count, 0 counts" : ""}${mayWrite(job) ? "" : ` · ${act}: ${NOT_TESTED}`}`}
        suffix={<button type="button" className={cx("nx-cap", E.isMismatch ? "nx-cap--tint" : undefined)} data-act={act.toLowerCase()} disabled={busy || notNumber || needsCount || !mayWrite(job)} style={{ minWidth: 86 }} onClick={go}>{act}</button>} />
      {notes.map((n) => <div key={n} className="nx-t-fn nx-amber" style={{ padding: "0 16px 10px" }}>{n}</div>)}
    </div>
  );
}

// ── C099: every recorded cell, newest first; Apply for admins ──
function History({ H }) {
  const E = useHubCountHistoryEngine({ rows: H.history });
  if (E?.engineReady !== true) return <State icon="clock" title="Nothing Recorded Yet" text="Counted cells show up here, newest first." />;
  return (
    <Group header={`${H.history.length} recorded${E.pending ? ` · ${E.pending} awaiting apply` : ""}`}
      footer={E.unsettled > 0 ? <Warn text={`${E.unsettled} cell${E.unsettled === 1 ? "" : "s"} did not settle at the counted number. Walk back and count again.`} /> : undefined}>
      {H.history.map((r) => {
        const expDisp = Math.max(0, Number(r.expected)), changed = r.delta !== 0;
        const sub = [`Size ${r.sizeLabel}`, changed ? `${expDisp} → ${r.actual + r.offShelf}` : `counted ${r.actual}`,
          r.offShelf > 0 ? `${r.offShelfNote || `${r.offShelf} off-shelf`} stays booked` : null, Number(r.expected) < 0 ? "was under 0" : null,
          r.pending ? "stock not yet corrected" : null, r.unsettled ? `cell reads ${r.live}` : null, r.at ? relTime(r.at) : null].filter(Boolean).join(" · ");
        return (
          <Row key={r.key} icon={r.unsettled ? "warning" : r.pending ? "clock" : "check"} title={<span className="nx-clip">{r.name}</span>} sub={sub} data-history={r.key}
            right={<>
              {changed && <span className={cx("nx-t-h nx-num", r.delta > 0 ? "nx-green" : "nx-red")}>{r.delta > 0 ? "+" : ""}{r.delta}</span>}
              {r.pending && H.canAdjust && <button type="button" className="nx-cap" data-act="apply" disabled={H.busyVariance === r.key || !mayWrite("hubApply")} onClick={() => { if (!mayWrite("hubApply")) return; H.applyVariance(r); }}>Apply</button>}
            </>} />
        );
      })}
    </Group>
  );
}
