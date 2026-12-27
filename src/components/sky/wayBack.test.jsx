import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { fakeBrowser } from "../../testing/fakeBrowser.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let b, way, inner, top, stop, tree;
const load = async (hash = "", role = null) => {
  vi.resetModules();
  b = fakeBrowser(hash);
  if (role) b.localStorage.setItem("marathon_role", role);
  for (const k of ["window", "document", "localStorage"]) vi.stubGlobal(k, b[k]);
  way = await import("./wayBack.js"); inner = await import("./innerBack.js"); top = await import("./openAtTop.js");
  stop = way.startWay();
};
const at = () => { const { role, hash, panel } = way.here(); return role || hash || panel || "home"; };
const settle = () => act(async () => { await b.settle(); });
// The three ways: the round button, the browser's own step (iPhone edge swipe), Android's (web.canGoBack → web.goBack).
const WAYS = { "round button": () => way.back(), "edge swipe": () => b.window.history.back(), "Android back": () => b.window.history.go(-1) };
beforeEach(() => load());
afterEach(async () => { if (tree) await act(async () => tree.unmount()); tree = null; stop?.(); vi.unstubAllGlobals(); });

describe.each(Object.entries(WAYS))("Back returns where you came from: %s", (_name, goBack) => {
  it("Junid's case: Settings, scrolled to Manage, User Management, Back = Settings, at Manage", async () => {
    way.go({ role: null, panel: "account" }); b.scroll(640);
    way.go({ hash: "#admin/users" }); b.window.scrollTo(0, 0);
    expect(b.window.location.hash).toBe("#admin/users");
    goBack(); await settle();
    expect(way.here()).toMatchObject({ role: null, hash: "", panel: "account" });
    expect(b.window.scrollY).toBe(0);                      // the new screen decides when it is there…
    expect(top && way.backInPlace()).toBe(true);           // …and then it is put where it was, not at the top
    expect(b.window.scrollY).toBe(640);
  });

  it("the same screen from Admin goes back to Admin", async () => {
    way.go({ panel: "admin" }); way.go({ hash: "#admin/users" });
    goBack(); await settle(); expect(at()).toBe("admin");
    goBack(); await settle(); expect(at()).toBe("home");
  });

  it("any chain unwinds in the order it was walked, however odd", async () => {
    const walk = [{ role: "stock" }, { role: null, panel: "account" }, { hash: "#admin/cost" }, { role: null, panel: "account" }, { role: "engine_policy" }];
    const seen = ["home"]; for (const w of walk) { way.go(w); seen.push(at()); }
    for (const want of seen.slice(0, -1).reverse()) { goBack(); await settle(); expect(at()).toBe(want); }
  });

  it("an open sheet closes first; the screen and its place stay", async () => {
    way.go({ role: "assistant" }); b.scroll(300);
    const closed = vi.fn(); let open = true;
    const Sheet = () => { inner.useSheetBack(open ? () => { open = false; closed(); tree.update(<Sheet />); } : null); return null; };
    await act(async () => { tree = TestRenderer.create(<Sheet />); });
    await act(async () => { goBack(); await b.settle(); await b.settle(); });
    expect(closed).toHaveBeenCalledTimes(1); expect(at()).toBe("assistant"); expect(b.window.scrollY).toBe(300);
    goBack(); await settle(); expect(at()).toBe("home");
  });

  it("a sheet that is busy saving stays, and so does the screen", async () => {
    way.go({ hash: "#admin/users" }); way.go({ hash: "#admin/users/u1" });
    const close = vi.fn();
    const Sheet = () => { inner.useSheetBack(close, false); return null; };
    await act(async () => { tree = TestRenderer.create(<Sheet />); });
    for (let i = 0; i < 2; i += 1) { goBack(); await settle(); await settle(); }
    expect(close).not.toHaveBeenCalled(); expect(at()).toBe("#admin/users/u1"); expect(b.window.location.hash).toBe("#admin/users/u1");
  });

  it("a page inside a screen closes first, and the screen under it is where it was", async () => {
    way.go({ role: "health" }); b.scroll(420);
    let open = true;
    const Page = () => { inner.useInnerBack(open ? () => { open = false; } : null, "Health"); return null; };
    await act(async () => { tree = TestRenderer.create(<Page />); }); b.window.scrollTo(0, 0);
    await act(async () => { goBack(); await b.settle(); await b.settle(); });
    expect(open).toBe(false); expect(at()).toBe("health"); expect(way.backInPlace()).toBe(true); expect(b.window.scrollY).toBe(420);
  });
});

describe("what a screen keeps", () => {
  let set;
  const Screen = () => { const [q, setQ] = way.useKept("Screen.q", ""); set = setQ; return <i>{q}</i>; };
  const mount = async () => { if (tree) await act(async () => tree.unmount()); await act(async () => { tree = TestRenderer.create(<Screen />); }); return tree.toJSON().children; };
  it("coming back: what was typed is there. Opened fresh: it is not", async () => {
    way.go({ role: "source" }); await mount(); await act(async () => set("air max"));
    way.go({ role: null, panel: "account" });
    way.back(); await settle(); expect(await mount()).toEqual(["air max"]);
    way.go({ role: null }); way.go({ role: "source" }); expect(await mount()).toBe(null);
  });
  it("it is handed out once: a tab opened afresh on the same screen starts empty", async () => {
    way.go({ role: "source" }); await mount(); await act(async () => set("air max"));
    way.go({ role: "stock" }); way.back(); await settle(); await mount();
    expect(await mount()).toBe(null);
  });
  it("a long list's page is kept: opening the screen does not start the list again, a new search does", async () => {
    let type, more;
    const List = () => { const [q, setQ] = way.useKept("L.q", ""), [n, setN] = way.useKept("L.n", 20); way.useOnChange(() => { setN(20); }, [q]); type = setQ; more = setN; return <i>{n}</i>; };
    const show = async () => { if (tree) await act(async () => tree.unmount()); await act(async () => { tree = TestRenderer.create(<List />); }); return tree.toJSON().children[0]; };
    way.go({ role: "source" }); await show(); await act(async () => more(60));
    way.go({ role: "stock" }); way.back(); await settle(); expect(await show()).toBe("60");
    await act(async () => type("air")); expect(tree.toJSON().children[0]).toBe("20");
  });
  it("nothing typed is written to the address or the history", async () => {
    way.go({ role: "source" }); await mount(); await act(async () => set("0821234567"));
    way.go({ role: "stock" });
    expect(JSON.stringify(b.window.history.state)).not.toContain("082"); expect(b.where().urls.join()).not.toContain("082");
  });
  it("signed out: the next person finds nothing of it", async () => {
    way.go({ role: "source" }); await mount(); await act(async () => set("air max")); way.go({ role: "stock" });
    stop(); stop = way.startWay();
    b.window.history.go(-3); await settle(); expect(await mount()).toBe(null);
  });
});

describe("opened fresh, opened by a link, reloaded", () => {
  it("a list that is still arriving is followed down to the place", async () => {
    vi.useFakeTimers();
    try {
      way.go({ role: "source" }); b.scroll(3000); way.go({ role: "stock" }); b.window.scrollTo(0, 0); b.page.tall = 900;
      way.back(); await vi.advanceTimersByTimeAsync(20); expect(b.window.scrollY).toBeLessThanOrEqual(100);
      b.page.tall = 5000; await vi.advanceTimersByTimeAsync(200); expect(b.window.scrollY).toBe(3000);
      b.window.dispatchEvent({ type: "touchstart" }); b.scroll(10); await vi.advanceTimersByTimeAsync(500); expect(b.window.scrollY).toBe(10);
    } finally { vi.useRealTimers(); }
  });
  // A list of rows of 100 px under a header of 200: what is drawn is worked out from where the page stands.
  const rows = (keys) => { const el = (k, i) => ({ getAttribute: (n) => (n === "data-stable-key" ? k : null), getBoundingClientRect: () => ({ top: 200 + i * 100 - b.window.scrollY, bottom: 300 + i * 100 - b.window.scrollY, width: 300 }) });
    b.document.querySelectorAll = (q) => (q.includes("stable-key") ? keys.map(el) : []);
    b.document.querySelector = (q) => { const i = keys.findIndex((k) => q.includes(`"${k}"`)); return i < 0 ? null : el(keys[i], i); }; };
  const list = Array.from({ length: 40 }, (_, i) => `r${i}`);
  it.each([
    ["three new ones on top", ["n1", "n2", "n3", ...list], 2300],
    ["nothing changed", list, 2000],
    ["the first row on view went to the top", ["r18", ...list.filter((k) => k !== "r18")], 2000],
    ["none of the rows is there any more", ["x1", "x2"], 2000],
  ])("coming back to a list: the same rows on view, not the same pixel (%s)", async (_n, now, want) => {
    vi.useFakeTimers();
    try {
      rows(list); way.go({ role: "source" }); b.scroll(2000); way.go({ role: "stock" }); b.window.scrollTo(0, 0);
      way.back(); await vi.advanceTimersByTimeAsync(20); rows(now);
      await vi.advanceTimersByTimeAsync(600); expect(b.window.scrollY).toBe(want);
    } finally { vi.useRealTimers(); }
  });
  it("while the rows above still get their height: right in the very next picture, not a tenth of a second later", async () => {
    vi.useFakeTimers(); const next = []; vi.stubGlobal("requestAnimationFrame", (f) => { next.push(f); return 0; });
    try {
      rows(list); way.go({ role: "source" }); b.scroll(2000); way.go({ role: "stock" }); b.window.scrollTo(0, 0);
      way.back(); await vi.advanceTimersByTimeAsync(20);
      next.splice(0).forEach((f) => f()); expect(b.window.scrollY).toBe(2000);
      rows(["n1", ...list]); next.splice(0).forEach((f) => f()); expect(b.window.scrollY).toBe(2100);
      b.window.dispatchEvent({ type: "touchstart" }); next.splice(0).forEach((f) => f()); expect(next).toEqual([]);   // his finger: it ends
    } finally { vi.useRealTimers(); }
  });
  it("the same in a list that scrolls in a pane of its own (Order wall)", async () => {
    vi.useFakeTimers();
    try {
      const pane = (keys, y) => { const p = { tagName: "DIV", className: "ap-scroll", scrollTop: y, clientHeight: 600, closest: () => null, getBoundingClientRect: () => ({ top: 150, bottom: 800, width: 400 }) };
        const el = (k, i) => ({ getAttribute: (n) => (n === "data-place-key" ? k : null), getBoundingClientRect: () => ({ top: 150 + i * 100 - p.scrollTop, bottom: 250 + i * 100 - p.scrollTop, width: 200 }) });
        p.querySelectorAll = () => keys.map(el); p.querySelector = (q) => { const i = keys.findIndex((k) => q.includes(`"${k}"`)); return i < 0 ? null : el(keys[i], i); };
        b.document.querySelectorAll = (q) => (q === "#root *" || q === "#root DIV" ? [p] : []); return p; };
      pane(list, 1500); way.go({ role: "stock" });
      way.back(); await vi.advanceTimersByTimeAsync(20); const now = pane(["n1", "n2", ...list], 0);
      await vi.advanceTimersByTimeAsync(600); expect(now.scrollTop).toBe(1700);
    } finally { vi.useRealTimers(); }
  });
  it("a screen that finds its own place (New Arrivals): nobody else moves it, and it is not put at the top", async () => {
    vi.useFakeTimers();
    try {
      way.go({ role: "source" }); b.scroll(2000); way.go({ role: "stock" }); b.window.scrollTo(0, 0);
      way.back(); await vi.advanceTimersByTimeAsync(20); way.placeMyself(); b.scroll(2813);
      expect(way.backInPlace()).toBe(true); await vi.advanceTimersByTimeAsync(600); expect(b.window.scrollY).toBe(2813);
    } finally { vi.useRealTimers(); }
  });
  it.each(Object.entries(WAYS))("straight on a screen: the parent, then its parent (%s)", async (_n, goBack) => {
    stop(); await load("#admin/users/u1");
    expect(at()).toBe("#admin/users/u1");
    for (const want of ["#admin/users", "admin", "home"]) { goBack(); await settle(); expect(at()).toBe(want); }
  });
  it("a reload on a screen: the parent too, and Home is the end of it", async () => {
    way.go({ panel: "account" }); way.go({ hash: "#admin/users" });
    stop(); stop = way.startWay();                          // the same history, nothing in memory
    b.window.history.back(); await settle(); expect(at()).toBe("admin");
    b.window.history.back(); await settle(); expect(at()).toBe("home");
    b.window.history.back(); await settle(); await settle(); expect(at()).toBe("home"); expect(b.where().at).toBe(0);
  });
  it("a link to an address is a step like any other", async () => {
    way.go({ role: "admin" }); b.scroll(50); b.window.location.hash = "#house-styles"; await settle();
    expect(at()).toBe("admin"); expect(way.here().hash).toBe("#house-styles");
    way.back(); await settle(); expect(way.here()).toMatchObject({ role: "admin", hash: "" });
  });
  it("two quick taps on the button are one step", async () => {
    way.go({ role: "stock" }); way.go({ role: "health" });
    way.back(); way.back(); await settle(); expect(at()).toBe("stock");
  });
  it("a screen that may not be opened is taken out: Back does not land on it", async () => {
    way.go({ panel: "admin" }); way.go({ role: "social" }); way.go({ role: null }, { replace: true });
    way.back(); await settle(); expect(at()).toBe("admin");
  });
  it("the remembered screen is not for this account: it goes, the address it was opened with stays", async () => {
    stop(); await load("#bf-sale-list", "stock"); expect(way.here()).toMatchObject({ role: "stock", hash: "#bf-sale-list" });
    way.dropRole(); expect(way.here()).toMatchObject({ role: null, hash: "#bf-sale-list" }); expect(b.window.location.hash).toBe("#bf-sale-list");
    way.back(); await settle(); expect(way.here().role).toBe(null); expect(way.here().hash).toBe("");   // Back does not find the screen again
  });
  it("a delete that ends after the person went back does not go back once more", async () => {
    way.go({ panel: "admin" }); way.go({ hash: "#admin/users" }); way.go({ hash: "#admin/users/u1" });
    const from = way.here().id; way.back(); await settle(); expect(at()).toBe("#admin/users");
    way.leaveIfStillOn(from); await settle(); expect(at()).toBe("#admin/users");
    way.go({ hash: "#admin/users/u2" }); way.leaveIfStillOn(way.here().id); await settle(); expect(at()).toBe("#admin/users");
  });
  it("the typed name in Device codes, the staff search in Order alerts and the opened post in Social come back", async () => {
    const { readFileSync } = await import("node:fs"), read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
    expect(read("../../push/PushAssignmentsCard.jsx")).toContain('useKept("PushAssignmentsCard.search", "")');
    for (const k of ["name", "kind", "maker", "section"]) expect(read("../../device/DeviceCodesCard.jsx")).toContain(`useKept("DeviceCodesCard.${k}"`);
    for (const k of ["open", "caption", "time"]) expect(read("../social/SocialView.jsx")).toContain("useKept(`Post.${post.id}."+k+"`");
  });
});
