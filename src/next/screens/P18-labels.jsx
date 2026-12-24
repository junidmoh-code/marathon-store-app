// ─── P18-labels: BARCODES AND THE PRINT SHEET (S145-REDESIGN) ────────────────
// stock.barcodes: today's Barcodes card (components/stock/BarcodeCatalog.jsx), drawn
// anew. Everything it reads, reserves and prints is today's engine, lifted word for
// word (BarcodeCatalog.engine.jsx) and run by hosts/P18-labels.jsx with the props
// App.jsx gives it, canMint included. The buttons call ./P18-labels-act.jsx, which
// only calls that engine. Nothing under src/print/ or components/stock/printers/ is
// touched: the labels that come out are today's, byte for byte (P18-labels.test.jsx).
//
// BarcodePrintSheet: today's print sheet after stock is added (BarcodePrint.jsx),
// for the screens that add stock (P08 Set Quantity, P20 New Product / re-order).
// Mount it exactly where App.jsx mounts <BarcodePrint>: opening it reserves the
// codes, as today. Because opening it writes (the reservation), mount it only when
// printSheetMayOpen() of ./P18-labels-act.jsx is true; until then open today's app for it.
import React, { useEffect, useState } from "react";
import { useBarcodePrintEngine } from "../../components/stock/BarcodePrint.engine.jsx";
import { code128Modules, code128Width } from "../../components/stock/barcode";
import { labelFor } from "../../components/stock/locations";
import { TRANSPORTS } from "../../components/stock/printers";
import { SizeTag } from "../../components/SizeTag";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { CART_FIRST, useLeave } from "./lead-exits";
import { useBarcodes } from "../hosts/P18-labels.jsx";
import { Button, Group, Icon, IconButton, Page, Row, Search, Sheet, SkeletonRows, State, showToast } from "../kit";
import { CheckRow, CurrentAppRow, NumberField, PickerRow } from "../parts";
import { NOT_TESTED, clearChosen, pickPrinter, previewChosen, printChosen, removeChosen, printSheet, printSheetArgs, setCopies, setSheetCopies, tapSize, testPrint, tickSize, mayWrite, printSheetMayOpen } from "./P18-labels-act.jsx";
import { PrinterRow, PrinterStatusRows, PrintersMenu } from "./P18-labels-printers.jsx";
import { Photos, ProductPic, useGrow } from "./shared";

const asNumber = (text) => (text === "" || text == null || Number.isNaN(Number(text)) ? null : Number(text));
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A Code 128 barcode, black on white so a scanner can read it off the screen (today's BarcodeView, drawn again). */
export function BarcodeBars({ value, height = 42, moduleWidth = 1.6, dim }) {
  if (!value) return null;
  let modules, total;
  try { modules = code128Modules(value); total = code128Width(value); } catch { return <span className="nx-t-fn nx-red">Invalid code</span>; }
  const quiet = 10, w = (total + quiet * 2) * moduleWidth; let x = quiet;
  const rects = modules.map((m, i) => { const r = m.bar ? <rect key={i} x={x * moduleWidth} y={0} width={m.width * moduleWidth} height={height} /> : null; x += m.width; return r; });
  return (
    <span data-testid="barcode" style={{ display: "inline-block", maxWidth: "100%", background: "#fff", padding: "6px 8px", borderRadius: 8, opacity: dim ? .4 : 1 }}>
      <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" shapeRendering="crispEdges" fill="#000" style={{ display: "block", maxWidth: "100%" }}>{rects}</svg>
      <span style={{ display: "block", fontFamily: "ui-monospace, monospace", fontSize: 12, letterSpacing: 2, textAlign: "center", color: "#000" }}>{value}</span>
    </span>
  );
}

/** The printer group: which printer, Test Print for the Bluetooth one, the USB status for the USB one, and the last check's answer. */
function PrinterGroup({ E }) {
  return (
    <>
      <Group header="Printer">
        <PrinterRow value={E.transport} onPick={(t) => pickPrinter(E, t)} />
        {E.transport === "phomemo" && <Row button icon="tools" title="Test Print" sub={mayWrite("barcodesTestPrint") ? undefined : NOT_TESTED} disabled={!mayWrite("barcodesTestPrint") || E.busy} onClick={() => testPrint(E)} data-act="test-print" />}
        {E.transport === "xprinter" && (mayWrite("barcodesPrint") ? <PrinterStatusRows /> : <Row title="Printer" value={NOT_TESTED} />)}
      </Group>
      {E.diagText && (
        <Group header="Printer Check">
          <Row title={<span className="nx-t-fn" style={{ fontFamily: "ui-monospace, monospace", wordBreak: "break-word" }}>{E.diagText}</span>}
            right={<IconButton icon="close" size={16} label="Dismiss" onClick={() => E.setDiagText(null)} />} data-testid="printer-check" />
        </Group>
      )}
    </>
  );
}

const ProductRow = ({ p, E, onOpen, onPhoto }) => {
  const chosen = p.sizes.filter((s) => E.sel[`${p.id}|${s}`]).length;
  return (
    <div role="listitem" className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-product={p.id}>
      <button type="button" className="nx-item__tap" aria-label={`${p.name}, choose sizes`} onClick={onOpen} />
      <ProductPic product={p} size={56} />
      <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
        <span className="nx-clip2">{p.name}</span>
        <span className="nx-t-fn nx-l2 nx-num">{plural(p.sizes.length, "size")}{E.wide && p.category ? ` · ${p.category}` : ""}{E.wide && typeof p.retailPrice === "number" && p.retailPrice > 0 ? ` · R${p.retailPrice.toLocaleString("en-ZA")}` : ""}{chosen ? <span className="nx-amber">{`  ${chosen} chosen`}</span> : null}</span>
      </span>
      {p.photoUrl && <button type="button" className="nx-ib nx-live" style={{ color: "var(--m-l3)", marginRight: -12 }} aria-label="View full photo" onClick={onPhoto}><Icon name="expand" size={20} /></button>}
    </div>
  );
};

/** The label as the Barcode Studio previews it on a wide screen (>= 1024): only there does picking a size look up its code. */
function LabelPreview({ E, p, canMint }) {
  const it = E.lastKey ? E.sel[E.lastKey] : null;
  if (!E.wide || !it || it.productId !== p.id) return null;
  return (
    <Group header="Label Preview">
      <div style={{ padding: "12px var(--m-side)" }}>
        <div style={{ background: "#fff", color: "#000", borderRadius: 8, padding: "12px 14px 10px", maxWidth: 320, fontFamily: "ui-monospace, monospace" }}>
          <div className="nx-clip" style={{ fontSize: 11, fontWeight: 700 }}>{p.name}</div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
            <span style={{ fontSize: 22, fontWeight: 800 }}>{formatSize(it.size)}</span>
            {typeof p.retailPrice === "number" && p.retailPrice > 0 && <span style={{ fontSize: 14, fontWeight: 800 }}>R{p.retailPrice.toLocaleString("en-ZA")}</span>}
          </div>
          {E.previewCode ? <BarcodeBars value={E.previewCode} height={44} moduleWidth={1.5} />
            : <div style={{ fontSize: 11, textAlign: "center", padding: "14px 0 6px" }}>{canMint ? "Barcode assigned when you print." : "No code yet. A warehouse or admin user must create it."}</div>}
        </div>
      </div>
    </Group>
  );
}

/** The Studio's print tray (wide screens only, as today): every chosen size across products; a tap previews its label, ✕ takes it out. */
function PrintTray({ E, products, canMint }) {
  if (!E.wide) return null;
  const last = E.lastKey ? E.sel[E.lastKey] : null, lastP = last ? products.find((x) => x.id === last.productId) : null;
  return (
    <>
      <Group header={`Print Tray, ${plural(E.selList.length, "size")}`} footer={E.selList.length ? "Tap a line to preview its label." : "Open a product and tap a size."}>
        {!E.selList.length && <Row title={<span className="nx-l2">Tray is empty.</span>} />}
        {E.selList.map(([k, it]) => (
          <div key={k} className="nx-item" style={{ "--nx-ph": "0px", minHeight: 60 }} data-chosen={k} aria-current={E.lastKey === k || undefined}>
            <button type="button" className="nx-item__tap" aria-label={`Preview ${it.productName}, size ${formatSize(it.size)}`} onClick={() => previewChosen(E, k)} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0 }}>
              <span className={`nx-clip${E.lastKey === k ? " nx-amber" : ""}`}>{it.productName}</span>
              <span className="nx-t-fn nx-l2 nx-num">{`Size ${formatSize(it.size)} · ×${it.count}`}</span>
            </span>
            <IconButton icon="close" size={16} label={`Take ${it.productName} size ${formatSize(it.size)} out`} onClick={() => removeChosen(E, k, it)} data-act="tray-remove" />
          </div>
        ))}
      </Group>
      {lastP && <LabelPreview E={E} p={lastP} canMint={canMint} />}
    </>
  );
}

function SizesSheet({ E, p, canMint, onClose, onPhoto }) {
  const picked = p ? p.sizes.filter((s) => E.sel[`${p.id}|${s}`]) : [];
  const n = E.selList.length;
  return (
    <Sheet open={!!p} onClose={onClose} title={p ? "Sizes" : " "} detent="tall" label={p?.name}
      lead={p && <button type="button" className="nx-ib" aria-label={p.photoUrl ? "View full photo" : p.name} disabled={!p.photoUrl} onClick={onPhoto} style={{ marginRight: 4 }}><ProductPic product={p} size={36} radius={8} /></button>}
      footer={p && <Button busy={E.busy} disabled={!mayWrite("barcodesPrint") || !n} onClick={() => printChosen(E)} data-act="print">{!mayWrite("barcodesPrint") ? `Print Barcodes, ${NOT_TESTED}` : n ? `Print Barcodes, ${plural(n, "Size")}` : "Choose a Size"}</Button>}>
      {p && <>
        {/* The full name, wrapping (S145-EYES 24: at 320 the title cut it to "Northpeak Co…") */}
        <div className="nx-t-t3" style={{ padding: "0 var(--m-side) 8px", overflowWrap: "anywhere" }} data-testid="sizes-name">{p.name}</div>
        <div className="nx-sizes" style={{ padding: "4px var(--m-side) 16px" }} role="group" aria-label="Sizes">
          {p.sizes.map((s) => {
            const k = `${p.id}|${s}`, on = !!E.sel[k], oh = E.onHand(p.id, s);
            return <button type="button" key={s} className="nx-sz" data-size={s} aria-pressed={on} onClick={() => tapSize(E, p, s)}><b><SizeTag size={s} item={p} /></b><small className={`nx-num${E.wide ? (oh === 0 ? " nx-red" : oh <= 2 ? " nx-yellow" : " nx-green") : ""}`}>{oh} on hand</small></button>;
          })}
        </div>
        <LabelPreview E={E} p={p} canMint={canMint} />
        <Group header="Copies" footer={picked.length ? "Copies start at what is on hand." : "Tap a size to print its barcode."}>
          {picked.map((s) => {
            const k = `${p.id}|${s}`;
            return <NumberField key={k} label={`Size ${formatSize(s, p)}`} value={asNumber(E.sel[k].count)} onChange={(v) => setCopies(E, k, v)} min={0} data-copies={s} />;
          })}
        </Group>
      </>}
    </Sheet>
  );
}

export function Barcodes() {
  const app = useRoot(), E = useBarcodes();
  const [openId, setOpenId] = useState(null), [photos, setPhotos] = useState(null);
  const list = E?.filtered || [];
  const [n, end] = useGrow(list.length, `${E?.search}|${E?.loc}|${E?.cat}`);
  useEffect(() => { if (E?.toast) showToast({ text: E.toast.text, bad: E.toast.kind === "err", icon: "printer" }, 3400); }, [E?.toast]);   // eslint-disable-line react-hooks/exhaustive-deps
  const canMint = !!app?.canMint, { held, leave } = useLeave();
  const search = <Search value={E?.search || ""} onChange={(t) => E?.setSearch(t)} placeholder="Search products" />;
  if (!E || !app?.products) return <Page title="Barcodes" under={search}><SkeletonRows n={8} photo={56} /></Page>;
  // Today's Barcode Studio (>= 1024) shows "N labels queued" and turns Print off at 0 copies. That total is summed in the old
  // drawing, inside its `if (wide)` branch, which the lifter cannot reach and which may not be copied (review r3): so on a screen
  // this wide Barcodes opens today's app, as notbuilt.jsx does. The phone layout below is the whole of today's phone screen.
  if (E.wide) return (
    <Page title="Barcodes">
      <div className="nx-state" data-testid="studio-current-app">
        <Icon name="barcode" size={46} /><div className="nx-t-t3">Barcode Studio</div>
        <div className="nx-t-sub nx-l2" style={{ maxWidth: 300 }}>On a screen this wide, Barcodes opens as the Barcode Studio in the current app.</div>
        <Button disabled={held} data-act="current-app" onClick={() => leave("stock.barcodes")}>Open in the Current App</Button>
        <div className="nx-t-fn nx-l2" role="status" style={{ minHeight: 18 }}>{held ? CART_FIRST : ""}</div>
      </div>
    </Page>
  );

  const p = openId ? (app.products || []).find((x) => x.id === openId) : null;
  const filtered = E.loc !== "all" || E.cat !== "all" || !!E.search.trim();
  const chosen = E.selList.length;
  return (
    <>
      <Page title="Barcodes" under={search} trail={<PrintersMenu setTransportState={E.setTransportState} />}
        footer={chosen > 0 && (
          <div className="nx-foot" data-testid="selection-bar">
            <div className="nx-t-fn nx-l2"><b className="nx-num" style={{ color: "var(--m-l1)" }}>{plural(chosen, "size")} selected</b>  Copies start at what is on hand.</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
              <Button kind="grey" disabled={E.busy} onClick={() => clearChosen(E)} data-act="clear">Clear</Button>
              <Button busy={E.busy} disabled={!mayWrite("barcodesPrint")} onClick={() => printChosen(E)} data-act="print-all">{mayWrite("barcodesPrint") ? "Print Barcodes" : `Print, ${NOT_TESTED}`}</Button>
            </div>
          </div>
        )}>
        <CurrentAppRow screen="stock.barcodes" may={[mayWrite("barcodesPrint"), mayWrite("barcodesTestPrint")]} />
        <Group footer={canMint ? undefined : "Re-print existing labels. New barcodes are created by warehouse and admin users."}>
          <PickerRow icon="pin" label="Location" value={E.loc} onChange={E.setLoc}
            options={[{ value: "all", label: "All locations" }, ...E.locations.map((l) => ({ value: l.id, label: labelFor(l.id, E.registry) }))]} />
          {E.categories.length > 1 && <PickerRow icon="tag" label="Category" value={E.cat} onChange={E.setCat}
            options={[{ value: "all", label: "All" }, ...E.categories.map((c) => ({ value: c, label: c }))]} />}
        </Group>
        <PrinterGroup E={E} />
        <PrintTray E={E} products={app.products} canMint={canMint} />
        {list.length === 0
          ? <State icon="search" title="No Products Match" text={filtered ? "Try another search, location or category." : "There are no products with sizes yet."} />
          : <>
            <div className="nx-group__h nx-t-fn nx-num" style={{ padding: "8px var(--m-side) 6px" }}>{plural(list.length, "product")}</div>
            <div role="list">{list.slice(0, n).map((x) => <ProductRow key={x.id} p={x} E={E} onOpen={() => setOpenId(x.id)} onPhoto={() => setPhotos([x.photoUrl])} />)}{end}</div>
          </>}
      </Page>
      <SizesSheet E={E} p={p} canMint={canMint} onClose={() => setOpenId(null)} onPhoto={() => p?.photoUrl && setPhotos([p.photoUrl])} />
      <Photos photos={photos} onClose={() => setPhotos(null)} />
    </>
  );
}

/** Today's print sheet (BarcodePrint.jsx), drawn anew. Props as App.jsx gives them: product { id, name, photoUrl }, items [{ size, added }], onClose.
 *  Opening it reserves the codes (a write job of its own, "printSheetOpen"): until that has passed, it says so and reserves nothing. */
export function BarcodePrintSheet(props) {
  if (printSheetMayOpen()) return <PrintSheetOpen {...props} />;
  return (
    <Sheet open onClose={props.onClose} title="Print Barcodes" detent="fit" footer={<Button kind="grey" onClick={props.onClose} data-act="done">Done</Button>}>
      <State icon="printer" title={NOT_TESTED} text="Printing barcodes from here is not switched on yet. Print them in the current app." />
    </Sheet>
  );
}
function PrintSheetOpen({ product, items, onClose }) {
  const P = useBarcodePrintEngine(printSheetArgs(product, items, onClose));
  const [photo, setPhoto] = useState(null);
  useEffect(() => { if (P.toast) showToast({ text: P.toast.text, bad: P.toast.kind === "err", icon: "printer" }, 3800); }, [P.toast]);
  const close = () => { if (!P.busy) onClose(); };
  return (
    <>
      <Sheet open onClose={close} title="Print Barcodes" detent="large" label={`Print barcodes, ${product.name}`}
        lead={<button type="button" className="nx-ib" aria-label={product.photoUrl ? "View full photo" : product.name} disabled={!product.photoUrl} onClick={() => setPhoto([product.photoUrl])} style={{ marginRight: 4 }}><ProductPic product={product} size={36} radius={8} /></button>}
        footer={<div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
          <Button kind="grey" onClick={close} data-act="done">Done</Button>
          <Button busy={P.busy} disabled={!mayWrite("printSheetPrint") || !P.codes} onClick={() => printSheet(P)} data-act="print-selected">{mayWrite("printSheetPrint") ? "Print Selected" : `Print, ${NOT_TESTED}`}</Button>
        </div>}>
        <div className="nx-t-h nx-clip2" style={{ padding: "0 var(--m-side) 4px" }}>{product.name}</div>
        <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 12px" }}>One permanent barcode per size, reused on every reprint. Copies start at the units you just added.</div>
        <Group header="Printer">
          <PrinterRow value={P.transport} onPick={(t) => pickPrinter(P, t)} />
          {P.transport === "xprinter" && (mayWrite("printSheetPrint") ? <PrinterStatusRows /> : <Row title="Printer" value={NOT_TESTED} />)}
        </Group>
        {P.err ? <State icon="warning" title="Barcodes Not Reserved" text={`Could not reserve barcodes: ${P.err}`} />
          : !P.codes ? <div role="status"><div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 6px" }}>Reserving barcodes…</div><SkeletonRows n={Math.min(items.length, 4) || 1} photo={44} /></div>
          : <Group header="Sizes">
            {items.map((it) => {
              const entry = P.codes[it.size], on = !!P.sel[it.size];
              return (
                <React.Fragment key={it.size}>
                  <CheckRow title={<SizeTag size={it.size} item={product} />} sub={`+${Math.max(0, it.added || 0)} added${entry?.reused ? ", existing code (reused)" : ""}`}
                    on={on} onChange={(v) => tickSize(P, it.size, v)} data-size={it.size} />
                  <Row title={entry?.code ? <BarcodeBars value={entry.code} height={42} moduleWidth={1.6} dim={!on} /> : <span className="nx-red">No code</span>} />
                  <NumberField label="Copies" value={asNumber(P.counts[it.size])} onChange={(v) => setSheetCopies(P, it.size, v)} min={0} disabled={!on} data-copies={it.size} />
                </React.Fragment>
              );
            })}
          </Group>}
        <div className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 16px" }}>
          Codes are reserved and saved as soon as this opens; printing is optional. If a printer fails, the barcode on screen can be scanned and a reprint uses the same code.
          {TRANSPORTS.some((t) => !t.proven) && <span className="nx-yellow"> USB (Xprinter) is untested until hardware is available.</span>}
        </div>
      </Sheet>
      <Photos photos={photo} onClose={() => setPhoto(null)} />
    </>
  );
}
