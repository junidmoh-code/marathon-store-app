// ─── P18-labels: PRINTERS (S145-REDESIGN) ────────────────────────────────────
// stock.settings.printers: which label printer this device uses, and how the USB
// label printer is doing. Also the two printer rows that Barcodes, Price Labels and
// the print sheet show, exported for them (and for P14's label screen).
// What is kept is today's: the transport id in this device's storage
// (rememberTransport / defaultTransportId of components/stock/printers), and the
// status of PrinterStatus.jsx, whose logic is lifted (PrinterStatus.engine.jsx).
import React, { useEffect, useRef, useState } from "react";
import { TRANSPORTS, chooseUsbPrinter, defaultTransportId, rememberTransport } from "../../components/stock/printers";
import { usePrinterStatusEngine } from "../../components/stock/PrinterStatus.engine.jsx";
import { Group, Menu, Page, Row, Sheet } from "../kit";
import { useNav, useScreen } from "../nav";
import { ChoiceList, CurrentAppRow } from "../parts";
import { NOT_TESTED, printerWatchMayStart } from "./P18-labels-act.jsx";

const mayWatch = printerWatchMayStart;
// Choose USB Printer asks the browser for the printer: behind the same key on the button and here in the handler.
const chooseUsb = () => (mayWatch() ? chooseUsbPrinter() : undefined);
const chooseUsbAll = () => (mayWatch() ? chooseUsbPrinter({ showAll: true }) : undefined);

const TONE ={ usb: "nx-green", os: "nx-green", none: "nx-red", checking: "nx-yellow" };

/** Today's printer buttons as one row with its choices. An unsupported printer is shown and cannot be chosen, as today ("· n/a"). */
// The chosen printer's name goes on its own line under "Printer", in full (S145-EYES 25: at 320 a value beside the title
// was glued to it and cut). The choices are PickerRow's own sheet and list.
export function PrinterRow({ value, onPick }) {
  const [open, setOpen] = useState(false);
  const options = TRANSPORTS.map((t) => ({ value: t.id, label: t.label, disabled: !t.supported(), sub: t.supported() ? undefined : "Not available on this device" }));
  const name = options.find((o) => o.value === value)?.label ?? (value == null ? "None" : String(value));
  return (
    <>
      <Row icon="printer" title="Printer" sub={<span style={{ whiteSpace: "normal", overflowWrap: "anywhere" }} data-testid="printer-name">{name}</span>} chevron aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Label Printer" detent="fit">
        <ChoiceList options={options} value={value} onChange={(id) => onPick(TRANSPORTS.find((t) => t.id === id))} onPicked={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** Today's PrinterStatus strip, as rows. Mounting it starts the USB watch, as today. */
function PrinterStatusRowsLive() {
  const P = usePrinterStatusEngine({});
  const n = P.lines.length;
  return (
    <>
      <Row title={<span className={`nx-dot ${TONE[P.s.state] || "nx-l2"}`} data-testid="printer-state">{P.head}</span>}
        sub={P.sub || P.printedNote ? `${P.sub}${P.printedNote}`.replace(/^ · /, "") : undefined}
        value={n ? `${n} USB attempt${n === 1 ? "" : "s"}` : undefined} chevron={n > 0 || undefined}
        aria-expanded={n ? P.open : undefined} onClick={n ? () => P.setOpen((o) => !o) : undefined} />
      {P.open && n > 0 && <Row title={<pre className="nx-t-fn" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, monospace" }}>{P.lines.join("\n")}</pre>} />}
      {P.open && n > 0 && <Row button title={P.copied ? "Copied" : "Copy Details"} onClick={P.copy} data-act="copy-printer" />}
      {P.noneAllowed && mayWatch() && <Row button title="Choose USB Printer…" onClick={chooseUsb} data-act="choose-usb" />}
      {P.noneAllowed && mayWatch() && <Row button title="Not Listed? Show Every USB Device" onClick={chooseUsbAll} data-act="choose-usb-all" />}
    </>
  );
}

/** Today's PrinterStatus strip as one block of text, for a Group footer or under a list (P14's label screen:
 *  old LabelPrintView line 286 shows <PrinterStatus /> when transport === "xprinter"). Same engine as the rows. */
function PrinterStatusLineLive() {
  const P = usePrinterStatusEngine({});
  const n = P.lines.length, tail = `${P.sub}${P.printedNote}`.replace(/^ · /, "");
  return (
    <span style={{ display: "grid", gap: 2, justifyItems: "start" }} data-testid="printer-status-line">
      <span><span className={`nx-dot ${TONE[P.s.state] || "nx-l2"}`}>{P.head}</span>{tail ? <span className="nx-l2">{` ${tail}`}</span> : null}</span>
      {n > 0 && <button type="button" className="nx-btn nx-btn--plain" style={{ minHeight: 44, padding: 0 }} aria-expanded={P.open} onClick={() => P.setOpen((o) => !o)}>{`${P.open ? "Hide" : "Show"} ${n} USB Attempt${n === 1 ? "" : "s"}`}</button>}
      {P.open && n > 0 && <pre className="nx-t-fn" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontFamily: "ui-monospace, monospace" }}>{P.lines.join("\n")}</pre>}
      {P.open && n > 0 && <button type="button" className="nx-btn nx-btn--plain" style={{ minHeight: 44, padding: 0 }} onClick={P.copy}>{P.copied ? "Copied" : "Copy Details"}</button>}
      {P.noneAllowed && mayWatch() && <button type="button" className="nx-btn nx-btn--plain" style={{ minHeight: 44, padding: 0 }} onClick={chooseUsb}>Choose USB Printer…</button>}
      {P.noneAllowed && mayWatch() && <button type="button" className="nx-btn nx-btn--plain" style={{ minHeight: 44, padding: 0 }} onClick={chooseUsbAll}>Not Listed? Show Every USB Device</button>}
    </span>
  );
}

/** The exported printer status parts. The check is HERE, before the part that runs the engine mounts: mounting that part
 *  starts the USB watch, which claims the printer (a check after the hook would be too late). Off: one plain row. */
export function PrinterStatusRows() {
  if (!mayWatch()) return <Row title="Printer" value={NOT_TESTED} data-testid="printer-not-tested" />;
  return <PrinterStatusRowsLive />;
}

export function PrinterStatusLine() {
  if (!mayWatch()) return <span className="nx-l2" data-testid="printer-not-tested">{`Printer: ${NOT_TESTED}`}</span>;
  return <PrinterStatusLineLive />;
}

/** "Printers" in the menu of Barcodes and Price Labels (same card, so the same people). setTransportState: the screen's own
 *  engine state; coming back from Printers it shows the printer this device now keeps, as today's screens read it on opening. */
export function PrintersMenu({ setTransportState }) {
  const nav = useNav(), { active } = useScreen(), was = useRef(active);
  useEffect(() => { if (active && !was.current && setTransportState) setTransportState(defaultTransportId()); was.current = active; }, [active, setTransportState]);
  return <Menu label="More" items={[{ text: "Printers", icon: "printer", onClick: () => nav.push("stock.settings.printers") }]} />;
}

export function Printers() {
  // Which printer is shown as chosen; what is kept is today's own value on this device.
  const [transport, setTransport] = useState(defaultTransportId);
  const pick = (t) => { if (!t?.supported()) return; rememberTransport(t.id); setTransport(t.id); };
  return (
    <Page title="Printers">
      <Group header="This Device" footer="Barcodes, Price Labels and the print sheet start with this printer. Choosing another one there changes it here too.">
        <PrinterRow value={transport} onPick={pick} />
      </Group>
      {/* Only the USB printer has something switched off. Below the choice, so choosing a printer moves nothing under the finger. */}
      {transport === "xprinter" && <><CurrentAppRow screen="stock.barcodes" may={[mayWatch()]} /><Group header="USB Label Printer"><PrinterStatusRows /></Group></>}
    </Page>
  );
}
