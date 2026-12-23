// Choices of one tap in a row that wraps, never scrolls sideways (S145-REDESIGN). Started from P22-photos-chips.jsx.
import React from "react";
import "./parts.css";

/** options: [[value, text, count]] or [{ value, label, count, disabled }]. One choice: value is one value, onChange(value); clearable: a tap on the
 *  chosen one gives null. multiple: value is a list, onChange(list), in the order of the options. A chip is as wide chosen as not chosen, so
 *  the rows never break differently and nothing below moves. For up to about 15; more belong in a PickerRow. */
export function ChipRow({ options, value, onChange, multiple, clearable, disabled, label, ...p }) {
  const list = options.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1], count: o[2] } : o)), chosen = multiple ? new Set(value || []) : null;
  const on = (v) => (multiple ? chosen.has(v) : v === value);
  const tap = (v) => { if (!multiple) { onChange(clearable && v === value ? null : v); return; } const next = new Set(chosen); if (!next.delete(v)) next.add(v); const known = list.map((o) => o.value); onChange([...known.filter((x) => next.has(x)), ...[...next].filter((x) => !known.includes(x))]); };
  return (
    <div className="nx-chips" role="group" aria-label={label} {...p}>
      {list.map((o) => <button type="button" key={String(o.value)} className="nx-chip" aria-pressed={on(o.value)} data-chip={String(o.value)} disabled={disabled || o.disabled} onClick={() => tap(o.value)}>{o.label}{o.count != null && <small>{o.count}</small>}</button>)}
    </div>
  );
}
