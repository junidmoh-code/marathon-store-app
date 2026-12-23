// A row of one-tap choices for the product list's category, one tap as today. Kit classes only: the kit's nx-cap
// buttons in the kit's nx-shelf row (which scrolls inside itself when the choices are wider than the phone; the
// page never scrolls sideways). The kit has no wrapping chip row yet (named for S145-REDESIGN); this goes when it lands.
import React from "react";

/** options: [[value, text]]; one tap picks. */
export function Chips({ options, value, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="nx-shelf">
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} data-cat={v} className={value === v ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}
