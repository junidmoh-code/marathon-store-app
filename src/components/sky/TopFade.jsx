// THE SOFT TOP EDGE OF A LIST ON A LAPTOP (Junid, 26 Dec 2026: speed must not cost the look). Never a mask on the list itself: that is
// worked out again at every step of a scroll. This strip stands still over the list's top and shows the app's own background exactly
// where it is (.sky-bg, day and night, by its own rules). Place it right before the list; it takes no room, no touch and no wheel.
import React, { useLayoutEffect, useRef } from "react";

export default function TopFade({ className = "" }) {
  const strip = useRef(null), bg = useRef(null);
  useLayoutEffect(() => {
    const el = strip.current, list = el?.nextElementSibling;
    if (!list || typeof window === "undefined") return undefined;
    // Anything above the list that opens or closes changes the list's height, so watching the list is enough.
    const place = () => { const r = el.getBoundingClientRect(); Object.assign(bg.current.style, { top: `${-r.top}px`, left: `${-r.left}px`, width: `${document.documentElement.clientWidth}px` }); };
    place();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    ro?.observe(list);
    window.addEventListener("resize", place);
    return () => { ro?.disconnect(); window.removeEventListener("resize", place); };
  }, []);
  return <div ref={strip} className={`sky-topfade ${className}`} aria-hidden="true"><style>{CSS}</style><div ref={bg} className="sky-bg" /></div>;
}

const CSS = `
.sky-topfade{position:relative;flex:0 0 auto;overflow:hidden;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,#000,transparent);mask-image:linear-gradient(180deg,#000,transparent)}
.sky-topfade > .sky-bg{position:absolute;right:auto;bottom:auto;height:100vh;height:var(--bg-h,100lvh)}
html[data-sky="off"] .sky-topfade{display:none}
`;
