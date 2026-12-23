// ─── TERMINAL SETTINGS — THE ESTATE, CHANGED FROM THE SCREEN ─────────────────
// Super admins only (Junid or Jafer): opened from the settings icon on the Card
// machines page. Lists every card terminal and adds, edits, retires,
// reinstates and replaces them — the changes that used to need a Claude Code
// session and scripts/apply-terminal-registry-*.mjs.
//
// THIS FILE WRITES NOTHING. Every change goes to the cardTerminalAdmin callable
// (functions/cardRecon/cardTerminalAdmin.js), which re-checks all of it with
// the Admin SDK; the registry itself arrives here from the screen's own live
// read, so a change shows up the moment it lands.
//
// WHAT CAN BE TYPED, AND WHAT CANNOT:
//   • TID — the only typed identity, [A-Z0-9]{4,16}, uppercased as typed.
//   • Store and till — PICKED from the POS's own list (the callable's
//     "options", which reads the network registry — so Concrete and its two
//     tills, Pine, and any store Junid adds on the Network card are offered,
//     grouped by section). The store key joins to /pos/paymentEvents; a key
//     the POS never writes would make every variance 100% short.
//   • In use from — PICKED on a calendar, only when adding: the day the
//     machine started trading, for one registered after the fact. Left alone
//     it is today, exactly as before.
//   • Label (display only) and MID (optional) — typed.
//   • Capture — Email, Photo or Both. An Email-only card shows its tick and
//     never the camera.
//
// A TID IS NEVER OVERWRITTEN OR DELETED — batches are keyed by it. A swapped
// speedpoint is "Replace TID": the old one is retired and the new one takes
// its till, in one action. A store never changes in place (see
// lib/card-terminal-admin.cjs for why).
//
// A MACHINE CARRIED TO ANOTHER TILL — this shop's or another's — is "Moved":
// the till it went to and the time it moved (SAST). That writes a placement
// (lib/card-terminal-placements.cjs); the owner's Card Recon reconciles every
// transaction on the till its machine stood on at that moment, and a batch
// that spans the move is split, or combined across the tills when the slip is
// only a summary. 5 Oct 2026: PE Till 1 ↔ Trophy Till 1, entered as two moves.
//
// No window.confirm — a browser dialog blocks the page. Retire asks inline.

import React, { useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { FONT } from "./cardReconStyles";
import { captureMode, isRetiredTerminal, terminalBank, isPhotoPrimary, isPortalRecordTerminal } from "./terminalRegistry";
import { tillNow } from "./slipScope";
import { useNetwork } from "../../utils/useNetwork";
import { sectionOf, sectionName } from "../../utils/networkRegistry";
import { serverNowMs, saDateStringAt } from "../../utils/serverTime";
import { unassignedRows, isAssigned } from "./portalAssign";
/*@engine*/
import {
  CAPTURE_LABEL, BANK_LABEL, sastWhen, placementsOf, placementEntries, storeName, tillName, useTerminalSettingsEngine, useTerminalFormEngine,
  useMoveFormEngine,
} from "./TerminalSettings.engine.jsx";
export {
  storeGroups, TID_PATTERN, sastInputValue, sastInputMs,
} from "./TerminalSettings.engine.jsx";
/*@engine end*/
/*@lifted core1: storeGroups, adminFn, TID_PATTERN, CAPTURE_LABEL, BANK_LABEL and 6 more (TerminalSettings.engine.jsx)*/

/**
 * MOVED — the machine was carried to another till. Store and till are picked
 * (any store: the filing store stays as it is), the time is when it moved.
 */
function MoveForm({ base, stores, busy, onSubmit, onCancel }) {/*@lifted useMoveFormEngine (TerminalSettings.engine.jsx)*/
  const {
    storeId, setStoreId, tillId, setTillId, label, setLabel, labelTyped, setLabelTyped, when, setWhen, store, tills, atMs, ready, pickTill,
  } = useMoveFormEngine({ base, stores, busy, onSubmit, onCancel });/*@back*/
  return (
    <form style={U.form} onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onSubmit({ tid: base.tid, storeId, tillId, label: label.trim(), effectiveFrom: atMs }); }}>
      <div style={{ ...U.name, fontSize: 15 }}>{`Moved ${base.label || base.tid} (${base.tid})`}</div>
      <div style={U.note}>The machine itself went to another till. Its batches stay filed where they are; card recon puts each transaction on the till it was on at that moment.</div>
      <label style={U.label} htmlFor="tm-store">Now in store</label>
      <select id="tm-store" style={U.input} value={storeId} onChange={(e) => { setStoreId(e.target.value); setTillId(""); if (!labelTyped) setLabel(""); }}>
        <option value="">Pick the store…</option>
        {stores.map((s) => <option key={s.storeId} value={s.storeId}>{s.label}</option>)}
      </select>
      <label style={U.label} htmlFor="tm-till">Now on till</label>
      <select id="tm-till" style={U.input} value={tillId} disabled={!store} onChange={(e) => pickTill(e.target.value)}>
        <option value="">{store ? "Pick the till…" : "Pick the store first"}</option>
        {tills.map((t) => <option key={t.tillId} value={t.tillId}>{t.name}</option>)}
      </select>
      <label style={U.label} htmlFor="tm-when">Moved at (SAST)</label>
      <input id="tm-when" type="datetime-local" style={U.input} value={when} onChange={(e) => setWhen(e.target.value)} />
      <label style={U.label} htmlFor="tm-label">Label from then</label>
      <input id="tm-label" style={U.input} value={label} maxLength={40} placeholder="e.g. Trophy Till 1" onChange={(e) => { setLabel(e.target.value); setLabelTyped(true); }} />
      <button type="submit" style={{ ...U.primary, opacity: ready && !busy ? 1 : 0.45 }} disabled={!ready || busy}>{busy ? "Saving…" : "Save the move"}</button>
      <button type="button" style={{ ...U.chip, width: "100%", marginTop: 8 }} onClick={onCancel} disabled={busy}>Cancel</button>
    </form>
  );
}

const U = {
  wrap: { marginTop: 22 },
  head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 },
  h2: { fontSize: 21, fontWeight: 700, margin: 0, letterSpacing: "-0.3px" },
  close: { appearance: "none", border: 0, background: "transparent", color: "rgba(233,238,255,.6)", fontFamily: FONT,
           fontSize: 15, fontWeight: 600, minHeight: 44, padding: "0 4px", cursor: "pointer" },
  row: { padding: "14px 16px", borderRadius: 16, background: "rgba(255,255,255,.045)",
         border: "1px solid rgba(255,255,255,.075)", marginTop: 10 },
  rowRetired: { opacity: 0.55 },
  name: { fontSize: 16, fontWeight: 600 },
  meta: { fontSize: 13, color: "rgba(233,238,255,.5)", marginTop: 3, lineHeight: 1.5, wordBreak: "break-word" },
  actions: { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: { appearance: "none", minHeight: 38, padding: "0 14px", borderRadius: 11, cursor: "pointer", fontFamily: FONT,
          fontSize: 13.5, fontWeight: 600, color: "rgba(233,238,255,.85)", background: "rgba(255,255,255,.06)",
          border: "1px solid rgba(255,255,255,.14)" },
  danger: { color: "#FFB3B3", border: "1px solid rgba(255,107,107,.35)", background: "rgba(255,107,107,.07)" },
  primary: { appearance: "none", width: "100%", minHeight: 48, borderRadius: 13, cursor: "pointer", fontFamily: FONT,
             fontSize: 15, fontWeight: 700, color: "#D7E3FF", background: "rgba(74,127,255,.2)",
             border: "1px solid rgba(74,127,255,.55)", marginTop: 14 },
  form: { padding: 16, borderRadius: 16, background: "rgba(74,127,255,.06)", border: "1px solid rgba(74,127,255,.28)", marginTop: 12 },
  label: { display: "block", fontSize: 12.5, fontWeight: 600, color: "rgba(233,238,255,.55)", margin: "12px 0 5px" },
  input: { width: "100%", boxSizing: "border-box", minHeight: 44, borderRadius: 11, padding: "0 12px", fontFamily: FONT,
           fontSize: 16, color: "#E9EEFF", background: "rgba(0,0,0,.35)", border: "1px solid rgba(255,255,255,.16)" },
  fixed: { fontSize: 15, padding: "10px 0 2px", color: "rgba(233,238,255,.8)" },
  seg: { display: "flex", gap: 6 },
  segBtn: { flex: 1, minHeight: 42, borderRadius: 11, cursor: "pointer", fontFamily: FONT, fontSize: 14, fontWeight: 600,
            color: "rgba(233,238,255,.7)", background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.14)" },
  segOn: { color: "#D7E3FF", background: "rgba(74,127,255,.22)", border: "1px solid rgba(74,127,255,.6)" },
  note: { fontSize: 12.5, color: "rgba(233,238,255,.45)", marginTop: 6, lineHeight: 1.5 },
  err: { fontSize: 13.5, lineHeight: 1.5, color: "#FFB3B3", background: "rgba(255,107,107,.07)",
         border: "1px solid rgba(255,107,107,.28)", borderRadius: 12, padding: "10px 12px", marginTop: 12 },
  ok: { fontSize: 13.5, lineHeight: 1.5, color: "#8FE3A8", background: "rgba(52,199,89,.07)",
        border: "1px solid rgba(52,199,89,.25)", borderRadius: 12, padding: "10px 12px", marginTop: 12 },
  quiet: { fontSize: 13, color: "rgba(233,238,255,.4)", marginTop: 18 },
};
/*@lifted core2: storeName, tillName, sentenceOf (TerminalSettings.engine.jsx)*/

/**
 * The form for add / edit / replace. `mode` decides which fields are typed:
 *   add     — TID, store, till, label, MID, capture
 *   edit    — till, label, MID, capture (TID and store fixed)
 *   replace — the NEW TID, label, MID, capture (store and till carried over)
 */
function TerminalForm({ mode, base, prefill = null, stores, groups, today, busy, onSubmit, onCancel }) {/*@lifted useTerminalFormEngine (TerminalSettings.engine.jsx)*/
  const {
    tid, setTid, storeId, setStoreId, tillId, setTillId, label, setLabel, mid, setMid, capture, setCapture, bank, setBank, fromDate, setFromDate, store,
    tills, tidOk, ready, submit,
  } = useTerminalFormEngine({ mode, base, prefill, stores, groups, today, busy, onSubmit, onCancel });/*@back*/

  return (
    <form style={U.form} onSubmit={submit}>
      <div style={{ ...U.name, fontSize: 15 }}>
        {mode === "add" ? "Add a terminal" : mode === "edit" ? `Edit ${base.label || base.tid}` : `Replace ${base.label || base.tid} (${base.tid})`}
      </div>

      {mode !== "edit" ? (
        <>
          <label style={U.label} htmlFor="ts-tid">{mode === "replace" ? "New TID" : "TID"}</label>
          <input id="ts-tid" style={U.input} value={tid} autoCapitalize="characters" autoComplete="off"
                 spellCheck={false} inputMode="text" maxLength={16} placeholder="As printed after TID: on the slip"
                 onChange={(e) => setTid(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />
          {tid && !tidOk && <div style={U.note}>4 to 16 letters and digits.</div>}
        </>
      ) : (
        <><div style={U.label}>TID</div><div style={U.fixed}>{base.tid}</div></>
      )}

      {mode === "add" ? (
        <>
          <label style={U.label} htmlFor="ts-store">Store</label>
          <select id="ts-store" style={U.input} value={storeId}
                  onChange={(e) => { setStoreId(e.target.value); setTillId(""); }}>
            <option value="">Pick the store…</option>
            {groups.map((g) => (
              <optgroup key={String(g.section)} label={g.name}>
                {g.stores.map((s) => <option key={s.storeId} value={s.storeId}>{s.label}</option>)}
              </optgroup>
            ))}
          </select>
        </>
      ) : (
        <>
          <div style={U.label}>Store</div>
          <div style={U.fixed}>{storeName(stores, storeId)}</div>
          {mode === "edit" && <div style={U.note}>A terminal never changes store — its batches are filed under this one. Moving shop is retire here, add there.</div>}
        </>
      )}

      {mode === "replace" ? (
        <><div style={U.label}>Till</div><div style={U.fixed}>{tillName(stores, storeId, tillId)}</div></>
      ) : (
        <>
          <label style={U.label} htmlFor="ts-till">Till</label>
          <select id="ts-till" style={U.input} value={tillId} disabled={!store}
                  onChange={(e) => setTillId(e.target.value)}>
            <option value="">{store ? "Pick the till…" : "Pick the store first"}</option>
            {tills.map((t) => <option key={t.tillId} value={t.tillId}>{t.name}</option>)}
          </select>
          {mode === "edit" && base.tillId && tillId && tillId !== base.tillId && (
            <div style={U.note}>Moving tills is recorded, and the one batch that spans the move is flagged on its record.</div>
          )}
        </>
      )}

      {mode === "add" && (
        <>
          <label style={U.label} htmlFor="ts-from">In use from</label>
          <input id="ts-from" type="date" style={U.input} value={fromDate || today} max={today}
                 onChange={(e) => setFromDate(e.target.value)} />
          <div style={U.note}>
            {fromDate && fromDate !== today
              ? "This machine counts as in use from the start of that day — pick the day it began trading."
              : "Today. If this machine was already trading before now, pick the day it started."}
          </div>
        </>
      )}

      <label style={U.label} htmlFor="ts-label">Label</label>
      <input id="ts-label" style={U.input} value={label} maxLength={40} placeholder="e.g. Trophy Till 2"
             onChange={(e) => setLabel(e.target.value)} />

      <label style={U.label} htmlFor="ts-mid">MID (optional)</label>
      <input id="ts-mid" style={U.input} value={mid} inputMode="numeric" autoComplete="off" maxLength={24}
             onChange={(e) => setMid(e.target.value.replace(/[^\d ]/g, ""))} />

      <div style={U.label}>Bank</div>
      <div style={U.seg} role="radiogroup" aria-label="Bank">
        {["fnb", "standard-bank"].map((b) => (
          <button type="button" key={b} role="radio" aria-checked={bank === b}
                  style={{ ...U.segBtn, ...(bank === b ? U.segOn : null) }} onClick={() => setBank(b)}>
            {BANK_LABEL[b]}
          </button>
        ))}
      </div>

      <div style={U.label}>Capture</div>
      <div style={U.seg} role="radiogroup" aria-label="Capture">
        {["email", "photo", "typed", "both"].map((m) => (
          <button type="button" key={m} role="radio" aria-checked={capture === m}
                  style={{ ...U.segBtn, ...(capture === m ? U.segOn : null) }} onClick={() => setCapture(m)}>
            {CAPTURE_LABEL[m]}
          </button>
        ))}
      </div>
      <div style={U.note}>
        {capture === "email" ? "The card shows its tick when the report arrives by email — no camera."
          : capture === "photo" ? "The card opens the camera; this machine does not email."
          : capture === "typed" ? "The card opens one box for the total — no camera and no email. For a machine that cannot send its report and does not print its total, where there is nothing to photograph. The figure is the whole record, so nothing can be checked against paper afterwards: set this only where a readable slip genuinely does not exist."
          : "Ticks by email, and the camera is there when the email does not come."}
      </div>

      <button type="submit" style={{ ...U.primary, opacity: ready && !busy ? 1 : 0.45 }} disabled={!ready || busy}>
        {busy ? "Saving…" : mode === "add" ? "Add terminal" : mode === "edit" ? "Save" : "Replace TID"}
      </button>
      <button type="button" style={{ ...U.chip, width: "100%", marginTop: 8 }} onClick={onCancel} disabled={busy}>Cancel</button>
    </form>
  );
}

export default function TerminalSettings({ terminals, onClose, assignTid = null }) {/*@lifted useTerminalSettingsEngine (TerminalSettings.engine.jsx)*/
  const {
    stores, loadErr, form, setForm, confirmRetire, setConfirmRetire, busy, msg, setMsg, groups, nowMs, today, rows, call, base, open, assign, assignDone,
    setAssignDone,
  } = useTerminalSettingsEngine({ terminals, onClose, assignTid });/*@back*/
  useEffect(() => {
    if (!assignTid || assignDone || !stores) return;
    setAssignDone(true);
    const u = open.find((x) => x.tid === assignTid);
    setForm({ mode: "add", prefill: { tid: assignTid, bank: "standard-bank", mid: u?.merchantNo || "" } });
  }, [assignTid, assignDone, stores, open]);

  return (
    <div style={U.wrap}>
      <div style={U.head}>
        <h2 style={U.h2}>Terminals</h2>
        <button style={U.close} onClick={onClose}>Done</button>
      </div>

      {loadErr && <div style={U.err}>The POS till list could not be loaded, so terminals cannot be changed right now. {loadErr}</div>}
      {!loadErr && stores === null && <div style={U.quiet}>Loading…</div>}
      {msg && <div style={msg.ok ? U.ok : U.err}>{msg.text}</div>}

      {stores && !form && (
        <button style={U.primary} onClick={() => { setMsg(null); setForm({ mode: "add" }); }}>Add a terminal</button>
      )}
      {stores && form && form.mode === "move" && base && (
        <MoveForm key={`move:${form.tid}`} base={base} stores={stores} busy={busy} onCancel={() => setForm(null)}
          onSubmit={(t) => call({ action: "move", terminal: t },
            `${t.tid} is on ${storeName(stores, t.storeId)} ${tillName(stores, t.storeId, t.tillId)} from ${sastWhen(t.effectiveFrom)} SAST.`)} />
      )}
      {stores && form && form.mode !== "move" && (
        <TerminalForm
          key={`${form.mode}:${form.tid || ""}`}
          mode={form.mode} base={base} prefill={form.prefill || null} stores={stores} groups={groups} today={today} busy={busy}
          onCancel={() => setForm(null)}
          onSubmit={(t) => {
            if (form.mode === "replace") {
              call({ action: "replace", oldTid: form.tid, terminal: { tid: t.tid, label: t.label, mid: t.mid, capture: t.capture, ...(t.bank ? { bank: t.bank } : {}) } },
                `${form.tid} is retired and ${t.tid} now takes its till.`);
            } else {
              call({ action: form.mode, terminal: t }, form.mode === "add" ? `${t.tid} added.` : `${t.tid} saved.`);
            }
          }} />
      )}

      {stores && !form && open.length > 0 && (
        <div style={U.row} data-testid="ts-unassigned">
          <div style={U.name}>In the SimplyBLU portal, not assigned to a till</div>
          {open.map((u) => (
            <div key={u.key} style={U.meta} data-testid={`ts-unassigned-${u.tid}`}>
              {u.tid}{u.merchantNo ? ` · merchant ${u.merchantNo}` : ""}{u.lastDay ? ` · ${u.lastDay}: ${u.lastDayTxns ?? 0} card payment${u.lastDayTxns === 1 ? "" : "s"}${Number.isInteger(u.lastDayCents) ? `, R${(u.lastDayCents / 100).toFixed(2)}` : ""}` : ""}
              {" "}<button style={U.chip} disabled={busy} onClick={() => assign(u)}>Assign</button>
            </div>
          ))}
        </div>
      )}

      {stores && rows.map((r) => {
        const retired = isRetiredTerminal(r);
        // WHERE IT STANDS NOW, not its filing key. On 25 Oct 2026 this line
        // printed 67377843 as "Trophy · Till 1" — its filing key — three weeks
        // after the swap put it on Marathon Till 1, and it was taken for
        // Trophy's machine. The filing key is named only when it differs.
        const here = tillNow(r, nowMs);
        const filedElsewhere = here.storeId !== r.storeId || here.tillId !== r.tillId;
        return (
          <div key={r.tid} style={{ ...U.row, ...(retired ? U.rowRetired : null) }}>
            <div style={U.name}>{r.label || r.tid}</div>
            <div style={U.meta} data-testid={`ts-meta-${r.tid}`}>
              {r.tid} · on {storeName(stores, here.storeId)} · {tillName(stores, here.storeId, here.tillId)} · {isPortalRecordTerminal(r) ? "SimplyBLU portal (automatic)" : isPhotoPrimary(r) ? "Photo of the end-of-day report" : CAPTURE_LABEL[captureMode(r)]}{terminalBank(r) === "fnb" ? "" : ` · ${BANK_LABEL[terminalBank(r)]}`}
              {filedElsewhere ? ` · batches filed under ${storeName(stores, r.storeId)} · ${tillName(stores, r.storeId, r.tillId)}` : ""}
              {r.mid ? ` · MID ${r.mid}` : ""}
              {retired ? ` · retired${r.replacedBy ? `, replaced by ${r.replacedBy}` : ""}` : ""}
            </div>
            {placementsOf(r).length > 1 && (
              <div style={U.meta} data-testid={`ts-placements-${r.tid}`}>
                {placementEntries(r).slice(1).map((p) => (
                  <div key={p.key}>Moved {sastWhen(Number(p.effectiveFrom))} SAST → {storeName(stores, p.storeId)} · {tillName(stores, p.storeId, p.tillId)}</div>
                ))}
              </div>
            )}
            {!form && (
              <div style={U.actions}>
                {!retired && <button style={U.chip} disabled={busy} onClick={() => { setMsg(null); setForm({ mode: "edit", tid: r.tid }); }}>Edit</button>}
                {!retired && <button style={U.chip} disabled={busy} onClick={() => { setMsg(null); setForm({ mode: "move", tid: r.tid }); }}>Moved</button>}
                {!retired && <button style={U.chip} disabled={busy} onClick={() => { setMsg(null); setForm({ mode: "replace", tid: r.tid }); }}>Replace TID</button>}
                {!retired && confirmRetire !== r.tid && (
                  <button style={{ ...U.chip, ...U.danger }} disabled={busy} onClick={() => setConfirmRetire(r.tid)}>Retire</button>
                )}
                {!retired && confirmRetire === r.tid && (
                  <>
                    <button style={{ ...U.chip, ...U.danger }} disabled={busy}
                            onClick={() => call({ action: "retire", terminal: { tid: r.tid } }, `${r.tid} retired. Its history stays.`)}>
                      {busy ? "Retiring…" : `Yes, retire ${r.tid}`}
                    </button>
                    <button style={U.chip} disabled={busy} onClick={() => setConfirmRetire(null)}>Keep it</button>
                  </>
                )}
                {retired && !r.replacedBy && (
                  <button style={U.chip} disabled={busy}
                          onClick={() => call({ action: "reinstate", terminal: { tid: r.tid } }, `${r.tid} reinstated.`)}>Reinstate</button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
