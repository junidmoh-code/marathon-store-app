// ─── PRICE LABELS ─────────────────────────────────────────────────────────────
// A list of lines (name, price, quantity); tick the ones to print and they all go
// out in one run. No barcode, no product lookup, nothing saved to the database —
// the list is kept in this device's localStorage.
import React, { useEffect, useState } from "react";
import { TRANSPORTS, defaultTransportId, rememberTransport } from "./printers";
import { printPriceLabels, formatPrice, toJob, MAX_PRICE_LABELS } from "./printers/priceLabel";
import PrinterStatus from "./PrinterStatus";
import { BG, FONT, GRAY, BLUE_L, GREEN, RED, bGreen, bBlue, tabOn, tabOff, input } from "./ui";
import { T, R, TYPE, sg } from "../../theme/tokens";

const field = { ...input, ...sg.field, width: "100%", boxSizing: "border-box", fontSize: 16, minHeight: 46 };
const caption = { ...sg.groupLabel, display: "block", fontSize: 11, marginBottom: 6 };

const STORE_KEY = "marathon.priceLabels.lines";
const newLine = () => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: "", price: "", count: "1", on: true });
function loadLines() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "null");
    if (Array.isArray(saved) && saved.length && saved.every((l) => l && l.id)) return saved;
  } catch { /* storage blocked or damaged: start fresh */ }
  return [newLine()];
}
const blank = (l) => !String(l.name || "").trim() && !String(l.price || "").trim();
const tick = { width: 20, height: 20, flexShrink: 0 };

export default function PriceLabels({ onExit }) {
  const [lines, setLines] = useState(loadLines);
  useEffect(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(lines)); } catch { /* storage blocked */ }
  }, [lines]);
  const edit = (id, patch) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  const remove = (id) => setLines((ls) => (ls.length > 1 ? ls.filter((l) => l.id !== id) : [newLine()]));
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok, text } — stays until the next print

  // A ticked line left completely empty is ignored; a half-filled one holds the print.
  const chosen = lines.filter((l) => l.on && !blank(l));
  const unfinished = chosen.filter((l) => !toJob(l)).length;
  const total = chosen.reduce((n, l) => n + (toJob(l)?.copies || 0), 0);
  const ready = total > 0 && !unfinished;
  const allOn = lines.every((l) => l.on);

  const print = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await printPriceLabels({ lines: chosen, transport });
    setBusy(false);
    setMsg(res.ok
      ? { ok: true, text: `Sent ${res.printed} label(s) to ${res.routeLabel}.` }
      : { ok: false, text: `Print failed: ${res.error}` });
  };

  return (
    <div style={{ minHeight: "100vh", background: "transparent", color: "#fff", fontFamily: FONT }}>
      <div style={{ padding: "14px 16px 8px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onExit} style={{ background: "none", border: "none", padding: "13px 0", margin: "-13px 0", color: T.accentText, fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: FONT }}>← Home</button>
        <div style={{ ...TYPE.headline, fontWeight: 800 }}>Price Labels</div>
        <div style={{ minWidth: 48 }} />
      </div>
      <div style={{ maxWidth: 460, margin: "0 auto", padding: "8px 16px 40px" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, minHeight: 44, padding: "0 13px", fontSize: 14, fontWeight: 600, color: T.label2, cursor: "pointer" }}>
          <input type="checkbox" style={tick} checked={allOn} onChange={(e) => setLines((ls) => ls.map((l) => ({ ...l, on: e.target.checked })))} />
          Select all
        </label>

        {lines.map((l, i) => (
          <div key={l.id} style={{ ...sg.card, padding: 12, marginBottom: 12 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <input type="checkbox" style={tick} aria-label={`Print line ${i + 1}`} checked={!!l.on} onChange={(e) => edit(l.id, { on: e.target.checked })} />
              <input aria-label="Product name" placeholder="Product name" value={l.name} onChange={(e) => edit(l.id, { name: e.target.value })} maxLength={80} autoComplete="off" style={{ ...field, flex: 1, minWidth: 0 }} />
              <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => remove(l.id)} style={{ background: "none", border: "none", color: T.label3, fontSize: 18, cursor: "pointer", padding: 0, width: 36, height: 44, flexShrink: 0 }}>✕</button>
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
              ? <div style={{ fontSize: 12, color: T.label3, marginTop: 8, fontVariantNumeric: "tabular-nums" }}>Label reads: {l.name.trim()} · {formatPrice(l.price)}</div>
              : <div style={{ fontSize: 12, color: T.redText, marginTop: 8 }}>Needs a name, a price and a quantity of 1 to {MAX_PRICE_LABELS}.</div>)}
          </div>
        ))}
        <button type="button" onClick={() => setLines((ls) => [...ls, newLine()])} style={{ ...bBlue, ...sg.quiet, width: "100%", minHeight: 48, borderRadius: R.sm, marginBottom: 24 }}>+ Add line</button>

        <div style={caption}>Printer</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          {TRANSPORTS.map((t) => {
            const supported = t.supported();
            return (
              <button type="button" key={t.id} disabled={!supported} onClick={() => setTransport(t.id)}
                style={{ ...(transport === t.id ? tabOn : tabOff), minHeight: 44, padding: "0 16px", opacity: supported ? 1 : 0.4 }}>
                {t.label}{!supported && " · n/a"}
              </button>
            );
          })}
        </div>
        {transport === "xprinter" && <PrinterStatus style={{ marginBottom: 14 }} />}

        <button type="button" onClick={print} disabled={!ready || busy} style={{ ...bGreen, ...sg.primary, width: "100%", minHeight: 54, borderRadius: R.md, padding: "14px", fontSize: 16, fontVariantNumeric: "tabular-nums", opacity: !ready || busy ? 0.5 : 1 }}>
          {busy ? "Printing…" : `Print ${total} label${total === 1 ? "" : "s"}`}
        </button>
        {msg && <div role="status" style={{ color: msg.ok ? T.greenText : T.redText, background: msg.ok ? T.greenSoft : T.redSoft, borderRadius: R.sm, padding: "10px 12px", fontSize: 13, fontWeight: 600, marginTop: 12 }}>{msg.text}</div>}
      </div>
    </div>
  );
}
