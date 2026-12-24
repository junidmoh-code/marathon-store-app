// ─── CHIP TABS (S161) — the one section row of the app ───────────────────────
// Short pills on one line. On a phone the first `max` sections are chips and
// the rest sit behind one "More" chip (which takes the open section's name), so
// no chip is ever cut off at the edge of the screen. From 700px up every
// section is a chip. Presentation only: it calls onChange(id) and nothing else.
import { useEffect, useRef, useState } from "react";
import SkyOverlay from "../sky/SkyOverlay.jsx";

const QUERY = "(min-width: 700px)";
const roomy = () => (typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia(QUERY).matches);

/** @param items [{ id, label, name?, count? }] — name is the full spoken name */
export default function ChipTabs({ items, value, onChange, max = 3, label, className = "", testPrefix = null }) {
  const [wide, setWide] = useState(roomy);
  const [open, setOpen] = useState(false);
  const moreRef = useRef(null);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const q = window.matchMedia(QUERY), on = () => setWide(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, []);
  const all = wide || items.length <= max + 1;
  // A long name on the "More" chip takes the room of one section, which then
  // waits in the same sheet: nothing is cut and nothing is lost.
  const chosen = all ? null : items.slice(max).find((t) => t.id === value);
  const long = !!chosen && [...items.slice(0, max), chosen].reduce((sum, t) => sum + String(t.label).length + (t.count === undefined || t.count === null || t.count === "" ? 0 : String(t.count).length), 0) > 28;
  const n = long && max > 1 ? max - 1 : max;
  const row = all ? items : items.slice(0, n);
  const rest = all ? [] : items.slice(n);
  const active = rest.find((t) => t.id === value);
  const hasCount = (t) => t.count !== undefined && t.count !== null && t.count !== "";
  const snug = row.reduce((sum, t) => sum + String(t.label).length + (hasCount(t) ? String(t.count).length + 1 : 0), 0) > 32;
  const spoken = (t) => (hasCount(t) ? `${t.name || t.label}, ${t.count}` : t.name || t.label);
  return (
    <div className={`id-row id-row--scroll id-row--tight ${className}`} data-snug={snug ? "" : undefined} role="tablist" aria-label={label}>
      {row.map((t) => (
        <button key={t.id} type="button" role="tab" className="id-chip" data-testid={testPrefix ? `${testPrefix}${t.id}` : undefined} aria-selected={value === t.id} aria-label={spoken(t)} onClick={() => onChange(t.id)}>
          {t.label}{hasCount(t) && <small>{t.count}</small>}
        </button>
      ))}
      {rest.length > 0 && (
        <button ref={moreRef} type="button" className="id-chip" data-active={active ? "" : undefined} aria-haspopup="dialog" aria-expanded={open}
                aria-label={active ? `${spoken(active)}. More sections` : `More: ${rest.map((t) => t.label).join(", ")}`} onClick={() => setOpen(true)}>
          {active ? active.label : "More"}
          <svg className="id-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      )}
      <SkyOverlay open={open && rest.length > 0} onClose={() => setOpen(false)} variant="sheet" anchorRef={moreRef} label={label || "More"} role="dialog" className="id-sheet">
        <div role="radiogroup" aria-label={label || "More"}>
          {rest.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={value === t.id} data-testid={testPrefix ? `${testPrefix}${t.id}` : undefined} className="sky-ovl-card sky-pop__i" onClick={() => { setOpen(false); onChange(t.id); }}>
              <span>{t.name || t.label}{hasCount(t) ? ` · ${t.count}` : ""}</span>
            </button>
          ))}
        </div>
      </SkyOverlay>
    </div>
  );
}
