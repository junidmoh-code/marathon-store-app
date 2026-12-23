// ─── ONE PRODUCT, ONE LOCATION, EVERY SIZE ───────────────────────────────────
//
// "Keep 4 of size M at Trophy." The Seating tab could say where a product sits
// and switch a shop off; it could not say that, and neither could anything else
// on this card. This is the editor that says it.
//
// ── WHAT IS ON SCREEN, AND WHY EACH THING IS THERE ──────────────────────────
//   one row per size the ENGINE would arm here (seatingSizes — declared sizes,
//     cells and existing rows, plus the "_" cell a one-size policy speaks for)
//   on hand              what is actually on the shelf, per size
//   the ghost number     what the size resolves to with NO row of its own —
//                        the category policy, the footwear rule, the size run.
//                        It is the PLACEHOLDER, so a blank field visibly means
//                        "that number", not "nothing".
//   the input            blank = inherit, a number = an explicit row, 0 = off
//   Every size           one number into the whole run at once
//   Ask at               the location's, with the inherited value as its ghost
//
// ── SAVE WAITS FOR A PREVIEW, EXACTLY AS THE CATEGORY EDITOR DOES ───────────
// The preview is the server's dry run — the ENGINE's own resolveTarget, per
// size, before and after, against live data — and it is keyed on the numbers it
// was computed from. Any edit invalidates it. A preview of numbers no longer on
// screen is worse than no preview: it is a reassurance about something else.
//
// ── THE STANDING RULE OF THIS CARD APPLIES: NO PARAGRAPH ────────────────────
// Numbers, labels, chips and controls. The explanations live here.

import React, { useCallback, useMemo, useState } from "react";
import { saveProductTargets } from "./seatingStore";
import {
  overrideDraft, clearDraft, applyToAll, validateOverrideDraft, overridePlan,
  inheritedAt, nowLabel, numOrNull,
} from "./targetOverride";
import { GLASS, GRAY, GREEN, RED, AMBER, BLUE_L, bGreen, bGray, bGhost, input } from "./ui";
/*@engine*/
import {
  useProductTargetEditorEngine,
} from "./ProductTargetEditor.engine.jsx";
export {
  ctxSig, draftKey,
} from "./ProductTargetEditor.engine.jsx";
/*@engine end*/
/*@lifted core1: ctxSig, draftKey (ProductTargetEditor.engine.jsx)*/

// `canWrite` is a belt to SeatingActions' braces: the tab does not render this
// editor at all for a viewer who may not write a target row (an editor whose
// every field is dead is worse than no editor). The prop keeps the refusal true
// of this component on its own, so a second mount site cannot lose it.
export default function ProductTargetEditor({ seat, ctx, label, onDone, onFail, canWrite = false }) {/*@lifted useProductTargetEditorEngine (ProductTargetEditor.engine.jsx)*/
  const {
    loc, pid, draft, everySize, preview, busy, errors, plan, stale, saveable, inherited, setSize, setAll, setRp, runPreview, save, clear, keys, oneSize,
    rpInherited,
  } = useProductTargetEditorEngine({ seat, ctx, label, onDone, onFail, canWrite });/*@back*/

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid rgba(255,255,255,.08)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: ".85rem" }}>Targets here</div>
        {!oneSize && (
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: ".73rem", color: GRAY }}>
            Every size
            <input inputMode="numeric" value={everySize} onChange={(e) => setAll(e.target.value)}
              aria-label={`${label} — set every size`} disabled={!canWrite}
              style={{ ...input, width: 58, textAlign: "center", padding: "5px 4px", fontSize: ".8rem" }} />
          </label>
        )}
      </div>

      {/* ── the grid ── */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(48px,auto) 1fr 1fr 1fr", gap: 6, alignItems: "center" }}>
        <div style={HEAD}>Size</div>
        <div style={{ ...HEAD, color: BLUE_L }}>On hand</div>
        <div style={{ ...HEAD, color: GREEN }}>Keep</div>
        <div style={{ ...HEAD, color: GRAY }}>Now</div>
        {keys.map((k) => {
          const row = draft.sizes[k];
          const inh = inherited[k];
          return (
            <React.Fragment key={k}>
              <div style={{ fontSize: ".8rem", fontWeight: 600, color: GRAY }}>{row.label}</div>
              <div style={{ fontSize: ".82rem", textAlign: "center", color: row.onHand < 0 ? RED : row.onHand ? BLUE_L : GRAY }}>
                {row.onHand}
              </div>
              <input inputMode="numeric" value={row.target} onChange={(e) => setSize(k, e.target.value)}
                // THE GHOST IS THE INHERITED NUMBER. A blank field then reads as
                // "that number", which is what blank actually means — not as
                // nothing, and never as zero.
                placeholder={inh ? String(inh.target) : "—"}
                aria-label={`${label} ${row.label} keep`} disabled={!canWrite}
                style={{ ...input, textAlign: "center", padding: "6px 4px", minWidth: 0, width: "100%", fontSize: ".85rem",
                  border: errors[k] ? "1px solid rgba(248,113,113,.6)" : input.border }} />
              <div style={{ fontSize: ".72rem", color: GRAY, textAlign: "center" }}>
                {numOrNull(row.target) !== null ? "own row" : nowLabel(ctx, loc, pid, k, inh, row.onHand)}
              </div>
              {errors[k] && <div style={{ gridColumn: "1 / -1", color: RED, fontSize: ".72rem" }}>{errors[k]}</div>}
            </React.Fragment>
          );
        })}
      </div>

      {/* ── the location's Ask at ── */}
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: ".78rem", color: GRAY }}>
        Ask at
        <input inputMode="numeric" value={draft.reorderPoint} onChange={(e) => setRp(e.target.value)}
          placeholder={rpInherited ? String(rpInherited.reorderPoint) : "—"}
          aria-label={`${label} ask at`} disabled={!canWrite}
          style={{ ...input, width: 64, textAlign: "center", padding: "6px 4px", fontSize: ".82rem" }} />
        <span style={{ fontSize: ".72rem" }}>blank follows the category</span>
      </label>
      {errors.reorderPoint && <div style={{ color: RED, fontSize: ".72rem", marginTop: 4 }}>{errors.reorderPoint}</div>}

      {/* ── the preview ── */}
      <div style={{ ...GLASS, padding: ".7rem .85rem", marginTop: 10 }}>
        <div style={{ fontWeight: 700, fontSize: ".8rem" }}>Next scan</div>
        {!preview || stale ? (
          <div style={{ color: GRAY, fontSize: ".78rem", marginTop: 4 }}>
            {stale ? "Numbers changed — preview again before saving."
              : plan.dirty ? "Preview before saving." : "Nothing changed yet."}
          </div>
        ) : preview.noChange ? (
          <div style={{ color: GRAY, fontSize: ".78rem", marginTop: 4 }}>These are the numbers already on the rows.</div>
        ) : (
          <>
            <div style={{ fontSize: ".78rem", color: "#e5e7eb", marginTop: 4 }}>
              {preview.model.changedSizes} {preview.model.changedSizes === 1 ? "size changes" : "sizes change"}
              {preview.model.retracts > 0 && ` · ${preview.model.retracts} open ${preview.model.retracts === 1 ? "refill retracts" : "refills retract"}`}
              {` · ${preview.model.unitsWanted} ${preview.model.unitsWanted === 1 ? "unit" : "units"} short after`}
            </div>
            <div style={{ marginTop: 6, display: "flex", flexWrap: "wrap", gap: 6 }}>
              {preview.model.sizes.filter((s) => s.changed).map((s) => (
                <span key={s.sizeKey} style={CHIP}>
                  {s.sizeKey === "_" ? "One size" : s.sizeKey.replace("_", ".")}{" "}
                  <b style={{ color: GRAY }}>{s.before === null ? "—" : s.before}</b>
                  {" → "}
                  <b style={{ color: s.after === null ? GRAY : s.after === 0 ? AMBER : GREEN }}>{s.after === null ? "—" : s.after}</b>
                </span>
              ))}
            </div>
          </>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button onClick={runPreview} disabled={!!busy || !!Object.keys(errors).length || !plan.dirty}
            style={{ ...bGray, opacity: (busy || Object.keys(errors).length || !plan.dirty) ? .45 : 1 }}>
            {busy === "preview" ? "Working…" : preview && !stale ? "Preview again" : "Preview"}
          </button>
          <button onClick={save} disabled={!saveable} style={{ ...bGreen, opacity: saveable ? 1 : .35 }}>
            {busy === "save" ? "Saving…" : "Save targets"}
          </button>
          <button onClick={clear} disabled={!!busy || !canWrite} style={{ ...bGhost, opacity: busy ? .5 : 1 }}>
            {busy === "clear" ? "…" : "Clear override"}
          </button>
        </div>
      </div>

      {plan.stuck.length > 0 && (
        <div style={{ fontSize: ".72rem", color: AMBER, marginTop: 6 }}>
          {plan.stuck.length} {plan.stuck.length === 1 ? "row has" : "rows have"} a record this screen cannot restore — left as they are.
        </div>
      )}
    </div>
  );
}

const HEAD = { fontSize: ".66rem", textTransform: "uppercase", letterSpacing: ".05em", fontWeight: 700,
  color: GRAY, textAlign: "center" };
const CHIP = { fontSize: ".72rem", padding: "3px 8px", borderRadius: 999, background: "rgba(255,255,255,.05)",
  border: "1px solid rgba(255,255,255,.08)", whiteSpace: "nowrap" };
/*@lifted core2: FAILURES (ProductTargetEditor.engine.jsx)*/
