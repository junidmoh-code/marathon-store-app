// ─── stock.displays.labels: Print Labels, opened from the wall's Labels button (P14-displays, S145-REDESIGN) ───
// Today: src/components/LabelPrintView.jsx, which DisplayRegistrationView draws instead of the wall. The filters,
// the queue and the batch print are that file's own code, lifted word for word into LabelPrintView.engine.jsx and
// run by LabelsHost. "Print" calls the same printBatch, from the tap itself (Bluetooth needs the gesture), so what
// the printer gets is byte for byte today's: connectTransport, ensureBarcode, productLabelItem, printLabels.
import React, { useEffect, useState, useSyncExternalStore } from "react";
import { labelFor } from "../../components/stock/locations";
import { RANDS } from "../../components/stock/productLabel";
import { chooseUsbPrinter, getPrinterStatus, printerStatusText, startUsbPrinterWatch, subscribePrinterStatus } from "../../components/stock/printers";
import { useRoot } from "../engine";
import { useLabels } from "../hosts/P14-displays.jsx";
import { NOT_TESTED, writesOn } from "../packages/P14-displays.js";
import { Button, Group, Icon, Menu, Page, Row, Search, SkeletonRows, State, Stepper, showToast } from "../kit";
import { ProductPic, useGrow } from "./shared";

const TITLE = "Display Labels";
const plural = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;

// The USB label printer's one status line, as src/components/stock/PrinterStatus.jsx (P18's file) draws it. It reads
// only what that component reads (the printers module's exported status store) and starts the same USB watch on mount
// (old line 20). The words are put together as in old lines 22-29; `noneAllowed` is a WORD-FOR-WORD COPY of old line 28.
function PrinterStatusLine() {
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
  const tone = { usb: "nx-green", os: "nx-amber", none: "nx-red", checking: "nx-yellow" }[s.state] || "nx-l3";
  const copy = async () => {
    const text = printerStatusText(s);
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { /* clipboard blocked — the text is on screen to photograph */ }
  };
  return (
    <span style={{ display: "grid", gap: 6 }} data-testid="printer-status">
      <span className="nx-t-fn"><span className={`nx-dot ${tone}`} /> <b>{head}</b>{(sub || printedNote) && <span className="nx-l2"> — {sub}{printedNote}</span>}</span>
      {lines.length > 0 && <button type="button" className="nx-amber nx-t-fn" aria-expanded={open} style={{ minHeight: 44, background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide" : "Show"} {lines.length} USB attempt{lines.length === 1 ? "" : "s"}</button>}
      {open && lines.length > 0 && <>
        <pre className="nx-t-c1" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{lines.join("\n")}</pre>
        <button type="button" className="nx-amber nx-t-fn" style={{ minHeight: 44, background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }} onClick={copy}>{copied ? "Copied" : "Copy Details"}</button>
      </>}
      {noneAllowed && <button type="button" className="nx-amber nx-t-fn" style={{ minHeight: 44, background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer" }} onClick={() => chooseUsbPrinter()}>Choose USB Printer…</button>}
      {noneAllowed && <button type="button" className="nx-l2 nx-t-fn" style={{ minHeight: 44, background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer", textDecoration: "underline" }} onClick={() => chooseUsbPrinter({ showAll: true })}>Not listed? Show every USB device</button>}
    </span>
  );
}

export function DisplayLabels() {
  const app = useRoot(), E = useLabels();
  const [n, end] = useGrow(E?.shown.length || 0, `${E?.query}|${E?.cat}|${E?.storeId}`);
  // Today's result line (ok / error) over the grid, for 4.5 s.
  useEffect(() => { if (E?.toast) showToast({ bad: E.toast.kind !== "ok", icon: "printer", text: E.toast.text }, 4500); }, [E?.toast]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!E) return <Page title={TITLE}><SkeletonRows n={8} photo={56} /></Page>;

  const all = app?.myShop ? "All Products" : "All Stores";   // today: myShop ? "All products" : "All stores"
  const storeOpts = [{ id: "all", label: all }, ...E.stores.map((s) => ({ id: s.id, label: labelFor(s.id, E.registry) }))];
  const storeName = E.storeId === "all" ? all : labelFor(E.storeId, E.registry);
  const filters = (E.stores.length > 0 || E.categories.length > 1) && <div style={{ display: "flex", gap: 20, flexWrap: "wrap", padding: "2px var(--m-side) 6px" }}>
    {E.stores.length > 0 && <Menu label="Store" className="nx-context" items={storeOpts.map((o) => ({ key: o.id, text: o.label, icon: E.storeId === o.id ? "check" : undefined, onClick: () => E.setStore(o.id) }))}>
      <span data-act="store">{storeName}</span><Icon name="down" size={15} />
    </Menu>}
    {E.categories.length > 1 && <Menu label="Category" className="nx-context" items={["all", ...E.categories].map((c) => ({ key: c, text: c === "all" ? "All Categories" : c, icon: E.cat === c ? "check" : undefined, onClick: () => E.setCat(c) }))}>
      <span data-act="category">{E.cat === "all" ? "All Categories" : E.cat}</span><Icon name="down" size={15} />
    </Menu>}
  </div>;

  const empty = E.query.trim() ? `No products match “${E.query}”.`
    : E.storeId !== "all" ? `No ${E.cat !== "all" ? `${E.cat.toLowerCase()} ` : ""}products with stock at ${labelFor(E.storeId, E.registry)}.`
    : E.cat !== "all" ? `No ${E.cat} products.` : "No products yet.";

  const footer = <div className="nx-foot">
    {!writesOn("labels") && <span className="nx-t-fn nx-l3" data-testid="not-tested" style={{ textAlign: "center" }}>{NOT_TESTED}</span>}
    <Button busy={E.busy} disabled={E.totalLabels === 0 || !writesOn("labels")} data-act="print-batch" onClick={E.printBatch}>
      {E.totalLabels === 0 ? "Queue Is Empty" : `Print ${plural(E.totalLabels, "Label")}`}
    </Button>
  </div>;

  return (
    <Page title={TITLE} stick={56} footer={footer}
      under={<Search value={E.query} onChange={E.setQuery} placeholder="Search a product by name" data-testid="labels-search" />}>
      {filters}
      {E.cartItems.length > 0 && <Group header={`Print Queue · ${plural(E.totalLabels, "label")} · ${plural(E.cartItems.length, "product")}`}
        footer={<button type="button" className="nx-amber" data-act="clear" style={{ minHeight: 44, font: "inherit", background: "none", border: 0, padding: 0, cursor: "pointer" }} onClick={E.clearCart}>Clear the Queue</button>}>
        {E.cartItems.map(({ product: p, qty }) => (
          <div key={p.id} className="nx-row nx-row--2" data-queue={p.id}>
            <span className="nx-row__t"><span className="nx-clip">{p.name}</span><span className="nx-t-fn nx-l2 nx-num">{RANDS(p.retailPrice) || "—"}</span></span>
            <span className="nx-num nx-t-h" style={{ minWidth: 28, textAlign: "center" }}>{qty}</span>
            <Stepper label={p.name} onMinus={() => E.setQty(p.id, qty - 1)} onPlus={() => E.setQty(p.id, qty + 1)} />
          </div>
        ))}
      </Group>}
      {/* Today the queue panel holds the printer choice and status: always on a wide screen (isWide), on a phone only with something queued. */}
      {(E.isWide || E.cartItems.length > 0) && E.transports.length > 1 && <Group header="Printer"
        footer={E.transport === "xprinter" ? <PrinterStatusLine /> : null}>
        {E.transports.map((t) => <Row key={t.id} title={t.label} check={E.transport === t.id} disabled={E.busy} data-act={`printer-${t.id}`} onClick={() => E.setTransport(t.id)} />)}
      </Group>}
      {(E.isWide || E.cartItems.length > 0) && E.transports.length <= 1 && E.transport === "xprinter" && <div style={{ padding: "0 var(--m-side) 16px" }}><PrinterStatusLine /></div>}
      {E.shown.length === 0 ? <State icon="tag" title="No Products" text={empty} />
        : <div role="list">{E.shown.slice(0, n).map((p) => {
          const inCart = E.cart[p.id]?.qty || 0;
          return (
            <div key={p.id} role="listitem" className="nx-item" data-label-product={p.id} style={{ "--nx-ph": "56px" }}>
              <button type="button" className="nx-item__tap" data-act="add" aria-label={`Add ${p.name} to the print queue`} onClick={() => E.addToCart(p)} />
              <ProductPic product={p} size={56} />
              <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}><span className="nx-clip2">{p.name}</span><span className="nx-t-fn nx-l2 nx-num">{RANDS(p.retailPrice) || "—"}</span></span>
              <span className={`nx-t-fn ${inCart ? "nx-amber" : "nx-l3"}`} style={{ flex: "none", fontWeight: 600 }}>{inCart ? `${inCart} queued` : "Add"}</span>
            </div>
          );
        })}{end}</div>}
    </Page>
  );
}
