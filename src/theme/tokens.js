// ─── SIGNAL STUDIO TOKENS FOR THE STORE APP (S145-REDESIGN, 23 Dec 2026) ─────
// The one place a screen gets its colours, type, radii, shadows and motion from.
// Lifted from Signal Studio's own tokens (night theme). The same values are CSS
// variables in signal.css: change both together (tokens.test.js compares them).
//
// These are plain hex / rgba strings, not var(), because many screens add an
// alpha suffix to a colour (`${c}55`), which a CSS variable would break.
//
// MEANING. Orange is the one accent: primary action, active tab, selection.
// Green, amber (yellow) and red only ever mean state. Never use them as decoration.

export const T = Object.freeze({
  bg: "#000000",
  elev1: "#0A0C10",      // sheets, dialogs, sticky bars (opaque)
  elev2: "#0D1016",      // card when glass is not wanted
  elev3: "#1A1E27",      // wells, icon tiles, menus

  label: "#FFFFFF",
  label2: "#D3D8E2",
  label3: "#A7AFBD",     // the dimmest text allowed

  info: "#D3D8E2",       // a neutral state that has to differ from orange and amber (it used to be blue)

  accent: "#E8730A",     // fills and large marks
  accentText: "#FF9A3D", // orange used as text or icon
  accentPale: "#FFC58F", // second-level orange text
  accentInk: "#160A00",  // text on an accent fill
  accentSoft: "rgba(232,115,10,.18)",
  accentLine: "rgba(232,115,10,.5)",
  accentGlow: "rgba(232,115,10,.45)",

  green: "#30D158", greenText: "#6FE08C", greenSoft: "rgba(48,209,88,.16)", greenInk: "#03210B",
  amber: "#FBBF24", amberText: "#FFD15C", amberSoft: "rgba(251,191,36,.16)",
  red: "#FF453A", redText: "#FF8078", redSoft: "rgba(255,69,58,.16)",

  card: "rgba(8,10,15,.78)",
  cardRim: "rgba(255,255,255,.14)",
  fill: "rgba(140,155,180,.22)",
  fill2: "rgba(140,155,180,.12)",
  separator: "rgba(160,175,200,.16)",
  scrim: "rgba(0,0,0,.62)",
});

export const FONT_SG = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'SF Pro Display', Roboto, 'Segoe UI', system-ui, sans-serif";

// Type scale: [size, line, weight, tracking]
export const TYPE = Object.freeze({
  largeTitle: { fontSize: 30, lineHeight: "36px", fontWeight: 800, letterSpacing: "-0.02em" },
  title1:     { fontSize: 24, lineHeight: "30px", fontWeight: 800, letterSpacing: "-0.02em" },
  title2:     { fontSize: 20, lineHeight: "26px", fontWeight: 700, letterSpacing: "-0.018em" },
  headline:   { fontSize: 17, lineHeight: "22px", fontWeight: 700, letterSpacing: "-0.02em" },
  body:       { fontSize: 15, lineHeight: "21px", fontWeight: 500, letterSpacing: "-0.01em" },
  footnote:   { fontSize: 13, lineHeight: "18px", fontWeight: 500, letterSpacing: "-0.005em" },
  caption:    { fontSize: 12, lineHeight: "16px", fontWeight: 600, letterSpacing: "0" },
});

export const SPACE = Object.freeze({ xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 });
export const R = Object.freeze({ xs: 8, sm: 12, md: 16, lg: 22, xl: 26, pill: 999 });
export const SHADOW = Object.freeze({
  card: "inset 0 1px 0 rgba(255,255,255,.07), 0 10px 30px rgba(0,0,0,.35)",
  float: "inset 0 1px 0 rgba(255,255,255,.1), 0 18px 60px rgba(0,0,0,.65)",
  primary: "inset 0 1px 0 rgba(255,255,255,.35), 0 6px 20px rgba(232,115,10,.32)",
});
export const MOTION = Object.freeze({ press: "120ms", fade: "180ms", snappy: "220ms", smooth: "320ms", ease: "cubic-bezier(.2,.8,.2,1)" });

// ── Style presets: spread into an inline style. None sets a width, a margin or
// a position. Each draws a 1px border: on an element that had none, take 1px
// off its padding so its size stays the same.
export const sg = Object.freeze({
  card:    { background: T.card, border: `1px solid ${T.cardRim}`, borderRadius: R.lg, boxShadow: SHADOW.card },
  well:    { background: T.fill2, border: `1px solid ${T.separator}`, borderRadius: R.sm },
  sheet:   { background: T.elev1, border: `1px solid ${T.cardRim}`, boxShadow: SHADOW.float },
  bar:     { background: "rgba(4,6,10,.92)", borderBottom: `1px solid ${T.separator}` },
  primary: { background: T.accent, border: "1px solid transparent", color: T.accentInk, fontWeight: 700, boxShadow: SHADOW.primary },
  tinted:  { background: T.accentSoft, border: `1px solid ${T.accentLine}`, color: T.accentText, fontWeight: 700 },
  quiet:   { background: T.fill2, border: `1px solid ${T.separator}`, color: T.label, fontWeight: 600 },
  ok:      { background: T.greenSoft, border: "1px solid rgba(48,209,88,.45)", color: T.greenText, fontWeight: 700 },
  warn:    { background: T.amberSoft, border: "1px solid rgba(251,191,36,.45)", color: T.amberText, fontWeight: 700 },
  danger:  { background: T.redSoft, border: "1px solid rgba(255,69,58,.45)", color: T.redText, fontWeight: 700 },
  field:   { background: T.fill2, border: `1px solid ${T.separator}`, borderRadius: R.sm, color: T.label },
  groupLabel: { fontSize: 12, fontWeight: 700, color: T.label3, letterSpacing: ".08em", textTransform: "uppercase" },
});
