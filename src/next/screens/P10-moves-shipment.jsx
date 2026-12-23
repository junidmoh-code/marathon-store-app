// ─── SHIPMENT RELEASE (stock.shipment, C159) ─────────────────────────────────
// Today: src/components/stock/StockHoldRelease.jsx, a GUARDED file. Everything it reads, decides and writes runs
// here through hosts/P10-moves-shipment.jsx: its own words, copied letter for letter (Junid, 23 Dec 2026), on the
// exported stock-hold store and core. This file only draws.
import React, { useEffect, useMemo } from "react";
import { shipmentTitle } from "../../components/stock/stockHoldCore";
import { formatSize } from "../../utils/sizeLabel";
import { formatDuration } from "../../utils/duration";
import { useRoot } from "../engine";
import { Button, Group, Icon, IconButton, Page, Row, SkeletonRows, State, Switch, Warn, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { hubLabelOf, useShipmentReleaseEngine } from "../hosts/P10-moves-shipment.jsx";
import { writeSwitch } from "../writes";

// The one write switch (src/next/writes.js): a key goes true here only with its passed same-writes job and review.
const PASSED = {
  "delegate": true,   // P10-moves/shipment: the owner names a delegate; P10-moves-b/shipment b: the owner removes a delegate — S145T LOOK, confirm on batch 4 version B; review PASS a05064390a48d5760
};
const mayWrite = writeSwitch(PASSED);
const NotTested = ({ k }) => (mayWrite(k) ? null : <span className="nx-t-fn nx-l2" data-untested={k}>Not tested yet</span>);

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const DAY = 24 * 3600e3;

function ShipmentGroup({ E, ship }) {
  const skip = E.notArrived[ship.key] || new Set(), isOpen = E.open === ship.key;
  const releasable = ship.lines.length - skip.size, busy = E.busyKey === ship.key;
  const carried = ship.lines.some((l) => l.carriedFrom) ? " Includes lines carried from an earlier shipment." : "";
  const when = ship.overdueMs > 0 ? `Window passed ${formatDuration(ship.overdueMs)} ago.${carried}` : `Window not reached yet. Release when the box is open.${carried}`;
  return (
    <div data-shipment={ship.key}>
      <Group header={shipmentTitle(ship, hubLabelOf)} footer={ship.overdueMs > 0 ? <Warn text={when} /> : when}>
        <Row icon="box" title={isOpen ? "Hide the Lines" : "Check the Lines"} sub={isOpen ? "Tap Not Arrived on anything missing from the box: it stays held and joins the next shipment." : "Only if something is missing"}
          onClick={() => E.setOpen(isOpen ? "" : ship.key)} aria-expanded={isOpen} data-act="lines" />
        {isOpen && ship.lines.map((l) => {
          const skipped = skip.has(l.lineId);
          return (
            <Row key={l.lineId} title={<span className="nx-clip2">{l.productName || l.productId}</span>}
              sub={<>Size {formatSize(l.size)} · {plural(l.qty, "unit")}{l.uncounted ? " · sent uncounted" : ""}{l.carriedFrom && <span className="nx-amber"> · missed the {String(l.carriedFrom).slice(11, 13)}:{String(l.carriedFrom).slice(13)} box on {String(l.carriedFrom).slice(0, 10)}</span>}</>}
              right={<button type="button" className={`nx-cap ${skipped ? "nx-cap--tint" : "nx-cap--grey"}`} data-act="not-arrived" aria-pressed={skipped} disabled={!!E.busyKey}
                onClick={() => E.toggleNotArrived(ship.key, l.lineId)}>{skipped ? "It Is Here" : "Not Arrived"}</button>} />
          );
        })}
      </Group>
      <div style={{ padding: "0 var(--m-side)", margin: "-14px 0 26px" }}>
        <Button busy={busy} disabled={!!E.busyKey || releasable === 0 || !mayWrite("shipment-release")} data-act="release" onClick={() => { if (!mayWrite("shipment-release")) return; E.doRelease(ship); }}>
          {`Box Arrived: Release${skip.size ? ` ${releasable} of ${ship.lines.length} Lines` : ""}`}
        </Button>
        <NotTested k="shipment-release" />
      </div>
    </div>
  );
}

export function ShipmentScreen() {
  const app = useRoot();
  const viewer = useMemo(() => ({ email: app?.authUser?.email, uid: app?.authUser?.uid }), [app?.authUser?.email, app?.authUser?.uid]);
  // App.jsx gives the old screen the widened stockRole: the release writes are transfer_in movements.
  const E = useShipmentReleaseEngine({ viewer, actorRole: app?.stockRole });
  // The old Toast, shown for exactly as long as the copied flash() keeps it (5, 7, 8 or 9 seconds).
  useEffect(() => { showToast(E.toast ? { text: E.toast.text, bad: E.toast.kind === "err", icon: E.toast.kind === "err" ? "warning" : "check" } : null, 0); }, [E.toast]);

  const page = (body) => <Page title="Shipment Release" trail={<IconButton icon="restock" label="Refresh" onClick={E.reload} disabled={E.loading} />}>{body}</Page>;
  if (E.loading && !E.held && !E.loadError) return page(<SkeletonRows n={3} photo={0} />);
  if (E.loadError) return page(<State icon="warning" title="Did Not Load" text={E.loadError} action={{ text: "Try Again", onClick: E.reload }} />);
  if (!E.allowed) return page(<State icon="person" title="Owner Only" text="Releasing shipments is the owner's action, or a named delegate's. This account is neither." />);
  const r = E.result;
  return page(<>
    {(E.isOwner || E.shipments.length > 0) && <CurrentAppRow screen="stock.shipment" may={["shipment-release", ...(E.isOwner ? ["holding", "delegate"] : [])].map((j) => mayWrite(j))} />}
    {E.oldestMs > 0 && (
      <Group footer={<Warn text={`The oldest pending shipment is ${formatDuration(E.oldestMs)} past its window. While it waits, its hub's counts are too low and sales there can run the books negative. If you are away, name a delegate below.`} />}>
        <Row icon="clock" title="Waiting Past Its Window" value={formatDuration(E.oldestMs)} red={E.oldestMs > DAY} />
      </Group>
    )}
    {!E.shipments.length && <State icon="truck" title="Nothing Pending" text={`Fulfilled boxes show here, grouped by their release window.${E.config?.enabled !== true ? " Holding is off: fulfils credit the hubs at once." : ""}`} />}
    {E.shipments.map((s) => <ShipmentGroup key={s.key} E={E} ship={s} />)}
    {r && r.failures.length > 0 && (
      <Group header={`${plural(r.failures.length, "line")} did not release and stay held`} footer="Release the shipment again to retry. Nothing is credited twice.">
        {r.failures.map((f) => <Row key={f.lineId} red title={f.productName || f.lineId} sub={f.reason} />)}
      </Group>
    )}
    {E.isOwner && <>
      <Group header="Owner Controls" footer="OFF = today's instant credit (the kill switch — key: settings/stockHold/config/enabled)">
        <Row title="Holding" sub={<NotTested k="holding" />} right={<><span className="nx-l2" style={{ display: "inline-block", minWidth: "3ch", textAlign: "right" }}>{E.config?.enabled === true ? "On" : "Off"}</span><Switch on={E.config?.enabled === true} onChange={() => { if (!mayWrite("holding")) return; E.flipEnabled(); }} disabled={E.busyCfg || !mayWrite("holding")} label="Holding" /></>} />
      </Group>
      <Group header="Delegates" footer="Delegates may release shipments while you travel. They see this screen too.">
        {E.users == null ? <Row title="Loading accounts…" />
          : !Object.keys(E.users).length ? <Row title="Could not read the accounts list." red />
            : Object.entries(E.users).map(([uid, u]) => {
              const on = !!(E.config?.delegates && E.config.delegates[uid]), name = u?.username || uid.slice(0, 6);
              return <Row key={uid} title={name} sub={<NotTested k="delegate" />} right={<span style={{ width: 20, height: 20, display: "inline-flex", flexShrink: 0 }}>{on && <Icon name="check" size={20} className="nx-amber" />}</span>} disabled={E.busyCfg || !mayWrite("delegate")} onClick={() => { if (!mayWrite("delegate")) return; E.flipDelegate(uid, name, !on); }} data-act="delegate" aria-pressed={on} />;
            })}
      </Group>
    </>}
  </>);
}
