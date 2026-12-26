import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { lazyScreen, retryingLoader, preloadLazyScreens, lineTooWeakToPreload, isFetchFailure } from "./lazyScreen.jsx";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const Hello = ({ who }) => <div>hello {who}</div>;
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const text = (r) => JSON.stringify(r.toJSON());

describe("retryingLoader", () => {
  it("tries again on a weak signal, and loads once however many callers ask", async () => {
    let n = 0;
    const loader = vi.fn(async () => { n += 1; if (n < 3) throw new Error("Failed to fetch dynamically imported module"); return { default: Hello }; });
    const load = retryingLoader(loader, [1, 1], async () => {});
    const [a, b] = await Promise.all([load(), load()]);
    expect(a).toBe(b);
    expect(loader).toHaveBeenCalledTimes(3);
    await load();
    expect(loader).toHaveBeenCalledTimes(3);            // the module is kept
  });

  it("a load that failed outright is not remembered: the next call starts afresh", async () => {
    let ok = false;
    const loader = vi.fn(async () => { if (!ok) throw new Error("offline"); return { default: Hello }; });
    const load = retryingLoader(loader, [1], async () => {});
    await expect(load()).rejects.toThrow("offline");
    ok = true;
    await expect(load()).resolves.toEqual({ default: Hello });
  });
});

describe("lazyScreen", () => {
  it("renders the screen with its props once it has loaded, showing Loading… in its own space meanwhile", async () => {
    let release;
    const Screen = lazyScreen(() => new Promise((r) => { release = () => r({ default: Hello }); }), "Hello");
    let r;
    await act(async () => { r = TestRenderer.create(<div><p>around</p><Screen who="Sam" /></div>); });
    expect(text(r)).toContain("around");                // the page around it is never blanked
    expect(text(r)).toContain("Loading…");
    await act(async () => { release(); });
    await settle();
    expect(text(r)).toContain('"hello ","Sam"');
    expect(text(r)).not.toContain("Loading…");
  });

  it("a screen that cannot be fetched says so, keeps the page around it, and Try again loads it", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let ok = false;
    const Screen = lazyScreen(async () => { if (!ok) throw new Error("Failed to fetch dynamically imported module"); return { default: Hello }; }, "Gone");
    vi.useFakeTimers();
    let r;
    await act(async () => { r = TestRenderer.create(<div><p>around</p><Screen who="Pat" /></div>); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });   // the three tries and their waits
    vi.useRealTimers();
    await settle();
    expect(text(r)).toContain("This screen could not be loaded.");
    expect(text(r)).toContain("around");
    ok = true;
    const again = r.root.findAllByType("button").find((b) => b.children.includes("Try again"));
    await act(async () => { again.props.onClick(); });
    await settle();
    expect(text(r)).toContain('"hello ","Pat"');
    quiet.mockRestore(); warn.mockRestore();
  });

  it("the background preload fetches every lazy screen, so opening one later needs no network", async () => {
    const loader = vi.fn(async () => ({ default: Hello }));
    const Screen = lazyScreen(loader, "Pre");
    await preloadLazyScreens();
    expect(loader).toHaveBeenCalledTimes(1);
    let r;
    await act(async () => { r = TestRenderer.create(<Screen who="Lee" />); });
    await settle();
    expect(text(r)).toContain('"hello ","Lee"');
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("one screen failing to preload does not stop the rest", async () => {
    const bad = vi.fn(async () => { throw new Error("offline"); });
    const good = vi.fn(async () => ({ default: Hello }));
    lazyScreen(bad, "Bad"); lazyScreen(good, "Good");
    vi.useFakeTimers();
    const p = preloadLazyScreens();
    await vi.advanceTimersByTimeAsync(60000);
    await p;
    vi.useRealTimers();
    expect(good).toHaveBeenCalled();
  });

  it("a screen that LOADED and then crashed is not called a loading failure: the error goes on up", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => { throw new Error("bug inside the screen"); };
    const Screen = lazyScreen(async () => ({ default: Boom }), "Boom");
    class Outer extends React.Component {
      constructor(p) { super(p); this.state = { err: null }; }
      static getDerivedStateFromError(err) { return { err }; }
      render() { return this.state.err ? <p>outer caught: {this.state.err.message}</p> : this.props.children; }
    }
    let r;
    await act(async () => { r = TestRenderer.create(<Outer><Screen /></Outer>); });
    await settle();
    expect(text(r)).toContain("bug inside the screen");
    expect(text(r)).not.toContain("could not be loaded");
    quiet.mockRestore();
  });

  it("the background fetch stays off Data Saver and 2G", () => {
    expect(lineTooWeakToPreload({ connection: { saveData: true, effectiveType: "4g" } })).toBe(true);
    expect(lineTooWeakToPreload({ connection: { effectiveType: "2g" } })).toBe(true);
    expect(lineTooWeakToPreload({ connection: { effectiveType: "slow-2g" } })).toBe(true);
    expect(lineTooWeakToPreload({ connection: { effectiveType: "3g" } })).toBe(false);
    expect(lineTooWeakToPreload({})).toBe(false);          // iPhones do not say: fetch
  });

  it("a screen whose file ARRIVED and then threw while starting up is a crash too, not a weak line", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const Screen = lazyScreen(async () => { throw new ReferenceError("x is not defined"); }, "BadInit");
    class Outer extends React.Component {
      constructor(p) { super(p); this.state = { err: null }; }
      static getDerivedStateFromError(err) { return { err }; }
      render() { return this.state.err ? <p>outer caught: {this.state.err.message}</p> : this.props.children; }
    }
    vi.useFakeTimers();
    let r;
    await act(async () => { r = TestRenderer.create(<Outer><Screen /></Outer>); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    vi.useRealTimers();
    await settle();
    expect(text(r)).toContain("x is not defined");
    expect(text(r)).not.toContain("could not be loaded");
    expect(isFetchFailure(new TypeError("Failed to fetch dynamically imported module: https://x/a.js"), {})).toBe(true);
    expect(isFetchFailure(new TypeError("Importing a module script failed."), {})).toBe(true);
    expect(isFetchFailure(new Error("anything"), { onLine: false })).toBe(true);
    expect(isFetchFailure(new ReferenceError("x is not defined"), { onLine: true })).toBe(false);
    quiet.mockRestore();
  });
});

// Last in the file: these leave loaders behind that never load, and the preload tests above fetch everything there is.
describe("a file that a release removed", () => {
  // After a release an old file is gone and hosting answers with the app's page. Every way a browser tells it, and the
  // way Vite hides it (nothing comes back, no error at all), must end at Try again and never at the crash screen.
  it.each([
    ["Safari", "'text/html' is not a valid JavaScript MIME type."], ["Safari", "Importing a module script failed."],
    ["Chrome", "Failed to fetch dynamically imported module: https://x/assets/a.js"], ["Firefox", "error loading dynamically imported module: https://x/assets/a.js"],
    ["Chrome", 'Failed to load module script: Expected a JavaScript module script but the server responded with a MIME type of "text/html".'],
    ["Vite, its error event taken by the self-healer", null],
  ])("a file that a release removed says Try again, not a crash: %s %s", async (_who, message) => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {}), warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Screen = lazyScreen(async () => { if (message) throw new TypeError(message); return undefined; }, "Removed");
    vi.useFakeTimers();
    let r;
    await act(async () => { r = TestRenderer.create(<Screen />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    vi.useRealTimers();
    await settle();
    expect(text(r)).toContain("This screen could not be loaded.");
    expect(text(r)).toContain("Try again");
    quiet.mockRestore(); warn.mockRestore();
  });
});
