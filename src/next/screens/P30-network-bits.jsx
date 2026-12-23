// ─── P30-network: small pieces the five screens share. They only draw. ──────
import React, { useEffect } from "react";
import { Icon, Page, SkeletonRows, State, showToast } from "../kit";
import { useNav } from "../nav";
import { useRoot } from "../engine";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";

/** The account owner, by the very check each card makes (Junid or Jafer). */
export const isOwner = (app) => !!app?.authUser && isSuperAdminEmail(app.authUser.email);

/** The hook stopped before its end. For the owner that is loading (the card's "Reading…"); for anyone
 *  else it is today's card refusing them, and nothing was read. */
export function Stopped({ title, v, rows = 6 }) {
  const nav = useNav(), app = useRoot();
  if (v == null || isOwner(app)) return <Page title={title}><SkeletonRows n={rows} photo={29} /></Page>;
  return (
    <Page title={title}>
      <State icon="person" title="For the Owner Only" text="This screen is for Junid only." action={{ text: "Back", onClick: () => nav.pop() }} />
    </Page>
  );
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
      <input type="file" accept={accept} multiple={multiple} style={HIDDEN_INPUT} disabled={disabled} onChange={onChange} />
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

// ── BUTTONS THAT WRITE (Junid, 23 Dec 22:55) ──
// The preview runs on the shop's live data. Until a screen's same-writes test AND its review have
// passed, every control on it that writes is drawn, switched off, with "Not tested yet" beside it.
// Reads (Refresh, Read Order, Show) stay on. Set a key to true only when both have passed.
export const WRITES_TESTED = Object.freeze({
  "orders.online": false, "you.network": false, "you.shipping": false, "you.mirror": false, "you.screens": false,
});
export const NOT_TESTED = "Not tested yet";
/** For a screen key: { off, note }. off: its writing controls are switched off. note: the words beside them. */
// On a test build (made-up data: the fake database puts window.__qa there, the preview and the live app never
// have it) the controls are on, so that the same-writes test can press them.
const madeUpData = () => typeof window !== "undefined" && !!window.__qa;
export const writeGate = (key) => (WRITES_TESTED[key] === true || madeUpData() ? { off: false, note: null } : { off: true, note: NOT_TESTED });
export const NotTested = ({ note }) => (note ? <span className="nx-t-c1 nx-l3" data-testid="not-tested">{note}</span> : null);
/** "words · Not tested yet" for a row's second line. */
export const withNote = (text, note) => (note ? (text ? `${text} · ${note}` : note) : text);

/** Lines of small print inside a group, as a row. */
export const Lines = ({ children, tone }) => <div className="nx-row nx-row--2" style={{ alignItems: "flex-start", paddingBlock: 10 }}><span className={`nx-row__t nx-t-fn ${tone || "nx-l2"}`} style={{ whiteSpace: "normal", overflowWrap: "anywhere" }}>{children}</span></div>;
