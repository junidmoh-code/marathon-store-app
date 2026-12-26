// ─── HUB 1 / HUB 2 TAB: "CONCRETE" — old designer shoes go to Hub 3 ──────────
// (Junid, 5 Dec 2026; functions/lib/pine-designer.cjs has the rule.)
//
// Built exactly like Hub 3's Marathon tab after #1115 — it IS that view
// (Hub3PullView), fed this hub's rows: full-width short cards with the photo
// and sizes, tap to open, per size send all / fewer (-/+) / reject, then one
// Send. The card leaves the phone at once; pineDesignerSend writes the
// hub → Hub 3 transfer in the background. Stock deducts only on Send.
//
// READS: /refill_engine/pineDesigner/open (a small mirror the scan keeps) and
// the hub's own stock cells.

import React, { useMemo } from "react";
import { httpsCallable } from "../../utils/callable.js";
import { functions } from "../../firebase";
import { usePathState, useStockCells } from "./useStock";
import { Hub3PullView } from "./Hub3PullTab";
import { concreteMirror, PINE_DESTS } from "./pineDesignerCore";
import { stockSizeKey } from "../../utils/sizeKey";

const sendCall = () => httpsCallable(functions, "pineDesignerSend");
const HUB_LABEL = { hub1: "Hub 1", hub2: "Hub 2" };

export default function PineDesignerTab({ hub, productsById = {}, renderPhoto }) {
  const { value: mirror, settled } = usePathState("refill_engine/pineDesigner/open");
  const cells = useStockCells(hub);
  const mine = useMemo(() => concreteMirror(mirror || {}, hub), [mirror, hub]);
  const hubHas = (pid, size) => {
    const c = cells?.[pid]?.[stockSizeKey(size)] ?? cells?.[pid]?.[size];
    return c && typeof c.qty === "number" ? c.qty : 0;
  };
  return <PineDesignerView hub={hub} mirror={mine} settled={settled} hubHas={hubHas} productsById={productsById} renderPhoto={renderPhoto}
    callSend={(lines) => sendCall()({ lines })} />;
}

// mirror: already this hub's rows (concreteMirror).
export function PineDesignerView({ hub, mirror, settled, hubHas, productsById, renderPhoto, callSend }) {
  const label = HUB_LABEL[hub] || hub;
  return <Hub3PullView mirror={mirror} settled={settled} hub3Has={hubHas} productsById={productsById} renderPhoto={renderPhoto} callSend={callSend}
    subTabs={null} dests={PINE_DESTS} fromLabel={label} countLabel={`${label} count`} testId="pine-designer"
    intro="Older designer shoes that have not sold here. Send them to Hub 3 for Pine, keep what is not listed." />;
}
