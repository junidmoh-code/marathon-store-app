// The opened photos are downloaded ahead and kept on the phone (Junid, 10 Dec 2026).
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { createPhotoStore, viewable } from "./photoStore";
import BlackFridayScreen, { viewPhotos, generatedPhotos } from "./BlackFridayScreen";

const U = (n) => `https://firebasestorage.googleapis.com/v0/b/x/o/products%2F${n}%2Fa.jpg?alt=media`;
function fakeCaches() {
  const m = new Map();
  const c = { match: async (k) => m.get(k) || undefined, put: async (k, v) => { m.set(k, v); }, keys: async () => [...m.keys()], delete: async (k) => m.delete(k) };
  return { map: m, open: async () => c };
}
const make = (over = {}) => {
  const caches = over.caches || fakeCaches();
  const resolve = vi.fn(async (u) => `copy:${u}`);
  const fetch = over.fetch || vi.fn(async () => ({ ok: true, blob: async () => "bytes" }));
  let n = 0;
  return { caches, resolve, fetch, store: createPhotoStore({ caches, resolve, fetch, makeUrl: () => `blob:${++n}`, dropUrl: () => {}, ...over }) };
};
const settle = async (s) => { for (let i = 0; i < 200 && !s.idle(); i++) await new Promise((r) => setTimeout(r, 1)); };

describe("photo store", () => {
  it("only product photos in the app's storage", () => {
    expect(viewable(U(1))).toBe(true);
    expect(viewable("https://example.com/o/products%2Fa.jpg")).toBe(false);
  });
  it("downloads each photo once, ever: a second card, a second open, reads the phone", async () => {
    const a = make();
    a.store.want([U(1), U(2)]);
    a.store.want([U(1), U(2)]);
    await settle(a.store);
    expect(a.fetch).toHaveBeenCalledTimes(2);
    expect(await a.store.get(U(1))).toMatch(/^blob:/);
    const again = make({ caches: a.caches });
    expect(await again.store.get(U(2))).toMatch(/^blob:/);
    again.store.want([U(1)]);
    await settle(again.store);
    expect(again.fetch).not.toHaveBeenCalled();
    expect(again.resolve).not.toHaveBeenCalled();
  });
  it("the photo he is on and the next ones go before the rest; never more than three at once", async () => {
    const order = [], release = [];
    const a = make({ fetch: vi.fn((u) => new Promise((ok) => { order.push(u); release.push(() => ok({ ok: true, blob: async () => "b" })); })) });
    a.store.want([U(1), U(2), U(3), U(4)]);
    a.store.want([U(9), U(8)], { urgent: true });
    await new Promise((r) => setTimeout(r, 5));
    expect(order).toEqual([`copy:${U(1)}`, `copy:${U(2)}`, `copy:${U(9)}`]);
    release.shift()();
    release.shift()();
    await new Promise((r) => setTimeout(r, 5));
    expect(order[3]).toBe(`copy:${U(8)}`);
  });
  it("a download that fails is tried again a few times, then left; the card is told to use the photo itself", async () => {
    const a = make({ fetch: vi.fn(async () => ({ ok: false, status: 500 })) });
    await expect(a.store.get(U(1))).rejects.toThrow();
    await settle(a.store);
    expect(a.fetch).toHaveBeenCalledTimes(3);
  });
  it("more photos than it keeps: asking again never downloads any of them again", async () => {
    const a = make();
    const many = Array.from({ length: 900 }, (_, i) => U(i));
    a.store.want(many);
    for (let i = 0; i < 100 && !a.store.idle(); i++) await settle(a.store);
    const n = a.fetch.mock.calls.length;
    expect(n).toBe(600);
    a.store.want(many);
    await settle(a.store);
    expect(a.fetch).toHaveBeenCalledTimes(n);
  }, 20_000);
  it("a server that is not answering: a few calls, then none for ten minutes", async () => {
    let t = 1000;
    const a = make({ fetch: vi.fn(async () => { throw new TypeError("Failed to fetch"); }), now: () => t });
    a.store.want(Array.from({ length: 100 }, (_, i) => U(i)));
    await new Promise((r) => setTimeout(r, 50));
    const n = a.fetch.mock.calls.length;
    expect(n).toBeLessThan(10);
    a.store.want([U(500), U(501)], { urgent: true });
    await expect(a.store.get(U(502))).rejects.toThrow("unavailable");
    expect(a.fetch).toHaveBeenCalledTimes(n);
    expect(a.store.ok()).toBe(false);
    t += 11 * 60_000;
    expect(a.store.ok()).toBe(true);
  });
  it("a photo that keeps failing is not tried again by swiping to it", async () => {
    const a = make({ fetch: vi.fn(async () => ({ ok: false, status: 404 })) });
    await expect(a.store.get(U(1))).rejects.toThrow();
    await settle(a.store);
    a.store.want([U(1)], { urgent: true });
    await expect(a.store.get(U(1))).rejects.toThrow("unavailable");
    expect(a.fetch).toHaveBeenCalledTimes(3);
  });
  it("offline: says so at once instead of waiting", async () => {
    const a = make({ online: () => false });
    await expect(a.store.get(U(1))).rejects.toThrow("offline");
    expect(a.fetch).not.toHaveBeenCalled();
  });
});

describe("the card asks ahead", () => {
  const row = (pid, over = {}) => ({ pid, name: pid, price: 1, qty: 40, big: true, tab: "review", kind: "headwear", photo: U(pid), shown: U(pid), use: "current", sig: "current", gallery: [{ id: "app", url: U(pid), label: "App photo" }], ...over });
  const made = (pid) => row(pid, { use: "generated", sig: "g1", shown: U(`${pid}g`), generatedUrl: U(`${pid}g`), aiGenId: "g1", gallery: [{ id: "app", url: U(pid), label: "App photo" }, { id: "g1", url: U(`${pid}g`), label: "AI" }] });
  beforeEach(() => { try { globalThis.localStorage && globalThis.localStorage.clear(); } catch { /* none */ } });

  it("which photos: generated ones with their originals", () => {
    expect(viewPhotos(made("a"))).toEqual([U("ag"), U("a")]);
    expect(viewPhotos(row("b"))).toEqual([U("b")]);
    expect(generatedPhotos([made("a"), row("b")])).toEqual([U("ag"), U("a")]);
  });

  it("on opening the card every generated photo is asked for; on opening one, it and the next go first; the copy is what shows", async () => {
    const photos = { want: vi.fn(), peek: () => null, get: vi.fn(async (u) => `blob:${u}`) };
    const api = { photos, thumb: (u) => `small:${u}`, list: vi.fn(async () => ({ review: [made("a"), row("b"), made("c")], approved: [], rejected: [], totals: {}, plan: [], meta: {} })) };
    let r;
    await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} />); });
    await act(async () => { await new Promise((x) => setTimeout(x, 0)); });
    expect(photos.want).toHaveBeenCalledWith([U("ag"), U("a"), U("cg"), U("c")]);
    const thumb = r.root.find((n) => n.type === "button" && n.props["data-testid"] === "thumb-a");
    await act(async () => { thumb.props.onClick({ stopPropagation() {} }); });
    await act(async () => { await new Promise((x) => setTimeout(x, 0)); });
    expect(photos.want).toHaveBeenCalledWith([U("ag"), U("a"), U("b"), U("cg"), U("c")], { urgent: true });
    const strip = r.root.find((n) => n.type === "div" && n.props["data-testid"] === "viewer-strip");
    expect(strip.findAll((n) => n.type === "img").map((n) => n.props.src)).toEqual([`blob:${U("a")}`, `blob:${U("ag")}`]);
    await act(async () => { r.unmount(); });
  });
});
