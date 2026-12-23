// ─── STOCK SHARED WIDGETS ─────────────────────────────────────────────────────
// Small presentational + form building blocks shared by the Stock screens, so
// each screen stays focused on its flow. Inline-styled with the stock UI tokens.

import React from "react";
import { CARD, BORDER, RADIUS, BLUE_L, GRAY, FONT, input } from "./ui";
import { T, SHADOW, sg } from "../../theme/tokens";
import { formatSize } from "../../utils/sizeLabel";
import { activeLocations, labelFor } from "./locations";

export function Card({ children, style }) {
  return <div style={{ background: CARD, border: BORDER, borderRadius: RADIUS, boxShadow: SHADOW.card, padding: 14, marginBottom: 12, ...style }}>{children}</div>;
}

export function Field({ label, children }) {
  return (
    <label style={{ display: "block", marginBottom: 10 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: T.label3, marginBottom: 4, textTransform: "uppercase", letterSpacing: ".08em" }}>{label}</div>
      {children}
    </label>
  );
}

// The arrow sits inside the right padding, so the field keeps its box.
const CHEVRON = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='6' viewBox='0 0 9 6'%3E%3Cpath d='M1 1l3.500 3.500L8 1' fill='none' stroke='%23A7AFBD' stroke-width='1.600' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\") no-repeat right 3px center";

export function Select({ value, onChange, children, disabled }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
      style={{ ...input, width: "100%", appearance: "none", opacity: disabled ? 0.5 : 1,
        background: `${CHEVRON}, ${input.background}` }}>
      {children}
    </select>
  );
}

export function NumberInput({ value, onChange, min = 0, placeholder }) {
  return (
    <input type="number" inputMode="numeric" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)} min={min}
      style={{ ...input, width: "100%", boxSizing: "border-box", fontVariantNumeric: "tabular-nums" }} />
  );
}

export function TextInput({ value, onChange, placeholder }) {
  return (
    <input type="text" value={value} placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={{ ...input, width: "100%", boxSizing: "border-box", fontVariantNumeric: "tabular-nums" }} />
  );
}

export function Empty({ children }) {
  return <div style={{ color: GRAY, fontSize: 13, textAlign: "center", padding: "28px 12px", fontFamily: FONT, fontWeight: 500, lineHeight: 1.5 }}>{children}</div>;
}

export function Toast({ msg }) {
  if (!msg) return null;
  const ok = msg.kind === "ok";
  return (
    <div style={{
      position: "fixed", left: 16, right: 16, bottom: "calc(20px + env(safe-area-inset-bottom, 0px))", zIndex: 50, textAlign: "center",
      background: ok ? "#0B3D1E" : "#4A0F0C", color: T.label,
      border: ok ? sg.ok.border : sg.danger.border, boxShadow: SHADOW.float,
      borderRadius: RADIUS, padding: "9px 13px", fontSize: 13, fontWeight: 600, fontFamily: FONT,
    }}>{msg.text}</div>
  );
}

// Product <select> — filtered to products with at least one size.
export function ProductPicker({ products, value, onChange }) {
  const list = [...(products || [])].filter(p => p && p.id && p.name).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Select value={value} onChange={onChange}>
      <option value="">— select product —</option>
      {list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>
  );
}

export function SizePicker({ product, value, onChange }) {
  const sizes = (product && Array.isArray(product.sizes)) ? product.sizes : [];
  return (
    <Select value={value} onChange={onChange} disabled={!product}>
      <option value="">— size —</option>
      {sizes.map(s => <option key={s} value={s}>{formatSize(s)}</option>)}
    </Select>
  );
}

// Location <select>. `filter` optionally narrows the active set (e.g. sellable).
export function LocationPicker({ registry, value, onChange, filter, exclude }) {
  let list = filter ? filter(registry) : activeLocations(registry);
  if (exclude) list = list.filter(l => l.id !== exclude);
  return (
    <Select value={value} onChange={onChange}>
      <option value="">— location —</option>
      {list.map(l => <option key={l.id} value={l.id}>{labelFor(l.id, registry)}</option>)}
    </Select>
  );
}
