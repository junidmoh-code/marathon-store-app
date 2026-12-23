// ─── THE PHOTO VIEWER (S145-REDESIGN, line A001) ─────────────────────────────
// Swipe, Previous and Next, the row of small photos, "2 of 5": what today's
// viewer has. A tap beside the photo closes it, as today.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { STUDIO_GROUND, isStudioTile } from "../../engine/core";
import { Cover, Icon } from "../kit";

/** The next photo, round the end as today. */
export const turnTo = (k, n) => (n ? ((k % n) + n) % n : 0);

export function Photos({ photos, onClose }) {
  const last = useRef([]), box = useRef(null), strip = useRef(null); const [i, setI] = useState(0);
  const open = !!photos?.length; if (open) last.current = photos;
  const list = last.current, n = list.length, at = Math.min(i, Math.max(0, n - 1)), many = n > 1;
  const show = (k) => { const to = turnTo(k, n), el = box.current; setI(to); if (el) el.scrollLeft = to * el.clientWidth; };
  const go = useRef(show); go.current = show; const now = useRef(at); now.current = at;
  useLayoutEffect(() => { if (open) { setI(0); if (box.current) box.current.scrollLeft = 0; } }, [open, photos]);
  useEffect(() => {
    if (!open || !many) return undefined;
    const on = (e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); go.current(now.current + d); } };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [open, many]);
  // The small photo of the one on screen is always in view; the row moves only when it is not.
  useEffect(() => { const s = strip.current, t = s?.children?.[at]; if (!t) return; const a = t.offsetLeft - s.offsetLeft, b = a + t.offsetWidth; if (a < s.scrollLeft) s.scrollLeft = a - 16; else if (b > s.scrollLeft + s.clientWidth) s.scrollLeft = b - s.clientWidth + 16; }, [at]);
  return (
    <Cover open={open} onClose={onClose} title={many ? `${at + 1} of ${n}` : "Photo"}>
      <div className="nx-pv">
        <div className="nx-pv__box" ref={box} onScroll={(e) => { const el = e.currentTarget; if (el.clientWidth) setI(turnTo(Math.round(el.scrollLeft / el.clientWidth), n)); }}>
          {list.map((u, k) => <div key={k} className="nx-pv__one" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><img src={u} alt="" draggable={false} style={isStudioTile(u) ? STUDIO_GROUND : undefined} /></div>)}
        </div>
        {many && <button type="button" className="nx-pv__go" style={{ left: 8 }} aria-label="Previous" onClick={() => show(at - 1)}><span><Icon name="back" size={22} /></span></button>}
        {many && <button type="button" className="nx-pv__go" style={{ right: 8 }} aria-label="Next" onClick={() => show(at + 1)}><span><Icon name="chevron" size={22} /></span></button>}
      </div>
      {many && <div className="nx-pv__row" ref={strip}>{list.map((u, k) => <button type="button" key={k} className="nx-pv__s" aria-label={`Photo ${k + 1}`} aria-pressed={k === at} onClick={() => show(k)}><img src={u} alt="" draggable={false} /></button>)}</div>}
    </Cover>
  );
}
