import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { FIRST_KEY, FIRST_MAX, noteFirstScreen, warmFirstScreen, _resetFirstScreenForTests } from "./firstScreen.js";
import { cardPhotoSteps, wasShown, _resetCardPhotoForTests } from "./cardPhoto.js";

const B = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
const mk = (n, tok = "a", at = 5) => ({ id: `p${n}`, photoUrl: `${B}products%2Fp${n}%2Fphoto.jpg?alt=media&token=${tok}`, photoUpdatedAt: at });
const thumb = (n) => cardPhotoSteps(mk(n))[0];
let store, made;
const make = () => { const im = {}; made.push(im); return im; };
beforeEach(() => {
  vi.useFakeTimers(); _resetCardPhotoForTests(); _resetFirstScreenForTests(); store = {}; made = [];
  vi.stubGlobal("localStorage", { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the wall's first photos, asked for early", () => {
  it("remembers the last few small addresses, saved once for the lot; never a full photo", () => {
    const set = vi.spyOn(localStorage, "setItem");
    for (let i = 0; i < FIRST_MAX + 2; i++) noteFirstScreen(thumb(i));
    noteFirstScreen(mk(1).photoUrl); noteFirstScreen("https://x/a.webp"); noteFirstScreen(null);
    vi.runAllTimers();
    expect(set).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store[FIRST_KEY])).toEqual(Array.from({ length: FIRST_MAX }, (_, i) => thumb(i + 2)));
  });
  it("asks for them, and a card then finds its photo already here", () => {
    store[FIRST_KEY] = JSON.stringify([thumb(1)]);
    warmFirstScreen(make);
    expect(made[0].src).toBe(thumb(1));
    expect(wasShown(thumb(1))).toBe(false);          // not before it has loaded
    made[0].onload();
    expect(wasShown(cardPhotoSteps(mk(1))[0])).toBe(true);
  });
  it("a photo changed since: the card asks for the new one, the hint is not used", () => {
    store[FIRST_KEY] = JSON.stringify([thumb(1)]);
    warmFirstScreen(make); made[0].onload();
    expect(wasShown(cardPhotoSteps(mk(1, "new", 9))[0])).toBe(false);
  });
  it("junk in the store asks for nothing and throws nothing", () => {
    for (const v of ["{", "null", "7", JSON.stringify([5, null, "https://evil/x.webp", "/cards/../x.webp", mk(1).photoUrl])]) { store[FIRST_KEY] = v; warmFirstScreen(make); }
    vi.stubGlobal("localStorage", { getItem() { throw new Error("refused"); } }); warmFirstScreen(make);
    expect(made).toHaveLength(0);
  });
});
