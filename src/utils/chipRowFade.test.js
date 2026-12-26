// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fadeFor, markChipRows, startChipRowFade } from "./chipRowFade.js";
const row = (scrollWidth, clientWidth, scrollLeft) => ({ scrollWidth, clientWidth, scrollLeft });
describe("chip row fade side", () => {
  it("a row that fits never fades", () => { expect(fadeFor(row(300, 300, 0))).toBe(""); expect(fadeFor(row(301, 300, 0))).toBe(""); });
  it("at rest with more to the right: right only", () => expect(fadeFor(row(600, 300, 0))).toBe("r"));
  it("in the middle: both", () => expect(fadeFor(row(600, 300, 150))).toBe("lr"));
  it("at the end: left only", () => expect(fadeFor(row(600, 300, 300))).toBe("l"));
});

const PILL = '<button style="border-radius: 999px">A</button>';
const make = (kids, style = "display: flex; flex-wrap: wrap") => { const d = document.createElement("div"); d.innerHTML = `<div class="r" style="${style}">${kids}</div>`; return d; };
const marked = (d) => d.querySelector(".r").hasAttribute("data-chip-auto");
describe("which legacy rows are chip rows", () => {
  it("a wrapping row of pills, also with a count between them", () => {
    for (const kids of [PILL, `${PILL}<button>B</button>`, `${PILL}<span data-chip-count>3</span>`]) { const d = make(kids); markChipRows(d); expect(marked(d)).toBe(true); }
  });
  it("not a row with anything else in it, without a pill, empty, or that does not wrap", () => {
    for (const d of [make(`${PILL}<p>note</p>`), make('<button style="border-radius: 8px">A</button>'), make(""), make(PILL, "display: flex")]) { markChipRows(d); expect(marked(d)).toBe(false); }
  });
});

describe("rows that come and change later", () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  let root;
  beforeAll(() => { document.body.innerHTML = '<div id="root"></div>'; root = document.getElementById("root"); startChipRowFade(document); });
  it("marks a row when it is added, takes the mark away when something else joins it, and puts it back", async () => {
    const d = make(PILL); root.appendChild(d); await settle(); expect(marked(d)).toBe(true);
    const p = document.createElement("p"); d.querySelector(".r").appendChild(p); await settle(); expect(marked(d)).toBe(false);
    p.remove(); await settle(); expect(marked(d)).toBe(true);
  });
  it("a row that gets its first pill later is marked then", async () => {
    const d = make(""); root.appendChild(d); await settle(); expect(marked(d)).toBe(false);
    d.querySelector(".r").insertAdjacentHTML("beforeend", PILL); await settle(); expect(marked(d)).toBe(true);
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
