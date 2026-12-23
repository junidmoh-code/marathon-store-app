// ─── THE PHOTO VIEWER (S145-REDESIGN, lines A001 and C185) ───────────────────
// Swipe, Previous and Next, the row of small photos, "2 of 5": what today's
// viewer has. A tap beside the photo closes it, as today. With a studio photo in
// the list it says Studio or Original (WallPair's label), and a studio photo
// that does not load is left out when there is another one.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { STUDIO_GROUND, isStudioTile } from "../../engine/core";
import { isAiPhotoUrl } from "../../utils/aiPhoto";
import { Cover, Icon } from "../kit";

/** The next photo, round the end as today. */
export const turnTo = (k, n) => (n ? ((k % n) + n) % n : 0);

const isStudio = (u) => isStudioTile(u) || isAiPhotoUrl(u);

/** original: the product's own photo, for the word "Original"; without it only "Studio" is said. */
export function Photos({ photos, original = null, onClose }) {
  const last = useRef([]), box = useRef(null), strip = useRef(null); const [i, setI] = useState(0);
  const open = !!photos?.length; if (open) last.current = photos;
  const [bad, setBad] = useState(null), good = bad?.of === last.current ? last.current.filter((u) => !bad.urls.includes(u)) : last.current;
  const list = good, n = list.length, at = Math.min(i, Math.max(0, n - 1)), many = n > 1;
  const show = (k) => { const to = turnTo(k, n), el = box.current; setI(to); if (el) el.scrollLeft = to * el.clientWidth; };
  const go = useRef(show); go.current = show; const now = useRef(at); now.current = at;
  // A studio photo left out from before the one on screen: that one stays on screen.
  const lost = (u, k) => { if (n < 2 || !isStudio(u)) return; const of = last.current; setBad((b) => ({ of, urls: [...(b?.of === of ? b.urls : []), u] })); if (k < at) setI((x) => Math.max(0, x - 1)); };
  useLayoutEffect(() => { if (open && bad && box.current) box.current.scrollLeft = now.current * box.current.clientWidth; }, [bad]);   // eslint-disable-line react-hooks/exhaustive-deps
  const kind = !list.some(isStudio) ? null : isStudio(list[at]) ? "Studio" : list[at] === original ? "Original" : null;
  useLayoutEffect(() => { if (open) { setI(0); if (box.current) box.current.scrollLeft = 0; } }, [open, photos]);
  useEffect(() => {
    if (!open || !many) return undefined;
    const on = (e) => { const d = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (d) { e.preventDefault(); go.current(now.current + d); } };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }, [open, many]);
  // The small photo of the one on screen is always in view; the row moves only when it is not.
  useEffect(() => { const s = strip.current, t = s?.children?.[at]; if (!t) return; const a = t.offsetLeft - s.offsetLeft, b = a + t.offsetWidth; if (a < s.scrollLeft) s.scrollLeft = a - 16; else if (b > s.scrollLeft + s.clientWidth) s.scrollLeft = b - s.clientWidth + 16; }, [at]);
  return (
    <Cover open={open} onClose={onClose} title={[many ? `${at + 1} of ${n}` : "Photo", kind].filter(Boolean).join(" · ")}>
      <div className="nx-pv">
        <div className="nx-pv__box" ref={box} onScroll={(e) => { const el = e.currentTarget; if (el.clientWidth) setI(turnTo(Math.round(el.scrollLeft / el.clientWidth), n)); }}>
          {list.map((u, k) => <div key={k} className="nx-pv__one" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><img src={u} alt="" draggable={false} style={isStudioTile(u) ? STUDIO_GROUND : undefined} onError={() => lost(u, k)} /></div>)}
        </div>
        {many && <button type="button" className="nx-pv__go" style={{ left: 8 }} aria-label="Previous" onClick={() => show(at - 1)}><span><Icon name="back" size={22} /></span></button>}
        {many && <button type="button" className="nx-pv__go" style={{ right: 8 }} aria-label="Next" onClick={() => show(at + 1)}><span><Icon name="chevron" size={22} /></span></button>}
      </div>
      {many && <div className="nx-pv__row" ref={strip}>{list.map((u, k) => <button type="button" key={k} className="nx-pv__s" aria-label={`Photo ${k + 1}`} aria-pressed={k === at} onClick={() => show(k)}><img src={u} alt="" draggable={false} /></button>)}</div>}
    </Cover>
  );
}
