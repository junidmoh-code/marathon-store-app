// ─── DISPLAY CHECKS — CONFIRM SHEET (PR 7, the write path) ────────────────────
// The bottom sheet a staff member gets when they tap "Check Display" on an
// outstanding card. Two results, NO PIN (the server stamps the logged-in user):
//   • Display Confirmed   → result "confirmed"
//   • No Stock Available  → result "no_stock"
// Both call the server-authoritative completeDisplayCheck callable — the client
// never writes the completion itself. If a no-stock close is contradicted by
// inventory (stock > 0), the server SOFT-BLOCKS it and returns needsOverride;
// the sheet replaces its body in place with the contradiction ("inventory shows
// N × size — check the shelf again") and only re-calls with override:true if the
// staff member insists ("Still not there"). The number is the voice (§8.7).
//
// A WEBSITE ORDER PICK (kind "online_pick") gets its own two results instead:
//   • Handed to packer → result "handed"
//   • Not found        → result "not_found"
// Same callable; the server refuses a display verdict on a pick (and the
// reverse), never soft-blocks a "Not found", and flips the order line itself.
//
// On success the sheet closes; the feed's live listener moves the card out of
// Outstanding into Completed on its own — nothing to refetch.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { FONT, MONO, BLUE, AMBER, INK, PANEL, META } from "./tokens";
import { formatSaTime, isOnlinePick } from "./feedModel";
import { OnlineBadge, CheckProperlyBanner } from "./CheckCard";
import { PACKER_INSTRUCTION } from "../../utils/onlineOrders";
import StyleCodeCapture from "./StyleCodeCapture";
import { PrimaryPhoto } from "../../components/shared/PrimaryPhoto.jsx";
/*@engine*/
import {
  useCheckSheetEngine,
} from "./CheckSheet.engine.jsx";
/*@engine end*/
/*@lifted core1: completeDisplayCheck, FOCUSABLE, useIsWide (CheckSheet.engine.jsx)*/

export default function CheckSheet({ store, check, onClose, styleCodeProgress, product }) {/*@lifted useCheckSheetEngine (CheckSheet.engine.jsx)*/
  const {
    busy, error, override, setOverride, wide, sheetRef, name, size, soldAt, online, complete, btn,
  } = useCheckSheetEngine({ store, check, onClose, styleCodeProgress, product });/*@back*/

  return (
    <div
      onClick={busy ? undefined : onClose}
      style={{ position: "fixed", inset: 0, zIndex: 60, background: "rgba(0,0,0,.6)",
               display: "flex", alignItems: wide ? "center" : "flex-end", justifyContent: "center",
               padding: wide ? 20 : 0, boxSizing: "border-box",
               backdropFilter: "blur(3px)", WebkitBackdropFilter: "blur(3px)" }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Complete display check: ${name}`}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{ ...PANEL, background: "rgba(14,16,22,.94)", width: "100%", maxWidth: 520,
                 borderRadius: wide ? 20 : "20px 20px 0 0", padding: 20, display: "flex",
                 flexDirection: "column", gap: 16, maxHeight: "88vh", overflowY: "auto", outline: "none" }}
      >
        {/* Header: product identity */}
        <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
          <div style={{ width: 72, height: 72, flexShrink: 0, borderRadius: 12, overflow: "hidden",
                        background: "rgba(255,255,255,.05)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <PrimaryPhoto product={product} productId={check.productId} snapshot={check.photoUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }}
              fallback={<span style={{ ...META, fontSize: 9 }}>NO IMAGE</span>} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontFamily: FONT, fontSize: 17, fontWeight: 720, color: INK, lineHeight: 1.2 }}>{name}</div>
            <div style={{ ...META, fontSize: 11, marginTop: 4, display: "flex", gap: 10 }}>
              {size && <span style={{ fontFamily: MONO }}>{size}</span>}
              {!online && soldAt && <span>SOLD {soldAt}</span>}
            </div>
            {online && <div style={{ marginTop: 8 }}><OnlineBadge record={check} /></div>}
          </div>
        </div>

        {error && (
          <div style={{ ...META, color: AMBER, fontSize: 11, letterSpacing: "0.08em" }}>{String(error).toUpperCase()}</div>
        )}

        {/* ── OPTIONAL STYLE-CODE CAPTURE ────────────────────────────────────
            Here because this is the moment staff are physically holding the
            shoe. It NEVER blocks the display check: it is collapsed by default,
            it enqueues independently, and ignoring it costs nothing. A failed
            capture cannot cost someone their confirmation, and a failed
            confirmation cannot lose their code. */}
        {check.productId && !override && (
          <StyleCodeCapture
            productId={check.productId}
            productName={name}
            existingCode={product && product.styleCodeNormalised}
            progress={styleCodeProgress}
          />
        )}

        {online && check.checkProperly === true && <CheckProperlyBanner />}

        {online && (
          <div style={{ fontFamily: FONT, fontSize: 15, fontWeight: 700, color: "#4ACA7A", border: "1px solid rgba(74,202,122,.35)",
                        background: "rgba(74,202,122,.08)", borderRadius: 12, padding: "12px 14px" }}>
            {PACKER_INSTRUCTION}
          </div>
        )}

        {online ? (
          // ── A website order pick: its own two results ──
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <button type="button" disabled={busy} onClick={() => complete("handed")} style={btn("#4ACA7A", "#04140a")}>
              Handed to packer
            </button>
            <button type="button" disabled={busy} onClick={() => complete("not_found")}
                    style={btn("rgba(255,255,255,.06)", INK)}>
              Not found
            </button>
            <button type="button" disabled={busy} onClick={onClose}
                    style={{ ...META, fontSize: 11, background: "none", border: "none",
                             color: "rgba(233,238,255,.4)", cursor: busy ? "default" : "pointer", padding: "8px" }}>
              Cancel
            </button>
          </div>
        ) : override ? (
          // ── Soft-block: the system contradicts the no-stock claim, calmly ──
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ border: `1px solid ${AMBER}`, borderRadius: 14, padding: "16px 16px",
                          background: "rgba(232,165,74,.08)" }}>
              <div style={{ ...META, color: AMBER, fontSize: 12, letterSpacing: "0.1em" }}>INVENTORY SHOWS {override.stockQty} × {size || "—"}</div>
              <div style={{ fontFamily: FONT, fontSize: 15, color: INK, marginTop: 6 }}>Check the shelf again.</div>
            </div>
            <button type="button" disabled={busy} onClick={() => setOverride(null)} style={btn(BLUE, "#04102e")}>
              Check again
            </button>
            <button type="button" disabled={busy} onClick={() => complete("no_stock", true)}
                    style={{ ...META, fontSize: 12, letterSpacing: "0.1em", background: "none",
                             border: "none", color: "rgba(233,238,255,.5)", cursor: busy ? "default" : "pointer",
                             padding: "6px", textDecoration: "underline" }}>
              Still not there — record no stock
            </button>
          </div>
        ) : (
          // ── The two results ──
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <button type="button" disabled={busy} onClick={() => complete("confirmed")} style={btn(BLUE, "#04102e")}>
              Display Confirmed
            </button>
            <button type="button" disabled={busy} onClick={() => complete("no_stock")}
                    style={btn("rgba(255,255,255,.06)", INK)}>
              No Stock Available
            </button>
            <button type="button" disabled={busy} onClick={onClose}
                    style={{ ...META, fontSize: 11, background: "none", border: "none",
                             color: "rgba(233,238,255,.4)", cursor: busy ? "default" : "pointer", padding: "8px" }}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
