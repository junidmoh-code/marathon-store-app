// Every sheet reaches the bottom edge (Junid, 26 Dec 2026), and the phone keyboard never hides the box or the button.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { keyboardRoom, revealBy, attachSheetKeyboard } from "./sheetKeyboard.js";

afterEach(() => vi.unstubAllGlobals());

describe("the keyboard's room", () => {
  it("is what the keyboard covers, only while a box is typed in", () => {
    expect(keyboardRoom({ inner: 844, height: 508, typing: true })).toBe(336);
    expect(keyboardRoom({ inner: 844, height: 508, top: 100, typing: true })).toBe(236);   // Safari has pushed the page up by 100
    expect(keyboardRoom({ inner: 844, height: 508, typing: false })).toBe(0);
    expect(keyboardRoom({ inner: 844, height: 760, typing: true })).toBe(0);               // an address bar
  });
  it("shows as much under the box as there is, and never scrolls past the box", () => {
    expect(revealBy({ field: 400, top: 100, left: 90 })).toBe(90);
    expect(revealBy({ field: 400, top: 100, left: 900 })).toBe(240);
    expect(revealBy({ field: 90, top: 100, left: 900 })).toBe(-70);
  });
  it("writes on the sheet only, waits for a finger, and takes it off again", () => {
    const on = {}, vv = { height: 844, offsetTop: 0, addEventListener: (t, f) => { on[t] = f; }, removeEventListener: (t) => { delete on[t]; } };
    const props = {}, input = { tagName: "INPUT", type: "text", getBoundingClientRect: () => ({ top: 400 }) };
    const panel = { style: { setProperty: (k, v) => { props[k] = v; }, removeProperty: (k) => { delete props[k]; } }, contains: (e) => e === input, addEventListener() {}, removeEventListener() {}, scrollTop: 0, scrollHeight: 900, clientHeight: 600, getBoundingClientRect: () => ({ top: 100 }) };
    input.parentElement = panel; let busy = true;
    vi.stubGlobal("window", { visualViewport: vv, innerHeight: 844 }); vi.stubGlobal("document", { activeElement: input });
    vi.stubGlobal("requestAnimationFrame", (f) => { f(); return 0; }); vi.stubGlobal("cancelAnimationFrame", () => {});
    const k = attachSheetKeyboard(panel, { busy: () => busy });
    vv.height = 508; on.resize(); expect(props).toEqual({});
    busy = false; k.check(); expect(props).toEqual({ "--sheet-kb": "336px" }); expect(panel.scrollTop).toBe(240);
    vv.height = 844; on.resize(); expect(props).toEqual({});
    vv.height = 508; on.resize(); k.off(); expect(props).toEqual({}); expect(on).toEqual({});
  });
});

describe("a bottom bar with a box in it", () => {
  it("the Candidates price bar rises above the keyboard, by the same part", () => {
    const s = readFileSync("src/components/bfCandidates/BfCandidatesScreen.jsx", "utf8");
    expect(s).toContain("useKeyboardRoom(pickBar, selecting)"); expect(s).toMatch(/ref=\{pickBar\}[^>]*max\(env\(safe-area-inset-bottom, 0px\), var\(--sheet-kb, 0px\)\)/);
  });
});

describe("one place decides the bottom edge", () => {
  const files = readdirSync("src", { recursive: true }).filter((f) => /\.jsx$/.test(f) && !/test/.test(f));
  it("no DragSheet is lifted off the edge or adds its own safe gap", () => {
    const bad = files.filter((f) => [...readFileSync(`src/${f}`, "utf8").matchAll(/<DragSheet[\s\S]*?\}>/g)].some((m) => /safe-area-inset-bottom|marginBottom/.test(m[0])));
    expect(bad).toEqual([]);
    expect(appSource()).not.toMatch(/const sheetStyle = \{[^;]*safe-area-inset-bottom/);
  });
  it("the fill goes on below all three sheet shells", () => {
    const css = readFileSync("src/styles/r3-sheets.css", "utf8");
    for (const c of [".sky-dsheet:not(.sky-dsheet--mid)", ".sky-ovl.sky-ovl--sheet", ".sky-sheet.sky-sheet--v3"]) expect(css).toContain(c);
    const rule = css.slice(css.indexOf(":is(body, #s#s) :is(.sky-dsheet"));                 // strong enough to beat the old look's rules
    expect(rule).toMatch(/^[^}]*border-bottom-left-radius: 0 !important; border-bottom-right-radius: 0 !important;[^}]*box-shadow: 0 80px/);
    expect(css).toMatch(/box-shadow: 0 80px 0 0 var\(--id-pop\).*0 400px 0 0 var\(--id-pop\)/);
  });
});
