// P17-policy: parts shared by its screens. One location of a product (its row, and the sheet with Switch off, Move,
// Re-seat and the size-by-size targets), and a small number box. Drawing only: every value, plan and write comes
// from useSeatingActions (a word-for-word copy of the guarded SeatingActions.jsx) and from
// useProductTargetEditorEngine (lifted out of ProductTargetEditor.jsx).
import React, { useEffect } from "react";
import { PAGE } from "../../components/stock/ArmingTab.engine.jsx";
import { labelFor } from "../../components/stock/locations";
import { SEAT_REASON, lastTouch } from "../../components/stock/seatingCore";
import { whyLine, numOrNull, nowLabel } from "../../components/stock/targetOverride";
import { fmtDay } from "../../components/stock/SeatingTab";
import { useProductTargetEditorEngine } from "../../components/stock/ProductTargetEditor.engine.jsx";
import { useSeatingActions } from "../hosts/P17-policy-seating.jsx";
import { switchOff, reseat, moveAndSwitchOff } from "../../components/stock/seatingStore";
import { Button, Group, Row, Sheet, SwitchRow, Warn, cx } from "../kit";
import { CheckRow } from "../parts";
import { NOT_TESTED } from "../packages/P17-policy.js";
import { writeSwitch } from "../writes";

// THE ONE WRITE SWITCH (src/next/writes.js). One key per write job; a key goes true here only with a named passed
// same-writes test AND review. Every button is off while !mayWrite(job), and every handler checks it first.
const PASSED = {};
const mayWrite = writeSwitch(PASSED);
export { mayWrite as maySeat };   // Seating and Arming asks the same switch for its way to the current app
const SEAT_JOB = { move: "seat-move", off: "seat-switch-off", reseat: "seat-reseat" };

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A number typed into a small box, kept as the text typed: the old screens validate the text itself. */
export function NumBox({ value, onChange, label, placeholder, disabled, bad, width = 64 }) {
  return (
    <input className="nx-num" inputMode="numeric" value={value ?? ""} placeholder={placeholder} aria-label={label} disabled={disabled}
      aria-invalid={bad || undefined} onChange={(e) => onChange(e.target.value)}
      style={{ width, minWidth: 0, height: 44, flex: "none", borderRadius: 10, textAlign: "center", background: "var(--m-f3)", color: "var(--m-l1)",
        font: "400 1.0625rem/1.375rem var(--m-font)", boxShadow: bad ? "inset 0 0 0 1.5px var(--m-red)" : "none", opacity: disabled ? .5 : 1 }} />
  );
}

/** A line of small grey capsules, for sizes and counts you only read. */
export const Tags = ({ items }) => (items.length ? <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>{items.map((t, i) => <span key={i} className={cx("nx-tag", t.tone)}>{t.text}</span>)}</div> : null);

/** One location of one product: is it carried, why, units, when the cell last moved (SeatingTab.jsx SeatRow). */
export function SeatLine({ seat, label, onOpen }) {
  const touch = lastTouch(seat);
  const when = touch ? `${touch.sold ? "Last sold" : `Last ${String(touch.type || "moved")}`} ${fmtDay(touch.at)}` : "No movement recorded here";
  const held = seat.sizes.filter((s) => s.hasCell);
  return (
    <Row title={label} value={seat.label} chevron={!!onOpen} onClick={onOpen} data-seat={seat.loc}
      sub={<>{`${seat.units} on hand · ${whyLine(seat)}`}<br />{when}{held.length > 0 && <><br />{held.map((s) => `${s.size === "" ? "One size" : s.size} ×${s.qty}`).join("  ")}</>}</>} />
  );
}

/** The sheet for one location (SeatingTab "Change"). Mounted only while open, as the old row's actions were. */
export function SeatSheet({ open, onClose, ...p }) {
  return (
    <Sheet open={!!open} onClose={onClose} title={p.label || "Location"} detent="large" label={`Change ${p.label || ""}`}>
      {open && <SeatActions {...p} />}
    </Sheet>
  );
}

function SeatActions(props) {
  const { seat, label, registry, destinations, viewer, ctx, locations } = props;
  const A = useSeatingActions(props);
  const { busy, confirm, dest, alsoOff, blockers, plan, undo, scan, lines, destBlocked, destOff, canUndo, canSwitchOff, canMove, offToo, FAILURES, ARMED_REASONS } = A;
  // The copied onClick handlers below call run(job, …) word for word; this run checks the switch first, so each
  // handler stops before any write when its job is not switched on.
  const run = (job, ...rest) => { if (!mayWrite(SEAT_JOB[job])) return undefined; return A.run(job, ...rest); };
  if (!canSwitchOff && !canMove) {
    return <Group footer={<Warn text="These write stock records straight to the database. Moving stock needs the Store, Warehouse or Full stock role; switching a shop off needs Full. Everything else on this screen still works." />}><Row title={label} value={seat.label} /></Group>;
  }
  const negative = lines.some((l) => l.qty < 0);
  return (
    <>
      {blockers && <Group footer={<Warn text={blockers.negativeOnly ? `${blockers.units} here. Move it out, do not strand a count error.` : `${blockers.units} units here. Move them first.`} />}><Row title={label} value={seat.label} /></Group>}

      {confirm === "move" && (
        <>
          <Group header={`${plural(lines.length, "size")} out of ${label}`}>
            <div style={{ padding: "12px 16px" }}><Tags items={lines.map((l) => ({ text: `${l.size === "_" || l.size === "" ? "One size" : l.size} ×${l.qty}`, tone: l.qty < 0 ? "nx-red" : undefined }))} /></div>
          </Group>
          <Group header="To" footer={(destBlocked || destOff || negative) ? <>
            {destBlocked ? <Warn text={destBlocked} /> : destOff ? <Warn text={`${labelFor(dest, registry)} is switched off. Re-seat it, or it holds stock the engine ignores.`} /> : null}
            {negative && <div>A negative travels with the line: its sign is kept.</div>}
          </> : null}>
            {(destinations || []).filter((l) => l !== seat.loc).map((l) => (
              <CheckRow key={l} title={labelFor(l, registry)} on={dest === l} disabled={!!busy} onChange={() => A.setDest(l)} data-dest={l} />
            ))}
          </Group>
          <Group footer={canSwitchOff ? null : `${label} stays ${ARMED_REASONS.has(seat.reason) ? `on, so the engine refills it at ${scan.label}` : "as it is, and nothing is set to refill it"}. Switching a shop off needs the Full stock role.`}>
            {canSwitchOff && <SwitchRow title={`Switch off ${label}`} on={alsoOff} onChange={A.setAlsoOff} />}
          </Group>
          <div style={{ display: "grid", gap: 8, padding: "0 var(--m-side) 16px" }}>
            {!mayWrite("seat-move") && <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>}
            <Button data-act="move" busy={busy === "move"} disabled={!!busy || !!destBlocked || !mayWrite("seat-move")}
/*@copy components/stock/SeatingActions.jsx:243-250 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
              onClick={() => run("move",
                () => moveAndSwitchOff({ seat, ctx, viewer, dest, alsoSwitchOff: offToo, locations }),
                // "moved to" is only true of the positive legs; a negative
                // travels the other way, so the wording says "moved with".
                (r) => `${r.moved} ${lines.some((l) => l.qty < 0) ? "moved with" : "moved to"} ${labelFor(dest, registry)}`
                  + (r.replayed ? ` · ${r.replayed} already sent` : "")
                  + (r.failed.length ? ` · ${r.failed.length} failed: ${r.failed.join(" · ")}` : "")
                  + (offToo ? (r.switchedOff ? ` · ${label} switched off.` : ` · ${label} left ON (${FAILURES[r.offReason] || r.offReason || "see the row"}).`) : "."))}
/*@end components/stock/SeatingActions.jsx:243-250*/
            >
              {offToo ? "Move and Switch Off" : "Move Only"}
            </Button>
            <Button kind="grey" disabled={!!busy} onClick={() => { A.setConfirm(""); A.setDest(""); }}>Cancel</Button>
          </div>
        </>
      )}

      {confirm === "off" && (
        <>
          <Group footer={`Open refills retract themselves at ${scan.label}.`}><Row title={`${plural(plan.length, "size")} set to 0 at ${label}`} /></Group>
          <div style={{ display: "grid", gap: 8, padding: "0 var(--m-side) 16px" }}>
            {!mayWrite("seat-switch-off") && <div className="nx-t-fn nx-yellow">{NOT_TESTED}</div>}
            <Button kind="red" data-act="switch-off-confirm" busy={busy === "off"} disabled={!!busy || !mayWrite("seat-switch-off")}
/*@copy components/stock/SeatingActions.jsx:272-273 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
              onClick={() => run("off", () => switchOff({ seat, ctx, viewer, locations }),
                (r) => `${label} switched off — ${r.rowCount} ${r.rowCount === 1 ? "size" : "sizes"} at 0.`)}
/*@end components/stock/SeatingActions.jsx:272-273*/
            >Confirm Switch Off</Button>
            <Button kind="grey" disabled={!!busy} onClick={() => A.setConfirm("")}>Cancel</Button>
          </div>
        </>
      )}

      {!confirm && (
        <Group header="Where It Sits">
          {canSwitchOff && <Row title="Switch Off" sub={blockers ? "Move the stock out first" : "This shop does not carry this line"} button data-act="switch-off"
            disabled={!!busy || !!blockers || seat.reason === SEAT_REASON.SWITCHED_OFF} onClick={() => A.setConfirm("off")} />}
          {canMove && <Row title={canSwitchOff ? "Move and Switch Off" : "Move Stock"} button data-act="move-open"
            sub={!lines.length ? "Nothing here to move" : canSwitchOff ? "Move the stock, and switch this shop off" : "Move the stock only. Switching off needs the Full stock role"}
            disabled={!!busy || !lines.length} onClick={() => A.setConfirm("move")} />}
          {canUndo && canSwitchOff && <Row title="Re-seat" button data-act="reseat" sub={mayWrite("seat-reseat") ? undefined : NOT_TESTED} disabled={!!busy || !mayWrite("seat-reseat")}
/*@copy components/stock/SeatingActions.jsx:306-307 (guarded: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
              onClick={() => run("reseat", () => reseat({ seat, ctx, locations }),
                (r) => `${label} re-seated — ${r.rowCount} ${r.rowCount === 1 ? "row" : "rows"} restored.`)}
/*@end components/stock/SeatingActions.jsx:306-307*/
            />}
        </Group>
      )}

      {undo.stuck.length > 0 && <Group footer={<Warn text={`${undo.stuck.length} ${undo.stuck.length === 1 ? "row has" : "rows have"} no record to restore. Left as they are.`} />} />}

      {!confirm && canSwitchOff && (
        <TargetEditor seat={seat} ctx={props.ctx} label={label} canWrite={canSwitchOff} onDone={props.onDone} onFail={props.onFail} />
      )}
    </>
  );
}

/** "Targets here": one product, one location, every size (ProductTargetEditor.jsx). */
export function TargetEditor({ seat, ctx, label, onDone, onFail, canWrite = false }) {
  const E = useProductTargetEditorEngine({ seat, ctx, label, onDone, onFail, canWrite });
  const { loc, pid, draft, everySize, preview, busy, errors, plan, stale, saveable, inherited, keys, oneSize, rpInherited } = E;
  const tOn = mayWrite("target-save") && mayWrite("target-clear"); // the note under Next Scan
  // Save and Clear ask with window.confirm inside the lifted code, word for word as today.
  const anyErr = Object.keys(errors).length > 0;
  return (
    <>
      <Group header="Targets Here" footer={plan.stuck.length > 0 ? <Warn text={`${plan.stuck.length} ${plan.stuck.length === 1 ? "row has" : "rows have"} a record this screen cannot restore. Left as they are.`} /> : "Blank follows the category."}>
        {!oneSize && (
          <Row title="Every Size" right={<NumBox value={everySize} onChange={E.setAll} label={`${label} — set every size`} disabled={!canWrite} />} />
        )}
        {keys.map((k) => {
          const row = draft.sizes[k], inh = inherited[k];
          const now = numOrNull(row.target) !== null ? "own row" : nowLabel(ctx, loc, pid, k, inh, row.onHand);
          return (
            <Row key={k} data-size={k} title={row.label} sub={<>{`${row.onHand} on hand · ${now}`}{errors[k] && <><br /><span className="nx-red">{errors[k]}</span></>}</>}
              right={<NumBox value={row.target} onChange={(v) => E.setSize(k, v)} placeholder={inh ? String(inh.target) : "—"} label={`${label} ${row.label} keep`} disabled={!canWrite} bad={!!errors[k]} />} />
          );
        })}
        <Row title="Ask At" sub={errors.reorderPoint ? <span className="nx-red">{errors.reorderPoint}</span> : "Blank follows the category"}
          right={<NumBox value={draft.reorderPoint} onChange={E.setRp} placeholder={rpInherited ? String(rpInherited.reorderPoint) : "—"} label={`${label} ask at`} disabled={!canWrite} bad={!!errors.reorderPoint} />} />
      </Group>
      <Group header="Next Scan" footer={!tOn ? NOT_TESTED : null}>
        {!preview || stale ? (
          <Row title={stale ? "Numbers changed. Preview again before saving." : plan.dirty ? "Preview before saving." : "Nothing changed yet."} />
        ) : preview.noChange ? (
          <Row title="These are the numbers already on the rows." />
        ) : (
          <Row title={`${plural(preview.model.changedSizes, "size changes", "sizes change")}${preview.model.retracts > 0 ? ` · ${preview.model.retracts} open ${preview.model.retracts === 1 ? "refill retracts" : "refills retract"}` : ""} · ${plural(preview.model.unitsWanted, "unit")} short after`}
            sub={(preview.model.sizes || []).filter((s) => s.changed).map((s) => `${s.sizeKey === "_" ? "One size" : s.sizeKey.replace("_", ".")} ${s.before === null ? "—" : s.before} → ${s.after === null ? "—" : s.after}`).join("   ")} />
        )}
        <Row title={busy === "preview" ? "Working…" : preview && !stale ? "Preview Again" : "Preview"} button data-act="targets-preview" disabled={!!busy || anyErr || !plan.dirty} onClick={E.runPreview} />
        <Row title={busy === "save" ? "Saving…" : "Save Targets"} sub={mayWrite("target-save") ? undefined : NOT_TESTED} button data-act="targets-save" disabled={!saveable || !mayWrite("target-save")}
          onClick={(...a) => { if (!mayWrite("target-save")) return; E.save(...a); }} />
        <Row title={busy === "clear" ? "Clearing…" : "Clear Override"} sub={mayWrite("target-clear") ? undefined : NOT_TESTED} button red data-act="targets-clear" disabled={!!busy || !canWrite || !mayWrite("target-clear")}
          onClick={(...a) => { if (!mayWrite("target-clear")) return; E.clear(...a); }} />
      </Group>
    </>
  );
}

// ── Which history entries belong to one category or group's screen. The old card writes this test inside its JSX
// (EnginePolicyCard.jsx:1289-1291), so it is copied as an expression between @part markers; the copy test proves
// the text is the old one. Used by the category screen's Policy History.
export const historyFor = (census, c) => /*@part components/stock/EnginePolicyCard.jsx:1289-1291*/(census?.history || []).filter((h) => c.isGroup
            ? (h.groupKey === c.groupKey || (c.memberCategoryKeys || []).includes(h.categoryKey))
            : (!h.categoryKey || h.categoryKey === c.key))/*@endpart*/;

// ── The two effects that stay behind in the old ArmingTab after its lifted part (ArmingTab.jsx:254 and 262-264 as it was written; tests read it whole, src/engine/testSetup.js): a new
// tab or search starts the list from the top, and an open row that leaves the list lets go. Same names as there.
// VIEW STATE ONLY (paging reset, closing a row): no read, no write, no number. ArmingTab.jsx is not guarded, but the
// lifter cannot move these: they come after its last name ("page", LIFTING.md table, no later "last" offered), so
// they are copied word for word here and the copy test proves it (review r2, point 2).
export function useArmingListEffects({ tab, query, rows, openPid, setOpenPid, setShown }) {
/*@copy components/stock/ArmingTab.jsx:254-254 (view state, the lifter cannot move it: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  useEffect(() => { setShown(PAGE); setOpenPid(""); }, [tab, query]);
/*@end components/stock/ArmingTab.jsx:254-254*/
/*@copy components/stock/ArmingTab.jsx:262-264 (view state, the lifter cannot move it: word for word, proven by src/next/hosts/P17-policy.copy.test.js)*/
  useEffect(() => {
    if (openPid && !rows.some((r) => r.pid === openPid)) setOpenPid("");
  }, [rows, openPid]);
/*@end components/stock/ArmingTab.jsx:262-264*/
}
