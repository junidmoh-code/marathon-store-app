// ─── LABEL PRINTER STATUS (quiet indicator) ──────────────────────────────────
// One line in the print screens saying which printer and which route the next
// label takes — "USB → XP-350B …" or "System print → default printer" — or that
// nothing is reachable. Mounting it starts the USB watch (getDevices on load,
// silent re-discovery on plug/unplug). On a failure the per-attempt lines (device
// · interface/endpoint · exact exception) open underneath and can be copied, so
// the next failure diagnoses itself. The "Choose USB printer" button is the one
// manual escape hatch, offered only when no USB device is permitted at all.

import React, { useEffect, useState, useSyncExternalStore } from "react";
import { getPrinterStatus, subscribePrinterStatus, printerStatusText, startUsbPrinterWatch, chooseUsbPrinter } from "./printers";
import { FONT } from "./ui";
import { T, R, sg } from "../../theme/tokens";

const DOT = { usb: "#30D158", os: "#D3D8E2", none: "#FF453A", checking: "#FBBF24", idle: "rgba(167,175,189,.6)" };

export default function PrinterStatus({ style }) {
  const s = useSyncExternalStore(subscribePrinterStatus, getPrinterStatus, getPrinterStatus);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => { startUsbPrinterWatch(); }, []);

  const head = s.state === "usb" ? `USB → ${s.name}`
    : s.state === "os" ? "System print → default printer"
    : s.state === "checking" ? "Looking for the label printer…"
    : s.state === "none" ? "No label printer reachable"
    : "Label printer";
  const sub = s.detail || "";
  const lines = s.lines || [];
  const noneAllowed = s.state === "os" && !!s.noPrinter && typeof navigator !== "undefined" && !!navigator.usb;
  const printedNote = s.printed ? ` · last label: ${s.printed === "usb" ? "USB" : "system print"}` : "";

  const copy = async () => {
    const text = printerStatusText(s);
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { /* clipboard blocked — the text is on screen to photograph */ }
  };

  return (
    <div style={{ fontFamily: FONT, fontSize: 12, lineHeight: "17px", color: T.label2, ...style }}>
      <div onClick={() => lines.length && setOpen(o => !o)}
        style={{ display: "flex", alignItems: "flex-start", gap: 7, cursor: lines.length ? "pointer" : "default" }}>
        <span style={{ width: 7, height: 7, borderRadius: 7, background: DOT[s.state] || DOT.idle, marginTop: 4, flexShrink: 0 }} />
        <span style={{ minWidth: 0, wordBreak: "break-word" }}>
          <span style={{ fontWeight: 700, color: T.label }}>{head}</span>
          {(sub || printedNote) && <span style={{ color: T.label2 }}> — {sub}{printedNote}</span>}
          {lines.length > 0 && <span style={{ color: T.label3 }}> {open ? "▾" : "▸"} {lines.length} USB attempt{lines.length === 1 ? "" : "s"}</span>}
        </span>
      </div>
      {open && lines.length > 0 && (
        <div style={{ marginTop: 6, padding: "7px 9px", borderRadius: R.sm, background: T.fill2, border: `1px solid ${T.separator}` }}>
          <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 11, color: T.label, fontFamily: "monospace" }}>{lines.join("\n")}</pre>
          <button onClick={copy} style={{ ...sg.quiet, marginTop: 8, borderRadius: R.pill, minHeight: 44, padding: "0 16px", fontSize: 12, cursor: "pointer", fontFamily: FONT }}>
            {copied ? "Copied" : "Copy details"}
          </button>
        </div>
      )}
      {noneAllowed && (
        <button onClick={() => chooseUsbPrinter()}
          style={{ ...sg.tinted, marginTop: 8, borderRadius: R.pill, minHeight: 44, padding: "0 16px", fontSize: 12, cursor: "pointer", fontFamily: FONT }}>
          Choose USB printer…
        </button>
      )}
      {noneAllowed && (
        <button onClick={() => chooseUsbPrinter({ showAll: true })}
          style={{ marginTop: 8, marginLeft: 8, minHeight: 44, background: "none", border: "none", color: T.label3, padding: "3px 4px", fontSize: 12, cursor: "pointer", fontFamily: FONT, textDecoration: "underline" }}>
          Not listed? Show every USB device
        </button>
      )}
    </div>
  );
}
