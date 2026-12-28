import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
const held = vi.fn(async () => null);
vi.mock("../../offline/useMirroredPhotoSrc", () => ({ heldPhotoUrl: (...a) => held(...a) }));
import { CardPhoto } from "./CardPhoto.jsx";
import { cardPhotoSteps, _resetCardPhotoForTests } from "../../utils/cardPhoto";
import { _resetPhotoQueueForTests } from "../../utils/photoQueue";
import { cardPhotoTag } from "../../utils/cardPhotoPath";
import { setCardList, _resetCardListForTests } from "../../utils/cardList";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const mk = (tok) => ({ id: "p1", photoUrl: `${B}products%2Fp1%2Fphoto.jpg?alt=media&token=${tok}` });
const P = mk("a"), LIST = { v: 1, cards: { p1: cardPhotoTag(P.photoUrl) } }, STEPS = () => cardPhotoSteps(P);
const node = () => ({ dataset: {}, style: {}, loading: "eager", complete: false, naturalWidth: 0 });
let nodes;
const render = (el) => { let t; act(() => { t = TestRenderer.create(el, { createNodeMock: () => { const n = node(); nodes.push(n); return n; } }); }); return t; };
const img = (t) => t.root.findByType("img");
const fail = (t) => act(async () => { img(t).props.onError({ currentTarget: nodes.at(-1) }); });
const load = (t, n = nodes.at(-1)) => act(() => { img(t).props.onLoad({ currentTarget: n }); });
beforeEach(() => { _resetCardPhotoForTests(); _resetCardListForTests(); setCardList(LIST); nodes = []; held.mockReset(); held.mockResolvedValue(null); globalThis.URL.revokeObjectURL = vi.fn(); });

describe("<CardPhoto>", () => {
  it("draws the small file; it never starts with the full photo", () => {
    const [card] = STEPS();
    const i = img(render(<CardPhoto product={P} />));
    expect(i.props.src).toBe(card);
    expect(i.props.decoding).toBe("async"); expect(i.props.loading).toBe("lazy");
    expect(img(render(<CardPhoto product={P} priority />)).props).toMatchObject({ loading: "eager", fetchpriority: "high" });
  });
  it("a card that comes back while scrolling draws its photo in its first frame, with no fade", () => {
    const t = render(<CardPhoto product={P} fade />);
    expect(nodes.at(-1).dataset.ph).toBe("wait");
    load(t); act(() => { t.unmount(); });
    const again = render(<CardPhoto product={P} fade />);
    expect(img(again).props).toMatchObject({ loading: "eager", decoding: "sync" });
    expect(nodes.at(-1).dataset.ph).toBeUndefined();
  });
  it("missing: each address once, then the caller's fallback. Never a loop", async () => {
    const steps = STEPS(), seen = [];
    const t = render(<CardPhoto product={P} fallback={<b>none</b>} />);
    for (let k = 0; k < 10 && t.root.findAllByType("img").length; k++) { seen.push(img(t).props.src); await fail(t); }
    expect(seen).toEqual(steps);
    expect(t.toJSON()).toMatchObject({ type: "b" });
  });
  it("with no fallback the caller's onError is told once, with the <img>", async () => {
    const onError = vi.fn((e) => { e.currentTarget.style.display = "none"; });
    const t = render(<CardPhoto product={P} onError={onError} />);
    for (let k = 0; k < STEPS().length; k++) await fail(t);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(nodes.at(-1).style.display).toBe("none");
  });
  it("remembers a missing file for the next card, once another address has loaded", async () => {
    const [card, thumb] = STEPS();
    const t = render(<CardPhoto product={P} />);
    await fail(t);
    expect(img(render(<CardPhoto product={P} />)).props.src).toBe(card);   // nothing proved yet
    load(t);
    expect(img(render(<CardPhoto product={P} />)).props.src).toBe(thumb);
  });
  it("a dead line proves nothing: the next card starts at the small file again", async () => {
    const [card] = STEPS();
    const t = render(<CardPhoto product={P} fallback={<b />} />);
    for (let k = 0; k < 3; k++) await fail(t);
    expect(img(render(<CardPhoto product={P} />)).props.src).toBe(card);
  });
  it("a changed photo shows the new one, even after the old one had fallen back", async () => {
    const t = render(<CardPhoto product={P} />);
    await fail(t); await fail(t);
    act(() => { t.update(<CardPhoto product={mk("b")} />); });
    expect(img(t).props.src).toBe(cardPhotoSteps(mk("b"))[0]);
    expect(img(t).props.src).not.toContain("/cards/");                     // the listed copy is of the old photo
  });
  it("the list arriving late does not swap a photo on screen; the next card uses it", () => {
    _resetCardListForTests();
    const t = render(<CardPhoto product={P} />), first = img(t).props.src;
    expect(first).toContain("thumb_300");
    setCardList(LIST);
    act(() => { t.update(<CardPhoto product={{ ...P, name: "new name" }} />); });
    expect(img(t).props.src).toBe(first);
    expect(img(render(<CardPhoto product={P} />)).props.src).toMatch(/^\/cards\/p1\./);
  });
  it("offline: the thumbnail the device holds, asked for only after everything failed", async () => {
    held.mockResolvedValue("blob:held");
    const t = render(<CardPhoto product={P} fallback={<b />} />);
    await fail(t); await fail(t);
    expect(held).not.toHaveBeenCalled();
    await fail(t);
    expect(img(t).props.src).toBe("blob:held");
    act(() => { t.unmount(); });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:held");
  });
  it("a held thumbnail that cannot be drawn gives the caller's own answer, once, with no second look-up", async () => {
    held.mockResolvedValue("blob:broken");
    const onError = vi.fn(), a = render(<CardPhoto product={P} fallback={<b>none</b>} />);
    for (let k = 0; k < STEPS().length; k++) await fail(a);
    expect(img(a).props.src).toBe("blob:broken");
    await fail(a);
    expect(a.toJSON()).toMatchObject({ type: "b" });
    expect(held).toHaveBeenCalledTimes(1); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:broken");
    const b = render(<CardPhoto product={P} onError={onError} />);
    for (let k = 0; k < STEPS().length + 1; k++) await fail(b);
    expect(onError).toHaveBeenCalledTimes(1); expect(held).toHaveBeenCalledTimes(2);
  });
  it("a held thumbnail that comes back for an older photo is dropped", async () => {
    let answer; held.mockReturnValue(new Promise((r) => { answer = r; }));
    const t = render(<CardPhoto product={P} />);
    for (let k = 0; k < 3; k++) await fail(t);
    act(() => { t.update(<CardPhoto product={mk("b")} />); });
    await act(async () => { answer("blob:old"); });
    expect(img(t).props.src).toBe(cardPhotoSteps(mk("b"))[0]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:old");
  });
  it("placeholder first, fades from the network, no fade when it was already here", () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const t = render(<CardPhoto product={P} fade />);
    expect(nodes[0].dataset.ph).toBe("wait");
    clock.mockReturnValue(400); load(t);
    expect(nodes[0].dataset.ph).toBe("in");
    render(<CardPhoto product={P} fade />);           // back again: simply there
    expect(nodes[1].dataset.ph).toBeUndefined();
    const other = { ...mk("c") }, t3 = render(<CardPhoto product={other} fade />);   // from the phone's own cache
    clock.mockReturnValue(430); load(t3);
    expect(nodes[2].dataset.ph).toBeUndefined();
    clock.mockRestore();
  });
  describe("on a wall (queue)", () => {
    const q = (top) => ({ ...node(), getBoundingClientRect: () => ({ top, bottom: top + 100, width: 90, height: 100 }) });
    const at = (el, n) => { let t; act(() => { t = TestRenderer.create(el, { createNodeMock: () => { nodes.push(n); return n; } }); }); return t; };
    beforeEach(() => {
      vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
      vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {} }); vi.stubGlobal("window", { innerHeight: 800 });
      _resetPhotoQueueForTests();
    });
    afterEach(() => { _resetPhotoQueueForTests(); vi.unstubAllGlobals(); });
    it("the one on screen gets its address; the one below only when that one is in, or has failed", async () => {
      for (const end of [load, fail]) {
        _resetCardPhotoForTests(); _resetPhotoQueueForTests();
        const a = q(10), b = q(2000);
        at(<CardPhoto product={mk("z")} queue fade />, b); const t = at(<CardPhoto product={P} queue fade />, a);
        await Promise.resolve();
        expect(a.src).toBe(STEPS()[0]); expect(b.src).toBeUndefined(); expect(b.dataset.ph).toBe("wait");
        if (end === load) load(t, a); else for (let k = 0; k < 3; k++) await act(async () => { img(t).props.onError({ currentTarget: a }); });
        await Promise.resolve(); await Promise.resolve();
        expect(b.src).toBeTruthy();
      }
    });
    it("a product with no photo draws the fallback, queued or not", () => {
      for (const queue of [true, false]) for (const product of [{ id: "p9" }, null]) expect(at(<CardPhoto product={product} queue={queue} fallback="none" />, q(10)).toJSON()).toBe("none");
    });
    it("one already shown this session does not queue", () => {
      const n = q(5000); load(at(<CardPhoto product={P} queue />, n), n);
      expect(img(at(<CardPhoto product={P} queue />, q(5000))).props.src).toBe(STEPS()[0]);
    });
  });
  it("a photo loading does not draw the card again", () => {
    let draws = 0; const Probe = () => { draws++; return <CardPhoto product={P} />; };
    const t = render(<React.Profiler id="x" onRender={() => { draws += 100; }}><Probe /></React.Profiler>);
    const before = draws; load(t);
    expect(draws).toBe(before);
  });
});
