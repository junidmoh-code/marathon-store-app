// ─── ENGINE of PrinterStatus.jsx ───
// Moved out of PrinterStatus.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePrinterStatusEngine: which label printer the next label goes to
import { useEffect, useState, useSyncExternalStore } from "react";
import { getPrinterStatus, subscribePrinterStatus, printerStatusText, startUsbPrinterWatch } from "./printers";


export function usePrinterStatusEngine({ style }) {/*@lift usePrinterStatusEngine*/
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
  };/*@end usePrinterStatusEngine*/
  return {
    s, open, setOpen, copied, setCopied, head, sub, lines, noneAllowed, printedNote, copy,
  };
}
