// ─── SHARED PARTS OF THE NEW DESIGN (S145-REDESIGN, 23 Dec 2026) ─────────────
// Presentation only: no data, no permissions, no writes. A screen keeps its own
// state and handlers and passes them in. Styles are in shell.css.
import React, { useEffect, useRef, useState } from "react";
import "./shell.css";
import { Icon } from "./icons";
export { Icon };

const cx = (...a) => a.filter(Boolean).join(" ");

/** The bright mountain behind the top of a rebuilt screen. */
export const Scene = ({ low = false }) => <div aria-hidden="true" className={cx("sh-scene", low && "sh-scene--low")} />;

/** Page body. `tabs`: leave room for the tab bar. `cart`: and for the cart bar over it. */
export function Page({ tabs = true, cart = false, low = false, children, ...rest }) {
  return <div {...rest} className={cx("sh-page", tabs && "sh-page--tabs", cart && "sh-page--cart")}><Scene low={low} />{children}</div>;
}

/** Round back button, big title, trailing controls; a small bar with the same back button fades in once the title scrolls away. */
export function ScreenHeader({ onBack, backLabel = "Back to home", eyebrow, title, trail, barTrail }) {
  const mark = useRef(null);
  const [past, setPast] = useState(false);
  useEffect(() => {
    const el = mark.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(([e]) => setPast(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div className={cx("sh-topbar", past && "is-on")} aria-hidden={!past}>
        <div className="sh-topbar__in">
          <button type="button" className="sh-topbar__back" onClick={onBack} aria-label={backLabel} tabIndex={past ? 0 : -1}><Icon name="back" /></button>
          <div className="sh-topbar__title">{title}</div>
          <div className="sh-topbar__trail">{barTrail}</div>
        </div>
      </div>
      <header className="sh-head">
        <button type="button" className="sh-round" onClick={onBack} aria-label={backLabel} title={backLabel}><Icon name="back" /></button>
        <div className="sh-head__text">
          {eyebrow && <div className="sh-eyebrow">{eyebrow}</div>}
          <h1 className="sh-title" ref={mark}>{title}</h1>
        </div>
        {trail}
      </header>
    </>
  );
}

/** A heading with an optional count, over a block of content. */
export function Section({ title, count, trail, children, style }) {
  return (
    <section className="sh-section" style={style}>
      <div className="sh-section__head"><h2 className="sh-section__title">{title}</h2>{count != null && <span className="sh-count">{count}</span>}{trail}</div>
      {children}
    </section>
  );
}

/** Two or three choices with a thumb that slides. options: [[value, label, props?]] */
export function Segmented({ options, value, onChange, label, style }) {
  const i = options.findIndex(([v]) => v === value);
  return (
    <div className="sh-seg" role="group" aria-label={label} style={style}>
      <span aria-hidden="true" className="sh-seg__thumb" style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${Math.max(0, i) * 100}%)`, opacity: i < 0 ? 0 : 1 }} />
      {options.map(([v, text, props]) => (
        <button type="button" key={v} {...props} className={cx("sh-seg__b", v === value && "is-on")} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** Keep the chosen item of a sideways strip on screen (never moves the page itself). */
function useKeepInView(value) {
  const box = useRef(null);
  useEffect(() => {
    const b = box.current, el = b?.querySelector('[data-on="1"]');
    if (!b || !el || typeof b.scrollTo !== "function") return;
    const over = el.offsetLeft + el.offsetWidth + 16 - (b.scrollLeft + b.clientWidth), under = el.offsetLeft - 16 - b.scrollLeft;
    if (over > 0) b.scrollTo({ left: b.scrollLeft + over, behavior: "smooth" }); else if (under < 0) b.scrollTo({ left: b.scrollLeft + under, behavior: "smooth" });
  }, [value]);
  return box;
}

/** Choices as pills that scroll sideways. */
export function Chips({ options, value, onChange, label, icon }) {
  const box = useKeepInView(value);
  return (
    <div className="sh-chips" ref={box} role="group" aria-label={label} style={{ position: "relative" }}>
      {options.map(([v, text]) => (
        <button type="button" key={v} data-on={v === value ? "1" : undefined} aria-pressed={v === value} className={cx("sh-chip", v === value && "is-on")} onClick={() => onChange(v)}>
          {icon && <Icon name={icon} />}{text}
        </button>
      ))}
    </div>
  );
}

/** Tabs whose count is the big thing. options: [{ key, label, count, icon }] (icon in place of a count). */
export function NumberTabs({ options, value, onChange, scroll = false, label }) {
  const box = useKeepInView(value);
  return (
    <div className={cx("sh-nums", scroll && "sh-nums--scroll")} ref={box} role="tablist" aria-label={label} style={{ position: "relative" }}>
      {options.map((o) => (
        <button type="button" key={o.key} role="tab" data-on={o.key === value ? "1" : undefined} aria-selected={o.key === value} className={cx("sh-num", o.key === value && "is-on")} onClick={() => onChange(o.key)}>
          <span className={cx("sh-num__v", !o.icon && !o.count && "sh-num__v--zero")}>{o.icon ? <Icon name={o.icon} /> : (o.count || 0)}</span>
          <span className="sh-num__k">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** The day heading over a list: tap to open or close. */
export function DayHead({ label, count, open, onToggle }) {
  return (
    <div className={cx("sh-day", "sg-press", open && "is-open")} role="button" aria-expanded={open} onClick={onToggle}>
      <span className="sh-section__title">{label}</span><span className="sh-count">{count}</span>
      <span className="sh-day__chev"><Icon name="down" size={18} /></span>
    </div>
  );
}

/** One product: the photo is the card; name, price and hint sit under it. */
export function ProductTile({ on, onClick, photo, name, price, hint, hintTone, overlays, addLabel = true }) {
  return (
    <div className={cx("sh-prod", "mc-card", on && "is-on")} onClick={onClick}>
      <div className="sh-prod__photo">
        {photo}
        {overlays}
        {addLabel && <span className="sh-prod__add" aria-hidden="true"><Icon name="plus" /></span>}
      </div>
      <div className="sh-prod__info">
        <div className="sh-prod__name">{name}</div>
        {price}
        <div className={cx("sh-prod__hint", hintTone === "warn" && "sh-prod__hint--warn")}>{hint}</div>
      </div>
    </div>
  );
}

/** The cart, floating over the tab bar. `pics`: small round photos of what is in it. */
export function CartBar({ onClick, disabled, pics, children }) {
  return (
    <div className="sh-cart">
      <button type="button" className="sh-cart__b" onClick={onClick} disabled={disabled} style={disabled ? { opacity: .7 } : undefined}>
        <span className="sh-cart__pics" aria-hidden="true">{pics}</span>
        <span className="sh-cart__t">{children}</span>
        <span className="sh-cart__go" aria-hidden="true"><Icon name="arrow" size={22} /></span>
      </button>
    </div>
  );
}
