// The opened product's photos: the original and the other one side by side, or one alone (Junid, 25 Dec 2026).
// ONE ZOOM FOR BOTH: a pinch, a drag or a double tap on either photo moves both to the same spot at the same size, so a
// place on the original always lines up with the same place on the other. The zoom is kept as a share of each photo
// (not in pixels), so it holds when the two have different shapes. Only `transform` is written while a finger moves.
// The page itself never zooms (device/zoomLock.js): this is the photos' own transform.
import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const ZOOM_MAX = 4;
export const ZOOM_DOUBLE = 2.5;
export const DOUBLE_TAP_MS = 320, TAP_PX = 10;
const SWIPE_PX = 50, FULL_WAIT_MS = 250;
export const NO_CALLOUT = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" };
/** Keep the picture covering the screen: pan limited to what the zoom makes bigger than the box. Pure. */
export function clampZoom(z, w, h) {
  const k = Math.min(ZOOM_MAX, Math.max(1, z.k));
  const mx = (w * (k - 1)) / 2, my = (h * (k - 1)) / 2;
  return { k, x: k === 1 ? 0 : Math.min(mx, Math.max(-mx, z.x)), y: k === 1 ? 0 : Math.min(my, Math.max(-my, z.y)) };
}
/** Zoom to k keeping the point (px, py), measured from the box centre, where it is. Pure. */
export function zoomAbout(z, k, px, py, w, h) {
  const nk = Math.min(ZOOM_MAX, Math.max(1, k));
  const r = nk / z.k;
  return clampZoom({ k: nk, x: px - (px - z.x) * r, y: py - (py - z.y) * r }, w, h);
}
/** A photo of this shape as large as it goes in the box. Pure. */
export const fit = (ratio, w, h) => { const width = Math.min(w, h * ratio); return { w: width, h: width / ratio }; };
/** The transform of one photo: x and y are shares of ITS OWN size, so the same z puts the same place in the same spot. */
export const place = (z) => (z.k === 1 ? "" : `translate(${(z.x * 100).toFixed(3)}%, ${(z.y * 100).toFixed(3)}%) scale(${z.k.toFixed(4)})`);

/**
 * One photo: from the phone when it is there; else the small one it already has (the list's) while the 1280 px copy
 * arrives; and, with `full`, the photo's own file once it is loaded and decoded: it takes the small one's place in one go.
 */
export function ViewImg({ url, photos, thumb, alt, style, full = false, onShape = null }) {
  const [got, setGot] = useState(() => ({ url, src: photos ? photos.peek(url) : url }));
  const [big, setBig] = useState(null);
  useEffect(() => {
    if (!photos) return undefined;
    let live = true;
    photos.get(url).then((src) => { if (live) setGot({ url, src }); }, () => { if (live) setGot({ url, src: url }); });
    return () => { live = false; };
  }, [url, photos]);
  useEffect(() => {
    if (!full || !photos || typeof Image !== "function") return undefined;
    let live = true, im = null;
    // A product he only passes by is not worth its full file.
    const t = setTimeout(() => { im = new Image(); im.decoding = "async"; im.src = url; Promise.resolve(im.decode ? im.decode() : null).then(() => { if (live && im.naturalWidth) setBig(url); }, () => {}); }, FULL_WAIT_MS);
    return () => { live = false; clearTimeout(t); if (im && !im.complete) im.src = ""; };
  }, [url, full, photos]);
  const ready = big === url ? url : !photos ? url : got.url === url && got.src ? got.src : photos.peek(url);
  return <img src={ready || (thumb ? thumb(url) : url)} alt={alt} draggable={false} decoding="async" style={style} data-full={big === url ? "true" : undefined}
    onLoad={(e) => { const i = e.currentTarget; if (onShape && i.naturalWidth && i.naturalHeight) onShape(i.naturalWidth / i.naturalHeight); }}
    onError={(e) => { if (e.currentTarget.src !== url) e.currentTarget.src = url; }} />;
}

/**
 * The touches of the pair. `boxes()` → each photo's centre on the screen and its size; `z()` / `set(z, soft)` read and
 * move both; `swipe(±1)` steps to another product, at normal size only. No DOM in here.
 */
export function pairGestures({ boxes, z, set, swipe, now = () => Date.now() }) {
  let g = null, last = { at: 0, x: 0, y: 0 };
  const under = (x) => { const b = boxes(); return b.reduce((a, c) => (Math.abs(c.cx - x) < Math.abs(a.cx - x) ? c : a), b[0]); };
  const gap = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const pan = (t) => { g = { mode: "pan", x: t.clientX, y: t.clientY, z: z(), b: under(t.clientX), moved: false }; };
  const toggle = (x, y) => { const b = under(x), c = z(); set(c.k > 1 ? { k: 1, x: 0, y: 0 } : zoomAbout(c, ZOOM_DOUBLE, (x - b.cx) / b.w, (y - b.cy) / b.h, 1, 1), true); };
  return {
    toggle,
    start(e) {
      const t = e.touches || [];
      if (t.length === 2) { const mx = (t[0].clientX + t[1].clientX) / 2; g = { mode: "pinch", d: gap(t) || 1, z: z(), b: under(mx), mx, my: (t[0].clientY + t[1].clientY) / 2 }; }
      else if (t.length === 1) pan(t[0]);
      else g = null;
    },
    move(e) {
      const t = e.touches || []; if (!g) return;
      const { b } = g;
      if (g.mode === "pinch" && t.length === 2) {
        // The place that was between the fingers stays between them, also when the hand moves.
        const mx = (t[0].clientX + t[1].clientX) / 2, my = (t[0].clientY + t[1].clientY) / 2;
        const at = zoomAbout(g.z, g.z.k * (gap(t) / g.d), (g.mx - b.cx) / b.w, (g.my - b.cy) / b.h, 1, 1);
        set(clampZoom({ k: at.k, x: at.x + (mx - g.mx) / b.w, y: at.y + (my - g.my) / b.h }, 1, 1));
      } else if (g.mode === "pan" && t.length === 1) {
        const dx = t[0].clientX - g.x, dy = t[0].clientY - g.y;
        if (Math.hypot(dx, dy) > TAP_PX) g.moved = true;
        if (g.z.k > 1) set(clampZoom({ k: g.z.k, x: g.z.x + dx / b.w, y: g.z.y + dy / b.h }, 1, 1));
      }
    },
    end(e) {
      const left = (e.touches || []).length, p = (e.changedTouches || [])[0], was = g; if (!was) return;
      if (left === 1) { pan(e.touches[0]); g.moved = true; return; }                  // a finger lifted out of a pinch: the other pans on
      if (left) return;
      g = null;
      if (was.mode === "pinch" || !p) { if (z().k <= 1.02) set({ k: 1, x: 0, y: 0 }); return; }
      const dx = p.clientX - was.x, dy = p.clientY - was.y;
      if (was.z.k === 1 && Math.abs(dx) >= SWIPE_PX && Math.abs(dx) >= Math.abs(dy)) { last.at = 0; swipe(dx < 0 ? 1 : -1); return; }
      if (was.moved || Math.hypot(dx, dy) > TAP_PX) { last.at = 0; return; }
      const t = now();
      if (t - last.at < DOUBLE_TAP_MS && Math.hypot(p.clientX - last.x, p.clientY - last.y) < 40) { last.at = 0; toggle(p.clientX, p.clientY); } else last = { at: t, x: p.clientX, y: p.clientY };
    },
  };
}

/** items: [{ url, label }] (one or two). `onOpen(item)` shows one photo on its own, full screen. */
export default function PhotoPair({ items, photos, thumb, onSwipe, onOpen = null }) {
  const strip = useRef(null), clips = useRef([]), pics = useRef([]), z = useRef({ k: 1, x: 0, y: 0 }), raf = useRef(0), touchedAt = useRef(0);
  const [box, setBox] = useState(null);                    // the room for one photo
  const [shape, setShape] = useState({});                  // url → width / height
  const [zoomed, setZoomed] = useState(false);
  const pair = items.length > 1;
  useLayoutEffect(() => {
    const el = clips.current[0]; if (!el || !el.clientWidth) return undefined;
    const read = () => setBox((b) => (b && b.w === el.clientWidth && b.h === el.clientHeight ? b : { w: el.clientWidth, h: el.clientHeight }));
    read(); if (typeof ResizeObserver !== "function") return undefined;
    const o = new ResizeObserver(read); o.observe(el); return () => o.disconnect();
  }, [pair]);
  const draw = () => { raf.current = 0; for (const p of pics.current) if (p) { p.style.transform = place(z.current); p.dataset.k = z.current.k.toFixed(2); } };
  // A photo that comes in while zoomed takes the same place.
  useLayoutEffect(draw);
  const letGo = useRef(null);   // the mouse listeners of a drag under way
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); letGo.current?.(); }, []);
  const live = useRef({}); live.current = { onSwipe };
  const hands = useRef(null);
  if (!hands.current) hands.current = pairGestures({
    boxes: () => clips.current.filter(Boolean).map((c, n) => { const r = c.getBoundingClientRect ? c.getBoundingClientRect() : { left: 0, top: 0, width: 1, height: 1 }, p = pics.current[n]; return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: (p && p.offsetWidth) || r.width || 1, h: (p && p.offsetHeight) || r.height || 1 }; }).concat(clips.current.some(Boolean) ? [] : [{ cx: 0, cy: 0, w: 1, h: 1 }]),
    z: () => z.current,
    set: (next, soft) => {
      z.current = next; setZoomed(next.k > 1);
      for (const p of pics.current) if (p) p.style.transition = soft ? "transform .24s cubic-bezier(.2,.85,.25,1)" : "none";
      if (typeof requestAnimationFrame !== "function") draw(); else if (!raf.current) raf.current = requestAnimationFrame(draw);
    },
    swipe: (n) => live.current.onSwipe?.(n),
  });
  const h = hands.current, touch = (f) => (e) => { touchedAt.current = Date.now(); f(e); };
  // A mouse: drag to move, double click to zoom.
  const mouse = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest?.("button")) return; const as = (m) => [{ clientX: m.clientX, clientY: m.clientY }];
    h.start({ touches: as(e) }); const mv = (m) => h.move({ touches: as(m) }), up = () => { letGo.current = null; for (const [t, f] of [["pointermove", mv], ["pointerup", up], ["pointercancel", up]]) window.removeEventListener(t, f); };
    letGo.current?.(); letGo.current = up; for (const [t, f] of [["pointermove", mv], ["pointerup", up], ["pointercancel", up]]) window.addEventListener(t, f);
  };
  return (
    <div ref={strip} data-testid="viewer-strip" className="npv-strip" onClick={(e) => e.stopPropagation()} onDragStart={(e) => e.preventDefault()} onPointerDown={mouse}
      onDoubleClick={(e) => { if (Date.now() - touchedAt.current > 800) h.toggle(e.clientX, e.clientY); }}
      onTouchStart={touch(h.start)} onTouchMove={touch(h.move)} onTouchEnd={touch(h.end)} onTouchCancel={touch(h.end)}
      style={{ touchAction: "none", overflow: "hidden", ...NO_CALLOUT }}>
      <div {...(pair ? { "data-testid": "viewer-compare" } : {})} className="npv-pair">
        {items.map((c, n) => {
          const s = box && shape[c.url] ? fit(shape[c.url], box.w, box.h) : null;
          return (
            <div key={n} className="npv-pane" ref={(el) => { clips.current[n] = el; }}>
              <div ref={(el) => { pics.current[n] = el; }} data-testid={`pair-pic-${n}`} className="npv-pic" style={s ? { width: s.w, height: s.h } : { width: "100%", height: "100%" }}>
                {/* key = the address: a new photo never keeps the old one on screen while it loads. */}
                <ViewImg key={c.url} url={c.url} photos={photos} thumb={thumb} alt={c.label} full onShape={(r) => setShape((m) => (m[c.url] && Math.abs(m[c.url] - r) < 0.02 ? m : { ...m, [c.url]: r }))}
                  style={{ width: "100%", height: "100%", objectFit: "contain", display: "block", pointerEvents: "none", WebkitUserDrag: "none", ...NO_CALLOUT }} />
              </div>
              {onOpen && <button type="button" className="npv-lab" data-testid={`viewer-tap-${n}`} aria-label={`${c.label}: show this photo on its own`} onClick={(e) => { e.stopPropagation(); onOpen(c); }}
                style={{ top: !zoomed && s && box ? Math.max(4, (box.h - s.h) / 2 - 40) : 4 }}><span data-testid={!pair ? "single-label" : n === 0 ? "compare-original" : "compare-generated"}>{c.label}</span>
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" /></svg></button>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
