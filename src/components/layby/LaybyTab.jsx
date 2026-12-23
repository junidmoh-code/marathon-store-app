// ─── LAYBY TAB (warehouse hub view) ──────────────────────────────────────────
// The warehouse half of the layby system, scoped to the hub the operator picked.
// A layby's identity everywhere here is its INVOICE NUMBER (invoiceNo); the
// stable laybyId is used only for matching/writes. Three sub-queues:
//   • Pull Requests — incoming /laybyPulls from the POS. Invoice number is shown
//     HUGE (that's how the parcel is found on the shelf). Customer-centric, not
//     product/size-centric. Actions: "Sent" → fulfil; "Reject" (reason required)
//     for expired laybys, flowing the reason back to the POS.
//   • Receiving — parcels still inTransitToStorage. "Scan layby" opens the camera
//     QR scanner (payload {v:1, laybyId, invoiceNo}); manual invoice entry is the
//     fallback. Either flips the parcel to storedAtHub (receivedAt/receivedBy).
//   • Exceptions — parcels inTransitToStorage past their scan deadline, i.e.
//     potentially missing. Surfaced loudly (also via the banner) so they get
//     found the same day.
//
// All data is read defensively (POS owns the writers; rules pending) — empty
// lists are the normal pre-integration state, not an error.

import { useMemo, useState } from "react";
import QrScanner from "./QrScanner";
import LaybyItemPhotos from "./LaybyItemPhotos";
import { receiveLayby, markPullSent, rejectPull, returnPullToStock } from "./useLayby";
import { labelFor } from "../stock/locations";
import {
  LAYBY_STATUS, PULL_STATUS, storageHubOf, DISPOSITION, dispositionOf, pullStatusOf, isPullResolved,
  formatLaybyMoney, isLaybyException, isPullExpired, ageLabel, parseLaybyScan, normalizeInvoiceNo,
} from "./contract";
import { T, SHADOW, sg } from "../../theme/tokens";
import { StateBlock } from "../../theme/ui";

// Palette — mirrors the warehouse view constants in App.jsx.
const CARD   = T.card;
const BLUE   = "#E8730A";
const RED    = T.redText;
const GREEN  = T.greenText;
const AMBER  = T.amberText;
const MUTED  = T.label3;

const hubOf = (x) => storageHubOf(x);
const invOf = (x) => x?.invoiceNo || "—";

// ── Exceptions banner — rendered by WarehouseView above the tabs on every tab ──
export function LaybyExceptionsBanner({ laybys, selectedHub, nowMs, onOpen }) {
  const exceptions = useMemo(
    () => (laybys || []).filter(l => hubOf(l) === selectedHub && isLaybyException(l, nowMs)),
    [laybys, selectedHub, nowMs]
  );
  if (exceptions.length === 0) return null;
  return (
    <div onClick={onOpen} className="sg-press"
         style={{ margin:"0 13px 12px", background:T.redSoft, border:"1px solid rgba(255,69,58,.5)", borderRadius:14, padding:"11px 13px", display:"flex", alignItems:"center", gap:11, cursor:"pointer" }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={RED} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink:0 }}>
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
      </svg>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ fontWeight:800, fontSize:13.5, color:RED }}>
          {exceptions.length} layby parcel{exceptions.length > 1 ? "s" : ""} missing in transit
        </div>
        <div style={{ fontSize:11.5, color:T.label2, marginTop:1 }}>
          Never scanned in past the deadline — find {exceptions.length > 1 ? "them" : "it"} today. Tap to review.
        </div>
      </div>
      <div style={{ fontSize:12, color:RED, fontWeight:700 }}>Review →</div>
    </div>
  );
}

// ── Sub-pill nav ───────────────────────────────────────────────────────────────
function SubPill({ active, label, count, danger, onClick }) {
  return (
    <div onClick={onClick}
         style={{ padding:"6px 16px", minHeight:40, boxSizing:"border-box", borderRadius:999, fontSize:13, fontWeight:700, whiteSpace:"nowrap", cursor:"pointer", display:"flex", alignItems:"center", gap:6,
                  background: active ? T.accentSoft : T.card,
                  border:"1px solid " + (active ? T.accentLine : T.cardRim),
                  color: active ? T.accentText : T.label2 }}>
      {label}
      {count > 0 && (
        <span style={{ background: danger ? RED : (active ? BLUE : "rgba(255,255,255,.15)"), color: danger ? "#000" : (active ? T.accentInk : "#fff"), fontVariantNumeric:"tabular-nums", fontSize:11, fontWeight:800, minWidth:18, height:18, borderRadius:"50%", padding:"0 5px", display:"inline-flex", alignItems:"center", justifyContent:"center" }}>{count}</span>
      )}
    </div>
  );
}

const emptyBox = (text) => (
  <StateBlock style={{ ...sg.card }}>{text}</StateBlock>
);

function Field({ label, value, strong, danger }) {
  return (
    <div style={{ minWidth:0 }}>
      <div style={{ fontSize:11, fontWeight:700, color:MUTED, letterSpacing:".06em", textTransform:"uppercase" }}>{label}</div>
      <div style={{ fontSize: strong ? 14 : 13, fontWeight: strong ? 700 : 600, color: danger ? RED : "#fff", marginTop:1 }}>{value}</div>
    </div>
  );
}

// ── Pull request card — invoice number dominant ────────────────────────────────
// Exported so the warehouse MAIN queue can render layby pull requests inline
// alongside orders (one queue — no separate Layby Requests box). Unchanged card:
// same L-xxxxx invoice + Sent/Reject/Return actions, so behaviour is identical
// whether shown here or in the main queue.
// What a RESOLVED pull says instead of its buttons.
const RESOLVED_LOOK = {
  [PULL_STATUS.SENT]:              { label: "SENT TO STORE",    color: GREEN, bg: "rgba(0,150,70,.16)",  border: "rgba(0,180,80,.4)",   at: "sentAt",     by: "sentBy" },
  [PULL_STATUS.REJECTED]:          { label: "REJECTED",         color: RED,   bg: "rgba(220,60,60,.16)", border: "rgba(220,60,60,.4)",  at: "rejectedAt", by: "rejectedBy" },
  [PULL_STATUS.RETURNED_TO_STOCK]: { label: "RETURNED TO STOCK", color: AMBER, bg: "rgba(245,158,11,.16)", border: "rgba(245,158,11,.4)", at: "returnedAt", by: "returnedBy" },
};
export const resolvedLookOf = (status) =>
  RESOLVED_LOOK[status] || { label: String(status || "").toUpperCase(), color: MUTED, bg: "rgba(255,255,255,.06)", border: "rgba(255,255,255,.14)", at: null, by: null };

// productsById (optional): the caller's live products, so a photo it already
// holds is never read again. onOpenPhoto(urls): show a photo full screen.
export function PullCard({ pull, selectedHub, nowMs, onSent, onReject, onReturn, productsById, onOpenPhoto }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(null); // status another device already set
  const isReturn = dispositionOf(pull) === DISPOSITION.RETURN_TO_STOCK;
  // RESOLVED pulls are history: outcome chip, no buttons (see isPullResolved).
  const status = pullStatusOf(pull);
  const resolved = isPullResolved(pull);
  const look = resolved ? resolvedLookOf(status) : null;
  // "expired"/reject is a collect-only concept — a return_to_stock pull is the
  // resolution of a cancellation, never rejectable. A resolved pull is past it.
  const expired = !resolved && !isReturn && isPullExpired(pull.dueDate, nowMs);

  // The writers refuse a pull that is no longer pending; say so on the card
  // rather than leaving the button spinning.
  const fail = (what) => (e) => {
    if (e?.code === "already-resolved") setRefused(e.status);
    else console.warn(`${what} failed:`, e);
    setBusy(false);
  };
  const doReturn = async () => {
    setBusy(true);
    try { await returnPullToStock(pull, selectedHub); onReturn?.(pull); }
    catch (e) { fail("returnPullToStock")(e); }
  };
  const doSent = async () => {
    setBusy(true);
    try { await markPullSent(pull, selectedHub); onSent?.(pull); }
    catch (e) { fail("markPullSent")(e); }
  };
  const doReject = async () => {
    if (!reason.trim()) return;
    setBusy(true);
    try { await rejectPull(pull, reason, selectedHub); onReject?.(pull); }
    catch (e) { fail("rejectPull")(e); }
  };

  return (
    <div style={{ borderRadius:22, overflow:"hidden", position:"relative", background:CARD, boxShadow:SHADOW.card,
                  border:"1px solid " + (resolved ? look.border : isReturn ? "rgba(251,191,36,.45)" : expired ? "rgba(255,69,58,.45)" : T.cardRim) }}>
      <div style={{ position:"absolute", left:0, top:0, bottom:0, width:3, background: resolved ? look.color : isReturn ? AMBER : expired ? RED : "#D3D8E2" }}/>
      <div style={{ padding:"14px 14px 12px 18px" }}>
        {/* INVOICE NUMBER — huge + unmistakable */}
        <div style={{ display:"flex", alignItems:"flex-start", gap:12 }}>
          <div style={{ flex:1, minWidth:0 }}>
            <span style={{ display:"inline-block", background:"rgba(232,115,10,.18)", color:BLUE, border:"1px solid rgba(232,115,10,.4)", borderRadius:8, padding:"2px 8px", fontSize:10, fontWeight:800, letterSpacing:".1em", marginBottom:6 }}>LAYBY</span>
            <div style={{ fontSize:11, fontWeight:700, color:MUTED, letterSpacing:".12em", textTransform:"uppercase" }}>Layby invoice</div>
            <div style={{ fontSize:34, fontWeight:900, color:"#fff", lineHeight:1.05, letterSpacing:".02em", wordBreak:"break-all", fontVariantNumeric:"tabular-nums" }}>{invOf(pull)}</div>
          </div>
          <div style={{ textAlign:"right", flexShrink:0 }}>
            {resolved ? (
              <span data-testid="pull-outcome" style={{ background:look.bg, color:look.color, border:`1px solid ${look.border}`, borderRadius:10, padding:"3px 9px", fontSize:10.5, fontWeight:800 }}>{look.label}</span>
            ) : isReturn ? (
              <span style={{ background:"rgba(245,158,11,.16)", color:AMBER, border:"1px solid rgba(245,158,11,.4)", borderRadius:10, padding:"3px 9px", fontSize:10.5, fontWeight:800 }}>RETURN TO STOCK</span>
            ) : expired ? (
              <span style={{ background:"rgba(220,60,60,.18)", color:RED, border:"1px solid rgba(220,60,60,.4)", borderRadius:10, padding:"3px 9px", fontSize:10.5, fontWeight:800 }}>EXPIRED</span>
            ) : null}
            <div style={{ fontSize:11, color:MUTED, marginTop:6 }}>{ageLabel(pull.requestedAt, nowMs)} ago</div>
          </div>
        </div>

        {/* WHAT is in the parcel — big photo + big size, so it is found by eye */}
        <LaybyItemPhotos saleId={pull.saleId || pull.laybyId} productsById={productsById} onOpenPhoto={onOpenPhoto}/>

        {/* Customer-centric detail */}
        <div style={{ marginTop:12, display:"flex", flexWrap:"wrap", gap:"8px 18px" }}>
          <Field label="Customer" value={pull.customerName || "—"} strong/>
          <Field label="Phone" value={pull.customerPhone || "—"}/>
          <Field label="Items" value={typeof pull.itemCount === "number" ? String(pull.itemCount) : "—"}/>
          <Field label="Balance" value={formatLaybyMoney(pull.balanceRemaining)}/>
          {!isReturn && <Field label="Due" value={pull.dueDate || "—"} danger={expired}/>}
          <Field label="For store" value={labelFor(pull.requestingStore)}/>
        </div>
      </div>

      {resolved ? (
        <div data-testid="pull-resolved" style={{ padding:"0 14px 14px 18px", fontSize:12, color:T.label3 }}>
          {look.label.charAt(0) + look.label.slice(1).toLowerCase()}
          {look.by && pull[look.by] ? ` by ${labelFor(pull[look.by])}` : ""}
          {look.at && ageLabel(pull[look.at], nowMs) ? ` · ${ageLabel(pull[look.at], nowMs)} ago` : ""}
          {status === PULL_STATUS.REJECTED && pull.rejectionReason ? ` — “${pull.rejectionReason}”` : ""}
        </div>
      ) : refused ? (
        <div data-testid="pull-refused" style={{ padding:"0 14px 12px 18px", fontSize:12.5, fontWeight:700, color:AMBER }}>
          Already {resolvedLookOf(refused).label.toLowerCase()} on another device — nothing changed.
        </div>
      ) : isReturn ? (
        <div style={{ padding:"0 14px 12px 18px" }}>
          <button onClick={doReturn} disabled={busy}
                  style={{ width:"100%", minHeight:46, padding:"12px 8px", borderRadius:14, fontSize:14, ...sg.warn, fontWeight:800, cursor: busy ? "default" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, opacity: busy ? .6 : 1 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
            Return to stock
          </button>
          <div style={{ fontSize:11, color:MUTED, marginTop:8 }}>Layby cancelled at the store — pull it, remove the label, return the units to stock.</div>
        </div>
      ) : !rejecting ? (
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, padding:"0 14px 12px 18px" }}>
          <button onClick={doSent} disabled={busy}
                  style={{ minHeight:46, padding:"12px 8px", borderRadius:14, fontSize:14, ...sg.ok, fontWeight:800, cursor: busy ? "default" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6, opacity: busy ? .6 : 1 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
            Sent
          </button>
          <button onClick={() => setRejecting(true)} disabled={busy}
                  style={{ minHeight:46, padding:"12px 8px", borderRadius:14, fontSize:14, ...sg.danger, fontWeight:800, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            Reject
          </button>
        </div>
      ) : (
        <div style={{ padding:"0 14px 12px 18px" }}>
          <div style={{ background:"rgba(255,69,58,.08)", border:"1px solid rgba(255,69,58,.35)", borderRadius:14, padding:"12px" }}>
            <div style={{ fontSize:11.5, fontWeight:700, color:RED, marginBottom:7 }}>Reason for rejection (sent back to the store)</div>
            <input autoFocus value={reason} onChange={e => setReason(e.target.value)}
                   placeholder="e.g. Past due date — layby forfeited"
                   style={{ width:"100%", boxSizing:"border-box", ...sg.field, minHeight:44, padding:"9px 12px", fontSize:15, marginBottom:8 }}/>
            <div style={{ display:"flex", gap:8 }}>
              <button onClick={doReject} disabled={!reason.trim() || busy}
                      style={{ flex:1, minHeight:44, padding:"10px", borderRadius:12, fontSize:13, ...sg.danger, fontWeight:800, cursor: (!reason.trim() || busy) ? "not-allowed" : "pointer", opacity: (!reason.trim() || busy) ? .5 : 1 }}>
                Confirm reject
              </button>
              <button onClick={() => { setRejecting(false); setReason(""); }} disabled={busy}
                      style={{ minHeight:44, padding:"10px 16px", borderRadius:12, fontSize:13, ...sg.quiet, cursor:"pointer" }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Receiving row — parcel awaiting scan-in ───────────────────────────────────
function ReceivingRow({ layby, nowMs, onReceive, busy }) {
  const exception = isLaybyException(layby, nowMs);
  return (
    <div style={{ borderRadius:18, background:CARD, border:"1px solid " + (exception ? "rgba(255,69,58,.45)" : T.cardRim), padding:"12px 14px", display:"flex", alignItems:"center", gap:12 }}>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:"flex", alignItems:"center", gap:8 }}>
          <span style={{ fontSize:18, fontWeight:900, color:"#fff", fontVariantNumeric:"tabular-nums" }}>{invOf(layby)}</span>
          {exception && <span style={{ background:"rgba(220,60,60,.18)", color:RED, border:"1px solid rgba(220,60,60,.4)", borderRadius:8, padding:"1px 7px", fontSize:11, fontWeight:800 }}>OVERDUE</span>}
        </div>
        <div style={{ fontSize:12.5, color:T.label3, marginTop:2 }}>
          {layby.customerName || "—"} · {typeof layby.itemCount === "number" ? `${layby.itemCount} item${layby.itemCount === 1 ? "" : "s"}` : "—"} · from {labelFor(layby.originStore)}
        </div>
      </div>
      <button onClick={() => onReceive(layby)} disabled={busy}
              style={{ minHeight:44, padding:"9px 16px", borderRadius:999, fontSize:13, ...sg.ok, fontWeight:800, cursor: busy ? "default" : "pointer", whiteSpace:"nowrap", opacity: busy ? .6 : 1 }}>
        Receive
      </button>
    </div>
  );
}

// ── Exception row ──────────────────────────────────────────────────────────────
function ExceptionRow({ layby, nowMs }) {
  return (
    <div style={{ borderRadius:18, background:"rgba(40,10,10,.82)", border:"1px solid rgba(255,69,58,.35)", padding:"12px 14px" }}>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10 }}>
        <span style={{ fontSize:18, fontWeight:900, color:"#fff" }}>{invOf(layby)}</span>
        <span style={{ fontSize:11.5, color:RED, fontWeight:700 }}>overdue {ageLabel(layby.scanDeadline, nowMs)}</span>
      </div>
      <div style={{ marginTop:8, display:"flex", flexWrap:"wrap", gap:"6px 18px" }}>
        <Field label="From store" value={labelFor(layby.originStore)}/>
        <Field label="Created by" value={layby.createdBy || "—"}/>
        <Field label="Customer" value={layby.customerName || "—"}/>
        <Field label="Dispatched" value={ageLabel(layby.createdAt, nowMs) ? `${ageLabel(layby.createdAt, nowMs)} ago` : "—"}/>
      </div>
    </div>
  );
}

// ── Main tab ───────────────────────────────────────────────────────────────────
export default function LaybyTab({ selectedHub, laybys = [], pulls = [], nowMs, initialSub }) {
  // Pull Requests now live in the MAIN order queue (one queue). This tab keeps the
  // two flows that don't belong in that queue: Receiving (scan parcels in) and
  // Exceptions (missing-in-transit).
  const [sub, setSub] = useState(initialSub || "receiving");
  const [scanning, setScanning] = useState(false);
  const [manual, setManual] = useState("");
  const [flash, setFlash] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);

  const receiving = useMemo(
    () => laybys.filter(l => hubOf(l) === selectedHub && (l.status || LAYBY_STATUS.IN_TRANSIT) === LAYBY_STATUS.IN_TRANSIT)
                .sort((a, b) => Number(isLaybyException(b, nowMs)) - Number(isLaybyException(a, nowMs))),
    [laybys, selectedHub, nowMs]
  );
  const exceptions = useMemo(
    () => laybys.filter(l => hubOf(l) === selectedHub && isLaybyException(l, nowMs)),
    [laybys, selectedHub, nowMs]
  );

  // Resolve a scan ({laybyId, invoiceNo}) against ALL laybys (a parcel may be
  // misrouted yet physically arrive here) — laybyId first, then invoiceNo — and
  // receive it.
  const tryReceive = async (scan) => {
    const { laybyId, invoiceNo } = scan || {};
    if (!laybyId && !invoiceNo) { setFlash({ ok:false, text:"Nothing scanned." }); return; }
    const match = laybys.find(l =>
      (laybyId && (l.laybyId || l.key) === laybyId) ||
      (invoiceNo && normalizeInvoiceNo(l.invoiceNo) === invoiceNo)
    );
    const shown = invoiceNo || laybyId;
    if (!match) { setFlash({ ok:false, text:`${shown} — not an expected layby.` }); return; }
    const inv = match.invoiceNo || shown;
    if (match.status === LAYBY_STATUS.STORED) { setFlash({ ok:true, text:`${inv} already received.` }); return; }
    if (match.status === LAYBY_STATUS.SENT)   { setFlash({ ok:false, text:`${inv} already sent to a store.` }); return; }
    setBusy(true);
    try {
      await receiveLayby(match, selectedHub);
      setFlash({ ok:true, text:`${inv} received into ${selectedHub}.` });
    } catch (e) {
      console.warn("receiveLayby failed:", e);
      setFlash({ ok:false, text:`Could not receive ${inv}.` });
    } finally { setBusy(false); }
  };

  const onScan = (raw) => { setScanning(false); tryReceive(parseLaybyScan(raw)); };
  const onManual = () => { if (!manual.trim()) return; tryReceive(parseLaybyScan(manual)); setManual(""); };

  return (
    <div style={{ padding:"0 16px 16px" }}>
      {scanning && <QrScanner onScan={onScan} onClose={() => setScanning(false)} />}

      {/* Sub-queue nav */}
      <div style={{ display:"flex", gap:7, paddingBottom:12, overflowX:"auto", scrollbarWidth:"none" }}>
        <SubPill active={sub==="receiving"}  label="Receiving"     count={receiving.length}     onClick={() => setSub("receiving")}/>
        <SubPill active={sub==="exceptions"} label="Exceptions"    count={exceptions.length} danger onClick={() => setSub("exceptions")}/>
      </div>

      {flash && (
        <div className="sg-enter" style={{ marginBottom:10, borderRadius:14, padding:"10px 12px", fontSize:13, fontWeight:600,
                      background: flash.ok ? "rgba(6,34,16,.9)" : "rgba(44,10,8,.9)",
                      border: "1px solid " + (flash.ok ? "rgba(48,209,88,.45)" : "rgba(255,69,58,.45)"),
                      color: flash.ok ? GREEN : RED, display:"flex", justifyContent:"space-between", gap:10 }}>
          <span>{flash.text}</span>
          <span onClick={() => setFlash(null)} style={{ cursor:"pointer", opacity:.7 }}>✕</span>
        </div>
      )}

      {sub === "receiving" && (
        <>
          {/* Scan + manual entry */}
          <div style={{ ...sg.card, padding:14, marginBottom:16 }}>
            <button onClick={() => { setFlash(null); setScanning(true); }}
                    style={{ width:"100%", minHeight:48, padding:"13px", borderRadius:14, fontSize:15, ...sg.primary, fontWeight:800, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>
              Scan layby
            </button>
            <div style={{ display:"flex", gap:8, marginTop:10 }}>
              <input value={manual} onChange={e => setManual(e.target.value)}
                     onKeyDown={e => { if (e.key === "Enter") onManual(); }}
                     placeholder="…or type invoice number (e.g. L-00045)"
                     style={{ flex:1, minWidth:0, boxSizing:"border-box", ...sg.field, minHeight:44, padding:"10px 12px", fontSize:14 }}/>
              <button onClick={onManual} disabled={!manual.trim() || busy}
                      style={{ minHeight:44, padding:"10px 16px", borderRadius:12, fontSize:13, ...sg.quiet, fontWeight:700, cursor: (!manual.trim() || busy) ? "not-allowed" : "pointer", opacity:(!manual.trim() || busy) ? .5 : 1 }}>
                Receive
              </button>
            </div>
          </div>

          {receiving.length === 0
            ? emptyBox("No parcels awaiting receipt at this hub.")
            : <div style={{ display:"flex", flexDirection:"column", gap:9 }}>
                {receiving.map(l => (
                  <ReceivingRow key={l.key} layby={l} nowMs={nowMs} busy={busy}
                                onReceive={(lb) => tryReceive({ laybyId: lb.laybyId || lb.key, invoiceNo: normalizeInvoiceNo(lb.invoiceNo) })}/>
                ))}
              </div>}
        </>
      )}

      {sub === "exceptions" && (
        exceptions.length === 0
          ? emptyBox("No exceptions — every dispatched parcel is accounted for.")
          : <div style={{ display:"flex", flexDirection:"column", gap:9 }}>
              <div style={{ fontSize:13, color:RED, marginBottom:2 }}>
                Dispatched but never scanned in past the deadline. Find {exceptions.length > 1 ? "these" : "this"} today.
              </div>
              {exceptions.map(l => <ExceptionRow key={l.key} layby={l} nowMs={nowMs}/>)}
            </div>
      )}
    </div>
  );
}
