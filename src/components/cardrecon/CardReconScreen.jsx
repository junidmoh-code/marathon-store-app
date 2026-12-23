// ─── CARD RECON — one card per till, one tick each ───────────────────────────
// A manager settles a card machine, tears off the Batch Report, and this screen
// answers one question: is today's report in? One card per terminal, a tick
// when it is, nothing loud when it is not. Ten seconds, at arm's length.
//
// HOW MANY TILLS IS THE REGISTRY'S ANSWER, never this file's. There were four
// on 29 Aug 2026 and there are six today.
//
// MOST TERMINALS EMAIL THEIR REPORT and tick on their own — the poller on the
// Mac mini captures the PDF with nobody involved. EVERY CARD IS TAPPABLE ALL
// THE SAME, and no machine is written down here as the one that cannot email: a
// terminal whose email fails, or which has never emailed, is captured by hand,
// which is what this path has always been for. The estate changed twice in
// three weeks — tills renamed, machines swapped for hardware that emails — and
// a screen that named the exception would have been wrong both times without
// saying so. What has arrived by email is read from the mailbox's own record
// (todaysArrivals.js); which machines exist is read from the registry
// (terminalRegistry.js). Neither answer is written into this file.
//
// THE READING IS INVISIBLE — AND LATER. Tapping a card opens the photo picker
// and that is the whole interaction. Since 7 Oct 2026 the photo is RECEIVED:
// stored on the server at once, and read there afterwards with retries (the
// extraction, every validation and the variance run exactly as before, in a
// background job). The manager is told "Received" and nothing else — not even
// whether it read; a slip that never reads is Junid's, in his POS report and
// his inbox. Only a photo that did not reach the server is reported back. No figures, no confidence, no
// review step, no "read the slip" button to press afterwards. The owner reads
// the variance, the emailed slips and the EFT pool on his own reports tab; none
// of that belongs on a screen a manager uses for ten seconds. This file no
// longer renders a single money figure, and captureOnly.test.js now scans it
// like every other file in this directory to keep it that way.
//
// WHY THE PICKER OPENS FROM A <label> AND NOT FROM ref.click().
// The screen this replaced put the photo in a hidden input and opened it with
// JavaScript, behind a numbered form whose final button — "Read the slip" — was
// disabled unless a checkbox in the section ABOVE it had been ticked, and which
// looked exactly the same disabled as enabled (S.btn sets its own background,
// border and colour inline, so the browser's disabled styling never shows). A
// manager who put their one photo in the wrong slot, or who never found the
// checkbox, tapped a live-looking button that did nothing, for ever. Nothing
// reached the server on 31 Aug 2026 — the OCR usage log records zero calls
// against two successful captures on the 29th and 30th, both of them
// single-photo, summary-only, made by someone who knew where the checkbox was.
// There is now no gate button, no checkbox and no slots: the label IS the
// control, the OS opens the picker natively, and the upload starts on pick.
//
// KEYED BY TILL, NEVER BY A NAME. The slip prints a TID and no cashier; the
// server rejects a slip whose printed TID is not the card that was tapped, so
// the wrong slip on the wrong till refuses itself. Who worked the till is
// derived server-side and nobody selects a person anywhere in this feature.
//
// TAPPING A CARD OPENS A SMALL CHOOSER, under that card only, and nothing sits
// under a card otherwise: the list is one card per till, name plus tick or
// camera glyph. The chooser offers "Photograph the slip" (the camera) and
// "Choose from gallery / file" — each is a <label> around its own file input,
// for the reason above — and, for Junid alone, "Type the total".
//
// NOBODY TYPES A FIGURE — except Junid, in that one place. A bad read is a
// retake. Some printers print half the slip (Trophy Till 2, Marathon Till 2),
// so the total is not on the paper and a retake cannot help. "Type the total"
// runs in a fixed order: 1, attach the photo (still required, still stored);
// 2, type the total; 3, one Submit, enabled only once both are there. The
// server still reads the TID, batch and window off the slip, and the record
// says the total was declared by hand. The server enforces all of that — this
// file only hides the option from everyone else. It renders no money figure:
// the typed text is sent as typed and never echoed back.
//
// NO CARD NUMBERS. The masked PAN is parsed server-side for line identity and
// is never sent to this client.
//
// Gate: the dedicated `card_recon` permission — checked by the tile, by the
// route, and independently by the callable. Everything money-shaped happens in
// functions/cardRecon/cardRecon.js; this file is capture UX only.

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ref as dbRef, onValue, query, orderByChild, limitToLast, startAt } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions, auth } from "../../firebase";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { describeCallableError } from "./captureFailure";
import { preparePhoto } from "./slipPhoto";
import { serverNowMs, saDateStringAt } from "../../utils/serverTime";
import { emailedArrivals, refusedArrivals, handCaptures, rememberHandCapture, tillsWithCardLegs, daySummary } from "./todaysArrivals";
import { captureableCards, cardsBySection, takesPhoto, typesTotal } from "./terminalRegistry";
import { useMySections } from "../../utils/useMySections";
import TerminalSettings from "./TerminalSettings";
import { takeAssignRequest } from "./portalAssign";
import { FONT } from "./cardReconStyles";
/*@engine*/
import {
  dayLabel, useCardReconEngine,
} from "./CardReconScreen.engine.jsx";
/*@engine end*/
/*@lifted core1: cardBatchCaptureFn, INTAKE_FEED_SIZE, DAY_ROLL_MS (CardReconScreen.engine.jsx)*/

// ── SKIN ─────────────────────────────────────────────────────────────────────
// Its own, not the old screen's: that palette was built for a stack of dense
// panels. This is four rows and a lot of air.
const T = {
  page: { minHeight: "100vh", background: "#05070D", color: "#E9EEFF", fontFamily: FONT,
          padding: "14px 16px 56px", maxWidth: 520, margin: "0 auto" },
  back: { appearance: "none", border: 0, background: "transparent", color: "rgba(233,238,255,.5)",
          fontFamily: FONT, fontSize: 15, fontWeight: 600, padding: "8px 4px", margin: "0 0 18px -4px",
          cursor: "pointer", minHeight: 44, display: "block" },
  h1: { fontSize: 27, fontWeight: 700, letterSpacing: "-0.5px", margin: 0 },
  titleRow: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 },
  gear: { appearance: "none", border: 0, background: "transparent", cursor: "pointer", width: 44, height: 44,
          margin: "-6px -10px 0 0", display: "flex", alignItems: "center", justifyContent: "center",
          color: "rgba(233,238,255,.55)" },
  cardStatic: { cursor: "default" },
  // A section's name above its tills — drawn only when two sections are on screen.
  section: { fontSize: 12.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase",
             color: "rgba(233,238,255,.42)", margin: "10px 2px -2px" },
  day: { fontSize: 14, color: "rgba(233,238,255,.42)", marginTop: 5, letterSpacing: "-0.1px" },
  list: { marginTop: 30, display: "grid", gap: 12 },
  card: { position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between",
          gap: 14, minHeight: 78, padding: "0 20px", borderRadius: 18, cursor: "pointer",
          background: "rgba(255,255,255,.045)", border: "1px solid rgba(255,255,255,.075)",
          WebkitTapHighlightColor: "transparent" },
  cardDone: { background: "rgba(52,199,89,.07)", border: "1px solid rgba(52,199,89,.22)" },
  cardBusy: { background: "rgba(255,255,255,.03)", border: "1px solid rgba(255,255,255,.06)", cursor: "default" },
  name: { fontSize: 17.5, fontWeight: 600, letterSpacing: "-0.2px", color: "#E9EEFF" },
  // The line under the date: "Waiting for 4 · 2 clean" / "All 6 clean".
  summary: { fontSize: 15, fontWeight: 600, color: "rgba(233,238,255,.72)", marginTop: 10, letterSpacing: "-0.1px" },
  summaryDone: { color: "#54D97F" },
  // Under a card whose till took no card today.
  noCard: { fontSize: 13, color: "rgba(233,238,255,.45)", margin: "-4px 4px 0" },
  tick: { width: 27, height: 27, borderRadius: 999, background: "rgba(52,199,89,.16)", color: "#54D97F",
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 800 },
  camera: { opacity: 0.3, display: "block" },
  working: { fontSize: 14, fontWeight: 500, color: "rgba(233,238,255,.45)" },
  fail: { fontSize: 13.5, lineHeight: 1.5, color: "#FFB3B3", background: "rgba(255,107,107,.07)",
          border: "1px solid rgba(255,107,107,.28)", borderRadius: 14, padding: "12px 14px", marginTop: -4 },
  again: { appearance: "none", width: "100%", minHeight: 46, marginTop: -2, borderRadius: 14, cursor: "pointer",
           fontFamily: FONT, fontSize: 14.5, fontWeight: 600, color: "rgba(233,238,255,.8)",
           background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.14)" },
  quiet: { fontSize: 13, color: "rgba(233,238,255,.35)", lineHeight: 1.55, marginTop: 26 },
  // Rendered, not display:none. A file input the browser has laid out is one
  // its label can always open; display:none inputs are the thing phone browsers
  // and webviews quietly refuse to activate.
  input: { position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" },
  // The card as a tap target: a <button> that looks exactly like the card did.
  cardButton: { appearance: "none", width: "100%", textAlign: "left", fontFamily: FONT, color: "inherit",
                font: "inherit" },
  // The chooser and the typed-total panel: under the tapped card only.
  sheet: { display: "grid", gap: 8, marginTop: -4, padding: 12, borderRadius: 16,
           background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.1)" },
  option: { position: "relative", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 48,
            padding: "0 14px", borderRadius: 12, cursor: "pointer", appearance: "none", fontFamily: FONT,
            fontSize: 15, fontWeight: 600, color: "#E9EEFF", background: "rgba(255,255,255,.06)",
            border: "1px solid rgba(255,255,255,.14)", width: "100%", boxSizing: "border-box", minWidth: 0,
            textAlign: "center" },
  sheetCancel: { appearance: "none", border: 0, background: "transparent", cursor: "pointer", fontFamily: FONT,
                 fontSize: 14, color: "rgba(233,238,255,.55)", minHeight: 40 },
  step: { fontSize: 12.5, fontWeight: 700, letterSpacing: "0.02em", color: "rgba(233,238,255,.5)", marginTop: 2 },
  pair: { display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 8 },
  attached: { display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 44,
              fontSize: 14.5, fontWeight: 600, color: "#54D97F" },
  replace: { position: "relative", cursor: "pointer", fontSize: 13.5, fontWeight: 600, color: "rgba(233,238,255,.7)",
             padding: "8px 4px" },
  typeInput: { boxSizing: "border-box", width: "100%", minWidth: 0, minHeight: 48, borderRadius: 12, padding: "0 12px", fontFamily: FONT, fontSize: 17,
               color: "#E9EEFF", background: "rgba(0,0,0,.25)", border: "1px solid rgba(255,255,255,.14)" },
  submit: { appearance: "none", boxSizing: "border-box", width: "100%", minHeight: 50, borderRadius: 12, cursor: "pointer", fontFamily: FONT, fontSize: 16,
            fontWeight: 700, color: "#05070D", background: "#54D97F", border: 0, marginTop: 4 },
  submitOff: { opacity: 0.35, cursor: "default" },
  // What Submit is waiting for, said in words — a grey button alone did not.
  waiting: { fontSize: 13, fontWeight: 600, color: "#FFD479", textAlign: "center" },
  // "Received" — the whole of what a manager is told about a photographed slip.
  received: { fontSize: 13, fontWeight: 600, color: "#9BE7A7", padding: "2px 4px 6px" },
  typeNote: { fontSize: 12.5, lineHeight: 1.5, color: "rgba(233,238,255,.5)" },
  // The typed-total card's hint, where the camera glyph sits on the others.
  // Words rather than a glyph: there is no icon for "type a number" that a
  // manager reads correctly at arm's length, and the quiet grey keeps it at the
  // same weight as the camera it stands in for — a prompt, never an alarm.
  typedHint: { fontSize: 13, fontWeight: 600, color: "rgba(233,238,255,.4)", whiteSpace: "nowrap" },
};
/*@lifted core2: reasonOf (CardReconScreen.engine.jsx)*/

/** The only ornament on the screen: a quiet camera on a till with nothing in. */
function CameraGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#E9EEFF"
         strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"
         style={T.camera} aria-hidden="true">
      <path d="M4 8.5h3l1.5-2h7L17 8.5h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.5" r="3.2" />
    </svg>
  );
}

/** Owner-only: the way into the terminal settings. */
function GearGlyph() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </svg>
  );
}
/*@lifted core3: dayLabel (CardReconScreen.engine.jsx)*/

export default function CardReconScreen({ onExit }) {/*@lifted useCardReconEngine (CardReconScreen.engine.jsx)*/
  const {
    isOwner, assignTid, settingsOpen, setSettingsOpen, terminals, intake, nowMs, received, work, lastPhoto, lastTyped, chooserFor, setChooserFor, typed,
    setTyped, attaching, cardGroups, terminalList, arrived, refused, summary, send, onPick, onTypedPhoto, submitTyped, submitTypedOnly,
  } = useCardReconEngine({ onExit });/*@back*/

  return (
    <div style={T.page}>
      <button onClick={onExit} style={T.back}>← Home</button>
      <div style={T.titleRow}>
        <h1 style={T.h1}>Card machines</h1>
        {isOwner && !settingsOpen && (
          <button style={T.gear} aria-label="Terminal settings" onClick={() => setSettingsOpen(true)}>
            <GearGlyph />
          </button>
        )}
      </div>
      <div style={T.day}>{dayLabel(nowMs)}</div>
      {!settingsOpen && summary.line && (
        <div style={{ ...T.summary, ...(summary.waiting === 0 ? T.summaryDone : null) }} aria-live="polite">{summary.line}</div>
      )}

      {isOwner && settingsOpen && (
        <TerminalSettings terminals={terminals} assignTid={assignTid} onClose={() => setSettingsOpen(false)} />
      )}

      {!settingsOpen && <div style={T.list}>
        {terminals === null && <div style={T.quiet}>Loading…</div>}
        {terminals !== null && terminalList.length === 0 && captureableCards(terminals).length === 0 && (
          <div style={T.quiet}>
            No card machines are registered yet. An admin maps each machine to its till under
            /config/cardTerminals before slips can be captured.
          </div>
        )}
        {/* Machines exist, none of them in this viewer's section — a different
            sentence, because "none registered" would send them to Junid for a
            setup that is already done. */}
        {terminals !== null && terminalList.length === 0 && captureableCards(terminals).length > 0 && (
          <div style={T.quiet}>
            There are no card machines in your section yet. Junid adds them in Card machines → settings.
          </div>
        )}
        {terminalList.map((t) => {
          // The section heading, above the FIRST card of each group — and only
          // when there is more than one group, so a one-section viewer sees the
          // plain list.
          const group = cardGroups.length > 1 ? cardGroups.find((g) => g.cards[0] === t) : null;
          const state = work[t.tid] || {};
          const busy = state.phase === "busy";
          // DONE = its report is in. A till with no card sale in POS is NOT
          // done: the machine's report (or a slip saying R0) still has to say
          // so — Junid, 16 Oct 2026. It only gets a quiet note.
          const noCard = summary.byTid.get(t.tid) === "no-card";
          const done = arrived.has(t.tid);
          // AN EMAIL-ONLY TILL HAS NO CAMERA — set in the terminal settings.
          // Its card is the tick and nothing else: no input, nothing to tap.
          const camera = takesPhoto(t);
          // A TYPED-TOTAL TILL HAS NO CAMERA EITHER, but it is not silent: it
          // is tappable, and what opens is one box for the figure. The two are
          // mutually exclusive by construction (terminalRegistry.js), so a card
          // can never offer both a camera and a figure box.
          const typedOnly = typesTotal(t);
          const cardStyle = { ...T.card, ...(done ? T.cardDone : null), ...(busy ? T.cardBusy : null) };
          const face = (
            <>
              <span style={T.name}>{t.label || `${t.storeId} · ${t.tillId}`}</span>
              {busy ? <span style={T.working}>{state.sending ? "Sending…" : "Reading…"}</span>
                /* A photo is RECEIVED, not yet read — the tick says so, and
                   says nothing about whether it read (that is Junid's). */
                : done ? <span style={T.tick} aria-label={received.has(t.tid) ? "today's slip is received" : "today's report is in"}>✓</span>
                /* Quiet on purpose: a till with nothing in raises no alarm,
                   only the hint that a photo is what it takes. Drawn rather
                   than typed — an emoji renders as a grey smudge at this
                   opacity, and differently on every handset. */
                : camera ? <CameraGlyph />
                /* A typed-total till says what it wants, because a camera
                   glyph would be a lie and a blank card reads as "nothing to
                   do here" — the one thing it must not say. */
                : typedOnly ? <span style={T.typedHint}>{isOwner ? "Type total" : "Junid enters this"}</span> : null}
            </>
          );
          return (
            <React.Fragment key={t.tid}>
              {group && group.name && <div style={T.section} data-section-heading={group.section}>{group.name}</div>}
              {camera ? (
                <button type="button" style={{ ...cardStyle, ...T.cardButton }} disabled={busy}
                        aria-expanded={chooserFor === t.tid}
                        onClick={() => { setTyped(null); setChooserFor(chooserFor === t.tid ? null : t.tid); }}>
                  {face}
                </button>
              ) : typedOnly && isOwner ? (
                <button type="button" style={{ ...cardStyle, ...T.cardButton }} disabled={busy}
                        aria-expanded={!!typed && typed.tid === t.tid}
                        onClick={() => { setChooserFor(null);
                          setTyped((prev) => (prev && prev.tid === t.tid ? null : { tid: t.tid, photo: null, text: "" })); }}>
                  {face}
                </button>
              ) : (
                <div style={{ ...cardStyle, ...T.cardStatic }}>{face}</div>
              )}
              {noCard && !busy && state.phase !== "failed" && (
                <div style={T.noCard}>No card sales in POS today — its report still counts (R0 is fine).</div>
              )}
              {state.phase === "received" && <div style={T.received} role="status">Received</div>}
              {state.phase === "failed" && <div style={T.fail}>{state.reason}</div>}
              {/* The mailbox's own refusal, when this card has no capture of
                  its own on screen to say something more current. */}
              {state.phase !== "failed" && !done && refused.has(t.tid) && (
                <div style={T.fail}>
                  Its emailed report arrived today and was not recorded. {refused.get(t.tid)}
                </div>
              )}
              {state.phase === "failed" && state.canReplace && !typedOnly && lastPhoto.current[t.tid] && (
                <button style={T.again}
                        onClick={() => send(t.tid, lastPhoto.current[t.tid], true, lastTyped.current[t.tid])}>
                  Replace the earlier capture
                </button>
              )}
              {/* The same way out on the typed path: there is no photo to carry
                  over, only the figure that was just refused as a second entry
                  for today. Resent as a replacement, it supersedes the first —
                  both records are kept, as the server's own sentence says. */}
              {state.phase === "failed" && state.canReplace && typedOnly && lastTyped.current[t.tid] && (
                <button style={T.again} onClick={() => submitTypedOnly(t.tid, true)}>
                  Replace today's typed total
                </button>
              )}
              {/* THE CHOOSER — only under the card that was tapped. Each photo
                  option is a <label> around its own input: see the header on
                  why the picker is never opened by ref.click(). */}
              {camera && !busy && chooserFor === t.tid && (
                <div style={T.sheet} data-testid="capture-chooser">
                  <label style={T.option}>
                    <input type="file" accept="image/*" capture="environment" style={T.input}
                           onChange={onPick(t.tid)} />
                    Photograph the slip
                  </label>
                  <label style={T.option}>
                    <input type="file" accept="image/*" style={T.input} onChange={onPick(t.tid)} />
                    Choose from gallery / file
                  </label>
                  {/* JUNID ONLY. Never offered to anyone else, and refused by
                      the server for anyone else regardless. */}
                  {isOwner && (
                    <button type="button" style={T.option}
                            onClick={() => { setChooserFor(null); setTyped({ tid: t.tid, photo: null, text: "" }); }}>
                      Type the total
                    </button>
                  )}
                  <button type="button" style={T.sheetCancel} onClick={() => setChooserFor(null)}>Cancel</button>
                </div>
              )}
              {/* A TYPED-TOTAL MACHINE — one box, one button, no photo step.
                  JUNID ONLY again (7 Oct 2026: "Staff never type numbers").
                  Everyone else sees the card and who enters it, and nothing to
                  tap; an evening he is not here is entered later from the POS
                  report. The server holds the same line. */}
              {typedOnly && isOwner && typed && typed.tid === t.tid && (
                <div style={T.sheet} data-testid="typed-only">
                  <div style={T.step}>Total on the machine</div>
                  <input style={T.typeInput} inputMode="decimal" autoComplete="off" enterKeyHint="done"
                         aria-label={`Total for ${t.label || t.tid}, typed by hand`}
                         placeholder="e.g. 2,250.00" value={typed.text} disabled={busy}
                         onChange={(e) => { const v = e.target.value; setTyped((prev) => (prev ? { ...prev, text: v } : prev)); }} />
                  <button type="button" style={{ ...T.submit, ...(typed.text.trim() && !busy ? null : T.submitOff) }}
                          disabled={!typed.text.trim() || busy}
                          onClick={() => submitTypedOnly(t.tid)}>
                    {busy ? "Sending…" : "Submit"}
                  </button>
                  {!busy && !typed.text.trim() && (
                    <div style={T.waiting} role="status">Type the total to submit.</div>
                  )}
                  <button type="button" style={T.sheetCancel} disabled={busy} onClick={() => setTyped(null)}>Cancel</button>
                  <div style={T.typeNote}>
                    This machine has no slip to photograph, so the figure is the whole record.
                    It is kept against your name, and the period it covers runs from the last
                    time this machine was captured until now.
                  </div>
                </div>
              )}
              {/* THE TYPED TOTAL — photo first, then the figure, then Submit. */}
              {isOwner && camera && typed && typed.tid === t.tid && (
                <div style={T.sheet} data-testid="typed-total">
                  <div style={T.step}>1 · Photo of the slip</div>
                  {typed.photo ? (
                    <div style={T.attached}>
                      <span>✓ Photo attached</span>
                      <label style={T.replace}>
                        <input type="file" accept="image/*" style={T.input} disabled={busy}
                               onChange={onTypedPhoto(t.tid)} />
                        Replace
                      </label>
                    </div>
                  ) : attaching ? (
                    <div style={T.attached}>Attaching…</div>
                  ) : (
                    <div style={T.pair}>
                      <label style={T.option}>
                        <input type="file" accept="image/*" capture="environment" style={T.input}
                               onChange={onTypedPhoto(t.tid)} />
                        Take photo
                      </label>
                      <label style={T.option}>
                        <input type="file" accept="image/*" style={T.input} onChange={onTypedPhoto(t.tid)} />
                        Choose file
                      </label>
                    </div>
                  )}
                  <div style={T.step}>2 · Total</div>
                  <input style={T.typeInput} inputMode="decimal" autoComplete="off" enterKeyHint="done"
                         aria-label={`Total for ${t.label || t.tid}, typed by hand`}
                         placeholder="e.g. 12,345.67" value={typed.text} disabled={busy}
                         onChange={(e) => { const v = e.target.value; setTyped((prev) => (prev ? { ...prev, text: v } : prev)); }} />
                  <button type="button" style={{ ...T.submit, ...(typed.photo && typed.text.trim() && !busy ? null : T.submitOff) }}
                          disabled={!typed.photo || !typed.text.trim() || busy || attaching}
                          onClick={submitTyped}>
                    {busy ? "Sending…" : "Submit"}
                  </button>
                  {!busy && !attaching && (!typed.photo || !typed.text.trim()) && (
                    <div style={T.waiting} role="status">
                      {!typed.photo && !typed.text.trim() ? "Add the slip photo and type the total to submit."
                        : !typed.photo ? "Add the slip photo (step 1) to submit."
                        : "Type the total (step 2) to submit."}
                    </div>
                  )}
                  <button type="button" style={T.sheetCancel} disabled={busy} onClick={() => setTyped(null)}>Cancel</button>
                  <div style={T.typeNote}>
                    Recorded as typed by you. The report marks this batch as declared by hand.
                  </div>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </div>}

      {/* A read that was DENIED is not an empty feed, and must never be shown as
          one: without the mailbox we cannot say whether the three that email
          have reported, and a missing tick would read as "it never arrived". */}
      {intake === null && (
        <div style={T.quiet}>
          What has arrived by email cannot be read right now, so those ticks may be missing.
        </div>
      )}
    </div>
  );
}
