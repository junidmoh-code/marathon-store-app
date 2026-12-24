// Taking an order on a computer: what a tap on a size does, the order beside the list, and the photo viewer.
import fs from "node:fs";
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ toast: null, retire: false, off: new Set(), windows: 0 }));
vi.mock("./shop", () => ({ mayWrite: (job) => !h.off.has(job) }));
vi.mock("../overlays", async (real) => ({ ...(await real()), useOverlayCount: () => h.windows }));
vi.mock("../../engine/core", () => ({ productPhotos: (p) => p.photos || [], isStudioTile: () => false, STUDIO_GROUND: {} }));
vi.mock("../../components/stock/ProductActions.jsx", () => ({ useCanRetireProducts: () => h.retire, ProductActionSheet: () => null }));
vi.mock("../../components/stock/locations", () => ({ labelFor: (x) => x }));
vi.mock("../../components/assistant/HiResPhoto.jsx", () => ({ HiResPhoto: ({ p, fallback }) => (p.photoUrl ? <img src={p.photoUrl} alt="" /> : fallback), tilePhotoSrc: (p) => p.photoUrl }));
vi.mock("../../components/assistant/StudioPhoto.jsx", () => ({ StudioPhoto: () => null, withStudioFirst: (_, l) => l }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../kit", async (real) => ({ ...(await real()), showToast: (t) => h.toast(t), Cover: ({ open, title, children }) => (open ? <section title={title}>{children}</section> : null) }));

import { groupOrderLines, quickAddSizeState } from "../../components/assistant/assistantOrderModel";
import { Photos, turnTo } from "./lead-settings-photos";
import { __setWallManifestForTest } from "../../components/assistant/wallTiles.js";
import { OrderSide, PhotoWall, REST, SETTLE, ShopChoice, WideList, addFromWindow, altPlace, inOrder, isWide, keepLines, onWall, once, sizeGate, tapToAdd, useActionsProduct, viewList } from "./shop-wide";
import { arrange, brandsOf, useWideList } from "./shop-wide-list";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const shoe = { id: "p1", name: "Test Shoe", sizes: ["6", "7", "8"], retailPrice: 100 };
const tee = { id: "t1", name: "Test Tee", sizes: ["M", "L"], productType: "clothing", retailPrice: 50 };
const shop = (over = {}) => ({
  isDesktop: true, wallPreview: false, mode: "sneaker", cart: [], singleShop: false, effectiveShop: "pe", availableShops: [{ id: "pe" }, { id: "trophy" }],
  hubQty: () => 1, sneakerOut: () => false, sneakerOutWhy: () => null, sneakerDisplayInfo: () => null, sneakerLoading: () => false, deadForOrder: () => false, clothingHubLabelOf: () => "Hub 2",
  askAgedDisplay: vi.fn(() => false), quickAdd: vi.fn(() => 1), addDisplayPartner: vi.fn(), removeOneLine: vi.fn(), openCheckout: vi.fn(), requestShopSwitch: vi.fn(),
  resetSheet: vi.fn(), setSelected: vi.fn(), setNaNote: vi.fn(), setFullPhoto: vi.fn(), unavailableIds: new Set(), splitShown: { lastPairIds: new Set() }, ...over });
const line = (p, size, over) => ({ product: p, size, ...over });
let r; const draw = (el) => { act(() => { r = create(el); }); return r.root; };
beforeEach(() => { h.toast = vi.fn(); h.retire = false; h.off = new Set(); h.windows = 0; vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] }); });
afterEach(() => { act(() => r?.unmount()); r = null; vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("a tap on a size", () => {
  const tap = (S, p, size) => tapToAdd(S, p, size, quickAddSizeState(p, size, sizeGate(S)));
  it("adds one pair", () => { const S = shop(); expect(tap(S, shoe, "8")).toBe(1); expect(S.quickAdd).toHaveBeenCalledWith(shoe, "8", 1); expect(S.setSelected).not.toHaveBeenCalled(); });
  it("does nothing while the stock is loading", () => { const S = shop({ sneakerLoading: () => true }); tap(S, shoe, "8"); expect(S.quickAdd).not.toHaveBeenCalled(); expect(S.setSelected).not.toHaveBeenCalled(); });
  it("out: adds nothing, opens the sheet that says why", () => { const S = shop({ sneakerOut: () => true }); tap(S, shoe, "8"); expect(S.quickAdd).not.toHaveBeenCalled(); expect(S.askAgedDisplay).not.toHaveBeenCalled(); expect(S.setSelected).toHaveBeenCalledWith(shoe); expect(S.setNaNote).toHaveBeenCalledWith({ size: "8", left: 0, snk: true }); });
  it("out but on a display: the display question comes first, and Show Alternatives opens the sheet", () => {
    const S = shop({ sneakerOut: () => true, sneakerDisplayInfo: () => ({}), askAgedDisplay: vi.fn(() => true) }); tap(S, shoe, "8");
    expect(S.setSelected).not.toHaveBeenCalled(); S.askAgedDisplay.mock.calls[0][2](); expect(S.setSelected).toHaveBeenCalledWith(shoe); expect(S.quickAdd).not.toHaveBeenCalled();
  });
  it("clothing: out opens the sheet, and nothing left to add is said", () => {
    const none = shop({ mode: "clothing", hubQty: () => 0 }); tap(none, tee, "L"); expect(none.quickAdd).not.toHaveBeenCalled(); expect(none.setNaNote).toHaveBeenCalledWith({ size: "L", left: 0 });
    const all = shop({ mode: "clothing", quickAdd: vi.fn(() => 0) }); tap(all, tee, "L"); expect(h.toast.mock.calls[0][0].text).toContain("Hub 2");
  });
});

describe("the list", () => {
  it("every size is a button, the ones in the order are marked with how many", () => {
    const S = shop({ cart: [line(shoe, "8"), line(shoe, "8"), line(shoe, "7", { requestDisplayPartner: true })] }); const root = draw(<WideList S={S} list={[shoe]} products={[]} />);
    const b = root.findAll((x) => x.type === "button" && x.props["data-size"]); expect(b.map((x) => [x.props["data-size"], x.props["data-in"]])).toEqual([["6", undefined], ["7", undefined], ["8", ""]]);
    expect(b[2].props["aria-label"]).toContain("2 in the order"); act(() => b[0].props.onClick()); expect(S.quickAdd).toHaveBeenCalledWith(shoe, "6", 1);
    expect([...inOrder(S.cart)]).toEqual([["p1|8", 2]]);
  });
  it("Product Actions only for who may retire a product", () => {
    const has = () => { const n = draw(<WideList S={shop()} list={[shoe]} products={[]} />).findAll((x) => x.type === "button" && /^Product actions/.test(x.props["aria-label"] || "")).length; act(() => r.unmount()); return n; };
    expect(has()).toBe(0); h.retire = true; expect(has()).toBe(1); h.off.add("productActions"); expect(has()).toBe(0);
  });
  it("Product Actions follow the live product, and close when it leaves the wall", () => {
    const gone = vi.fn(); let now, open; const Probe = ({ base }) => { [now, open] = useActionsProduct({ base }, gone); return null; };
    draw(<Probe base={[shoe, tee]} />); expect(now).toBe(null); act(() => open(shoe)); expect(now).toBe(shoe);
    const retired = { ...shoe, deactivated: { at: 1 } }; act(() => r.update(<Probe base={[retired, tee]} />)); expect(now).toBe(retired); expect(gone).not.toHaveBeenCalled();
    act(() => r.update(<Probe base={[tee]} />)); expect(now).toBe(null); expect(gone).toHaveBeenCalledTimes(1);
    act(() => r.update(<Probe base={[shoe, tee]} />)); expect(now).toBe(null);   // it comes back: the sheet does not open by itself
    act(() => open(tee)); expect(now).toBe(tee); act(() => open(null)); expect(now).toBe(null); expect(gone).toHaveBeenCalledTimes(1);
  });
  it("off until it passed its test: a computer is then no wide screen, no wall, and logs as a phone", () => {
    const S = shop({ wallPreview: true }); expect([isWide(S), onWall(S)]).toEqual([true, true]); expect(isWide(shop({ isDesktop: false }))).toBe(false);
    h.off.add("orderWide"); expect([isWide(S), onWall(S), altPlace(S)[0]]).toEqual([false, false, "sheet"]);
  });
  it("a click just after a window closed is not for what lies behind it", () => {
    const S = shop(), el = () => <WideList S={S} list={[shoe]} products={[]} />, box = () => r.root.find((x) => x.type === "div" && x.props.role === "list"), ev = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
    h.windows = 1; draw(el()); let e = ev(); box().props.onClickCapture(e); expect(e.stopPropagation).not.toHaveBeenCalled();
    h.windows = 0; act(() => r.update(el())); box().props.onClickCapture(e); expect(e.stopPropagation).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SETTLE); e = ev(); box().props.onClickCapture(e); expect(e.stopPropagation).not.toHaveBeenCalled();
  });
  it("on a computer Checkout stays while an order is being placed, and it asks the engine, not the switch", () => {
    expect(fs.readFileSync("src/next/screens/shop.jsx", "utf8")).toContain("onClose={() => { if (S.isDesktop && S.submitting) return; if (isWide(S)) S.setCheckoutOpen(false); else S.closeCheckout(); }}");
  });
  it("nothing can be added or taken away while an order is being placed", () => {
    const S = shop({ submitting: true, cart: [line(shoe, "8")] }); expect(tapToAdd(S, shoe, "8", quickAddSizeState(shoe, "8", sizeGate(S)))).toBe(0); expect(S.quickAdd).not.toHaveBeenCalled();
    expect(draw(<OrderSide S={S} />).findAllByType("button").every((b) => b.props.disabled)).toBe(true);
  });
  it("another shop is asked for, never changed at once; one shop has no choice", () => {
    const S = shop(); const root = draw(<ShopChoice S={S} />); act(() => root.findAllByType("button")[1].props.onClick()); expect(S.requestShopSwitch).toHaveBeenCalledWith("trophy");
    act(() => r.unmount()); expect(draw(<ShopChoice S={shop({ singleShop: true })} />).findAllByType("button")).toHaveLength(0);
  });
  it("each place keeps its own name in the log of alternatives", () => {
    expect(altPlace(shop())[0]).toBe("quickview"); expect(altPlace(shop({ wallPreview: true }))).toEqual(["wall", 18]); expect(altPlace(shop({ isDesktop: false, wallPreview: true }))[0]).toBe("sheet"); expect(onWall(shop({ wallPreview: true, mode: "clothing" }))).toBe(false);
  });
});

describe("Add in the product's own window", () => {
  const win = (over) => shop({ selected: tee, pendingSize: "L", pendingQty: 3, mode: "clothing", ...over });
  it("takes the product as the catalogue has it now, and closes", () => { const now = { ...tee, retailPrice: 80 }, S = win({ quickAdd: vi.fn(() => 3) }); addFromWindow(S, [now]); expect(S.quickAdd).toHaveBeenCalledWith(now, "L", 3); expect(S.resetSheet).toHaveBeenCalledTimes(1); });
  it("clothing with fewer left than asked stays open and says so", () => { const S = win({ quickAdd: vi.fn(() => 2) }); addFromWindow(S, []); expect(S.resetSheet).not.toHaveBeenCalled(); expect(S.setNaNote).toHaveBeenCalledWith({ size: "L", left: 0 }); });
  it("a shoe that ran out meanwhile does not close it; a display partner needs no size; nothing while placing", () => {
    const gone = win({ mode: "sneaker", selected: shoe, pendingSize: "8", quickAdd: vi.fn(() => 0) }); addFromWindow(gone, []); expect(gone.resetSheet).not.toHaveBeenCalled(); expect(gone.setNaNote).not.toHaveBeenCalled();
    const dp = win({ mode: "sneaker", selected: shoe, pendingSize: "", pendingDisplayPartner: true }); addFromWindow(dp, []); expect(dp.addDisplayPartner).toHaveBeenCalledWith(shoe, null); expect(dp.quickAdd).not.toHaveBeenCalled(); expect(dp.resetSheet).toHaveBeenCalled();
    const busy = win({ submitting: true }); addFromWindow(busy, []); expect(busy.quickAdd).not.toHaveBeenCalled();
  });
});

describe("a second Enter on a window that is closing", () => {
  it("Add adds once, and a new state of the order can add again", () => {
    const over = { selected: shoe, pendingSize: "8", pendingQty: 1 }, S = shop(over); addFromWindow(S, []); addFromWindow(S, []); expect(S.quickAdd).toHaveBeenCalledTimes(1); expect(S.resetSheet).toHaveBeenCalledTimes(1);
    const next = shop(over); addFromWindow(next, []); expect(next.quickAdd).toHaveBeenCalledTimes(1);
  });
  it("the ships-to question is answered once", () => {
    const S = shop(), f = vi.fn(); once(S, f); once(S, f); expect(f).toHaveBeenCalledTimes(1); once(shop(), f); expect(f).toHaveBeenCalledTimes(2);
    expect(fs.readFileSync("src/next/screens/shop.jsx", "utf8")).toContain("onClick: () => once(S, S.runDestConfirm)");
  });
  it("the click guard does not depend on the clock of the device", () => {
    const S = shop(), el = () => <WideList S={S} list={[shoe]} products={[]} />; h.windows = 1; draw(el()); h.windows = 0; act(() => r.update(el()));
    vi.advanceTimersByTime(SETTLE); vi.setSystemTime(Date.now() - 3600000); const e = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    r.root.find((x) => x.type === "div" && x.props.role === "list").props.onClickCapture(e); expect(e.stopPropagation).not.toHaveBeenCalled();
  });
});

describe("brand and sort", () => {
  const P = (id, name, brand, retailPrice, over) => ({ id, name, brand, retailPrice, ...over });
  const list = [P("a", "Cee", "Velo", 300), P("b", "Bee", "Kairo", 100), P("c", "Dee", "Velo", null), P("d", "Aye", null, 200), P("e", "Eee", null, 50, { brandFlag: "unrecognised" }), P("f", "Eff", "Atelier", 60)];
  const ids = (l) => l.map((p) => p.id).join(""), go = (over) => ids(arrange(list, { brand: "All", sort: "feat", out: new Set(), priceOrder: false, ...over }));
  it("brands: most first, then by name, and the ones without a brand at the end", () => { expect(brandsOf(list)).toEqual([["All", 6], ["Velo", 2], ["Atelier", 1], ["Kairo", 1], ["Needs brand", 1], ["Other", 1]]); });
  it("filters, sorts, and puts what has no stock last", () => {
    expect([go({ brand: "Velo" }), go({ brand: "Other" }), go({ brand: "Needs brand" })]).toEqual(["ac", "d", "e"]);
    expect([go({ sort: "ph" }), go({ sort: "pl" }), go({ sort: "az" })]).toEqual(["adbfec", "cefbda", "dbacef"]);
    const out = new Set(["a"]); expect([go({ sort: "ph", out }), go({ out }), go({ out, priceOrder: true })]).toEqual(["dbfeca", "bcdefa", "abcdef"]);
  });
  it("back to all brands when the kind changes; not on the wall, not on a phone", () => {
    let w; const T = ({ S }) => { w = useWideList(S, list, true); return null; }, S = (over) => shop({ browse: list, ...over });
    draw(<T S={S()} />); act(() => { w.setBrand("Velo"); w.setSort("ph"); }); expect(ids(w.list)).toBe("ac"); act(() => r.update(<T S={S({ mode: "clothing" })} />)); expect([w.brand, w.sort]).toEqual(["All", "ph"]);
    act(() => r.update(<T S={S({ wallPreview: true })} />)); expect([w.on, w.sort, ids(w.list)]).toEqual([false, "feat", "abcdef"]); act(() => r.update(<T S={S({ isDesktop: false })} />)); expect(w.on).toBe(false);
  });
  it("what runs out while the list is open does not move it", () => {
    let w; const T = ({ S }) => { w = useWideList(S, list, true); return null; }, one = { browse: list, splitShown: { lastPairIds: new Set() } };
    draw(<T S={shop(one)} />); act(() => w.setSort("ph")); act(() => r.update(<T S={shop({ ...one, unavailableIds: new Set(["a"]) })} />)); expect(ids(w.list)).toBe("adbfec");
  });
  it("today's screen still has the rules this was written from", () => {
    const app = fs.readFileSync("src/App.jsx", "utf8");
    for (const l of ['if (!p.brand && p.brandFlag === "unrecognised") { needs++; return; }', "const ranked = [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));", '(brand === "Needs brand" ? !p.brand && p.brandFlag === "unrecognised"', "(retailPriceOf(b) || 0) - (retailPriceOf(a) || 0)", "(retailPriceOf(a) || 0) - (retailPriceOf(b) || 0)", 'else if (sort === "az") list = [...list].sort((a, b) => a.name.localeCompare(b.name));',
      'return splitUi?.priceOrder && sort === "feat" ? list : unavailableLast(list, unavailableIds);', 'useEffect(() => { setBrand("All"); if (wallPreview && mode === "sneaker") setSort("feat"); }, [mode, wallPreview]);', "onClick={() => !submitting && setCoOpen(false)}"]) expect(app).toContain(l);
  });
});

describe("the order beside the list", () => {
  const btn = (root, label) => root.find((x) => x.type === "button" && x.props["aria-label"] === label);
  it("plus and minus call today's functions; a display pair has no plus", () => {
    const S = shop({ cart: [line(shoe, "8"), line(shoe, "7", { requestDisplayPartner: true }), line(shoe, "6", { requestDisplayPartner: true, displayPairRequest: true })] }); const root = draw(<OrderSide S={S} />);
    act(() => btn(root, "More Test Shoe, size 8").props.onClick()); expect(S.quickAdd).toHaveBeenCalledWith(shoe, "8", 1);
    act(() => btn(root, "More Test Shoe, size 7").props.onClick()); expect(S.addDisplayPartner).toHaveBeenCalledWith(shoe, "7");
    expect(btn(root, "More Test Shoe, size 6").props.disabled).toBe(true); act(() => btn(root, "Less Test Shoe, size 6").props.onClick()); expect(S.removeOneLine).toHaveBeenCalledWith("p1", "6", true, true);
    act(() => root.find((x) => x.type === "button" && x.props["data-testid"] === "wide-checkout").props.onClick()); expect(S.openCheckout).toHaveBeenCalledTimes(1);
  });
  it("a line that went to none stays under the finger, then leaves", () => {
    const a = line(shoe, "8"), b = line(shoe, "7"); const root = draw(<OrderSide S={shop({ cart: [a, b] })} />); const keys = () => root.findAll((x) => x.props["data-line"]).map((x) => x.props["data-line"]);
    const all = keys(); act(() => btn(root, "Less Test Shoe, size 8").props.onClick()); act(() => r.update(<OrderSide S={shop({ cart: [b] })} />));
    expect(keys()).toEqual(all); act(() => vi.advanceTimersByTime(REST)); expect(keys()).toEqual([all[1]]);
  });
  it("a click just after a window closed is not for the plus or minus behind it", () => {
    const S = shop({ cart: [line(shoe, "8")] }), box = () => r.root.findByType("aside"), ev = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() });
    h.windows = 1; draw(<OrderSide S={S} />); h.windows = 0; act(() => r.update(<OrderSide S={S} />)); let e = ev(); box().props.onClickCapture(e); expect(e.stopPropagation).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(SETTLE); e = ev(); box().props.onClickCapture(e); expect(e.stopPropagation).not.toHaveBeenCalled();
  });
  it("nothing in it: no checkout", () => { const root = draw(<OrderSide S={shop()} />); expect(root.find((x) => x.type === "button" && x.props["data-testid"] === "wide-checkout").props.disabled).toBe(true); });
  it("lines keep their place when the first of two equal pairs is taken away", () => {
    const g = (c) => groupOrderLines(c), a = line(shoe, "8"), b = line(shoe, "7"); expect(keepLines(g([a, b, a]), g([b, a]), false).map((x) => x.size)).toEqual(["8", "7"]);
    expect(keepLines([], g([b, a]), true).map((x) => x.size)).toEqual(["7", "8"]);
  });
});

describe("the photo wall", () => {
  const wall = (over) => shop({ wallPreview: true, ...over }), own = { ...shoe, photoUrl: "own.jpg", photos: ["own.jpg", "side.jpg"] };
  beforeEach(() => vi.stubGlobal("fetch", () => Promise.resolve({ ok: false })));
  afterEach(() => act(() => __setWallManifestForTest(null)));
  it("the studio tile, the product's own photo when that does not load, the name when there is none; a tap opens the sizes", () => {
    __setWallManifestForTest({ tiles: { p1: { v: 3 } } }); const S = wall(), root = draw(<PhotoWall S={S} list={[own, { id: "p2", name: "No Photo Shoe" }]} />), first = () => root.findAll((x) => x.type === "button")[0];
    expect(first().findByType("img").props.src).toMatch(/p1%2Fstudio-wall\.png\?alt=media&v=3$/); act(() => first().findByType("img").props.onError()); expect(first().findByType("img").props.src).toBe("own.jpg");
    expect(root.findAll((x) => x.props.className === "sw-noimg")[0].children).toEqual(["No Photo Shoe"]); act(() => first().props.onClick()); expect(S.setSelected).toHaveBeenCalledWith(own);
  });
  it("the viewer opens on the wall's tile there, and on the approved photo elsewhere", () => {
    __setWallManifestForTest({ tiles: { p1: {} } }); expect(viewList(wall(), own)).toEqual([expect.stringContaining("studio-wall.png"), "own.jpg", "side.jpg"]); expect(viewList(shop(), own)).toEqual(["own.jpg", "side.jpg"]);
  });
});

describe("the photo viewer", () => {
  const studio = "https://firebasestorage.googleapis.com/v0/b/x/o/products%2Fp1%2Fstudio-wall.png?alt=media", press = (root, l) => act(() => root.find((x) => x.type === "button" && x.props["aria-label"] === l).props.onClick());
  it("says Studio or Original when there is a studio photo, and only then", () => {
    const list = [studio, "own", "side"], root = draw(<Photos photos={list} original="own" onClose={() => {}} />); expect(title(root)).toBe("1 of 3 · Studio"); press(root, "Next"); expect(title(root)).toBe("2 of 3 · Original"); press(root, "Next"); expect(title(root)).toBe("3 of 3");
    act(() => r.update(<Photos photos={["own", "side"]} original="own" onClose={() => {}} />)); expect(title(root)).toBe("1 of 2");
  });
  it("a studio photo that does not load is left out and the one on screen stays; an own photo is never left out", () => {
    const list = [studio, "own", "side"], root = draw(<Photos photos={list} original="own" onClose={() => {}} />), big = () => root.findAll((x) => x.type === "div" && x.props.className === "nx-pv__one").map((x) => x.findByType("img"));
    act(() => big()[1].props.onError()); expect(big()).toHaveLength(3); press(root, "Next"); act(() => big()[0].props.onError()); expect(big().map((x) => x.props.src)).toEqual(["own", "side"]); expect(title(root)).toBe("1 of 2");
    const again = [studio, "own"]; act(() => r.update(<Photos photos={again} original="own" onClose={() => {}} />)); expect(big()).toHaveLength(2);
  });
  beforeEach(() => vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} }));
  const title = (root) => root.findByType("section").props.title;
  it("previous, next and the small photos, round the end", () => {
    const root = draw(<Photos photos={["a", "b", "c"]} onClose={() => {}} />); const press = (l) => act(() => root.find((x) => x.type === "button" && x.props["aria-label"] === l).props.onClick());
    expect(title(root)).toBe("1 of 3"); press("Previous"); expect(title(root)).toBe("3 of 3"); press("Next"); expect(title(root)).toBe("1 of 3"); press("Photo 2"); expect(title(root)).toBe("2 of 3"); expect(turnTo(5, 0)).toBe(0);
  });
  it("starts at the first photo of another product; one photo has no arrows; none draws nothing", () => {
    const root = draw(<Photos photos={["a", "b"]} onClose={() => {}} />); act(() => root.find((x) => x.type === "button" && x.props["aria-label"] === "Next").props.onClick());
    act(() => r.update(<Photos photos={["c", "d"]} onClose={() => {}} />)); expect(title(root)).toBe("1 of 2");
    act(() => r.update(<Photos photos={["e"]} onClose={() => {}} />)); expect(title(root)).toBe("Photo"); expect(root.findAllByType("button")).toHaveLength(0);
    act(() => r.update(<Photos photos={null} onClose={() => {}} />)); expect(root.findAllByType("section")).toHaveLength(0);
  });
  it("two studio photos that fail together are both left out, and the one on screen stays", () => {
    const list = [studio, studio.replace("p1", "p2"), "own", "side"], root = draw(<Photos photos={list} original="own" onClose={() => {}} />), big = () => root.findAll((x) => x.type === "div" && x.props.className === "nx-pv__one").map((x) => x.findByType("img"));
    press(root, "Photo 4"); const [one, two] = big(); act(() => { one.props.onError(); two.props.onError(); }); expect(big().map((x) => x.props.src)).toEqual(["own", "side"]); expect(title(root)).toBe("2 of 2");
  });
  it("a tap beside the photo closes, a tap on it does not", () => {
    const close = vi.fn(); const root = draw(<Photos photos={["a"]} onClose={close} />); const one = root.find((x) => x.type === "div" && x.props.className === "nx-pv__one"); const el = {};
    act(() => one.props.onClick({ target: {}, currentTarget: el })); expect(close).not.toHaveBeenCalled(); act(() => one.props.onClick({ target: el, currentTarget: el })); expect(close).toHaveBeenCalled();
  });
});
