// ─── CHIP TABS (S161) — the one section row of the app ───────────────────────
// Short pills on one line. On a phone the first `max` sections are chips and
// the rest sit behind one "More" chip (which takes the open section's name), so
// no chip is ever cut off at the edge of the screen. From 700px up every
// section is a chip. Presentation only: it calls onChange(id) and nothing else.
import { useOpenAtTop } from "../sky/openAtTop.js";
import { useEffect, useRef, useState } from "react";
import SkyOverlay from "../sky/SkyOverlay.jsx";

const QUERY = "(min-width: 700px)";
const roomy = () => (typeof window === "undefined" || !window.matchMedia ? true : window.matchMedia(QUERY).matches);

/** @param items [{ id, label, name?, count? }] — name is the full spoken name */
export default function ChipTabs({ items, value, onChange, max = 3, label, className = "", testPrefix = null, sections = false }) {
  const [wide, setWide] = useState(roomy);
  const [open, setOpen] = useState(false);
  const moreRef = useRef(null);
  useOpenAtTop(value);   // another tab or list starts at the top
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const q = window.matchMedia(QUERY), on = () => setWide(q.matches);
    q.addEventListener?.("change", on);
    return () => q.removeEventListener?.("change", on);
  }, []);
  // SECTIONS (Junid, 25 Dec 2026: "I'm not sure if there's more tabs that I'm missing"): a screen's own tabs are never
  // hidden. All of them stand in the row, one tap each as in the old app, and the arrow at the end lists them by name.
  const rowRef = useRef(null);
  const strip = sections && !wide && items.length > max + 1;
  // The chosen one is always in full view: again when the counts or the typeface arrive and the chips grow.
  const widths = strip ? items.map((t) => `${t.label}${t.count ?? ""}`).join("|") : "";
  useEffect(() => {
    if (!strip) return undefined;
    let live = true;
    const show = () => {
      const r = rowRef.current, el = live && r?.querySelector?.('[aria-selected="true"]');
      if (el) r.scrollLeft = Math.max(0, el.offsetLeft - r.offsetLeft - 40);
    };
    show();
    if (typeof document !== "undefined") document.fonts?.ready?.then?.(show);
    return () => { live = false; };
  }, [strip, value, widths]);
  const all = strip || wide || items.length <= max + 1;
  // A long name on the "More" chip takes the room of one section, which then
  // waits in the same sheet: nothing is cut and nothing is lost.
  const chosen = all ? null : items.slice(max).find((t) => t.id === value);
  const long = !!chosen && [...items.slice(0, max), chosen].reduce((sum, t) => sum + String(t.label).length + (t.count === undefined || t.count === null || t.count === "" ? 0 : String(t.count).length), 0) > 28;
  const n = long && max > 1 ? max - 1 : max;
  const row = all ? items : items.slice(0, n);
  const rest = strip ? items : all ? [] : items.slice(n);
  const active = strip ? null : rest.find((t) => t.id === value);
  const hasCount = (t) => t.count !== undefined && t.count !== null && t.count !== "";
  const snug = !strip && row.reduce((sum, t) => sum + String(t.label).length + (hasCount(t) ? String(t.count).length + 1 : 0), 0) > 32;
  const spoken = (t) => (hasCount(t) ? `${t.name || t.label}, ${t.count}` : t.name || t.label);
  const more = rest.length > 0 && (
        <button ref={moreRef} type="button" className={strip ? "id-chip id-strip__all" : "id-chip"} data-active={active ? "" : undefined} aria-haspopup="dialog" aria-expanded={open}
                aria-label={active ? `${spoken(active)}. More sections` : `${strip ? "All" : "More"}: ${rest.map((t) => t.label).join(", ")}`} onClick={() => setOpen(true)}>
          {strip ? null : active ? active.label : "More"}
          <svg className="id-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
        </button>
      );
  const sheet = (
      <SkyOverlay open={open && rest.length > 0} onClose={() => setOpen(false)} variant="sheet" anchorRef={moreRef} label={label || "More"} role="dialog" className="id-sheet">
        <div role="radiogroup" aria-label={label || "More"}>
          {rest.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={value === t.id} data-testid={testPrefix && !strip ? `${testPrefix}${t.id}` : undefined} className="sky-ovl-card sky-pop__i" onClick={() => { setOpen(false); onChange(t.id); }}>
              <span>{t.name || t.label}{hasCount(t) ? ` · ${t.count}` : ""}</span>
            </button>
          ))}
        </div>
      </SkyOverlay>
  );
  const body = (
    <div ref={rowRef} className={`id-row id-row--scroll id-row--tight ${className}`} data-snug={snug ? "" : undefined} role="tablist" aria-label={label}>
      {row.map((t) => (
        <button key={t.id} type="button" role="tab" className="id-chip" data-testid={testPrefix ? `${testPrefix}${t.id}` : undefined} aria-selected={value === t.id} aria-label={spoken(t)} onClick={() => onChange(t.id)}>
          {t.label}{hasCount(t) && <small>{t.count}</small>}
        </button>
      ))}
      {!strip && more}
      {!strip && sheet}
    </div>
  );
  if (!strip) return body;
  return <div className="id-strip">{body}{more}{sheet}</div>;
}
