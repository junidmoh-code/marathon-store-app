// ─── STOCK UI TOKENS ──────────────────────────────────────────────────────────
// Self-contained design tokens for the Stock section. Mirrors the values defined
// in App.jsx (FONT/BG/CARD/BLUE/…) so the new components stay visually consistent
// WITHOUT importing from the 9k-line App.jsx monolith (avoids a circular import
// and keeps the Stock module independently testable / portable to the POS app).
// If the app-wide tokens ever change, update both — they are intentionally a copy.

// Signal Studio finish: near-black glass cards, fine neutral rims, one orange
// accent for active / interactive state.
import { T, SHADOW, sg } from "../../theme/tokens";

export const FONT   = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
export const BG     = "#000000";
export const CARD   = T.card;
export const BLUE   = "#E8730A";
export const BLUE_L = "#FFD6AD";
export const BORDER = `1px solid ${T.cardRim}`;
export const BORDER_BRIGHT = "1px solid rgba(232,115,10,.55)";
export const RADIUS = "18px";
export const GLOW   = "0 0 12px rgba(232,115,10,.15)";

// Card finish for the Stock screens. It sits on rows too, so it carries no blur.
export const GLASS = {
  background: T.card,
  backdropFilter: "none",
  WebkitBackdropFilter: "none",
  border: BORDER,
  borderRadius: RADIUS,
  boxShadow: SHADOW.card,
};

// OPAQUE variant for floating overlays/sheets — the translucent GLASS lets the list
// behind bleed through and become unreadable. Same finish, solid background.
export const GLASS_SOLID = { ...GLASS, background: T.elev1, boxShadow: SHADOW.float };

export const GREEN = "#4ADE80";
export const RED   = "#F87171";
export const GRAY  = T.label3;
export const AMBER = "#FBBF24";

// Button presets — one box for all of them, only the tint differs.
const BTN = { borderRadius:"12px", fontWeight:"700", cursor:"pointer", fontSize:"0.85rem", padding:"10px 14px", fontFamily:FONT };
export const bGreen = { ...BTN, background:sg.ok.background,     border:sg.ok.border,     color:sg.ok.color };
export const bRed   = { ...BTN, background:sg.danger.background, border:sg.danger.border, color:sg.danger.color };
export const bBlue  = { ...BTN, background:sg.tinted.background, border:sg.tinted.border, color:sg.tinted.color };
export const bGray  = { ...BTN, background:sg.quiet.background,  border:sg.quiet.border,  color:sg.quiet.color };
export const bGhost = { ...BTN, background:"rgba(255,255,255,.04)", border:sg.quiet.border, color:sg.quiet.color };

// tabOn and tabOff share one box: selecting a tab must not move anything.
const TAB = { borderRadius:"999px", padding:"7px 14px", fontWeight:700, cursor:"pointer", fontSize:"0.8rem", fontFamily:FONT };
export const tabOn  = { ...TAB, background:sg.tinted.background, border:sg.tinted.border, color:sg.tinted.color };
export const tabOff = { ...TAB, background:sg.quiet.background,  border:sg.quiet.border,  color:T.label2 };

export const input  = { background:sg.field.background, border:sg.field.border, color:sg.field.color, borderRadius:"12px", padding:"11px 13px", fontSize:"0.92rem", fontFamily:FONT, outline:"none" };
