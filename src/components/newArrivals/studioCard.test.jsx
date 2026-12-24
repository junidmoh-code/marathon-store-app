// The photo studio card: Generate is live on the card, and every other tap
// changes the screen AT ONCE — the write runs behind it, and a failed write
// puts the card back and says why. No tap reloads the list.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import NewArrivalsScreen from "./NewArrivalsScreen";
import { _setBarGuardMsForTests } from "../shared/StableRow";
import * as view from "./newArrivalsView";
import { REJECT_CHIPS } from "./newArrivalsView";
import { AMBER, RED } from "../stock/ui";
import { streamCallable, sseSplit } from "./studioStream";
_setBarGuardMsForTests(0);   // the bar's 700 ms tap guard is tested in shared/useStableList.test.jsx
// Every Generate asks Marathon or Concrete first (src/components/shared/LookAsk.jsx).
// The stage sheet at the tap (Junid, 2 Dec 2026): the house style inside its Gemini row, then Generate.
const pickLook = async (tree, look = "marathon") => {
  if (look !== "marathon") await act(async () => { tree.root.findByProps({ "data-testid": `stage-style-${look}` }).props.onClick(); });
  await act(async () => { tree.root.findByProps({ "data-testid": "stage-go" }).props.onClick(); });
};

const P = (i) => `p17899999${String(i).padStart(5, "0")}`;
const GEN = (id, at, over = {}) => ({ url: `https://x/${id}.jpg`, path: `p/${id}.jpg`, at, code: `G-00${at}`, costZar: 2.5, method: "full", ...over });
const bare = (i, over = {}) => ({
  pid: P(i), status: "new", enqueuedAt: i, name: `Item ${i}`, originalUrl: `https://x/o${i}.jpg`,
  product: { name: `Item ${i}`, stockPrice: 300, retailPrice: 400, sizes: ["7", "8"] }, ...over,
});
const withPhoto = (i, over = {}) => bare(i, {
  status: "ready", currentGen: "g2", generatedUrl: "https://x/g2.jpg",
  generations: { g1: GEN("g1", 1), g2: GEN("g2", 2) }, ...over,
});

// A promise the test settles by hand: the write is "still running" until then.
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

const fakeApi = (items, over = {}) => ({
  list: vi.fn(async (tab) => ({ tab, items: tab === "new" ? items : [], total: items.length, tabCounts: { new: items.length, done: 5 }, groupCounts: { sneakers: items.length, clothing: 4 }, defaultMethod: "full" })),
  approve: vi.fn(async (pids) => ({ approved: pids, skipped: [] })),
  skip: vi.fn(async (pids) => ({ skippedPids: pids, skipped: [] })),
  restore: vi.fn(async (pids) => ({ restored: pids, skipped: [] })),
  select: vi.fn(async () => ({ ok: true })),
  love: vi.fn(async () => ({ ok: true })),
  method: vi.fn(async () => ({ ok: true })),
  reject: vi.fn(async () => ({ ok: true })),
  how: vi.fn(async () => ({ none: true })),
  savePrices: vi.fn(async () => ({ ok: true, count: 1 })),
  generate: vi.fn(async (pid) => ({ ok: true, pid, seconds: 42, costZar: 2.75, item: {} })),
  ...over,
});
const render = async (api, tab = "new") => {
  let tree;
  await act(async () => { tree = TestRenderer.create(<NewArrivalsScreen api={api} onExit={() => {}} initialTab={tab} storage={null} />); });
  return tree;
};
const text = (tree) => {
  const walk = (n) => (n == null || n === false ? "" : Array.isArray(n) ? n.map(walk).join("") : typeof n === "object" ? walk(n.children) : String(n));
  return walk(tree.toJSON());
};
const label = (n) => [].concat(n.props.children).filter((c) => typeof c === "string" || typeof c === "number").join("");
// A card acted on stays in its place, greyed, until the list is left or refreshed (Junid, 6 Dec 2026): `card` /
// `cards` are the LIVE cards (the ones that can be tapped); `greyed` the ones kept in place with their label.
const inGrey = (n) => { for (let p = n.parent; p; p = p.parent) if (p.props && p.props["data-stable-done"]) return true; return false; };
const card = (tree, pid) => tree.root.findAll((n) => n.props && n.props["data-pid"] === pid && typeof n.type === "string" && !inGrey(n))[0];
const cards = (tree) => tree.root.findAll((n) => n.props && n.props["data-pid"] && typeof n.type === "string" && !inGrey(n)).map((n) => n.props["data-pid"]);
const greyed = (tree) => tree.root.findAll((n) => n.props && n.props["data-stable-done"] && typeof n.type === "string")
  .map((n) => `${n.props["data-stable-key"]}:${label(n.findAll((x) => x.props && x.props["data-testid"] === "stable-row-label")[0])}`);
const shownOrder = (tree) => tree.root.findAll((n) => n.props && n.props["data-stable-key"] !== undefined && typeof n.type === "string").map((n) => n.props["data-stable-key"]);
const btn = (node, l) => node.findAll((n) => n.type === "button").find((b) => label(b) === l);
const byId = (node, id) => node.findAll((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string");
const tap = async (b) => { await act(async () => { b.props.onClick(); }); };
const settle = async (fn) => { await act(async () => { fn(); await Promise.resolve(); await Promise.resolve(); }); };
// A refusal the server actually gave (an HttpsError) — as against an answer that never came.
const refusal = (message, code = "functions/failed-precondition") => Object.assign(new Error(message), { code });
const lastToast = (tree) => { const t = byId(tree.root, "toast"); return t.length ? label(t[t.length - 1]) : null; };
const tabLabels = (tree) => tree.root.findAll((n) => n.props && n.props.role === "tab").map((n) => [].concat(n.props.children).join(""));

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the card: clean, one screen", () => {
  it("tabs New, Approved and Done; the switcher pill reads 'Sneakers · N'; original beside the current photo; no bulk bar", async () => {
    const tree = await render(fakeApi([withPhoto(1), bare(2)]));
    expect(tabLabels(tree)).toEqual(["New 2", "Approved", "Done 5"]);
    expect(label(byId(tree.root, "group-name")[0])).toBe("Sneakers · 2");
    const c = card(tree, P(1));
    expect(c.findAll((n) => n.type === "img").map((i) => i.props.src).slice(0, 2)).toEqual(["https://x/o1.jpg", "https://x/g2.jpg"]);
    expect(text(tree)).not.toMatch(/Approve all|Select all|Generate selected/);
    expect(tree.root.findAll((n) => n.type === "input" && n.props.type === "checkbox")).toHaveLength(0);
    // Generate / Regenerate, Approve, Skip — in that order.
    expect(byId(c, "actions")[0].findAll((n) => n.type === "button").map(label)).toEqual(["Regenerate", "Approve", "Skip"]);
    expect(byId(card(tree, P(2)), "actions")[0].findAll((n) => n.type === "button").map(label)).toEqual(["Generate", "Skip"]);
  });

  it("no checker text and nothing red or yellow — even when the data still carries a verdict, a rejection or a failed attempt", async () => {
    const tree = await render(fakeApi([
      withPhoto(1, { status: "rejected", verdict: { pass: false, failed: ["framing"], label: "✗ framing off" }, rejection: { code: "checker", reason: "background ≠ plate" }, framingFlag: true }),
      bare(2, { lastAttempt: { failed: true, reason: "the photo service is busy — tap Generate again" }, product: { name: "x" } }),
    ]));
    const t = text(tree);
    expect(t).not.toMatch(/checker|framing off|background ≠ plate|verdict|Rejected/i);
    const colours = tree.root.findAll((n) => typeof n.type === "string" && n.props.style).flatMap((n) => [n.props.style.color, n.props.style.borderColor]);
    expect(colours).not.toContain(AMBER);
    expect(colours).not.toContain(RED);
    // A failed attempt is still said, in plain grey words.
    expect(t).toContain("Last photo failed: the photo service is busy — tap Generate again");
  });

  it("Approve is shown on every item with a photo; with no stock price it is disabled, with 'add stock price first'", async () => {
    const tree = await render(fakeApi([withPhoto(1, { product: { name: "x", sizes: ["7"] } })]));
    const c = card(tree, P(1));
    expect(btn(c, "Approve").props.disabled).toBe(true);
    expect(label(byId(c, "approve-note")[0])).toBe(view.NO_STOCK_PRICE_TEXT);
  });

  it("every earlier generation in the strip has its G-code, ❤, Use this one and How Gemini did it", async () => {
    const tree = await render(fakeApi([withPhoto(1)]));
    const strip = byId(card(tree, P(1)), "earlier-generations")[0];
    expect(byId(strip, "gen-code").map(label)).toEqual(["G-001"]);
    expect(byId(strip, "love")).toHaveLength(1);
    expect(btn(strip, "Use this one")).toBeTruthy();
    expect(btn(strip, "How Gemini did it")).toBeTruthy();
    // The current photo carries its own code and ❤ too.
    expect(byId(byId(card(tree, P(1)), "main-meta")[0], "gen-code").map(label)).toEqual(["G-002"]);
  });

  it("Done shows the history: no price fields, no actions, ❤ still there", async () => {
    const done = withPhoto(1, { status: "done", approvedAt: 5, destinations: { shopify: { at: 5, title: "T" } } });
    const tree = await render(fakeApi([], { list: vi.fn(async (tab) => ({ tab, items: tab === "done" ? [done] : [], tabCounts: { new: 0, done: 1 } })) }), "done");
    const c = card(tree, P(1));
    expect(byId(c, "price-fields")).toHaveLength(0);
    expect(byId(c, "actions")).toHaveLength(0);
    expect(byId(tree.root, "group-switcher")).toHaveLength(0);
    expect(byId(c, "love").length).toBeGreaterThan(0);
    expect(btn(c, "Use this one")).toBeUndefined();
    expect(text(tree)).toContain("Shopify — live");
  });
});

describe("Generate: live on the card", () => {
  it("the photo's place shows Gemini's status, thoughts and drafts as they arrive, then the finished photo — and the list is not reloaded", async () => {
    const d = deferred();
    let onEvent;
    const api = fakeApi([bare(1), bare(2)], { generate: vi.fn((pid, opts) => { onEvent = opts.onEvent; return d.promise; }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    // No choice of its own: no method is sent — the function uses its default, Full Gemini.
    expect(api.generate).toHaveBeenCalledWith(P(1), expect.objectContaining({ method: null }));
    let c = card(tree, P(1));
    expect(label(byId(c, "live-status")[0])).toBe("Starting…");
    expect(btn(c, "Generating…").props.disabled).toBe(true);
    // The other card is NOT locked while this one generates.
    expect(btn(card(tree, P(2)), "Generate").props.disabled).toBe(false);

    await act(async () => { onEvent({ type: "status", text: "Gemini is working…" }); });
    await act(async () => { onEvent({ type: "thought", text: "Hanging the hoodie " }); onEvent({ type: "thought", text: "on the fence." }); });
    c = card(tree, P(1));
    expect(text({ toJSON: () => byId(c, "live-thoughts")[0] && tree.toJSON() })).toContain("Hanging the hoodie on the fence.");
    await act(async () => { onEvent({ type: "draft", n: 1, url: "https://x/draft1.jpg" }); });
    c = card(tree, P(1));
    expect(byId(c, "live-tile")[0].findAll((n) => n.type === "img").map((i) => i.props.src)).toEqual(["https://x/draft1.jpg"]);
    expect(text(tree)).toContain("Draft 1 — Gemini is still working");

    const landed = { pid: P(1), status: "ready", enqueuedAt: 1, name: "Item 1", originalUrl: "https://x/o1.jpg", currentGen: "g9", generatedUrl: "https://x/g9.jpg", generations: { g9: GEN("g9", 9) } };
    await settle(() => d.resolve({ ok: true, pid: P(1), seconds: 41.6, costZar: 2.75, costEstimated: false, item: landed }));
    c = card(tree, P(1));
    expect(byId(c, "live-tile")).toHaveLength(0);
    expect(byId(c, "main-photo")[0].findAll((n) => n.type === "img")[0].props.src).toBe("https://x/g9.jpg");
    // The card keeps its product (prices) — the server's item carries none.
    expect(btn(c, "Approve").props.disabled).toBe(false);
    expect(lastToast(tree)).toBe("Item 1: Photo ready in 42s · R2.75.");
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("two items can generate at once; a second tap on the same item does nothing", async () => {
    const api = fakeApi([bare(1), bare(2)], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await tap(btn(card(tree, P(2)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    expect(api.generate).toHaveBeenCalledTimes(2);
    expect(byId(tree.root, "live-tile")).toHaveLength(2);
    await act(async () => { card(tree, P(1)).findAll((n) => n.type === "button").find((b) => label(b) === "Generating…").props.onClick(); });
    expect(api.generate).toHaveBeenCalledTimes(2);
  });

  it("a failed generation says why, in the server's words, and leaves the card as it was", async () => {
    const api = fakeApi([withPhoto(1)], { generate: vi.fn(async () => { throw refusal("No photo — the photo service is busy — tap Generate again.", "UNAVAILABLE"); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Regenerate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {});
    expect(lastToast(tree)).toBe("Item 1: No photo — the photo service is busy — tap Generate again.");
    const c = card(tree, P(1));
    expect(byId(c, "main-photo")[0].findAll((n) => n.type === "img")[0].props.src).toBe("https://x/g2.jpg");
    expect(btn(c, "Regenerate").props.disabled).toBe(false);
  });

  const radios = (tree, pid) => card(tree, pid).findAll((n) => n.props && n.props.role === "radio");
  const picked = (tree, pid) => radios(tree, pid).filter((r) => r.props["aria-checked"]).map(label);

  it("FOUR explicit buttons — Full Gemini, Split (Gemini), Full OpenAI, Split (OpenAI); Full Gemini is the default and the one in use is highlighted", async () => {
    const tree = await render(fakeApi([bare(1)]));
    expect(radios(tree, P(1)).map(label)).toEqual(["Full Gemini", "Split (Gemini)", "Full OpenAI", "Split (OpenAI)"]);
    expect(picked(tree, P(1))).toEqual(["Full Gemini"]);
  });

  it("each button sets the engine AND the method, at once on the card and on the server; Generate then uses exactly that", async () => {
    const api = fakeApi([bare(1)], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await tap(radios(tree, P(1))[3]);                                   // Split (OpenAI)
    expect(picked(tree, P(1))).toEqual(["Split (OpenAI)"]);
    expect(api.method).toHaveBeenLastCalledWith(P(1), "split", "openai");
    await settle(() => {});
    await tap(radios(tree, P(1))[2]);                                   // Full OpenAI: the default method, OpenAI's engine
    expect(picked(tree, P(1))).toEqual(["Full OpenAI"]);
    expect(api.method).toHaveBeenLastCalledWith(P(1), null, "openai");
    await settle(() => {});
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    expect(api.generate).toHaveBeenCalledWith(P(1), expect.objectContaining({ method: "full", provider: "openai" }));
  });

  it("the buttons are never blended: a Gemini choice sends Gemini, an OpenAI choice sends OpenAI", async () => {
    for (const [i, want] of [[0, { method: null, provider: null }], [1, { method: "split", provider: null }], [2, { method: null, provider: "openai" }], [3, { method: "split", provider: "openai" }]]) {
      const api = fakeApi([bare(1, i === 0 ? { method: "split", provider: "openai" } : {})]);
      const tree = await render(api);
      await tap(radios(tree, P(1))[i]);
      expect(api.method).toHaveBeenLastCalledWith(P(1), want.method, want.provider);
    }
  });

  it("an item with no choice of its own sends none: the function uses its default (Full Gemini)", async () => {
    const api = fakeApi([bare(1)], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    expect(api.generate).toHaveBeenCalledWith(P(1), expect.objectContaining({ method: null, provider: null }));
  });

  it("the choice is refused by the server: the highlight goes back to what it was, and it is said", async () => {
    const api = fakeApi([bare(1)], { method: vi.fn(async () => { throw refusal("Can't change the method — a new photo is being generated."); }) });
    const tree = await render(api);
    await tap(radios(tree, P(1))[2]);
    await settle(() => {});
    expect(picked(tree, P(1))).toEqual(["Full Gemini"]);
    expect(lastToast(tree)).toMatch(/^Item 1: Choice not changed — Can't change the method/);
  });

  it("each photo says which engine and method made it; OpenAI's record button does not claim Gemini", async () => {
    const tree = await render(fakeApi([withPhoto(1, { generations: { g1: GEN("g1", 1, { provider: "gemini", method: "split" }), g2: GEN("g2", 2, { provider: "openai", method: "full" }) } })]));
    expect(text({ toJSON: () => byId(card(tree, P(1)), "main-meta")[0] && tree.toJSON() })).toContain("Full OpenAI · R2.50");
    const how = card(tree, P(1)).findAll((n) => n.props && n.props["data-testid"] === "how-toggle" && typeof n.type === "string").map(label);
    expect(how).toEqual(["How it was made", "How Gemini did it"]);
    expect(view.madeTag({ method: "split", provider: "openai" })).toBe("Split (OpenAI)");
    expect(view.madeTag({ method: "full" })).toBe("Full Gemini");          // an older photo with no engine recorded: Gemini
    expect(view.madeTag({})).toBeNull();
  });

  it("with Split as the function's default method, the Split buttons are the default pair", async () => {
    const api = fakeApi([bare(1)], { list: vi.fn(async (tab) => ({ tab, items: [bare(1)], total: 1, tabCounts: { new: 1, done: 0 }, groupCounts: { sneakers: 1, clothing: 0 }, defaultMethod: "split" })) });
    const tree = await render(api);
    expect(picked(tree, P(1))).toEqual(["Split (Gemini)"]);
    await tap(radios(tree, P(1))[0]);
    expect(api.method).toHaveBeenLastCalledWith(P(1), "full", null);
  });
});

describe("instant taps: the screen changes at once, the write runs behind it", () => {
  it("Approve: the card leaves for Approved BEFORE the write answers; the counts move with it; nothing reloads", async () => {
    const d = deferred();
    const api = fakeApi([withPhoto(1), withPhoto(2)], { approve: vi.fn(() => d.promise) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    expect(cards(tree)).toEqual([P(2)]);
    // …but it does not vanish from under the finger (Junid, 6 Dec 2026): greyed, in its place, "Approved ✓".
    expect(greyed(tree)).toEqual([`${P(1)}:Approved ✓`]);
    expect(shownOrder(tree)).toEqual([P(1), P(2)]);
    expect(tabLabels(tree)).toEqual(["New 1", "Approved", "Done 5"]);
    expect(label(byId(tree.root, "group-name")[0])).toBe("Sneakers · 1");
    // Exactly the photo on the card is approved.
    expect(api.approve).toHaveBeenCalledWith([P(1)], { genId: "g2" });
    await settle(() => d.resolve({ approved: [P(1)], skipped: [] }));
    expect(cards(tree)).toEqual([P(2)]);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("Approve refused: the card comes back in its place, the counts with it, and the reason is said", async () => {
    const api = fakeApi([withPhoto(1), withPhoto(2), withPhoto(3)], { approve: vi.fn(async () => ({ approved: [], skipped: [{ pid: P(2), why: "no stock price yet — enter it on the card, then approve" }] })) });
    const tree = await render(api);
    await tap(btn(card(tree, P(2)), "Approve"));
    await settle(() => {});
    expect(cards(tree)).toEqual([P(1), P(2), P(3)]);
    expect(tabLabels(tree)).toEqual(["New 3", "Approved", "Done 5"]);
    expect(lastToast(tree)).toBe("Item 2: Not approved — no stock price yet — enter it on the card, then approve. It is back on the list.");
  });

  it("Approve does nothing without a stock price, or while that item is generating", async () => {
    const api = fakeApi([withPhoto(1, { product: { name: "x" } })]);
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    expect(api.approve).not.toHaveBeenCalled();
    expect(cards(tree)).toEqual([P(1)]);
  });

  it("Skip: gone at once, with an 8-second Undo; Undo puts it back at once and restores it only after the skip has landed", async () => {
    const skipD = deferred();
    const order = [];
    const api = fakeApi([bare(1), bare(2)], {
      skip: vi.fn((pids) => { order.push("skip"); return skipD.promise.then(() => ({ skippedPids: pids, skipped: [] })); }),
      restore: vi.fn(async (pids) => { order.push("restore"); return { restored: pids, skipped: [] }; }),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    expect(cards(tree)).toEqual([P(2)]);
    expect(greyed(tree)).toEqual([`${P(1)}:Skipped ✓`]);
    expect(shownOrder(tree)).toEqual([P(1), P(2)]);
    expect(tabLabels(tree)[0]).toBe("New 1");
    expect(text(tree)).toContain("1 skipped — not advertised.");
    await tap(btn(byId(tree.root, "undo-toast")[0], "Undo"));
    expect(cards(tree)).toEqual([P(1), P(2)]);
    expect(byId(tree.root, "undo-toast")).toHaveLength(0);
    expect(order).toEqual(["skip"]);
    await settle(() => skipD.resolve());
    await settle(() => {});
    expect(order).toEqual(["skip", "restore"]);
    expect(api.restore).toHaveBeenCalledWith([P(1)]);
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("a second Skip within 8 s adds to the one toast — Undo brings both back in their places", async () => {
    const api = fakeApi([bare(1), bare(2), bare(3)]);
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await tap(btn(card(tree, P(3)), "Skip"));
    expect(text(tree)).toContain("2 skipped — not advertised.");
    expect(cards(tree)).toEqual([P(2)]);
    await tap(btn(byId(tree.root, "undo-toast")[0], "Undo"));
    await settle(() => {});
    expect(cards(tree)).toEqual([P(1), P(2), P(3)]);
    expect(api.restore.mock.calls.map((c) => c[0][0]).sort()).toEqual([P(1), P(3)]);
  });

  it("the Undo toast goes after 8 seconds and the skip stands", async () => {
    vi.useFakeTimers();
    const api = fakeApi([bare(1)]);
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    expect(byId(tree.root, "undo-toast")).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(view.UNDO_MS - 1); });
    expect(byId(tree.root, "undo-toast")).toHaveLength(1);
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(byId(tree.root, "undo-toast")).toHaveLength(0);
    expect(api.restore).not.toHaveBeenCalled();
    expect(cards(tree)).toEqual([]);
    // Still in its place, greyed — and with the Undo window over, no Undo on the card either.
    expect(greyed(tree)).toEqual([`${P(1)}:Skipped ✓`]);
    expect(byId(tree.root, "stable-row-undo")).toHaveLength(0);
  });

  it("the skipped card carries its own Undo while the Skip's Undo is open: the same restore, for that card only (Junid, 6 Dec 2026)", async () => {
    const api = fakeApi([bare(1), bare(2), bare(3)]);
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await tap(btn(card(tree, P(3)), "Skip"));
    await settle(() => {});
    expect(greyed(tree)).toEqual([`${P(1)}:Skipped ✓`, `${P(3)}:Skipped ✓`]);
    const undos = byId(tree.root, "stable-row-undo");
    expect(undos).toHaveLength(2);
    await tap(undos[1]);
    await settle(() => {});
    expect(api.restore.mock.calls).toEqual([[[P(3)]]]);
    expect(cards(tree)).toEqual([P(2), P(3)]);
    expect(shownOrder(tree)).toEqual([P(1), P(2), P(3)]);
    expect(text(tree)).toContain("1 skipped — not advertised.");
  });

  it("Refresh drops the greyed cards; leaving the tab does too", async () => {
    const api = fakeApi([withPhoto(1), withPhoto(2), withPhoto(3)]);
    const left = new Set();
    api.approve.mockImplementation(async (pids) => { pids.forEach((p) => left.add(p)); return { approved: pids, skipped: [] }; });
    const base = api.list.getMockImplementation();
    api.list.mockImplementation(async (tab, o) => { const r = await base(tab, o); return { ...r, items: r.items.filter((i) => !left.has(i.pid)) }; });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    await settle(() => {});
    expect(shownOrder(tree)).toEqual([P(1), P(2), P(3)]);
    await tap(byId(tree.root, "refresh")[0]);
    await settle(() => {});
    await settle(() => {});
    expect(shownOrder(tree)).toEqual([P(2), P(3)]);
    expect(greyed(tree)).toEqual([]);
    // Leaving the tab: the greyed card is not there when he comes back.
    await tap(btn(card(tree, P(2)), "Approve"));
    expect(greyed(tree)).toEqual([`${P(2)}:Approved ✓`]);
    const tabs = tree.root.findAll((n) => n.props && n.props.role === "tab");
    await tap(tabs[1]);
    await settle(() => {});
    await tap(tree.root.findAll((n) => n.props && n.props.role === "tab")[0]);
    await settle(() => {});
    await settle(() => {});
    expect(shownOrder(tree)).toEqual([P(3)]);
  });

  it("Skip refused: the card comes back, the Undo toast goes, the reason is said", async () => {
    const api = fakeApi([bare(1)], { skip: vi.fn(async () => ({ skippedPids: [], skipped: [{ pid: P(1), why: "its photo is being made — skip it when it lands" }] })) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await settle(() => {});
    expect(cards(tree)).toEqual([P(1)]);
    expect(byId(tree.root, "undo-toast")).toHaveLength(0);
    expect(lastToast(tree)).toBe("Item 1: Not skipped — its photo is being made — skip it when it lands. It is back on the list.");
  });

  it("Save price: the card shows the new prices (and Approve wakes) before the write answers; only the changed field is sent, through the admin save", async () => {
    const d = deferred();
    const item = withPhoto(1, { product: { name: "x", retailPrice: 400, sizes: ["7"] } });
    const api = fakeApi([item], { savePrices: vi.fn(() => d.promise) });
    const tree = await render(api);
    const input = (l) => card(tree, P(1)).findAll((n) => n.type === "input" && n.props["aria-label"] === l)[0];
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(true);
    await act(async () => { input("Stock price (R)").props.onChange({ target: { value: "350" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    expect(api.savePrices).toHaveBeenCalledWith(P(1), item.product, { stockPrice: "350" });
    expect(input("Stock price (R)").props.value).toBe("350");
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(false);
    expect(byId(card(tree, P(1)), "approve-note")).toHaveLength(0);
    await settle(() => d.resolve({ ok: true, count: 1 }));
    expect(lastToast(tree)).toBe("x: Prices saved.");
    expect(api.list).toHaveBeenCalledTimes(1);
  });

  it("Save price refused: the old price is back on the card, with the reason", async () => {
    const api = fakeApi([withPhoto(1)], { savePrices: vi.fn(async () => ({ ok: false, error: "1 selected product is on special — end the special first, then reprice." })) });
    const tree = await render(api);
    const input = (l) => card(tree, P(1)).findAll((n) => n.type === "input" && n.props["aria-label"] === l)[0];
    await act(async () => { input("Retail price (R)").props.onChange({ target: { value: "450" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await settle(() => {});
    expect(input("Retail price (R)").props.value).toBe("400");
    expect(lastToast(tree)).toBe("Item 1: Prices not saved — 1 selected product is on special — end the special first, then reprice.");
  });

  it("retail below the stock price: asks the admin editor's question; yes saves with { confirmed: true }, no puts the card back", async () => {
    const question = "Retail Price (R200) is lower than Stock Price (R300). Continue?";
    const save = vi.fn(async (pid, product, drafts, opts) => (opts?.confirmed ? { ok: true, count: 1 } : { ok: false, needsConfirm: true, error: question }));
    const confirm = vi.fn(() => true);
    vi.stubGlobal("window", { confirm });
    const api = fakeApi([withPhoto(1)], { savePrices: save });
    const tree = await render(api);
    const input = () => card(tree, P(1)).findAll((n) => n.type === "input" && n.props["aria-label"] === "Retail price (R)")[0];
    await act(async () => { input().props.onChange({ target: { value: "200" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await settle(() => {});
    expect(confirm).toHaveBeenCalledWith(question);
    expect(save).toHaveBeenLastCalledWith(P(1), expect.anything(), { retailPrice: "200" }, { confirmed: true });
    expect(input().props.value).toBe("200");
    // Declined: nothing more is written and the old price is back.
    confirm.mockReturnValue(false);
    await act(async () => { input().props.onChange({ target: { value: "100" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await settle(() => {});
    expect(save).toHaveBeenCalledTimes(3);
    expect(input().props.value).toBe("200");
  });

  it("Use this one: that photo is the current one at once; a refusal puts the old one back", async () => {
    const d = deferred();
    const api = fakeApi([withPhoto(1)], { select: vi.fn(() => d.promise) });
    const tree = await render(api);
    const mainSrc = () => byId(card(tree, P(1)), "main-photo")[0].findAll((n) => n.type === "img")[0].props.src;
    expect(mainSrc()).toBe("https://x/g2.jpg");
    await tap(btn(byId(card(tree, P(1)), "earlier-generations")[0], "Use this one"));
    expect(mainSrc()).toBe("https://x/g1.jpg");
    expect(api.select).toHaveBeenCalledWith(P(1), "g1");
    await settle(() => d.reject(refusal("Can't use that photo — a new photo is being generated — wait for it.")));
    expect(mainSrc()).toBe("https://x/g2.jpg");
    expect(lastToast(tree)).toMatch(/^Item 1: Main photo not changed — Can't use that photo/);
  });

  it("❤ fills at once and is sent with loved true / false", async () => {
    const api = fakeApi([withPhoto(1)]);
    const tree = await render(api);
    const heart = () => byId(byId(card(tree, P(1)), "main-meta")[0], "love")[0];
    expect(heart().props["aria-pressed"]).toBe(false);
    await tap(heart());
    expect(heart().props["aria-pressed"]).toBe(true);
    expect(api.love).toHaveBeenCalledWith(P(1), "g2", true);
    await settle(() => {});
    await tap(heart());
    expect(heart().props["aria-pressed"]).toBe(false);
    expect(api.love).toHaveBeenLastCalledWith(P(1), "g2", false);
  });

  it("'Not right?' opens the feedback chips — exactly the ledger's strings — and one tap notes it; the item stays", async () => {
    const api = fakeApi([withPhoto(1)]);
    const tree = await render(api);
    expect(byId(card(tree, P(1)), "reject-chips")).toHaveLength(0);
    await tap(byId(card(tree, P(1)), "feedback-toggle")[0]);
    const chips = byId(card(tree, P(1)), "reject-chips")[0].findAll((n) => n.type === "button");
    expect(chips.map(label)).toEqual(REJECT_CHIPS);
    await tap(chips[1]);
    expect(api.reject).toHaveBeenCalledWith(P(1), "colour off");
    expect(cards(tree)).toEqual([P(1)]);
    expect(lastToast(tree)).toBe("Item 1: Noted: colour off.");
  });
});

describe("taps that overlap, answers that never come, lists that change", () => {
  const input = (tree, pid, l) => card(tree, pid).findAll((n) => n.type === "input" && n.props["aria-label"] === l)[0];

  it("a failed write undoes ONLY its own tap: ❤ fails after 'Use this one' — the new main photo stays", async () => {
    const loveD = deferred();
    const api = fakeApi([withPhoto(1)], { love: vi.fn(() => loveD.promise) });
    const tree = await render(api);
    const strip = () => byId(card(tree, P(1)), "earlier-generations")[0];
    await tap(byId(strip(), "love")[0]);
    await tap(btn(strip(), "Use this one"));
    const mainSrc = () => byId(card(tree, P(1)), "main-photo")[0].findAll((n) => n.type === "img")[0].props.src;
    expect(mainSrc()).toBe("https://x/g1.jpg");
    await settle(() => loveD.reject(refusal("Can't love that photo — not saved.")));
    await settle(() => {});
    expect(mainSrc()).toBe("https://x/g1.jpg");
    expect(api.select).toHaveBeenCalledWith(P(1), "g1");
    // The ❤ itself is undone.
    expect(byId(byId(card(tree, P(1)), "main-meta")[0], "love")[0].props["aria-pressed"]).toBe(false);
  });

  it("Save price then Approve: the save fails and Approve is refused — the card returns with its REAL price, not the unsaved one", async () => {
    const saveD = deferred();
    const api = fakeApi([withPhoto(1, { product: { name: "Item 1", retailPrice: 400, sizes: ["7"] } })], {
      savePrices: vi.fn(() => saveD.promise),
      approve: vi.fn(async () => ({ approved: [], skipped: [{ pid: P(1), why: "no stock price yet — enter it on the card, then approve" }] })),
    });
    const tree = await render(api);
    await act(async () => { input(tree, P(1), "Stock price (R)").props.onChange({ target: { value: "350" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await tap(btn(card(tree, P(1)), "Approve"));
    expect(cards(tree)).toEqual([]);
    await settle(() => saveD.resolve({ ok: false, error: "the database refused the write" }));
    await settle(() => {}); await settle(() => {});
    expect(cards(tree)).toEqual([P(1)]);
    expect(input(tree, P(1), "Stock price (R)").props.value).toBe("");
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(true);
  });

  it("Approve sends the photo on the card — after 'Use this one', that one", async () => {
    const api = fakeApi([withPhoto(1)]);
    const tree = await render(api);
    await tap(btn(byId(card(tree, P(1)), "earlier-generations")[0], "Use this one"));
    await tap(btn(card(tree, P(1)), "Approve"));
    await settle(() => {});
    expect(api.approve).toHaveBeenCalledWith([P(1)], { genId: "g1" });
  });

  it("no answer to an Approve is NEVER reported as 'not approved': the list is re-read instead", async () => {
    const api = fakeApi([withPhoto(1), withPhoto(2)], { approve: vi.fn(async () => { throw Object.assign(new Error("deadline-exceeded"), { code: "functions/deadline-exceeded" }); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    await settle(() => {}); await settle(() => {});
    expect(text(tree)).not.toMatch(/Not approved/);
    expect(lastToast(tree)).toBe("Item 1: No answer to the Approve — the list is being refreshed to show where it is.");
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("'it is approved' from the server means an earlier tap landed: the card stays gone, nothing is said to have failed", async () => {
    const api = fakeApi([withPhoto(1)], { approve: vi.fn(async () => ({ approved: [], skipped: [{ pid: P(1), why: "it is approved, not new or ready or rejected" }] })) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    await settle(() => {});
    expect(cards(tree)).toEqual([]);
    expect(text(tree)).not.toMatch(/Not approved/);
  });

  it("Skip → Undo → the skip then fails: the card stays, Restore is never called, nothing vanishes", async () => {
    const skipD = deferred();
    const api = fakeApi([bare(1), bare(2)], { skip: vi.fn(() => skipD.promise) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await tap(btn(byId(tree.root, "undo-toast")[0], "Undo"));
    await settle(() => skipD.reject(refusal("Can't skip — not saved.")));
    await settle(() => {});
    expect(cards(tree)).toEqual([P(1), P(2)]);
    expect(api.restore).not.toHaveBeenCalled();
  });

  it("Undo whose restore is refused: the item IS skipped, so the card goes and says so", async () => {
    const api = fakeApi([bare(1)], { restore: vi.fn(async () => ({ restored: [], skipped: [{ pid: P(1), why: "not saved" }] })) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await settle(() => {});
    await tap(btn(byId(tree.root, "undo-toast")[0], "Undo"));
    await settle(() => {}); await settle(() => {});
    expect(cards(tree)).toEqual([]);
    expect(lastToast(tree)).toBe("Item 1: Skip not undone — not saved. It stays skipped.");
  });

  it("a refusal that arrives after the other list is on screen never puts the card into it", async () => {
    vi.useFakeTimers();
    const d = deferred();
    const clothing = [bare(7)];
    const api = fakeApi([withPhoto(1)], {
      approve: vi.fn(() => d.promise),
      list: vi.fn(async (tab, { group } = {}) => ({ tab, items: group === "clothing" ? clothing : [withPhoto(1)], total: 1, tabCounts: { new: 2, done: 5 }, groupCounts: { sneakers: 1, clothing: 1 } })),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));
    // Flip to Clothing while the Approve is on its way; the switch waits for it — at most 10 s — then shows Clothing.
    await tap(tree.root.findAll((n) => n.type === "button" && n.props["aria-label"] === "Next group")[0]);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(cards(tree)).toEqual([P(7)]);
    // Now the refusal arrives: the sneaker must not land in the Clothing list.
    await act(async () => { d.resolve({ approved: [], skipped: [{ pid: P(1), why: "no stock price yet" }] }); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(cards(tree)).toEqual([P(7)]);
    expect(label(byId(tree.root, "group-name")[0])).toBe("Clothing · 1");
    expect(lastToast(tree)).toMatch(/^Item 1: Not approved — no stock price yet/);
  });

  it("when taps keep overtaking a re-read, the old list is given up on — it never paints over what was tapped", async () => {
    const items = [withPhoto(1), withPhoto(2), bare(3)];
    let calls = 0;
    let onRead = () => {};
    const api = fakeApi(items, {
      skip: vi.fn(async () => { throw new TypeError("Load failed"); }),
      list: vi.fn(async (tab) => {
        calls += 1;
        if (calls >= 2) onRead(calls);   // a tap lands while every re-read is on its way
        return { tab, items, total: 3, tabCounts: { new: 3, done: 5 }, groupCounts: { sneakers: 3, clothing: 0 } };
      }),
    });
    const tree = await render(api);
    const heart = (pid) => byId(byId(card(tree, pid), "main-meta")[0], "love")[0];
    // Reads 2, 3, 4: ❤ P2 (loved, unloved, loved); read 5: ❤ P1 — so the last read is overtaken too.
    onRead = (n) => { (n === 5 ? heart(P(1)) : heart(P(2))).props.onClick(); };
    await tap(btn(card(tree, P(3)), "Skip"));        // no answer → the re-read begins
    for (let i = 0; i < 12; i++) await settle(() => {});
    expect(api.list).toHaveBeenCalledTimes(5);
    // The stale lists carry no ❤ at all; the screen keeps what was tapped.
    expect(heart(P(2)).props["aria-pressed"]).toBe(true);
    expect(heart(P(1)).props["aria-pressed"]).toBe(true);
  });


  it("no answer to a Skip is never 'not skipped': the list is re-read", async () => {
    const api = fakeApi([bare(1), bare(2)], { skip: vi.fn(async () => { throw new TypeError("Load failed"); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await settle(() => {}); await settle(() => {});
    expect(text(tree)).not.toMatch(/Not skipped/);
    expect(text(tree)).toContain("Item 1: No answer to the Skip — the list is being refreshed to show where it is.");
    expect(byId(tree.root, "undo-toast")).toHaveLength(0);
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("no answer to an Undo is never 'it stays skipped' (the card is not yanked); 'it is new' means it is already back", async () => {
    const api = fakeApi([bare(1)], { restore: vi.fn(async () => { throw new TypeError("Load failed"); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    await settle(() => {});
    await tap(btn(byId(tree.root, "undo-toast")[0], "Undo"));
    await settle(() => {}); await settle(() => {});
    expect(text(tree)).not.toMatch(/stays skipped/);
    expect(text(tree)).toContain("Item 1: No answer to the Undo — the list is being refreshed to show where it is.");
    expect(api.list).toHaveBeenCalledTimes(2);

    const api2 = fakeApi([bare(1)], { restore: vi.fn(async () => ({ restored: [], skipped: [{ pid: P(1), why: "it is new, not skipped" }] })) });
    const tree2 = await render(api2);
    await tap(btn(card(tree2, P(1)), "Skip"));
    await settle(() => {});
    await tap(btn(byId(tree2.root, "undo-toast")[0], "Undo"));
    await settle(() => {}); await settle(() => {});
    expect(cards(tree2)).toEqual([P(1)]);
    expect(byId(tree2.root, "toast")).toHaveLength(0);
  });

  it("no answer to 'Use this one' / ❤ / a price save: the list is re-read — never a claim that it was not saved", async () => {
    const api = fakeApi([withPhoto(1)], {
      select: vi.fn(async () => { throw Object.assign(new Error("internal"), { code: "functions/internal" }); }),
      savePrices: vi.fn(async () => { throw new TypeError("Load failed"); }),
    });
    const tree = await render(api);
    await tap(btn(byId(card(tree, P(1)), "earlier-generations")[0], "Use this one"));
    await settle(() => {}); await settle(() => {});
    expect(lastToast(tree)).toBe("Item 1: Main photo not changed? No answer — the list is being refreshed to show what was saved.");
    expect(api.list).toHaveBeenCalledTimes(2);
    await act(async () => { input(tree, P(1), "Retail price (R)").props.onChange({ target: { value: "450" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await settle(() => {}); await settle(() => {});
    expect(lastToast(tree)).toBe("Item 1: No answer to the price save — the list is being refreshed to show what was saved.");
    expect(text(tree)).not.toMatch(/Prices not saved/);
    expect(api.list).toHaveBeenCalledTimes(3);
  });

  it("a re-read that was overtaken by a tap does not paint over it: it reads once more, and a card that has left stays gone", async () => {
    const first = deferred();
    const items = [withPhoto(1), bare(2), bare(3)];
    let calls = 0;
    const api = fakeApi(items, {
      approve: vi.fn(async () => { throw new TypeError("Load failed"); }),
      list: vi.fn(async (tab) => {
        calls += 1;
        const res = { tab, items, total: 3, tabCounts: { new: 3, done: 5 }, groupCounts: { sneakers: 3, clothing: 0 } };
        return calls === 2 ? first.promise.then(() => res) : res;
      }),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));     // no answer → a re-read starts (call 2, slow)
    await settle(() => {}); await settle(() => {});
    expect(api.list).toHaveBeenCalledTimes(2);
    await tap(btn(card(tree, P(3)), "Skip"));        // a tap while that re-read is on its way
    expect(cards(tree)).toEqual([P(2)]);
    await settle(() => first.resolve());             // the stale list arrives: it must not bring the skipped card back
    await settle(() => {}); await settle(() => {});
    expect(api.list).toHaveBeenCalledTimes(3);
    expect(cards(tree)).not.toContain(P(3));
    // The count on the tab went with the hidden card.
    expect(tabLabels(tree)[0]).toBe("New 2");
  });

  it("an approved card never comes back because a list read before its write landed arrives late", async () => {
    const stale = deferred();
    const items = [withPhoto(1), withPhoto(2), bare(3)];
    let calls = 0;
    const api = fakeApi(items, {
      approve: vi.fn(async (pids) => (pids[0] === P(1) ? Promise.reject(new TypeError("Load failed")) : { approved: pids, skipped: [] })),
      list: vi.fn(async (tab) => {
        calls += 1;
        // Call 2 was read BEFORE P2's approval landed and answers after it: it still carries P2.
        // A list read after the approval (call 3 on) no longer has it.
        const now = calls >= 3 ? items.filter((i) => i.pid !== P(2)) : items;
        const res = { tab, items: now, total: now.length, tabCounts: { new: now.length, done: 5 }, groupCounts: { sneakers: now.length, clothing: 0 } };
        return calls === 2 ? stale.promise.then(() => res) : res;
      }),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Approve"));     // no answer → a re-read starts
    await settle(() => {}); await settle(() => {});
    await tap(btn(card(tree, P(2)), "Approve"));     // approved (and its write finishes) while that re-read is on its way
    await settle(() => {});
    await settle(() => stale.resolve());
    await settle(() => {}); await settle(() => {});
    expect(cards(tree)).not.toContain(P(2));
    // The stale list was thrown away and the list read again.
    expect(api.list).toHaveBeenCalledTimes(3);
  });

  it("a re-read never paints an old list over a ❤ tapped while it was on its way", async () => {
    const stale = deferred();
    const items = [withPhoto(1), withPhoto(2)];
    let calls = 0;
    const loveD = deferred();
    const api = fakeApi(items, {
      skip: vi.fn(async () => { throw new TypeError("Load failed"); }),
      love: vi.fn(() => loveD.promise),
      list: vi.fn(async (tab) => {
        calls += 1;
        const res = { tab, items, total: 2, tabCounts: { new: 2, done: 5 }, groupCounts: { sneakers: 2, clothing: 0 } };
        return calls === 2 ? stale.promise.then(() => res) : res;
      }),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));        // no answer → a re-read starts
    await settle(() => {}); await settle(() => {});
    const heart = () => byId(byId(card(tree, P(2)), "main-meta")[0], "love")[0];
    await tap(heart());                               // ❤ while the re-read is on its way; its write is still pending
    expect(heart().props["aria-pressed"]).toBe(true);
    await settle(() => stale.resolve());              // the old list (no ❤) arrives
    await settle(() => {});
    expect(heart().props["aria-pressed"]).toBe(true);
  });

  it("a generation the server refuses (the item moved on) re-reads the list; 'busy' does not", async () => {
    const api = fakeApi([bare(1)], { generate: vi.fn(async () => { throw refusal("Can't generate — it is skipped, not on the New tab.", "FAILED_PRECONDITION"); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {}); await settle(() => {});
    expect(lastToast(tree)).toBe("Item 1: Can't generate — it is skipped, not on the New tab.");
    expect(api.list).toHaveBeenCalledTimes(2);
    const busy = fakeApi([bare(1)], { generate: vi.fn(async () => { throw refusal("No photo — the photo service is busy — tap Generate again.", "UNAVAILABLE"); }) });
    const tree2 = await render(busy);
    await tap(btn(card(tree2, P(1)), "Generate"));
    await pickLook(tree2); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {}); await settle(() => {});
    expect(busy.list).toHaveBeenCalledTimes(1);
  });

  it("the Undo bar belongs to the list it was offered on: switching lists removes it", async () => {
    const api = fakeApi([bare(1)]);
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));
    expect(byId(tree.root, "undo-toast")).toHaveLength(1);
    await tap(tree.root.findAll((n) => n.props && n.props.role === "tab")[1]);
    await settle(() => {});
    expect(byId(tree.root, "undo-toast")).toHaveLength(0);
  });

  it("a quiet refresh that read the list BEFORE a write landed is dropped, even if it answers after", async () => {
    vi.useFakeTimers();
    const skipD = deferred();
    const slow = deferred();
    let calls = 0;
    const items = [bare(1), bare(2)];
    const api = fakeApi(items, {
      skip: vi.fn(() => skipD.promise),
      list: vi.fn(async (tab) => {
        calls += 1;
        const res = { tab, items, total: 2, tabCounts: { new: 2, done: 5 }, groupCounts: { sneakers: 2, clothing: 0 } };
        return calls === 1 ? res : slow.promise.then(() => res);
      }),
    });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Skip"));                       // the tap
    await act(async () => { vi.advanceTimersByTime(60_000); });      // the refresh starts (the skip is still on its way)
    expect(api.list).toHaveBeenCalledTimes(2);
    await act(async () => { skipD.resolve({ skippedPids: [P(1)], skipped: [] }); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { slow.resolve(); await Promise.resolve(); await Promise.resolve(); });   // the stale answer, after the write
    expect(cards(tree)).toEqual([P(2)]);
  });

  it("a price saved while a photo is being made is written AT ONCE — it does not wait for the generation", async () => {
    const api = fakeApi([withPhoto(1)], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Regenerate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await act(async () => { input(tree, P(1), "Retail price (R)").props.onChange({ target: { value: "450" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    await settle(() => {});
    expect(api.savePrices).toHaveBeenCalledWith(P(1), expect.anything(), { retailPrice: "450" });
    expect(lastToast(tree)).toBe("Item 1: Prices saved.");
  });

  it("while a photo is being made: ❤ and Use this one wait, Approve does NOT (19 Nov 2026); the current photo stays in sight", async () => {
    const api = fakeApi([withPhoto(1)], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Regenerate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    const strip = byId(card(tree, P(1)), "earlier-generations")[0];
    expect(strip.findAll((n) => n.type === "img").map((i) => i.props.src)).toEqual(["https://x/g2.jpg", "https://x/g1.jpg"]);
    expect(byId(strip, "love").every((b) => b.props.disabled)).toBe(true);
    expect(btn(strip, "Use this one").props.disabled).toBe(true);
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(false);
    expect(btn(card(tree, P(1)), "Skip").props.disabled).toBe(true);
  });

  it("the item moved on while its photo was made (addedOnly): said so, and the list is re-read", async () => {
    const api = fakeApi([bare(1)], { generate: vi.fn(async (pid) => ({ ok: true, pid, addedOnly: true, item: { pid, status: "skipped" } })) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {}); await settle(() => {});
    expect(text(tree)).toContain("Item 1: The photo was made, but this item had moved on — it is kept in its history.");
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("a dropped connection during a generation is never 'tap again': the photo may still land, the list is re-read", async () => {
    const api = fakeApi([bare(1)], { generate: vi.fn(async () => { throw new TypeError("Load failed"); }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {}); await settle(() => {});
    expect(text(tree)).toContain("Item 1: The connection dropped while the photo was being made — it may still arrive. The list is being refreshed.");
    expect(api.list).toHaveBeenCalledTimes(2);
  });

  it("a photo being made from elsewhere (page reloaded mid-way): said in words; Generate / Skip wait, Approve does NOT (19 Nov 2026)", async () => {
    const tree = await render(fakeApi([withPhoto(1, { generateRequest: { at: Date.now() - 30_000, by: "junid", studio: true } })]));
    const c = card(tree, P(1));
    expect(text(tree)).toContain("A photo is being made for this item — it will appear here in a minute.");
    expect(btn(c, "Generating…").props.disabled).toBe(true);
    expect(btn(c, "Approve").props.disabled).toBe(false);
    expect(btn(c, "Skip").props.disabled).toBe(true);
  });

  it("an item with its own method sends it; emptying a price field is not a change (Save stays off)", async () => {
    const api = fakeApi([withPhoto(1, { method: "split" })], { generate: vi.fn(() => new Promise(() => {})) });
    const tree = await render(api);
    await act(async () => { input(tree, P(1), "Stock price (R)").props.onChange({ target: { value: "" } }); });
    expect(btn(card(tree, P(1)), "Save").props.disabled).toBe(true);
    await tap(btn(card(tree, P(1)), "Regenerate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    expect(api.generate).toHaveBeenCalledWith(P(1), expect.objectContaining({ method: "split" }));
  });

  it("messages stack (newest last, three at most) and each names its item", async () => {
    const api = fakeApi([withPhoto(1), withPhoto(2), withPhoto(3), withPhoto(4)]);
    const tree = await render(api);
    for (const i of [1, 2, 3, 4]) await tap(btn(card(tree, P(i)), "Approve"));
    const t = "Approved — it is under Approved. Nothing posts until you press Post all approved.";
    expect(byId(tree.root, "toast").map(label)).toEqual([`Item 2: ${t}`, `Item 3: ${t}`, `Item 4: ${t}`]);
  });
});

describe("paging and refresh", () => {
  const paged = (n) => {
    const all = Array.from({ length: n }, (_, i) => bare(i + 1));
    return fakeApi([], { list: vi.fn(async (tab, { cursor = null, limit = 30 } = {}) => {
      const from = cursor ? all.findIndex((i) => i.pid === cursor) + 1 : 0;
      const page = all.slice(from, from + limit);
      return { tab, items: page, total: n, nextCursor: from + limit < n ? page[page.length - 1].pid : null, tabCounts: { new: n, done: 0 }, groupCounts: { sneakers: n, clothing: 0 } };
    }) });
  };

  it("30 at a time through the list callable; Load more fetches the next page by cursor", async () => {
    const api = paged(75);
    const tree = await render(api);
    expect(cards(tree)).toHaveLength(30);
    expect(api.list).toHaveBeenLastCalledWith("new", { limit: 30, group: "sneakers" });
    await tap(btn(tree.root, "Load more (30 of 75 shown)"));
    expect(cards(tree)).toHaveLength(60);
    expect(api.list).toHaveBeenLastCalledWith("new", { cursor: P(30), limit: 30, group: "sneakers" });
    await tap(btn(tree.root, "Load more (60 of 75 shown)"));
    expect(cards(tree)).toHaveLength(75);
    expect(btn(tree.root, "Load more (75 of 75 shown)")).toBeUndefined();
  });

  it("the quiet refresh re-reads EVERYTHING on screen — after Load more too — so a photo changed in admin shows on a card far down the list", async () => {
    vi.useFakeTimers();
    let changed = false;
    const api = paged(75);
    const inner = api.list.getMockImplementation();
    api.list.mockImplementation(async (tab, opts = {}) => {
      const res = await inner(tab, opts);
      return { ...res, items: res.items.map((i) => (i.pid === P(45) ? { ...i, sourceUrl: changed ? "https://x/new45.jpg" : "https://x/old45.jpg" } : i)) };
    });
    const tree = await render(api);
    await tap(btn(tree.root, "Load more (30 of 75 shown)"));
    const src45 = () => byId(card(tree, P(45)), "original-photo")[0].findAll((n) => n.type === "img")[0].props.src;
    expect(src45()).toBe("https://x/old45.jpg");
    changed = true;                                                        // staff replace the photo of item 45
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(cards(tree)).toHaveLength(60);
    expect(src45()).toBe("https://x/new45.jpg");
    // 60 items were on screen: ONE call asked for them all (the callable serves up to 100).
    expect(api.list).toHaveBeenLastCalledWith("new", { limit: 60, group: "sneakers" });
  });

  it("the quiet refresh never puts a card above or reorders: a new one waits behind the floating bar, which merges it; one gone elsewhere stays greyed (Junid, 6 Dec 2026)", async () => {
    vi.useFakeTimers();
    let now = [withPhoto(2), withPhoto(3)];
    const api = fakeApi([]);
    api.list.mockImplementation(async (tab) => ({ tab, items: tab === "new" ? now : [], total: now.length, tabCounts: { new: now.length }, groupCounts: { sneakers: now.length }, defaultMethod: "full" }));
    const tree = await render(api);
    expect(shownOrder(tree)).toEqual([P(2), P(3)]);
    now = [withPhoto(1), withPhoto(3)];   // 1 new on top; 2 approved elsewhere
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(shownOrder(tree)).toEqual([P(2), P(3)]);
    expect(greyed(tree)).toEqual([`${P(2)}:Moved on`]);
    const bar = byId(tree.root, "new-rows-bar")[0];
    expect(label(bar)).toBe("1 new, tap to show");
    expect(bar.props.style.position).toBe("fixed");
    await tap(bar);
    expect(shownOrder(tree)).toEqual([P(1), P(3)]);
    expect(byId(tree.root, "new-rows-bar")).toHaveLength(0);
  });

  it("a long list is re-read every fifth minute, a short one every minute, and never while the screen is hidden", async () => {
    vi.useFakeTimers();
    const api = paged(75);
    const tree = await render(api);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(api.list).toHaveBeenCalledTimes(2);                                   // one page on screen: refreshed
    await tap(btn(tree.root, "Load more (30 of 75 shown)"));
    const after = api.list.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(3 * 60_000); });   // minutes 2, 3, 4: skipped
    expect(api.list.mock.calls.length).toBe(after);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });       // minute 5: the whole list
    expect(api.list.mock.calls.length).toBe(after + 1);
    vi.stubGlobal("document", { visibilityState: "hidden" });
    await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
    expect(api.list.mock.calls.length).toBe(after + 1);
  });

  it("the quiet refresh never replaces pages that Load more added while it was on its way", async () => {
    vi.useFakeTimers();
    const slow = deferred();
    const api = paged(75);
    const inner = api.list.getMockImplementation();
    let quietSeen = false;
    api.list.mockImplementation(async (tab, opts = {}) => {
      const res = await inner(tab, opts);
      // The first page-one read after the initial one is the quiet refresh: hold its answer.
      if (!opts.cursor && api.list.mock.calls.length > 1 && !quietSeen) { quietSeen = true; await slow.promise; }
      return res;
    });
    const tree = await render(api);
    await act(async () => { vi.advanceTimersByTime(60_000); });          // the quiet refresh starts
    await tap(btn(tree.root, "Load more (30 of 75 shown)"));              // …and Load more lands first
    expect(cards(tree)).toHaveLength(60);
    await act(async () => { slow.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(cards(tree)).toHaveLength(60);
  });

  it("the quiet refresh never paints over a tap made while it was on its way", async () => {
    vi.useFakeTimers();
    const slow = deferred();
    let calls = 0;
    const items = [bare(1), bare(2)];
    const api = fakeApi(items, { list: vi.fn(async (tab) => {
      calls += 1;
      const res = { tab, items, total: 2, tabCounts: { new: 2, done: 5 }, groupCounts: { sneakers: 2, clothing: 0 } };
      return calls === 1 ? res : slow.promise.then(() => res);
    }) });
    const tree = await render(api);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(api.list).toHaveBeenCalledTimes(2);
    await tap(btn(card(tree, P(1)), "Skip"));
    expect(cards(tree)).toEqual([P(2)]);
    await act(async () => { slow.resolve(); await Promise.resolve(); await Promise.resolve(); });
    // The refresh that started before the Skip is dropped: the skipped card does not reappear.
    expect(cards(tree)).toEqual([P(2)]);
  });

  it("a slow answer for a tab no longer shown is dropped", async () => {
    const slow = deferred();
    const api = fakeApi([bare(1)], { list: vi.fn((tab) => (tab === "new" ? slow.promise : Promise.resolve({ tab, items: [], tabCounts: { new: 1, done: 0 } }))) });
    const tree = await render(api);
    await tap(tree.root.findAll((n) => n.props && n.props.role === "tab")[1]);
    await settle(() => slow.resolve({ tab: "new", items: [bare(1)], tabCounts: { new: 1, done: 0 } }));
    expect(cards(tree)).toEqual([]);
    expect(text(tree)).toContain("Nothing here.");
  });
});

describe("the card's own state helpers", () => {
  it("foldLive folds status, thought text and drafts; a repeated draft is not shown twice", () => {
    let l = view.liveStart(5);
    l = view.foldLive(l, { type: "thought", text: "a" });
    l = view.foldLive(l, { type: "thought", text: "b" });
    l = view.foldLive(l, { type: "draft", url: "u1" });
    l = view.foldLive(l, { type: "draft", url: "u1" });
    l = view.foldLive(l, { type: "bogus" });
    expect(l).toEqual({ status: "Gemini is drawing…", thoughts: "ab", drafts: ["u1"], stages: [], startedAt: 5, engine: "Gemini" });
    expect(view.foldLive(view.liveStart(5, "OpenAI"), { type: "draft", url: "u1" }).status).toBe("OpenAI is drawing…");
    expect(view.foldLive(l, { type: "status", text: "Finishing the photo…" }).status).toBe("Finishing the photo…");
  });

  it("afterPrices leaves an empty field alone (an empty field never clears a real price)", () => {
    const it0 = { product: { stockPrice: 300, retailPrice: 400 } };
    expect(view.afterPrices(it0, { stockPrice: "", retailPrice: "450" }).product).toEqual({ stockPrice: 300, retailPrice: 450 });
    expect(view.afterPrices(it0, { stockPrice: "abc" }).product).toEqual({ stockPrice: 300, retailPrice: 400 });
  });

  it("withoutItem / withItemBack are inverse on the list and its counts", () => {
    const data = { items: [bare(1), bare(2), bare(3)], total: 3, tabCounts: { new: 3, done: 5 }, groupCounts: { sneakers: 3, clothing: 1 } };
    const gone = view.withoutItem(data, P(2), { group: "sneakers", toTab: "done" });
    expect(gone.items.map((i) => i.pid)).toEqual([P(1), P(3)]);
    expect(gone.tabCounts).toEqual({ new: 2, done: 6 });
    expect(gone.groupCounts).toEqual({ sneakers: 2, clothing: 1 });
    expect(view.withItemBack(gone, { item: bare(2), index: 1, toTab: "done" }, { group: "sneakers" })).toEqual(data);
    // Removing what is not there, or restoring what is, changes nothing.
    expect(view.withoutItem(data, P(9), {})).toBe(data);
    expect(view.withItemBack(data, { item: bare(2), index: 0 }, {})).toBe(data);
  });

  it("a request older than 10 minutes is a run that died — the card stops saying Generating", () => {
    const now = 1_000_000_000;
    expect(view.isGenerating({ status: "ready", generateRequest: { at: now - 60_000, studio: true } }, now)).toBe(true);
    expect(view.isGenerating({ status: "ready", generateRequest: { at: now - view.REQUEST_STALE_MS - 1, studio: true } }, now)).toBe(false);
    // An old queue request (no studio stamp) counts as pending until it is cleared — as the server treats it.
    expect(view.isGenerating({ status: "ready", generateRequest: { at: 1 } }, now)).toBe(true);
  });
});

describe("studioStream: the streaming callable over fetch", () => {
  const enc = new TextEncoder();
  const sse = (text, cut = 23) => {
    const bytes = enc.encode(text);
    let i = 0;
    return {
      status: 200, headers: { get: () => "text/event-stream" },
      body: { getReader: () => ({ read: async () => (i >= bytes.length ? { done: true } : { value: bytes.subarray(i, (i += cut)), done: false }) }) },
    };
  };
  const line = (o) => `data: ${JSON.stringify(o)}\n\n`;

  it("chunks reach onChunk in order, the result resolves, and the request is the callable protocol", async () => {
    const seen = [];
    const calls = [];
    const out = await streamCallable({
      url: "https://f/newArrivalsStudio", data: { pid: "p1" }, getToken: async () => "tok",
      fetchImpl: async (url, init) => { calls.push({ url, init }); return sse(line({ message: { type: "thought", text: "héllo — ok" } }) + line({ message: { type: "draft", url: "u" } }) + line({ result: { ok: true } })); },
      onChunk: (c) => seen.push(c),
    });
    expect(out).toEqual({ ok: true });
    expect(seen).toEqual([{ type: "thought", text: "héllo — ok" }, { type: "draft", url: "u" }]);
    expect(calls[0].init.headers).toEqual({ "Content-Type": "application/json", Accept: "text/event-stream", Authorization: "Bearer tok" });
    expect(JSON.parse(calls[0].init.body)).toEqual({ data: { pid: "p1" } });
  });

  it("a server error arrives as its own message", async () => {
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => sse(line({ error: { message: "No photo — busy.", status: "UNAVAILABLE" } })) }))
      .rejects.toMatchObject({ message: "No photo — busy.", code: "UNAVAILABLE" });
  });

  it("an SSE refusal labelled text/html (as the live function sends a signed-out refusal) is still read as the refusal", async () => {
    const res = { ...sse(line({ error: { message: "Sign in required.", status: "PERMISSION_DENIED" } })), headers: { get: () => "text/html" } };
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => res })).rejects.toMatchObject({ message: "Sign in required.", code: "PERMISSION_DENIED" });
  });

  it("a non-streamed answer (JSON) still works; a closed stream with no result is an error; no token, no call", async () => {
    const json = (body, status = 200) => ({ status, headers: { get: () => "application/json" }, text: async () => JSON.stringify(body), json: async () => body });
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => json({ result: 7 }) })).resolves.toBe(7);
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => json({ error: { message: "Sign in required.", status: "UNAUTHENTICATED" } }, 401) })).rejects.toThrow("Sign in required.");
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => sse(line({ message: 1 })) })).rejects.toThrow(/closed before the photo arrived/);
    const fetchImpl = vi.fn();
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => null, fetchImpl })).rejects.toThrow("Sign in required.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("a stalled connection is ended by the timeout, and the reader is let go whatever ended the read", async () => {
    let cancelled = 0;
    // The headers arrived, then the body stalls: the timeout aborts the read and the reader is cancelled.
    const fetchImpl = async (url, init) => ({
      status: 200, headers: { get: () => "text/event-stream" },
      body: { getReader: () => ({
        read: () => new Promise((resolve, reject) => { init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))); }),
        cancel: () => { cancelled += 1; return Promise.reject(new Error("already errored")); },
      }) },
    });
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl, timeoutMs: 15 })).rejects.toThrow("aborted");
    expect(cancelled).toBe(1);
    cancelled = 0;
    const errorLine = { ...sse(line({ message: 1 }) + line({ error: { message: "boom", status: "INTERNAL" } }) + line({ result: 1 })) };
    const reader = errorLine.body.getReader();
    errorLine.body.getReader = () => ({ read: reader.read, cancel: () => { cancelled += 1; } });
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => errorLine })).rejects.toThrow("boom");
    expect(cancelled).toBe(1);
  });

  it("a line that is valid JSON but not an object (null, a number) is ignored, never a crash", async () => {
    await expect(streamCallable({ url: "u", data: {}, getToken: async () => "t", fetchImpl: async () => sse("data: null\n\ndata: 5\n\n" + line({ result: "ok" })) })).resolves.toBe("ok");
  });

  it("sseSplit keeps the unfinished line", () => {
    expect(sseSplit("data: 1\n\ndata: {\"a\"")).toEqual({ payloads: ["1"], rest: "data: {\"a\"" });
  });
});

// ── THE CARD SHOWS THE PRODUCT'S CURRENT PHOTO ───────────────────────────────
// Until 4 Oct the card showed a copy of the photo kept on the queue item
// (item.originalUrl), made when the item entered New. A photo replaced in admin
// was never shown, and Junid could approve against an out-of-date picture.
describe("the Original shown is the product's current photo — never the item's old copy", () => {
  const OLD = "https://s/o/products%2Fp1%2Fphoto.jpg?token=old", NEW = "https://s/o/products%2Fp1%2Fphoto.jpg?token=new";
  const originalSrc = (tree, pid) => byId(card(tree, pid), "original-photo")[0].findAll((n) => n.type === "img")[0].props.src;

  it("the server's sourceUrl is shown even when the item still carries the old copy", async () => {
    const tree = await render(fakeApi([bare(1, { originalUrl: OLD, sourceUrl: NEW, product: { name: "Item 1", stockPrice: 300, photoUrl: NEW } })]));
    expect(originalSrc(tree, P(1))).toBe(NEW);
  });

  it("the photo is changed in admin → the next refresh shows the new one", async () => {
    vi.useFakeTimers();
    let photo = OLD;
    const api = fakeApi([], { list: vi.fn(async (tab) => ({ tab, items: [bare(1, { originalUrl: OLD, sourceUrl: photo, product: { name: "Item 1", stockPrice: 300, photoUrl: photo } })], total: 1, tabCounts: { new: 1, done: 0 }, groupCounts: { sneakers: 1, clothing: 0 } })) });
    const tree = await render(api);
    expect(originalSrc(tree, P(1))).toBe(OLD);
    photo = NEW;                                                   // staff replace the photo in admin
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(originalSrc(tree, P(1))).toBe(NEW);
  });

  it("saving a price never puts an old photo back: the Original stays the current one before and after the write", async () => {
    const d = deferred();
    const api = fakeApi([withPhoto(1, { originalUrl: OLD, sourceUrl: NEW })], { savePrices: vi.fn(() => d.promise) });
    const tree = await render(api);
    const input = card(tree, P(1)).findAll((n) => n.type === "input" && n.props["aria-label"] === "Retail price (R)")[0];
    await act(async () => { input.props.onChange({ target: { value: "450" } }); });
    await tap(btn(card(tree, P(1)), "Save"));
    expect(originalSrc(tree, P(1))).toBe(NEW);
    await settle(() => d.resolve({ ok: true, count: 1 }));
    expect(originalSrc(tree, P(1))).toBe(NEW);
    // …and a refused save (rollback) does not either.
    const api2 = fakeApi([withPhoto(1, { originalUrl: OLD, sourceUrl: NEW })], { savePrices: vi.fn(async () => ({ ok: false, error: "refused" })) });
    const tree2 = await render(api2);
    const input2 = card(tree2, P(1)).findAll((n) => n.type === "input" && n.props["aria-label"] === "Retail price (R)")[0];
    await act(async () => { input2.props.onChange({ target: { value: "450" } }); });
    await tap(btn(card(tree2, P(1)), "Save"));
    await settle(() => {});
    expect(originalSrc(tree2, P(1))).toBe(NEW);
  });

  it("Use this one, ❤ and a finished generation leave the Original on the current photo", async () => {
    const landed = { pid: P(1), status: "ready", enqueuedAt: 1, name: "Item 1", originalUrl: OLD, sourceUrl: NEW, currentGen: "g9", generatedUrl: "https://x/g9.jpg", generations: { g9: GEN("g9", 9) } };
    const api = fakeApi([withPhoto(1, { originalUrl: OLD, sourceUrl: NEW })], { generate: vi.fn(async (pid) => ({ ok: true, pid, seconds: 30, costZar: 2.3, item: landed })) });
    const tree = await render(api);
    await tap(btn(byId(card(tree, P(1)), "earlier-generations")[0], "Use this one"));
    await tap(byId(byId(card(tree, P(1)), "main-meta")[0], "love")[0]);
    await settle(() => {});
    expect(originalSrc(tree, P(1))).toBe(NEW);
    await tap(btn(card(tree, P(1)), "Regenerate"));
    await pickLook(tree); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await settle(() => {}); await settle(() => {});
    expect(originalSrc(tree, P(1))).toBe(NEW);
    expect(byId(card(tree, P(1)), "main-photo")[0].findAll((n) => n.type === "img")[0].props.src).toBe("https://x/g9.jpg");
  });

  it("a photo made from the OLD product photo carries a small grey note only — Approve stays on (19 Nov 2026)", async () => {
    const tree = await render(fakeApi([withPhoto(1, { sourceUrl: NEW, sourceChanged: true }), withPhoto(2, { sourceUrl: NEW })]));
    expect(label(byId(card(tree, P(1)), "source-changed")[0]).trim()).toBe("made from the old product photo");
    expect(byId(card(tree, P(2)), "source-changed")).toHaveLength(0);
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(false);
    expect(btn(card(tree, P(1)), "Regenerate").props.disabled).toBe(false);
    await tap(btn(card(tree, P(1)), "Approve"));
    expect(cards(tree)).not.toContain(P(1));
  });

  it("an earlier photo made from the old product photo keeps 'Use this one' — the note is information only", async () => {
    const tree = await render(fakeApi([withPhoto(1, { sourceUrl: NEW, staleGens: ["g1"] })]));
    const strip = byId(card(tree, P(1)), "earlier-generations")[0];
    expect(btn(strip, "Use this one").props.disabled).toBe(false);
    expect(label(byId(strip, "stale-gen")[0])).toBe("made from the old product photo");
    // The current photo (g2) is fine: it can be approved.
    expect(btn(card(tree, P(1)), "Approve").props.disabled).toBe(false);
  });

  it("an APPROVED generated photo is untouched: on Done the photo shown is the generated one and the Original is the staff photo it replaced", async () => {
    const done = withPhoto(1, { status: "done", approvedAt: 5, originalUrl: OLD, sourceUrl: OLD, generatedUrl: "https://x/g2.jpg", product: { name: "Item 1", stockPrice: 300, photoUrl: "https://x/g2.jpg", photoUrlOriginal: OLD }, sourceChanged: true });
    const tree = await render(fakeApi([], { list: vi.fn(async (tab) => ({ tab, items: tab === "done" ? [done] : [], tabCounts: { new: 0, done: 1 } })) }), "done");
    expect(originalSrc(tree, P(1))).toBe(OLD);
    expect(byId(card(tree, P(1)), "main-photo")[0].findAll((n) => n.type === "img")[0].props.src).toBe("https://x/g2.jpg");
    // The "changed since" note is for the New tab only: what is approved is approved.
    expect(byId(card(tree, P(1)), "source-changed")).toHaveLength(0);
  });

  it("sourceUrlOf: the item's old copy comes LAST (only when an older server sent nothing else)", () => {
    expect(view.sourceUrlOf({ originalUrl: OLD, sourceUrl: NEW })).toBe(NEW);
    expect(view.sourceUrlOf({ originalUrl: OLD, product: { photoUrl: NEW } })).toBe(NEW);
    expect(view.sourceUrlOf({ originalUrl: OLD, product: { photoUrl: "https://x/gen.jpg", photoUrlOriginal: NEW } })).toBe(NEW);
    expect(view.sourceUrlOf({ originalUrl: OLD })).toBe(OLD);
    expect(view.sourceUrlOf({})).toBeNull();
  });
});

describe("footwear placed on the fixed backdrop: Gemini's own photo is kept as a thumbnail", () => {
  it("a corrected photo shows the thumbnail of what Gemini made before it; a photo that was not corrected shows none, and says why", async () => {
    const fixed = withPhoto(1, { generations: { g1: GEN("g1", 1, { corrected: true, uncorrected: { url: "https://x/g1-uncorrected.jpg", path: "p/g1-uncorrected.jpg" } }) } });
    const kept = withPhoto(2, { generations: { g1: GEN("g1", 1, { corrected: false, note: "Not placed on your backdrop — no shoe was found standing on the pedestal. The photo shown is Gemini's own, so its pedestal and background are not your fixed plate; tap Regenerate to try again." }) } });
    const tree = await render(fakeApi([fixed, kept, withPhoto(3)]));
    const thumb = byId(card(tree, P(1)), "uncorrected");
    expect(thumb).toHaveLength(1);
    expect(thumb[0].props.href).toBe("https://x/g1-uncorrected.jpg");
    expect(thumb[0].findAll((n) => n.type === "img")[0].props.src).toBe("https://x/g1-uncorrected.jpg");
    expect(thumb[0].findAll((n) => n.type === "span")[0].children.join("")).toBe("Shoe and box placed on your fixed backdrop. This is Gemini's photo before that.");
    expect(byId(card(tree, P(2)), "uncorrected")).toHaveLength(0);
    expect(label(byId(card(tree, P(2)), "gen-note")[0])).toMatch(/^Not placed on your backdrop — /);
    // Clothing, and older footwear photos, show neither.
    expect(byId(card(tree, P(3)), "uncorrected")).toHaveLength(0);
    expect(byId(card(tree, P(3)), "gen-note")).toHaveLength(0);
  });
});

describe("the pause switches (Junid, 8 Oct)", () => {
  const listWith = (items, pause, canPause) => vi.fn(async (tab) => ({ tab, items: tab === "new" ? items : [], total: items.length, tabCounts: { new: items.length, done: 0 }, groupCounts: { sneakers: items.length, clothing: 0 }, defaultMethod: "full", pause, canPause }));
  it("everyone sees the state; only Junid gets the switches; a flip shows what the server answers", async () => {
    const api = fakeApi([bare(1)], { list: listWith([bare(1)], { generation: true, posting: true }, true), pause: vi.fn(async (which, paused) => ({ ok: true, which, paused, pause: { generation: which === "generation" ? paused : true, posting: which === "posting" ? paused : true } })) });
    const tree = await render(api);
    expect(label(byId(tree.root, "pause-generation-state")[0])).toBe("Paused");
    expect(label(byId(tree.root, "pause-posting-state")[0])).toBe("Paused");
    const switches = tree.root.findAll((n) => n.props && n.props.role === "switch");
    expect(switches.map((s) => s.props["aria-label"])).toEqual(["New Arrivals generation: resume", "WhatsApp posting: resume"]);
    // Generate shows Paused and is off.
    const gen = btn(card(tree, P(1)), "Generation paused");
    expect(gen.props.disabled).toBe(true);
    await tap(switches[0]);
    await settle(() => {});
    expect(api.pause).toHaveBeenCalledWith("generation", false);
    expect(label(byId(tree.root, "pause-generation-state")[0])).toBe("On");
    expect(label(byId(tree.root, "pause-posting-state")[0])).toBe("Paused");
    expect(btn(card(tree, P(1)), "Generate").props.disabled).toBe(false);
  });
  it("not Junid: the state is shown, no switch is offered, and Generate is Paused", async () => {
    const api = fakeApi([bare(1)], { list: listWith([bare(1)], { generation: true, posting: false }, false) });
    const tree = await render(api);
    expect(label(byId(tree.root, "pause-generation-state")[0])).toBe("Paused");
    expect(label(byId(tree.root, "pause-posting-state")[0])).toBe("On");
    expect(tree.root.findAll((n) => n.props && n.props.role === "switch")).toHaveLength(0);
    expect(btn(card(tree, P(1)), "Generation paused").props.disabled).toBe(true);
    expect(api.generate).not.toHaveBeenCalled();
  });
  it("a refused flip leaves the state as it was and says why", async () => {
    const api = fakeApi([bare(1)], { list: listWith([bare(1)], { generation: false, posting: false }, true), pause: vi.fn(async () => { throw refusal("Only Junid can pause or resume."); }) });
    const tree = await render(api);
    await tap(tree.root.findAll((n) => n.props && n.props.role === "switch")[1]);
    await settle(() => {});
    expect(label(byId(tree.root, "pause-posting-state")[0])).toBe("On");
    expect(lastToast(tree)).toMatch(/Not changed — Only Junid can pause or resume/);
  });
});

describe("the live card (19 Nov 2026): dates, Use current photo, Approved tab, Post all", () => {
  it("every card shows its upload date before any generation", async () => {
    const tree = await render(fakeApi([bare(1, { uploadedAt: Date.UTC(2026, 10, 12, 9) })]));
    expect(label(byId(card(tree, P(1)), "uploaded")[0])).toBe("Uploaded 12 Nov");
  });
  it("Use current photo approves at once with no generation; blocked only by no stock price, in words", async () => {
    const useCurrent = vi.fn(async (pid) => ({ approved: [pid], skipped: [] }));
    const api = fakeApi([bare(1, { product: { name: "Item 1", stockPrice: 300, photoUrl: "https://x/o1.jpg" } }), bare(2, { product: { name: "Item 2", photoUrl: "https://x/o2.jpg" } })], { useCurrent });
    const tree = await render(api);
    expect(byId(card(tree, P(2)), "use-current")[0].props.disabled).toBe(true);
    expect(label(byId(card(tree, P(2)), "approve-note")[0])).toMatch(/No stock price on this product yet/);
    await tap(byId(card(tree, P(1)), "use-current")[0]);
    expect(cards(tree)).toEqual([P(2)]);
    expect(useCurrent).toHaveBeenCalledWith(P(1));
    expect(api.generate).not.toHaveBeenCalled();
  });
  it("Approved: price, Un-approve, and Post all disabled with the exact reason; Preview shows the plan", async () => {
    const appr = withPhoto(1, { status: "approved", approvedAt: 5, product: { name: "Item 1", stockPrice: 450 } });
    const unapprove = vi.fn(async () => ({ ok: true, status: "ready" }));
    const postAll = vi.fn(async () => ({ dryRun: true, photos: 1, posts: [{ division: "footwear", price: 450, part: 1, of: 1, count: 1 }], skipped: [] }));
    const list = vi.fn(async (tab) => ({ tab, items: tab === "approved" ? [appr] : [], total: 1, tabCounts: { new: 0, approved: 1, done: 0 }, canPause: true,
      postAll: { block: "Not ready to post: macOS Accessibility is not on for MarathonPoster" } }));
    const tree = await render(fakeApi([], { list, unapprove, postAll }), "approved");
    expect(label(byId(card(tree, P(1)), "approved-price")[0])).toBe("R450 for the groups");
    expect(byId(tree.root, "post-all-button")[0].props.disabled).toBe(true);
    expect(label(byId(tree.root, "post-all-block")[0])).toBe("Not ready to post: macOS Accessibility is not on for MarathonPoster");
    await tap(byId(tree.root, "post-preview")[0]);
    await settle(() => {});
    expect(postAll).toHaveBeenCalledWith({ dryRun: true });
    expect(text(tree)).toContain("Footwear · R450 · 1 item");
    await tap(byId(card(tree, P(1)), "unapprove")[0]);
    expect(unapprove).toHaveBeenCalledWith(P(1));
    expect(cards(tree)).toEqual([]);
    // The counts move from Approved (not New) to New.
    expect(tabLabels(tree)).toEqual(["New 1", "Approved 0", "Done 0"]);
  });
});

// ─── THE STAGE PIPELINE on the card (Junid, 2 Dec 2026) ──────────────────────
describe("the stage pipeline on the New Arrivals card", () => {
  const stagesApi = (over = {}) => ({ local: () => ({ v: 1, stages: [{ stage: "gemini", enabled: true, options: {} }, { stage: "ironing", enabled: false, options: {} }, { stage: "ghost", enabled: false, options: {} }] }), status: vi.fn(async () => ({ connected: true, modes: { trial: true, live: true }, config: null })), save: vi.fn((c) => c), ...over });
  const order = (p) => p.stages.filter((s) => s.enabled).map((s) => s.stage);

  it("Generate opens the stage sheet (not the old chooser); Gemini alone sends today's pipeline", async () => {
    const api = fakeApi([bare(1)], { stages: stagesApi() });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    expect(byId(tree.root, "stage-ask")).toHaveLength(1);
    expect(byId(tree.root, "look-ask")).toHaveLength(0);
    expect(api.generate).not.toHaveBeenCalled(); // nothing is generated until Generate on the sheet
    await pickLook(tree);
    const opts = api.generate.mock.calls[0][1];
    expect(opts.look).toBe("marathon");
    expect(order(opts.pipeline)).toEqual(["gemini"]);
    expect(api.stages.save).not.toHaveBeenCalled(); // nothing is remembered between sheets (3 Dec 2026)
  });

  it("the order set on the sheet is the pipeline that is sent: Ironing → Gemini", async () => {
    const api = fakeApi([bare(1)], { stages: stagesApi() });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    // The tiles: Gemini off, Ironing on (1), Gemini on again (2).
    await tap(byId(tree.root, "stage-tile-gemini")[0]);
    await tap(byId(tree.root, "stage-tile-ironing")[0]);
    await tap(byId(tree.root, "stage-tile-gemini")[0]);
    await pickLook(tree);
    expect(order(api.generate.mock.calls[0][1].pipeline)).toEqual(["ironing", "gemini"]);
  });

  it("Cancel on the sheet generates nothing", async () => {
    const api = fakeApi([bare(1)], { stages: stagesApi() });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await tap(byId(tree.root, "stage-cancel")[0]);
    expect(api.generate).not.toHaveBeenCalled();
    expect(byId(tree.root, "stage-ask")).toHaveLength(0);
  });

  it("with no Photoroom key the sheet still generates with Gemini alone", async () => {
    const api = fakeApi([bare(1)], { stages: stagesApi({ status: vi.fn(async () => ({ connected: false, modes: { trial: false, live: false }, config: null })) }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    expect(label(byId(tree.root, "stage-hint-ironing")[0])).toBe("Not connected");
    await pickLook(tree);
    expect(order(api.generate.mock.calls[0][1].pipeline)).toEqual(["gemini"]);
  });

  it("a photo made by a chain shows the final photo and a strip of every stage's photo, labelled by stage", async () => {
    const chained = withPhoto(1);
    const id = chained.currentGen;
    chained.generations[id] = { ...chained.generations[id], pipeline: "Ironing → Gemini → Ghost", stages: [
      { stage: "ironing", ok: true, ms: 9000, url: "https://x/s1.jpg" }, { stage: "gemini", ok: true, ms: 40000, url: "https://x/s2.jpg" }, { stage: "ghost", ok: true, ms: 12000, url: chained.generations[id].url },
    ] };
    const tree = await render(fakeApi([chained, withPhoto(2)]));
    const strip = byId(card(tree, P(1)), "gen-stages")[0];
    expect(strip.findAll((n) => n.type === "a").map((a) => [a.props["data-stage"], a.props.href])).toEqual([["ironing", "https://x/s1.jpg"], ["gemini", "https://x/s2.jpg"], ["ghost", chained.generations[id].url]]);
    expect(JSON.stringify(tree.toJSON())).toContain("Stages: Ironing → Gemini → Ghost");
    expect(strip.findAll((n) => n.type === "img").map((i) => i.props.alt)).toEqual(["After Ironing", "After Gemini", "After Ghost"]);
    // The main photo is still the generation's own (the final stage's) — Approve applies only that.
    expect(byId(card(tree, P(1)), "main-photo")[0].findAll((n) => n.type === "img")[0].props.src).toBe(chained.generations[id].url);
    // A Gemini-alone photo has no strip.
    expect(byId(card(tree, P(2)), "gen-stages")).toHaveLength(0);
  });

  it("while a chain works, each finished stage's photo joins the card", async () => {
    const d = deferred();
    let onEvent;
    const api = fakeApi([bare(1)], { stages: stagesApi(), generate: vi.fn((pid, opts) => { onEvent = opts.onEvent; return d.promise; }) });
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await pickLook(tree);
    expect(byId(card(tree, P(1)), "live-stages")).toHaveLength(0);
    await act(async () => { onEvent({ type: "status", text: "Stage 2 of 2 — Gemini…" }); onEvent({ type: "stage", index: 0, total: 2, stage: "ironing", url: "https://x/s1.jpg" }); });
    const strip = byId(card(tree, P(1)), "live-stages")[0];
    expect(strip.findAll((n) => n.type === "a").map((a) => a.props["data-stage"])).toEqual(["ironing"]);
    expect(label(byId(card(tree, P(1)), "live-status")[0])).toBe("Stage 2 of 2 — Gemini…");
    await act(async () => { d.resolve({ ok: true, pid: P(1), seconds: 50, costZar: 4.5, item: {} }); });
  });

  it("a chain that failed half-way: the stage's own error, and what it had made is still there to view — never as the item's photo", async () => {
    const failed = bare(1, { lastAttempt: { at: 50, failed: true, reason: "Ghost mannequin failed: Photoroom had a fault (500) twice — tap Generate again", stages: [
      { stage: "gemini", ok: true, ms: 40000, url: "https://x/s1.jpg" }, { stage: "ghost", ok: false, ms: 900, error: "Photoroom 500" },
    ] } });
    const tree = await render(fakeApi([failed]));
    const c = card(tree, P(1));
    const strip = byId(c, "failed-stages")[0];
    expect(strip.findAll((n) => n.type === "a").map((a) => [a.props["data-stage"], a.props.href])).toEqual([["gemini", "https://x/s1.jpg"]]);
    expect(JSON.stringify(tree.toJSON())).toContain("Ghost mannequin failed: Photoroom had a fault (500) twice");
    expect(btn(c, "Approve")).toBeUndefined(); // nothing to approve: the failed chain's photo is not the item's
    expect(view.failedStagesOf(failed).photos).toHaveLength(1);
    // Once a newer photo has landed the failed chain's strip is gone.
    const later = withPhoto(1, { lastAttempt: failed.lastAttempt });
    later.generations[later.currentGen].at = 60;
    expect(view.failedStagesOf(later)).toBe(null);
    expect(view.stageStripOf({ stages: [{ stage: "gemini", url: "u" }] })).toEqual([]);
    expect(view.madeTag({ provider: "photoroom", method: "full" })).toBe("Photoroom");
  });
});

describe("review fixes (PR #1056)", () => {
  it("a server that ignored the chain (older than the pipeline) is said so — never passed off as the chain", async () => {
    const stages = { local: () => ({ v: 1, stages: [{ stage: "gemini", enabled: true, options: {} }, { stage: "ironing", enabled: false, options: {} }, { stage: "ghost", enabled: false, options: {} }] }), status: vi.fn(async () => ({ connected: true, modes: { trial: true, live: true }, config: null })), save: vi.fn((c) => c) };
    const api = fakeApi([bare(1)], { stages }); // the fake answers with no `ran`
    const tree = await render(api);
    await tap(btn(card(tree, P(1)), "Generate"));
    await tap(byId(tree.root, "stage-tile-ironing")[0]);
    await pickLook(tree);
    await act(async () => {});
    expect(JSON.stringify(tree.toJSON())).toContain("Only Gemini ran");
  });
});

describe("a photo made on the Trial key is a photo like any other (Junid, 3 Dec 2026 — the 2 Dec lock is reversed)", () => {
  // As the four trial runs of 3 Dec were stored: on the item's generations, never made its photo.
  const trialItem = () => bare(1, { generations: { gT: { url: "https://x/trial.jpg", at: 900, code: "G-0441", costZar: 46.43, trial: true, photoroomMode: "trial", pipeline: "Ironing → Gemini", stages: [{ stage: "ironing", ok: true, url: "https://x/s1.jpg" }, { stage: "gemini", ok: true, url: "https://x/trial.jpg" }] } } });
  it("an EARLIER trial photo is on the card with the others: its thumbnail, what it cost, 'Use this one', every stage's photo — and no trial badge", async () => {
    const tree = await render(fakeApi([trialItem()]));
    const json = JSON.stringify(tree.toJSON());
    expect(byId(tree.root, "trial-badge")).toHaveLength(0);
    expect(byId(tree.root, "trial-results")).toHaveLength(0);
    expect(json).not.toMatch(/not for use|Can't be used/);
    expect(byId(tree.root, "gen-thumb")).toHaveLength(1);
    expect(label(byId(tree.root, "gen-cost")[0])).toMatch(/Ironing → Gemini · .*R46\.43/);
    expect(json).toContain("Use this one");
    const stages = byId(tree.root, "earlier-stages");
    expect(stages).toHaveLength(1);
    expect(stages[0].findAllByType("img").map((n) => n.props.src)).toEqual(["https://x/s1.jpg", "https://x/trial.jpg"]);
  });
  it("EVERY thumbnail opens the full-screen viewer, which goes through every photo of that generation", async () => {
    const tree = await render(fakeApi([trialItem()]));
    expect(byId(tree.root, "photo-viewer")).toHaveLength(0);
    await tap(byId(tree.root, "gen-thumb")[0]);
    expect(byId(tree.root, "photo-viewer")).toHaveLength(1);
    // The photo itself first (the final), then round to the stage before it.
    expect(byId(tree.root, "photo-viewer-image")[0].props.src).toBe("https://x/trial.jpg");
    expect(label(byId(tree.root, "photo-viewer-label")[0])).toMatch(/G-0441 · 2\. Gemini · final · 2 of 2/);
    await tap(byId(tree.root, "photo-viewer-next")[0]);
    expect(byId(tree.root, "photo-viewer-image")[0].props.src).toBe("https://x/s1.jpg");
    expect(label(byId(tree.root, "photo-viewer-label")[0])).toMatch(/1\. Ironing · 1 of 2/);
    await tap(byId(tree.root, "photo-viewer-prev")[0]);
    expect(byId(tree.root, "photo-viewer-image")[0].props.src).toBe("https://x/trial.jpg");
    await tap(byId(tree.root, "photo-viewer-close")[0]);
    expect(byId(tree.root, "photo-viewer")).toHaveLength(0);
    // A stage's own thumbnail opens the viewer AT that stage.
    const first = byId(tree.root, "earlier-stages")[0].findAllByType("a")[0];
    await act(async () => { first.props.onClick({ preventDefault() {} }); });
    expect(byId(tree.root, "photo-viewer-image")[0].props.src).toBe("https://x/s1.jpg");
  });
  it("it can be picked and loved like any photo; one stored before 3 Dec is not shown big until he picks it", () => {
    const item = trialItem();
    const gen = view.generationsOf(item)[0];
    expect(view.isTrial(gen)).toBe(false);
    expect(view.canPick(item, gen)).toBe(true);
    expect(view.canLove("new", gen)).toBe(true);
    expect(view.currentGenId(item)).toBe(null);
    // Once it IS the item's photo (picked, or made after 3 Dec) it is the one shown big.
    expect(view.currentGenId({ ...item, currentGen: "gT" })).toBe("gT");
    expect(view.viewerPhotosOf(gen).map((p) => p.url)).toEqual(["https://x/s1.jpg", "https://x/trial.jpg"]);
    expect(view.viewerPhotosOf({ url: "https://x/a.jpg" })).toEqual([{ url: "https://x/a.jpg", label: "Final photo" }]);
  });
});
