// ─── A CARD OFF SCREEN KEEPS THE HEIGHT IT REALLY HAS (Junid, 27 Dec 2026) ────
// A long list skips the drawing of cards off screen (content-visibility) and holds room for them: 240 px, a guess. A card
// of 154 px reached from below gave back 86 px above the screen, and every card on it jumped. The browser remembers a
// card's real height once it has been drawn ("auto"), so here every card is drawn once, a few in each frame, from the
// first one down, right after the list opens. After that nothing is guessed. A card that came in later: the same.
// The cards skip their drawing afterwards as before; no height is written anywhere.
import { useEffect, useRef } from "react";

export const PER_FRAME = 10;

/** The cards still to be drawn once: those not known yet that skip their drawing. Pure. */
export const unknownOf = (cards, known) => cards.filter((el) => !known.has(el) && el.style.contentVisibility === "auto");

/** → a ref for the box whose children are the cards. */
export function useKnownHeights() {
  const box = useRef(null), known = useRef(null), width = useRef(0);
  if (!known.current) known.current = new WeakSet();
  useEffect(() => {
    if (!box.current || typeof requestAnimationFrame !== "function" || typeof CSS === "undefined" || !CSS.supports?.("content-visibility", "auto")) return undefined;
    let id = 0, live = true;
    const step = () => {
      if (!live || !box.current) return;
      const w = box.current.clientWidth;
      if (!w) return;                                                            // its pane is hidden
      if (w !== width.current) { width.current = w; known.current = new WeakSet(); }  // turned: every height is another
      const now = unknownOf([...box.current.children], known.current).slice(0, PER_FRAME);
      if (!now.length) return;
      for (const el of now) el.style.contentVisibility = "visible";
      // Two frames: the height is noted after the frame it was drawn in.
      id = requestAnimationFrame(() => { id = requestAnimationFrame(() => { for (const el of now) { known.current.add(el); if (el.style.contentVisibility === "visible") el.style.contentVisibility = "auto"; } step(); }); });
    };
    id = requestAnimationFrame(step);
    return () => { live = false; cancelAnimationFrame(id); for (const el of box.current?.children || []) if (el.style.contentVisibility === "visible") el.style.contentVisibility = "auto"; };
  });
  return box;
}
