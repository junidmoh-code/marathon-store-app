// ─── SHELF CHECKS (stock.shelfchecks: A104, C238, C239) ──────────────────────
// Today Source mounts <ShelfChecksPanel loc="central" stripOnly /> above every tab: the website orders that
// reached Central, read every minute through webShelfList (ShelfChecksPanel.engine.jsx, the same engine here).
// stripOnly means the shelf-check card itself (C238's Show/Hide, C239's Found / Not found / count rows) draws
// nothing anywhere today (switched off 26 Nov 2026, App.jsx SourceView comment): it is not drawn here either.
//
// The strip's own list and answers (Found, Not found, Put back) are WebsiteOrdersStrip.jsx's, lifted word for word
// (WebsiteOrdersStrip.engine.jsx): useWebsiteOrdersEngine orders the rows and gives the handover words;
// useWebsiteOrderRowEngine holds each row's state and complete(), the completeDisplayCheck call. The panel hands
// them store "central", central and its own re-read (load) as onDone (ShelfChecksPanel.jsx line 133), as here.
// Each answer is a write: off with "Not tested yet" until its key passes (src/next/writes.js).
//
// ShelfChecksRow is the strip's place at the top of Restock (stock.restock, P07): one row, always there, with the
// count once known, so its space never changes (as Source's KeepHeight keeps it today). P07 places it:
// <ShelfChecksRow /> as the first thing in its Page.
import React, { useEffect, useState } from "react";
import { WebOrderCode, WebWaitChip } from "../../components/online/WebOrderBadge";
import { useWebsiteOrderRowEngine, useWebsiteOrdersEngine } from "../../pages/DisplayChecks/WebsiteOrdersStrip.engine.jsx";
import { Group, NavRow, Page, Photo, Row, SkeletonRows, State } from "../kit";
import { useNav } from "../nav";
import { writeSwitch } from "../writes";
import { openOldApp } from "../registry";
import { SHELF_TRIO, ShelfEngine, mayOpenShelf, useShelf } from "../hosts/P10-moves.jsx";

// The one write switch (src/next/writes.js): a key goes true here only with its passed same-writes job and review.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
const NotTested = ({ k }) => (mayWrite(k) ? null : <span className="nx-t-fn nx-l2" data-untested={k}>Not tested yet</span>);
const WAIT_MS = 4000;
const EMPTY = [];

function WebRow({ row, handover, now, onDone }) {
  const R = useWebsiteOrderRowEngine({ store: "central", row, handover, now, central: true, onDone });
  const ret = R.isReturn, size = R.size;
  const pull = `Pull it and ${handover.charAt(0).toLowerCase()}${handover.slice(1)}.`;
  const notFoundKey = "shelf-notfound";
  return (
    <div className="nx-item nx-order" data-web="" data-web-row={row.key}>
      <Photo src={row.photoUrl || null} size={60} radius={10} />
      <span className="nx-order__t">
        <span className="nx-order__h"><WebOrderCode code={R.code} size={22} />{R.note && <span className="nx-t-fn nx-l2 nx-clip">{R.note}</span>}{!ret && <WebWaitChip since={row.createdAt || row.activatedAt} now={now} />}</span>
        <span className="nx-t-sub nx-clip2" style={{ fontWeight: 700 }}>{row.productName || "Item"}</span>
        <span className="nx-t-fn nx-l2 nx-num">{size ? `Size ${size} · ` : ""}Qty {row.qty || 1}</span>
        {row.movedNote && <span className="nx-t-fn nx-yellow">{row.movedNote}</span>}
        {row.checkProperly === true && <span role="alert" className="nx-t-fn nx-red" style={{ fontWeight: 700 }}>CHECK PROPERLY. Website order.</span>}
        <span className={`nx-t-fn ${ret ? "nx-green" : ""}`}>{ret ? "Return to shelf: the customer swapped it. Put it back on the floor." : pull}</span>
        {R.error && <span className="nx-t-fn nx-red" role="status">{R.error}</span>}
        {ret ? <NotTested k="shelf-putback" /> : <><NotTested k="shelf-found" /><NotTested k={notFoundKey} /></>}
        <span className="nx-order__f nx-live"><span style={{ flex: 1 }} />
          {ret ? <button type="button" className="nx-cap" data-act="put-back" disabled={R.busy || !mayWrite("shelf-putback")}
              onClick={() => { if (!mayWrite("shelf-putback")) return; R.complete("put_back"); }}>Put Back</button>
            : <><button type="button" className={`nx-cap nx-cap--grey${R.confirmNotFound ? " nx-red" : ""}`} data-act="not-found" disabled={R.busy || !mayWrite(notFoundKey)}
                onClick={() => { if (!mayWrite(notFoundKey)) return; if (R.confirmNotFound) R.complete("not_found"); else R.setConfirmNotFound(true); }}>{R.confirmNotFound ? "Tap Again: Not Found" : "Not Found"}</button>
              <button type="button" className="nx-cap" data-act="found" disabled={R.busy || !mayWrite("shelf-found")}
                onClick={() => { if (!mayWrite("shelf-found")) return; R.complete("handed"); }}>Found</button></>}
        </span>
      </span>
    </div>
  );
}

export function ShelfChecksScreen() {
  const E = useShelf();
  const L = useWebsiteOrdersEngine({ store: "central", rows: E?.webRows || EMPTY, central: true, onDone: E?.load || null });
  // The engine gives nothing both while the first list is on its way and when this account may not read it (or
  // Central's list is off): today the strip then draws nothing. Here: loading for a moment, then a plain answer.
  const [waited, setWaited] = useState(false);
  useEffect(() => { const id = setTimeout(() => setWaited(true), WAIT_MS); return () => clearTimeout(id); }, []);
  // Opening the list is itself a write (key shelfChecksOpen): while it is off, nothing is called; today's app has it.
  if (E?.gated) return <Page title="Shelf Checks"><State icon="globe" title="Not Tested Yet" text="Central's website orders are read here once this screen's test has passed. Until then they are in Source in the current app."
    action={{ text: "Open in the Current App", onClick: () => openOldApp("stock.restock") }} /></Page>;
  if (!E || !E.engineReady) return <Page title="Shelf Checks">{waited
    ? <State icon="globe" title="Nothing to Show" text="No website orders have reached Central, or this account does not see them. The list is read again every minute." />
    : <SkeletonRows n={4} photo={60} />}</Page>;
  const rows = L?.engineReady ? L.ordered : EMPTY;
  return (
    <Page title="Shelf Checks">
      {!rows.length ? <State icon="check" title="Nothing Waiting" text="Website orders that reach Central show here. The list is read again every minute." />
        : <>
          <Group footer="A found piece goes on the next morning stock run. Not Found needs a second tap."><Row icon="globe" title="Website Orders" count={rows.length} /></Group>
          {rows.map((r) => <WebRow key={r.key} row={r} handover={L.handover} now={L.now} onDone={E.load} />)}
        </>}
    </Page>
  );
}

/** For P07: the top row of Restock, the way into Shelf Checks. While opening the list is not tested (key
 *  shelfChecksOpen), nothing is read: it says so and opens today's app. Once it is, it mounts the one engine for
 *  Central's list (shared with Shelf Checks) and shows how many website orders wait. */
export function ShelfChecksRow() {
  const nav = useNav();
  const [on] = useState(mayOpenShelf);   // decided once per mount: the engine is never mounted while off
  // Today Refill History is a tab inside Source and the strip sits above every tab, so one panel stays mounted (its
  // timer running) across them. Here History and Shelf Checks are screens pushed over Restock: the one engine stays
  // mounted while any of the three is on top, so going there and back makes no new call. Another bottom tab, or
  // another screen on top, unmounts it, as leaving Source does today.
  const stack = nav?.stacks?.stock || [];
  const keep = nav?.tab === "stock" && SHELF_TRIO.test(stack[stack.length - 1]?.key || "");
  if (!on) return <Group><Row icon="globe" title="Website Orders" sub="Not tested yet: open them in the current app" chevron onClick={() => openOldApp("stock.restock")} data-act="shelf-old" /></Group>;
  return (
    <>
      {keep && <ShelfEngine />}
      <ShelfLink />
    </>
  );
}
// Reads the engine's answer beside it, not above it: the engine hands a new value each time it draws, so the one
// that mounts it must not redraw on that value.
function ShelfLink() {
  const E = useShelf();
  const count = E?.engineReady === true ? E.webRows.length : null;
  return <Group><NavRow to="stock.shelfchecks" icon="globe" title="Website Orders" badge={count || undefined}
    sub={count == null ? "Central's website orders" : count ? "Pull them and put them on the morning stock run" : "None waiting"} /></Group>;
}
