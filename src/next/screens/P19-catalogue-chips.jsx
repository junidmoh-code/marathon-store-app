// A row of one-tap choices that wraps (never scrolls sideways), for the product list's category, one tap as today.
// The same pattern as P22's (copied, not imported across packages): only the kit's own nx-cap buttons in a
// wrapping row. Missing kit part, named for S145-REDESIGN: a wrapping chip row; this goes when it lands.
import React from "react";

/** options: [[value, text]]; one tap picks. */
export function Chips({ options, value, onChange, label }) {
  // Own layout style until the kit has nx-caps (asked of S145-REDESIGN).
  return (
    <div role="radiogroup" aria-label={label} style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "10px var(--m-side)" }}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-cat={v} className={value === v ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}
