// ─── SHELF CHECKS (stock.shelfchecks: A104, C238, C239) ──────────────────────
// Today Source mounts <ShelfChecksPanel loc="central" stripOnly /> above every tab: the website orders that
// reached Central, read every minute through webShelfList (ShelfChecksPanel.engine.jsx, the same engine here).
// stripOnly means the shelf-check card itself (C238's Show/Hide, C239's Found / Not found / count rows) draws
// nothing anywhere today (switched off 26 Nov 2026, App.jsx SourceView comment): it is not drawn here either.
//
// The strip's own answers (Found, Not found, Put back) are completeDisplayCheck calls inside the Row component
// of src/pages/DisplayChecks/WebsiteOrdersStrip.jsx: copied word for word in hosts/P10-moves-drawn.jsx
// (useWebRowEngine), with the panel's own re-read (load) as onDone, exactly as the panel hands it today.
//
// ShelfChecksRow is the strip's place at the top of Restock (stock.restock, P07): one row with the count,
// shown once there is something waiting, which then keeps its space while the screen is open (as Source's
// KeepHeight does today). P07 places it: <ShelfChecksRow /> as the first thing in its Page.
import React, { useEffect, useState } from "react";
import { useShelfChecksEngine } from "../../components/online/ShelfChecksPanel.engine.jsx";
import { WebOrderCode, WebWaitChip, useNowTick } from "../../components/online/WebOrderBadge";
import { CENTRAL_HANDOVER_TEXT, rowCode } from "../../pages/DisplayChecks/WebsiteOrdersStrip.jsx";
import { Group, NavRow, Page, Photo, Row, SkeletonRows, State } from "../kit";
import { useNav, useScreen } from "../nav";
import { useWebRowEngine } from "../hosts/P10-moves-drawn.jsx";
import { Untested, tested } from "../hosts/P10-moves-tested.js";
import { SHELF_PROPS, useShelf } from "../hosts/P10-moves.jsx";

const WAIT_MS = 4000;
const byWait = (rows) => [...rows].sort((a, b) => (Number(a.createdAt || a.activatedAt) || 0) - (Number(b.createdAt || b.activatedAt) || 0));
const pull = `Pull it and ${CENTRAL_HANDOVER_TEXT.charAt(0).toLowerCase()}${CENTRAL_HANDOVER_TEXT.slice(1)}.`;

function WebRow({ row, now, onDone }) {
  const R = useWebRowEngine({ store: "central", row, central: true, onDone });
  const ret = R.isReturn, size = R.size, { code, note } = rowCode(row);
  return (
    <div className="nx-item nx-order" data-web="" data-web-row={row.key}>
      <Photo src={row.photoUrl || null} size={60} radius={10} />
      <span className="nx-order__t">
        <span className="nx-order__h"><WebOrderCode code={code} size={22} />{note && <span className="nx-t-fn nx-l2 nx-clip">{note}</span>}{!ret && <WebWaitChip since={row.createdAt || row.activatedAt} now={now} />}</span>
        <span className="nx-t-sub nx-clip2" style={{ fontWeight: 700 }}>{row.productName || "Item"}</span>
        <span className="nx-t-fn nx-l2 nx-num">{size ? `Size ${size} · ` : ""}Qty {row.qty || 1}</span>
        {row.movedNote && <span className="nx-t-fn nx-yellow">{row.movedNote}</span>}
        {row.checkProperly === true && <span role="alert" className="nx-t-fn nx-red" style={{ fontWeight: 700 }}>CHECK PROPERLY. Website order.</span>}
        <span className={`nx-t-fn ${ret ? "nx-green" : ""}`}>{ret ? "Return to shelf: the customer swapped it. Put it back on the floor." : pull}</span>
        {R.error && <span className="nx-t-fn nx-red" role="status">{R.error}</span>}
        <Untested name="shelf.answer" />
        <span className="nx-order__f nx-live"><span style={{ flex: 1 }} />
          {ret ? <button type="button" className="nx-cap" data-act="put-back" disabled={R.busy || !tested("shelf.answer")} onClick={() => R.complete("put_back")}>Put Back</button>
            : <><button type="button" className={`nx-cap nx-cap--grey${R.confirmNotFound ? " nx-red" : ""}`} data-act="not-found" disabled={R.busy || !tested("shelf.answer")}
                onClick={() => (R.confirmNotFound ? R.complete("not_found") : R.setConfirmNotFound(true))}>{R.confirmNotFound ? "Tap Again: Not Found" : "Not Found"}</button>
              <button type="button" className="nx-cap" data-act="found" disabled={R.busy || !tested("shelf.answer")} onClick={() => R.complete("handed")}>Found</button></>}
        </span>
      </span>
    </div>
  );
}

export function ShelfChecksScreen() {
  const E = useShelf(), now = useNowTick();
  // The engine gives nothing both while the first list is on its way and when this account may not read it (or
  // Central's list is off): today the strip then draws nothing. Here: loading for a moment, then a plain answer.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const id = setTimeout(() => setWaited(true), WAIT_MS); return () => clearTimeout(id); }, []);
  if (!E || !E.engineReady) return <Page title="Shelf Checks">{waited
    ? <State icon="globe" title="Nothing to Show" text="No website orders have reached Central, or this account does not see them. The list is read again every minute." />
    : <SkeletonRows n={4} photo={60} />}</Page>;
  const rows = byWait(E.webRows);
  return (
    <Page title="Shelf Checks">
      {!rows.length ? <State icon="check" title="Nothing Waiting" text="Website orders that reach Central show here. The list is read again every minute." />
        : <>
          <Group footer="A found piece goes on the next morning stock run. Not Found needs a second tap."><Row icon="globe" title="Website Orders" count={rows.length} /></Group>
          {rows.map((r) => <WebRow key={r.key} row={r} now={now} onDone={E.load} />)}
        </>}
    </Page>
  );
}

/** Reads only while the screen holding the row is the one in front, as Source reads only while it is open. */
function Watch({ onCount }) {
  const v = useShelfChecksEngine(SHELF_PROPS);
  const n = v?.engineReady === true ? v.webRows.length : null;
  useEffect(() => { if (n != null) onCount(n); }, [n, onCount]);
  return null;
}

/** For P07: the top row of Restock. Nothing until a website order waits; then it keeps its place. */
export function ShelfChecksRow() {
  const nav = useNav(), scr = useScreen();
  const front = nav.tab === "stock" && scr.active !== false;
  const [count, setCount] = useState(0), [seen, setSeen] = useState(false);
  useEffect(() => { if (count > 0) setSeen(true); }, [count]);
  return (
    <>
      {front && <Watch onCount={setCount} />}
      {(seen || count > 0) && (
        <Group><NavRow to="stock.shelfchecks" icon="globe" title="Website Orders" badge={count || undefined} sub={count ? "Pull them and put them on the morning stock run" : "None waiting"} /></Group>
      )}
    </>
  );
}
