// ─── PRICE LABELS ─────────────────────────────────────────────────────────────
// Type a name, a price and a quantity; print that many labels. No barcode, no
// product lookup, nothing saved to the database.
import React, { useState } from "react";
import { TRANSPORTS, defaultTransportId, rememberTransport } from "./printers";
import { printPriceLabels, formatPrice, MAX_PRICE_LABELS } from "./printers/priceLabel";
import PrinterStatus from "./PrinterStatus";
import { BG, FONT, GRAY, BLUE_L, GREEN, RED, bGreen, tabOn, tabOff, input } from "./ui";

const field = { ...input, width: "100%", boxSizing: "border-box", marginBottom: 14, fontSize: 16 };
const caption = { display: "block", fontSize: 11, color: GRAY, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 };

export default function PriceLabels({ onExit }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [count, setCount] = useState("1");
  const [transport, setTransportState] = useState(defaultTransportId);
  const setTransport = (id) => { rememberTransport(id); setTransportState(id); };
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok, text } — stays until the next print

  const shownPrice = formatPrice(price);
  const n = Number(count);
  const ready = name.trim() && shownPrice && Number.isInteger(n) && n >= 1 && n <= MAX_PRICE_LABELS;

  const print = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setMsg(null);
    const res = await printPriceLabels({ name, price, count: n, transport });
    setBusy(false);
    setMsg(res.ok
      ? { ok: true, text: `Sent ${res.printed} label(s) to ${res.routeLabel}.` }
      : { ok: false, text: `Print failed: ${res.error}` });
  };

  return (
    <div style={{ minHeight: "100vh", background: BG, color: "#fff", fontFamily: FONT }}>
      <div style={{ padding: "14px 16px 8px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <button onClick={onExit} style={{ background: "none", border: "none", padding: 0, color: BLUE_L, fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: FONT }}>← Home</button>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Price Labels</div>
        <div style={{ minWidth: 48 }} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); print(); }} style={{ maxWidth: 460, margin: "0 auto", padding: "8px 16px 40px" }}>
        <label style={caption} htmlFor="pl-name">Product name</label>
        <input id="pl-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" style={field} />
        <label style={caption} htmlFor="pl-price">Price (R)</label>
        <input id="pl-price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" autoComplete="off" style={field} />
        <label style={caption} htmlFor="pl-count">Quantity</label>
        <input id="pl-count" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" style={field} />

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

        <div style={{ background: "#fff", color: "#000", borderRadius: 8, padding: "14px 10px", textAlign: "center", marginBottom: 14, fontWeight: 800, wordBreak: "break-word" }}>
          <div style={{ fontSize: 16 }}>{name.trim() || "Product name"}</div>
          <div style={{ fontSize: 30 }}>{shownPrice || "R 0"}</div>
        </div>

        <button type="submit" disabled={!ready || busy} style={{ ...bGreen, width: "100%", padding: "14px", fontSize: 16, opacity: !ready || busy ? 0.5 : 1 }}>
          {busy ? "Printing…" : `Print${ready ? ` ${n} label${n === 1 ? "" : "s"}` : ""}`}
        </button>
        {count !== "" && n > MAX_PRICE_LABELS && <div style={{ color: RED, fontSize: 12, marginTop: 8 }}>At most {MAX_PRICE_LABELS} labels at a time.</div>}
        {msg && <div role="status" style={{ color: msg.ok ? GREEN : RED, fontSize: 13, marginTop: 12 }}>{msg.text}</div>}
      </form>
    </div>
  );
}
