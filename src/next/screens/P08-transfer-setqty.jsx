// ─── SET QUANTITY, AND ADJUST FOR ADMINS (P08-transfer) ──────────────────────
// Today: the Set Qty and Adjust tabs of the Stock screen (components/stock/SetQuantity.jsx, Adjust.jsx).
// Everything that reads, checks and saves is the old screens' own code, lifted word for word into
// SetQuantity.engine.jsx and Adjust.engine.jsx and run by the host (hosts/P08-transfer.jsx). This file
// only draws, and passes on what is typed and chosen exactly as the old drawing did.
import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { activeLocations, labelFor, transferTargets } from "../../components/stock/locations";
import { formatSize } from "../../utils/sizeLabel";
import BarcodePrint from "../../components/stock/BarcodePrint";                       // bridge until P18
import InitialDistributionWizard from "../../components/stock/InitialDistributionWizard"; // bridge until P20
import { useRoot } from "../engine";
import { Button, Group, Page, Row, Search, Segmented, SkeletonRows, State, showToast } from "../kit";
import { CurrentAppRow, Field, NumberField, PickerRow } from "../parts";
import { ProductPic } from "./shared";
import { setStockMode, useAdjust, useSetQty, useStockMode } from "../hosts/P08-transfer.jsx";
import { NOT_TESTED, mayWrite, stockWho } from "../packages/P08-transfer.js";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The engine's message ({ kind, text }), shown as today: for as long as the old screen shows it. */
function useEngineToast(toast, ms) {
  useEffect(() => { if (toast) showToast({ text: toast.text, bad: toast.kind !== "ok", icon: toast.kind === "ok" ? "check" : undefined }, ms); }, [toast, ms]);
}

/** Search a product, or the chosen one with Change. The old screens' own search result (`matches`). */
function ProductPart({ E, onPick, onChange }) {
  if (E.product) {
    return (
      <Group header="Product">
        <div className="nx-row nx-row--2">
          <ProductPic product={E.product} size={44} />
          <span className="nx-row__t"><span className="nx-clip2">{E.product.name}</span>{E.product.category && <span className="nx-t-fn nx-l2">{E.product.category}</span>}</span>
          <button type="button" className="nx-cap nx-cap--grey nx-live" data-act="change" onClick={onChange}>Change</button>
        </div>
      </Group>
    );
  }
  const q = E.q.trim();
  return (
    <>
      <Search value={E.q} onChange={E.setQ} placeholder="Search product or barcode" />
      {q && (!E.matches.length
        ? <State icon="search" title="No Results" text={`No products match "${q}".`} />
        : <div data-testid="product-results">{E.matches.map((p) => (
          <div key={p.id} className="nx-item" style={{ "--nx-ph": "44px" }}>
            <button type="button" className="nx-item__tap" aria-label={p.name} data-act="pick" onClick={() => onPick(p)} />
            <ProductPic product={p} size={44} />
            <span className="nx-row__t"><span className="nx-clip2">{p.name}</span>{p.category && <span className="nx-t-fn nx-l2">{p.category}</span>}</span>
          </div>))}</div>)}
    </>
  );
}

const asNumber = (raw) => (raw == null || String(raw).trim() === "" || !/^-?\d+$/.test(String(raw).trim()) ? null : parseInt(raw, 10));
const asText = (v) => (v == null ? "" : String(v));

/** While the engine starts: the same Location row and search field as the screen it becomes, so nothing above the
 *  fold moves when it arrives (press, c5: Location jumped -190/+358/-67 px a few seconds after opening). */
function Waiting({ adjust }) {
  return (
    <>
      <Group><PickerRow label="Location" value={null} onChange={() => {}} options={[]} placeholder="Choose" disabled /></Group>
      <Search value="" onChange={() => {}} placeholder="Search product or barcode" disabled />
      {adjust ? <SkeletonRows n={4} /> : <State icon="plus" title="Pick a Product" text="Then a location, to set the count per size there. Each location keeps its own count." />}
    </>
  );
}

function useSetQtyPart() {
  const E = useSetQty();
  useEngineToast(E?.toast, 3600);
  if (!E) return { body: <Waiting />, footer: null };
  const { product, loc, sizes, intent, registry, pendingChanges, busy } = E;
  const locs = transferTargets(registry).map((l) => ({ value: l.id, label: labelFor(l.id, registry) }));
  const pick = (p) => { E.setProductId(p.id); E.setTargets({}); E.setLastSaved(null); E.setQ(""); };            // as the old result row
  const change = () => { E.setProductId(""); E.setTargets({}); E.setLastSaved(null); E.setQ(""); };           // as the old Change
  const ready = product && loc && sizes.length > 0;
  const saved = E.lastSaved && product && E.lastSaved.productId === product.id ? E.lastSaved : null;
  const body = (
    <>
      <Group><PickerRow label="Location" value={loc || null} onChange={(v) => { E.setLoc(v || ""); E.setTargets({}); }} options={locs} placeholder="Choose" /></Group>
      <ProductPart E={E} onPick={pick} onChange={change} />
      {!product || !loc ? (!E.q.trim() && <State icon="plus" title="Pick a Product" text="Then a location, to set the count per size there. Each location keeps its own count." />)
        : !sizes.length ? <State icon="warning" title="No Sizes" text="This product has no sizes. Add sizes to the product first." />
        : (
          <>
            <Group header="How Is This Change Recorded?" footer={intent.additive ? `Logged as "${intent.reason}". It adds to the current count and cannot lower it.` : `Logged as "${intent.reason}". It sets the count to the number entered, up or down.`}>
              {E.intents.map((i) => <Row key={i.key} title={i.label} check={E.intentKey === i.key} onClick={() => E.setIntentKey(i.key)} data-intent={i.key} aria-pressed={E.intentKey === i.key} />)}
            </Group>
            <Group header="New Count per Size" footer={`"Now" is what is on hand at ${labelFor(loc, registry)} only. Each change is recorded with old and new count and the reason, as a ${intent.type} movement.`}>
              {sizes.map((s) => {
                const cur = E.curQty(s), raw = E.targets[s], n = asNumber(raw), delta = n == null ? 0 : n - cur;
                const badDir = n != null && intent.additive && delta < 0;
                return <NumberField key={s} label={`Size ${formatSize(s, product)}`} value={n} onChange={(v) => E.setTargets((t) => ({ ...t, [s]: asText(v) }))} stepper={false} placeholder="Set to" data-size={s}
                  hint={`Now ${cur}${n != null && delta !== 0 ? `, ${delta > 0 ? "+" : ""}${delta}` : ""}`} error={badDir ? `Now ${cur}. Can't reduce` : null} />;
              })}
            </Group>
            <Group><Field label="Note" value={E.note} onChange={E.setNote} placeholder="PO #, found in back, damaged" /></Group>
            {saved && (
              <Group footer="Barcodes for the sizes just saved.">
                <Row icon="printer" title={`Print Barcodes, ${plural(saved.items.length, "size")}`} sub={mayWrite("print-barcodes") ? undefined : NOT_TESTED} disabled={!mayWrite("print-barcodes")} button onClick={() => { if (!mayWrite("print-barcodes")) return; E.setPrintOpen(true); }} data-act="print" />
              </Group>
            )}
          </>
        )}
      {/* C155. BRIDGE UNTIL P20 AND P18, the lead may swap: today's distribution wizard and barcode print sheet,
          with the same props, at the same moment and for the same people as SetQuantity.jsx lines 272-284 (no gate
          of their own), the way the new app shows today's intake pop-up: outside the sliding screen. */}
      {E.distribOpen && product && createPortal(
        <InitialDistributionWizard
          product={product}
          onClose={() => E.setDistribOpen(false)}
        />, document.body
      )}
      {E.printOpen && E.lastSaved && createPortal(
        <BarcodePrint
          product={{ id: E.lastSaved.productId, name: E.lastSaved.productName, photoUrl: E.lastSaved.photoUrl }}
          items={E.lastSaved.items}
          onClose={() => E.setPrintOpen(false)}
        />, document.body
      )}
    </>
  );
  const footer = ready ? (<div className="nx-foot">{!mayWrite("setqty-save") && <div className="nx-t-fn nx-yellow" style={{ paddingBottom: 6 }}>{NOT_TESTED}</div>}
    <Button busy={busy} disabled={!pendingChanges.length || !mayWrite("setqty-save")} onClick={() => { if (!mayWrite("setqty-save")) return; E.commit(); }} data-act="commit">
      {pendingChanges.length ? `${intent.label}, ${plural(pendingChanges.length, "size")}` : "Enter a New Count"}
    </Button></div>
  ) : null;
  return { body, footer };
}

function useAdjustPart() {
  const E = useAdjust();
  useEngineToast(E?.toast, 2600);
  if (!E) return { body: <Waiting adjust />, footer: null };
  const { product, loc, size, registry, curQty, deltaN, busy } = E;
  const locs = activeLocations(registry).map((l) => ({ value: l.id, label: labelFor(l.id, registry) }));
  const sizes = (product && Array.isArray(product.sizes) ? product.sizes : []).map((s) => ({ value: s, label: formatSize(s) }));
  const after = curQty != null && deltaN != null && deltaN !== 0 ? curQty + deltaN : null;
  const preview = after == null ? null : `${curQty} ${deltaN > 0 ? "+" : "−"} ${Math.abs(deltaN)} → ${after} on hand`;
  const body = (
    <>
      <Group><PickerRow label="Location" value={loc || null} onChange={(v) => E.setLoc(v || "")} options={locs} placeholder="Choose" /></Group>
      <ProductPart E={E} onPick={(p) => { E.setProductId(p.id); E.setSize(""); E.setQ(""); }} onChange={() => { E.setProductId(""); E.setSize(""); E.setQ(""); }} />
      <Group footer="Recorded as a signed adjustment movement with your reason.">
        <PickerRow label="Size" value={size || null} onChange={(v) => E.setSize(v || "")} options={sizes} placeholder="Choose" disabled={!product} />
        {curQty != null && <Row title={`On hand at ${labelFor(loc, registry)}, size ${size}`} value={<span className={curQty < 0 ? "nx-red" : "nx-green"}>{curQty}</span>} />}
        <NumberField label="Adjustment (+ or −)" value={asNumber(E.delta)} onChange={(v) => E.setDelta(asText(v))} min={-1e9} stepper={false} placeholder="-2 or 3" data-act="delta"
          hint={preview || "Minus takes away, plus adds."} error={after != null && after < 0 ? `${preview}. Can't go below 0` : null} />
        <Field label="Reason" value={E.reason} onChange={E.setReason} placeholder="Miscount, damaged, found" data-act="reason" />
      </Group>
    </>
  );
  const footer = <div className="nx-foot">{!mayWrite("adjust-apply") && <div className="nx-t-fn nx-yellow" style={{ paddingBottom: 6 }}>{NOT_TESTED}</div>}<Button busy={busy} disabled={!mayWrite("adjust-apply")} onClick={() => { if (!mayWrite("adjust-apply")) return; E.submit(); }} data-act="adjust">Apply Adjustment</Button></div>;
  return { body, footer };
}

export function StockSetQty() {
  const app = useRoot(), who = stockWho(app), raw = useStockMode(), mode = who.isAdmin ? raw : "setqty";
  // Both read only what the host hands over (null when that engine is not running), so both may always be asked.
  const sq = useSetQtyPart(), adj = useAdjustPart();
  const under = who.isAdmin ? <Segmented label="Tool" options={[["setqty", "Set Qty"], ["adjust", "Adjust"]]} value={mode} onChange={setStockMode} /> : null;
  if (!app) return <Page title="Set Quantity"><SkeletonRows n={4} /></Page>;
  if (!who.canStock && !who.isAdmin) {
    return <Page title="Set Quantity"><State icon="warning" title="Needs a Stock Role" text="Setting on-hand quantity needs a stock role (warehouse or admin)." /></Page>;
  }
  const { body, footer } = mode === "adjust" ? adj : sq;
  return <Page title="Set Quantity" under={under} footer={footer}><CurrentAppRow screen="stock.setqty" may={(mode === "adjust" ? ["adjust-apply"] : ["setqty-save", "print-barcodes"]).map(mayWrite)} />{body}</Page>;
}
