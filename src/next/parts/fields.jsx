// ─── FORM FIELDS (S145-REDESIGN) ─────────────────────────────────────────────
// Rows of a <Group>. Each keeps its own text while it is typed in, so a parent
// that is slow, or draws again, never moves the caret or closes the keyboard.
// `error` (even null) keeps a line free under the text: when it fills, nothing moves.
// `hint` uses the same line until there is an error.
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import "./parts.css";
import { Button, Icon, IconButton, Row, Search, Sheet, State, Stepper, cx } from "../kit";
import { LongList } from "./longlist";
import { editNumber, numberError, numberText, parseNumber, stepNumber } from "./number";
import { useOsk } from "./osk";

/** The text in the field. A value from the parent replaces it only when it is not one this field sent itself. */
function useDraft(value, toText) {
  const [text, setText] = useState(() => toText(value)); const seen = useRef(value), sent = useRef([]), caret = useRef(null), el = useRef(null); let shown = text;
  if (!Object.is(seen.current, value)) {
    seen.current = value; const i = sent.current.lastIndexOf(value);
    if (i >= 0) sent.current = sent.current.slice(i + 1); else { sent.current = []; shown = toText(value); if (shown !== text) setText(shown); }
  }
  useLayoutEffect(() => { const n = el.current, c = caret.current; caret.current = null; if (n && c != null && document.activeElement === n && n.selectionStart !== c) { try { n.setSelectionRange(c, c); } catch { /* this kind has no caret */ } } });
  return {
    text: shown, el,
    put(next, v, at) { caret.current = at; setText(next); if (!Object.is(v, sent.current.length ? sent.current[sent.current.length - 1] : seen.current)) { sent.current.push(v); return true; } return false; },
    rest() { sent.current = []; setText(toText(seen.current)); },
  };
}
const Line = ({ error, hint }) => <span className={cx("nx-fld__e nx-t-fn", error ? "nx-red" : "nx-l2")} role={error ? "alert" : undefined}>{error || hint || ""}</span>;
const hasLine = (p) => p.error !== undefined || p.hint !== undefined;

/** clean(text): what may be in it, e.g. (t) => t.toUpperCase(). onEnter(text). The rest goes to the input. */
export function Field({ label, value, onChange, prefix, suffix, clear = !suffix, error, hint, clean = (t) => t, onEnter, inputMode, type = "text", disabled, inputRef, onFocus, onBlur, onKeyDown, ...p }) {
  const d = useDraft(value ?? "", String); const digits = inputMode === "numeric" || inputMode === "decimal" || inputMode === "tel";
  const osk = useOsk(d.el, { layout: digits ? "numeric" : "text", extra: digits ? (inputMode === "decimal" ? "." : null) : " ", inputMode });
  const change = (e) => { const n = e.target, raw = n.value; if (e.nativeEvent.isComposing) { if (d.put(raw, raw, null)) onChange(raw); return; } const t = clean(raw); if (d.put(t, t, t === raw ? null : clean(raw.slice(0, n.selectionStart ?? raw.length)).length)) onChange(t); };
  return (
    <label className="nx-field nx-fld" data-line={hasLine({ error, hint }) ? "" : undefined} data-off={disabled ? "" : undefined}>
      {label && <span className="nx-fld__l">{label}</span>}
      {prefix && <span className="nx-fld__p">{prefix}</span>}
      <input ref={(n) => { d.el.current = n; if (inputRef) inputRef.current = n; }} type={type} value={d.text} disabled={disabled} aria-label={label ? undefined : p.placeholder} aria-invalid={error ? true : undefined} enterKeyHint="done" {...p} {...osk.props}
        onChange={change} onCompositionEnd={change} onFocus={(e) => { osk.focus(); onFocus?.(e); }} onBlur={(e) => { osk.blur(); d.rest(); onBlur?.(e); }}
        onKeyDown={(e) => { onKeyDown?.(e); if (e.key === "Enter" && !e.nativeEvent.isComposing && onEnter) { e.preventDefault(); onEnter(e.target.value); } }} />
      {suffix && <span className="nx-fld__p">{suffix}</span>}
      {clear && !disabled && <IconButton icon="clear" size={18} label={`Clear ${label || p.placeholder || ""}`} tabIndex={-1} data-hide={d.text ? undefined : ""} onMouseDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); if (d.put("", "", null)) onChange(""); d.el.current?.focus(); }} />}
      {hasLine({ error, hint }) && <Line error={error} hint={hint} />}{osk.node}
    </label>
  );
}

/** value: a number or null (empty is not zero); onChange(number | null). money: two decimals. A number outside min and max is still
 *  given to the parent and is named under the field: check it with numberError() before saving. */
export function NumberField({ label, value, onChange, money, min = 0, max, step = 1, stepper = !money, prefix = money ? "R" : undefined, suffix, error, hint, disabled, selectOnFocus = true, onEnter, placeholder, ...p }) {
  const opts = { money, negative: min < 0 }, d = useDraft(value ?? null, (v) => numberText(v, opts)); const osk = useOsk(d.el, { layout: "numeric", extra: money ? "." : null, inputMode: money ? "decimal" : "numeric" });
  const change = (e) => { const r = editNumber(e.target.value, d.text, opts); if (!r) { const at = Math.max(0, (e.target.selectionStart ?? 1) - 1); d.put(d.text, parseNumber(d.text, opts).value, at); return; } if (d.put(r.text, r.value, r.text.length === e.target.value.length ? e.target.selectionStart : null)) onChange(r.value); };
  const cur = parseNumber(d.text, opts).value; const press = (dir) => () => { const n = stepNumber(cur, dir, { step, min, max, money }); if (d.put(numberText(n, opts), n, null)) onChange(n); };
  const wrong = error || numberError(cur, { min, max, money }), line = hasLine({ error, hint }) || max != null || min > 0;
  return (
    <div className="nx-field nx-fld nx-fld--n" data-line={line ? "" : undefined} data-off={disabled ? "" : undefined} onMouseDown={(e) => { if (e.target.closest("button")) e.preventDefault(); }}>
      <label className="nx-fld__w"><span className="nx-fld__l">{label}</span>{prefix && <span className="nx-fld__p">{prefix}</span>}
        <input ref={d.el} type="text" className="nx-num" autoComplete="off" style={{ width: `calc(${Math.max(money ? 4 : 2, d.text.length) - (money ? 0.5 : 0)}ch + 4px)` }} value={d.text} placeholder={placeholder ?? (money ? "0.00" : "–")} disabled={disabled} aria-invalid={wrong ? true : undefined} enterKeyHint="done" {...p} {...osk.props} onChange={change}
          onFocus={(e) => { osk.focus(); if (selectOnFocus) { const n = e.target; requestAnimationFrame(() => document.activeElement === n && n.setSelectionRange(0, n.value.length)); } }} onBlur={() => { osk.blur(); d.rest(); }} onKeyDown={(e) => { if (e.key === "Enter" && onEnter) { e.preventDefault(); onEnter(cur); } }} />
        {suffix && <span className="nx-fld__p">{suffix}</span>}</label>
      {stepper && <Stepper label={label} onMinus={press(-1)} onPlus={press(1)} minusOff={disabled || (cur != null && cur <= min)} plusOff={disabled || (max != null && cur != null && cur >= max)} />}
      {line && <Line error={wrong} hint={hint} />}{osk.node}
    </div>
  );
}

/** Grows with its text, from `rows` to `maxRows` lines; then it scrolls inside itself. max: the most letters, with a count from 80% on. */
export function TextArea({ label, value, onChange, rows = 3, maxRows = 10, max, error, hint, disabled, placeholder, ...p }) {
  const d = useDraft(value ?? "", String), osk = useOsk(d.el, { layout: "text" }); const near = max && d.text.length >= max * 0.8;
  const note = hint || (near ? `${d.text.length} of ${max}` : ""); const line = hasLine({ error, hint }) || !!max;
  return (
    <label className="nx-fld nx-ta" data-line={line ? "" : undefined} data-off={disabled ? "" : undefined}>
      {label && <span className="nx-t-fn nx-l2 nx-ta__l">{label}</span>}
      <span className="nx-ta__g" data-text={`${d.text}\u200b`} style={{ "--rows": rows, "--max": maxRows }}><textarea ref={d.el} rows={rows} value={d.text} maxLength={max} disabled={disabled} placeholder={placeholder} aria-label={label ? undefined : placeholder} aria-invalid={error ? true : undefined} {...p} {...osk.props} onFocus={osk.focus} onBlur={() => { osk.blur(); d.rest(); }}
        onChange={(e) => { const t = e.target.value; if (d.put(t, t, null)) onChange(t); }} /></span>
      {line && <Line error={error} hint={note} />}{osk.node}
    </label>
  );
}

const two = (n) => String(n).padStart(2, "0"); const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "2026-12-23" → "Wed 23 Dec 2026". No time zone comes into it. */
export function dateText(v, type = "date") {
  const m = /^(\d{4})-(\d\d)(?:-(\d\d))?(?:T(\d\d:\d\d))?/.exec(v || ""); if (!m) return type === "time" ? v || "" : "";
  if (!m[3]) return `${MON[m[2] - 1]} ${m[1]}`;
  return `${DAY[new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).getUTCDay()]} ${+m[3]} ${MON[m[2] - 1]} ${m[1]}${m[4] ? `, ${m[4]}` : ""}`;
}
export const todayText = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** The phone's own date wheel behind a row. value and onChange use what the browser uses: "YYYY-MM-DD" ("" = none). type: date, time, month, datetime-local. */
export function DateField({ label, value, onChange, type = "date", placeholder = "None", min, max, clear, error, hint, disabled }) {
  const el = useRef(null);
  return (
    <div className="nx-field nx-fld nx-date" data-line={hasLine({ error, hint }) ? "" : undefined} data-off={disabled ? "" : undefined}>
      <span className="nx-fld__l nx-date__l" aria-hidden="true">{label}</span><span className={cx("nx-date__v nx-num", value ? "nx-amber" : "nx-l3")} aria-hidden="true">{dateText(value, type) || placeholder}</span>
      <input ref={el} type={type} aria-label={label} value={value || ""} min={min} max={max} disabled={disabled} onChange={(e) => onChange(e.target.value)} onClick={() => { try { el.current.showPicker?.(); } catch { /* the phone opens its own */ } }} />
      {clear && !disabled && <IconButton icon="clear" size={18} label={`Clear ${label}`} data-hide={value ? undefined : ""} onClick={() => onChange("")} />}
      {hasLine({ error, hint }) && <Line error={error} hint={hint} />}
    </div>
  );
}

const Tick = ({ on, many }) => (many ? <span className="nx-tick" data-on={on ? "" : undefined}><Icon name="check" size={16} /></span> : <span className="nx-tick1" data-on={on ? "" : undefined}><Icon name="check" size={20} /></span>);
/** A row with a tick on the left, for "which of these". */
export function CheckRow({ title, sub, on, onChange, disabled, value, ...p }) {
  return <button type="button" role="checkbox" aria-checked={!!on} className={cx("nx-row", sub && "nx-row--2")} disabled={disabled} onClick={() => onChange(!on)} {...p}><Tick many on={on} /><span className="nx-row__t"><span>{title}</span>{sub && <span className="nx-t-fn nx-l2">{sub}</span>}</span>{value != null && <span className="nx-row__v nx-clip">{value}</span>}</button>;
}
const fold = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Every word typed must be in the choice's name or its second line. */
export const matchOptions = (options, q) => { const w = fold(q).split(/\s+/).filter(Boolean); return w.length ? options.filter((o) => { const t = fold(`${o.label} ${o.sub || ""}`); return w.every((x) => t.includes(x)); }) : options; };
function Choice({ label, sub, chosen, many, off, rowKey, on }) {
  return <button type="button" role={many ? "checkbox" : "radio"} aria-checked={chosen} disabled={off} className={cx("nx-row", sub && "nx-row--2")} onClick={() => on.pick(rowKey)}>{many && <Tick many on={chosen} />}<span className="nx-row__t"><span>{label}</span>{sub && <span className="nx-t-fn nx-l2">{sub}</span>}</span>{!many && <Tick on={chosen} />}</button>;
}
/** The choices themselves, for a sheet or for a Page of your own. options: [{ value, label, sub, disabled }]. multiple: value is a list.
 *  empty: a first choice that means "none", e.g. "Any Brand" (single only; gives null). */
export function ChoiceList({ options, value, onChange, multiple, empty, search = options.length > 12, placeholder = "Search", onPicked }) {
  const [q, setQ] = useState(""); const all = useMemo(() => (empty && !multiple ? [{ value: null, label: empty }, ...options] : options), [options, empty, multiple]);
  const list = useMemo(() => matchOptions(all, q), [all, q]), chosen = new Set(multiple ? value || [] : [value ?? null]); const byKey = useMemo(() => new Map(all.map((o) => [String(o.value), o])), [all]);
  const pick = (k) => { const v = byKey.get(k)?.value; if (v === undefined) return; if (!multiple) { onChange(v); onPicked?.(); return; } onChange(chosen.has(v) ? (value || []).filter((x) => x !== v) : [...(value || []), v]); };
  return (
    <div className="nx-choice" role={multiple ? "group" : "radiogroup"}>
      {search && <div className="nx-choice__q"><Search value={q} onChange={setQ} placeholder={placeholder} /></div>}
      {list.length ? <LongList grouped items={list} keyOf={(o) => String(o.value)} estimate={(o) => (o.sub ? 60 : 44)} reset={q} Row={Choice} on={{ pick }} props={(o) => ({ label: o.label, sub: o.sub, chosen: chosen.has(o.value), many: !!multiple, off: !!o.disabled })} /> : <State icon="search" title="No Results" text={`Nothing here is called "${q}".`} />}
    </div>
  );
}
/** A row that shows what is chosen and opens the choices in a sheet. One: a tap chooses and closes. Several: ticks, then Done. */
export function PickerRow({ label, value, onChange, options, multiple, empty, placeholder = "None", icon, title = label, search, searchText, disabled, error, hint }) {
  const [open, setOpen] = useState(false); const n = multiple ? (value || []).length : 0; const one = (v) => options.find((o) => o.value === v)?.label; const none = multiple ? !n : value == null;
  const text = multiple ? (n === 0 ? placeholder : n === 1 ? one(value[0]) : `${n} chosen`) : value == null ? empty || placeholder : one(value) ?? String(value); const long = search ?? options.length > 12;
  return (
    <>
      <Row icon={icon} title={label} value={<span className={none ? "nx-l3" : undefined}>{text}</span>} sub={hasLine({ error, hint }) ? <span className={cx("nx-fld__s", error && "nx-red")}>{error || hint || "\u00a0"}</span> : undefined} chevron disabled={disabled} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title={title} detent={long || options.length > 7 ? "large" : "fit"} footer={multiple ? <Button onClick={() => setOpen(false)}>{n ? `Done, ${n} chosen` : "Done"}</Button> : undefined}>
        <ChoiceList options={options} value={value} onChange={onChange} multiple={multiple} empty={empty} search={long} placeholder={searchText} onPicked={() => setOpen(false)} />
      </Sheet>
    </>
  );
}
export { numberError, numberText, parseNumber };
