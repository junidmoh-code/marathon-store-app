// ─── P05-layby: Layby (Receiving, Exceptions, the parcel scanner), Marathon Pulls, Concrete Requests ───
// Drawing only. What is read, matched and written is the old code, run by the hosts in
// src/next/hosts/P05-layby.jsx (the lifted LaybyTab and Hub3PullView engines).
import React, { useCallback, useEffect, useRef } from "react";
import QrScanner from "../../components/layby/QrScanner";
import { ageLabel, isLaybyException, normalizeInvoiceNo } from "../../components/layby/contract";
import { DEST_LABEL, sendLines, stepChoice } from "../../components/stock/hub3PullCore";
import { HUB3_INTRO } from "../../components/stock/Hub3PullTab.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { useHub } from "../engine";
import { writeSwitch } from "../writes";
import { Button, Cover, Warn, Group, Icon, Page, Row, Segmented, Sheet, SkeletonRows, State, Stepper, ToastView } from "../kit";
import { useNav, useScreen } from "../nav";
import { CurrentAppRow } from "../parts";
import { useConcrete, useLayby, usePulls } from "../hosts/P05-layby.jsx";
import { HubLists } from "./hub";
import { useHubGate } from "./hubgate";
import { ProductPic, useGrow } from "./shared";

// A button that writes stays off, with "Not tested yet" beside it, until its same-writes test AND its review have passed
// (src/next/writes.js, the one switch). Jobs: receive (row, typed, Enter), scan (receive through the camera), hub3Send, pineSend.
const PASSED = {   // job: true only with a named passed same-writes test and review
  hub3Send: true,   // marathon: send to the hub that asked; Hub 2's asks, reject a size, then send; -t: fewer for Hub 2, then send; -t: Hub 2's ask rejected in full. Run 51461979195 ef850cbc (batch 3, provisional). Review: S145B review-keys.md PASS
  receive: true,    // layby: receive from its row; by typed invoice number; typing with Enter; a typed number not expected writes nothing; -t: a parcel received before writes nothing. Run 51461979195 ef850cbc (batch 3, provisional). Review: S145B review-keys.md PASS
  scan: true,       // -t: layby: receive a parcel with the scanner. Run 51461979195 ef850cbc (batch 3, provisional). Review: S145B review-keys.md PASS
};
const mayWrite = writeSwitch(PASSED);
const NOT_YET = "Not tested yet. This button is switched off here until it is tested; use the current app for now.";
const LAYBY_AT = "Layby parcels are kept at the hubs that store them.";
// "Type the Number" on the scanner: Layby Receiving opens with its invoice field focused. Nothing is received by it.
const typeNext = { now: false };
const items = (n) => (typeof n === "number" ? `${n} item${n === 1 ? "" : "s"}` : "—");

// ── Layby ──────────────────────────────────────────────────────────────────────
export function Layby() {
  const H = useHub(), E = useLayby(), gate = useHubGate("layby", "Layby", LAYBY_AT, { photo: 0 });
  if (gate) return gate;
  if (!E) return <Page title="Layby"><SkeletonRows n={5} photo={0} /></Page>;
  return <LaybyList H={H} E={E} />;
}
function LaybyList({ H, E }) {
  const nav = useNav(), scr = useScreen();
  const seg = <Segmented label="Which parcels" value={E.sub} onChange={E.setSub} options={[["receiving", "Receiving", E.receiving.length || null], ["exceptions", "Exceptions", E.exceptions.length || null]]} />;
  const scan = () => { if (!mayWrite("scan")) return; E.setFlash(null); E.setScanning(true); nav.push("orders.layby.scan"); };
  const field = useRef(null);
  useEffect(() => { if (scr.active && typeNext.now && E.sub === "receiving" && field.current) { typeNext.now = false; field.current.focus(); } }, [scr.active, E.sub]);
  const [n, end] = useGrow(E.receiving.length, E.sub); const off = !mayWrite("receive"), noScan = !mayWrite("scan"); const typed = () => { if (!mayWrite("receive")) return; E.onManual(); };
  return (
    <>
      <Page title="Layby" stick={62} under={seg}>
        <HubLists here="layby" />
        <CurrentAppRow screen="orders.layby" may={["receive", "scan"].map(mayWrite)} />
        {/* Each segment is drawn anew (key), so nothing of one is moved into the other. */}
        <div key={E.sub}>{E.sub === "receiving" ? <>
          <Group footer={off ? <Warn text={NOT_YET} /> : "Scan the code on the parcel label, or type its invoice number."}>
            <Row icon="scan" title="Scan Layby" sub={noScan ? "Not tested yet" : null} button chevron disabled={noScan} onClick={scan} data-act="scan" />
          </Group>
          <div className="nx-form" style={{ margin: "0 var(--m-side) 22px", maxWidth: 680 }}>
            <div className="nx-field">
              <input ref={field} aria-label="Invoice number" placeholder="Invoice number, e.g. L-00045" value={E.manual} autoCapitalize="characters" autoComplete="off" enterKeyHint="go"
                onChange={(e) => E.setManual(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") typed(); }} data-testid="layby-manual" />
              <button type="button" className="nx-cap nx-cap--tint" data-act="receive-typed" disabled={!E.manual.trim() || E.busy || off} onClick={typed}>Receive</button>
            </div>
          </div>
          {E.receiving.length === 0 ? <State icon="parcel" title="No Parcels Waiting" text="No parcels awaiting receipt at this hub." />
            : <div data-testid="layby-receiving">{E.receiving.slice(0, n).map((l) => <Receiving key={l.key} l={l} H={H} E={E} off={off} />)}{end}</div>}
        </> : E.exceptions.length === 0 ? <State icon="check" title="No Exceptions" text="Every dispatched parcel is accounted for." />
          : <>
            <p className="nx-t-fn nx-red" style={{ margin: "4px var(--m-side) 6px" }}>Dispatched but never scanned in past the deadline. Find {E.exceptions.length > 1 ? "these" : "this"} today.</p>
            <div data-testid="layby-exceptions">{E.exceptions.map((l) => <Exception key={l.key} l={l} H={H} />)}</div>
          </>}</div>
      </Page>
      {scr.active && <ToastView t={E.flash ? { bad: !E.flash.ok, text: E.flash.text } : null} onClose={() => E.setFlash(null)} />}
    </>
  );
}
function Receiving({ l, H, E, off }) {
  const late = isLaybyException(l, H.nowTick);
  return (
    <div className="nx-item" style={{ "--nx-ph": "0px", minHeight: 64 }} data-layby={l.key} data-glide={l.key}>
      <span className="nx-row__t">
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}><b className="nx-t-h nx-num">{l.invoiceNo || "—"}</b>{late && <span className="nx-t-c1 nx-red" style={{ fontWeight: 700 }}>OVERDUE</span>}</span>
        <span className="nx-t-fn nx-l2 nx-clip2">{l.customerName || "—"} · {items(l.itemCount)} · from {labelFor(l.originStore)}</span>
      </span>
      <button type="button" className="nx-cap" data-act="receive" aria-label={`Receive ${l.invoiceNo || "parcel"}`} disabled={E.busy || off}
        onClick={() => mayWrite("receive") && E.tryReceive({ laybyId: l.laybyId || l.key, invoiceNo: normalizeInvoiceNo(l.invoiceNo) })}>Receive</button>
    </div>
  );
}
function Exception({ l, H }) {
  const sent = ageLabel(l.createdAt, H.nowTick);
  const facts = [["From Store", labelFor(l.originStore)], ["Created By", l.createdBy || "—"], ["Customer", l.customerName || "—"], ["Dispatched", sent ? `${sent} ago` : "—"]];
  return (
    <div className="nx-item" style={{ "--nx-ph": "0px", alignItems: "flex-start" }} data-layby={l.key}>
      <span className="nx-row__t" style={{ gap: 6 }}>
        <span style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10 }}><b className="nx-t-h nx-num">{l.invoiceNo || "—"}</b><span className="nx-t-fn nx-red" style={{ fontWeight: 600 }}>overdue {ageLabel(l.scanDeadline, H.nowTick)}</span></span>
        <span style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: "4px 16px" }}>
          {facts.map(([k, v]) => <span key={k} style={{ display: "grid", minWidth: 0 }}><span className="nx-t-c1 nx-l2">{k}</span><span className="nx-t-fn nx-clip">{v}</span></span>)}
        </span>
      </span>
    </div>
  );
}

// ── Scan a Parcel: the old camera reader, over the whole screen ───────────────
export function LaybyScan() {
  const E = useLayby(), nav = useNav(), scr = useScreen(), gate = useHubGate("layby", "Scan a Parcel", LAYBY_AT, { photo: 0, large: false });
  // Opened from the search too: the camera is only there where the Receive buttons would be on.
  const may = !gate && mayWrite("scan");
  const done = useRef(null);
  done.current = (raw) => { if (!mayWrite("scan")) return; E?.onScan(raw); if (scr.top) nav.pop(); };
  // The reader restarts when onScan changes, so it is given one that never does.
  const onScan = useCallback((raw) => done.current(raw), []);
  const close = () => { E?.setScanning(false); if (scr.top) nav.pop(); };
  // Back to Layby Receiving with the invoice field focused: only moves and focuses, writes nothing.
  const typeIt = () => {
    typeNext.now = true; E?.setScanning(false); E?.setSub("receiving"); if (!scr.top) return;
    const st = nav.stacks?.[nav.tab] || []; if (st[st.length - 2]?.key === "orders.layby") nav.pop(); else nav.replace("orders.layby");
  };
  if (gate) return gate;
  return (
    <>
      <Page title="Scan a Parcel" large={false}>{!mayWrite("scan") ? <><State icon="warning" title="Not Tested Yet" text={NOT_YET} /><CurrentAppRow screen="orders.layby" may={[mayWrite("scan")]} /></> : <State icon="scan" title="Scan a Parcel" text="Point the camera at the QR code on the parcel label." />}</Page>
      <Cover open={may && !!E && scr.top} onClose={close} title="Scan a Parcel">{may && E && <div data-testid="layby-scanner" style={{ position: "relative", minHeight: "100%" }}>
        {/* The old reader draws its own title and Close over the whole screen: the Cover's header is hidden under it (one title, one Close).
            The old reader's Close is given a 44px reach. */}
        <style>{".nx-cover:has([data-testid=layby-scanner]) > .nx-nav{visibility:hidden}[data-testid=layby-scanner] button{min-width:44px;min-height:44px}"}</style>
        <QrScanner onScan={onScan} onClose={close} />
        <div style={{ position: "fixed", left: 0, right: 0, bottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)", zIndex: 1001, display: "flex", justifyContent: "center", pointerEvents: "none" }}>
          <Button kind="tint" data-act="type-number" style={{ pointerEvents: "auto", width: "auto", minWidth: 200 }} onClick={typeIt}>Type the Number</Button>
        </div></div>}</Cover>
    </>
  );
}

// ── Marathon Pulls (Hub 3) and Concrete Requests (Hub 1, Hub 2): one list ─────
export function Pulls() {
  const H = useHub(), E = usePulls();
  return <PullList H={H} E={E} tab="marathon" title="Marathon Pulls" intro={HUB3_INTRO} only="Marathon Pulls are answered at Hub 3." testId="hub3-pull" sendKey="hub3Send" />;
}
export function Concrete() {
  const H = useHub(), E = useConcrete();
  return <PullList H={H} E={E} tab="concrete" title="Concrete Requests" intro="Older designer shoes that have not sold here. Send them to Hub 3 for Pine, keep what is not listed." only="Concrete requests are answered at Hub 1 and Hub 2." testId="pine-designer" sendKey="pineSend" />;
}
function PullList({ H, E, tab, title, intro, only: where, testId, sendKey }) {
  const gate = useHubGate(tab, title, where, { photo: 56 });
  const [n, end] = useGrow(E?.cards?.length || 0, E?.sub);
  if (gate) return gate;
  if (!E) return <Page title={title}><SkeletonRows n={5} photo={56} /></Page>;
  const segs = E.subTabs ? <Segmented label="Asked by" value={E.sub} onChange={E.setTapped} options={E.subTabs.map((d) => [d, DEST_LABEL[d], E.counts[d]])} /> : null;
  return (
    <>
      <Page title={title} stick={segs ? 62 : 0} under={segs} data-testid={testId}>
        <HubLists here={tab} />
        {tab === "marathon" ? <CurrentAppRow screen="orders.pulls" may={[mayWrite(sendKey)]} /> : <CurrentAppRow screen="orders.concrete" may={[mayWrite(sendKey)]} />}
        <p className="nx-t-fn nx-l2" style={{ margin: "0 var(--m-side) 10px" }}>{intro}</p>
        <Group>{E.notes.map((x, i) => <Row key={`${i}${x.text}`} data-glide={`${x.tone}:${x.text}`} title={<span className={x.tone === "err" ? "nx-red" : "nx-green"} style={{ whiteSpace: "normal" }}>{x.text}</span>} right={<Icon name="close" size={14} className="nx-l3" />} aria-label={`Dismiss: ${x.text}`} onClick={() => E.setNotes((all) => all.filter((_, j) => j !== i))} />)}</Group>
        {!E.settled ? <SkeletonRows n={5} photo={56} /> : E.error ? <State icon="warning" title="This List Did Not Load" text="Check the connection. It comes back by itself." />
          : !E.cards.length ? <State icon="check" title="Nothing Asked" text={<span className="nx-num">{E.sub ? `Nothing asked of ${E.fromLabel} for ${DEST_LABEL[E.sub]} right now.` : `Nothing asked of ${E.fromLabel} right now.`}</span>} />
          : <div data-testid={`${testId}-list`}>{E.cards.slice(0, n).map((c) => (
            <div key={c.key} className="nx-item" style={{ "--nx-ph": "56px", minHeight: 72 }} data-card={c.key} data-glide={c.key}>
              <button type="button" className="nx-item__tap" aria-label={`${E.nameOf(c.productId)} to ${DEST_LABEL[c.dest]}`} data-act="open-card" onClick={() => E.open(c)} />
              <ProductPic product={H.whProductsById?.[c.productId]} size={56} />
              <span className="nx-row__t">
                <span className="nx-clip2" style={{ fontWeight: 600 }}>{E.nameOf(c.productId)}</span>
                <span className="nx-t-fn nx-l2"><span className="nx-amber" style={{ fontWeight: 600 }}>To {DEST_LABEL[c.dest]}</span>{"  "}{c.lines.map((l) => `${l.size || "One size"} × ${l.qty}`).join(",  ")}</span>
              </span>
              <Icon name="chevron" size={15} className="nx-row__c" />
            </div>))}{end}</div>}
      </Page>
      <SendSheet H={H} E={E} sendKey={sendKey} />
    </>
  );
}

/** One product: each size sent in full, fewer, or rejected, then one Send. As today, nothing is sent before it. */
function SendSheet({ H, E, sendKey }) {
  const c = E.openCard; const total = c ? sendLines(c, E.choice).reduce((t, x) => t + x.send, 0) : 0; const to = c ? DEST_LABEL[c.dest] : "";
  return (
    <Sheet open={!!c} onClose={E.close} detent="content" title={c ? <span className="nx-clip2" style={{ whiteSpace: "normal" }}>{E.nameOf(c.productId)}</span> : " "} label="Send"
      lead={c ? <ProductPic product={H.whProductsById?.[c.productId]} size={44} /> : null}
      footer={c && <>{!mayWrite(sendKey) && <p className="nx-t-fn nx-yellow" style={{ margin: "0 0 8px" }}>{NOT_YET}</p>}<Button kind={total > 0 ? "fill" : "red"} data-act="send" disabled={!mayWrite(sendKey)} onClick={() => { if (!mayWrite(sendKey)) return; E.send(c); }}>{total > 0 ? `Send ${total} to ${to}` : "Reject All"}</Button></>}>
      {c && <>
        <p className="nx-t-sub nx-amber" style={{ margin: "0 0 8px", fontWeight: 600 }}>Send to {to}</p>
        <Group>{c.lines.map((l) => {
          const v = Number.isFinite(E.choice[l.requestId]) ? E.choice[l.requestId] : l.qty, has = E.has(c.productId, l.size), rejected = v === 0, top = Math.min(l.qty, has);
          return (
            <div key={l.requestId} className="nx-row nx-row--2" data-line={l.requestId} style={{ flexDirection: "column", alignItems: "stretch", gap: 8, padding: "10px 16px" }}>
              {/* .nx-row is flex !important: the facts are one line of their own, the stepper, number and Reject the line below (fits 248px at 320). */}
              <span style={{ display: "flex", alignItems: "baseline", gap: "2px 10px", flexWrap: "wrap", width: "100%" }}>
                <b className="nx-t-h" style={{ whiteSpace: "nowrap" }}>{l.size || "One size"}</b><span className="nx-t-fn nx-l2" style={{ whiteSpace: "nowrap" }}>asked {l.qty}</span>
                <span className={`nx-t-fn ${has < v ? "nx-yellow" : "nx-l2"}`} style={{ marginLeft: "auto", whiteSpace: "nowrap" }}>{E.countLabel}: {has}</span>
              </span>
              <span style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                <Stepper label={`size ${l.size || "one size"}`} minusOff={v <= 0} plusOff={v >= top}
                  onMinus={() => E.setChoice((x) => stepChoice(x, l, -1))} onPlus={() => E.setChoice((x) => stepChoice(x, l, +1, has))} />
                <b className={`nx-num nx-t-h ${rejected ? "nx-red" : "nx-green"}`} style={{ width: 56, height: 22, lineHeight: "22px", textAlign: "center", flex: "none" }} aria-live="polite">{rejected ? "Reject" : v}</b>
                <button type="button" className={`nx-cap ${rejected ? "nx-cap--grey" : "nx-cap--tint"}`} style={{ minWidth: 80, marginLeft: "auto" }} data-act={rejected ? "undo" : "reject-size"}
                  onClick={() => E.setChoice((x) => ({ ...x, [l.requestId]: rejected ? Math.max(0, Math.min(l.qty, has)) : 0 }))}>{rejected ? "Undo" : "Reject"}</button>
              </span>
            </div>
          );
        })}</Group>
      </>}
    </Sheet>
  );
}
export { LaybyItems } from "./P05-layby-items";
