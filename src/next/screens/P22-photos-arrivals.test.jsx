// P22-photos: New Arrivals in the new app. The real lifted engine over a fake api (every call a spy, no server,
// no paid generation); the write switch is mocked so a test chooses which jobs have passed.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const S = vi.hoisted(() => ({ passed: new Set(), old: [], pops: 0 }));
vi.mock("../writes", () => ({ writeSwitch: () => (job) => S.passed.has(job), MADE_UP: false }));
vi.mock("../nav", async (real) => { const nav = { tab: "products", stacks: { products: [] }, scrollers: new Map(), push() {}, pop: () => { S.pops += 1; } }; return { ...(await real()), useNav: () => nav, useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }; });
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
// The toast layer is a portal on the page; here it is drawn in place.
vi.mock("../kit", async (orig) => ({ ...(await orig()), ToastView: ({ t }) => (t ? <div data-toast="">{t.text}{t.action && <button type="button" data-act="toast-action" onClick={t.action.onClick}>{t.action.text}</button>}</div> : null) }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp: (k, h) => S.old.push([k, h]) }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: (t, o = {}) => ({ props: { inputMode: o.inputMode }, focus() {}, blur() {}, node: null }) }));
vi.mock("../../components/newArrivals/newArrivalsApi", () => ({ newArrivalsApi: {} }));
// The stage sheet (an old drawing) is not opened in these tests: Generate is asked with a fixed answer.
vi.mock("../../components/shared/StageAsk", () => ({ useStageAsk: () => ({ ask: async () => ({ look: null, pipeline: { stages: [{ stage: "gemini", enabled: true }] } }), sheet: null }) }));

const { NewArrivals, gatedApi } = await import("./P22-photos-arrivals.jsx");

const NOW = Date.UTC(2026, 11, 20, 8, 0);
const ITEM = (over = {}) => ({
  pid: "pa1", status: "ready", enqueuedAt: NOW, statusAt: NOW, uploadedAt: NOW, name: "Test Runner Grey",
  generatedUrl: "https://example.test/gen.jpg", originalUrl: "https://example.test/orig.jpg", sourceUrl: "https://example.test/orig.jpg",
  product: { name: "Test Runner Grey", stockPrice: 550, retailPrice: 650, sizes: ["6", "7"], category: "Clothing" }, ...over,
});
function fakeApi(items = [ITEM()]) {
  const calls = [];
  const spy = (name, answer) => vi.fn(async (...a) => { calls.push([name, ...a]); return typeof answer === "function" ? answer(...a) : answer; });
  return {
    calls,
    list: spy("list", () => ({ items, total: items.length, nextCursor: null, tabCounts: { new: items.length }, groupCounts: { sneakers: items.length, clothing: 0 }, stats: null, pause: { generation: false, posting: false }, canPause: true })),
    approve: spy("approve", (pids) => ({ approved: pids })),
    skip: spy("skip", (pids) => ({ skippedPids: pids })),
    restore: spy("restore", (pids) => ({ restored: pids })),
    savePrices: spy("savePrices", { ok: true, count: 1 }),
    pause: spy("pause", (which, paused) => ({ pause: { generation: which === "generation" ? paused : false, posting: false } })),
    postAll: spy("postAll", { dryRun: true, photos: 0, posts: [] }),
    generate: spy("generate", { ok: true }),
    select: spy("select", { ok: true }), love: spy("love", { ok: true }), method: spy("method", { ok: true }), reject: spy("reject", { ok: true }),
    useCurrent: spy("useCurrent", { approved: [] }), unapprove: spy("unapprove", { ok: true }), how: spy("how", { none: true }),
  };
}

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, toggleAttribute() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {}, click() {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) }) });
let r = null;
async function draw(el) { await act(async () => { r = create(el, mock()); }); await settle(); return r; }
const settle = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((ok) => setTimeout(ok, 0)); }); };
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const byAct = (a) => r.root.findAll((x) => typeof x.type === "string" && x.props["data-act"] === a);
const press = async (inst) => { await act(async () => { await inst.props.onClick(); }); await settle(); };

beforeEach(() => { S.passed = new Set(); S.old = []; S.pops = 0; vi.stubGlobal("confirm", () => true); });
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; vi.unstubAllGlobals(); });

describe("New Arrivals: off on the preview", () => {
  it("with opening not passed, nothing is asked of the server: it offers today's screen", async () => {
    const api = fakeApi();
    await draw(<NewArrivals api={api} storage={null} />);
    expect(api.calls).toEqual([]);
    expect(text()).toContain("Not tested yet");
    const open = r.root.findAll((x) => x.type === "button" && flat(x.children).includes("Open in the Current App"))[0];
    await act(async () => { open.props.onClick(); });
    expect(S.old).toEqual([["products.arrivals", "#new-arrivals"]]);
  });

  it("opened, with no write passed: every writing button is off, says Not tested yet, and a tap writes nothing", async () => {
    S.passed = new Set(["arrivals.open"]);
    const api = fakeApi();
    await draw(<NewArrivals api={api} storage={null} />);
    expect(api.calls.map((c) => c[0])).toEqual(["list"]);
    expect(text()).toContain("Test Runner Grey");
    for (const a of ["generate", "approve", "skip", "save-prices", "method"]) {
      const b = byAct(a)[0];
      expect(b, a).toBeTruthy();
      expect(b.props.disabled, a).toBe(true);
      await press(b);
    }
    expect(text()).toContain("Not tested yet");
    expect(api.calls.map((c) => c[0])).toEqual(["list"]);
    // …and the api handed to the engine refuses a write too, even if something called it.
    await expect(gatedApi(api).approve(["pa1"])).rejects.toThrow("Not tested yet");
    expect(api.approve).not.toHaveBeenCalled();
  });
});

describe("New Arrivals: with a job passed it makes today's call", () => {
  it("Approve approves exactly the photo on the card; Skip then Undo restores", async () => {
    S.passed = new Set(["arrivals.open", "arrivals.approve", "arrivals.skip", "arrivals.undo"]);
    const api = fakeApi([ITEM(), ITEM({ pid: "pa2", name: "Test Court White", product: { name: "Test Court White", stockPrice: 400, retailPrice: 500, sizes: ["8"] } })]);
    await draw(<NewArrivals api={api} storage={null} />);
    await press(byAct("approve")[0]);
    expect(api.approve.mock.calls[0][0]).toEqual(["pa1"]);
    expect(text()).toContain("Approved ✓");
    await press(byAct("skip")[1]);
    expect(api.skip.mock.calls[0][0]).toEqual(["pa2"]);
    await press(byAct("undo-one")[0]);
    expect(api.restore.mock.calls[0][0]).toEqual(["pa2"]);
  });

  it("the heart on an earlier photo only (un)loves it: the tap never reaches its row, so no newArrivalsHow", async () => {
    S.passed = new Set(["arrivals.open", "arrivals.love"]);
    const gens = { "qa-gen-1a": { url: "https://example.test/a.jpg", at: NOW - 2000, code: "A1", loved: true }, "qa-gen-1b": { url: "https://example.test/b.jpg", at: NOW - 1000, code: "B1" } };
    const api = fakeApi([ITEM({ generations: gens, currentGenId: "qa-gen-1b", generatedUrl: "https://example.test/b.jpg" })]);
    await draw(<NewArrivals api={api} storage={null} />);
    const heart = byAct("love").find((x) => x.props["aria-pressed"] === true);
    expect(heart).toBeTruthy();
    // As a browser would: the click goes from the heart up through every element with an onClick, unless one stops it.
    let stopped = false;
    const e = { stopPropagation: () => { stopped = true; }, preventDefault() {} };
    await act(async () => {
      for (let n = heart; n && !stopped; n = n.parent) if (typeof n.type === "string" && n.props.onClick) await n.props.onClick(e);
    });
    await settle();
    expect(stopped).toBe(true);
    expect(api.love).toHaveBeenCalledTimes(1);
    expect(api.love.mock.calls[0]).toContain("qa-gen-1a");
    expect(api.how).not.toHaveBeenCalled();
  });

  it("prices: only the field changed is sent", async () => {
    S.passed = new Set(["arrivals.open", "arrivals.prices"]);
    const api = fakeApi();
    await draw(<NewArrivals api={api} storage={null} />);
    const stock = r.root.findAll((x) => x.type === "input" && x.props["data-testid"] === "stock-price")[0];
    await act(async () => { stock.props.onChange({ target: { value: "600", selectionStart: 3 }, nativeEvent: {} }); });
    await press(byAct("save-prices")[0]);
    expect(api.savePrices.mock.calls[0].slice(0, 3)).toEqual(["pa1", ITEM().product, { stockPrice: "600" }]);
  });

  it("generate only with its job passed: then the photo studio is called for this item", async () => {
    S.passed = new Set(["arrivals.open"]);
    const api = fakeApi([ITEM({ status: "new", generatedUrl: undefined })]);
    await draw(<NewArrivals api={api} storage={null} />);
    await press(byAct("generate")[0]);
    expect(api.generate).not.toHaveBeenCalled();
    await act(async () => { r.unmount(); }); r = null;
    S.passed.add("arrivals.generate");
    await draw(<NewArrivals api={api} storage={null} />);
    await press(byAct("generate")[0]);
    expect(api.generate).toHaveBeenCalledTimes(1);
    expect(api.generate.mock.calls[0][0]).toBe("pa1");
  });
});
