// SwipeRow and ScanField (S145-REDESIGN).
import React, { useEffect, useRef } from "react";
import "./parts.css";
import { Icon, IconButton, Search } from "../kit";
import { useScreen } from "../nav";
import { installBarcodeListener, subscribeBarcode } from "../../components/stock/barcodeListener";

let openRow = null;                                    // one at a time, as on the iPhone
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** actions: [{ text, icon, onClick, red }] behind the row, by swiping left. ONLY as a second way: each must also be a button people can see.
 *  The finger must go clearly sideways; a vertical scroll is the browser's (touch-action) and never opens it. */
export function SwipeRow({ actions, children, disabled }) {
  const row = useRef(null), back = useRef(null), at = useRef({ x: 0 }), list = (actions || []).filter(Boolean), off = disabled || !list.length;
  const me = useRef(null);
  if (!me.current) {
    const move = (x, slide) => { const n = row.current; if (!n) return; at.current.x = x; n.style.transition = slide && !calm() ? "" : "none"; n.style.transform = x || slide ? `translateX(${x}px)` : ""; back.current.style.visibility = x ? "visible" : slide ? "visible" : "hidden"; clearTimeout(at.current.t); if (!x && slide) at.current.t = setTimeout(() => { n.style.transform = ""; if (back.current) back.current.style.visibility = "hidden"; }, 260); };
    me.current = { move, close: () => { if (openRow === me.current) openRow = null; back.current?.toggleAttribute("inert", true); if (at.current.x) move(0, true); }, open: () => { if (openRow && openRow !== me.current) openRow.close(); openRow = me.current; back.current.toggleAttribute("inert", false); move(-back.current.offsetWidth, true); } };
  }
  useEffect(() => {
    const n = row.current, m = me.current; if (off) { m.close(); return undefined; } let g = null;
    const down = (e) => {
      if (openRow && openRow !== m) openRow.close(); g = null; const t = e.touches[0]; if (e.touches.length !== 1 || t.clientX < 28) return;       // the left edge belongs to Back
      g = { x: t.clientX, y: t.clientY, from: at.current.x, live: false, t: e.timeStamp, dx: 0 };
    };
    const move = (e) => {
      if (!g) return; const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
      if (!g.live) { if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx) * 0.6) { g = null; return; } if (Math.abs(dx) < 10) return; if (dx > 0 && !g.from) { g = null; return; } if (!e.cancelable) { g = null; return; } g.live = true; g.x = t.clientX; }
      if (e.cancelable) e.preventDefault(); g.dx = t.clientX - g.x; const w = back.current.offsetWidth; let x = g.from + g.dx; if (x < -w) x = -w + (x + w) * 0.25; m.move(Math.min(0, x), false); if (at.current.x === 0) back.current.style.visibility = "visible";
    };
    const up = (e) => { if (!g) return; const { live, dx, t, from } = g; g = null; if (!live) return; at.current.swiped = e.timeStamp; const v = dx / Math.max(1, e.timeStamp - t), w = back.current.offsetWidth; n.getBoundingClientRect(); if (e.type === "touchend" && (v < -0.4 || (at.current.x < -w / 2 && v < 0.4))) m.open(); else if (from && e.type === "touchcancel") m.open(); else m.close(); if (!at.current.x) m.move(0, true); };
    // A tap on an open row closes it and does nothing else; so does the tap a swipe ends in.
    const click = (e) => { if (at.current.x || e.timeStamp - (at.current.swiped || -1e9) < 350) { e.preventDefault(); e.stopPropagation(); if (at.current.x && openRow === m && e.timeStamp - (at.current.swiped || -1e9) >= 350) m.close(); } };
    const sc = n.closest(".nx-scroll, .nx-sheet__b"), scroll = () => { if (at.current.x) m.close(); };
    n.addEventListener("touchstart", down, { passive: true }); n.addEventListener("touchmove", move, { passive: false }); n.addEventListener("touchend", up); n.addEventListener("touchcancel", up); n.addEventListener("click", click, true); sc?.addEventListener("scroll", scroll, { passive: true });
    return () => { n.removeEventListener("touchstart", down); n.removeEventListener("touchmove", move); n.removeEventListener("touchend", up); n.removeEventListener("touchcancel", up); n.removeEventListener("click", click, true); sc?.removeEventListener("scroll", scroll); if (openRow === m) openRow = null; };
  }, [off]);
  return (
    <div className="nx-swipe">
      <div className="nx-swipe__a" ref={back} aria-hidden="true" inert="" style={{ visibility: "hidden" }}>{list.map((a) => <button type="button" key={a.text} className="nx-swipe__b" data-red={a.red ? "" : undefined} tabIndex={-1} onClick={() => { me.current.close(); a.onClick(); }}>{a.icon && <Icon name={a.icon} size={22} />}<span>{a.text}</span></button>)}</div>
      <div className="nx-swipe__c" ref={row}>{children}</div>
    </div>
  );
}

/** The search field that also takes a hand scanner. A burst of keys ending in Enter goes to onScan(code) and leaves the typed text as it was;
 *  typing goes to onChange, and Enter after typing to onEnter(text). With no field in focus, today's listener (barcodeListener.js) hears the
 *  scanner, while this screen is in front with nothing over it. onCamera: shows the scan button. */
export function ScanField({ value, onChange, onScan, onEnter, onCamera, placeholder = "Name, or scan a code", ...p }) {
  const scr = useScreen(), box = useRef(null), last = useRef(onScan), b = useRef({ buf: "", at: 0, before: "" }); last.current = onScan;
  useEffect(() => { if (!scr.active) return undefined; installBarcodeListener(); return subscribeBarcode((code) => { if (!box.current?.closest("[inert]")) last.current(String(code).trim()); }); }, [scr.active]);
  const key = (e) => {
    const s = b.current, quick = e.timeStamp - s.at <= 80;                                  // faster than a person types, as in today's shelf check
    if (e.key === "Enter") { if (e.nativeEvent.isComposing) return; e.preventDefault(); const code = s.buf.trim(); s.buf = ""; if (quick && code.length >= 6) { onChange(s.before); onScan(code); } else if (e.target.value.trim()) onEnter?.(e.target.value.trim()); return; }
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!quick) { s.buf = ""; s.before = e.target.value; } s.at = e.timeStamp; s.buf += e.key;
  };
  return <div ref={box}><Search value={value} onChange={onChange} placeholder={placeholder} onKeyDown={key} {...p}>{onCamera && <IconButton icon="scan" size={22} label="Scan with the camera" onClick={(e) => { e.preventDefault(); onCamera(); }} />}</Search></div>;
}
