// Shared presentational pieces for the Signal Studio look (S145-REDESIGN).
// No data, no state, no handlers of their own: a screen keeps its own logic and
// passes its own onClick through. Props not listed go to the DOM element as is.
import React from "react";
import { T, R, TYPE, sg } from "./tokens";

const cx = (...a) => a.filter(Boolean).join(" ");

/** A glass card. `edge` adds the line of orange light (one or two per screen). */
export function GlassCard({ edge = false, className, style, children, ...rest }) {
  return <div {...rest} className={cx(edge && "sg-edge", className)} style={{ ...sg.card, position: "relative", padding: 16, ...style }}>{children}</div>;
}

/** A small state pill: tone is neutral | accent | ok | warn | danger. */
const TONES = { neutral: sg.quiet, accent: sg.tinted, ok: sg.ok, warn: sg.warn, danger: sg.danger };
export function Pill({ tone = "neutral", dot = false, style, children, ...rest }) {
  return (
    <span {...rest} style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 10px", borderRadius: R.pill, ...TYPE.caption, whiteSpace: "nowrap", ...TONES[tone], ...style }}>
      {dot && <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: R.pill, background: "currentColor", flexShrink: 0 }} />}
      {children}
    </span>
  );
}

/** Placeholder block. Give it the size of what will replace it. */
export function Skeleton({ width = "100%", height = 16, radius = 10, style }) {
  return <div aria-hidden="true" className="sg-skel" style={{ width, height, borderRadius: radius, ...style }} />;
}

/** Empty or error message block; `icon` is an SVG element, `action` is the screen's own button. */
export function StateBlock({ icon, title, children, tone = "neutral", action, style }) {
  const c = tone === "danger" ? T.redText : tone === "warn" ? T.amberText : T.accentText;
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8, padding: "32px 20px", ...style }}>
      {icon && <span aria-hidden="true" style={{ width: 52, height: 52, borderRadius: R.md, display: "grid", placeItems: "center", background: T.fill2, color: c, marginBottom: 4 }}>{icon}</span>}
      {title && <div style={{ ...TYPE.headline, color: T.label }}>{title}</div>}
      {children && <div style={{ ...TYPE.footnote, color: T.label3, maxWidth: 340 }}>{children}</div>}
      {action}
    </div>
  );
}

/** The spinner used inside buttons; same box as a 16px icon, so nothing shifts. */
export function Spinner({ size = 16, style }) {
  return (
    <svg className="sg-spin" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ flexShrink: 0, ...style }}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".25" strokeWidth="2.5" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
