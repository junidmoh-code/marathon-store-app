// How high something that floats at the bottom must stand to cover nothing (S145-REDESIGN). From below: the phone's edge and the
// tab bar (the layer #nx-float already stands on those), a screen's fixed buttons (nx-foot) or the cart, a Message, the job pill.
import { useLayoutEffect, useState } from "react";
import { useNav } from "../nav";

const FEET = ".nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-foot, .nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-footslot, #nx-float .nx-cart";
/** The height to stand on, in pixels. overMessage: also above a Message. */
export function useLift(on, overMessage) {
  const nav = useNav(); const [y, setY] = useState(0);
  useLayoutEffect(() => {
    if (!on) return undefined; const screens = [...document.querySelectorAll(".nx-tabpane[data-on] .nx-screen[data-pos=top]")], layer = document.getElementById("nx-float");
    const ro = new ResizeObserver(() => look()), seen = new Set(); const watch = (f) => { if (!seen.has(f)) { seen.add(f); ro.observe(f); } };
    const look = () => {
      let h = 0; for (const r of document.querySelectorAll(".nx-sv__r")) if (!seen.has(r)) { seen.add(r); mo.observe(r, { childList: true, subtree: true }); }   // a detail beside its list brings its own buttons
      for (const f of document.querySelectorAll(FEET)) { watch(f); h = Math.max(h, f.offsetHeight + (f.classList.contains("nx-cart") ? 10 : 0)); }
      if (overMessage) for (const m of document.querySelectorAll("#nx-float .nx-msg")) { watch(m); h += m.offsetHeight + 10; }
      setY(h);
    };
    const mo = new MutationObserver(() => look()); [...screens, layer].forEach((n) => n && mo.observe(n, { childList: true, subtree: n === layer })); look(); const t = setTimeout(look, 60);
    return () => { clearTimeout(t); mo.disconnect(); ro.disconnect(); };
  }, [on, overMessage, nav.tab, nav.stacks]);
  return y;
}
