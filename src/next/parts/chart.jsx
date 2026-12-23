// A chart made of rows, and the period it is about (S145-REDESIGN). Taken from what P26-insights drew for itself.
import React from "react";
import "./parts.css";
import { Icon, IconButton, Segmented, cx } from "../kit";
import { dateText } from "./fields";

/** items: [{ key, label, value, text, sub, pic, lit, onClick }]. Goes in a <Group>, with inset when there are pictures. text: what is shown instead
 *  of the value ("R 1 200"). lit: this one stands out; the caller decides which. max: the full width; without it the largest value is.
 *  The bar shows nothing for 0 and less, and never less than a sliver for more. empty: the one row when there are none. */
export function BarRows({ items, max, empty = "Nothing in This Period" }) {
  if (!items.length) return <div className="nx-row"><span className="nx-row__t nx-l2">{empty}</span></div>;
  const top = max > 0 ? max : Math.max(0, ...items.map((i) => i.value));
  return items.map((i) => {
    const part = top > 0 && i.value > 0 ? Math.max(0.012, Math.min(1, i.value / top)) : 0;
    const inner = <>{i.pic}<span className="nx-barrow__t"><span className="nx-barrow__l"><span className="nx-clip2">{i.label}</span><span className="nx-num">{i.text ?? i.value}</span></span>{i.sub && <span className="nx-t-fn nx-l2">{i.sub}</span>}<span className="nx-bar" aria-hidden="true"><span style={{ transform: `scaleX(${part})` }} /></span></span>{i.onClick && <Icon name="chevron" size={15} className="nx-row__c" />}</>;
    const p = { className: cx("nx-row nx-barrow"), "data-lit": i.lit ? "" : undefined };
    return i.onClick ? <button type="button" key={i.key ?? i.label} {...p} onClick={i.onClick}>{inner}</button> : <div key={i.key ?? i.label} {...p}>{inner}</div>;
  });
}

export const PERIODS = [["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All Time"]];
/** Day, Week, Month, Year, All Time, and under it the step back and forward. It works nothing out: `text` is what the middle says ("29 Dec – 4 Jan"),
 *  onStep(-1 or 1) moves, and on Day a tap on the middle opens the phone's date wheel (date: "2026-12-23", onDate). Goes in Page's `under`, or in the page.
 *  It keeps one height, also on All Time. noNext: there is nothing later. modes: fewer than the five. */
export function PeriodControl({ mode, onMode, text, onStep, date, onDate, noNext, modes = PERIODS, label = "Period" }) {
  const unit = modes.find((m) => m[0] === mode)?.[1] || "", all = mode === "all", day = mode === "day" && !!onDate;
  const open = (e) => { try { e.currentTarget.showPicker?.(); } catch { /* the phone opens its own */ } };
  return (
    <div className="nx-period">
      <Segmented label={label} options={modes} value={mode} onChange={onMode} />
      <div className="nx-period__s">
        <IconButton icon="back" size={20} label={`Previous ${unit}`} data-act="period-back" data-hide={all ? "" : undefined} onClick={() => onStep(-1)} />
        <div className="nx-period__m">
          <span className={cx("nx-t-h nx-num nx-clip", day && "nx-amber")} aria-live="polite">{all ? "All Time" : day ? dateText(date) || text : text}</span>
          {day && <input type="date" aria-label="Day" value={date || ""} onChange={(e) => e.target.value && onDate(e.target.value)} onClick={open} />}
        </div>
        <IconButton icon="chevron" size={20} label={`Next ${unit}`} data-act="period-next" data-hide={all ? "" : undefined} disabled={noNext} onClick={() => onStep(1)} />
      </div>
    </div>
  );
}
