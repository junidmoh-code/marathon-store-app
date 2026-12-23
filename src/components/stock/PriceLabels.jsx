// ─── PRICE LABELS ─────────────────────────────────────────────────────────────
// A list of lines (name, price, quantity); tick the ones to print and they all go
// out in one run. No barcode, no product lookup, nothing saved to the database —
// the list is kept in this device's localStorage.
import React, { useEffect, useState } from "react";
import { TRANSPORTS, defaultTransportId, rememberTransport } from "./printers";
import { printPriceLabels, formatPrice, toJob, MAX_PRICE_LABELS } from "./printers/priceLabel";
import PrinterStatus from "./PrinterStatus";
import { BG, FONT, GRAY, BLUE_L, GREEN, RED, bGreen, bBlue, tabOn, tabOff, input } from "./ui";
/*@engine*/
import {
  newLine, blank, usePriceLabelsEngine,
} from "./PriceLabels.engine.jsx";
/*@engine end*/

const field = { ...input, width: "100%", boxSizing: "border-box", fontSize: 16 };
const caption = { display: "block", fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 };
/*@lifted core1: STORE_KEY, newLine, loadLines, blank (PriceLabels.engine.jsx)*/
const tick = { width: 20, height: 20, flexShrink: 0 };

export default function PriceLabels({ onExit }) {/*@lifted usePriceLabelsEngine (PriceLabels.engine.jsx)*/
  const {
    lines, setLines, edit, remove, transport, setTransport, busy, msg, total, ready, allOn, print,
  } = usePriceLabelsEngine({ onExit });/*@back*/

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT }}>
      <div style={{ padding: "14px 16px 8px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onExit} style={{ background: "none", border: "none", padding: 0, color: BLUE_L, fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: FONT }}>← Home</button>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Price Labels</div>
        <div style={{ minWidth: 48 }} />
      </div>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "8px 16px 40px" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, fontSize: 13, cursor: "pointer" }}>
          <input type="checkbox" style={tick} checked={allOn} onChange={(e) => setLines((ls) => ls.map((l) => ({ ...l, on: e.target.checked })))} />
          Select all
        </label>

        {lines.map((l, i) => (
          <div key={l.id} style={{ border: "1px solid rgba(255,255,255,.1)", borderRadius: 12, padding: 10, marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <input type="checkbox" style={tick} aria-label={`Print line ${i + 1}`} checked={!!l.on} onChange={(e) => edit(l.id, { on: e.target.checked })} />
              <input aria-label="Product name" placeholder="Product name" value={l.name} onChange={(e) => edit(l.id, { name: e.target.value })} maxLength={80} autoComplete="off" style={{ ...field, flex: 1, minWidth: 0 }} />
              <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => remove(l.id)} style={{ background: "none", border: "none", color: GRAY, fontSize: 18, cursor: "pointer", padding: "4px 6px" }}>✕</button>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <label style={{ flex: 2, minWidth: 0 }}>
                <span style={caption}>Price (R)</span>
                <input value={l.price} onChange={(e) => edit(l.id, { price: e.target.value })} inputMode="decimal" autoComplete="off" style={field} />
              </label>
              <label style={{ flex: 1, minWidth: 0 }}>
                <span style={caption}>Quantity</span>
                <input value={l.count} onChange={(e) => edit(l.id, { count: e.target.value.replace(/\D/g, "") })} inputMode="numeric" style={field} />
              </label>
            </div>
            {!blank(l) && (toJob(l)
              ? <div style={{ fontSize: 11, color: GRAY, marginTop: 6 }}>Label reads: {l.name.trim()} · {formatPrice(l.price)}</div>
              : <div style={{ fontSize: 11, color: RED, marginTop: 6 }}>Needs a name, a price and a quantity of 1 to {MAX_PRICE_LABELS}.</div>)}
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, newLine()])} style={{ ...bBlue, width: "100%", marginBottom: 16 }}>+ Add line</button>

        <div style={caption}>Printer</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          {TRANSPORTS.map((t) => {
            const supported = t.supported();
            return (
              <button type="button" key={t.id} disabled={!supported} onClick={() => setTransport(t.id)}
                style={{ ...(transport === t.id ? tabOn : tabOff), opacity: supported ? 1 : 0.4 }}>
                {t.label}{!supported && " · n/a"}
              </button>
            );
          })}
        </div>
        {transport === "xprinter" && <PrinterStatus style={{ marginBottom: 14 }} />}

        <button type="button" onClick={print} disabled={!ready || busy} style={{ ...bGreen, width: "100%", padding: "14px", fontSize: 16, opacity: !ready || busy ? 0.5 : 1 }}>
          {busy ? "Printing…" : `Print ${total} label${total === 1 ? "" : "s"}`}
        </button>
        {msg && <div role="status" style={{ color: msg.ok ? GREEN : RED, fontSize: 13, marginTop: 12 }}>{msg.text}</div>}
      </div>
    </div>
  );
}
