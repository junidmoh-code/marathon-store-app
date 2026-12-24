// ─── THE PARTS EVERY SCREEN IS MADE OF (S145-REDESIGN, plan/components.md) ───
// Presentation only: no data, no permissions, no writes.
import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { useNav, useScreen } from "./nav";
import { useOverlay } from "./overlays";
import { SCREENS } from "./registry";
export { Icon };
export const cx = (...a) => a.filter(Boolean).join(" ");
const layer = (id) => document.getElementById(id);

// ── A screen: bar, large title, scrolling content ──
/** title; context: node over the large title; trail: bar buttons; under: search / segments that stay under the bar; large=false for a detail.
 *  footer: the buttons fixed at the bottom. side: a panel that places itself beside the content (a computer). */
export function Page({ title, back, context, trail, under, stick = 0, large = true, footer, side, children, ...rest }) {
  const nav = useNav(), scr = useScreen(); const box = useRef(null), bar = useRef(null), foot = useRef(null);
  // The list keeps free what the bottom bar really takes, however tall it is.
  const hasFoot = !!footer;
  useLayoutEffect(() => {
    const f = foot.current, b = box.current; if (!f || !b) return undefined;
    const fit = () => b.style?.setProperty?.("--nx-foot", `${f.offsetHeight}px`); fit();
    const o = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit); o?.observe(f);
    return () => { o?.disconnect(); b.style?.removeProperty?.("--nx-foot"); };
  }, [hasFoot]);
  const list = nav.stacks[nav.tab] || [], prev = list[list.length - 2];
  const longTitle = back || prev?.params?.title || SCREENS[prev?.key]?.title || "Back";
  const backTitle = longTitle.length > 10 && window.innerWidth < 360 ? "Back" : longTitle;   // as an iPhone does when it does not fit
  useEffect(() => { const n = box.current; nav.scrollers.set(scr.id, n); const on = () => bar.current?.toggleAttribute("data-solid", n.scrollTop > (large ? 34 : 4)); on(); n.addEventListener("scroll", on, { passive: true }); return () => { n.removeEventListener("scroll", on); nav.scrollers.delete(scr.id); }; }, [scr.id, large, nav.scrollers]);
  return (
    <>
      <div className="nx-scroll" ref={box} style={stick ? { "--nx-stick": `${stick}px` } : undefined} {...rest}>
        <header className="nx-nav" ref={bar} data-inline={large ? undefined : ""}>
          <div className="nx-nav__lead">{scr.canBack && <button type="button" className="nx-back" onClick={() => nav.pop()} aria-label={`Back to ${backTitle}`}><Icon name="back" size={22} /><span className="nx-clip">{backTitle}</span></button>}</div>
          <div className="nx-nav__title nx-clip" aria-hidden={large || undefined}>{title}</div>
          <div className="nx-nav__trail">{trail}</div>
        </header>
        {large && <div className="nx-large">{context}<h1 className="nx-t-lt">{title}</h1></div>}
        {under && <div className={stick ? "nx-stickybar" : undefined}><div className="nx-under">{under}</div></div>}
        {children}
      </div>
      {footer && <div className="nx-footslot" ref={foot}>{footer}</div>}
      {side}
    </>
  );
}
export const IconButton = ({ icon, label, size = 24, ...p }) => <button type="button" className="nx-ib" aria-label={label} title={label} {...p}><Icon name={icon} size={size} /></button>;

// ── Lists ──
export function Group({ header, footer, inset, children }) {
  if (!React.Children.toArray(children).length) return null;
  return <section className="nx-group">{header && <div className="nx-group__h nx-t-fn">{header}</div>}<div className="nx-group__b" style={inset ? { "--nx-inset": `${inset}px` } : undefined}>{children}</div>{footer && <div className="nx-group__f nx-t-fn">{footer}</div>}</section>;
}
/** count: a plain number. badge: a red capsule, only for something that went wrong. check: true or false for a row that can be
 *  chosen (its place is kept, so nothing moves); leave it out for any other row. */
export function Row({ icon, title, sub, value, count, badge, chevron, check, red, button, onClick, right, disabled, ...p }) {
  const inner = <>{icon && <span className="nx-row__ic"><Icon name={icon} size={18} /></span>}<span className="nx-row__t"><span>{title}</span>{sub && <span className="nx-t-fn nx-l2">{sub}</span>}</span>{value != null && value !== "" && <span className="nx-row__v nx-clip">{value}</span>}{count ? <span className="nx-l2 nx-num">{count}</span> : null}{badge ? <span className="nx-badge">{badge}</span> : null}{right}{check != null && <Icon name="check" size={20} className="nx-amber" style={{ visibility: check ? undefined : "hidden" }} />}{chevron && <Icon name="chevron" size={15} className="nx-row__c" />}</>;
  const cls = cx("nx-row", sub && "nx-row--2", red && "nx-row--red", button && "nx-row--button");
  return onClick ? <button type="button" className={cls} onClick={onClick} disabled={disabled} {...p}>{inner}</button> : <div className={cls} {...p}>{inner}</div>;
}
/** A row that opens a screen of the app. */
export function NavRow({ to, params, title, icon, value, count, badge, sub }) { const nav = useNav(); return <Row icon={icon} title={title || SCREENS[to].title} sub={sub} value={value} count={count} badge={badge} chevron onClick={() => nav.push(to, params)} data-to={to} />; }
export const Switch = ({ on, onChange, label, disabled }) => <button type="button" role="switch" aria-checked={!!on} aria-label={label} disabled={disabled} className="nx-switch" onClick={() => onChange(!on)} />;
export const SwitchRow = ({ icon, title, sub, on, onChange, disabled }) => <Row icon={icon} title={title} sub={sub} right={<Switch on={on} onChange={onChange} label={title} disabled={disabled} />} />;
export const DayHeader = ({ label, count, open, onToggle, note }) => <button type="button" className="nx-day" aria-expanded={open} onClick={onToggle}><span>{label}</span><span className="nx-l2 nx-num" style={{ fontWeight: 400 }}>{count}</span>{note && <span className="nx-l2 nx-t-fn nx-clip">{note}</span>}<Icon name="chevron" size={15} className="nx-day__c" /></button>;
export function Photo({ src, size, icon = "shoe", children, radius, ...p }) {
  const [bad, setBad] = useState(null);
  return <span className="nx-ph" style={{ width: size, height: size, borderRadius: radius }} {...p}>{src && bad !== src ? <img src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setBad(src)} /> : <Icon name={icon} size={Math.round((typeof size === "number" ? size : 60) * 0.46)} />}{children}</span>;
}

/** A warning under a group: its first sentence in yellow, the rest as ordinary small print. */
export function Warn({ text }) { const i = String(text).indexOf(". "); const first = i < 0 ? text : text.slice(0, i + 1); return <span className="nx-warn"><b><Icon name="warning" size={14} />{first}</b>{i >= 0 && <span>{text.slice(i + 2)}</span>}</span>; }
/** parts: [[number, tone, word]] tone: "amber" | "red" | undefined. thin: the 4px one inside a row. */
export function SplitBar({ parts, thin }) { const list = parts.filter(([n]) => n > 0); return <><div className="nx-split" data-thin={thin ? "" : undefined} aria-hidden="true">{list.length ? list.map(([n, tone, word]) => <span key={word} data-tone={tone} style={{ flex: n }} />) : <span style={{ flex: 1, opacity: .4 }} />}</div>{!thin && <div className="nx-t-fn nx-l2 nx-num">{parts.map(([n, , word]) => `${n} ${word}`).join(" · ")}</div>}</>; }
/** A row of pictures that scrolls sideways. items: [{ key, label, node, onClick }] */
export const Shelf = ({ items, size = 64, bleed }) => <div className="nx-shelf" data-bleed={bleed ? "" : undefined}>{items.map((i) => <button type="button" key={i.key} className="nx-shelfb" aria-label={i.label} style={{ width: size, height: size }} onClick={i.onClick}>{i.node}</button>)}</div>;

// ── Controls ──
/** options: [[value, text, count]]. In place of the count also { count, disabled }: a disabled one is grey and cannot be chosen. */
export function Segmented({ options, value, onChange, label }) {
  const i = options.findIndex((o) => o[0] === value);
  return <div className="nx-seg" role="group" aria-label={label}><span aria-hidden="true" className="nx-seg__th" style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${Math.max(0, i) * 100}%)`, opacity: i < 0 ? 0 : 1 }} />{options.map(([v, text, more]) => { const { count, disabled } = more && typeof more === "object" && !React.isValidElement(more) ? more : { count: more }; return <button type="button" key={v} className="nx-seg__b" aria-pressed={v === value} disabled={disabled || undefined} onClick={() => onChange(v)}>{text}{count != null && <small>{count}</small>}</button>; })}</div>;
}
export function Search({ value, onChange, placeholder, children, inputRef, ...p }) {
  return <div className="nx-search"><label className="nx-search__f"><Icon name="search" size={18} /><input ref={inputRef} type="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false} value={value} placeholder={placeholder} aria-label={placeholder} onChange={(e) => onChange(e.target.value)} {...p} /><IconButton icon="clear" size={18} label="Clear search" style={{ visibility: value ? "visible" : "hidden" }} onMouseDown={(e) => e.preventDefault()} onClick={() => onChange("")} />{children}</label></div>;
}
/** The search field under the large title of an area's first screen (see screens/find.jsx). */
export const RootSearch = (p) => <Search {...p} />;
export const Button = ({ kind = "fill", busy, children, disabled, ...p }) => <button type="button" className={`nx-btn nx-btn--${kind}`} disabled={disabled || busy} {...p}>{busy ? <span className="nx-spin" role="status" aria-label="Working" /> : children}</button>;
export const Stepper = ({ onMinus, onPlus, label, minusOff, plusOff }) => <span className="nx-step"><button type="button" className="nx-stepb" aria-label={`Less ${label || ""}`} disabled={minusOff} onClick={onMinus}><Icon name="minus" size={17} /></button><button type="button" className="nx-stepb" aria-label={`More ${label || ""}`} disabled={plusOff} onClick={onPlus}><Icon name="plus" size={17} /></button></span>;

// ── Things that open over the screens ──
/** Stays mounted long enough to slide away; shows its last content while it does. */
function useHeld(open, ms) { const [held, setHeld] = useState(open), [live, setLive] = useState(false); useEffect(() => { if (open) { setHeld(true); return undefined; } setLive(false); const t = setTimeout(() => setHeld(false), ms); return () => clearTimeout(t); }, [open, ms]); useLayoutEffect(() => { if (open && held) { const a = requestAnimationFrame(() => setLive(true)); return () => cancelAnimationFrame(a); } return undefined; }, [open, held]); return [open || held, open && live]; }
function useLast(open, node) { const last = useRef(node); if (open) last.current = node; return last.current; }
// While something is open over the screens, they take no taps or keys; the focus comes back to where it was.
let covers = 0; const BEHIND = ".nx-stage, .nx-tabbar, .nx-side";
const cover = (n) => { covers += n; document.querySelectorAll(BEHIND).forEach((e) => e.toggleAttribute("inert", covers > 0)); };
function useFocusIn(box, on) {
  useEffect(() => {
    if (!on) return undefined; const from = document.activeElement; cover(1);
    if (box.current && !box.current.contains(from)) box.current.focus({ preventScroll: true });
    return () => { cover(-1); if (from && from !== document.body && from.isConnected && !/^(INPUT|TEXTAREA)$/.test(from.tagName)) from.focus({ preventScroll: true }); };
  }, [box, on]);
}
// While it slides away it still shows its last buttons, and those know nothing of what the first tap began: inert keeps a second
// Enter from pressing them (next.css already keeps the finger and the mouse away). That Enter placed an order twice.
// deaf: the same, whatever the browser does with the focus meanwhile. Only for its own buttons: a window opened from inside this
// one hangs under it in React, not on the page, and must stay alive.
const deaf = (e) => { if (e.currentTarget.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } };
function Over({ id, open, onScrim, scrim = true, ms = 480, role = "dialog", label, children }) {
  const [mounted, live] = useHeld(open, ms); const kids = useLast(open, children); const box = useRef(null); useFocusIn(box, open && live && role !== "status"); if (!mounted || !layer(id)) return null;
  return createPortal(<div ref={box} tabIndex={role === "status" ? undefined : -1} className="nx-hold" data-open={live ? "" : undefined} inert={open ? undefined : ""} onClickCapture={open ? undefined : deaf} role={role} aria-modal={role === "status" ? undefined : "true"} aria-label={label}>{scrim && <div className="nx-scrim" onClick={onScrim} />}{kids}</div>, layer(id));
}
/** detent: "medium" | "tall" | "large" | "fit" (as tall as its content) | "content" (the same, at least half the screen, and it
 *  keeps the height it opened with plus 48px of room, so a line that appears later never moves what is under a finger). scrimCloses=false where today a tap outside does nothing. */
/** sticky: only its ✕ closes it (where closing loses what was typed): dragging and Back leave it open. */
export function Sheet({ open, onClose, title, lead, detent = "large", footer, scrimCloses = true, sticky, label, children }) {
  useOverlay(open, sticky ? () => {} : onClose); const [big, setBig] = useState(false); useEffect(() => { if (open) setBig(false); }, [open]);
  const el = useRef(null), body = useRef(null), drag = useRef(null); const [fixed, setFixed] = useState(0); const size = big || detent === "large" ? "calc(100% - var(--m-top) - 10px)" : detent === "tall" ? "min(80%, 680px)" : detent === "medium" ? "min(62%, 560px)" : detent === "content" && fixed ? `max(50%, ${fixed}px)` : "auto";
  useLayoutEffect(() => { if (open && detent === "content" && el.current) { el.current.style.height = "auto"; const h = el.current.offsetHeight + 48; el.current.style.height = `max(50%, ${h}px)`; setFixed(h); } }, [open, detent]);
  const start = (e) => { if (e.pointerType === "mouse" || window.innerWidth >= 768 || e.target.closest("button,input")) return; drag.current = { y: e.clientY, t: e.timeStamp, dy: 0 }; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e) => { const d = drag.current; if (!d) return; d.dy = e.clientY - d.y; el.current.style.transition = "none"; el.current.style.transform = `translateY(${Math.max(d.dy, -14)}px)`; };
  const end = (e) => { const d = drag.current; if (!d) return; drag.current = null; const v = d.dy / Math.max(1, e.timeStamp - d.t); el.current.getBoundingClientRect(); el.current.style.transition = ""; el.current.style.transform = ""; if (e.type === "pointerup") { if (d.dy > 110 || (v > .5 && d.dy > 30)) { if (!sticky) onClose(); } else if (d.dy < -36 && detent !== "fit") setBig(true); } };
  return (
    <Over id="nx-sheets" open={open} onScrim={scrimCloses ? onClose : undefined} label={label || (typeof title === "string" ? title : undefined)}>
      <div className="nx-sheet" ref={el} style={{ height: size, maxHeight: "calc(100% - var(--m-top) - 10px)" }}>
        <div className="nx-sheet__h" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>{lead}{title && title !== " " && <span className="nx-t-t2 nx-clip">{title}</span>}<button type="button" className="nx-x" aria-label="Close" onClick={onClose}><span><Icon name="close" size={15} /></span></button></div>
        <div className="nx-sheet__b" ref={body}>{children}</div>
        {footer && <div className="nx-sheet__f">{footer}</div>}
      </div>
    </Over>
  );
}
export function Cover({ open, onClose, title, done, closeText = "Close", children }) {
  useOverlay(open, onClose);
  return <Over id="nx-covers" open={open} scrim={false} label={title}><div className="nx-cover"><header className="nx-nav" data-inline="" style={{ flex: "none" }}><div className="nx-nav__lead"><button type="button" className="nx-back" onClick={onClose} style={{ paddingLeft: 12 }}>{closeText}</button></div><div className="nx-nav__title nx-clip">{title}</div><div className="nx-nav__trail">{done}</div></header><div className="nx-sheet__b" style={{ paddingInline: 0 }}>{children}</div></div></Over>;
}
/** items: [{ text, onClick, red, check }] */
export function ActionSheet({ open, onClose, title, message, items = [], cancel = "Cancel" }) {
  useOverlay(open, onClose);
  return <Over id="nx-menus" open={open} onScrim={onClose} label={title}><div className="nx-as"><div className="nx-as__b">{(title || message) && <div className="nx-as__t nx-t-fn">{title && <b style={{ display: "block" }}>{title}</b>}{message}</div>}{items.filter(Boolean).map((i) => <button type="button" key={i.key || i.text} className="nx-as__i" data-red={i.red ? "" : undefined} disabled={i.disabled} onClick={() => { onClose(); i.onClick(); }}>{i.text}{i.check ? "  ✓" : ""}</button>)}</div><div className="nx-as__b"><button type="button" className="nx-as__i nx-as__c" onClick={onClose}>{cancel}</button></div></div></Over>;
}
/** Escape is the alert's Cancel: the button called "Cancel", or the one marked cancel: true. Without one it does nothing. */
const alerts = [];
function useEscape(open, buttons) {
  const now = useRef(buttons); now.current = buttons;
  useEffect(() => {
    if (!open) return undefined; const me = {}; alerts.push(me);
    const key = (e) => { if (e.key !== "Escape" || e.repeat || e.isComposing || alerts[alerts.length - 1] !== me) return; const c = now.current.find((b) => b.cancel) || now.current.find((b) => b.text === "Cancel"); if (!c || c.disabled) return; e.preventDefault(); e.stopImmediatePropagation(); c.onClick(); };
    window.addEventListener("keydown", key, true); return () => { alerts.splice(alerts.indexOf(me), 1); window.removeEventListener("keydown", key, true); };
  }, [open]);
}
/** Its place keeps one height: before the picture is there, and empty when it does not come. */
function AlertPicture({ src }) { const [bad, setBad] = useState(null); return <div className="nx-al__p">{src && bad !== src && <img key={src} src={src} alt="" decoding="async" onError={() => setBad(src)} />}</div>; }
/** buttons: [{ text, onClick, red, bold, cancel }]. The first is what the back button does. picture: an address, shown above the title; "" keeps its place empty. */
export function Alert({ open, title, message, picture, buttons = [] }) {
  useOverlay(open, () => buttons[0]?.onClick()); useEscape(open, buttons);
  return <Over id="nx-alerts" open={open} ms={200} role="alertdialog" label={title}><div className="nx-al">{picture != null && <AlertPicture src={picture} />}<div className="nx-al__t"><span className="nx-t-h">{title}</span>{message && <span className="nx-t-fn">{message}</span>}</div><div className="nx-al__b" data-stack={buttons.length > 2 || buttons.some((b) => b.text.length > 15) ? "" : undefined}>{buttons.map((b) => <button type="button" key={b.text} className={cx("nx-alb", b.red && "nx-red")} style={{ fontWeight: b.bold ? 600 : 400 }} disabled={b.disabled} onClick={b.onClick}>{b.text}</button>)}</div></div></Over>;
}
/** A menu that opens from its own button. items: [{ text, icon, onClick, red, gap }]. button(open) draws the trigger. */
export function Menu({ items, label = "More", icon = "more", open: held, onOpenChange, children, className }) {
  const [own, setOwn] = useState(false); const open = held ?? own; const set = (v) => { setOwn(v); onOpenChange?.(v); }; const btn = useRef(null), [at, setAt] = useState({}); useOverlay(open, () => set(false)); const list = items.filter(Boolean);
  useLayoutEffect(() => { if (!open || !btn.current) return; const r = btn.current.getBoundingClientRect(), a = layer("nx-menus").getBoundingClientRect(); const h = list.length * 46; const up = r.bottom + h + 20 > a.bottom && r.top - a.top > h; const right = r.left + r.width / 2 > a.left + a.width / 2; setAt({ ...(right ? { right: Math.max(8, a.right - r.right) } : { left: Math.max(8, r.left - a.left) }), ...(up ? { bottom: a.bottom - r.top + 4 } : { top: Math.min(r.bottom - a.top + 4, Math.max(60, a.height - h - 20)) }), transformOrigin: `${right ? "right" : "left"} ${up ? "bottom" : "top"}` }); }, [open, list.length]);
  if (!list.length) return null;
  return <><button type="button" ref={btn} className={className || "nx-ib"} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={children ? undefined : label} onClick={() => set(!open)}>{children || <Icon name={icon} size={24} />}</button><Over id="nx-menus" open={open} ms={180} role="menu" label={label} onScrim={() => set(false)}><div className="nx-menu" style={at}>{list.map((i) => <button type="button" role="menuitem" key={i.key || i.text} className={cx("nx-mi", i.red && "nx-red")} data-gap={i.gap ? "" : undefined} disabled={i.disabled} onClick={() => { set(false); i.onClick(); }}><span>{i.text}</span>{i.icon && <Icon name={i.icon} size={20} />}</button>)}</div></Over></>;
}
// ── Toasts, one at a time ──
let toast = null; const subs = new Set(); let timer = 0; const tell = () => subs.forEach((f) => f());
export function showToast(t, ms = 3000) { clearTimeout(timer); toast = t; tell(); if (t && ms) timer = setTimeout(() => { toast = null; tell(); }, ms); }
/** Shown while given (the engine keeps its own clock for these); otherwise the last showToast(). */
export function Toasts() { const t = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => toast); return <ToastView t={t} onClose={() => showToast(null)} />; }
export function ToastView({ t, onClose }) { return <Over id="nx-toasts" open={!!t} scrim={false} ms={200} role="status">{t && <div className="nx-toast" style={{ pointerEvents: "auto" }}><Icon name={t.bad ? "warning" : t.icon || "check"} size={20} className={t.bad ? "nx-red" : "nx-green"} /><span style={{ flex: 1, minWidth: 0 }}>{t.text}</span>{t.action && <button type="button" className="nx-toast__a" onClick={t.action.onClick}>{t.action.text}</button>}<IconButton icon="close" size={16} label="Dismiss" style={{ color: "var(--m-l2)" }} onClick={onClose} /></div>}</Over>; }

// ── States ──
export const State = ({ icon = "box", title, text, action, second }) => <div className="nx-state"><Icon name={icon} size={46} /><div className="nx-t-t3">{title}</div>{text && <div className="nx-t-sub nx-l2" style={{ maxWidth: 300 }}>{text}</div>}{action && <Button kind={action.kind || "tint"} onClick={action.onClick}>{action.text}</Button>}{second && <Button kind="plain" onClick={second.onClick} style={{ marginTop: 0 }}>{second.text}</Button>}</div>;
export const SkeletonRows = ({ n = 6, photo = 56 }) => <div role="status" aria-label="Loading">{Array.from({ length: n }, (_, i) => <div key={i} className="nx-item" style={{ "--nx-ph": `${photo}px`, minHeight: photo + 16 }}><span className="nx-skel" style={{ width: photo, height: photo, borderRadius: 10 }} /><span style={{ display: "grid", gap: 8, flex: 1 }}><span className="nx-skel" style={{ height: 14, width: `${64 - (i % 3) * 12}%` }} /><span className="nx-skel" style={{ height: 11, width: `${40 + (i % 2) * 12}%` }} /></span></div>)}</div>;
