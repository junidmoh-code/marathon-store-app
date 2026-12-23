// ─── P05-layby: the engines of the layby, Marathon and Concrete lists ────────
// Each runs only while its screen is open in the tab in front, as the old tab ran
// only while it was shown. Everything that is read, worked out and sent is the
// old code: the lifted engines (LaybyTab.engine.jsx, Hub3PullTab.engine.jsx), the
// cores, and the same callables with the same { lines }.
import React, { useMemo } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { useLaybyTabEngine } from "../../components/layby/LaybyTab.engine.jsx";
import { useHub3PullViewEngine } from "../../components/stock/Hub3PullTab.engine.jsx";
import { usePathState, useStockCells } from "../../components/stock/useStock";
import { concreteMirror, PINE_DESTS } from "../../components/stock/pineDesignerCore";
import { DEST_LABEL } from "../../components/stock/hub3PullCore";
import { stockSizeKey } from "../../utils/sizeKey";
import { createHost, useHub } from "../engine";

// ── Layby: Receiving and Exceptions. The parcels are the hub engine's own /laybys listener, as the old tab was given them.
const layby = createHost(({ H }) => useLaybyTabEngine({ selectedHub: H.selectedHub, laybys: H.laybys, pulls: H.laybyPulls, nowMs: H.nowTick, initialSub: H.laybySub }));
/** Keyed as the old tab was (key={`layby-${laybySub}`}), and on the hub. */
export function LaybyHost() {
  const H = useHub();
  return H?.selectedHub && H.tabDefs?.some(([k]) => k === "layby") ? <layby.Host key={`${H.selectedHub}:layby-${H.laybySub}`} H={H} /> : null;
}
export const useLayby = layby.use;

// A size's count at the sending hub: the same lookup as Hub3PullTab / PineDesignerTab make on their stock cells.
const hasOf = (cells) => (pid, size) => { const c = cells?.[pid]?.[stockSizeKey(size)] ?? cells?.[pid]?.[size]; return c && typeof c.qty === "number" ? c.qty : 0; };

// ── Marathon (Hub 3): the same two reads as Hub3PullTab, the open mirror and Hub 3's cells. The mirror is one shared
// listener (sharedLiveRead.js) with the hub engine's own read of it, as in the old app: asked here for its settled/error.
const pulls = createHost(({ H }) => {
  const { value: mirror, settled, error } = usePathState("refill_engine/hub3Pull/open");
  const has = hasOf(useStockCells("hub3"));
  const E = useHub3PullViewEngine({ mirror, settled, hub3Has: has, productsById: H.whProductsById, callSend: (lines) => httpsCallable(functions, "hub3PullSend")({ lines }) });
  return { ...E, has, settled, error, subTabs: ["hub1", "hub2"], fromLabel: "Hub 3", countLabel: "Hub 3 count" };
});
export function PullsHost() {
  const H = useHub();
  return H?.selectedHub === "hub3" ? <pulls.Host H={H} /> : null;
}
export const usePulls = pulls.use;

// ── Concrete (Hub 1 / Hub 2): the same two reads as PineDesignerTab, this hub's rows of the open mirror and its cells.
const concrete = createHost(({ H, hub }) => {
  const { value: mirror, settled, error } = usePathState("refill_engine/pineDesigner/open");
  const has = hasOf(useStockCells(hub));
  const mine = useMemo(() => concreteMirror(mirror || {}, hub), [mirror, hub]);
  const label = DEST_LABEL[hub] || hub;
  const E = useHub3PullViewEngine({ mirror: mine, settled, hub3Has: has, productsById: H.whProductsById, callSend: (lines) => httpsCallable(functions, "pineDesignerSend")({ lines }),
    subTabs: null, dests: PINE_DESTS, fromLabel: label, countLabel: `${label} count` });
  return { ...E, has, settled, error, subTabs: null, fromLabel: label, countLabel: `${label} count` };
});
export function ConcreteHost() {
  const H = useHub(), hub = H?.selectedHub;
  return hub === "hub1" || hub === "hub2" ? <concrete.Host key={hub} H={H} hub={hub} /> : null;
}
export const useConcrete = concrete.use;
