// A finger has no hover: on a phone, whatever appears under it is "hovered" and moved by itself (26 Dec 2026, the order
// wall's cards rose 4 px as it opened). In the look's own styles (these files, and those written
// inside the sky components) a hover may move or lift something only for a mouse.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const DIR = new URL("./", import.meta.url);
const files = readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith(".css"));
const SKY = new URL("../components/sky/", import.meta.url);
const parts = readdirSync(SKY).filter((f) => f.endsWith(".jsx") && !f.includes(".test."));
/** The styles a component writes itself: its `const …CSS = \`…\`` texts, with the values put in from code left out. */
const written = (src) => [...src.matchAll(/const \w*CSS\w* = `([^`]*)`/g)].map((m) => m[1].replace(/\$\{[^{}]*\}/g, "0")).join("\n");
const MOUSE = "@media (hover: hover) and (pointer: fine)";

/** Every rule as { at: [the blocks around it], sel, body }. */
function rules(css) {
  const out = [], open = []; let text = "";
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") { open.push(text.trim().replace(/\s+/g, " ")); text = ""; }
    else if (ch === "}") { const sel = open.pop(); if (text.trim()) out.push({ at: [...open], sel, body: text.trim() }); text = ""; }
    else if (ch === ";" && !open.length) text = "";
    else text += ch;
  }
  return out;
}
/** Does it move, lift or grow? Taking a movement away, and a ring drawn inside the edge, do not. */
const moves = (body) => body.split(";").some((d) => {
  const [, prop, value] = /^\s*([\w-]+)\s*:\s*([\s\S]+)$/.exec(d) || [];
  if (!prop || /^(none|0)\s*(!important)?\s*$/.test(value)) return false;
  return /^(transform|translate|scale|rotate|margin(-\w+)*)$/.test(prop) || (prop === "box-shadow" && !/^inset\b/.test(value));
});
const loose = (css) => rules(css).filter((r) => r.sel.includes(":hover") && moves(r.body) && !r.at.includes(MOUSE)).map((r) => r.sel);

describe("hover in the look's style files", () => {
  it("moves or lifts something only where there is a mouse", () => {
    expect(files).toContain("sky.css"); expect(files).toContain("tabs/wall.css");
    for (const f of files) expect([f, loose(readFileSync(new URL(f, DIR), "utf8"))]).toEqual([f, []]);
  });
  it("nor in the styles written inside the sky components", () => {
    const withStyles = parts.map((f) => [f, readFileSync(new URL(f, SKY), "utf8")]).filter(([, src]) => src.includes("<style"));
    expect(withStyles.map(([f]) => f)).toContain("SkyHome.jsx");
    for (const [f, src] of withStyles) { expect([f, rules(written(src)).length > 0]).toEqual([f, true]); expect([f, loose(written(src))]).toEqual([f, []]); }
  });
  it("with a mouse Home's tiles and cards still lift, in their old place; less motion and a press still win", () => {
    const all = rules(written(readFileSync(new URL("SkyHome.jsx", SKY), "utf8"))), at = (f) => all.findIndex(f);
    for (const [sel, px] of [[".sky-tile", 4], [".sky-mini", 3]]) {
      const lift = at((r) => r.sel === `${sel}:hover` && r.at.includes(MOUSE));
      expect(all[lift]).toEqual({ at: [MOUSE], sel: `${sel}:hover`, body: `transform:translateY(-${px}px)` });
      expect(at((r) => r.sel === sel)).toBeLessThan(lift);
      expect(at((r) => r.sel.includes(`${sel}:hover`) && r.body === "transform:none")).toBeGreaterThan(lift);
      expect(at((r) => r.sel.includes(`${sel}:active`) && r.body.includes("scale(.97)"))).toBeGreaterThan(lift);
    }
    expect(all.filter((r) => r.sel === ".sky-mini:hover" && !r.at.length && /^background:/.test(r.body))).toHaveLength(1);
  });
  it("the check sees a loose one, and lets colours, rings and a movement taken away be", () => {
    expect(loose(".a:hover { transform: scale(1.02) } .b:hover { box-shadow: 0 9px 20px #000 } .c:hover { margin-top: -2px }")).toEqual([".a:hover", ".b:hover", ".c:hover"]);
    expect(loose(`.a:hover { background: red } .b:hover { box-shadow: inset 0 0 0 2px red } .c:hover { transform: none !important } ${MOUSE} { .d:hover { transform: translateY(-4px) } }`)).toEqual([]);
  });
  it("with a mouse the card still lifts, and still not for someone who asked for less motion", () => {
    const all = rules(readFileSync(new URL("sky.css", DIR), "utf8")), at = (f) => all.findIndex(f);
    const lift = at((r) => r.sel === ".sky-card:hover"), still = at((r) => r.sel.includes(".sky-card:hover") && r.body.includes("none !important"));
    expect(all[lift]).toEqual({ at: [MOUSE], sel: ".sky-card:hover", body: "transform: translateY(-4px); box-shadow: var(--sky-highlight), var(--sky-shadow-lg);" });
    expect(all[lift - 1].sel).toBe(".sky-card"); expect(still).toBeGreaterThan(lift);
  });
});
