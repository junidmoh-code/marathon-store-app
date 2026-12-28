import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fadeFor, looksLikeChipRow } from "./chipRowFade.js";
const row = (scrollWidth, clientWidth, scrollLeft) => ({ scrollWidth, clientWidth, scrollLeft });
describe("chip row fade side", () => {
  it("a row that fits never fades", () => { expect(fadeFor(row(300, 300, 0))).toBe(""); expect(fadeFor(row(301, 300, 0))).toBe(""); });
  it("at rest with more to the right: right only", () => expect(fadeFor(row(600, 300, 0))).toBe("r"));
  it("in the middle: both", () => expect(fadeFor(row(600, 300, 150))).toBe("lr"));
  it("at the end: left only", () => expect(fadeFor(row(600, 300, 300))).toBe("l"));
});

// A stand-in for an element: enough of matches() for the simple selectors the rule uses (tag, [attr], tag[style*="x"]).
const el = (tag, attrs = {}, children = []) => ({ children, matches: (sel) => sel.split(",").some((s) => {
  const [, t, rest] = /^([a-z]*)(.*)$/.exec(s.trim()); if (t && t !== tag) return false;
  return [...rest.matchAll(/\[([\w-]+)(?:\*="([^"]*)")?\]/g)].every(([, a, v]) => a in attrs && (v === undefined || attrs[a].includes(v)));
}) });
const wrap = (kids, style = "display: flex; flex-wrap: wrap;") => el("div", { style }, kids);
const pill = el("button", { style: "border-radius: 999px;" });
describe("which legacy rows are chip rows", () => {
  it("a wrapping row of pills, also with plain buttons or a count between them", () => {
    for (const kids of [[pill], [pill, el("button")], [pill, el("span", { "data-chip-count": "" })]]) expect(looksLikeChipRow(wrap(kids))).toBe(true);
  });
  it("not a row with anything else in it, without a pill, empty, or that does not wrap", () => {
    expect(looksLikeChipRow(wrap([pill, el("p")]))).toBe(false);
    expect(looksLikeChipRow(wrap([el("button", { style: "border-radius: 8px;" })]))).toBe(false);
    expect(looksLikeChipRow(wrap([]))).toBe(false);
    expect(looksLikeChipRow(wrap([pill], "display: flex;"))).toBe(false);
  });
});

describe("no stylesheet makes every style change restyle the page", () => {
  it("no :has() with an inline-style match inside it", () => {
    const dir = path.resolve(__dirname, "../styles");
    const bad = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".css")).flatMap((f) => {
      const css = fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); const out = [];
      for (let i = css.indexOf(":has("); i >= 0; i = css.indexOf(":has(", i + 1)) { let n = 0, j = i + 4; do { if (css[j] === "(") n++; else if (css[j] === ")") n--; j++; } while (n && j < css.length); if (css.slice(i, j).includes("[style")) out.push(`${f}: ${css.slice(i, j).slice(0, 80)}`); }
      return out;
    });
    expect(bad).toEqual([]);
  });
});
