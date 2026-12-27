// Only the rows near the screen are built (Junid, 26 Dec 2026).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import NearRows, { groupsOf } from "./NearRows.jsx";

const list = (n, t = "") => Array.from({ length: n }, (_, i) => ({ id: `p${i}${t}` }));
const keyOf = (x) => x.id;
let ios, on, focus;
class IO { constructor(f, o) { this.f = f; this.o = o; this.els = new Set(); ios.push(this); } observe(e) { this.els.add(e); } unobserve(e) { this.els.delete(e); } disconnect() { this.els.clear(); } }
beforeEach(() => { ios = []; on = {}; focus = null; vi.stubGlobal("IntersectionObserver", IO); vi.stubGlobal("window", { addEventListener: (t, f) => { on[t] = f; }, removeEventListener: (t) => { delete on[t]; } }); vi.stubGlobal("document", { get activeElement() { return focus; } }); });
afterEach(() => vi.unstubAllGlobals());

function mount(props) {
  const drawn = vi.fn((x) => <i id={x.id} />); let t;
  const el = (p) => <NearRows items={list(100)} keyOf={keyOf} estimate={50} render={drawn} {...props} {...p} />;
  act(() => { t = TestRenderer.create(el(), { createNodeMock: (e) => (e.type === "div" ? { contains: (x) => !!x && x.box === e.key, n: Math.random() } : null) }); });
  const boxes = () => t.root.findAll((n) => n.type === "div"), ids = () => t.root.findAllByType("i").map((n) => n.props.id);
  const nodes = () => [...ios[ios.length - 1].els];
  const move = (i, inside, height = 400, width = 300) => act(() => ios[ios.length - 1].f([{ target: nodes()[i], isIntersecting: inside, boundingClientRect: { width, height } }]));
  return { t, drawn, boxes, ids, nodes, move, set: (p) => act(() => t.update(el(p))) };
}

describe("NearRows", () => {
  it("cuts a list into groups", () => { expect(groupsOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]); });
  it("builds the first groups only; the rest are boxes of the right height", () => {
    const m = mount(); expect(m.ids()).toHaveLength(16); expect(m.boxes()).toHaveLength(13);
    expect(m.boxes()[5].props.style.height).toBe(400); expect(m.boxes()[12].props.style.height).toBe(200);   // the last one holds four
  });
  it("coming near builds a group, going away empties it at the height it really had", () => {
    const m = mount(); m.move(6, true); expect(m.ids()).toContain("p48"); expect(m.ids()).toHaveLength(24);
    m.move(6, false, 512); expect(m.ids()).not.toContain("p48"); expect(m.boxes()[6].props.style.height).toBe(512);
  });
  it("rows read again, or moved along by a new one, keep the height the box really had: no card below it moves (27 Dec 2026)", () => {
    const items = list(100), m = mount({ items }); m.move(6, true); m.move(6, false, 512);
    m.set({ items: items.map((x) => ({ ...x })) }); expect(m.boxes()[6].props.style.height).toBe(512);
    m.set({ items: [{ id: "new" }, ...items] }); expect(m.boxes()[6].props.style.height).toBe(512);
  });
  it("learns the real height of a row from the first full group", () => { const m = mount(); m.move(0, true, 800); expect(m.boxes()[5].props.style.height).toBe(800); });
  it("a hidden pane keeps its rows", () => { const m = mount(); m.move(0, false, 0, 0); expect(m.ids()).toContain("p0"); });
  it("the group holding the keyboard focus stays", () => { const m = mount(); const n = m.nodes()[0]; focus = { box: null }; n.contains = (x) => x === focus; m.move(0, false); expect(m.ids()).toContain("p0"); });
  it("…and goes when the focus leaves it off screen; not while the focus moves inside it, nor when it is on screen", () => {
    const m = mount(), n = m.nodes()[0], a = {}, b = {}, away = {}; n.contains = (x) => x === a || x === b; focus = a;
    const blur = (to) => act(() => { focus = to; m.boxes()[0].props.onBlur?.({ currentTarget: n, target: a, relatedTarget: to }); });
    blur(away); expect(m.ids()).toContain("p0");                       // on screen: stays
    focus = a; m.move(0, false, 512); blur(b); expect(m.ids()).toContain("p0");
    act(() => { focus = a; m.boxes()[0].props.onBlur?.({ currentTarget: n, target: a, relatedTarget: null }); }); expect(m.ids()).toContain("p0");   // another app came in front
    blur(away); expect(m.ids()).not.toContain("p0"); expect(m.boxes()[0].props.style.height).toBe(512);
  });
  it("an item something will scroll to is always there", () => { const m = mount({ always: "p77" }); expect(m.ids()).toContain("p77"); });
  it("printing draws every row, then goes back", () => { const m = mount(); act(() => on.beforeprint()); expect(m.ids()).toHaveLength(100); act(() => on.afterprint()); expect(m.ids()).toHaveLength(16); });
  it("one item more redraws only what changed", () => { const items = list(100), m = mount({ items }); m.drawn.mockClear(); m.set({ items: [...items, { id: "new" }] }); expect(m.drawn).not.toHaveBeenCalled(); });
  it("cards side by side: a group is whole rows of them", () => { const m = mount({ columns: 2, group: 4, className: "grid" }); expect(m.boxes()[0].props.className).toBe("grid"); expect(m.ids()).toHaveLength(16); expect(m.boxes()[5].props.style.height).toBe(200); });
  it("with no observer everything is drawn, as before", () => { vi.stubGlobal("IntersectionObserver", undefined); const m = mount(); expect(m.ids()).toHaveLength(100); });
});
