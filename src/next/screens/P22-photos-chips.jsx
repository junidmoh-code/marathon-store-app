// A row of one-tap filter choices that wraps (never scrolls sideways), for P22's filters that are one tap today.
// The kit has no chip/filter row (Segmented is for 2-4 choices; PickerRow costs a second tap), so this is only the
// kit's own nx-cap buttons laid out in a wrapping row. Missing kit part, named for S145-REDESIGN: a wrapping chip row.
import React from "react";

/** options: [[value, text]]; one tap picks. */
export function Chips({ options, value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "10px var(--m-side)" }}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}
