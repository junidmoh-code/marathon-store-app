// The opened photo (Junid, 10 Dec 2026): Next / swipe between products, Approve and Regenerate there, the
// generate queue in the cloud, a new photo shown at once, and no button left dead by another's slow request.
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import BlackFridayScreen, { viewerApproveKind, STEP_ARM_MS, clampZoom, zoomAbout } from "./BlackFridayScreen";
import { STAGE_GEMINI, STAGE_IRONING, STAGE_GHOST, enabledStages } from "../../../functions/lib/photo-stages.mjs";
const on = (item) => enabledStages(item.pipeline).map((x) => x.stage);

const gal = (pid, gen = null) => [{ id: "app", url: `https://x/${pid}.jpg`, label: "App photo" }, ...(gen ? [{ id: gen, url: `https://x/${pid}-${gen}.jpg`, label: "AI" }] : [])];
const row = (pid, qty, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty, sizes: "M", kind: "headwear", big: qty >= 30, na: false, photo: `https://x/${pid}.jpg`, shown: `https://x/${pid}.jpg`,
  use: "current", sig: "current", genId: null, generations: 0, generating: false, tab: "review", gallery: gal(pid), ...over });
const made = (pid, gen, qty, over = {}) => row(pid, qty, { use: "generated", sig: gen, genId: gen, aiGenId: gen, generations: 1, shown: `https://x/${pid}-${gen}.jpg`, generatedUrl: `https://x/${pid}-${gen}.jpg`, gallery: gal(pid, gen), ...over });
const view = () => ({ section: "main", review: [made("a", "g1", 45), row("b", 31), row("c", 20)], approved: [], totals: { review: 3 }, rejected: [], styles: {}, plan: [], meta: {} });

function fakeApi(over = {}) {
  const state = { queued: [], review: [] };
  return {
    state,
    list: vi.fn(async () => view()),
    approve: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45, { tab: "approved" }) })),
    reject: vi.fn(async (pid) => ({ ok: true, pid, rejected: true, row: null })),
    use: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45, { tab: "approved" }) })),
    generate: vi.fn(),
    stages: { status: vi.fn(async () => ({ modes: { trial: true, live: false } })) },
    genQueue: vi.fn(async (items) => { state.queued.push(...items.map((i) => i.pid)); return { ok: true, queued: items.map((i) => i.pid) }; }),
    genStatus: vi.fn(async () => ({ queued: [...state.queued], review: [...state.review] })),
    ...over,
  };
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const find = (r, id) => r.root.findAll((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string");
const byId = (r, id) => { const f = find(r, id); if (!f.length) throw new Error(`no ${id}`); return f[0]; };
const has = (r, id) => find(r, id).length > 0;
const tap = async (r, id) => { await act(async () => { byId(r, id).props.onClick({ stopPropagation() {} }); }); await flush(); };
const text = (n) => (typeof n === "string" ? n : (n.children || []).map(text).join(""));
const pause = () => act(async () => { await new Promise((r) => setTimeout(r, STEP_ARM_MS + 50)); });
const imgs = (r) => byId(r, "viewer-strip").findAll((n) => n.type === "img").map((n) => n.props.src);
const swipe = async (r, dx, dy = 0) => { await act(async () => { const s = byId(r, "viewer-strip"); s.props.onTouchStart({ touches: [{ clientX: 200, clientY: 300 }] }); s.props.onTouchEnd({ changedTouches: [{ clientX: 200 + dx, clientY: 300 + dy }] }); }); await flush(); };
beforeEach(() => { try { globalThis.localStorage && globalThis.localStorage.clear(); globalThis.sessionStorage && globalThis.sessionStorage.clear(); } catch { /* none */ } });
async function mount(api) { let r; await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} />); }); await flush(); return r; }

describe("the opened photo", () => {
  it("side by side when there is a generated photo; the original alone when there is none", async () => {
    const r = await mount(fakeApi());
    await tap(r, "thumb-a");
    expect(imgs(r)).toEqual(["https://x/a.jpg", "https://x/a-g1.jpg"]);
    await tap(r, "viewer-next-product");
    expect(imgs(r)).toEqual(["https://x/b.jpg"]);
    expect(has(r, "viewer-approve")).toBe(true);
  });

  it("Next and swipe walk the products; nothing in the photo area scrolls or drags", async () => {
    const r = await mount(fakeApi());
    await tap(r, "thumb-a");
    expect(text(byId(r, "viewer-sub"))).toContain("1 of 3");
    await swipe(r, -120);
    expect(text(byId(r, "viewer-sub"))).toContain("2 of 3");
    await swipe(r, 120);
    expect(text(byId(r, "viewer-sub"))).toContain("1 of 3");
    await swipe(r, -20);
    await swipe(r, -60, 200);
    expect(text(byId(r, "viewer-sub"))).toContain("1 of 3");
    expect(byId(r, "viewer-strip").props.style).toMatchObject({ touchAction: "none", overflow: "hidden" });
  });

  it("Approve approves the photo on screen and moves on; a product with only the original can be approved", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await tap(r, "thumb-a");
    await tap(r, "viewer-approve");
    expect(api.approve).toHaveBeenCalledWith("a", "main", "g1");
    expect(text(byId(r, "viewer-sub"))).toContain("2 of 3");
    // The second half of a double tap lands on the next product: ignored.
    await tap(r, "viewer-approve");
    await tap(r, "viewer-regenerate");
    expect(api.approve).toHaveBeenCalledTimes(1);
    expect(api.genQueue).not.toHaveBeenCalled();
    await pause();
    await tap(r, "viewer-approve");
    expect(api.approve).toHaveBeenCalledWith("b", "main", "current");
  });

  it("Regenerate asks the mode, then one Generate tap queues it and he is on the next product", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await tap(r, "thumb-a");
    await tap(r, "viewer-regenerate");
    expect(api.genQueue).not.toHaveBeenCalled();
    for (const s of [STAGE_IRONING, STAGE_GHOST, STAGE_GEMINI]) expect(has(r, `stage-tile-${s}`)).toBe(true);
    await tap(r, "stage-go");
    const [item] = api.genQueue.mock.calls[0][0];
    expect(item).toMatchObject({ pid: "a", section: "main", na: false, style: "marathon" });
    expect(on(item)).toEqual([STAGE_GEMINI]);
    expect(api.generate).not.toHaveBeenCalled();
    expect(text(byId(r, "viewer-sub"))).toContain("2 of 3");
    expect(text(byId(r, "queue-count"))).toContain("1 being made");
  });

  it.each([["Ironing", STAGE_IRONING], ["Ghost", STAGE_GHOST]])("%s picked on the sheet is what the cloud queue is sent, from the row and from the opened photo", async (_n, stage) => {
    for (const from of ["row", "viewer"]) {
      const api = fakeApi();
      const r = await mount(api);
      if (from === "viewer") { await tap(r, "thumb-b"); await tap(r, "viewer-regenerate"); } else await tap(r, "generate-b");
      await tap(r, `stage-tile-${stage}`);
      await tap(r, "stage-go");
      expect(on(api.genQueue.mock.calls[0][0][0])).toEqual([stage, STAGE_GEMINI]);
    }
  });

  it("Cancel on the sheet queues nothing and stays on the product", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await tap(r, "thumb-a");
    await tap(r, "viewer-regenerate");
    await tap(r, "stage-cancel");
    expect(api.genQueue).not.toHaveBeenCalled();
    expect(text(byId(r, "viewer-sub"))).toContain("1 of 3");
    await tap(r, "viewer-close");
    await tap(r, "generate-b");
    await tap(r, "stage-go");
    expect(byId(r, "generate-b").props.disabled).toBe(true);
  });

  it("a finished photo comes back in the review list and replaces the old one at once", async () => {
    const api = fakeApi();
    api.state.review = [{ pid: "a", at: 5, startId: "g2", row: made("a", "g2", 45, { generations: 2, gallery: [...gal("a", "g1"), { id: "g2", url: "https://x/a-g2.jpg", label: "AI" }], aiGenId: "g2" }) }];
    const r = await mount(api);
    const thumbOf = () => byId(r, "thumb-a").findAll((n) => n.type === "img")[0].props.src;
    expect(thumbOf()).toBe("https://x/a-g2.jpg");
    expect(text(byId(r, "review-new"))).toBe("Review new photos (1)");
    await tap(r, "review-new");
    expect(imgs(r)).toEqual(["https://x/a.jpg", "https://x/a-g2.jpg"]);
    await tap(r, "viewer-approve");
    expect(api.approve).toHaveBeenCalledWith("a", "main", "g2");
    expect(has(r, "viewer")).toBe(false);
    expect(has(r, "review-new")).toBe(false);
  });

  it("a slow Approve greys only its own product's buttons, and they come back with no answer", async () => {
    vi.useFakeTimers();
    try {
      const api = fakeApi({ approve: vi.fn(() => new Promise(() => {})) });
      let r;
      await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} />); });
      await act(async () => { await vi.advanceTimersByTimeAsync(5); });
      await act(async () => { byId(r, "approve-a").props.onClick(); });
      expect(byId(r, "approve-a").props.disabled).toBe(true);
      expect(byId(r, "approve-b").props.disabled).toBe(false);
      expect(byId(r, "reject-c").props.disabled).toBe(false);
      await act(async () => { await vi.advanceTimersByTimeAsync(21_000); });
      expect(byId(r, "approve-a").props.disabled).toBe(false);
      await act(async () => { r.unmount(); });
    } finally { vi.useRealTimers(); }
  });

  it("what Approve does with each photo", () => {
    const a = made("a", "g1", 45);
    expect(viewerApproveKind(a, a.gallery[1])).toBe("shown");
    expect(viewerApproveKind(a, a.gallery[0])).toBe("app");
    expect(viewerApproveKind({ ...a, noPrice: true }, a.gallery[1])).toBe(null);
    expect(viewerApproveKind({ ...a, tab: "approved" }, a.gallery[0])).toBe(null);
    expect(viewerApproveKind({ ...a, tab: "approved" }, a.gallery[0], { review: true })).toBe("app");
  });
});

describe("zoom in the opened photo", () => {
  const T = (x, y) => ({ clientX: x, clientY: y });
  const touch = async (r, kind, touches, changed) => { await act(async () => { byId(r, "zoom-box").props[kind]({ touches, changedTouches: changed || touches }); }); };
  const k = (r) => Number(byId(r, "zoom-pic").props["data-k"]);

  it("a photo shows on its own, full screen; X closes back to the same product and photo", async () => {
    const r = await mount(fakeApi());
    await tap(r, "thumb-a");
    expect(has(r, "zoom")).toBe(false);
    await tap(r, "viewer-tap-0");
    expect(has(r, "zoom")).toBe(true);
    await tap(r, "zoom-close");
    expect(has(r, "zoom")).toBe(false);
    expect(text(byId(r, "viewer-sub"))).toContain("1 of 3");
    await swipe(r, -120);
    expect(text(byId(r, "viewer-sub"))).toContain("2 of 3");
  });

  it("with Original | Generated, each side opens on its own photo", async () => {
    const r = await mount(fakeApi());
    await tap(r, "thumb-a");
    await tap(r, "viewer-tap-1");
    expect(byId(r, "zoom").findAll((n) => n.type === "img")[0].props.src).toContain("a-g1");
    await tap(r, "zoom-close");
    await tap(r, "viewer-tap-0");
    expect(byId(r, "zoom").findAll((n) => n.type === "img")[0].props.src).toBe("https://x/a.jpg");
    expect(has(r, "viewer-approve")).toBe(true);
  });

  it("on its own: double-tap zooms in and out; a pinch goes up to 4x and no further", async () => {
    const r = await mount(fakeApi());
    await tap(r, "thumb-a"); await tap(r, "viewer-tap-0");
    for (let n = 0; n < 2; n++) { await touch(r, "onTouchStart", [T(100, 100)]); await touch(r, "onTouchEnd", [], [T(100, 100)]); }
    expect(k(r)).toBe(2.5);
    for (let n = 0; n < 2; n++) { await touch(r, "onTouchStart", [T(100, 100)]); await touch(r, "onTouchEnd", [], [T(100, 100)]); }
    expect(k(r)).toBe(1);
    await touch(r, "onTouchStart", [T(100, 100), T(200, 100)]);
    await touch(r, "onTouchMove", [T(0, 100), T(300, 100)]);
    expect(k(r)).toBe(3);
    await touch(r, "onTouchMove", [T(-500, 100), T(900, 100)]);
    expect(k(r)).toBe(4);
  });

  it("the maths: pan stays inside the picture, one finger does not pan at 1x", () => {
    expect(clampZoom({ k: 9, x: 999, y: -2000 }, 400, 800)).toEqual({ k: 4, x: 600, y: -1200 });
    expect(clampZoom({ k: 1, x: 50, y: 50 }, 400, 800)).toEqual({ k: 1, x: 0, y: 0 });
    expect(zoomAbout({ k: 1, x: 0, y: 0 }, 2, 100, 0, 400, 800)).toEqual({ k: 2, x: -100, y: 0 });
  });
});
