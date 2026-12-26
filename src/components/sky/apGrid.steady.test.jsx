// What a person is looking at on the order wall stays where it is when the popular shoes and the stock come in late
// (Junid, 26 Dec 2026: "the wall changing its order late"). The whole phone wall is drawn; only the layout is made up:
// two cards side by side, 250 px a row, a 700 px view.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";
import { DisplaySellCounter } from "../assistant/DisplaySell.jsx";
import AssistantPhone from "./AssistantPhone.jsx";
import { keepSeen } from "../assistant/wallOrder";
import { popularFirst } from "../assistant/popularSneakers";
import { unavailableLast } from "../assistant/divisionAvailability";
import { emptySplit } from "../assistant/splitSearchCore";

const ROW = 250, VIEW = 700;
const ALL = Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, name: `Shoe ${i}`, retailPrice: 700, sizes: ["8"], brand: "Nike" }));
const POPULAR = ["p50", "p41", "p32"];
const late = (out = new Set(), list = ALL) => unavailableLast(popularFirst(list, POPULAR), out);     // today's final order
const ids = (l) => l.map((p) => p.id);

let r, box, photos;
const cards = () => r.root.findAll((n) => n.type === "article");
const idAt = (c) => `p${c.findAll((n) => /ap-name/.test(n.props.className || ""))[0].children.join("").match(/\d+/)[0]}`;
const wall = () => cards().map(idAt);
const topOf = (i) => Math.floor(i / 2) * ROW - box.scrollTop;
/** What the person sees: each card on view and where it is. */
const view = () => wall().map((id, i) => [id, topOf(i)]).filter(([, t]) => t + ROW > 0 && t < VIEW);
const draw = (over) => (
  <AssistantPhone mode="sneaker" shops={[]} effectiveShop="trophy" shopLabel={() => "Trophy"} onShop={() => {}} search="" onSearch={() => {}} onScan={() => {}}
    products={ALL} selectedId={null} onOpen={() => {}} onExit={() => {}} brands={null} brand="All" onBrand={() => {}} {...over} />);
const open = (over) => act(() => { r = TestRenderer.create(draw(over), { createNodeMock: (el) => (el.props["data-testid"] === "ap-scroll" ? box : { getBoundingClientRect: () => ({ height: 100 }), dataset: {}, style: {} }) }); });
const then = (over) => act(() => { r.update(draw(over)); });

beforeEach(() => {
  photos = true;
  vi.stubGlobal("window", { innerWidth: 390, addEventListener() {}, removeEventListener() {} });
  box = { scrollTop: 0, dataset: {}, style: {}, getBoundingClientRect: () => ({ top: 0, bottom: VIEW, height: VIEW }),
    querySelectorAll: () => cards().map((c, i) => ({ dataset: { n: String(c.props["data-n"]) }, getBoundingClientRect: () => ({ top: topOf(i), bottom: topOf(i) + ROW, height: ROW }),
      querySelectorAll: () => [{ complete: photos, naturalWidth: photos ? 300 : 0 }] })) };
});
afterEach(() => { act(() => r?.unmount()); r = null; vi.unstubAllGlobals(); });

describe("late answers on the order wall", () => {
  it("photos are up: every card on view stays, the popular shoes come in right below", () => {
    open(); const before = view(); expect(before).toHaveLength(6);
    then({ products: late() });
    expect(view()).toEqual(before);
    expect(wall().slice(6, 9)).toEqual(POPULAR);
  });
  it("no photo is up yet: the final order at once, there is nothing to lose", () => {
    photos = false; open(); then({ products: late() });
    expect(wall()).toEqual(ids(late()));
  });
  it("1. while scrolling, photos up or not: nothing on view moves and the scroll place stays", () => {
    for (const up of [true, false]) {
      photos = up; box.scrollTop = 0; open(); box.scrollTop = 1130;                  // row 4 is half gone
      const before = view(), length = cards().length;
      then({ products: late() });
      expect(view()).toEqual(before); expect(box.scrollTop).toBe(1130);
      expect(cards()).toHaveLength(length);                                          // as many rows above and below: no jump
      box.scrollTop = 1130 + ROW; const next = view(); then({ products: late(new Set(["p20"])) }); expect(view()).toEqual(next);     // the next answer, further down
      act(() => r.unmount());
    }
  });
  it("2. a shoe on view goes out: same place, its badge at once, and a tap opens it as before", () => {
    const opened = [], out = new Set(), badge = (p) => (out.has(p.id) ? <span data-testid="card-unavailable">UNAVAILABLE</span> : null);
    const with_ = { renderDeactivated: badge, onOpen: (p) => opened.push(p) };
    open({ ...with_, products: late() }); const before = view().map(([id]) => id), gone = before[2];
    out.add(gone); const now = late(out).map((p) => (p.id === gone ? { ...p, fresh: true } : p));
    then({ ...with_, products: now });
    expect(view().map(([id]) => id)).toEqual(before);
    const card = cards()[2]; expect(card.findAllByProps({ "data-testid": "card-unavailable" })).toHaveLength(1);
    expect(r.root.findAllByProps({ "data-testid": "card-unavailable" })).toHaveLength(1);
    act(() => card.props.onClick()); expect(opened).toEqual([now.find((p) => p.id === gone)]);     // the product as it is NOW, not the one first drawn
  });
  it("3. another shop, brand, search or price order: that order at once, and as today from then on", () => {
    const price = { split: { ...emptySplit(), open: true, right: "450" }, setSplit() {} };
    for (const ask of [{ effectiveShop: "concrete" }, { brand: "Nike" }, { search: "shoe" }, { split: price }, { mode: "clothing" }]) {
      box.scrollTop = 0; open(); then({ products: late() });                         // held here
      const other = [...ALL].reverse(); then({ ...ask, products: other });
      expect(wall()).toEqual(ids(other));
      then({ ...ask, products: late() }); expect(wall()).toEqual(ids(late()));       // its own late answers
      then({ products: other }); expect(wall()).toEqual(ids(other));                 // and back again
      act(() => r.unmount());
    }
  });
  it("3. a list that is empty for a moment between two shops does not bring the first one back", () => {
    open(); then({ effectiveShop: "concrete", products: [] }); then({ effectiveShop: "concrete", products: ALL }); then({ effectiveShop: "concrete", products: late() });
    expect(wall()).toEqual(ids(late()));
  });
  it("4. no product twice, none missing: the same set as today, also with one gone and one new", () => {
    open(); box.scrollTop = 900;
    const list = [{ ...ALL[0], id: "p99", name: "Shoe 99" }, ...ALL.filter((p) => p.id !== "p3")], final = late(new Set(["p1", "p8"]), list);
    then({ products: final });
    expect(wall()).toHaveLength(final.length); expect(new Set(wall())).toEqual(new Set(ids(final)));
    for (let n = 0; n <= 61; n++) { const k = ids(keepSeen(ALL, final, n)); expect(k).toHaveLength(final.length); expect(new Set(k)).toEqual(new Set(ids(final))); }
  });
  it("5. leaving and coming back: a new opening, in the order the app gives it", () => {
    open(); then({ products: late() }); expect(wall()).not.toEqual(ids(late()));
    act(() => r.unmount()); open({ products: late() }); expect(wall()).toEqual(ids(late()));
  });
  it("the pill above the shoes has its room from the start: hidden until its number is known, then in the same place", () => {
    const src = readFileSync(new URL("../../screens/AssistantView.jsx", import.meta.url), "utf8");
    expect(src).toContain('counter={!isRefillMode && onSection2Hubs ? <DisplaySellCounter sold={displaySoldToday ?? 0} style={displaySoldToday === null ? { visibility: "hidden" } : null} /> : null}');
    const pill = (sold, style) => { const t = TestRenderer.create(<DisplaySellCounter sold={sold} style={style} />); const { visibility, color, ...room } = t.toJSON().props.style; return { visibility, room, words: t.toJSON().children.join("") }; };
    const wait = pill(0, { visibility: "hidden" }), known = pill(3, null);
    expect(wait.visibility).toBe("hidden"); expect(known.visibility).toBeUndefined();
    expect(wait.room).toEqual(known.room); expect(wait.words.length).toBe(known.words.length);
  });
  it("6. a chosen shoe, its sheet open: the same shoe stays chosen, on the same card", () => {
    open({ selectedId: "p4" }); const chosen = () => cards().filter((c) => c.props["aria-current"] === "true");
    const card = chosen()[0], at = view().find(([id]) => id === "p4");
    then({ selectedId: "p4", products: late() });
    expect(chosen()).toHaveLength(1); expect(idAt(chosen()[0])).toBe("p4"); expect(chosen()[0]).toBe(card);
    expect(view().find(([id]) => id === "p4")).toEqual(at);
  });
});
