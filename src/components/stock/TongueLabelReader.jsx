// ─── TONGUE LABEL READER + LABEL CAMERA — the ONE label capture, shared ──────
// Extracted from HubCleanup.jsx (owner fix 4, 2026-08-06) so the ASSISTANT
// view can reuse the identical pipeline: three-frame burst capture, QR/
// DataMatrix first, the readStyleCodeLabel OCR funnel (image-hash cached
// server-side — a retake re-bills nothing), format codes preferred, token
// readings for the alias store. ONE implementation, FIVE consumers: register
// (HubCleanup RegisterPanel), count (HubCleanup), the merge target picker
// (MergeProducts), the assistant product finder (App AssistantLabelFinder) and
// add-product intake (admin StyleCodeGate) — src/labelReaderSurfaces.test.jsx
// pins that no surface grows a second copy.
//
// THE READER NEVER ASKS WHICH CODE (owner spec 2026-08-23). A label is a SET of
// tokens; every one is handed to the consumer in `allCodes` (codes) and
// `tokens` (the label's wording). When the server offers no pick, the head of
// the set is chosen by the deterministic rule in utils/labelPrimary.js and
// announced with override chips — a tap still teaches the layout rule, but the
// flow never waits for one.

import React, { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { Html5Qrcode } from "html5-qrcode";
import { prepareLabelPhoto } from "../../utils/labelPhoto";
import { formatStyleCodeForDisplay } from "../../utils/styleCode";
import { interpretLabelScan } from "../../utils/labelScan";
import { mergeFrameTokens } from "../../utils/labelFrames";
import { chooseFromLabelRead } from "./hubCleanupCore";
import { learnLabelLayout } from "./hubCleanupStore";
import { FONT, bBlue, bGray, bGhost, input } from "./ui";
/*@engine*/
import {
  cameraStreamAvailable, useLabelCameraEngine, useTongueLabelEngine,
} from "./TongueLabelReader.engine.jsx";
export {
  cameraStreamAvailable,
} from "./TongueLabelReader.engine.jsx";
/*@engine end*/
/*@lifted core1: readStyleCodeLabelFn, qrReaderSeq, cameraStreamAvailable (TongueLabelReader.engine.jsx)*/

function BigButton({ children, onClick, tone = "blue", disabled, style }) {
  const tones = {
    blue: { background: "rgba(74,127,255,.18)", border: "2px solid rgba(74,127,255,.55)", color: "#D7E3FF" },
    green: { background: "rgba(74,222,128,.18)", border: "2px solid rgba(74,222,128,.6)", color: "#B7F0CC" },
    ghost: { background: "rgba(255,255,255,.04)", border: "1px solid rgba(255,255,255,.16)", color: "rgba(233,238,255,.75)" },
  };
  return (
    <button type="button" disabled={disabled} onClick={onClick}
      style={{ width: "100%", minHeight: 58, borderRadius: 15, fontSize: 17, fontWeight: 800, fontFamily: FONT,
               cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
               ...tones[tone], ...style }}>
      {children}
    </button>
  );
}

// ─── LABEL CAMERA — three frames, not one ────────────────────────────────────
// Most OCR variance is single-frame noise, so the capture grabs THREE frames
// ~350ms apart in one press and the reader keeps only tokens seen in at least
// two (utils/labelFrames.js). Each frame is downscaled to ≤1024px before
// upload (same budget as prepareLabelPhoto) and the server caches per frame's
// image hash — so the three frames cost at most three vision calls ONCE, and
// a retake of any identical frame re-bills nothing.
// The COPY is a prop with the tongue-label wording as its default, because the
// same pipeline now serves a second subject: the printed barcode on a perfume
// box. Telling an operator to "fold the tongue forward" while they hold a
// perfume carton is how a shared component teaches people to distrust it. The
// mechanism — three frames, downscale, stream teardown, single-photo fallback —
// is untouched and stays in ONE place.
export function LabelCamera({
  onFrames, onFallback, onClose,
  title = "The label inside the tongue",
  hint = "Fold the tongue forward and fill the frame with the printed label. One press takes three quick frames.",
  shootLabel = "◉ Capture the label",
}) {/*@lifted useLabelCameraEngine (TongueLabelReader.engine.jsx)*/
  const {
    videoRef, error, shooting, shoot,
  } = useLabelCameraEngine({ onFrames, onFallback, onClose, title, hint, shootLabel });/*@back*/

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.96)", display: "flex", flexDirection: "column", paddingTop: "env(safe-area-inset-top, 0px)", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 18px", color: "#fff" }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>{title}</div>
        <button onClick={onClose} style={{ ...bGhost, padding: "10px 16px", fontSize: 13 }}>Close</button>
      </div>
      {error ? (
        <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div style={{ textAlign: "center", maxWidth: 320 }}>
            <div style={{ color: "#FF9B9B", fontSize: 14, lineHeight: 1.5, marginBottom: 14 }}>
              Camera stream unavailable — take a single photo instead.
            </div>
            <button onClick={onFallback} style={{ ...bBlue, minHeight: 50, padding: "0 20px", fontSize: 14 }}>📷 Take one photo</button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
            <video ref={videoRef} playsInline muted style={{ maxWidth: "100%", maxHeight: "100%" }} />
          </div>
          <div style={{ padding: "14px 18px 30px" }}>
            <div style={{ color: "rgba(255,255,255,.6)", fontSize: 12.5, textAlign: "center", marginBottom: 10 }}>
              {hint}
            </div>
            <button onClick={shoot} disabled={shooting}
              style={{ width: "100%", minHeight: 62, borderRadius: 15, fontSize: 17, fontWeight: 800, fontFamily: FONT, cursor: "pointer",
                       background: "rgba(74,127,255,.2)", border: "2px solid rgba(74,127,255,.6)", color: "#D7E3FF",
                       opacity: shooting ? 0.6 : 1 }}>
              {shooting ? "Capturing 3 frames…" : shootLabel}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

// ─── TONGUE LABEL READER — the ONE style-number capture, shared by both passes ─
// Registration and the count bring a shoe's style number in identically: a
// photo of the label INSIDE the tongue goes through the same readStyleCodeLabel
// callable the intake gate uses (client-side downscale via prepareLabelPhoto;
// the server caches on the image-byte hash, so a retake of the same photo
// re-bills no vision call), with typed entry as the always-available fallback.
// Copy is explicit on purpose — the operator must never wonder whether this is
// the shop-barcode scan. It is not.
export function TongueLabelReader({ busy, big = false, onCode, onTokens = null, typed: typedEntry = true }) {/*@lifted useTongueLabelEngine (TongueLabelReader.engine.jsx)*/
  const {
    qrId, reading, readNote, setReadNote, typed, setTyped, cameraOpen, setCameraOpen, fileRef, processFrames, handleLabelPhoto, applyTyped,
  } = useTongueLabelEngine({ busy, big, onCode, onTokens, typed: typedEntry });/*@back*/

  return (
    <div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment"
             onChange={handleLabelPhoto} style={{ display: "none" }} />
      <BigButton tone="blue" disabled={busy || reading}
                 onClick={() => { if (cameraStreamAvailable()) setCameraOpen(true); else if (fileRef.current) fileRef.current.click(); }}
                 style={big ? { minHeight: 84, fontSize: 20 } : { minHeight: 64, fontSize: 17 }}>
        {reading ? "Reading the tongue label…" : "📷 Photograph the tongue label"}
      </BigButton>
      {cameraOpen && (
        <LabelCamera
          onFrames={(frames) => { setCameraOpen(false); processFrames(frames); }}
          onFallback={() => { setCameraOpen(false); fileRef.current && fileRef.current.click(); }}
          onClose={() => setCameraOpen(false)} />
      )}
      <div id={qrId} style={{ display: "none" }} />
      {readNote && (
        <div style={{ marginTop: 10, background: "rgba(251,191,36,.07)", border: "1px solid rgba(251,191,36,.25)",
                      borderRadius: 11, padding: "9px 12px", fontSize: 12.5, color: "#FDE9B0" }}>
          {readNote.text}

          {readNote.options && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginTop: 8 }}>
              {readNote.options.map((c) => (
                <button key={c} type="button"
                  onClick={() => {
                    const f = formatStyleCodeForDisplay(c);
                    if (!f) { setReadNote({ text: "That one isn't a style number — type it from the label instead." }); return; }
                    // The tap is the human's answer for this LAYOUT — record it
                    // so the same question is not asked twice (best-effort:
                    // read-only roles may not be allowed to teach, and a failed
                    // lesson must never block the read itself).
                    if (readNote.candidates && readNote.candidates.length > 1) {
                      learnLabelLayout({ codes: readNote.candidates, chosenCode: c }).catch(() => {});
                    }
                    setReadNote(null);
                    // The SAME meta the head-of-set call carried — an override
                    // must never cost the intake gate its colourway/UPC evidence.
                    onCode(f, {
                      source: "label", labelPhoto: readNote.labelPhoto || null,
                      allCodes: readNote.candidates || null, auto: false, autoSource: "override",
                      modelName: readNote.modelName || null,
                      tokens: readNote.tokens || null,
                      colorway: readNote.colorway || null,
                      upc: readNote.upc || null,
                      tokensAgreed: false,
                    });
                  }}
                  style={{ ...bBlue, fontSize: 13.5, minHeight: 42, fontVariantNumeric: "tabular-nums" }}>{c}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* Typed entry is the LAST-RESORT escape hatch (tier 4) — never the
          design. A host that already owns a code field (the intake gate)
          passes typed={false} so the screen never shows two of them. */}
      {typedEntry && (
        <form onSubmit={(e) => { e.preventDefault(); applyTyped(); }}
              style={{ display: "flex", gap: 8, marginTop: 10 }}>
          <input value={typed} onChange={(e) => setTyped(e.target.value)}
                 placeholder="…or type the style number, e.g. CT8527-016"
                 style={{ ...input, flex: 1, minHeight: 48, fontSize: 15 }} />
          <button type="submit" disabled={!typed.trim() || reading || busy} style={{ ...bGray, minHeight: 48, padding: "0 16px" }}>Set</button>
        </form>
      )}
    </div>
  );
}


