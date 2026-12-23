// ─── P18-labels: PRICE LABELS (S145-REDESIGN) ────────────────────────────────
// stock.labels: today's Price Labels (components/stock/PriceLabels.jsx), drawn anew.
// The lines kept on this device, the counts and the print are today's engine, lifted
// word for word (PriceLabels.engine.jsx); the buttons call ./P18-labels-act.jsx. It reads
// nothing from the database and writes nothing to it, as today; it keeps its lines in
// this device's storage under today's key. What is printed is printPriceLabels, unchanged.
import React from "react";
import { usePriceLabelsEngine, blank } from "../../components/stock/PriceLabels.engine.jsx";
import { MAX_PRICE_LABELS, formatPrice, toJob } from "../../components/stock/printers/priceLabel";
import { Button, Group, Page, Row, Warn } from "../kit";
import { useNav } from "../nav";
import { CheckRow, CurrentAppRow, Field } from "../parts";
import { NOT_TESTED, addLine, editLine, mayWrite, onlyDigits, pickPrinter, priceArgs, printPrices, tickAll } from "./P18-labels-act.jsx";
import { PrinterRow, PrinterStatusRows, PrintersMenu } from "./P18-labels-printers.jsx";

function Line({ L, l, i }) {
  const hint = blank(l) ? "An empty line is left out."
    : toJob(l) ? `Label reads: ${l.name.trim()} · ${formatPrice(l.price)}`
    : <Warn text={`Needs a name, a price and a quantity of 1 to ${MAX_PRICE_LABELS}.`} />;
  return (
    <Group header={`Line ${i + 1}`} footer={<span data-testid={`line-hint-${i}`}>{hint}</span>}>
      <CheckRow title="Print This Line" on={!!l.on} onChange={(v) => editLine(L, l.id, { on: v })} aria-label={`Print line ${i + 1}`} />
      <Field label="Name" placeholder="Product name" value={l.name} onChange={(t) => editLine(L, l.id, { name: t })} maxLength={80} autoComplete="off" data-field="name" />
      <Field label="Price" prefix="R" value={l.price} onChange={(t) => editLine(L, l.id, { price: t })} inputMode="decimal" autoComplete="off" data-field="price" />
      <Field label="Quantity" value={l.count} onChange={(t) => editLine(L, l.id, { count: t })} clean={onlyDigits} inputMode="numeric" clear={false} data-field="count" />
      <Row button red title="Remove Line" onClick={() => L.remove(l.id)} aria-label={`Remove line ${i + 1}`} data-act="remove-line" />
    </Group>
  );
}

export function PriceLabelsScreen() {
  const nav = useNav();
  const L = usePriceLabelsEngine(priceArgs(() => nav.pop()));
  return (
    <Page title="Price Labels" trail={<PrintersMenu setTransportState={L.setTransportState} />}
      footer={<div className="nx-foot">
        {L.msg && <div role="status" className={`nx-t-fn ${L.msg.ok ? "nx-green" : "nx-red"}`}>{L.msg.text}</div>}
        <Button busy={L.busy} disabled={!mayWrite("priceLabelsPrint") || !L.ready} onClick={() => printPrices(L)} data-act="print-prices">{mayWrite("priceLabelsPrint") ? `Print ${L.total} Label${L.total === 1 ? "" : "s"}` : `Print, ${NOT_TESTED}`}</Button>
      </div>}>
      <CurrentAppRow screen="stock.labels" may={[mayWrite("priceLabelsPrint")]} />
      <Group><CheckRow title="Select All" on={L.allOn} onChange={(v) => tickAll(L, v)} data-act="select-all" /></Group>
      {L.lines.map((l, i) => <Line key={l.id} L={L} l={l} i={i} />)}
      <Group><Row button icon="plus" title="Add Line" onClick={() => addLine(L)} data-act="add-line" /></Group>
      <Group header="Printer">
        <PrinterRow value={L.transport} onPick={(t) => pickPrinter(L, t)} />
        {L.transport === "xprinter" && (mayWrite("priceLabelsPrint") ? <PrinterStatusRows /> : <Row title="Printer" value={NOT_TESTED} />)}
      </Group>
    </Page>
  );
}
