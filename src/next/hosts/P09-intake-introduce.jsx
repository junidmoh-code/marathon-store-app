// ─── INTRODUCE PRODUCTS: THE ENGINE (P09-intake, S145C-STOCKMOVE) ───────────
// IntroduceExisting.jsx is a GUARDED file. Junid said yes on 23 Dec 2026, 22:53: the new screens may share
// its logic with the old file left unchanged. What it exports (computeUnintroduced, migrateToEngine,
// destsFrom, effectiveRun, isBufferLike) is imported. What is locked inside its component body is below,
// copied WORD FOR WORD from src/components/stock/IntroduceExisting.jsx lines 20-65 (from the first read to
// the end of `apply`): the reads, who may apply, the half-loaded-data gate, the list, the preview numbers and
// the one write. P09-intake-introduce.test.jsx proves (a) the text between the two marks is found unchanged
// in the old file and (b) it hands migrateToEngine what the old screen hands it.
// It runs in a host, mounted only while stock.introduce is open; it stays while a migration is on its way.
import { useEffect, useMemo, useState } from "react";
import { useStockCells, useStockTargets, useEngineConfig } from "../../components/stock/useStock";
import { usePermissions } from "../../components/PermissionsContext";
import { computeUnintroduced, migrateToEngine, destsFrom, effectiveRun, isBufferLike } from "../../components/stock/introduceExistingCore";
import { isStore } from "../../components/stock/sectionRouting";
import { useNetwork } from "../../utils/useNetwork";
import { createHost } from "../engine";

export function useIntroduceExisting({ products = [] }) {
/*@copy IntroduceExisting.jsx 20-65*/
  const allStock = useStockCells();
  const allTargetsRaw = useStockTargets();   // null until the listener answers
  const allTargets = allTargetsRaw || {};
  const config = useEngineConfig();
  // Names, and which locations are buffer hubs, come from the network registry.
  const { registry: network } = useNetwork();
  const { permRecord, isSuperAdmin } = usePermissions();
  const isAdmin = isSuperAdmin || permRecord?.stockRole === "admin";
  // Never classify against half-loaded data: with targets still null EVERY
  // product would look unintroduced (and with stock empty, none would).
  const loading = allTargetsRaw == null || !allStock || !Object.keys(allStock).length;

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  const dests = useMemo(() => destsFrom(config), [config]);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const items = useMemo(
    () => (loading ? [] : computeUnintroduced(allStock, allTargets, byId, dests, config?.categoryPolicy)),
    [loading, allStock, allTargets, byId, dests, config],
  );
  const migratable = items.filter((i) => i.migratable);
  const numeric = items.filter((i) => !i.migratable);
  const cellEstimate = migratable.reduce((t, i) =>
    t + i.standardSizes.length * dests.filter((l) => isBufferLike(l, network) || i.carries?.[l]).length, 0);
  // Preview EXACTLY the runs the migration will apply (validated config or the
  // per-location fallback) — never a raw config value the writer would reject.
  // The shop run and the buffer run shown are those of the first shop and the
  // first buffer hub being introduced (Marathon PE and Hub 2 today).
  const shopLoc = dests.find((l) => isStore(l, network)) || "marathon-pe";
  const bufferLoc = dests.find((l) => isBufferLike(l, network)) || "hub2";
  const run = effectiveRun(config, shopLoc, network);
  const hubRun = effectiveRun(config, bufferLoc, network);

  const apply = async () => {
    if (busy || !isAdmin || !migratable.length) return;
    setBusy(true);
    setResult(null);
    const res = await migrateToEngine(items, {
      config, approvedBy: "introduce-existing", onProgress: setProgress, network,
    });
    setResult(res);
    setBusy(false);
    setProgress(null);
  };
/*@end copy*/
  // Outside the copy: whether /network has answered (useNetwork is usePathState over sharedLiveRead, one shared
  // listener per path, so this joins the copy's own read and adds none). The screen waits for it: names and runs change.
  const { settled: networkSettled } = useNetwork();
  return {
    allStock, allTargetsRaw, config, network, isAdmin, loading, busy, progress, result, dests, byId, items, migratable, numeric,
    cellEstimate, shopLoc, bufferLoc, run, hubRun, apply, networkSettled,
  };
}

const introduce = createHost(({ app, onHeld }) => {
  const v = useIntroduceExisting({ products: app.products || [] });
  // A migration on its way stays, whatever tab is in front, so its result is not lost.
  useEffect(() => { onHeld(v.busy); }, [v.busy, onHeld]);
  return v;
});
export const IntroduceHost = introduce.Host, useIntroduce = introduce.use;
