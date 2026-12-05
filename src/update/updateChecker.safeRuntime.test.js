// The safe-moment reload driven through the REAL checker runtime (S25-FASTSAVE):
// a fake page (window/document), a fake clock and a fake version.json.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

function fakePage() {
  const listeners = { window: {}, document: {} };
  const on = (bag) => (type, fn) => { (bag[type] ||= []).push(fn); };
  const doc = { visibilityState: "visible", addEventListener: on(listeners.document) };
  const win = { addEventListener: on(listeners.window), setInterval, location: { hash: "" } };
  const fire = (bag, type, ev = {}) => { for (const fn of listeners[bag][type] || []) fn(ev); };
  return { doc, win, fire };
}

let page, mod, reload;
beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-05T12:00:00+02:00") });   // Saturday trading
  vi.resetModules();
  page = fakePage();
  vi.stubGlobal("__BUILD_VERSION__", "old.1");
  vi.stubGlobal("window", page.win);
  vi.stubGlobal("document", page.doc);
  const store = new Map();
  vi.stubGlobal("sessionStorage", { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ version: "new.2", builtAt: new Date().toISOString() }) })));
  mod = await import("./updateChecker.js");
  reload = vi.spyOn(mod.reloadIo, "reload").mockImplementation(() => {});
  mod._resetEditedForTests();
  mod.startUpdateChecker();
  await vi.advanceTimersByTimeAsync(10);        // the first check answers: a new build is out
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the app takes the new build by itself at a safe moment", () => {
  it("an open phone nobody is touching reloads within two minutes — no tap", async () => {
    expect(mod.isUpdateAvailable()).toBe(true);
    await vi.advanceTimersByTimeAsync(mod.SAFE_IDLE_MS + mod.SAFE_TICK_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("someone tapping every minute is never reloaded", async () => {
    for (let i = 0; i < 6; i++) { await vi.advanceTimersByTimeAsync(60_000); page.fire("window", "pointerdown"); }
    expect(reload).not.toHaveBeenCalled();
  });

  it("a half-typed field on screen holds it, however long", async () => {
    const field = { tagName: "INPUT", type: "text", value: "Nike tech fleece", isConnected: true };
    page.fire("document", "input", { target: field });
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    field.value = "";                             // saved: the form cleared
    await vi.advanceTimersByTimeAsync(mod.SAFE_TICK_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a busy screen (Add Product form, a photo uploading) holds it", async () => {
    mod.setUpdateBusy("add-product-form", true);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(reload).not.toHaveBeenCalled();
    mod.setUpdateBusy("add-product-form", false);
    await vi.advanceTimersByTimeAsync(mod.SAFE_TICK_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("a phone put away reloads while hidden, so nobody sees it", async () => {
    page.fire("window", "pointerdown");
    page.doc.visibilityState = "hidden"; page.fire("document", "visibilitychange");
    await vi.advanceTimersByTimeAsync(mod.SAFE_HIDDEN_MS + mod.SAFE_TICK_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("someone coming back to the app is not reloaded while they read (the idle clock restarts)", async () => {
    mod.setUpdateBusy("x", true);                 // nothing can happen while away…
    page.doc.visibilityState = "hidden"; page.fire("document", "visibilitychange");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    mod.setUpdateBusy("x", false);
    page.doc.visibilityState = "visible";
    // …a timer resumed before the visibilitychange event: still no reload.
    await vi.advanceTimersByTimeAsync(mod.SAFE_TICK_MS);
    expect(reload).not.toHaveBeenCalled();
    page.fire("document", "visibilitychange");
    await vi.advanceTimersByTimeAsync(mod.SAFE_IDLE_MS - mod.SAFE_TICK_MS - 1000);
    expect(reload).not.toHaveBeenCalled();
  });

  it("a return whose visibilitychange never fires still restarts the idle clock, then reloads when quiet", async () => {
    page.doc.visibilityState = "hidden"; page.fire("document", "visibilitychange");
    mod.setUpdateBusy("x", true);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    mod.setUpdateBusy("x", false);
    page.doc.visibilityState = "visible";            // no event
    await vi.advanceTimersByTimeAsync(mod.SAFE_TICK_MS * 2);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(mod.SAFE_IDLE_MS + mod.SAFE_TICK_MS);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("one automatic try per build: a CDN still serving the old bundle cannot loop it", async () => {
    await vi.advanceTimersByTimeAsync(mod.SAFE_IDLE_MS + mod.SAFE_TICK_MS);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
