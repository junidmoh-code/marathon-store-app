// ─── STILL SAVING (P20-add, products.add.saving) ─────────────────────────────
// Today's "NEW PRODUCTS" list on the Admin products screen (SavingProductsList.jsx)
// and the photo queue's count (PhotoQueuePill.jsx), as one grouped list.
// What each product says is the lifted row engine's (SavingProductsList.engine.jsx:
// useSavingRowEngine, warningText); the list is the outbox on this device
// (useSavingProducts, no read); the buttons call what AdminView passes today:
// onFixDraft and onDraftReceived (engine/admin.jsx, run by hosts/P19-catalogue.jsx),
// and outbox.retryNow / outbox.dismiss.
//
// "Needs a person" (SaveIssuesList.jsx, C347): its productSaveIssues read sits in an
// effect of the old component that the lifter cannot move, and nothing exports it.
// So useSaveIssues below is an EXACT COPY of those lines (the lead's rule: a copy with
// a text test). P20-add-saving.test.jsx reads the old file and fails if the two differ.
// It runs only while the Products tab is in front, as the old one ran only while the
// Admin screen was open; the old one's "Open" button is not drawn, because AdminView
// gives it no onOpen today (App.jsx: <SaveIssuesList />), so nobody sees it.
import React, { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { useSavingProducts, outbox } from "../../createProduct/outboxBrowser";
import { QUEUED, CREATED, DONE, photosPending } from "../../createProduct/outboxCore";
import { useSavingRowEngine } from "../../createProduct/SavingProductsList.engine.jsx";
import { photoQueueLabel } from "../../createProduct/PhotoQueuePill.jsx";
import { FindBoxPanel, UploadBoxPanel, hasBoxTools, boxKindOf } from "./P19-catalogue-box.jsx";
import { Group, Page, Row, State } from "../kit";
import { useNav, useScreen } from "../nav";
import { SCREENS } from "../registry";
import { useAdmin } from "../hosts/P19-catalogue.jsx";
import { issueText } from "../../createProduct/SaveIssuesList.jsx";
import { writeSwitch } from "../writes";

/** Jobs that write, each off until its same-writes test (writes/P20-add-distribute.mjs) AND review have passed:
 *  "saving.trynow" (sends the product), "print.open" (the follow-up: Share Out or the print step, which reserves
 *  barcodes as it opens). Find Box and Upload Box carry their own gates (P19-catalogue-box.jsx: box.find, box.upload…).
 *  The one switch, src/next/writes.js. A job goes in PASSED only with both named in the commit. */
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
const NOT_TESTED = "Not tested yet";
const tryNow = (key) => { if (!mayWrite("saving.trynow")) return; outbox.retryNow(key); };

/* ---- EXACT COPY of SaveIssuesList.jsx (REFRESH_MS, and the first lines of SaveIssuesList) ---- */
const REFRESH_MS = 10 * 60 * 1000;
export function useSaveIssues() {
  const [issues, setIssues] = useState([]);
  useEffect(() => {
    let alive = true, call = null;
    const load = async () => {
      try {
        if (!call) call = httpsCallable(functions, "productSaveIssues", { timeout: 20000 });
        const res = await call({});
        if (alive) setIssues(Array.isArray(res?.data?.issues) ? res.data.issues : []);
      } catch { /* not deployed yet, no signal, no permission: show nothing, try again later */ }
    };
    load();
    const t = setInterval(() => { if (typeof document === "undefined" || !document.hidden) load(); }, REFRESH_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return issues;
}
/* ---- end of the copy ---- */

const hhmm = (ms) => { try { return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };

/** Saved products whose background steps are overdue: today's NEEDS A PERSON block. */
export function SaveIssues() {
  const issues = useSaveIssues();
  if (!issues.length) return null;
  return (
    <Group header={`Needs a Person · ${issues.length}`}>
      {issues.map((x) => (
        <Row key={x.productId} data-save-issue={x.productId} title={<span className="nx-clip">{x.name}</span>}
          sub={<>{x.sku ? `SKU ${x.sku} · ` : ""}saved {hhmm(x.savedAt)}<br /><span className="nx-yellow">Saved, but {issueText(x.missing)}.</span></>} />
      ))}
    </Group>
  );
}

// The same callable the old list gives FindBox and UploadBox (SavingProductsList.jsx: boxApi). It is not exported there.
const boxApi = { boxFind: async (data) => (await httpsCallable(functions, "boxFind", { timeout: 30_000 })(data)).data };

/** The tone of today's status capsule, as a word colour. */
function tone(d, rejected) {
  if (rejected) return "nx-red";
  if (d.status === QUEUED && !d.onDisk) return "nx-yellow";
  if (d.status === DONE) return "nx-green";
  return "nx-l2";
}

function unsavedText(d) {
  return d.status === QUEUED ? "This phone could not keep a copy. Keep the app open until it says Saved."
    : d.status === CREATED ? "This phone could not keep a copy. Keep the app open until the photo has gone."
      : "This phone could not keep a copy. Tap Fix before closing the app, or what was typed is lost.";
}

function receivedText(res) {
  return res.recvLoc === "central" ? "Distribute / print labels" : res.printedBarcode ? "Received" : "Print labels";
}

export function SavingItem({ d, onFix, onReceived }) {
  const { res, warnings, rejected, waiting, status } = useSavingRowEngine({ d, onFix, onReceived });
  const form = d.payload && d.payload.form;
  const box = !!(d.payload && d.payload.productId && form && hasBoxTools({ categoryKey: form.categoryKey, category: form.category, name: d.name }));
  const kind = box ? boxKindOf({ categoryKey: form.categoryKey, category: form.category, name: d.name }) : null;
  const done = res && (d.status === CREATED || d.status === DONE);
  // The follow-up opens Share Out or the print step, and the print step reserves barcodes as it opens: gated.
  const received = (x) => { if (!mayWrite("print.open")) return; onReceived(x); };
  return (
    <>
    <Group>
      <Row data-saving-product={d.status} title={<span className="nx-clip">{d.name}</span>}
        sub={res ? `SKU ${res.sku}${res.received && res.received.length ? ` · received ${res.received.map((r) => `${r.size}×${r.added}`).join(", ")}` : ""}` : undefined}
        right={<span className={`nx-t-fn ${tone(d, rejected)}`} data-testid="status">{status[0]}</span>} />
      {d.unsaved && d.status !== DONE && <Row title={<span className="nx-yellow nx-t-sub">{unsavedText(d)}</span>} />}
      {waiting && <Row title={<span className="nx-l2 nx-t-sub">No connection to the server yet. It keeps trying by itself. Nothing is lost.</span>} />}
      {waiting && <Row button data-act="try-now" title="Try Now" sub={mayWrite("saving.trynow") ? undefined : NOT_TESTED} disabled={!mayWrite("saving.trynow")} onClick={() => tryNow(d.key)} />}
      {rejected && <Row red title={<span className="nx-t-sub">{d.error && d.error.featureMissing ? "The quick save is not available right now. Open it in the form and save again. Everything you entered is kept." : (d.error && d.error.message) || "The server refused this product."}</span>} />}
      {rejected && <Row button data-act="fix" title="Open in the Form" sub="Everything is kept" onClick={() => onFix(d.key)} />}
      {d.status === CREATED && d.followError && <Row title={<span className="nx-yellow nx-t-sub">The product is saved. Its photo is still being sent. It keeps trying by itself.</span>} />}
      {warnings.map((w, i) => <Row key={`w${i}`} red title={<span className="nx-t-sub">{w}</span>} />)}
      {(d.notes || []).map((n, i) => <Row key={`n${i}`} title={<span className="nx-l2 nx-t-sub">{n}</span>} />)}
      {done && res.received && res.received.length > 0 && <Row button data-act="received" title={receivedText(res)} sub={mayWrite("print.open") ? undefined : NOT_TESTED} disabled={!mayWrite("print.open")} onClick={() => received(d)} />}
      {done && d.status === DONE && <Row button data-act="dismiss" title={warnings.length ? "Understood" : "Hide"} onClick={() => outbox.dismiss(d.key)} />}
    </Group>
    {done && box && <>
      <FindBoxPanel r={{ pid: d.payload.productId, name: d.name }} kind={kind} api={boxApi} />
      <Group><UploadBoxPanel pid={d.payload.productId} kind={kind} api={boxApi} /></Group>
    </>}
    </>
  );
}

export function SavingScreen() {
  const drafts = useSavingProducts();
  const A = useAdmin(), nav = useNav(), scr = useScreen();
  const n = photosPending(drafts), photos = photoQueueLabel(n);
  const photoWaiting = drafts.some((d) => d.error && d.error.retrying);

  // The add flow's follow-ups, opened from here as today they open over the list:
  // stock at Central (not a sneaker or clothing item) goes on to Share Out.
  const distrib = A?.distribProduct || null, pushed = useRef(null);
  useEffect(() => {
    if (!distrib || !scr.top || !SCREENS["products.distribute"] || pushed.current === distrib) return;
    pushed.current = distrib;   // once per product handed over, never again on the way back
    nav.push("products.distribute", { productId: distrib.id, from: "add", title: "Still Saving" });
  }, [distrib, scr.top]);   // eslint-disable-line react-hooks/exhaustive-deps

  // A refused product goes back into the form (AdminView's fixDraft, its own question included).
  const onFix = (key) => {
    if (!A) return;
    A.onFixDraft(key);
    const list = nav.stacks[nav.tab] || [];
    if (list[list.length - 2]?.key === "products.add") nav.pop();
    else if (SCREENS["products.add"]) nav.push("products.add");
  };
  const onReceived = (d) => { if (A) A.onDraftReceived(d); };

  return (
    <Page title="Still Saving">
      {photos && <Group footer="Photos follow from this phone, one at a time. They keep trying by themselves.">
        <Row icon="photos" title={photos} sub={photoWaiting ? "Waiting for signal" : undefined} data-testid="photo-queue" />
      </Group>}
      {!drafts.length ? <State icon="check" title="Nothing Saving" text="New products appear here until the server has them." />
        : <>
          <div className="nx-group__h nx-t-fn" style={{ paddingInline: "calc(var(--m-side) + 16px)" }}>New Products</div>
          {drafts.map((d) => <SavingItem key={d.key} d={d} onFix={onFix} onReceived={onReceived} />)}
        </>}
      {nav.tab === "products" && <SaveIssues />}
    </Page>
  );
}
