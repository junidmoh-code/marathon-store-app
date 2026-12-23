// ─── P30-network: small pieces the five screens share. They only draw. ──────
import React, { useEffect, useRef, useState } from "react";
import { Icon, Page, SkeletonRows, State, showToast } from "../kit";
import { useNav } from "../nav";
import { useRoot } from "../engine";
import { writeSwitch } from "../writes";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";

/** The account owner, by the very check each card makes (Junid or Jafer). */
export const isOwner = (app) => !!app?.authUser && isSuperAdminEmail(app.authUser.email);

/** The hook stopped before its end. For the owner that is loading (the card's "Reading…"); for anyone
 *  else it is today's card refusing them, and nothing was read. */
export function Stopped({ title, v, rows = 6 }) {
  const nav = useNav(), app = useRoot();
  if (v == null || isOwner(app)) return <Waiting title={title} rows={rows} />;
  return (
    <Page title={title}>
      <State icon="person" title="For the Owner Only" text="This screen is for Junid only." action={{ text: "Back", onClick: () => nav.pop() }} />
    </Page>
  );
}

/** The skeleton a screen shows while its reads answer (the very one Stopped shows the owner). */
export const Waiting = ({ title, rows = 6 }) => <Page title={title}><SkeletonRows n={rows} photo={29} /></Page>;

/** Nothing jumps on opening: a screen stays one skeleton until every read it shows has answered, then it is drawn
 *  whole, once. A read that never answers (offline, no rule) does not hold it for ever: after `ms` the screen is drawn
 *  with its own "Reading…" lines, as before. Once drawn it stays drawn (a Refresh does not blank it). Reads only. */
export function useAllAnswered(ready, ms = 1500) {
  const [late, setLate] = useState(false), drawn = useRef(false);
  useEffect(() => { if (ready || late) return undefined; const t = setTimeout(() => setLate(true), ms); return () => clearTimeout(t); }, [ready, late, ms]);
  if (ready || late) drawn.current = true;
  return drawn.current;
}

/** Today's card writes one status line at the top ({ text, bad }); here it is the message at the top. */
export function useMsgToast(msg) {
  useEffect(() => { if (msg?.text) showToast({ text: msg.text, bad: !!msg.bad }, msg.bad ? 0 : 5000); }, [msg]);
}

// A phone opens a file input only when its label can see it: the input stays drawn, just not visible.
const HIDDEN_INPUT = { position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" };
/** A row that opens the photo library or camera: the same file input as today's button. */
export function PickRow({ icon = "photos", title, act, accept, multiple, onChange, disabled }) {
  return (
    <label className="nx-row nx-row--button" data-press="" data-act={act} aria-disabled={disabled || undefined} style={{ cursor: disabled ? "default" : "pointer" }}>
      <span className="nx-row__ic"><Icon name={icon} size={18} /></span>
      <span className="nx-row__t"><span>{title}</span></span>
      {/* the file field exists only while it may be used: switched off, there is nothing to pick a file with */}
      {!disabled && <input type="file" accept={accept} multiple={multiple} style={HIDDEN_INPUT} onChange={onChange} />}
    </label>
  );
}

/** A number as today's card takes it: the browser's number field, empty is null (the old Num, drawn as a field row).
 *  NumberField of the parts takes whole numbers or money only; these are centimetres and kilograms with decimals. */
export function NumRow({ label, value, onChange, step = 0.1, suffix, act }) {
  return (
    <label className="nx-field nx-fld">
      <span className="nx-fld__l">{label}</span>
      <input type="number" inputMode="decimal" step={step} className="nx-num" aria-label={label} data-act={act} value={value ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} style={{ textAlign: "right" }} />
      {suffix && <span className="nx-fld__p">{suffix}</span>}
    </label>
  );
}

/** A text value as today's card takes it: every key goes straight to the card's state. onChange gets the event, as today's inputs do. */
export function TextRow({ label, value, onChange, placeholder, act, inputMode, onEnter }) {
  return (
    <label className="nx-field nx-fld">
      <span className="nx-fld__l">{label}</span>
      <input type="text" aria-label={label} placeholder={placeholder} data-act={act} inputMode={inputMode} value={value ?? ""} autoComplete="off"
        onChange={onChange} onKeyDown={onEnter ? (e) => { if (e.key === "Enter") onEnter(); } : undefined} />
    </label>
  );
}

// ── BUTTONS THAT WRITE: the one switch (src/next/writes.js, answer 1 of 23 Dec) ──
// One key per write job. Each writing control is drawn switched off, with "Not tested yet" beside it, and its
// handler returns at once, until that job's same-writes test AND its review have passed (then: "job": true).
// Reads (Refresh, Read Order, Show) are not behind it. The made-up-data build turns every job on (put in by the build).
const PASSED = {};
export const mayWrite = writeSwitch(PASSED);
export const NOT_TESTED = "Not tested yet";
/** For one write job: { off, note }. off: its control is switched off. note: the words beside it. */
export const writeGate = (job) => (mayWrite(job) ? { off: false, note: null } : { off: true, note: NOT_TESTED });
/** The handler of a writing control: does nothing unless the job may write (Enter, a double tap cannot get round it). */
export const only = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn(...a); };
export const NotTested = ({ note }) => (note ? <span className="nx-t-c1 nx-l3" data-testid="not-tested">{note}</span> : null);
/** "words · Not tested yet" for a row's second line. */
export const withNote = (text, note) => (note ? (text ? `${text} · ${note}` : note) : text);

/** Lines of small print inside a group, as a row. */
export const Lines = ({ children, tone }) => <div className="nx-row nx-row--2" style={{ alignItems: "flex-start", paddingBlock: 10 }}><span className={`nx-row__t nx-t-fn ${tone || "nx-l2"}`} style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{children}</span></div>;
