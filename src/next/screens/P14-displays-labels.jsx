// ─── stock.displays.labels: Print Labels, opened from the wall's Labels button (P14-displays, S145-REDESIGN) ───
// Today: src/components/LabelPrintView.jsx, which DisplayRegistrationView draws instead of the wall. The filters,
// the queue and the batch print are that file's own code, lifted word for word into LabelPrintView.engine.jsx and
// run by LabelsHost. "Print" calls the same printBatch, from the tap itself (Bluetooth needs the gesture), so what
// the printer gets is byte for byte today's: connectTransport, ensureBarcode, productLabelItem, printLabels.
import React, { useEffect } from "react";
import { labelFor } from "../../components/stock/locations";
import { RANDS } from "../../components/stock/productLabel";

import { useRoot } from "../engine";
import { useLabels } from "../hosts/P14-displays.jsx";
import { NOT_TESTED, mayWrite } from "../packages/P14-displays.js";
import { Button, Group, Icon, Menu, Page, Row, Search, SkeletonRows, State, Stepper, showToast } from "../kit";
import { CurrentAppRow } from "../parts";
import { ProductPic, useGrow } from "./shared";
// Today's USB printer status strip (PrinterStatus, LabelPrintView line 194, shown when transport === "xprinter") is P18's:
// it needs newapp/P18-labels (484a9391) joined, where P18-labels-printers.jsx exports it.
import { PrinterStatusLine } from "./P18-labels-printers.jsx";

const TITLE = "Display Labels";
const plural = (n, w) => `${n} ${w}${n !== 1 ? "s" : ""}`;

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

  // LabelPrintView.jsx lines 100-104: drawing only, no write (for a later lift, gaps/P14.md).
  const empty = E.query.trim() ? `No products match “${E.query}”.`
    : E.storeId !== "all" ? `No ${E.cat !== "all" ? `${E.cat.toLowerCase()} ` : ""}products with stock at ${labelFor(E.storeId, E.registry)}.`
    : E.cat !== "all" ? `No ${E.cat} products.` : "No products yet.";

  const footer = <div className="nx-foot">
    {!mayWrite("labels") && <span className="nx-t-fn nx-l3" data-testid="not-tested" style={{ textAlign: "center" }}>{NOT_TESTED}</span>}
    <Button busy={E.busy} disabled={E.totalLabels === 0 || !mayWrite("labels")} data-act="print-batch" onClick={() => { if (!mayWrite("labels")) return; E.printBatch(); }}>
      {E.busy ? "Printing…" : E.totalLabels === 0 ? "Queue Is Empty" : `Print ${plural(E.totalLabels, "Label")}`}
    </Button>
  </div>;

  return (
    <Page title={TITLE} stick={56} footer={footer}
      under={<Search value={E.query} onChange={E.setQuery} placeholder="Search a product by name" data-testid="labels-search" />}>
      <CurrentAppRow screen="stock.displays" may={[mayWrite("labels")]} />
      <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px", margin: 0 }}>{E.isWide ? "Add products to the queue, set quantities, then print the batch — name · price · barcode." : "Tap products to queue them, then print the batch — name · price · barcode."}</p>
      {filters}
      {E.isWide && E.cartItems.length === 0 && <Group header="Print Queue · 0 labels · 0 products"><Row title="Tap products to build a batch, then print them all at once." /></Group>}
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
