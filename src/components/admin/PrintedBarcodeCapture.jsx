// ─── PRINTED BARCODE CAPTURE — perfume keeps the code it already has ─────────
// Every perfume arrives with a real EAN-13 already printed on its box, and
// those codes are consistent across the stock. Minting a shop code for one is
// wasted work: a number to reserve, a label to print, a label to stick, and a
// second identity to reconcile forever after. So for perfume the barcode step
// asks the operator to photograph the code that is already there.
//
// ── THE LADDER, HARDEST-EVIDENCE FIRST ───────────────────────────────────────
//   1. DECODE the bar pattern (utils/barcodeDecode.js — client-side ZXing via
//      the html5-qrcode already in the bundle). Deterministic: a decode either
//      satisfies the symbology's check digit or it does not.
//   2. If no frame decodes, OCR the digits printed under the symbol, through
//      the SAME readStyleCodeLabel callable the tongue label uses — cached on
//      the image hash, so a retake re-bills nothing.
//   3. Manual typing, always available, never gated on the other two failing.
//
// Every rung ends at the same gate: normalisePrintedBarcode(). A code that
// fails its check digit is REFUSED whatever produced it, including a human
// typing it, and is never written.
//
// ── AND WHY IT IS NEVER A DEAD END ───────────────────────────────────────────
// A scuffed, wrapped or reprinted box happens. One deliberate tap falls back to
// the ordinary auto-generated shop barcode, so an operator is never stranded
// holding stock they cannot enter. It is a tap, not a timeout — the fallback
// has to be a decision somebody made.

import React, { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { LabelCamera } from "../stock/TongueLabelReader";
import { prepareLabelPhoto } from "../../utils/labelPhoto";
import { decodeFrames, readPrintedDigits } from "../../utils/barcodeDecode";
import {
  normalisePrintedBarcode,
  PRINTED_ALREADY, PRINTED_CONFLICT, PRINTED_SIZE_MISMATCH, PRINTED_INVALID,
} from "../../utils/eanBarcode";
import { inspectPrintedBarcode } from "../stock/printedBarcodeStore";
import { FONT, bBlue, bGray, bGhost, input, GREEN, RED } from "../stock/ui";
/*@engine*/
import {
  usePrintedBarcodeEngine,
} from "./PrintedBarcodeCapture.engine.jsx";
/*@engine end*/
/*@lifted core1: readStyleCodeLabelFn (PrintedBarcodeCapture.engine.jsx)*/

// Group the digits the way the box prints them, for the CONFIRMATION display
// only. This is presentation and never touches the stored value — the code is
// stored and indexed as bare digits, always.
export function groupForDisplay(code) {
  const s = String(code || "");
  if (s.length === 13) return `${s.slice(0, 1)} ${s.slice(1, 7)} ${s.slice(7, 13)}`;
  if (s.length === 12) return `${s.slice(0, 1)} ${s.slice(1, 6)} ${s.slice(6, 11)} ${s.slice(11)}`;
  if (s.length === 8) return `${s.slice(0, 4)} ${s.slice(4)}`;
  return s;
}

function Note({ tone = "amber", children }) {
  const tones = {
    amber: { bg: "rgba(251,191,36,.07)", border: "rgba(251,191,36,.25)", color: "#FDE9B0" },
    red: { bg: "rgba(248,113,113,.09)", border: "rgba(248,113,113,.4)", color: "#FFC9C9" },
    green: { bg: "rgba(74,222,128,.08)", border: "rgba(74,222,128,.3)", color: "#B7F0CC" },
  }[tone];
  return (
    <div style={{ marginTop: 10, background: tones.bg, border: `1px solid ${tones.border}`,
                  borderRadius: 11, padding: "10px 12px", fontSize: 12.5, color: tones.color, lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

/**
 * @param {string|null} productId   the product being captured for; null while
 *                                  creating one that does not exist yet.
 * @param {Array}       products    catalogue, to NAME a conflicting product.
 * @param {string|null} value       the accepted code, held by the parent.
 * @param {function}    onCapture   (code) => void — an accepted, checked code.
 * @param {function}    onClear     drop the captured code (retake).
 * @param {function}    onUseAuto   optional: the deliberate auto-generate tap.
 * @param {boolean}     usingAuto   true once that tap has been made.
 */
export default function PrintedBarcodeCapture({
  productId = null, products = [], value = null,
  onCapture, onClear, onUseAuto = null, usingAuto = false, busy = false,
}) {/*@lifted usePrintedBarcodeEngine (PrintedBarcodeCapture.engine.jsx)*/
  const {
    cameraOpen, setCameraOpen, working, note, setNote, conflict, setConflict, typed, setTyped, fileRef, nameOf, processFrames, handlePhoto, applyTyped,
    label,
  } = usePrintedBarcodeEngine({ productId, products, value, onCapture, onClear, onUseAuto, usingAuto, busy });/*@back*/

  // ── ACCEPTED — shown LARGE, because this number is about to become the
  //    product's identity and the operator's last chance to compare it with
  //    the box is right here.
  if (value && !conflict) {
    return (
      <div>
        <div style={label}>Printed barcode</div>
        <div style={{ background: "rgba(74,222,128,.07)", border: "1px solid rgba(74,222,128,.35)",
                      borderRadius: 14, padding: "16px 14px", textAlign: "center" }}>
          <div style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 26,
                        fontWeight: 800, color: GREEN, letterSpacing: ".06em", fontVariantNumeric: "tabular-nums",
                        wordBreak: "break-all" }}>
            {groupForDisplay(value)}
          </div>
          <div style={{ marginTop: 7, fontSize: 12, color: "rgba(233,238,255,.5)" }}>
            Check this against the box before you continue.
          </div>
        </div>
        {note && <Note tone={note.tone}>{note.text}</Note>}
        <button type="button" disabled={busy} onClick={() => { setNote(null); onClear(); }}
          style={{ ...bGhost, width: "100%", minHeight: 46, marginTop: 10 }}>
          Not this one — photograph it again
        </button>
      </div>
    );
  }

  // ── DUPLICATE — the code is on a DIFFERENT product. Refuse and route. ──────
  if (conflict) {
    return (
      <div>
        <div style={label}>Printed barcode</div>
        <div style={{ background: "rgba(248,113,113,.09)", border: "1px solid rgba(248,113,113,.45)",
                      borderRadius: 14, padding: "14px" }}>
          <div style={{ fontSize: 13.5, fontWeight: 800, color: RED, marginBottom: 6 }}>
            That barcode is already on another product
          </div>
          <div style={{ fontSize: 12.5, color: "#FFC9C9", lineHeight: 1.55 }}>
            <b style={{ fontFamily: "ui-monospace, Menlo, monospace" }}>{conflict.code}</b> points at{" "}
            <b>{nameOf(conflict.otherProductId)}</b>. One printed code belongs to one product, so this is the
            same product already in the catalogue — or the wrong box was photographed.
            {productId
              ? " Check the box, or merge the two records from Stock → Merge Products."
              : " Do not create a second record. Check the box; if it really is this product already, add stock to the existing one instead, or merge the records from Stock → Merge Products."}
          </div>
        </div>
        <button type="button" disabled={busy} onClick={() => { setConflict(null); setNote(null); }}
          style={{ ...bGhost, width: "100%", minHeight: 46, marginTop: 10 }}>
          Photograph a different barcode
        </button>
      </div>
    );
  }

  const busyText = working === "decoding" ? "Reading the barcode…"
    : working === "digits" ? "Reading the printed number…"
    : working === "checking" ? "Checking the barcode index…" : null;

  return (
    <div>
      <div style={label}>Printed barcode</div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment"
             onChange={handlePhoto} style={{ display: "none" }} />
      <button type="button" disabled={busy || !!working} onClick={() => setCameraOpen(true)}
        style={{ ...bBlue, width: "100%", minHeight: 64, fontSize: 16, fontFamily: FONT,
                 opacity: busy || working ? 0.5 : 1, cursor: busy || working ? "not-allowed" : "pointer" }}>
        {busyText || "📷 Photograph the barcode"}
      </button>
      <div style={{ marginTop: 7, fontSize: 11.5, color: "rgba(233,238,255,.42)", lineHeight: 1.45 }}>
        The barcode already printed on the box — not a label you stick on.
      </div>

      {cameraOpen && (
        <LabelCamera
          title="The barcode on the box"
          hint="Fill the frame with the barcode itself, straight on. One press takes three quick frames."
          shootLabel="◉ Capture the barcode"
          onFrames={(frames) => { setCameraOpen(false); processFrames(frames); }}
          onFallback={() => { setCameraOpen(false); fileRef.current && fileRef.current.click(); }}
          onClose={() => setCameraOpen(false)} />
      )}

      {note && <Note tone={note.tone}>{note.text}</Note>}

      <form onSubmit={(e) => { e.preventDefault(); applyTyped(); }}
            style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)}
               aria-label="Printed barcode number from the box"
               inputMode="numeric" placeholder="…or type the number, e.g. 6291106065114"
               style={{ ...input, flex: 1, minHeight: 48, fontSize: 15, fontVariantNumeric: "tabular-nums" }} />
        <button type="submit" disabled={!typed.trim() || !!working || busy}
                style={{ ...bGray, minHeight: 48, padding: "0 16px" }}>Set</button>
      </form>

      {/* THE DELIBERATE FALLBACK — one tap, and it says what it costs. */}
      {onUseAuto && (
        <button type="button" disabled={busy || !!working} onClick={onUseAuto}
          style={{ ...bGhost, width: "100%", minHeight: 46, marginTop: 10, fontSize: 12.5,
                   color: usingAuto ? GREEN : "rgba(233,238,255,.6)" }}>
          {usingAuto
            ? "✓ Using a shop-generated barcode — tap to undo"
            : "Barcode unreadable — generate a shop barcode instead"}
        </button>
      )}
      {usingAuto && (
        <Note tone="amber">
          A shop barcode will be generated on save, and you will need to print and stick a label on the box.
        </Note>
      )}
    </div>
  );
}
