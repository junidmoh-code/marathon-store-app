import { describe, it, expect, beforeEach, vi } from "vitest";
import { cardFileName, cardPhotoTag } from "./cardPhotoPath.js";
import { listedCardUrl, loadCardList, setCardList, _resetCardListForTests } from "./cardList.js";

const photo = (tok) => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2Fp1%2Fphoto.jpg?alt=media&token=${tok}`;
const LIST = { v: 1, cards: { p1: cardPhotoTag(photo("abc")) } };
const answer = (json) => vi.fn(async () => ({ ok: true, json: async () => json }));
beforeEach(_resetCardListForTests);

describe("the small copies served with the preview", () => {
  it("the name is pinned: the files made carry these exact names", () => {
    expect(cardFileName("p1", photo("abc"))).toBe("p1.115e7ca.webp");
    expect(cardFileName("p1", photo("abd"))).toBe("p1.zrg6vf.webp");
    expect(cardFileName("../p1", photo("abc"))).toBeNull();
    expect(cardFileName("p1", "data:image/png;base64,AA")).toBeNull();
  });
  it("only a listed file is ever named, and only for the photo it was made from", () => {
    expect(listedCardUrl("p1", photo("abc"))).toBeNull();            // no list yet
    setCardList(LIST);
    expect(listedCardUrl("p1", photo("abc"))).toBe("/cards/p1.115e7ca.webp");
    expect(listedCardUrl("p1", photo("new"))).toBeNull();            // the photo changed
    expect(listedCardUrl("p2", photo("abc"))).toBeNull();
    expect(listedCardUrl("constructor", photo("abc"))).toBeNull();
  });
  it("is asked for once, however many ask", async () => {
    const get = answer(LIST);
    await Promise.all([loadCardList(get), loadCardList(get)]); await loadCardList(get);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe("/cards/index.json");
    expect(listedCardUrl("p1", photo("abc"))).toBeTruthy();
  });
  it.each([
    ["offline", vi.fn(async () => { throw new TypeError("Load failed"); })],
    ["the app's own page instead of the list", vi.fn(async () => ({ ok: true, json: async () => JSON.parse("<!doctype html>") }))],
    ["a 404", vi.fn(async () => ({ ok: false }))],
    ["another shape", answer({ v: 2, cards: { p1: "x" } })],
    ["null", answer(null)],
  ])("no list (%s): nothing is thrown and nothing is named", async (_n, get) => {
    await loadCardList(get);
    expect(listedCardUrl("p1", photo("abc"))).toBeNull();
  });
  it("the phone apps' build: its own packed list, the photos from the preview's full address", async () => {
    vi.stubEnv("VITE_CARDS_BASE", "https://preview.example/"); vi.resetModules();
    const m = await import("./cardList.js");
    const get = answer(LIST);
    await m.loadCardList(get);
    expect(get.mock.calls[0][0]).toBe("/cards/index.json");
    expect(m.listedCardUrl("p1", photo("abc"))).toBe("https://preview.example/cards/p1.115e7ca.webp");
    vi.unstubAllEnvs(); vi.resetModules();
  });
});
