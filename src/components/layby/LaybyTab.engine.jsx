// ─── ENGINE of LaybyTab.jsx ───
// Moved out of LaybyTab.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useLaybyTabEngine: receiving layby parcels and finding missing ones
import { useMemo, useState } from "react";
import { receiveLayby } from "./useLayby";
import { LAYBY_STATUS, storageHubOf, isLaybyException, parseLaybyScan, normalizeInvoiceNo } from "./contract";

/*@lift core1*/

const hubOf = (x) => storageHubOf(x);/*@end core1*/

export {
  hubOf,
};

export function useLaybyTabEngine({ selectedHub, laybys = [], pulls = [], nowMs, initialSub }) {/*@lift useLaybyTabEngine*/
  // Pull Requests now live in the MAIN order queue (one queue). This tab keeps the
  // two flows that don't belong in that queue: Receiving (scan parcels in) and
  // Exceptions (missing-in-transit).
  const [sub, setSub] = useState(initialSub || "receiving");
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState("");
  const [flash, setFlash] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);

  const receiving = useMemo(
    () => laybys.filter(l => hubOf(l) === selectedHub && (l.status || LAYBY_STATUS.IN_TRANSIT) === LAYBY_STATUS.IN_TRANSIT)
                .sort((a, b) => Number(isLaybyException(b, nowMs)) - Number(isLaybyException(a, nowMs))),
    [laybys, selectedHub, nowMs]
  );
  const exceptions = useMemo(
    () => laybys.filter(l => hubOf(l) === selectedHub && isLaybyException(l, nowMs)),
    [laybys, selectedHub, nowMs]
  );

  // Resolve a scan ({laybyId, invoiceNo}) against ALL laybys (a parcel may be
  // misrouted yet physically arrive here) — laybyId first, then invoiceNo — and
  // receive it.
  const tryReceive = async (scan) => {
    const { laybyId, invoiceNo } = scan || {};
    if (!laybyId && !invoiceNo) { setFlash({ ok:false, text:"Nothing scanned." }); return; }
    const match = laybys.find(l =>
      (laybyId && (l.laybyId || l.key) === laybyId) ||
      (invoiceNo && normalizeInvoiceNo(l.invoiceNo) === invoiceNo)
    );
    const shown = invoiceNo || laybyId;
    if (!match) { setFlash({ ok:false, text:`${shown} — not an expected layby.` }); return; }
    const inv = match.invoiceNo || shown;
    if (match.status === LAYBY_STATUS.STORED) { setFlash({ ok:true, text:`${inv} already received.` }); return; }
    if (match.status === LAYBY_STATUS.SENT)   { setFlash({ ok:false, text:`${inv} already sent to a store.` }); return; }
    setBusy(true);
    try {
      await receiveLayby(match, selectedHub);
      setFlash({ ok:true, text:`${inv} received into ${selectedHub}.` });
    } catch (e) {
      console.warn("receiveLayby failed:", e);
      setFlash({ ok:false, text:`Could not receive ${inv}.` });
    } finally { setBusy(false); }
  };

  const onScan = (raw) => { setScanning(false); tryReceive(parseLaybyScan(raw)); };
  const onManual = () => { if (!manual.trim()) return; tryReceive(parseLaybyScan(manual)); setManual(""); };/*@end useLaybyTabEngine*/
  return {
    sub, setSub, scanning, setScanning, manual, setManual, flash, setFlash, busy, setBusy, receiving, exceptions, tryReceive, onScan, onManual,
  };
}
