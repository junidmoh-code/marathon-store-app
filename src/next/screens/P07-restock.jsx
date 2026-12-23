// ─── RESTOCK (P07-restock): stock.restock ────────────────────────────────────
// Today's Source screen: one refill list per hub or shop this person may see.
// The list a person works is chosen at the top (as the tabs do today); a hub that
// splits by line has Sneakers / Clothing under the title. Every size line has
// Fulfil (or Available) and Out of Stock; Fulfil opens the supply sheet
// (stock.restock.supply), whose Transfer & Fulfil sends in the background as
// today. Everything read, worked out and written is the old code: SourceView
// lifted, RefillQueue copied word for word (src/next/hosts/P07-restock*.jsx).
// This file only draws. Refill History is its own screen (another builder's).
import React from "react";
import { labelFor } from "../../components/stock/locations";
import { formatDuration, refillAgeTone } from "../../utils/duration";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { Button, Group, NavRow, Page, Row, Segmented, Sheet, SkeletonRows, State, Stepper, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
// A104, Shelf checks, is P10's: its row sits first on Restock, as the strip sits above Source today. It draws nothing
// for an account that may not see shelf checks. P10-moves.jsx comes with P10 in the combined build.
import { ShelfChecksRow } from "./P10-moves.jsx";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { writeSwitch } from "../writes";
import { useQueue, useSource } from "../hosts/P07-restock";
import { chooseLine } from "../hosts/P07-restock-glue";
import { SENDING_MSG, fmtSaDateTime, isProblemMsg, useSupplyPanel } from "../hosts/P07-restock-queue";
import { ProductPic, useGrow } from "./shared";

const HISTORY = "refillhistory";
/** "Size M-32", item-aware as today's SizeTag; nothing at all for an empty size, as SizeTag draws nothing. */
const sizeText = (r) => (r?.size == null || r.size === "" ? "" : `Size ${formatSize(r.size, r)}`);

// THE ONE WRITE SWITCH (src/next/writes.js). A button that writes stays off, with "Not tested yet" beside it, until
// its same-writes job AND its review have passed; then its key goes into PASSED with the test named. One key per job
// shape, so a pass on one shape cannot switch on another: fulfil-request, fulfil-partial, fulfil-sale,
// out-of-stock-request, out-of-stock-sale, available, complete-no-transfer, undo, undo-completed, release-now.
// Kept out of PASSED for good: release-now (no job can answer its window.prompt); available, complete-no-transfer,
// fulfil-sale, out-of-stock-sale (no sale line exists today: SALE_RAISED_REQUESTS is false, so every sale row is
// "covered"); undo (only a sale line that left has it) and undo-completed (Completed Today holds sale rows only).
const PASSED = {
  // "Fulfil a request: claim, transfer movement, request answer" (+ as the owner). S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B. Review PASS a05064390a48d5760.
  "fulfil-request": true,
  // "Fulfil part of a request (one less, with the stepper)". S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B. Review PASS a05064390a48d5760.
  "fulfil-partial": true,
  // "Out of Stock on a request" (+ as the owner). S145T batch 3 run 51461979195, provisional, confirm on batch 4 version B. Review PASS a05064390a48d5760.
  "out-of-stock-request": true,
};
export const mayWrite = writeSwitch(PASSED);
/** The handler itself refuses too, whatever the button shows. */
const guard = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn?.(...a); };
const NotYet = () => <span className="nx-t-fn nx-l3" data-testid="not-tested">Not tested yet</span>;
/** The jobs a request line can offer this person. The sale-line jobs have no line today (see above), so they are not asked. */
const jobsFor = (S) => ["fulfil-request", "fulfil-partial", "out-of-stock-request", ...(S.actorRole === "admin" ? ["release-now"] : [])];

/** The count beside a tab, as today's Source tab bar works it out. */
function badgeOf(S, key) {
  const { hubBadges, sectionTabLoc } = S;
  return /*<< App.jsx */key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0/*>>*/;
}

/** Today's Source tab bar, one tap per list as today: a Segmented for 2 to 4 tabs, a wrapping chip row for more
 *  (until the shared chip row lands). Same tabs and same remembered tab (usePersistedTab("source")). Refill History is
 *  its own screen now: choosing it remembers the tab, as today, and opens that screen. Short labels: "Hub 1", not
 *  "Hub 1 Refill", so four fit on a phone. */
function ListBar({ S }) {
  const nav = useNav();
  const tabs = S.sourceTabs;
  if (tabs.length < 2) return null;
  const short = (t) => (t.key === HISTORY ? "History" : t.label.replace(/ Refill$/, ""));
  const pick = (key) => { S.setTab(key); if (key === HISTORY && SCREENS["stock.restock.history"]) nav.push("stock.restock.history"); };
  const count = (t) => (t.key === HISTORY ? undefined : badgeOf(S, t.key) || undefined);
  if (tabs.length <= 4) return <Segmented label="List" value={S.tab} options={tabs.map((t) => [t.key, short(t), count(t)])} onChange={pick} />;
  return (
    <div role="group" aria-label="List" style={{ display: "flex", flexWrap: "wrap", gap: 8 }} data-chips="">
      {tabs.map((t) => (
        <button key={t.key} type="button" aria-pressed={t.key === S.tab} onClick={() => pick(t.key)} data-tab-key={t.key}
          // 44 px to tap (press, 24 Dec); the count has its room from the first draw, so a badge arriving moves nothing.
          className={`nx-cap nx-live ${t.key === S.tab ? "nx-cap--tint" : "nx-cap--grey"}`} style={{ height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
          {short(t)}{t.key !== HISTORY && <small className="nx-num" style={{ marginLeft: 5, display: "inline-block", minWidth: "2ch", textAlign: "left", fontVariantNumeric: "tabular-nums" }}>{count(t) || ""}</small>}</button>
      ))}
    </div>
  );
}

function Age({ fromMs, now, pre = "", style }) {
  if (!Number.isFinite(fromMs) || fromMs === Infinity) return null;
  const ms = now - fromMs, tone = refillAgeTone(ms);
  return <span className={`nx-num ${tone === "red" ? "nx-red" : tone === "amber" ? "nx-yellow" : "nx-l2"}`} style={style}>{pre}waiting {formatDuration(ms)}</span>;
}

/** The supply sheet (today: the panel under a line). Reads the supply counts when it opens, as today. */
/** The key of a send: a request sent whole, a request sent in part, or a sale line. "In part" is measured against
 *  what the request ASKS (wantQty = remaining), not against cap, which is also held down by Central's count: a
 *  request for 5 with 3 at Central sends 3 of 5, and fulfilRequest writes the part-send shape for it. */
export const fulfilKey = (isReq, q, wantQty) => (!isReq ? "fulfil-sale" : q < wantQty ? "fulfil-partial" : "fulfil-request");

function SupplySheet({ supply, isReq, onClose }) {
  const P = useSupplyPanel(supply);
  const label = (l) => l.label || labelFor(l.id, P.locationsReg);
  return (
    <Sheet open onClose={onClose} sticky={P.busy} title="Supply From" detent="content"
      footer={<>
        <Button busy={P.busy} disabled={!P.pick || !mayWrite(fulfilKey(isReq, P.q, P.wantQty))} onClick={guard(fulfilKey(isReq, P.q, P.wantQty), P.confirm)} data-act="transfer">Transfer &amp; Fulfil</Button>{!mayWrite(fulfilKey(isReq, P.q, P.wantQty)) && <NotYet />}
        {P.onWithoutTransfer && <Button kind="plain" disabled={P.busy || !mayWrite("complete-no-transfer")} onClick={guard("complete-no-transfer", P.onWithoutTransfer)} data-act="without-transfer">Complete Without Stock Transfer</Button>}
        {P.onWithoutTransfer && !mayWrite("complete-no-transfer") && <NotYet />}
      </>}>
      <Group footer={<span style={{ display: "block", minHeight: 18, visibility: P.willNotDeduct ? "visible" : "hidden" }} aria-hidden={!P.willNotDeduct}>{P.willNotDeduct ? `Not counted at ${label({ id: P.pick })}. Units will be added to ${P.destLabel} only.` : " "}</span>}>
        {P.sources.map((l) => {
          const a = P.avail ? P.avail[l.id] : undefined;
          return <Row key={l.id} title={label(l)} value={P.avail == null ? "…" : a == null ? "Uncounted" : String(a)} check={P.pick === l.id} disabled={P.busy} onClick={() => P.setPick(l.id)} data-act={`from-${l.id}`} />;
        })}
      </Group>
      {(P.cap > 1 || P.wantQty > 1) && (
        <Group>
          <Row title="Quantity" sub={`of ${P.cap} open`} style={{ visibility: P.cap > 1 ? "visible" : "hidden" }}
            right={<><span className="nx-t-h nx-num" style={{ minWidth: 28, textAlign: "center" }}>{P.q}</span><Stepper label="quantity" onMinus={() => P.setQty(P.q - 1)} onPlus={() => P.setQty(P.q + 1)} minusOff={P.busy} plusOff={P.busy} /></>} />
        </Group>
      )}
      {P.err && <div className="nx-note"><Warn text={P.err} /></div>}
    </Sheet>
  );
}

/** One size line: size, how many, and its two answers. A line that left stays, greyed, with what happened. */
function Line({ Q, row, gone }) {
  const L = Q.lineFor(row);
  const msg = L.msg;
  if (gone) {
    const undo = Q.goneUndo(row);
    return (
      <div className="nx-item" data-row={row.rowKey} data-gone="" style={{ opacity: 0.55 }}>
        <span className="nx-row__t"><span>{sizeText(row)}</span><span className="nx-t-fn nx-l2">{Q.goneLabel(row) || "No longer open"}</span></span>
        {undo && <button type="button" className="nx-cap nx-cap--grey nx-live" data-act="undo" disabled={!mayWrite("undo")} onClick={guard("undo", undo.onClick)}>Undo</button>}{undo && !mayWrite("undo") && <NotYet />}
      </div>
    );
  }
  return (
    <div className="nx-item" data-row={row.rowKey} data-origin={row.origin} style={{ opacity: L.busy ? 0.6 : 1, flexWrap: "wrap" }}>
      {/* Never narrower than the size and its count (320 px, 24 Dec): with no room, Fulfil and Out of Stock drop below. */}
      <span className="nx-row__t" style={{ minWidth: 112, flex: "1 1 112px" }}>
        <span className="nx-clip"><b>{sizeText(row)}</b> <span className="nx-amber nx-num">×{L.remaining}</span></span>
        <span className="nx-t-fn nx-l2 nx-clip">
          {[L.sent > 0 && `${L.sent} sent`, row.policyCap && `keeps ${row.policyCap.keep}`, row.webRef && `Website ${row.webRef}`].filter(Boolean).join(" · ") || " "}
        </span>
      </span>
      <button type="button" className="nx-cap nx-cap--tint nx-live" disabled={L.busy || (!L.canAct && !mayWrite("available"))} onClick={L.canAct ? L.onToggleFulfil : guard("available", L.onToggleFulfil)} data-act="fulfil">{L.canAct ? "Fulfil" : "Available"}</button>
      <button type="button" className="nx-cap nx-cap--grey nx-live" disabled={L.busy || !mayWrite(L.isReq ? "out-of-stock-request" : "out-of-stock-sale")} onClick={guard(L.isReq ? "out-of-stock-request" : "out-of-stock-sale", L.onOutOfStock)} data-act="out">Out of Stock</button>
      <span className={`nx-t-fn ${isProblemMsg(msg) ? "nx-red" : msg === SENDING_MSG ? "nx-l2" : "nx-green"}`} data-line-msg style={{ flexBasis: "100%", minHeight: 18 }}>{msg || ([L.isReq ? "out-of-stock-request" : "out-of-stock-sale", L.isReq ? "fulfil-request" : "fulfil-sale", ...(L.canAct ? [] : ["available"])].every(mayWrite) ? null : "Not tested yet")}</span>
    </div>
  );
}

function QueueBody({ S, Q }) {
  const app = useRoot();
  const product = (id) => Q.byId.get(id) || app?.products?.find((p) => p.id === id);
  const [n, end] = useGrow(Q.drawCards.length, `${Q.dest}|${Q.mode}`);
  const open = Q.openRow && Q.drawCards.flatMap((c) => c.lines).find((l) => !l.gone && l.item.row.rowKey === Q.openRow);
  const openLine = open ? Q.lineFor(open.item.row) : null;
  return (
    <>
      <Group footer={Q.releaseErr ? <Warn text={Q.releaseErr} /> : Q.viewingOnly ? <Warn text="You need a stock role to transfer. Viewing only." /> : undefined}>
        {/* The status text wraps beside its capsules, never under them (390 sheet, 24 Dec). */}
        <div className="nx-row" data-testid="status">
          <span className="nx-t-sub" style={{ flex: "1 1 0", minWidth: 0, overflowWrap: "anywhere" }}>{Q.statusText}</span>
          <>
            {Q.stable.newCount > 0 && <button type="button" className="nx-cap nx-cap--tint nx-live" onClick={Q.stable.showNew} data-act="show-new">{Q.stable.newCount} New</button>}
            {Q.hasDetail && <button type="button" className="nx-cap nx-cap--grey nx-live" onClick={Q.toggleDetail} aria-expanded={Q.detailOpen} data-act="detail">{Q.detailOpen ? "Hide" : "Details"}</button>}
          </>
        </div>
      </Group>

      {Q.detailOpen && Q.hasDetail && <>
        {Q.groupedWaiting.map((g) => (
          <Group key={`wait-${g.key}`} header={undefined}>
            <Row title={g.productName} icon={undefined} right={<Age fromMs={g.oldestMs} now={Q.now} style={{ flexShrink: 0, fontSize: ".8125rem" }} />} />
            {g.rows.map((row) => (
              <Row key={row.rowKey} title={`${sizeText(row)} ×${row.qty || 1}`} sub={`Raised ${fmtSaDateTime(row.createdAt)}${row.webRef ? ` · Website ${row.webRef}` : ""}`}
                right={Q.canRelease(row) ? <>{!mayWrite("release-now") && <NotYet />}<button type="button" className="nx-cap nx-cap--tint nx-live" disabled={Q.releasingId !== null || !mayWrite("release-now")} onClick={guard("release-now", () => Q.releaseNow(row))} data-act="release">{Q.releasingId === row.id ? "Releasing…" : "Release Now"}</button></> : null} />
            ))}
          </Group>
        ))}
        <Group header="Already Covered">
          {Q.covered.map((r) => <Row key={`cov-${r.id}`} title={Q.byId.get(r.productId)?.name || r.productId} sub={`${sizeText(r)}: asked ×${r.qty || 1}, ${r.onHand} on the shelf at ${Q.destLabel}. The engine withdraws it on its next scan.`} />)}
          {Q.cappedSale.covered.map((r) => (
            <Row key={`cov-${r.rowKey}`} title={Q.byId.get(r.productId)?.name || r.productName || r.productId}
              sub={`${sizeText(r)}: ${r.policyCap.keep == null
                ? `sold ×${r.policyCap.asked}; no policy at ${Q.destLabel}, and only the scan raises requests. Nothing to send from here.`
                : `${Q.destLabel} keeps ${r.policyCap.keep}, has ${r.policyCap.onHand} on the shelf${r.policyCap.inbound > 0 ? ` and ${r.policyCap.inbound} on the way` : ""}.${r.policyCap.scan ? " The hourly scan asks for this size by policy. Nothing to send from here." : " Nothing to send."}`}`} />
          ))}
        </Group>
      </>}

      {!Q.drawCards.length && !Q.shadows.length ? <State icon="check" title="Nothing to Pick" text={Q.statusText} /> : null}
      {Q.drawCards.slice(0, n).map((card) => {
        const first = card.lines[0].item.row;
        return (
          <Group key={card.drawKey}>
            <div className="nx-item" style={{ "--nx-ph": "56px" }}>
              <ProductPic product={product(first.productId) || { name: card.productName }} size={56} />
              {/* The name has the width (two lines), the waiting time goes under it (320 px, 24 Dec). */}
              <span className="nx-row__t"><span className="nx-clip2">{card.productName}</span><span className="nx-t-fn nx-l2">{card.lines.length} size{card.lines.length === 1 ? "" : "s"}<Age pre=" · " fromMs={card.oldestMs} now={Q.now} /></span></span>
            </div>
            {card.lines.map(({ item, key, gone }) => <Line key={key} Q={Q} row={item.row} gone={gone} />)}
          </Group>
        );
      })}
      {end}

      <Group header={Q.shadows.length ? "Shadow Preview" : undefined} footer={Q.shadows.length ? "The engine would raise these in Live Mode. Nothing to do." : undefined}>
        {Q.shadows.map((row) => <Row key={row.rowKey} title={row.productName} sub={`${sizeText(row)} ×${row.qty || 1}`} />)}
      </Group>

      {Q.completedSale.length > 0 && (
        <Group>
          <Row title="Completed Today" count={Q.completedSale.length} chevron onClick={() => Q.setCompletedOpen((v) => !v)} aria-expanded={Q.completedOpen} data-act="completed" />
          {Q.completedOpen && Q.completedSale.map((c) => (
            <Row key={`done:${c.date}:${c.key}:${c.size}`} title={c.productName}
              sub={`${sizeText(c)}${c.qty > 1 ? ` ×${c.qty}` : ""} · ${c.response === "available" ? "Fulfilled" : "Out of Stock"}`}
              right={<>{!mayWrite("undo-completed") && <NotYet />}<button type="button" className="nx-cap nx-cap--grey nx-live" disabled={!mayWrite("undo-completed")} onClick={guard("undo-completed", () => Q.undoCompleted(c))} data-act="undo-completed">Undo</button></>} />
          ))}
        </Group>
      )}

      {openLine && openLine.fulfilOpen && <SupplySheet key={Q.openRow} supply={openLine.supply} isReq={openLine.isReq} onClose={openLine.supply.onCancel} />}
    </>
  );
}

export function Restock() {
  const S = useSource(), Q0 = useQueue();
  if (!S) return <Page title="Restock"><SkeletonRows n={5} /></Page>;
  const Q = Q0 && Q0.tab === S.tab ? Q0 : null;   // the list of the tab just left is never drawn under the new one
  const history = S.tab === HISTORY;
  const h = Q?.mode ? Q.dest : null;
  const lines = h ? (
    <Segmented label="Line" value={Q.mode}
      options={[["sneakers", "Sneakers", S.hubLineCounts[h]?.sneakers || undefined], ["clothing", "Clothing", S.hubLineCounts[h]?.clothing || undefined]]}
      onChange={(val) => chooseLine(S, h, val)} />
  ) : null;
  // The Sneakers / Clothing row keeps its space whenever one of this person's lists can show it (Hub 2, Hub 3), so
  // switching list never moves the list below (press, 24 Dec). The space is exactly a Segmented's: 32 px + 6 px above and below (.nx-seg).
  const canLines = S.sourceTabs.some((t) => t.key === "clothing" || S.sectionTabLoc[t.key] === "hub3");
  const linesRoom = lines || (canLines ? (
    <div aria-hidden="true" style={{ height: 44 }} data-lines-room="" />
  ) : null);
  const bar = <ListBar S={S} />, many = S.sourceTabs.length > 4;
  const under = S.sourceTabs.length >= 2 || linesRoom ? <>{bar}{linesRoom}</> : null;
  return (
    <Page title="Restock" under={under} stick={(many ? Math.ceil(S.sourceTabs.length / 3) * 52 : S.sourceTabs.length >= 2 ? 56 : 0) + (linesRoom ? 56 : 0)}>
      <ShelfChecksRow />
      {!history && S.canTransfer && <CurrentAppRow screen="stock.restock" may={jobsFor(S).map((j) => mayWrite(j))} />}
      {history ? (
        // Refill History was the tab open last. It is its own screen here.
        <Group footer="Choose a list above to work it.">{SCREENS["stock.restock.history"] ? <NavRow to="stock.restock.history" title="Refill History" icon="clock" /> : <Row title="Refill History" />}</Group>
      ) : Q ? <QueueBody S={S} Q={Q} /> : <SkeletonRows n={5} />}
    </Page>
  );
}
