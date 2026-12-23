// ─── STILL SAVING (S145-REDESIGN, P20-add) ────────────────────────────────────
// Today's "NEW PRODUCTS" list (createProduct/SavingProductsList.jsx): every
// product the Add Product form has handed to the outbox, until it has landed.
// Same rows, same words, same buttons; each row's logic is the lifted
// useSavingRowEngine, the list is the same useSavingProducts() store, and the
// buttons call the same outbox and the same AdminView handlers.
//
// NOT HERE YET, told to the lead:
// - "Needs a person" (SaveIssuesList, C347): its productSaveIssues read sits in
//   an effect the lifter cannot move, so it cannot be redrawn without a lift
//   of its own.
// - Find Box / Upload Box on a just-added shoe: FindBox.jsx is P19's lift.
// - Print labels after receiving (BarcodePrint) is P18's; the moment the old
//   screen opens it is shown below with a way on.
import React, { useEffect } from "react";
import { useSavingProducts, outbox } from "../../createProduct/outboxBrowser";
import { CREATED, DONE, QUEUED } from "../../createProduct/outboxCore";
import { useSavingRowEngine } from "../../createProduct/SavingProductsList.engine.jsx";
import { useRoot } from "../engine";
import { useAdmin as useAddEngine } from "../hosts/P19-catalogue.jsx";   // the one AdminView engine, P19's host
import { Group, NavRow, Page, Row, State, cx } from "../kit";
import { useNav, useScreen } from "../nav";
import { Note, NotTested, PrintStep, WRITES_TESTED, useDistributeWhenAsked } from "./P20-add-parts.jsx";

export function SavingScreen() {
  const H = useAddEngine(), app = useRoot(), nav = useNav(), scr = useScreen();
  const drafts = useSavingProducts();
  useDistributeWhenAsked(H);
  // "Open in the form" puts the refused product back in the form (fixDraft): go to it.
  const formOpen = !!H?.showAdd;
  useEffect(() => { if (formOpen && scr.top) nav.push("products.add"); }, [formOpen]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Page title="Still Saving">
      <PrintStep H={H} app={app} />
      {drafts.map((d) => <SavingRow key={d.key} d={d} onFix={H ? H.onFixDraft : () => {}} onReceived={H ? H.onDraftReceived : () => {}} />)}
      {!drafts.length && <State icon="check" title="Nothing on its way" text="Every product added has reached the server." />}
      <Group><NavRow to="products.add" icon="plus" /></Group>
    </Page>
  );
}

function SavingRow({ d, onFix, onReceived }) {
  const { res, warnings, rejected, waiting, status } = useSavingRowEngine({ d, onFix, onReceived });
  const done = res && (d.status === CREATED || d.status === DONE);
  const received = done && res.received && res.received.length > 0;
  return (
    <section className="nx-group" data-saving-product={d.status}>
      <div className="nx-group__b">
        <Row title={<span className="nx-clip">{d.name}</span>} sub={res ? `SKU ${res.sku}${res.received && res.received.length ? ` · received ${res.received.map((r) => `${r.size}×${r.added}`).join(", ")}` : ""}` : null}
          value={<span className={cx(rejected ? "nx-red" : d.status === DONE ? "nx-green" : "nx-l2")}>{status[0]}</span>} />
        {/* Try Now sends the product to the server again: a write, off until tested. */}
        {waiting && <Row button title="Try Now" value={WRITES_TESTED ? null : <NotTested />} disabled={!WRITES_TESTED} data-act="retry" onClick={() => outbox.retryNow(d.key)} />}
        {rejected && <Row button red title="Open in the Form — Everything Is Kept" data-act="fix" onClick={() => onFix(d.key)} />}
        {received && <Row button title={res.recvLoc === "central" ? "Distribute / Print Labels" : res.printedBarcode ? "Received" : "Print Labels"} data-act="received" onClick={() => onReceived(d)} />}
        {d.status === DONE && <Row button title={warnings.length ? "Understood" : "Hide"} data-act="dismiss" onClick={() => outbox.dismiss(d.key)} />}
      </div>
      {d.unsaved && d.status !== DONE && <Note tone="warn">{d.status === QUEUED ? "This phone could not keep a copy. Keep the app open until it says Saved."
        : d.status === CREATED ? "This phone could not keep a copy. Keep the app open until the photo has gone."
        : "This phone could not keep a copy. Tap Fix before closing the app, or what was typed is lost."}</Note>}
      {waiting && <Note>No connection to the server yet. It keeps trying by itself — nothing is lost.</Note>}
      {rejected && <Note tone="bad">{d.error && d.error.featureMissing ? "The quick save is not available right now. Open it in the form and save again — everything you entered is kept." : (d.error && d.error.message) || "The server refused this product."}</Note>}
      {d.status === CREATED && d.followError && <Note tone="warn">The product is saved. Its photo is still being sent — it keeps trying by itself.</Note>}
      {warnings.map((w, i) => <Note key={i} tone="bad">{w}</Note>)}
      {(d.notes || []).map((n, i) => <Note key={`n${i}`}>{n}</Note>)}
    </section>
  );
}
