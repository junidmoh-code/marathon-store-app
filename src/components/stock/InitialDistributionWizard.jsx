// ============================================================================
// INITIAL DISTRIBUTION WIZARD
//
// Appears after every receiving event into Central (new product, existing
// product, clothing, shoes) and automates the transfers warehouse staff used
// to create by hand: Central → Marathon PE / Trophy / Pine / Hub 1 / Hub 2.
//
// Three layers, deliberately separated:
//   1. SUGGESTION  — distributionSuggest.js proposes quantities (V1: the
//      standard tables, nothing smarter). The wizard derives its destination
//      list from the suggestion output, so a smarter engine (per-product
//      destination sets included) drops in without touching this file.
//   2. OPERATOR    — this component: destination pills, per-size steppers,
//      live "remaining at Central", over-allocation block. The operator's
//      numbers are final.
//   3. TRANSFER    — the existing applyMovement engine, one `transfer_out`
//      per line, byte-for-byte the manual Transfer idiom: deterministic
//      movementIds via transferMovementId (retry-safe), a shared
//      link.transferId batch, ledger reason "initial_distribution".
//
// RESUMABLE, like an unfinished manual transfer: the confirmed batch is
// persisted to localStorage (transferDraft idiom, one slot per product)
// BEFORE the first write and re-saved after every line, so a refresh /
// crash / network drop / accidental close can never lose unfinished work.
// Reopening the wizard for the same product offers Resume (same batchId →
// same movementIds → already-landed lines are recognised as idempotent,
// never re-applied) or Discard (abandons pending lines and closes — never
// straight into a fresh full run, which could re-send ack-lost lines).
// The draft clears ONLY when every line of the batch has completed
// successfully.
//
// Preload policy (owner-visible, 2026-07-16 post-launch): the standard
// tables load EXACTLY as specified — never reduced to fit Central's pool.
// On a short receipt the remaining-at-Central strip goes red and Confirm is
// blocked until the operator trims; the shortage decision is theirs, not
// the system's. Hubs are offered but never pre-selected.
// ============================================================================
import { useEffect, useMemo, useState } from "react";
import { ref, onValue, push, child } from "firebase/database";
import { database } from "../../firebase";
import { decodeSizeKey } from "../../utils/sizeKey";
import { applyMovement } from "./applyMovement";
import { transferMovementId } from "./transferDraft";
import { suggestInitialDistribution, distributionDests, destLabel } from "./distributionSuggest";
import { useNetwork } from "../../utils/useNetwork";
import { centralId } from "./sectionRouting";
import { GLASS_SOLID, BLUE_L, GREEN, RED, GRAY, FONT } from "./ui";
import { SizeStepperChip, CHIP_GRID } from "./healthWidgets";
import { usePermissions } from "../PermissionsContext";
import { PrimaryPhoto } from "../shared/PrimaryPhoto.jsx";
/*@engine*/
import {
  clearDistDraft, useInitialDistributionEngine,
} from "./InitialDistributionWizard.engine.jsx";
/*@engine end*/

const bBtn = (bg, color = "#fff") => ({
  background: bg, color, border: "none", borderRadius: 10, padding: "0.65rem 1.2rem",
  fontSize: 13.5, fontWeight: 700, cursor: "pointer", fontFamily: FONT,
});
/*@lifted core1: DRAFT_SCHEMA, draftKey, loadDistDraft, saveDistDraft, clearDistDraft (InitialDistributionWizard.engine.jsx)*/

export default function InitialDistributionWizard({ product, onClose }) {/*@lifted useInitialDistributionEngine (InitialDistributionWizard.engine.jsx)*/
  const {
    network, draft, step, central, dests, alloc, locsOn, setLocsOn, busy, draftWarn, result, sizes, start, remaining, overAllocated, enabledLines,
    setQty, runTransfers, setFailedQty, destTotals, totalUnits, centralLeft, pill, retryLines,
  } = useInitialDistributionEngine({ product, onClose });/*@back*/

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(0,0,0,.72)", backdropFilter: "blur(3px)", WebkitBackdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
         onClick={() => !busy && onClose()}>
      {/* Centered card (owner: middle of the screen, not a bottom sheet). */}
      <div onClick={(e) => e.stopPropagation()}
           style={{ ...GLASS_SOLID, width: "100%", maxWidth: 560, borderRadius: 20, border: "1px solid rgba(74,127,255,.35)", boxShadow: "0 0 60px -12px rgba(60,110,255,.35), 0 30px 80px -20px rgba(0,0,0,.85)", padding: "18px 18px 16px", maxHeight: "86vh", overflowY: "auto" }}>

        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          {product.photoUrl
            ? <PrimaryPhoto product={product} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }}
                   style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />
            : <div style={{ width: 40, height: 40, borderRadius: 8, background: "rgba(120,150,255,.08)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>📦</div>}
          <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            Initial distribution — {product.name}
          </div>
          <button onClick={() => !busy && onClose()} style={{ background: "none", border: "none", color: GRAY, fontSize: 18, cursor: "pointer", flexShrink: 0 }}>✕</button>
        </div>

        {step === "resume" && (
          <div style={{ padding: "10px 2px 6px" }}>
            <div style={{ fontSize: 13.5, color: "#FBBF24", fontWeight: 700, marginBottom: 6 }}>Unfinished distribution found</div>
            <div style={{ fontSize: 12.5, color: GRAY, marginBottom: 6 }}>
              {draft.pending.length} line{draft.pending.length === 1 ? "" : "s"} · {draft.pending.reduce((n, l) => n + l.qty, 0)} units were not confirmed sent
              {draft.moved > 0 ? <> ({draft.moved} units already landed and will never be re-sent)</> : null}.
            </div>
            <div style={{ fontSize: 12, color: GRAY, marginBottom: 14 }}>
              {draft.pending.map((l, i) => (
                <div key={i}>{destLabel(l.dest, network)} · size {l.size} × {l.qty}</div>
              ))}
            </div>
            <div style={{ fontSize: 11.5, color: GRAY, marginBottom: 12 }}>
              Resume finishes exactly this batch — lines that already landed are recognised and never sent twice.
              Discard abandons the pending lines and closes; anything already sent stays in Movement History.
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              {/* Discard CLOSES rather than offering a fresh standard run: a
                  full re-run after a partial batch is how duplicate transfers
                  happen (the ack-lost lines of the old batch would be sent
                  again under new movementIds). Finishing a partial batch is
                  Resume's job; anything else is a deliberate manual Transfer. */}
              <button disabled={busy} onClick={() => { clearDistDraft(product.id); onClose(); }} style={{ ...bBtn("rgba(255,255,255,.08)", GRAY), opacity: busy ? 0.5 : 1 }}>Discard Distribution</button>
              <button disabled={busy} onClick={() => runTransfers(draft.pending, draft.moved || 0)}
                      style={{ ...bBtn("#4A7FFF"), opacity: busy ? 0.5 : 1 }}>
                {busy ? "Resuming…" : "Resume Distribution"}
              </button>
            </div>
          </div>
        )}

        {step === "ask" && (
          <div style={{ padding: "10px 2px 6px" }}>
            <div style={{ fontSize: 13.5, color: "#fff", marginBottom: 6 }}>This product has been received successfully.</div>
            <div style={{ fontSize: 12.5, color: GRAY, marginBottom: 16 }}>Would you like to distribute it now? Skip keeps everything at Central — nothing is created.</div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
              <button onClick={onClose} style={bBtn("rgba(255,255,255,.08)", GRAY)}>Skip for Now</button>
              <button onClick={start} disabled={central == null}
                      style={{ ...bBtn("#4A7FFF"), opacity: central == null ? 0.5 : 1 }}>Start Distribution</button>
            </div>
          </div>
        )}

        {step === "edit" && (
          <div>
            {/* Destination pills */}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "10px 0 4px" }}>
              {dests.map((dest) => (
                <button key={dest} style={pill(!!locsOn[dest])} disabled={busy}
                        onClick={() => !busy && setLocsOn((l) => ({ ...l, [dest]: !l[dest] }))}>
                  {locsOn[dest] ? "✓ " : ""}{destLabel(dest, network)}
                </button>
              ))}
            </div>

            {/* Per-destination steppers */}
            {dests.filter((d) => locsOn[d]).map((dest) => (
              <div key={dest} style={{ margin: "12px 0" }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: BLUE_L, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>
                  {destLabel(dest, network)} · {sizes.reduce((n, s) => n + (alloc[dest]?.[s] || 0), 0)} units
                </div>
                <div style={CHIP_GRID}>
                  {sizes.map((s) => (
                    <SizeStepperChip key={s} size={s} qty={alloc[dest]?.[s] || 0}
                      max={(alloc[dest]?.[s] || 0) + Math.max(0, remaining[s])}
                      onChange={(q) => setQty(dest, s, q)} disabled={busy} />
                  ))}
                </div>
              </div>
            ))}

            {/* Live remaining at Central */}
            <div style={{ margin: "14px 0 6px", padding: "10px 12px", borderRadius: 12, border: "1px solid rgba(255,255,255,.09)", background: "rgba(255,255,255,.03)" }}>
              <div style={{ fontSize: 11.5, fontWeight: 800, color: GRAY, textTransform: "uppercase", letterSpacing: "0.05em", marginBottom: 6 }}>Remaining at Central</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {sizes.map((s) => (
                  <span key={s} style={{ fontSize: 12, fontWeight: 700, borderRadius: 8, padding: "4px 9px",
                    color: remaining[s] < 0 ? "#fff" : remaining[s] === 0 ? GRAY : GREEN,
                    background: remaining[s] < 0 ? "rgba(220,60,60,.35)" : "rgba(255,255,255,.05)" }}>
                    {s}: {remaining[s]}
                  </span>
                ))}
              </div>
              {overAllocated.length > 0 && (
                <div style={{ fontSize: 11.5, color: RED, marginTop: 8 }}>
                  More allocated than Central holds for size{overAllocated.length > 1 ? "s" : ""} {overAllocated.join(", ")} — reduce before confirming.
                </div>
              )}
            </div>

            {/* Summary + confirm */}
            <div style={{ fontSize: 12.5, color: GRAY, margin: "8px 0" }}>
              {destTotals.length
                ? <>Sending {totalUnits} units — {destTotals.map((d) => `${destLabel(d.dest, network)} ${d.units}`).join(" · ")}. {centralLeft} stay at Central.</>
                : "Nothing allocated yet — everything stays at Central."}
            </div>
            <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 10 }}>
              <button onClick={() => !busy && onClose()} style={bBtn("rgba(255,255,255,.08)", GRAY)}>Cancel</button>
              <button disabled={busy || overAllocated.length > 0 || enabledLines.length === 0}
                      onClick={() => runTransfers(enabledLines)}
                      style={{ ...bBtn("#22B36B"), opacity: busy || overAllocated.length > 0 || enabledLines.length === 0 ? 0.45 : 1 }}>
                {busy ? "Creating transfers…" : `Create ${enabledLines.length} transfer line${enabledLines.length === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        )}

        {step === "done" && result && (
          <div style={{ padding: "10px 2px 6px" }}>
            <div style={{ fontSize: 13.5, color: result.failed.length ? "#FBBF24" : GREEN, fontWeight: 700, marginBottom: 8 }}>
              {result.moved} units distributed{result.failed.length ? ` — ${result.failed.length} line(s) failed` : " — done"}
            </div>
            {result.failed.length > 0 && (
              <>
                {draftWarn && (
                  <div style={{ fontSize: 11.5, color: "#FBBF24", marginBottom: 6 }}>
                    Storage is blocked on this device, so the recovery draft could NOT be saved — note these failed lines before closing.
                  </div>
                )}
                <div style={{ fontSize: 12, color: GRAY, marginBottom: 4 }}>
                  Failed lines are kept safe — closing now saves them, and this product offers Resume next time. Lower a quantity (or set it to 0 to drop the line) and retry:
                </div>
                <div style={{ marginBottom: 10 }}>
                  {result.failed.map((f, i) => (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,.05)" }}>
                      <div style={{ flex: 1, fontSize: 12.5, color: "#fff" }}>
                        {destLabel(f.dest, network)} · size {f.size}
                        <span style={{ color: RED, marginLeft: 8, fontSize: 11.5 }}>{f.reason}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                        <button disabled={busy} onClick={() => setFailedQty(i, f.qty - 1)}
                                style={{ width: 24, height: 24, borderRadius: 8, border: "1px solid rgba(60,110,255,.3)", background: "rgba(60,110,255,.08)", color: BLUE_L, fontWeight: 800, cursor: "pointer" }}>−</button>
                        <span style={{ minWidth: 20, textAlign: "center", fontSize: 13.5, fontWeight: 800, color: f.qty > 0 ? "#fff" : GRAY }}>{f.qty}</span>
                        <button disabled={busy} onClick={() => setFailedQty(i, f.qty + 1)}
                                style={{ width: 24, height: 24, borderRadius: 8, border: "1px solid rgba(60,110,255,.3)", background: "rgba(60,110,255,.08)", color: BLUE_L, fontWeight: 800, cursor: "pointer" }}>+</button>
                      </div>
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
                  <button disabled={busy} onClick={() => !busy && onClose()} style={{ ...bBtn("rgba(255,255,255,.08)", GRAY), opacity: busy ? 0.5 : 1 }}>Close (keep for later)</button>
                  <button disabled={busy || retryLines.length === 0} onClick={() => runTransfers(retryLines, result.moved)}
                          style={{ ...bBtn("#4A7FFF"), opacity: busy || retryLines.length === 0 ? 0.5 : 1 }}>
                    {busy ? "Retrying…" : "Retry failed lines"}
                  </button>
                </div>
              </>
            )}
            {result.failed.length === 0 && (
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button onClick={onClose} style={bBtn("#4A7FFF")}>Done</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
