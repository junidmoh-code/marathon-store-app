// ─── DISPLAY CHECKS — design tokens ──────────────────────────────────────────
// One source for the module's palette, so the shell (index.jsx) and the feed
// (TodayView / CheckCard) can't drift apart. S161 (Junid, 24 Dec 2026): every
// value is a skin token, so day and night follow the app; META is a quiet small
// label, no longer spaced-out capitals. Blue/gold = normal, amber = look at it
// (repeat/override), red = marks only.

export const FONT = "var(--sky-font)";
export const MONO = "var(--sky-font)";
export const BLUE = "var(--sky-fill)";
export const BLUE_SOFT = "var(--sky-navy)";
export const AMBER = "var(--id-amber)";
export const INK = "var(--sky-ink-deep)";
export const GLASS_BG = "var(--id-ctl-bg)";
export const GLASS_BORDER = "1px solid var(--id-line)";

export const PANEL = {
  background: "var(--id-card)",
  border: GLASS_BORDER,
  borderRadius: "var(--id-r-card)",
};

// What the system recorded: a small quiet label.
export const META = {
  fontFamily: FONT,
  color: "var(--id-quiet)",
  fontSize: 13,
  fontVariantNumeric: "tabular-nums",
};
