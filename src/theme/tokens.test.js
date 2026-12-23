import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { T } from "./tokens";

const css = readFileSync(new URL("./signal.css", import.meta.url), "utf8");
const cssVar = (name) => (css.match(new RegExp(`--sg-${name}:\\s*([^;]+);`)) || [])[1]?.trim().toUpperCase();
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

describe("Signal Studio tokens", () => {
  it("the CSS variables hold the same values as the JS tokens", () => {
    const pairs = { bg: T.bg, "elev-1": T.elev1, "elev-2": T.elev2, "elev-3": T.elev3, label: T.label, "label-2": T.label2, "label-3": T.label3, accent: T.accent, "accent-text": T.accentText, "accent-pale": T.accentPale, "accent-ink": T.accentInk, "accent-soft": T.accentSoft, "accent-line": T.accentLine, "accent-glow": T.accentGlow, green: T.green, "green-text": T.greenText, amber: T.amber, "amber-text": T.amberText, red: T.red, "red-text": T.redText, card: T.card, "card-rim": T.cardRim, fill: T.fill, "fill-2": T.fill2, separator: T.separator };
    for (const [k, v] of Object.entries(pairs)) expect([k, cssVar(k)]).toEqual([k, v.toUpperCase()]);
  });
  it("every text colour is readable (4.5:1) on every solid surface", () => {
    for (const text of ["label", "label2", "label3", "accentText", "accentPale", "greenText", "amberText", "redText"])
      for (const bg of ["bg", "elev1", "elev2", "elev3"]) expect([text, bg, ratio(T[text], T[bg]) >= 4.5]).toEqual([text, bg, true]);
    expect(ratio(T.accentInk, T.accent)).toBeGreaterThanOrEqual(4.5);
  });
  it("a press or an entrance never moves a control or its neighbours", () => {
    const pressRules = css.match(/[^{}]*:(active|hover)[^{}]*\{[^}]*\}/g) || [];
    expect(pressRules.length).toBeGreaterThan(0);
    for (const r of pressRules) expect(r).not.toMatch(/transform|scale|border|padding|margin|font|width|height/);
    for (const k of css.match(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})+/g)) expect(k).not.toMatch(/width|height|margin|padding|top:|left:/);
  });
});
