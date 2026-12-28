// S104-SPLITSEARCH (Junid, 18 Dec 2026) — the button and the second search bar
// that replaced the S100 filter pop-up. The decisions live in splitSearchCore.js;
// these only draw. Same look as the main search bar on phone/tablet and desktop.
import { emptySplit, isSplitActive } from "./splitSearchCore";

const BLUE = "#9DBCFF";

/** The button next to the search box. Shows/hides the second bar; hiding clears it. */
export function SplitButton({ split, onToggle, style }) {
  const open = !!split?.open;
  const on = open || isSplitActive(split);
  return (
    <button type="button" data-testid="filter-button" aria-pressed={open} onClick={onToggle}
      title="Search by size and price" aria-label={open ? "Hide the brand, size and price search" : "Show the brand, size and price search"}
      style={{ background: on ? "var(--sky-fill)" : "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.45)", color: on ? "#fff" : BLUE,
               borderRadius: 12, minWidth: 40, minHeight: 34, fontSize: 13, display: "inline-flex", alignItems: "center", fontWeight: 700, cursor: "pointer", flexShrink: 0, position: "relative", padding: "0 10px", ...style }}>
      {/* S105: a sliders (adjust) icon + a short label, so staff see it is a size and price search */}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
        style={{ verticalAlign: "middle", position: "static", opacity: 1, transform: "none", left: "auto", top: "auto", marginRight: 6 }}>
        <line x1="4" y1="6" x2="20" y2="6" /><circle cx="9" cy="6" r="2.4" fill="#141a2b" />
        <line x1="4" y1="12" x2="20" y2="12" /><circle cx="15" cy="12" r="2.4" fill="#141a2b" />
        <line x1="4" y1="18" x2="20" y2="18" /><circle cx="8" cy="18" r="2.4" fill="#141a2b" />
      </svg>
      <span data-testid="filter-button-label" style={{ verticalAlign: "middle", whiteSpace: "nowrap" }}>Size · R</span>
    </button>
  );
}

/** Toggle: opening shows the bar; closing hides it AND clears both halves. */
export const toggledSplit = (s) => (s?.open ? emptySplit() : { ...emptySplit(), open: true });

const field = { background: "transparent", border: "none", outline: "none", color: "#fff", fontSize: 14, minWidth: 0, fontFamily: "inherit" };

/** The second bar: LEFT brand + size text, RIGHT price on the numeric keypad, camera at the far right. */
export function SplitBar({ split, setSplit, onLabelFind, variant = "phone", style }) {
  if (!split?.open) return null;
  const desk = variant === "desktop";
  return (
    <div data-testid="split-bar"
      style={{ background: desk ? "rgba(255,255,255,.05)" : "rgba(255,255,255,.04)", border: desk ? "1px solid rgba(255,255,255,.12)" : "1px solid rgba(60,110,255,.3)",
               borderRadius: desk ? 12 : 22, padding: desk ? "6px 10px 6px 14px" : "12px 16px", display: "flex", alignItems: "center", gap: 10, boxSizing: "border-box", minHeight: desk ? 40 : 60, ...style }}>
      <input data-testid="split-left" value={split.left} onChange={(e) => setSplit({ ...split, left: e.target.value })}
        placeholder="Brand, size e.g. Nike 6" autoComplete="off" autoCorrect="off" aria-label="Brand and size"
        style={{ ...field, flex: 1.4, fontSize: desk ? 13.5 : 14 }} />
      <span aria-hidden="true" style={{ alignSelf: "stretch", width: 1, background: "rgba(255,255,255,.18)" }} />
      <input data-testid="split-right" value={split.right} onChange={(e) => setSplit({ ...split, right: e.target.value })}
        placeholder="Price, e.g. 450" inputMode="decimal" pattern="[0-9]*" autoComplete="off" aria-label="Price"
        style={{ ...field, flex: 1, fontSize: desk ? 13.5 : 14 }} />
      {onLabelFind && (
        <button type="button" data-testid="split-camera" onClick={onLabelFind} title="Find by the tongue label" aria-label="Find by the tongue label"
          style={{ background: "rgba(74,127,255,.12)", border: "1px solid rgba(74,127,255,.3)", color: BLUE, borderRadius: desk ? 10 : 14, minWidth: 38, minHeight: desk ? 30 : 34, fontSize: 14, cursor: "pointer", flexShrink: 0 }}>
          📷
        </button>
      )}
    </div>
  );
}

/** On a result that matched ONLY through a display pair: the last pair, so say so. */
export function DisplayOnlyBadge({ style }) {
  return (
    <span data-testid="card-display-only" title="Only the display pair has this size — tell the customer"
      style={{ position: "absolute", zIndex: 3, display: "inline-flex", alignItems: "center", gap: 4, background: "var(--r3-box, rgba(20,26,43,.88))", border: "1px solid rgba(157,188,255,.55)", color: "#9DBCFF", fontSize: 11, fontWeight: 700, padding: "3px 8px", borderRadius: 8, ...style }}>
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="rgba(157,188,255,.9)" style={{ stroke: "var(--r3-box-line, rgba(157,188,255,.9))" }} strokeWidth="3" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2" /><line x1="12" y1="17" x2="12" y2="21" /><line x1="8" y1="21" x2="16" y2="21" /></svg>
      Display pair only
    </span>
  );
}
