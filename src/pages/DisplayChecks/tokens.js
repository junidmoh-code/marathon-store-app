// ─── DISPLAY CHECKS — module tokens, on the app-wide Signal Studio look ───────
// The names the module's views import, mapped to src/theme/tokens.js so the
// shell and the feed look like the rest of the app. System type everywhere
// (MONO keeps its name; figures line up through tabular-nums). Orange = normal,
// amber = look-at-it (repeat/override), red = marks only (scarce).

import { T, FONT_SG, sg } from "../../theme/tokens";

export const FONT = FONT_SG;
export const MONO = FONT_SG;
export const BLUE = T.accent;
export const BLUE_SOFT = T.accentText;
export const AMBER = T.amber;
export const INK = T.label;
export const GLASS_BG = T.fill2;
export const GLASS_BORDER = `1px solid ${T.separator}`;

// A glass card. No blur: these repeat in lists.
export const PANEL = { ...sg.card };

// Ledger metadata: small, uppercase, tracked.
export const META = {
  fontFamily: FONT,
  textTransform: "uppercase",
  letterSpacing: "0.08em",
  color: T.label3,
  fontSize: 11,
  fontWeight: 700,
  fontVariantNumeric: "tabular-nums",
};
