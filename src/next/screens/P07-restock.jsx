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
import { Button, Group, Icon, Menu, NavRow, Page, Row, Segmented, Sheet, SkeletonRows, State, Stepper, Warn } from "../kit";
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

// THE ONE WRITE SWITCH (src/next/writes.js). A button that writes stays off, with "Not tested yet" beside it, until
// its same-writes job AND its review have passed; then its key goes into PASSED with the test named. One key per job.
// Release now stays out of PASSED: no same-writes job can answer its window.prompt.
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
/** The handler itself refuses too, whatever the button shows. */
const guard = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn?.(...a); };
const NotYet = () => <span className="nx-t-fn nx-l3" data-testid="not-tested">Not tested yet</span>;

/** The count beside a tab, as today's Source tab bar works it out. */
function badgeOf(S, key) {
  const { hubBadges, sectionTabLoc } = S;
  return /*<< App.jsx */key === "hub1refill" ? (hubBadges.hub1 || 0) : key === "clothing" ? (hubBadges.hub2 || 0) : sectionTabLoc[key] ? (hubBadges[sectionTabLoc[key]] || 0) : 0/*>>*/;
}

/** The list chooser above the title: today's Source tabs. */
function ListMenu({ S }) {
  const nav = useNav();
  const cur = S.sourceTabs.find((t) => t.key === S.tab);
  const items = S.sourceTabs.map((t) => {
    const n = t.kind === "history" ? 0 : badgeOf(S, t.key);
    return { key: t.key, text: `${t.label}${n ? ` · ${n}` : ""}`, gap: t.kind === "history", icon: t.key === S.tab ? "check" : undefined, onClick: () => { S.setTab(t.key); if (t.key === HISTORY && SCREENS["stock.restock.history"]) nav.push("stock.restock.history"); } };
  });
  return (
    <Menu items={items} label="Choose a list" className="nx-context">
      {cur?.label || "Choose a List"}<Icon name="down" size={15} />
    </Menu>
  );
}

function Age({ fromMs, now }) {
  if (!Number.isFinite(fromMs) || fromMs === Infinity) return null;
  const ms = now - fromMs, tone = refillAgeTone(ms);
  return <span className={`nx-t-fn nx-num ${tone === "red" ? "nx-red" : tone === "amber" ? "nx-yellow" : "nx-l2"}`} style={{ flexShrink: 0 }}>waiting {formatDuration(ms)}</span>;
}

/** The supply sheet (today: the panel under a line). Reads the supply counts when it opens, as today. */
function SupplySheet({ supply, onClose }) {
  const P = useSupplyPanel(supply);
  const label = (l) => l.label || labelFor(l.id, P.locationsReg);
  return (
    <Sheet open onClose={onClose} sticky={P.busy} title="Supply From" detent="content"
      footer={<>
        <Button busy={P.busy} disabled={!P.pick || !mayWrite("fulfil")} onClick={guard("fulfil", P.confirm)} data-act="transfer">Transfer &amp; Fulfil</Button>{!mayWrite("fulfil") && <NotYet />}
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
        <span className="nx-row__t"><span>Size {formatSize(row.size)}</span><span className="nx-t-fn nx-l2">{Q.goneLabel(row) || "No longer open"}</span></span>
        {undo && <button type="button" className="nx-cap nx-cap--grey nx-live" data-act="undo" disabled={!mayWrite("undo")} onClick={guard("undo", undo.onClick)}>Undo</button>}{undo && !mayWrite("undo") && <NotYet />}
      </div>
    );
  }
  return (
    <div className="nx-item" data-row={row.rowKey} data-origin={row.origin} style={{ opacity: L.busy ? 0.6 : 1, flexWrap: "wrap" }}>
      <span className="nx-row__t" style={{ minWidth: 0, flex: "1 1 0" }}>
        <span className="nx-clip"><b>Size {formatSize(row.size)}</b> <span className="nx-amber nx-num">×{L.remaining}</span></span>
        <span className="nx-t-fn nx-l2 nx-clip">
          {[L.sent > 0 && `${L.sent} sent`, row.policyCap && `keeps ${row.policyCap.keep}`, row.webRef && `Website ${row.webRef}`].filter(Boolean).join(" · ") || " "}
        </span>
      </span>
      <button type="button" className="nx-cap nx-cap--tint nx-live" disabled={L.busy || (!L.canAct && !mayWrite("available"))} onClick={L.canAct ? L.onToggleFulfil : guard("available", L.onToggleFulfil)} data-act="fulfil">{L.canAct ? "Fulfil" : "Available"}</button>
      <button type="button" className="nx-cap nx-cap--grey nx-live" disabled={L.busy || !mayWrite("out-of-stock")} onClick={guard("out-of-stock", L.onOutOfStock)} data-act="out">Out of Stock</button>
      <span className={`nx-t-fn ${isProblemMsg(msg) ? "nx-red" : msg === SENDING_MSG ? "nx-l2" : "nx-green"}`} data-line-msg style={{ flexBasis: "100%", minHeight: 18 }}>{msg || (["out-of-stock", "fulfil", ...(L.canAct ? [] : ["available"])].every(mayWrite) ? null : "Not tested yet")}</span>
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
        <Row title={<span className="nx-clip" style={{ display: "block" }}>{Q.statusText}</span>} data-testid="status"
          right={<>
            {Q.stable.newCount > 0 && <button type="button" className="nx-cap nx-cap--tint nx-live" onClick={Q.stable.showNew} data-act="show-new">{Q.stable.newCount} New</button>}
            {Q.hasDetail && <button type="button" className="nx-cap nx-cap--grey nx-live" onClick={Q.toggleDetail} aria-expanded={Q.detailOpen} data-act="detail">{Q.detailOpen ? "Hide" : "Details"}</button>}
          </>} />
      </Group>

      {Q.detailOpen && Q.hasDetail && <>
        {Q.groupedWaiting.map((g) => (
          <Group key={`wait-${g.key}`} header={undefined}>
            <Row title={g.productName} icon={undefined} right={<Age fromMs={g.oldestMs} now={Q.now} />} />
            {g.rows.map((row) => (
              <Row key={row.rowKey} title={`Size ${formatSize(row.size)} ×${row.qty || 1}`} sub={`Raised ${fmtSaDateTime(row.createdAt)}${row.webRef ? ` · Website ${row.webRef}` : ""}`}
                right={Q.canRelease(row) ? <>{!mayWrite("release-now") && <NotYet />}<button type="button" className="nx-cap nx-cap--tint nx-live" disabled={Q.releasingId !== null || !mayWrite("release-now")} onClick={guard("release-now", () => Q.releaseNow(row))} data-act="release">{Q.releasingId === row.id ? "Releasing…" : "Release Now"}</button></> : null} />
            ))}
          </Group>
        ))}
        <Group header="Already Covered">
          {Q.covered.map((r) => <Row key={`cov-${r.id}`} title={Q.byId.get(r.productId)?.name || r.productId} sub={`Size ${formatSize(r.size)}: asked ×${r.qty || 1}, ${r.onHand} on the shelf at ${Q.destLabel}. The engine withdraws it on its next scan.`} />)}
          {Q.cappedSale.covered.map((r) => (
            <Row key={`cov-${r.rowKey}`} title={Q.byId.get(r.productId)?.name || r.productName || r.productId}
              sub={`Size ${formatSize(r.size)}: ${r.policyCap.keep == null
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
              <span className="nx-row__t"><span className="nx-clip2">{card.productName}</span><span className="nx-t-fn nx-l2">{card.lines.length} size{card.lines.length === 1 ? "" : "s"}</span></span>
              <Age fromMs={card.oldestMs} now={Q.now} />
            </div>
            {card.lines.map(({ item, key, gone }) => <Line key={key} Q={Q} row={item.row} gone={gone} />)}
          </Group>
        );
      })}
      {end}

      <Group header={Q.shadows.length ? "Shadow Preview" : undefined} footer={Q.shadows.length ? "The engine would raise these in Live Mode. Nothing to do." : undefined}>
        {Q.shadows.map((row) => <Row key={row.rowKey} title={row.productName} sub={`Size ${formatSize(row.size)} ×${row.qty || 1}`} />)}
      </Group>

      {Q.completedSale.length > 0 && (
        <Group>
          <Row title="Completed Today" count={Q.completedSale.length} chevron onClick={() => Q.setCompletedOpen((v) => !v)} aria-expanded={Q.completedOpen} data-act="completed" />
          {Q.completedOpen && Q.completedSale.map((c) => (
            <Row key={`done:${c.date}:${c.key}:${c.size}`} title={c.productName}
              sub={`Size ${formatSize(c.size)}${c.qty > 1 ? ` ×${c.qty}` : ""} · ${c.response === "available" ? "Fulfilled" : "Out of Stock"}`}
              right={<>{!mayWrite("undo-completed") && <NotYet />}<button type="button" className="nx-cap nx-cap--grey nx-live" disabled={!mayWrite("undo-completed")} onClick={guard("undo-completed", () => Q.undoCompleted(c))} data-act="undo-completed">Undo</button></>} />
          ))}
        </Group>
      )}

      {openLine && openLine.fulfilOpen && <SupplySheet key={Q.openRow} supply={openLine.supply} onClose={openLine.supply.onCancel} />}
    </>
  );
}

export function Restock() {
  const S = useSource(), Q0 = useQueue();
  if (!S) return <Page title="Restock"><SkeletonRows n={5} /></Page>;
  const Q = Q0 && Q0.tab === S.tab ? Q0 : null;   // the list of the tab just left is never drawn under the new one
  const history = S.tab === HISTORY;
  const h = Q?.mode ? Q.dest : null;
  const under = h ? (
    <Segmented label="Line" value={Q.mode}
      options={[["sneakers", "Sneakers", S.hubLineCounts[h]?.sneakers || undefined], ["clothing", "Clothing", S.hubLineCounts[h]?.clothing || undefined]]}
      onChange={(val) => chooseLine(S, h, val)} />
  ) : null;
  return (
    <Page title="Restock" context={<ListMenu S={S} />} under={under} stick={under ? 56 : 0}>
      <ShelfChecksRow />
      {history ? (
        // Refill History was the tab open last. It is its own screen here.
        <Group footer="Choose a list above to work it.">{SCREENS["stock.restock.history"] ? <NavRow to="stock.restock.history" title="Refill History" icon="clock" /> : <Row title="Refill History" />}</Group>
      ) : Q ? <QueueBody S={S} Q={Q} /> : <SkeletonRows n={5} />}
    </Page>
  );
}
