// WHAT STANDS BEHIND A ROW THAT STAYS UP WHILE THE PAGE SCROLLS (Junid, 26 Dec 2026: "no flat band"). The app's own background once
// more (.sky-bg: the same picture file, day and night, by its own rules), exactly where it is behind the page, with a soft lower
// edge. So the photo runs on, and what slides under the row is gone before it reaches the words. Put it first INSIDE the sticky row.
// It is shown only while the row is held up there; it stands still with the row, so a scroll draws nothing new.
import React, { useLayoutEffect, useRef } from "react";

const nothing = () => {};
export default function PinnedPhoto() {
  const strip = useRef(null), bg = useRef(null);
  useLayoutEffect(() => {
    const el = strip.current, row = el?.parentElement;
    if (!row?.getBoundingClientRect || typeof window === "undefined" || !window.addEventListener) return undefined;
    let top = null, held = null; const style = window.getComputedStyle(row); // live: asked for once
    const head = document.querySelector('.sky-shellbar[data-sticky="true"]');
    // Where the row is held is read again each time: a screen can let go of its row and take it back at the same size (the locator
    // while you type on a phone), and then nothing but the scroll tells.
    // Nothing is written unless something changed.
    const look = () => {
      const t = parseFloat(style.top) || 0;
      if (t !== top) { top = t; bg.current.style.top = `${-top}px`; }
      const now = window.scrollY > 2 && row.getBoundingClientRect().top <= top + 1;
      if (now !== held) { held = now; el.toggleAttribute("data-held", now); head?.toggleAttribute("data-row", now); } // the header's own soft edge would lie over the row
    };
    const place = () => {
      // As far past the row as its soft sides need, never past the screen's edge: that made the page slide sideways.
      const r = row.getBoundingClientRect(), wide = document.documentElement.clientWidth, room = (n) => `${-Math.max(0, Math.min(40, Math.floor(n)))}px`;
      const at = window.scrollX || 0; // a page that is still pushed to the side
      Object.assign(el.style, { left: room(r.left + at), right: room(wide - r.right - at) });
      Object.assign(bg.current.style, { left: `${-el.getBoundingClientRect().left}px`, width: `${wide}px` });
      look();
    };
    place();
    // The row's own height and the header's (its height is where the row is held) both move the place.
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(row); if (head) ro?.observe(head);
    window.addEventListener("resize", place); window.addEventListener("scroll", look, { passive: true });
    return () => { head?.removeAttribute("data-row"); ro?.disconnect(); window.removeEventListener("resize", place); window.removeEventListener("scroll", look); };
  }, []);
  // (a click of its own that does nothing: only then does an iPhone keep a tap here instead of passing it to a button near by)
  return <div ref={strip} className="sky-pinned" aria-hidden="true" onClick={nothing}><div ref={bg} className="sky-bg" /></div>;
}
