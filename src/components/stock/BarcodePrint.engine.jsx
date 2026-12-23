// ─── ENGINE of BarcodePrint.jsx ───
// Moved out of BarcodePrint.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useBarcodePrintEngine: the print sheet after stock is added: reserve the codes, print the chosen sizes
import { useState, useEffect } from "react";
import { ensureBarcodes } from "./barcodeStore";
import { TRANSPORTS, printLabels, defaultTransportId, rememberTransport } from "./printers";


export function useBarcodePrintEngine({ product, items, onClose }) {/*@lift useBarcodePrintEngine*/
  // items: [{ size, added }] — the sizes just saved, and units added per size.
  const [codes, setCodes] = useState(null);     // { size: { code, reused } } | null
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(() => Object.fromEntries(items.map(it => [it.size, true])));
  const [counts, setCounts] = useState(() => Object.fromEntries(items.map(it => [it.size, String(Math.max(0, it.added || 0))])));
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [lightbox, setLightbox] = useState(false);   // full-screen product photo
  const flash = (kind, text) => { setToast({ kind, text }); setTimeout(() => setToast(null), 3800); };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await ensureBarcodes(product.id, items.map(it => it.size));
        if (alive) setCodes(res);
      } catch (e) {
        if (alive) setErr(String(e?.message || e));
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  const doPrint = async () => {
    if (!codes) return;
    const toPrint = items
      .filter(it => sel[it.size])
      .map(it => ({ code: codes[it.size]?.code, productName: product.name, size: it.size, count: parseInt(counts[it.size], 10) || 0 }))
      .filter(it => it.code && it.count > 0);
    if (!toPrint.length) return flash("err", "Select at least one size with a count above 0.");
    setBusy(true);
    const res = await printLabels({ items: toPrint, transport });
    setBusy(false);
    if (res.ok) flash("ok", `Sent ${res.printed} label(s) to ${res.routeLabel || TRANSPORTS.find(t => t.id === transport)?.label}.`);
    else flash("err", `Print failed: ${res.error} — codes are saved; you can retry or scan on screen.`);
  };/*@end useBarcodePrintEngine*/
  return {
    codes, setCodes, err, setErr, sel, setSel, counts, setCounts, transport, setTransportState, setTransport, busy, setBusy, toast, setToast, lightbox,
    setLightbox, flash, doPrint,
  };
}
