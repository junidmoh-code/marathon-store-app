// ─── SHIPMENT RELEASE: THE ENGINE (P10-moves, S145C-STOCKMOVE) ───────────────
// src/components/stock/StockHoldRelease.jsx is a GUARDED file and keeps its loading, its "not arrived" carry,
// its release order and its owner controls inside the component. Junid said yes on 23 Dec 2026, 22:53
// (docs/newapp/BUILDING.md "Guarded files"): the text between each "@copy" and "@end" below is copied WORD FOR
// WORD from that file and must stay so.
//   src/next/hosts/P10-moves-copies.test.js proves each block is found unchanged in the old file;
//   scripts/diag/newapp/writes/P10-moves.mjs proves the same writes as the old screen on made-up data.
// Only the hook's own first line and its return are new. The drawing (old lines 139-289) stays out.
// The copy names config/refillEngine/releaseWindows (a one-shot read, as today): the junid-approved check on a
// pull request to main will name this file. That is expected (BUILDING.md).
import { useCallback, useEffect, useMemo, useState } from "react";
import { ref, child, get } from "firebase/database";
import { database } from "../../firebase";
import { canReleaseStockHold, isStockHoldSuperAdmin } from "../../config/stockHold";
import { loadHoldConfig, loadHeld, releaseShipment, markLineNotArrived, setHoldEnabled, setHoldDelegate } from "../../components/stock/stockHoldStore";
import { groupShipments, nextShipmentAfter, oldestPendingMs } from "../../components/stock/stockHoldCore";
import { parseReleaseTimes } from "../../components/stock/releaseWindows";
import { serverNowMs } from "../../utils/serverTime";
import { nameOf } from "../../components/stock/sectionRouting";

/*@copy StockHoldRelease.jsx*/
const HUB_LABELS = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" };
const hubLabelOf = (d) => HUB_LABELS[d] || nameOf(d);   // any other hub is named by the network registry
const one = async (path) => (await get(child(ref(database), path))).val();
/*@end*/
export { hubLabelOf };

/** The old component's props (viewer, actorRole), the old component's state and actions. */
export function useShipmentReleaseEngine({ viewer, actorRole }) {
/*@copy StockHoldRelease.jsx*/
  const [config, setConfig] = useState(null);
  const [held, setHeld] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [open, setOpen] = useState("");              // expanded shipment key
  const [notArrived, setNotArrived] = useState({});  // shipmentKey → Set(lineId)
  const [busyKey, setBusyKey] = useState("");        // shipment being released
  const [result, setResult] = useState(null);        // last release summary
  const [toast, setToast] = useState(null);
  const flash = (kind, text, ms = 5000) => { setToast({ kind, text }); setTimeout(() => setToast(null), ms); };

  const reload = useCallback(async () => {
    setLoading(true); setLoadError("");
    try {
      const [cfg, lines] = await Promise.all([loadHoldConfig(), loadHeld()]);
      setConfig(cfg);
      setHeld(lines);
    } catch (err) {
      setLoadError(String(err?.message || err));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const now = serverNowMs();
  const shipments = useMemo(() => groupShipments(held || {}, now), [held, now]);
  const oldestMs = oldestPendingMs(shipments, now);
  const allowed = canReleaseStockHold(viewer, config);
  const isOwner = isStockHoldSuperAdmin(viewer);

  // Release windows for the not-arrived carry target (same config the fulfil
  // side stamps shipments from).
  const [windows, setWindows] = useState(() => parseReleaseTimes(undefined));
  useEffect(() => {
    one("config/refillEngine/releaseWindows")
      .then((raw) => setWindows(parseReleaseTimes(raw)))
      .catch(() => { /* defaults already in place */ });
  }, []);

  const toggleNotArrived = (shipKey, lineId) => {
    setNotArrived((m) => {
      const cur = new Set(m[shipKey] || []);
      if (cur.has(lineId)) cur.delete(lineId); else cur.add(lineId);
      return { ...m, [shipKey]: cur };
    });
  };

  const doRelease = async (ship) => {
    if (busyKey) return;                         // double-tap guard #1 (the movement ids are #2)
    setBusyKey(ship.key);
    setResult(null);
    try {
      const skip = notArrived[ship.key] || new Set();
      // Carry the not-arrived lines FIRST: they leave this shipment for the
      // next window before the rest releases, so a crash between the two
      // steps can never release a line the owner just said was missing.
      const carryTo = nextShipmentAfter(ship, serverNowMs(), windows);
      let carried = 0;
      for (const lineId of skip) {
        const res = await markLineNotArrived({ dest: ship.dest, lineId, toShipment: carryTo });
        if (res.ok) carried++;
        else flash("err", `Could not carry a line forward (${res.message || "write failed"}) — it stays in this shipment, unreleased.`, 8000);
      }
      const out = await releaseShipment({ dest: ship.dest, shipment: ship, skipLineIds: skip, actorRole: actorRole || "admin" });
      setResult({ ship, ...out, carried, carryTo });
      setNotArrived((m) => ({ ...m, [ship.key]: new Set() }));
      await reload();
      if (out.failures.length === 0) {
        flash("ok", `${out.releasedUnits} unit${out.releasedUnits === 1 ? "" : "s"} landed at ${hubLabelOf(ship.dest)}${carried ? ` · ${carried} line${carried === 1 ? "" : "s"} carried to the next shipment` : ""}${out.staledCells ? ` · ${out.staledCells} counted cell${out.staledCells === 1 ? "" : "s"} flagged for re-count` : ""}.`, 7000);
      } else {
        flash("err", `${out.released} line${out.released === 1 ? "" : "s"} released; ${out.failures.length} failed and stay held — see the list below.`, 9000);
      }
    } finally {
      setBusyKey("");
    }
  };

  // ── Owner controls: the kill switch + delegates ────────────────────────────
  const [users, setUsers] = useState(null);
  const [busyCfg, setBusyCfg] = useState(false);
  useEffect(() => {
    if (!isOwner) return;
    one("users").then((u) => setUsers(u || {})).catch(() => setUsers({}));
  }, [isOwner]);

  const flipEnabled = async () => {
    setBusyCfg(true);
    const next = !(config?.enabled === true);
    const res = await setHoldEnabled(next);
    if (res.ok) { setConfig((c) => ({ ...(c || {}), enabled: next })); flash("ok", next ? "Holding ON — fulfils now wait for your release." : "Holding OFF — fulfils credit hubs instantly again."); }
    else flash("err", res.message || "Could not update the switch.");
    setBusyCfg(false);
  };
  const flipDelegate = async (uid, username, on) => {
    setBusyCfg(true);
    const res = await setHoldDelegate(uid, on ? (username || true) : null);
    if (res.ok) setConfig((c) => ({ ...(c || {}), delegates: { ...(c?.delegates || {}), [uid]: on ? (username || true) : undefined } }));
    else flash("err", res.message || "Could not update delegates.");
    setBusyCfg(false);
  };
/*@end*/
  return {
    config, held, loading, loadError, open, setOpen, notArrived, busyKey, result, toast, reload, shipments, oldestMs, allowed, isOwner,
    toggleNotArrived, doRelease, users, busyCfg, flipEnabled, flipDelegate,
  };
}
