// The phone/iPad order grid (AssistantPhone → ApGrid), Junid's recording of
// 27 Nov: cards never render empty (a card is built whole, 3.5 screens before
// it is seen, no content-visibility), only the cards near the screen are built
// (26 Dec), and the cards scroll in an area that starts BELOW the brand row (never under the logos or the search).
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";

vi.mock("../../offline/MirroredImg.jsx", () => ({ MirroredImg: ({ productId, src, ...rest }) => <img src={src} {...rest} /> }));

const observers = [];
beforeAll(() => {
  globalThis.window ??= globalThis;
  window.innerWidth = 390;
  window.addEventListener ??= () => {};
  window.removeEventListener ??= () => {};
  globalThis.IntersectionObserver = class {
    constructor(cb, opts) { this.cb = cb; this.opts = opts; this.els = new Set(); observers.push(this); }
    observe(el) { this.els.add(el); }
    unobserve(el) { this.els.delete(el); }
    disconnect() { this.els.clear(); }
  };
});
afterAll(() => { delete globalThis.IntersectionObserver; });

const { default: AssistantPhone, CHUNK_ROWS, WINDOW_MARGIN, apColumns } = await import("./AssistantPhone.jsx");
const SRC = readFileSync(new URL("./AssistantPhone.jsx", import.meta.url), "utf8");

const products = Array.from({ length: 100 }, (_, i) => ({ id: `p${i}`, name: `Sample sneaker ${i}`, retailPrice: 700 + i, sizes: ["8"], photoUrl: `/photo/${i}.jpg`, brand: "Nike" }));
const textOf = (n) => (typeof n === "string" ? n : (n.children || []).map(textOf).join(""));

function mount() {
  let r;
  act(() => {
    r = TestRenderer.create(
      <AssistantPhone mode="sneaker" shops={[]} effectiveShop="marathon-pe" shopLabel={() => "Marathon PE"} onShop={() => {}}
        search="" onSearch={() => {}} onScan={() => {}} products={products} selectedId={null} onOpen={() => {}}
        onExit={() => {}} brands={[["All", 100], ["Nike", 100]]} brand="All" onBrand={() => {}} />,
      { createNodeMock: (el) => ({
        getBoundingClientRect: () => ({ height: el.props?.["data-testid"] === "ap-brands-float" ? 50 : 120, width: 390, left: 0, right: 390, top: 0, bottom: 120 }),
        contains: () => false, dataset: {}, querySelector: () => null, querySelectorAll: () => [],
        addEventListener() {}, removeEventListener() {}, scrollTo() {}, scrollLeft: 0, scrollTop: 0, scrollWidth: 390, clientWidth: 390,
        scrollHeight: 100000, clientHeight: 700, style: {}, classList: { add() {}, remove() {}, toggle() {} },
      }) });
  });
  return r;
}
const cards = (r) => r.root.findAll((n) => n.type === "article" && /\bap-card\b/.test(n.props.className || ""));

describe("the phone order grid", () => {
  const io = () => observers.findLast((o) => o.els.size && o.opts.rootMargin === WINDOW_MARGIN);
  const names = (r) => cards(r).map((c) => Number(textOf(c).match(/Sample sneaker (\d+)/)[1]));
  const move = (n, inside) => act(() => { const o = io(); vi.stubGlobal("document", { activeElement: null }); o.cb([{ target: [...o.els][n], isIntersecting: inside, boundingClientRect: { width: 390, height: 1000 } }]); vi.unstubAllGlobals(); });

  it("a group is whole rows of the CSS grid's columns, built 3.5 screens ahead", () => {
    expect([apColumns(390), apColumns(600), apColumns(820)]).toEqual([2, 3, 4]);
    const r = mount(); expect(io().opts.rootMargin).toBe("350% 0px"); expect(cards(r)).toHaveLength(2 * 2 * CHUNK_ROWS);
  });

  it("a card is never half there: every one built has its name, its price and its photo stage", () => {
    for (const c of cards(mount())) { const i = Number(textOf(c).match(/Sample sneaker (\d+)/)[1]); expect(textOf(c)).toContain(`R${700 + i}`); expect(c.findAll((n) => n.props?.tile === true).length).toBeGreaterThan(0); }
  });

  it("cards are built as they come near and let go far away, and the page keeps its length", () => {
    const r = mount(); move(6, true); expect(names(r)).toContain(48); expect(names(r)).toContain(55);
    move(6, false); expect(names(r)).not.toContain(48);
    const boxes = r.root.findAll((n) => n.type === "div" && n.props.className === "ap-grid ap-chunk"); expect(boxes).toHaveLength(13); expect(boxes[6].props.style.height).toBe(1000);
  });

  it("the place of a card not built yet shows card shapes, day and night, never nothing", () => {
    const r = mount(), far = r.root.findAll((n) => n.type === "div" && n.props.className === "ap-grid ap-chunk" && n.props["aria-hidden"] === "true");
    expect(far.length).toBeGreaterThan(5); expect(far[0].props.style["--rows"]).toBe(CHUNK_ROWS); expect(far[far.length - 1].props.style["--rows"]).toBe(2);   // 4 cards left
    const css = readFileSync("src/styles/r3-sheets.css", "utf8"), id = readFileSync("src/styles/identity.css", "utf8");
    expect(css).toMatch(/\.ap-chunk\[aria-hidden="true"\] \{ background: url\("data:image\/svg[^"]+"\) 0 0 \/ .*space content-box; \}/);
    expect(css).toMatch(/html\[data-theme="night"\] \.ap-chunk\[aria-hidden="true"\] \{ background-image: url\("data:image\/svg/);
    expect(css.match(/night"\] \.ap-chunk.*?rx='(\d+)'/)[1]).toBe(id.match(/--id-r-card: (\d+)px/)[1]);   // the same corners as the night card
    expect(css).toContain("var(--pc-gap)");                                            // by day: bare photo places, with the wall's own gaps
  });

  it("the scroller starts below the brand row; cards keep the glass, never content-visibility", () => {
    const r = mount();
    const sc = r.root.find((n) => n.props?.["data-testid"] === "ap-scroll");
    expect(sc.props.style.paddingTop).toBe(11);
    expect(SRC).toContain("style={{ top: topH + brandsH, paddingTop: 11 }}");
    expect(SRC).toContain(".ap-root .ap-card{content-visibility:visible}");
    expect(SRC).not.toMatch(/data-lite/);
  });

  it("cards go out softly under the chips: a still strip of the app's own background, no mask on the list, no touch taken", () => {
    const r = mount(), find = (id) => r.root.find((n) => n.props?.["data-testid"] === id && typeof n.type === "string"); const fade = find("ap-fade"), list = find("ap-scroll");
    expect(fade.props.style.top).toBe(list.props.style.top); expect(fade.children[0].props.className).toBe("sky-bg"); expect(fade.children[0].props.style.top + fade.props.style.top).toBe(0);
    const rule = SRC.match(/\n\.ap-fade\{([^}]*)\}/)[1]; expect(rule).toContain("pointer-events:none"); expect(Number(rule.match(/height:(\d+)px/)[1])).toBeLessThan(list.props.style.paddingTop);
    expect(SRC.match(/\n\.ap-scroll\{([^}]*)\}/)[1]).not.toMatch(/mask/);
  });
});
