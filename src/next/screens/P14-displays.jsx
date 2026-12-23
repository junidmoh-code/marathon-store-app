// ─── stock.displays: Display Registration, the wall walk (P14-displays, S145-REDESIGN) ───
// Today: src/components/stock/DisplayRegistrationView.jsx (DisplayRegistrationWall). Every read, write, request and
// print is that file's own code, lifted word for word into DisplayRegistrationView.engine.jsx and run by the host
// (hosts/P14-displays.jsx). This file only draws: the same rows, the same buttons, for the same people.
// The absolute rule stays: the size sheet opens with NOTHING chosen, and the button is off until a person taps a size.
import React, { useEffect, useState } from "react";
import { requestLine } from "../../components/stock/DisplayRegistrationView.jsx";
import { PAGE } from "../../components/stock/DisplayRegistrationView.engine.jsx";
import { rowSizeText, rowTimeline } from "../../components/stock/displayRowCore";
import { labelFor } from "../../components/stock/locations";
import { productIsFootwear } from "../../utils/footwearLine";
import { formatSize } from "../../utils/sizeLabel";
import { useRoot } from "../engine";
import { useWall } from "../hosts/P14-displays.jsx";
import { ActionSheet, Button, DayHeader, Icon, IconButton, Menu, Page, Search, Sheet, SkeletonRows, State, showToast } from "../kit";
import { useNav } from "../nav";
import { SCREENS, openOldApp } from "../registry";
import { ProductPic } from "./shared";
import { NOT_TESTED, mayWrite } from "../packages/P14-displays.js";

const Untested = ({ job }) => (mayWrite(job) ? null : <span className="nx-t-fn nx-l3" data-testid="not-tested">{NOT_TESTED}</span>);

// "11:42" in the shops' own clock, as the old card prints it.
const hhmm = (v) => {
  const t = typeof v === "number" ? v : Date.parse(v || "");
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Johannesburg" }) : "";
};
const sz = (r) => formatSize(rowSizeText(r));
const who = (by) => (String(by).startsWith("system:") ? String(by).slice(7).replace(/_/g, " ") : `account ${String(by).slice(0, 6)}`);
const Note = ({ tone, onClose, children }) => (
  <div className="nx-note" role="status" data-testid="wall-note">
    <Icon name={tone === "err" ? "warning" : "check"} size={20} className={tone === "err" ? "nx-red" : "nx-green"} />
    <div className="nx-t-sub" style={{ flex: 1, minWidth: 0 }}>{children}</div>
    <IconButton icon="close" size={16} label="Dismiss" onClick={onClose} style={{ margin: "-12px -12px -12px 0", color: "var(--m-l2)" }} />
  </div>
);
const caps = { flexWrap: "wrap", rowGap: 12, justifyContent: "flex-end" };

export function DisplayWall() {
  const app = useRoot(), nav = useNav(), E = useWall();
  const [divisions, setDivisions] = useState(false);
  // The old screen's print / save result (its `toast`, bottom of the screen for 3.5 s).
  useEffect(() => { if (E?.toast) showToast({ bad: E.toast.tone === "err", text: E.toast.text }, 3500); }, [E?.toast]);   // eslint-disable-line react-hooks/exhaustive-deps

  const labelsOk = SCREENS["stock.displays.labels"] && app?.access.canOpen("stock.displays.labels");
  const recordsOk = SCREENS["stock.displays.records"] && app?.access.canOpen("stock.displays.records") && app?.stockRole === "admin";
  const trail = <>
    {labelsOk && <IconButton icon="tag" label="Labels" data-act="labels" onClick={() => nav.push("stock.displays.labels")} />}
    {recordsOk && <Menu label="More" items={[{ text: "Display Records", icon: "screen", onClick: () => nav.push("stock.displays.records") }]} />}
  </>;
  // Opening the wall sends this device's unsent register/close taps (the lifted engine's outbox). Until "outboxSend" has
  // passed, the wall is not opened here (its host does not mount): today's app does it.
  if (!mayWrite("outboxSend")) return <Page title="Display Registration" trail={trail}>
    <State icon="open" title="Open in the Current App" text="Opening the wall here would send this phone's unsent display taps, and that is not tested yet."
      action={{ text: "Open in the Current App", onClick: () => openOldApp("stock.displays") }} />
    <p className="nx-t-fn nx-l3" data-testid="not-tested" style={{ textAlign: "center" }}>{NOT_TESTED}</p>
  </Page>;
  if (!E) return <Page title="Display Registration" trail={trail} under={<Search value="" onChange={() => {}} placeholder="Search a shoe or barcode" disabled />}><SkeletonRows n={6} photo={60} /></Page>;

  const q = E.q.trim(), busy = !!E.busy, pending = (pid) => E.pendingKeys.has(`${E.store}::${pid}`);
  const many = E.STORES.length > 1;
  const pickDivision = (key) => { E.setStore(key); E.setStoreMenu(false); E.setActing(null); E.setNote(null); E.setPage(0); };
  const context = <>
    {many ? <button type="button" className="nx-context" data-act="division" onClick={() => setDivisions(true)} aria-label={`Wall: ${E.division.label}. Change wall`}>{E.division.label}<Icon name="down" size={15} /></button>
      : <span className="nx-context" style={{ color: "var(--m-l2)" }}>{E.division.label}</span>}
    {E.pendingN > 0 && <span className="nx-t-fn nx-l2" data-testid="wall-pending" style={{ marginLeft: 8 }}>{E.pendingN} pending</span>}
  </>;

  // ── one shoe already on the record (the main list and the duplicates share it, as today) ──
  const recordRow = (g) => <RecordRow key={`r-${g.productId}`} E={E} g={g} off={busy || pending(g.productId)} />;

  return (
    <>
      <Page title="Display Registration" context={context} trail={trail} stick={56}
        under={<Search value={E.qInput} onChange={E.setQInput} placeholder="Search a shoe or barcode" data-testid="wall-search" />}>
        <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px", margin: 0 }}>What is standing on the wall, and what is not.</p>
        {E.note && <Note tone={E.note.tone} onClose={() => E.setNote(null)}>{E.note.text}</Note>}
        {!E.canRequest && E.ready && <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side) 8px", margin: 0 }}>
          {E.requestable ? `Not on the wall: switch to ${E.division.label} on that device to request for this wall.` : `Display requests are not switched on for ${E.division.label}.`}
        </p>}
        {!E.ready ? <SkeletonRows n={6} photo={60} /> : <>
          {E.requestList.length > 0 && <DayHeader label={`Requested for ${E.division.label}`} count={E.requestList.length} open={E.reqOpen || !!q} onToggle={() => E.setReqOpen((o) => !o)} />}
          {(E.reqOpen || !!q) && E.requestList.map((r) => <RequestRow key={`q-${r.productId}`} E={E} r={r} off={busy || pending(r.productId)} />)}

          {E.onRecord.map(recordRow)}

          {E.shown.map((c) => <MissingRow key={c.productId} E={E} c={c} />)}

          {E.found.length > E.shown.length && <div style={{ padding: "12px var(--m-side)" }}>
            <Button kind="grey" data-act="more" onClick={() => E.setPage((p) => p + 1)}>Show {Math.min(PAGE, E.found.length - E.shown.length)} More</Button>
          </div>}

          {!E.shown.length && !E.onRecord.length && !(q && E.requestList.length) && (E.q   // the raw text, as old line 798: a search of only spaces says "Nothing matches"
            ? <State icon="search" title="No Results" text="Nothing matches that here." />
            : <State icon="check" title="All Registered" text={`Every shoe in the warehouse already has a display record for ${E.division.label}. Search to correct one. This list can only see shoes the warehouse still holds. Search for a shoe whose warehouse stock has run out.`} />)}

          {E.duplicates.length > 0 && <div style={{ marginTop: 22 }}>
            <DayHeader label={`${E.duplicates.length === 1 ? "1 shoe" : `${E.duplicates.length} shoes`} with duplicate records`} count={null} open={E.dupOpen} onToggle={() => E.setDupOpen((o) => !o)} />
          </div>}
          {E.dupOpen && E.duplicates.length > 0 && <p className="nx-t-fn nx-l2" style={{ padding: "0 var(--m-side)", margin: "4px 0" }}>Keep the true size, close the rest.</p>}
          {E.dupOpen && E.duplicates.map((g) => ({ ...g, rows: g.rows.filter((r) => !E.closedIds.has(r.rowId)) })).filter((g) => g.rows.length > 0).map(recordRow)}
        </>}
        {!E.isAdmin && <p className="nx-t-fn nx-l2" style={{ textAlign: "center", padding: "24px var(--m-side)" }}>Registering is admin-only.</p>}
      </Page>
      <ActionSheet open={divisions} onClose={() => setDivisions(false)} title="Which wall?" items={E.DIVISIONS.map((d) => ({ key: d.key, text: d.label, check: E.store === d.key, onClick: () => pickDivision(d.key) }))} />
      <SizeSheet E={E} />
    </>
  );
}

// ── a shoe with no record on this wall: the walk ──
function MissingRow({ E, c }) {
  const busy = !!E.busy, none = E.noneAnywhere(c);
  const meta = c.zeroStock ? "none in the warehouse · no display record here" : none ? "none in any warehouse — nothing to send" : `${c.hubUnits} in the warehouse · no display record here`;
  // COPY of the old button's disabled test (DisplayRegistrationView.jsx line 384, inside its JSX, so lift.mjs cannot move it):
  // every term is an engine value or an exported function (productIsFootwear). Asked of S145L-LIFT in gaps/P14.md.
  const noRequest = busy || !E.canRequest || none || !!c.zeroStock || (!!c.product && !productIsFootwear(c.product));
  return (
    <div className="nx-item nx-order" data-wall-row={c.productId} style={{ "--nx-ph": "60px" }}>
      <ProductPic product={c.product} size={60} />
      <span className="nx-order__t">
        <span className="nx-order__h nx-live"><span className="nx-t-sub nx-clip2" style={{ flex: 1, fontWeight: 600 }}>{c.productName}</span>
          <IconButton icon="printer" size={20} label={`Print label, ${c.productName}`} data-act="print" disabled={busy || !c.product} onClick={() => E.setActing(`print-${c.productId}`)} /></span>
        <span className="nx-t-fn nx-l2">{meta}</span>
        <span className="nx-order__f nx-live" style={caps}>
          <Untested job="request" />
          <button type="button" className="nx-cap nx-cap--grey" data-act="not-on-wall" disabled={noRequest || !mayWrite("request")} aria-busy={E.busy === c.productId || undefined} onClick={() => { if (!mayWrite("request")) return; E.notOnWall(c); }}>Not on the wall</button>
          <button type="button" className="nx-cap" data-act="on-wall" disabled={busy} onClick={() => E.setActing(c.productId)}>On the wall</button>
        </span>
      </span>
    </div>
  );
}

// ── a shoe that has a record here ──
function RecordRow({ E, g, off }) {
  const [hist, setHist] = useState(false);
  const shops = new Set(g.rows.map((r) => r.store));
  const first = g.rows[0];
  const meta = g.rows.length > 1 && shops.size > 1 ? `registered at ${[...new Set(g.rows.map((r) => labelFor(r.store)))].join(" and ")} — close the one that is not there`
    : g.rows.length > 1 ? "more than one record — close the ones that are not there"
    : first.openedVia === "send" ? `on the record · sent${first.bookedHub ? ` from ${labelFor(first.bookedHub)}` : ""} at ${hhmm(first.openedAt)}`
    : "on the record";
  const lines = hist ? rowTimeline(first) : [];
  return (
    <div className="nx-item nx-order" data-wall-record={g.productId} style={{ "--nx-ph": "60px" }}>
      <ProductPic product={g.product} size={60} />
      <span className="nx-order__t">
        <span className="nx-order__h nx-live"><span className="nx-t-sub nx-clip2" style={{ flex: 1, fontWeight: 600 }}>{g.productName}</span>
          <IconButton icon="printer" size={20} label={`Print label, ${g.productName}`} data-act="print" disabled={!!E.busy || !g.product} onClick={() => E.setActing(`print-${g.productId}`)} /></span>
        <span className="nx-t-fn nx-l2" style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", paddingTop: 2 }}>
          {g.rows.map((r) => <span key={r.rowId} className="nx-tag">Size {sz(r)}</span>)}<span>{meta}</span>
        </span>
        <span className="nx-order__f nx-live" style={caps}>
          <button type="button" className="nx-cap nx-cap--grey" data-act="history" aria-expanded={hist} onClick={() => setHist((v) => !v)}>{hist ? "Hide History" : "History"}</button>
          <Untested job="close" />
          <button type="button" className="nx-cap nx-cap--grey" data-act="different-size" disabled={off} onClick={() => E.setActing(`fix-${g.productId}`)}>Different size</button>
          {g.rows.map((r) => <button key={r.rowId} type="button" className="nx-cap nx-cap--grey" data-act="close-row" disabled={off || !mayWrite("close")} onClick={() => { if (!mayWrite("close")) return; E.closeRow(r, "returned"); }}>
            {g.rows.length > 1 ? `Not there — size ${sz(r)}${shops.size > 1 ? ` (${labelFor(r.store)})` : ""}` : "Not on the wall any more"}
          </button>)}
        </span>
        {hist && <span className="nx-live" data-testid="row-history" style={{ display: "grid", gap: 4, padding: "6px 0 4px" }}>
          {lines.length ? lines.map((l, i) => <span key={i} className={`nx-t-fn ${l.what === "closed" ? "nx-l3" : "nx-l2"}`}>
            <span className="nx-num nx-l3">{String(l.at).slice(0, 16).replace("T", " ")}</span>{"  "}{l.text}{l.by ? <span className="nx-l3">{` · by ${who(l.by)}`}</span> : null}
          </span>) : <span className="nx-t-fn nx-l3">No history recorded for this record.</span>}
        </span>}
      </span>
    </div>
  );
}

// ── a display request in flight to this wall, or sent in the last day ──
function RequestRow({ E, r, off }) {
  const p = E.productsById.get(r.productId);
  const tone = r.state === "sent" ? "nx-green" : r.state === "depleted" ? "nx-red" : "nx-l2";
  return (
    <div className="nx-item nx-order" data-wall-request={r.productId} style={{ "--nx-ph": "60px" }}>
      <ProductPic product={p} size={60} />
      <span className="nx-order__t">
        <span className="nx-t-sub nx-clip2" style={{ fontWeight: 600 }}>{p?.name || r.order?.productName || r.productId}</span>
        <span className={`nx-t-fn ${tone}`}>{requestLine(r)}{r.order?.id ? ` · #${r.order.id}` : ""}</span>
        {r.openIds?.length > 1 && <span className="nx-t-fn nx-red">{`${r.openIds.length} open requests for this wall (${r.openIds.map((id) => `#${id}`).join(", ")}) — send one; mark the others Stock Depleted.`}</span>}
        {E.isAdmin && r.state === "requested" && <span className="nx-order__f nx-live" style={caps}>
          {/* The picker for a requested shoe is inside the old JSX (DisplayRegistrationView.jsx 733-734, not guarded, not liftable): it opens today's app (S145-ANSWERS answer 2). */}
          <button type="button" className="nx-cap" data-act="open-old" onClick={() => openOldApp("stock.displays")}>Open in the Current App</button>
        </span>}
      </span>
    </div>
  );
}

// ── the size sheet: what E.acting names, exactly the four pickers of today ──
function SizeSheet({ E }) {
  const a = E.acting;
  const [picked, setPicked] = useState(null);
  let s = null;
  if (typeof a === "string" && a.startsWith("print-")) {
    const pid = a.slice(6);
    const product = E.productsById.get(pid) || E.shown.find((c) => c.productId === pid)?.product;
    if (product) s = { pid, product, title: "Which size is on the wall?", note: "Confirm the size, then the label prints. Nothing is recorded.", job: "print", label: "Print label", pick: () => E.printNow(product) };
  } else if (typeof a === "string" && a.startsWith("fix-")) {
    const pid = a.slice(4);
    const g = E.onRecord.find((x) => x.productId === pid) || E.duplicates.find((x) => x.productId === pid);
    if (g) {
      // COPY of the argument the old picker passes (DisplayRegistrationView.jsx lines 245-246, inside its JSX); the calls
      // themselves are the engine's own onWall and confirmAndPrint. Asked of S145L-LIFT in gaps/P14.md.
      const cand = { productId: g.productId, productName: g.productName, product: g.product, sizes: [] };
      s = { pid, product: g.product, title: "Which size is actually on the wall?", note: `The record says ${g.rows.map(sz).join(", ")}. Picking replaces it. No stock moves.`,
        label: "Register", pick: (x) => E.onWall(cand, x, g.rows[0]), alt: g.product ? (x) => E.confirmAndPrint(cand, x, g.rows[0]) : null };
    }
  } else if (a != null) {
    const c = E.shown.find((x) => x.productId === a);
    if (c) s = { pid: a, product: c.product, title: "Which size is on the wall?", note: "Nothing is chosen for you — pick the size you are looking at. No stock moves.",
      label: "Register", pick: (x) => E.onWall(c, x), alt: c.product ? (x) => E.confirmAndPrint(c, x) : null };
  }
  // Nothing is ever chosen for the person: the pick is forgotten whenever the sheet changes shoe OR its content goes away
  // (the shoe left the list for a moment and came back), not only when E.acting changes.
  const open = `${a}|${!!s}`;
  const [pickedFor, setPickedFor] = useState(open);
  if (pickedFor !== open) { setPickedFor(open); if (picked !== null) setPicked(null); }
  const sizes = s ? E.sizesOf(s.product) : [];
  const busy = !!s && E.busy === s.pid;
  const job = s?.job || "register", ok = mayWrite(job), altOk = mayWrite("register") && mayWrite("print");
  const footer = s && <div style={{ display: "grid", gap: 8 }}>
    {(!ok || (s.alt && !altOk)) && <span className="nx-t-fn nx-l3" data-testid="not-tested" style={{ textAlign: "center" }}>{NOT_TESTED}</span>}
    <Button busy={busy} disabled={!picked || !ok} data-act="confirm" onClick={() => { if (!mayWrite(job)) return; if (picked) s.pick(picked); }}>{picked ? `${s.label} — Size ${formatSize(picked)}` : "Pick a Size"}</Button>
    {s.alt && <Button kind="tint" disabled={!picked || busy || !altOk} data-act="confirm-print" onClick={() => { if (!altOk) return; if (picked) s.alt(picked); }}>Confirm + Print Label</Button>}
  </div>;
  return (
    <Sheet open={!!s} onClose={() => E.setActing(null)} title={s?.title || " "} detent="content" footer={footer} label="Size">
      {s && <>
        <p className="nx-t-sub nx-l2" style={{ margin: "0 0 14px" }}>{s.note}</p>
        {sizes.length ? <div className="nx-sizes" role="group" aria-label="Sizes">
          {sizes.map((x) => <button type="button" key={x} className="nx-sz" data-size={x} aria-pressed={picked === x} onClick={() => setPicked(x)}><b>{formatSize(x)}</b></button>)}
        </div> : <p className="nx-t-sub nx-yellow">This product has no sizes on record — fix the product first. Nothing here will invent one.</p>}
      </>}
    </Sheet>
  );
}
