// ─── SHIPMENT RELEASE (stock.shipment, C159) ─────────────────────────────────
// Today: src/components/stock/StockHoldRelease.jsx, a GUARDED file. Only what its store and core EXPORT is
// called here, with the arguments the old screen gives them:
//   loadHoldConfig + loadHeld (one-shot reads, on open and on Refresh), groupShipments / shipmentTitle /
//   oldestPendingMs (pure), releaseShipment (the movements and bookkeeping), setHoldEnabled (owner switch),
//   canReleaseStockHold / isStockHoldSuperAdmin (who).
// Two parts stay inside the guarded component and open in the current app instead:
//   • "Not arrived" on a line (StockHoldRelease.jsx 68-83 and 90-100: it reads the release windows and carries
//     the line to the next shipment before releasing the rest);
//   • the delegate list (StockHoldRelease.jsx 115-137 and 263-281: it reads every account).
// A release from here therefore carries nothing forward: skipLineIds is empty, as in the old screen when no
// line is marked.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { canReleaseStockHold, isStockHoldSuperAdmin } from "../../config/stockHold";
import { loadHeld, loadHoldConfig, releaseShipment, setHoldEnabled } from "../../components/stock/stockHoldStore";
import { groupShipments, oldestPendingMs, shipmentTitle } from "../../components/stock/stockHoldCore";
import { nameOf } from "../../components/stock/sectionRouting";
import { formatSize } from "../../utils/sizeLabel";
import { formatDuration } from "../../utils/duration";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { Button, Group, IconButton, Page, Row, SkeletonRows, State, Switch, Warn, showToast } from "../kit";
import { openOldApp } from "../registry";

const HUBS = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" };
const hubLabelOf = (d) => HUBS[d] || nameOf(d);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

function ShipmentGroup({ ship, busyKey, onRelease }) {
  const [open, setOpen] = useState(false);
  const busy = busyKey === ship.key;
  const carried = ship.lines.some((l) => l.carriedFrom);
  const when = ship.overdueMs > 0 ? `Window passed ${formatDuration(ship.overdueMs)} ago.` : "Window not reached yet. Release when the box is open.";
  return (
    <div data-shipment={ship.key}>
      <Group header={shipmentTitle(ship, hubLabelOf)} footer={ship.overdueMs > 0 ? <Warn text={`${when}${carried ? " Includes lines carried from an earlier shipment." : ""}`} /> : `${when}${carried ? " Includes lines carried from an earlier shipment." : ""}`}>
        <Row icon="box" title={open ? "Hide the Lines" : "Check the Lines"} sub={open ? undefined : "Only if something is missing"} chevron onClick={() => setOpen((x) => !x)} aria-expanded={open} />
        {open && ship.lines.map((l) => (
          <Row key={l.lineId} title={<span className="nx-clip">{l.productName || l.productId}</span>}
            sub={`Size ${formatSize(l.size)} · ${plural(l.qty, "unit")}${l.uncounted ? " · sent uncounted" : ""}${l.carriedFrom ? ` · missed the ${String(l.carriedFrom).slice(11, 13)}:${String(l.carriedFrom).slice(13)} box on ${String(l.carriedFrom).slice(0, 10)}` : ""}`} />
        ))}
        {open && <Row icon="open" title="Something Missing? Mark It in the Current App" sub="The line stays held and joins the next shipment" chevron onClick={() => openOldApp("stock.shipment")} />}
      </Group>
      <div style={{ padding: "0 var(--m-side)", margin: "-14px 0 26px" }}>
        <Button busy={busy} disabled={!!busyKey} data-act="release" onClick={() => onRelease(ship)}>Box Arrived: Release</Button>
      </div>
    </div>
  );
}

export function ShipmentScreen() {
  const app = useRoot();
  const viewer = useMemo(() => ({ email: app?.authUser?.email, uid: app?.authUser?.uid }), [app?.authUser?.email, app?.authUser?.uid]);
  const actorRole = app?.stockRole;   // App.jsx passes the widened stockRole: the release writes are transfer_in movements
  const [config, setConfig] = useState(null), [held, setHeld] = useState(null);
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState("");
  const [busyKey, setBusyKey] = useState(""), [result, setResult] = useState(null), [busyCfg, setBusyCfg] = useState(false);

  // The same two one-shot reads as the old screen, on open and on Refresh.
  const reload = useCallback(async () => {
    setLoading(true); setLoadError("");
    try { const [cfg, lines] = await Promise.all([loadHoldConfig(), loadHeld()]); setConfig(cfg); setHeld(lines); }
    catch (err) { setLoadError(String(err?.message || err)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const now = serverNowMs();
  const shipments = useMemo(() => groupShipments(held || {}, now), [held, now]);
  const oldestMs = oldestPendingMs(shipments, now);
  const allowed = canReleaseStockHold(viewer, config), isOwner = isStockHoldSuperAdmin(viewer);

  const release = async (ship) => {
    if (busyKey) return;                       // the old screen's double-tap guard; the movement ids are the second
    setBusyKey(ship.key); setResult(null);
    try {
      const out = await releaseShipment({ dest: ship.dest, shipment: ship, skipLineIds: new Set(), actorRole: actorRole || "admin" });
      setResult(out);
      await reload();
      if (out.failures.length === 0) showToast({ icon: "check", text: `${plural(out.releasedUnits, "unit")} landed at ${hubLabelOf(ship.dest)}${out.staledCells ? `. ${plural(out.staledCells, "counted cell")} flagged for a recount` : ""}.` }, 7000);
      else showToast({ bad: true, text: `${plural(out.released, "line")} released. ${out.failures.length} failed and stay held: see the list.` }, 9000);
    } finally { setBusyKey(""); }
  };
  const flipEnabled = async () => {
    setBusyCfg(true);
    const next = !(config?.enabled === true);
    const res = await setHoldEnabled(next);
    if (res.ok) { setConfig((c) => ({ ...(c || {}), enabled: next })); showToast({ icon: "check", text: next ? "Holding on. Fulfils now wait for your release." : "Holding off. Fulfils credit hubs at once again." }, 5000); }
    else showToast({ bad: true, text: res.message || "Could not change the switch." }, 5000);
    setBusyCfg(false);
  };

  const refresh = <IconButton icon="restock" label="Refresh" onClick={reload} disabled={loading} />;
  const page = (body) => <Page title="Shipment Release" trail={refresh}>{body}</Page>;
  if (loading && !held) return page(<SkeletonRows n={3} photo={0} />);
  if (loadError) return page(<State icon="warning" title="Did Not Load" text={loadError} action={{ text: "Try Again", onClick: reload }} />);
  if (!allowed) return page(<State icon="person" title="Owner Only" text="Releasing shipments is the owner's action, or a named delegate's. This account is neither." />);
  return page(<>
    {oldestMs > 0 && <Group footer={<Warn text={`The oldest pending shipment is ${formatDuration(oldestMs)} past its window. While it waits, its hub's counts are too low and sales there can run the books negative. If you are away, name a delegate.`} />}><Row icon="clock" title="Waiting Too Long" value={formatDuration(oldestMs)} /></Group>}
    {!shipments.length && <State icon="truck" title="Nothing Pending" text={`Fulfilled boxes show here, grouped by their release window.${config?.enabled !== true ? " Holding is off: fulfils credit the hubs at once." : ""}`} />}
    {shipments.map((s) => <ShipmentGroup key={s.key} ship={s} busyKey={busyKey} onRelease={release} />)}
    {result && result.failures.length > 0 && (
      <Group header={`${plural(result.failures.length, "line")} did not release and stay held`} footer="Release the shipment again to retry. Nothing is credited twice.">
        {result.failures.map((f) => <Row key={f.lineId} red title={f.productName || f.lineId} sub={f.reason} />)}
      </Group>
    )}
    {isOwner && (
      <Group header="Owner Controls" footer="Off means today's instant credit (the kill switch).">
        <Row title="Holding" value={config?.enabled === true ? "On" : "Off"} right={<Switch on={config?.enabled === true} onChange={flipEnabled} disabled={busyCfg} label="Holding" />} />
        <Row icon="people" title="Delegates" sub="May release shipments while you travel. Opens in the current app." chevron onClick={() => openOldApp("stock.shipment")} />
      </Group>
    )}
  </>);
}
