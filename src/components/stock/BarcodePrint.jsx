// ─── BARCODE PRINT ────────────────────────────────────────────────────────────
// Inline print sheet opened after a Set Qty save. On open it ENSURES a barcode for
// each saved size (reserve-if-missing / reuse-if-present via barcodeStore — this is
// "generated the first time it's needed"), previews each Code 128, and prints. Per-
// size copy count defaults to the units just ADDED in that save (the positive
// delta — the new physical items needing labels) and is overridable. Printing is
// optional and isolated: if no printer is reachable the codes are still reserved,
// stored and indexed, and the on-screen barcodes can be scanned directly.

import React, { useState, useEffect } from "react";
import { ensureBarcodes } from "./barcodeStore";
import Barcode from "./BarcodeView";
import { TRANSPORTS, printLabels, defaultTransportId, rememberTransport } from "./printers";
import PrinterStatus from "./PrinterStatus";
import { Toast } from "./widgets";
import { GLASS_SOLID, bGreen, bGhost, GRAY, GREEN, AMBER, BLUE_L, input } from "./ui";
import { T, R, TYPE, sg } from "../../theme/tokens";
import { formatSize } from "../../utils/sizeLabel";
import { SizeTag } from "../SizeTag";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";

export default function BarcodePrint({ product, items, onClose }) {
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
  };

  return (
    <div className="sg-scrim" style={{ position: "fixed", inset: 0, zIndex: 70, background: T.scrim, display: "flex", alignItems: "flex-end", justifyContent: "center" }}
         onClick={() => !busy && onClose()}>
      <div onClick={e => e.stopPropagation()} className="sg-sheet" style={{ ...GLASS_SOLID, ...sg.sheet, borderRadius: R.lg, width: "100%", maxWidth: 560, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, padding: 16, maxHeight: "86vh", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          {/* Product photo — tap to view full. */}
          {product.photoUrl
            ? <PrimaryPhoto product={product} alt="" onClick={() => setLightbox(true)}
                onError={(e) => { e.currentTarget.style.display = "none"; }}
                style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 8, flexShrink: 0, cursor: "zoom-in" }} />
            : <div style={{ width: 40, height: 40, borderRadius: 8, background: "rgba(255,197,143,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>👟</div>}
          <div style={{ flex: 1, minWidth: 0, ...TYPE.headline, fontWeight: 800, color: T.label, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Print barcodes — {product.name}</div>
          <button onClick={() => !busy && onClose()} style={{ background: T.fill2, border: "none", borderRadius: R.pill, width: 44, height: 44, color: T.label2, fontSize: 16, cursor: "pointer", flexShrink: 0 }}>✕</button>
        </div>
        <div style={{ fontSize: 12, lineHeight: 1.45, color: T.label3, marginBottom: 16 }}>
          One permanent barcode per size (reused on every reprint). Count defaults to the units you just added.
        </div>

        {/* Transport */}
        <div style={{ ...sg.groupLabel, fontSize: 11, marginBottom: 8 }}>Printer</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          {TRANSPORTS.map(t => {
            const supported = t.supported();
            const on = transport === t.id;
            return (
              <button key={t.id} onClick={() => supported && setTransport(t.id)} disabled={!supported}
                style={{ minHeight: 44, padding: "0 16px", borderRadius: R.pill, cursor: supported ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 600,
                         background: on ? T.accentSoft : T.fill2,
                         border: on ? `1px solid ${T.accentLine}` : `1px solid ${T.separator}`,
                         color: supported ? (on ? T.accentText : T.label2) : T.label3 }}>
                {t.label}{!supported && <span style={{ color: T.label3, marginLeft: 6 }}>· n/a</span>}
              </button>
            );
          })}
        </div>
        {transport === "xprinter" && <PrinterStatus style={{ marginTop: -6, marginBottom: 14 }} />}

        {/* Per-size rows */}
        {err && <div style={{ color: T.redText, fontSize: 13, padding: "10px 0" }}>Could not reserve barcodes: {err}</div>}
        {!err && !codes && <div style={{ color: T.label2, fontSize: 13, padding: "16px 0", textAlign: "center" }}>Reserving barcodes…</div>}
        {!err && codes && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {items.map(it => {
              const entry = codes[it.size];
              const checked = !!sel[it.size];
              return (
                <div key={it.size} style={{ display: "flex", alignItems: "center", gap: 12, background: T.fill2, border: `1px solid ${T.separator}`, borderRadius: 14, padding: 10 }}>
                  <input type="checkbox" checked={checked} onChange={e => setSel(s => ({ ...s, [it.size]: e.target.checked }))} style={{ width: 18, height: 18 }} />
                  <div style={{ minWidth: 44 }}>
                    <div style={{ color: T.label, fontWeight: 800, fontSize: 15 }}><SizeTag size={it.size} item={product} /></div>
                    <div style={{ color: T.label3, fontSize: 11, fontVariantNumeric: "tabular-nums" }}>+{Math.max(0, it.added || 0)} added</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, opacity: checked ? 1 : 0.4 }}>
                    {entry?.code ? <Barcode value={entry.code} height={42} moduleWidth={1.6} /> : <span style={{ color: T.redText, fontSize: 11 }}>no code</span>}
                    {entry?.reused && <div style={{ color: T.accentPale, fontSize: 11, marginTop: 2 }}>existing code (reused)</div>}
                  </div>
                  <div style={{ width: 64 }}>
                    <div style={{ fontSize: 11, color: T.label3, marginBottom: 2, textAlign: "center" }}>copies</div>
                    <input type="number" inputMode="numeric" min="0" value={counts[it.size]} disabled={!checked}
                      onChange={e => setCounts(c => ({ ...c, [it.size]: e.target.value }))}
                      style={{ ...input, ...sg.field, width: "100%", boxSizing: "border-box", textAlign: "center", padding: "7px 4px", minHeight: 44, fontSize: 16, fontWeight: 700 }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
          <button onClick={() => !busy && onClose()} style={{ ...bGhost, ...sg.quiet, borderRadius: R.md, minHeight: 52, flex: 1 }}>Done</button>
          <button onClick={doPrint} disabled={busy || !codes} style={{ ...bGreen, ...sg.primary, borderRadius: R.md, minHeight: 52, fontSize: 16, flex: 2, opacity: (busy || !codes) ? 0.5 : 1 }}>
            {busy ? "Printing…" : "Print selected"}
          </button>
        </div>
        <div style={{ fontSize: 11, lineHeight: 1.5, color: T.label3, marginTop: 12 }}>
          Codes are reserved &amp; saved as soon as this opens — printing is optional. If a printer fails, the on-screen
          barcode above is scannable and reprinting reuses the same code. {TRANSPORTS.some(t => !t.proven) && <span style={{ color: T.amberText }}>USB (Xprinter) is untested until hardware is available.</span>}
        </div>
      </div>
      {/* Full-screen product photo — tap anywhere to close. */}
      {lightbox && product.photoUrl && (
        <div onClick={(e) => { e.stopPropagation(); setLightbox(false); }} className="sg-scrim"
          style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,.85)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, cursor: "zoom-out" }}>
          <img src={product.photoUrl} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", borderRadius: 10 }} />
        </div>
      )}
      <Toast msg={toast} />
    </div>
  );
}
