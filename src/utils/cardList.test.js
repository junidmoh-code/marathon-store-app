import { describe, it, expect, beforeEach, vi } from "vitest";
import { cardFileName, cardPhotoTag, packCardList, readCardList, tagHint } from "./cardPhotoPath.js";
import { cardPhotoSteps } from "./cardPhoto.js";
import { listedCardUrl, loadCardList, readKeptList, setCardList, _resetCardListForTests } from "./cardList.js";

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
  // Every place that writes over products/{id}/photo.jpg adds a new &v= to the address it saves (App.jsx's re-shoot,
  // photoReplacementBrowser.js), because Storage may keep the token. That alone must already mean another card.
  it("a photo re-shot in place, same token: the old card is not used", () => {
    setCardList(LIST);
    expect(listedCardUrl("p1", `${photo("abc")}&v=1798250000000`)).toBeNull();
    setCardList({ v: 1, cards: { p1: cardPhotoTag(`${photo("abc")}&v=1798250000000`) } });
    expect(listedCardUrl("p1", `${photo("abc")}&v=1798250000001`)).toBeNull();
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
  it("the packed form names the same files, for the same photos only", () => {
    const cards = { p1: cardPhotoTag(photo("abc")), p1777895620932: "1m7152s", p1777895620931: "7", p1794495453768: "s63jcr" };
    const packed = JSON.parse(JSON.stringify(packCardList(cards)));
    expect(readCardList(packed)).toEqual(Object.fromEntries(Object.entries(cards).map(([k, t]) => [k, tagHint(t)])));
    setCardList(packed);
    expect(listedCardUrl("p1", photo("abc"))).toBe("/cards/p1.115e7ca.webp");      // the whole tag is in the name
    expect(listedCardUrl("p1", photo("new"))).toBeNull();
    expect(listedCardUrl("p2", photo("abc"))).toBeNull();
    for (const bad of [{ ...packed, tags: "x" }, { ...packed, ids: 5 }, { v: 3 }]) { setCardList(bad); expect(listedCardUrl("p1", photo("abc"))).toBeNull(); }
  });
  // As many names as the preview has (7,468), made up the same way: p + a time in ms, and a real tag.
  const pic = (id, tok = "t") => `https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/products%2F${id}%2Fphoto.jpg?alt=media&token=${tok}`;
  const ids = Array.from({ length: 7468 }, (_, i) => `p${1777895620932 + i * 2214013 + ((i * 7919) % 1000)}`);
  const all = Object.fromEntries(ids.map((id) => [id, cardPhotoTag(pic(id))]));
  it("every one of 7,468 names comes back, from the short form and from the old one", () => {
    const short = JSON.stringify(packCardList(all));
    expect(short.length).toBeLessThan(JSON.stringify({ v: 1, cards: all }).length / 2);
    for (const form of [JSON.parse(short), { v: 1, cards: all }]) {
      setCardList(form);
      expect(ids.filter((id) => listedCardUrl(id, pic(id)) !== `/cards/${cardFileName(id, pic(id))}`)).toEqual([]);
    }
  });
  it("a missing, cut-off or half list: the card uses thumb_300, then the full photo", async () => {
    const short = JSON.stringify(packCardList(all)), half = packCardList(Object.fromEntries(Object.entries(all).slice(0, 3734)));
    const product = (id) => ({ id, photoUrl: pic(id) }), last = product(ids.at(-1));
    const bodies = { missing: null, "cut off on the way": short.slice(0, short.length / 2), "names without their tags": JSON.stringify({ ...packCardList(all), tags: packCardList(all).tags.slice(0, 5000) }), "half the names": JSON.stringify(half) };
    for (const [name, body] of Object.entries(bodies)) {
      _resetCardListForTests();
      await loadCardList(vi.fn(async () => ({ ok: body !== null, json: async () => JSON.parse(body) })));
      const steps = cardPhotoSteps(last);
      expect(steps, name).toHaveLength(2);
      expect(steps[0], name).toContain("thumb_300.webp"); expect(steps[1], name).toBe(last.photoUrl);
    }
    expect(cardPhotoSteps(product(ids[0]))[0]).toBe(`/cards/${cardFileName(ids[0], pic(ids[0]))}`);   // half a list still serves its half
  });
  it("the kept list is used without the network, and never replaces a newer one", async () => {
    const kept = answer(LIST);
    await readKeptList(kept);
    expect(kept.mock.calls[0][1].cache).toBe("only-if-cached");
    expect(listedCardUrl("p1", photo("abc"))).toBeTruthy();
    _resetCardListForTests();
    await loadCardList(answer(LIST)); await readKeptList(answer({ v: 1, cards: {} }));
    expect(listedCardUrl("p1", photo("abc"))).toBeTruthy();
    _resetCardListForTests();
    await readKeptList(vi.fn(async () => { throw new TypeError("not kept"); }));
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
