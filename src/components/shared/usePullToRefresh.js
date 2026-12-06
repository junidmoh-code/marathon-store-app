// ─── PULL TO REFRESH (Junid, 6 Dec 2026) ─────────────────────────────────────
// At the very top of the page, a finger dragged down more than PULL_PX and let go refreshes. While pulling, a small
// FIXED indicator says so — it floats over the page and never pushes anything down. A drag that starts anywhere but
// the top, or that moves sideways first, is an ordinary scroll.
import { useEffect, useRef, useState } from "react";

export const PULL_PX = 80;

/** → pull: 0 (not pulling) … 1+ (past the line: letting go refreshes). */
export function usePullToRefresh(onRefresh, { enabled = true } = {}) {
  const [pull, setPull] = useState(0);
  const start = useRef(null);
  const cb = useRef(onRefresh);
  cb.current = onRefresh;
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    const atTop = () => (window.scrollY || window.pageYOffset || 0) <= 0;
    const onStart = (e) => {
      const t = e.touches && e.touches[0];
      start.current = t && e.touches.length === 1 && atTop() ? { x: t.clientX, y: t.clientY, live: false } : null;
    };
    const onMove = (e) => {
      const s = start.current;
      const t = e.touches && e.touches[0];
      if (!s || !t) return;
      const dy = t.clientY - s.y, dx = t.clientX - s.x;
      if (!s.live) {
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { start.current = null; return; }
        if (dy < 10 || !atTop()) { if (dy < -10) start.current = null; return; }
        s.live = true;
      }
      setPull(Math.max(0, dy) / PULL_PX);
    };
    const onEnd = () => {
      const s = start.current;
      start.current = null;
      setPull((p) => {
        if (s && s.live && p >= 1) setTimeout(() => cb.current && cb.current(), 0);
        return 0;
      });
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd, { passive: true });
    window.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [enabled]);
  return pull;
}
