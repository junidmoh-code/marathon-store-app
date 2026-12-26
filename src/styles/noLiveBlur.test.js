// Junid, 26 Dec 2026: the sky app was slow on his real iPhone. A live blur, or a shadow spread wide and soft, is worked out
// again for every frame something under or over it moves. The TV board keeps its own look; the guarded refill screens are left alone.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SRC = path.resolve(__dirname, "..");
const TV = /(^dev\/|\/Tv[A-Z]|\/tv\/|^print\/|\.test\.|OnScreenKeyboard|stockLocator\/locatorStyles|ExcessHubToCentral)/;
const files = fs.readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.(css|jsx?)$/.test(f) && !TV.test(f));

// Lines inside a function whose name starts with Tv, and comment lines, are not looked at.
const lines = files.flatMap((f) => { let fn = ""; return fs.readFileSync(path.join(SRC, f), "utf8").split("\n").map((text, i) => {
  const m = /^(?:export )?(?:default )?(?:function|const) (\w+)/.exec(text); if (m) fn = m[1];
  return { at: `${f}:${i + 1}`, text, skip: fn.startsWith("Tv") || /^\s*(\/\/|\/?\*)/.test(text) };
}); }).filter((l) => !l.skip);

const outerBlur = (shadow) => Math.max(0, ...shadow.split(/,(?![^(]*\))/).filter((p) => !/inset/.test(p)).map((p) => {
  const n = p.replace(/(rgba?|var|calc|color)\(.*$/, "").trim().match(/-?[\d.]+(px)?/g) || []; return n.length >= 3 ? parseFloat(n[2]) : 0; }));

describe("nothing in the sky app is blurred live", () => {
  it("no backdrop blur and no blur filter", () => {
    expect(lines.filter((l) => /backdrop-?filter[^;}]*blur\(|[^-\w]filter:\s*["'`]?[^;}"'`]*blur\(/i.test(l.text)).map((l) => l.at)).toEqual([]);
  });
  it("no shadow softer than 24px", () => {
    const bad = lines.filter((l) => [...l.text.matchAll(/(?:box-shadow|boxShadow|--[\w-]*shadow[\w-]*):\s*["`]?([^;}"`]*)/g)].some((m) => outerBlur(m[1]) > 24));
    expect(bad.map((l) => l.at)).toEqual([]);
  });
  it("the picture behind the app is never tied to scrolling, filtered or masked", () => {
    expect(lines.filter((l) => /background-?attachment:\s*["']?fixed/i.test(l.text)).map((l) => l.at)).toEqual([]);
    const night = fs.readFileSync(path.join(SRC, "styles/skin-night.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(night).not.toMatch(/filter:|mask-image/);
  });
  it("no sheet but the looks' own gives a surface a fixed white or pale colour (Junid, 26 Dec 2026: no white in either look)", () => {
    const own = /^(sky|skin-night|identity)\.css$/, bad = []; const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const rgb = (c) => { if (c[0] !== "#") return c.match(/[\d.]+/g).map(Number); const h = c.length < 6 ? [...c.slice(1)].map((x) => x + x).join("") : c.slice(1); return [0, 2, 4].map((k) => parseInt(h.slice(k, k + 2), 16)); };
    for (const f of walk(path.join(SRC, "styles")).filter((x) => x.endsWith(".css") && !own.test(path.basename(x)))) for (const m of fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\[style[^\]]*\]/g, "").matchAll(/(?:^|[;{\s])background(?:-color)?:\s*([^;}]*)/g))
      for (const c of m[1].match(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d[^)]*\)/gi) || []) { const [r, g, b, a = 1] = rgb(c); if (Math.min(r, g, b) > 200 && a > 0.2) bad.push(`${path.basename(f)}: ${c}`); }
    expect(bad).toEqual([]);
  });
});
