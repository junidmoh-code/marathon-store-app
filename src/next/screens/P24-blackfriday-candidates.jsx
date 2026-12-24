// ─── P24 BF CANDIDATES (products.bf.candidates): old stock that is not selling, in the new app (S145-REDESIGN) ──
// Everything it knows and does is the old card's own engine (BfCandidatesScreen.engine.jsx, run by the P24 host): the
// same tabs, cut-off, lists kept in place, prices, extend, Not for sale and undo. This file only draws it with the kit.
// BUTTONS THAT WRITE (a sale price, extend, end, Not for sale, photos) are off with "Not tested yet" until each one's
// same-writes job and review pass (PASSED in P24-blackfriday-parts.jsx, the one switch src/next/writes.js). Reading, tabs, cut-off, Select and the
// Removed list work.
import React from "react";
import { createPortal } from "react-dom";
import { Button, Group, IconButton, Page, Row, Segmented, Sheet, SkeletonRows, State, Warn, cx } from "../kit";
import { DateField, PickerRow, useNewRowsTap } from "../parts";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { useBfCandidates } from "../hosts/P24-blackfriday.jsx";
import { Act, NOT_TESTED, NotOpened, NotTestedNote, WHOLE, guard, tested, useWindowIsPage } from "./P24-blackfriday-parts.jsx";
import { CandBoxTools } from "./P24-blackfriday-more.jsx";
import { price, TAB_LABEL, CUTOFFS, MAX_PICK, useBfCandidateRowEngine, useBfExtendEngine } from "../../components/bfCandidates/BfCandidatesScreen.engine.jsx";

const WRITES = ["sale", "extend", "endSale", "notForSale", "undoRemove", "generate", "replace", "use"];
const when = (ms, o) => new Date(ms).toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", ...o });

export default BfCandidates;
export function BfCandidates() {
  const C = useBfCandidates();
  const nav = useNav();
  useWindowIsPage(!!C && !C.off);
  if (C && C.off) return <NotOpened title="BF Candidates" screenKey="products.bf.candidates" />;
  if (!C) return <Page title="BF Candidates"><SkeletonRows n={5} photo={76} /></Page>;
  const { view, tab, list, counts, rows, selecting, error, loading } = C;
  // "Store re-tag lists" is P01's screen (C285): the link shows only where that screen is in the app.
  const retag = ["shop.retag", "you.retag"].find((k) => SCREENS[k]);
  return (
    <>
      <Page title="BF Candidates" context={<span className="nx-t-fn nx-l2">Old stock that isn't selling · in-store sale only</span>}
        trail={<>
          <IconButton icon="returns" label="Refresh" disabled={C.refreshing} onClick={C.refreshNow} />
          <button type="button" className="nx-ib" style={{ width: "auto", padding: "0 8px" }} aria-pressed={selecting} data-testid="cand-select" onClick={() => { C.setSelecting((s) => !s); C.setTicks(new Set()); }}>{selecting ? "Cancel" : "Select"}</button>
        </>}
        under={<Segmented label="Candidate lists" value={tab} onChange={(t) => { C.setTab(t); C.setTicks(new Set()); }}
          options={Object.keys(TAB_LABEL).map((t) => [t, TAB_LABEL[t], (t === "onsale" ? counts.onSale : counts[t]) ?? 0])} />}
        footer={selecting ? <SelectBar C={C} /> : null}>
        <NotTestedNote actions={WRITES} />
        <Group footer={view && view.posting && view.posting.banner ? view.posting.banner : null}>
          <Row icon="tag" title={C.endsLine} sub={counts.onSale > 0 ? `${counts.onSale} on sale` : "nothing on sale yet"}
            right={<Act act="extend" kind="tint" disabled={!(counts.onSale > 0)} onClick={() => C.setDialog({ type: "extend", pids: null, n: counts.onSale })}>Extend</Act>} />
          {retag && <Row icon="printer" title="Store re-tag lists" chevron onClick={() => nav.push(retag)} />}
          {tab !== "onsale" && <PickerRow label="In store since" value={C.cutoff} onChange={C.setCutoff} options={((view && view.cutoffs) || CUTOFFS).map((c) => ({ value: c.key, label: c.label }))} />}
        </Group>
        {view && view.endPassed && (
          <Group footer="That date has passed. New sales end at 23:59 on this day.">
            <DateField label="New sales end" value={C.newEnd} min={view.today || undefined} onChange={C.setNewEnd} />
          </Group>
        )}
        {error && !rows.length && <State icon="warning" title="Could not load the list" text={String(error)} action={{ text: "Try Again", onClick: () => C.load() }} />}
        {loading && !list.rows.length && <SkeletonRows n={5} photo={76} />}
        {!loading && !error && !list.rows.length && (
          <State icon="tag" title={tab === "onsale" ? "Nothing is on sale" : view && view.meta ? `Nothing in ${TAB_LABEL[tab]}` : "The list has not been built yet"}
            text={tab === "onsale" ? "Type a price on a row and tap Put on sale."
              : view && view.meta ? `Nothing in ${TAB_LABEL[tab]} has stock on hand that arrived by the end of ${C.cutoffLabel}, has been on a shop or hub shelf for 30 days and has sold under 10% of it.${view.meta.ledgerFirst ? ` The stock records start on ${when(view.meta.ledgerFirst, { day: "numeric", month: "short", year: "numeric" })}.` : ""}`
                : "It is built every night; the first one is on its way."} />
        )}
        {list.rows.length > 0 && (
          <div role="list">
            {list.rows.map(({ item: r, ...lr }) => <CandRow key={r.pid} r={r} lr={lr} C={C} />)}
          </div>
        )}
        {view && view.more && <Group><Row title={`Show more (${(view.total || 0) - rows.length} more)`} button onClick={C.more} /></Group>}
        {view && view.meta && view.meta.builtAt && <p className="nx-t-fn nx-l2" style={{ textAlign: "center" }}>List built {when(view.meta.builtAt, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>}
        <Group><Row title={`Removed (${counts.removed || 0})`} chevron onClick={C.openRemoved} data-testid="cand-removed" /></Group>
      </Page>
      {tested("replace") && <input ref={C.fileRef} aria-label="Replace photo file" type="file" accept="image/*" hidden onChange={guard("replace", (e) => C.uploadPicked(e.target.files && e.target.files[0]))} />}
      <Confirm C={C} />
      {C.dialog && C.dialog.type === "extend" && <Extend key="extend" C={C} />}
      <Removed C={C} />
      <Float C={C} />
    </>
  );
}

/** One candidate: what it is, how it sells, its sale, its price box and photo buttons (the old Row, line for line). */
export function CandRow({ r, lr, C }) {
  const busy = C.busyPids.has(r.pid) || !!C.working, making = C.making[r.pid], failed = C.failed[r.pid];
  const waiting = C.view && C.view.posting && C.view.posting.waiting;
  const R = useBfCandidateRowEngine({
    r, names: C.names, thumb: C.api.thumb, waiting, selecting: C.selecting, ticked: C.ticks.has(r.pid), onTick: C.tick,
    onSale: (rs, p, after) => C.saveSale(rs.map((x) => x.pid), p, null, after), onExtend: (pids) => C.setDialog({ type: "extend", pids, n: pids.length }), onEnd: C.doEnd, onRemove: C.doRemove,
    busy, making, failed, onGenerate: C.generate, onReplace: C.replace, onUseCurrent: C.useCurrent, boxApi: C.api.boxFind ? C.api : null, boxOffer: C.boxOffers[r.pid] || null,
  });
  const label = lr.done || (lr.gone ? "Off this list" : null);
  const ticked = C.ticks.has(r.pid);
  return (
    <>
    <div role="listitem" className="nx-item nx-order" data-stable-key={lr.key} data-stable-done={label ? (lr.done ? "done" : "gone") : undefined} data-focus={C.selecting && ticked ? "" : undefined} style={{ "--nx-ph": "76px" }} data-pid={r.pid}>
      {C.selecting && !label && <button type="button" className="nx-item__tap" role="checkbox" aria-checked={ticked} aria-label={`Select ${r.name}`} onClick={() => C.tick(r.pid)} />}
      <span className="nx-ph" style={{ width: 76, height: 76 }}>{r.photo ? <img src={C.api.thumb(r.photo)} alt="" loading="lazy" style={WHOLE} data-testid={`cand-thumb-${r.pid}`} /> : <span className="nx-t-fn" style={{ padding: 6 }}>No photo: it won't post</span>}</span>
      <div className="nx-order__t">
        <span className={cx("nx-clip2 nx-t-h", label && "nx-l3")}>{r.name}</span>
        <span className="nx-t-fn nx-num">{r.qty === null ? "Not on the candidates list any more" : <><b>{r.qty}</b> on hand</>}{r.arrivedOn ? (r.lastReceivedOn ? ` · in since ${r.arrivedOn} · sold ${r.sold} of ${r.received}` : ` · arrived ${r.arrivedOn} · received ${r.received} · sold ${r.sold}`) : null}</span>
        {r.lastReceivedOn && <span className="nx-t-fn nx-l2">Last received {r.lastReceivedOn}{r.firstArrivedOn && r.firstArrivedOn !== r.arrivedOn ? ` · first arrived ${r.firstArrivedOn}` : ""}</span>}
        {r.freshQty > 0 && <span className="nx-t-fn nx-yellow" data-mixed="">Judged on the {r.oldQty} older unit{r.oldQty === 1 ? "" : "s"}; {r.freshQty} more arrived {r.freshFromOn || "since"}.</span>}
        <span className="nx-t-fn nx-l2 nx-num">Stock {r.stockPrice ? price(r.stockPrice) : "not set"} · Retail {r.retailPrice ? price(r.retailPrice) : "not set"}</span>
        {R.locs && <span className="nx-t-fn nx-l2 nx-clip2">{R.locs}</span>}
        {r.sale && <span className="nx-t-fn nx-amber nx-num"><span className="nx-t-h">{price(r.sale.price)} · On sale until {r.sale.until}<span className={r.posted ? "nx-green" : "nx-l2"}> · {r.posted ? "Posted to the groups" : !r.photo ? "No photo: not posting" : waiting || "Queued to post"}</span></span></span>}
        {label ? (
          <div className="nx-live nx-order__f">
            <span className={cx("nx-t-sub", lr.done ? "nx-green" : "nx-l2")}><span className="nx-t-h">{label}</span></span>
            {lr.done === "Not for sale ✓" && <Act act="undoRemove" kind="tint" disabled={C.restoring.has(r.pid)} onClick={() => C.undoRemove(r.pid, C.listRef.current)}>{C.restoring.has(r.pid) ? "Undoing…" : "Undo"}</Act>}
          </div>
        ) : !C.selecting && (
          <>
            <div className="nx-live nx-order__f" style={{ flexWrap: "wrap", gap: 8, padding: "6px 0" }}>
              {/* style: until the kit has a wrapping action row (asked of S145-REDESIGN) */}
              <span className="nx-search__f" style={{ flex: "0 1 120px", margin: 0 }}><input aria-label={`Sale price for ${r.name}`} inputMode="decimal" value={R.text} disabled={busy || !tested("sale")} placeholder={r.sale ? "New price" : "Sale price"} onChange={(e) => R.setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") guard("sale", R.put)(); }} /></span>
              <Act act="sale" kind={r.sale ? "tint" : "fill"} disabled={busy || !R.typed.price} onClick={R.put}>{r.sale ? "Edit price" : "Put on sale"}</Act>
              {r.sale && <Act act="extend" disabled={busy} onClick={() => C.setDialog({ type: "extend", pids: [r.pid], n: 1 })}>Extend</Act>}
              {r.sale && <Act act="endSale" red disabled={busy} onClick={() => C.doEnd([r.pid])}>Remove from sale</Act>}
              <Act act="notForSale" disabled={busy} onClick={() => C.doRemove([r.pid])}>Not for sale</Act>
            </div>
            <div className="nx-live nx-order__f" style={{ flexWrap: "wrap", gap: 8 }}>
              {/* style: until the kit has a wrapping action row (asked of S145-REDESIGN) */}
              {making ? <span role="status" className="nx-t-fn nx-amber">{making}</span> : failed ? (
                <>
                  <span role="alert" className="nx-t-fn nx-red">Failed: {failed.reason}</span>
                  <Act act="generate" kind="tint" onClick={() => C.generate(r)}>Retry</Act>
                  <Act act="replace" onClick={() => C.replace(r)}>Replace photo</Act>
                </>
              ) : (
                <>
                  {R.chosen && r.ownPhoto && <Act act="use" onClick={() => C.useCurrent(r)}>Use current photo</Act>}
                  <Act act="generate" kind="tint" onClick={() => C.generate(r)}>{R.chosen ? "Regenerate" : "Generate"}</Act>
                  <Act act="replace" onClick={() => C.replace(r)}>Replace photo</Act>
                  {R.chosen && <span className="nx-t-fn nx-l2">{r.posted ? "Already posted; this photo goes with the next post" : "Posting with the photo shown"}</span>}
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
    {/* The box cards under the row, on the page's own card grid, not inside the text column. */}
    {!label && !C.selecting && !making && !failed && <CandBoxTools r={r} C={C} />}
    </>
  );
}

/** Select: one price for every ticked item, Extend, Not for sale, Select all. */
function SelectBar({ C }) {
  const { picked, rows } = C;
  const onSale = picked.filter((r) => r.sale);
  return (
    <div className="nx-foot" data-testid="cand-select-bar">
      <FloatItems C={C} />
      <div className="nx-t-sub" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span className="nx-t-h" style={{ flex: 1 }}>{picked.length} selected</span>
        <button type="button" className="nx-cap nx-cap--grey" onClick={() => C.setTicks(new Set(rows.slice(0, MAX_PICK).map((r) => r.pid)))}>Select all {Math.min(rows.length, MAX_PICK)}</button>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="nx-search__f" style={{ flex: "0 1 140px", margin: 0 }}><input aria-label="Sale price for every ticked item" inputMode="decimal" value={C.bulkText} disabled={!tested("sale")} placeholder="One price for all" onChange={(e) => C.setBulkText(e.target.value)} /></span>
        <Act act="sale" kind="fill" disabled={!picked.length || !C.bulk.price || !!C.working} onClick={() => C.saveSale(picked.map((r) => r.pid), C.bulk.price, null, () => C.setBulkText(""))}>Put {picked.length || ""} on sale</Act>
        <Act act="extend" disabled={!onSale.length} onClick={() => C.setDialog({ type: "extend", pids: onSale.map((r) => r.pid), n: onSale.length })}>Extend</Act>
        <Act act="notForSale" disabled={!picked.length} onClick={() => C.doRemove(picked.map((r) => r.pid))}>Not for sale</Act>
        {WRITES.some((w) => !tested(w)) && <span className="nx-t-fn nx-l3">{NOT_TESTED}</span>}
      </div>
    </div>
  );
}

/** A price at or above the stock price: said before anything is saved. */
function Confirm({ C }) {
  const d = C.dialog && C.dialog.type === "confirm" ? C.dialog : null;
  return (
    <Sheet open={!!d} onClose={() => C.setDialog(null)} title="Not Lower Than the Stock Price" detent="content"
      footer={d && <>
        <Button kind="red" disabled={!tested("sale") || !!C.working} onClick={guard("sale", () => C.saveSale(d.pids, d.price, d.need.map((n) => n.pid), d.after))}>{C.working || `Save at ${price(d.price)} anyway`}{tested("sale") ? "" : ` (${NOT_TESTED})`}</Button>
        <Button kind="grey" onClick={() => C.setDialog(null)}>Go back</Button>
      </>}>
      {d && (
        <div className="nx-t-sub">
          <p>At {price(d.price)}, resellers would pay the same or MORE than they do now for:</p>
          <Group>{d.need.slice(0, 12).map((n) => <Row key={n.pid} title={n.name} sub={n.stockPrice ? `stock price ${price(n.stockPrice)}` : `no stock price set; retail ${price(n.retailPrice)}`} />)}{d.need.length > 12 && <Row title={`and ${d.need.length - 12} more`} />}</Group>
          {d.pids.length > d.need.length && <p>Saving puts all {d.pids.length} selected products on sale at this price, these included.</p>}
          <p>Nothing has been saved yet.</p>
        </div>
      )}
    </Sheet>
  );
}

/** Extend one sale or all of them to a new end day. */
function Extend({ C }) {
  const d = C.dialog;
  const X = useBfExtendEngine({ n: d.n, view: C.view, working: C.working, onClose: () => C.setDialog(null), onSave: (day) => C.doExtend(d.pids, day) });
  return (
    <Sheet open onClose={() => C.setDialog(null)} title={`Extend ${d.n === 1 ? "This Sale" : `All ${d.n} Sales`}`} detent="content"
      footer={<Button disabled={!tested("extend") || !X.endDay || !!C.working} onClick={guard("extend", () => C.doExtend(d.pids, X.endDay))}>{C.working || "Extend"}{tested("extend") ? "" : ` (${NOT_TESTED})`}</Button>}>
      <Group footer="The sale ends at 23:59 that day."><DateField label="New end date" value={X.endDay} min={(C.view && C.view.today) || undefined} onChange={X.setEndDay} /></Group>
    </Sheet>
  );
}

/** Removed: Not for sale, each with Undo. */
function Removed({ C }) {
  const d = C.dialog && C.dialog.type === "removed" ? C.dialog : null;
  return (
    <Sheet open={!!d} onClose={() => C.setDialog(null)} title="Removed: Not for Sale">
      {d && (!d.list ? <SkeletonRows n={3} photo={0} /> : !d.list.length ? <State icon="tag" title="Nothing removed" /> : (
        <Group footer={tested("undoRemove") ? null : NOT_TESTED}>
          {d.list.map((x) => <Row key={x.pid} title={x.name} right={<Act act="undoRemove" kind="tint" onClick={() => C.undoRemove(x.pid)}>Undo</Act>} />)}
        </Group>
      ))}
    </Sheet>
  );
}

/** Anything to say at the bottom: new rows held back, "showing the last list", the error, the message. Pure. */
export function hasFloat(C) {
  const stale = C.stale && C.loading && C.rows.length > 0, err = C.error && C.rows.length > 0;
  return !!(C.list.newCount > 0 || stale || err || C.toast);
}

/**
 * Over the list at the bottom: new rows held back, the error, "showing the last list", the message. Shown in Select
 * mode too, as today: there it is drawn inside the Select bar, above its buttons (FloatItems in SelectBar), so it
 * never lies over Put on sale / Extend / Not for sale.
 */
function Float({ C }) {
  const scr = useScreen();
  const el = typeof document !== "undefined" ? document.getElementById("nx-float") : null;
  if (!el || !scr.active || C.selecting || !hasFloat(C)) return null;
  return createPortal(<div className="nx-float"><FloatItems C={C} /></div>, el);
}

/** The bottom messages themselves, for the float layer or the Select bar. */
export function FloatItems({ C }) {
  const showNew = useNewRowsTap(C.list.newCount, C.list.showNew);
  const stale = C.stale && C.loading && C.rows.length > 0, err = C.error && C.rows.length > 0;
  if (!hasFloat(C)) return null;
  return (
    <div style={{ display: "grid", gap: 6 }} data-testid="cand-float">
      {C.list.newCount > 0 && <Button kind="tint" onClick={showNew} data-testid="new-rows-bar">{C.list.newCount} new, tap to show</Button>}
      {stale && <p className="nx-note nx-t-fn nx-l2" role="status" style={{ margin: 0 }}>Showing the last list; checking for changes…</p>}
      {err && <div className="nx-note" role="alert" style={{ margin: 0 }}><span className="nx-t-sub nx-red" style={{ flex: 1 }}>{C.error}</span><button type="button" className="nx-cap nx-cap--grey" onClick={() => C.load()}>Try again</button></div>}
      {C.toast && <p className="nx-note nx-t-sub" role="status" style={{ margin: 0 }}>{C.toast}</p>}
    </div>
  );
}
