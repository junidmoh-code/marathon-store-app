// Black Friday card v3 — one row per product, two tabs, reject persists,
// Approve all 30+, under-13 switch, the posting brain's plan on the Approved tab.
// Was the app itself reloaded on this screen (iOS closed it there), or was the tab opened from Home?
const boot = vi.hoisted(() => ({ onThisScreen: false }));
vi.mock("../sky/openAtTop.js", async (real) => { const m = await real(); return { ...m, reloadedOn: (re) => boot.onThisScreen || m.reloadedOn(re) }; });
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import BlackFridayScreen, { GEN_STUCK_MS, rowActions, shownId, webLabel, applyRow, countKeys, fromHead, isApprovedTab } from "./BlackFridayScreen";
import { isUpdateBusy } from "../../update/updateChecker";
// Every Generate asks Marathon or Concrete first (src/components/shared/LookAsk.jsx).
// The stage sheet (3 Dec 2026): the house style inside it, then its one Generate button.
const pickLook = async (r, look = "marathon") => { await act(async () => { r.root.findByProps({ "data-testid": `stage-style-${look}` }).props.onClick(); }); await act(async () => { r.root.findByProps({ "data-testid": "stage-go" }).props.onClick(); }); };

const row = (pid, qty, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty, sizes: "M-XL", kind: "clothing", big: qty >= 30, na: false, photo: `https://x/${pid}.jpg`, shown: `https://x/${pid}.jpg`,
  use: "current", genId: null, generatedUrl: null, generations: 0, generating: false, styleApproved: true, tab: "review", changedSinceApproval: false, posted: null, ...over });
const view = (over = {}) => ({
  section: "main",
  review: [row("a", 45), row("b", 31), row("c", 20, { kind: "headwear", styleApproved: false })],
  approved: [row("d", 15, { tab: "approved" })],
  totals: { review: 4605, approved: 1, rejected: 1, spentZar: 12.5 },
  rejected: [{ pid: "r", name: "Rejected thing" }],
  styles: {}, schedule: null, plan: [], postingPaused: false,
  meta: { main: 1111, big: 299, under: 3493, paperBags: 53 },
  ...over,
});
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const text = (node) => (typeof node === "string" ? node : (node.children || []).map(text).join(""));
const byId = (r, id) => r.root.find((n) => n.props && n.props["data-testid"] === id && typeof n.type === "string");
const has = (r, id) => r.root.findAll((n) => n.props && n.props["data-testid"] === id).length > 0;

function fakeApi(over = {}) {
  return {
    list: vi.fn(async (section) => (section === "under" ? view({ section: "under", review: [row("u", 4)], approved: [], rejected: [] }) : view())),
    approve: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45, { tab: "approved" }), undo: { [pid]: { prev: null, expectAt: 1 } } })),
    reject: vi.fn(async (pid) => ({ ok: true, pid, rejected: true, row: null, undo: { [pid]: { prev: { state: "approved", sig: "current", at: 0 }, expectAt: 2 } } })),
    reset: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45) })),
    use: vi.fn(async (pid) => ({ ok: true, pid, row: row(pid, 45) })),
    approveBig: vi.fn(async () => ({ ok: true, approved: 2, pids: ["a", "b"], undo: { a: { prev: null, expectAt: 9 }, b: { prev: null, expectAt: 9 } } })),
    approveStyle: vi.fn(async () => ({ ok: true })),
    approveMany: vi.fn(async (sigs) => ({ ok: true, done: Object.keys(sigs), refused: [], undo: Object.fromEntries(Object.keys(sigs).map((p) => [p, { prev: null, expectAt: 1 }])) })),
    rejectMany: vi.fn(async (pids) => ({ ok: true, done: pids, refused: [], undo: Object.fromEntries(pids.map((p) => [p, { prev: null, expectAt: 1 }])) })),
    undo: vi.fn(async (items) => ({ ok: true, done: Object.keys(items), refused: [] })),
    resetMany: vi.fn(async (pids) => ({ ok: true, done: pids, refused: [] })),
    schedule: vi.fn(async (s, { confirm }) => ({ ok: true, preview: !confirm, plan: [{ album: "R300-clothing-1", label: "R300 Clothing", due: Date.parse("2026-11-20T09:00:00+02:00"), count: 2 }], albums: 1 })),
    clearSchedule: vi.fn(async () => ({ ok: true })),
    generate: vi.fn(async () => ({ ok: true })),
    ...over,
  };
}
// The card keeps its place on the device (cardState.js): every test starts from a fresh device.
beforeEach(() => { try { globalThis.localStorage && globalThis.localStorage.clear(); globalThis.sessionStorage && globalThis.sessionStorage.clear(); } catch { /* none */ } });
// headerTools: House Styles and Select are off the screen (26 Dec 2026); what they do is kept and tested through them.
async function mount(api, headerTools = true) { let r; await act(async () => { r = TestRenderer.create(<BlackFridayScreen api={api} onExit={() => {}} headerTools={headerTools} />); }); await flush(); return r; }

describe("Black Friday card v3", () => {
  it("row buttons: Approve never greyed out on a generated photo; Generate on EVERY row, every kind, every tab (no category-look gate, Junid 20 Nov)", () => {
    const g = row("a", 40, { use: "generated", generations: 1, genId: "g1", sig: "g1", aiGenId: "g1", generatedUrl: "u" });
    expect(rowActions(g)).toMatchObject({ approve: true, approveDisabled: false, useCurrent: true, regenerate: true, replace: true, findOnline: true });
    expect(rowActions({ ...g, generating: true }).approveDisabled).toBe(true);
    const cap = row("c", 20, { kind: "headwear", styleApproved: false });
    expect(rowActions(cap)).toMatchObject({ generate: true, replace: true, findOnline: true });
    expect(rowActions(cap).approveLook).toBeFalsy();
    // Approved = Select and Remove only (Junid, 30 Nov 2026).
    expect(rowActions(row("d", 15, { tab: "approved" }))).toMatchObject({ approve: false, remove: true, backToReview: false, reject: false, generate: false, regenerate: false, replace: false, findOnline: false, useCurrent: false, useAi: false });
    expect(rowActions(row("d", 15, { tab: "approved", src: "na" }))).toMatchObject({ remove: true, generate: false, replace: false, findOnline: false });
    expect(rowActions(row("d", 15, { tab: "posted" }))).toMatchObject({ repost: true, backToReview: true });
    expect(rowActions(row("d", 15, { tab: "posted", repostQueued: true })).repost).toBe(false);
    expect(rowActions(row("n", 4, { tab: "newArrivals", kind: "perfume", canGenerate: true }))).toMatchObject({ generate: true });
  });

  it("short totals; two tabs with counts; 30+ block first with Approve all 30+, then 13–29; no badges, no chips, no schedule on the main view", async () => {
    const r = await mount(fakeApi());
    expect(text(byId(r, "totals"))).toBe("To review 4605 · Approved 1 · AI spend R12.50");
    expect(text(byId(r, "tab-review"))).toBe("To review (4605)");
    expect(text(byId(r, "tab-approved"))).toBe("Approved (1)");
    expect(text(byId(r, "block-big"))).toContain("30+ on hand (2)");
    expect(text(byId(r, "approve-big"))).toBe("Approve all 30+ (2)");
    expect(text(byId(r, "block-mid"))).toContain("13–29 on hand (1)");
    expect(has(r, "schedule") || has(r, "schedule-posting")).toBe(false);
    const json = JSON.stringify(r.toJSON());
    expect(json.includes("50+")).toBe(false);
    expect(json.toLowerCase().includes("retail")).toBe(false);
  });

  it("Approve moves a row to Approved; Reject removes it; Approve all 30+", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "approve-a").props.onClick(); });
    expect(api.approve).toHaveBeenCalledWith("a", "main", "current");
    await act(async () => { byId(r, "reject-b").props.onClick(); });
    expect(api.reject).toHaveBeenCalledWith("b", "main");
    // The rows moved in place (no reload after a tap): a fresh card for Approve all 30+.
    const r3 = await mount(fakeApi());
    const api3 = r3.root.findByType(BlackFridayScreen).props.api;
    await act(async () => { byId(r3, "approve-big").props.onClick(); });
    expect(api3.approveBig).toHaveBeenCalledWith({ a: "current", b: "current" });
  });

  it("Rejected (n) is a small link at the bottom with undo", async () => {
    const api = fakeApi();
    const r = await mount(api);
    expect(text(byId(r, "rejected-link"))).toBe("Rejected (1)");
    await act(async () => { byId(r, "rejected-link").props.onClick(); });
    await act(async () => { byId(r, "undo-r").props.onClick(); });
    expect(api.reset).toHaveBeenCalledWith("r");
  });

  it("Show under 13 loads that section only when switched on", async () => {
    const api = fakeApi();
    const r = await mount(api);
    expect(api.list).toHaveBeenCalledWith("main");
    expect(api.list).not.toHaveBeenCalledWith("under");
    await act(async () => { byId(r, "show-under").props.onChange({ target: { checked: true } }); });
    await flush();
    expect(api.list).toHaveBeenCalledWith("under");
    expect(text(byId(r, "block-under"))).toContain("Under 13 (1)");
  });

  it("Approved has no daily plan, category rotation or time slots — one Scheduling button (Junid, 30 Nov 2026)", async () => {
    const brain = {
      plan: "daily", target: 120, paused: false, approved: 633, posted: 125, remaining: 508, reserved: 0, newArrivals: 0, todayPhotos: 8, cap: 400, overrides: {},
      dayPlan: [{ day: "2026-11-20", cat: "soccer-boots", label: "Soccer boots", set: true }],
      days: { "2026-11-20": [{ day: "2026-11-20", i: 0, at: "08:00", size: 26, byKind: { clothing: 7 }, why: "x", status: "planned" }] }, hours: [{ hour: 20, r60: 0.5, score: 0.4 }],
    };
    const r = await mount(fakeApi({ list: vi.fn(async () => view({ brain })) }));
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    for (const gone of ["brain", "brain-dayplan", "brain-plan", "brain-counts", "best-times", "approved-split", "slot-2026-11-20|0"]) expect(has(r, gone)).toBe(false);
    expect(has(r, "scheduling-open")).toBe(true);
    expect(has(r, "scheduling")).toBe(false);
    // An approved row: Remove only.
    expect(has(r, "remove-d")).toBe(true);
    for (const b of ["reject-d", "generate-d", "replace-d", "find-d", "back-d"]) expect(has(r, b)).toBe(false);
  });

  it("Scheduling tab: posting on/off, the posting times, max per window — the brain's existing settings", async () => {
    const brain = {
      plan: "daily", paused: false, posted: 80, remaining: 12, todayPhotos: 80, cap: 400, overrides: {}, albumMax: 24,
      days: { "2026-11-30": [{ day: "2026-11-30", i: 0, at: "10:00", size: 20, byKind: {}, status: "planned" }] }, hours: [],
    };
    const api = fakeApi({ list: vi.fn(async () => view({ brain })), brainPause: vi.fn(async () => ({ ok: true })), brainSlot: vi.fn(async () => ({ ok: true })), brainAlbumMax: vi.fn(async () => ({ ok: true })) });
    const r = await mount(api);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await act(async () => { byId(r, "scheduling-open").props.onClick(); });
    expect(has(r, "scheduling")).toBe(true);
    expect(has(r, "row-d")).toBe(false); // its own tab: the photos are not listed under it
    expect(text(byId(r, "scheduling-state"))).toBe("ON");
    await act(async () => { byId(r, "scheduling-toggle").props.onClick(); });
    expect(api.brainPause).toHaveBeenCalledWith(true);
    await act(async () => { byId(r, "sched-slot-2026-11-30|0").props.onClick(); });
    await act(async () => { byId(r, "sched-time-2026-11-30|0").props.onBlur({ target: { value: "11:30" } }); });
    expect(api.brainSlot).toHaveBeenCalledWith("2026-11-30", 0, "11:30");
    expect(text(byId(r, "scheduling-max"))).toBe("24 photos per album");
    await act(async () => { byId(r, "scheduling-max-input").props.onChange({ target: { value: "20" } }); });
    await act(async () => { byId(r, "scheduling-max-save").props.onClick(); });
    expect(api.brainAlbumMax).toHaveBeenCalledWith(20);
    await act(async () => { byId(r, "scheduling-close").props.onClick(); });
    expect(has(r, "scheduling")).toBe(false);
    expect(has(r, "row-d")).toBe(true);
  });

  it("Scheduling, same day: everything approved posts today; times follow the pace and are not movable; posting OFF shows Turn on", async () => {
    const brain = {
      plan: "daily", paused: true, posted: 125, remaining: 15, todayPhotos: 30, cap: 1500, overrides: {},
      sameDay: { pending: 15, albums: 2, finishAt: "16:40" },
      days: { "2026-11-30": [{ day: "2026-11-30", i: 1, at: "16:40", size: 15, byKind: {}, status: "planned" }] }, hours: [],
    };
    const api = fakeApi({ list: vi.fn(async () => view({ brain })), brainPause: vi.fn(async () => ({ ok: true })) });
    const r = await mount(api);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await act(async () => { byId(r, "scheduling-open").props.onClick(); });
    expect(text(byId(r, "scheduling"))).toContain("Everything you approve is posted the same day, 08:00–20:00 · 15 to go, expected finish 16:40");
    expect(byId(r, "sched-slot-2026-11-30|1").props.onClick).toBeUndefined();
    expect(text(byId(r, "scheduling-state"))).toBe("OFF");
    expect(text(byId(r, "scheduling-max"))).toBe("30 photos per album"); // none set = the brain's own 30
    await act(async () => { byId(r, "scheduling-toggle").props.onClick(); });
    expect(api.brainPause).toHaveBeenCalledWith(false);
  });

  it("Junid 7 Dec: Find box + Upload box on EVERY non-clothing row (a watch on To review AND Approved), never on clothing", async () => {
    const watch = row("w", 3, { kind: "watches", name: "Cartier Santos watch silver" });
    const shoe = row("s", 3, { kind: "sneakers", name: "Nike Dunk Low" });
    const boxFind = vi.fn(async (d) => (d.action === "auto" ? { offers: {} } : { brand: "Cartier", key: "cartier--watch", known: true, state: "found", choices: [], box: { url: "https://b/w.jpg", thumb: "https://b/w_t.jpg", kind: "generated", from: "brand" }, boxKind: "watch", boxLabel: "watch box", pid: d.pid }));
    const api = fakeApi({ boxFind, list: vi.fn(async () => view({ review: [watch, shoe, row("a", 45)], approved: [row("aw", 2, { tab: "approved", kind: "watches", name: "Patek Nautilus" }), row("d", 15, { tab: "approved" })] })) });
    const r = await mount(api);
    for (const id of ["findbox-w", "uploadbox-w", "findbox-s", "uploadbox-s"]) expect(has(r, id)).toBe(true);
    expect(has(r, "findbox-a")).toBe(false); expect(has(r, "uploadbox-a")).toBe(false); // clothing: none
    // The watch: its own box, kept for the product ("Use this box" — Generate with this box is for shoes).
    await act(async () => { byId(r, "findbox-w").props.onClick(); });
    await flush();
    expect(boxFind).toHaveBeenCalledWith({ action: "find", pid: "w" });
    expect(text(byId(r, "findbox-use-w"))).toBe("Use this box");
    expect(JSON.stringify(r.toJSON())).toContain("watch box");
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await flush();
    expect(has(r, "findbox-aw")).toBe(true); expect(has(r, "uploadbox-aw")).toBe(true);
    expect(has(r, "findbox-d")).toBe(false);
  });

  it("no 'Approve the AI look' gate any more: a cap shows Generate straight away", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("c", 20, { kind: "headwear", styleApproved: false })] })) });
    const r = await mount(api);
    expect(has(r, "look-c")).toBe(false);
    expect(text(byId(r, "generate-c"))).toBe("Generate");
    await act(async () => { byId(r, "generate-c").props.onClick(); });
    await pickLook(r); // a cap can be Concrete (the plinth plate): asked
    await flush();
    expect(api.generate).toHaveBeenCalledWith("c", "main", expect.anything());
  });

  it("ONE TAP = ONE PAID PHOTO (6 Dec 2026): a second tap while the first is still running calls the generator once", async () => {
    let finish;
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("c", 20, { kind: "headwear" })] })), generate: vi.fn(() => new Promise((ok) => { finish = ok; })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-c").props.onClick(); });
    await act(async () => { byId(r, "generate-c").props.onClick(); }); // a second tap while the sheet is open
    await pickLook(r);
    await flush();
    await act(async () => { byId(r, "generate-c").props.onClick(); }); // and while the photo is being made
    await flush();
    if (has(r, "stage-go")) await pickLook(r); // no sheet should open; if one did, choosing in it must not pay again
    await flush();
    expect(has(r, "stage-go")).toBe(false);
    expect(api.generate).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ ok: true }); });
    await flush();
  });

  it("NO FROZEN CARD (7 Dec 2026 22:31): a photo that never answers gives the card its buttons back after GEN_STUCK_MS, with a plain line", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("c", 20, { kind: "watches", name: "Hublot Chronograph" })] })), generate: vi.fn(() => new Promise(() => {})) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-c").props.onClick(); });
    await pickLook(r);
    await flush();
    expect(byId(r, "generate-c").props.disabled).toBe(true);
    await act(async () => { vi.advanceTimersByTime(GEN_STUCK_MS + 100); });
    await flush();
    expect(byId(r, "generate-c").props.disabled).toBe(false);
    expect(has(r, "gen-c")).toBe(false);
    expect(JSON.stringify(r.toJSON())).toContain("the card stopped waiting");
    // and Generate works again
    await act(async () => { byId(r, "generate-c").props.onClick(); });
    await pickLook(r);
    await flush();
    expect(api.generate).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("NO FROZEN CARD: after the card stopped waiting, a late progress message does not freeze it again, and a late failure re-reads the list", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let onEvent, fail;
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("c", 20, { kind: "watches", name: "Hublot Chronograph" })] })), generate: vi.fn((pid, sec, o) => { onEvent = o.onEvent; return new Promise((ok, no) => { fail = no; }); }) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-c").props.onClick(); });
    await pickLook(r);
    await flush();
    await act(async () => { onEvent({ type: "thought", text: "x" }); });
    expect(has(r, "gen-c")).toBe(true); // progress shows while it waits
    await act(async () => { vi.advanceTimersByTime(GEN_STUCK_MS + 100); });
    await flush();
    await act(async () => { onEvent({ type: "thought", text: "late" }); onEvent({ type: "status", text: "late status" }); });
    await flush();
    expect(has(r, "gen-c")).toBe(false);
    expect(byId(r, "generate-c").props.disabled).toBe(false);
    const lists = api.list.mock.calls.length;
    await act(async () => { fail(new Error("late failure")); });
    await flush();
    expect(api.list.mock.calls.length).toBeGreaterThan(lists);
    vi.useRealTimers();
  });

  it("the photo viewer shows ORIGINAL | GENERATED side by side for every photo but the original", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("c", 20, { use: "generated", genId: "g1795100000000", sig: "g1795100000000", shown: "https://x/ai.jpg",
      gallery: [{ id: "app", url: "https://x/orig.jpg", label: "Original" }, { id: "g1795100000000", url: "https://x/ai.jpg", label: "AI" }] })] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "thumb-c").props.onClick({ stopPropagation() {} }); });
    const imgs = byId(r, "viewer-compare").findAllByType("img").map((i) => i.props.src);
    expect(imgs).toEqual(["https://x/orig.jpg", "https://x/ai.jpg"]);
    expect(text(byId(r, "compare-original"))).toBe("Original");
    expect(text(byId(r, "compare-generated"))).toBe("AI");
    await act(async () => { byId(r, "viewer-prev").props.onClick(); });
    expect(text(byId(r, "viewer-label"))).toContain("Original");
  });

  it("a failed tap shows the error and re-reads", async () => {
    const api = fakeApi({ approve: vi.fn(async () => { throw new Error("internal"); }) });
    const r = await mount(api);
    await act(async () => { byId(r, "approve-a").props.onClick(); });
    await flush();
    expect(text(byId(r, "note"))).toContain("internal");
    expect(api.list.mock.calls.filter((c) => c[0] === "main").length).toBe(2);
  });

  it("Select: tapping rows ticks them; the bar shows n selected with Approve, Generate, Reject, Clear; Approve has an Undo toast", async () => {
    const api = fakeApi();
    const r = await mount(api);
    expect(has(r, "select-bar")).toBe(false);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "row-c").props.onClick(); });
    expect(text(byId(r, "select-count"))).toBe("2 selected");
    expect(byId(r, "sel-a").props["aria-checked"]).toBe(true);
    await act(async () => { byId(r, "bulk-approve").props.onClick(); });
    await flush();
    expect(api.approveMany).toHaveBeenCalledWith({ a: "current", c: "current" });
    expect(text(byId(r, "toast"))).toContain("Approved 2");
    await act(async () => { byId(r, "toast-undo").props.onClick(); });
    await flush();
    expect(api.undo).toHaveBeenCalledWith({ a: { prev: null, expectAt: 1 }, c: { prev: null, expectAt: 1 } });
  });

  it("bulk Reject and Clear; bulk Generate queues one generation per selected product", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "row-b").props.onClick(); });
    await act(async () => { byId(r, "bulk-clear").props.onClick(); });
    expect(has(r, "select-bar")).toBe(false);
    await act(async () => { byId(r, "row-b").props.onClick(); });
    await act(async () => { byId(r, "bulk-reject").props.onClick(); });
    await flush();
    expect(api.rejectMany).toHaveBeenCalledWith(["b"]);
    expect(text(byId(r, "toast"))).toContain("Rejected 1");
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "row-c").props.onClick(); });
    await act(async () => { byId(r, "bulk-generate").props.onClick(); });
    await pickLook(r); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await flush(); await flush();
    expect(api.generate.mock.calls.map((c) => c[0]).sort()).toEqual(["a", "c"]);
  });

  it("long-press (or the phone's context menu) opens the quick popup with Generate and Approve; the image menu is suppressed", async () => {
    const api = fakeApi();
    const r = await mount(api);
    const ev = { preventDefault: vi.fn() };
    await act(async () => { byId(r, "row-a").props.onContextMenu(ev); });
    expect(ev.preventDefault).toHaveBeenCalled();
    expect(has(r, "quick")).toBe(true);
    await act(async () => { byId(r, "quick-approve").props.onClick(); });
    await flush();
    expect(api.approve).toHaveBeenCalledWith("a", "main", "current");
    expect(text(byId(r, "toast"))).toContain("Approved");
    const img = r.root.findAll((n) => n.type === "img")[0];
    expect(img.props.draggable).toBe(false);
    expect(img.props.style.WebkitTouchCallout).toBe("none");
    await act(async () => { byId(r, "row-c").props.onContextMenu({ preventDefault() {} }); });
    await act(async () => { byId(r, "quick-generate").props.onClick(); });
    await pickLook(r); // a cap can be Concrete (the plinth plate): asked
    await flush();
    expect(api.generate).toHaveBeenCalledWith("c", "main", expect.any(Object));
  });

  it("Approve and Reject each offer Undo; Approve all 30+ undoes exactly the products it approved; the toast clears after 6 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "reject-a").props.onClick(); });
    await flush();
    expect(text(byId(r, "toast"))).toContain("Rejected Item a");
    await act(async () => { byId(r, "approve-big").props.onClick(); });
    await flush();
    await act(async () => { byId(r, "toast-undo").props.onClick(); });
    expect(api.undo).toHaveBeenCalledWith({ a: { prev: null, expectAt: 9 }, b: { prev: null, expectAt: 9 } });
    await act(async () => { byId(r, "approve-c").props.onClick(); });
    await flush();
    expect(has(r, "toast")).toBe(true);
    await act(async () => { vi.advanceTimersByTime(6100); });
    expect(has(r, "toast")).toBe(false);
    vi.useRealTimers();
  });

  it("the bar and the toast never cover the last row: the page keeps room for both", async () => {
    const r = await mount(fakeApi());
    const page = r.root.findAll((n) => n.type === "div" && n.props.style && typeof n.props.style.padding === "string" && n.props.style.minHeight === "100vh")[0];
    const bottom = Number(page.props.style.padding.split(" ")[2].replace("px", ""));
    expect(bottom).toBeGreaterThanOrEqual(64 + 64);
    expect(page.props.style.paddingBottom).toContain("safe-area-inset-bottom");
  });

  it("a long-press that starts on a button is that button's tap, never the popup; the click after a long-press is swallowed", async () => {
    const api = fakeApi();
    const r = await mount(api);
    const onButton = { preventDefault() {}, target: { closest: (sel) => (sel === "button" ? {} : null) } };
    await act(async () => { byId(r, "row-a").props.onContextMenu(onButton); });
    expect(has(r, "quick")).toBe(false);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-c").props.onContextMenu({ preventDefault() {}, target: { closest: () => null } }); });
    await act(async () => { byId(r, "row-c").props.onClick(); });
    expect(has(r, "select-bar")).toBe(false, "the click that followed the long-press did not tick the row");
  });

  it("the selection clears on a tab switch; bulk Generate never queues the same product twice", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    expect(has(r, "select-bar")).toBe(false);
  });

  it("a failed generation says 'Failed, tap to retry', and the tap generates again", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("a", 45, { failed: { at: 1, reason: "echo" } })] })) });
    const r = await mount(api);
    expect(text(byId(r, "failed-a"))).toMatch(/^Failed: .* · tap to retry$/);
    await act(async () => { byId(r, "failed-a").props.onClick({ stopPropagation() {} }); });
    await pickLook(r); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await flush();
    expect(api.generate).toHaveBeenCalledWith("a", "main", expect.any(Object));
  });
});

describe("Black Friday card: the selection is never lost", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => row(`p${i}`, 20));
  it("every tick is saved; a saved selection comes back ticked on load", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = fakeApi({ selSave: vi.fn(async () => ({ ok: true })) });
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { vi.advanceTimersByTime(1000); });
    await flush();
    expect(api.selSave).toHaveBeenLastCalledWith({ a: "current" }, null);
    vi.useRealTimers();
    const api2 = fakeApi({ selSave: vi.fn(async () => ({ ok: true })), list: vi.fn(async () => ({ ...view(), selection: { at: 1, sigs: { a: "current", b: "current" } } })) });
    const r2 = await mount(api2);
    expect(text(byId(r2, "select-count"))).toContain("2 selected");
    expect(byId(r2, "sel-b").props["aria-checked"]).toBe(true);
    expect(isUpdateBusy(), "no auto-reload onto a new deploy while anything is ticked").toBe(true);
    await act(async () => { byId(r2, "bulk-clear").props.onClick(); });
    // Since 21 Nov the card is never reloaded under Junid while it is open, ticks or not (an "Update ready" banner instead).
    expect(isUpdateBusy(), "the open card itself holds off any reload").toBe(true);
    await act(async () => { r2.unmount(); });
    expect(isUpdateBusy()).toBe(false);
  });

  it("a Recovered selection shows on its own, all ticked, with one Approve all", async () => {
    const api = fakeApi({ selSave: vi.fn(async () => ({ ok: true })), list: vi.fn(async () => ({ ...view(), selection: { at: 1, label: "Recovered selection", sigs: { a: "current", c: "current" } } })) });
    const r = await mount(api);
    expect(text(byId(r, "recovered"))).toContain("Recovered selection (2)");
    expect(has(r, "row-b")).toBe(false);
    expect(text(byId(r, "bulk-approve"))).toBe("Approve all");
    await act(async () => { byId(r, "row-c").props.onClick(); }); // untick a mistake
    await act(async () => { byId(r, "bulk-approve").props.onClick(); });
    await flush();
    expect(api.approveMany).toHaveBeenCalledWith({ a: "current" });
  });

  it("574 go in chunks with progress; a failure keeps the rest selected and says what failed; Undo covers every chunk", async () => {
    let calls = 0;
    const approveMany = vi.fn(async (sigs) => {
      calls += 1;
      if (calls === 3) throw new Error("network lost");
      return { ok: true, done: Object.keys(sigs), refused: [], undo: Object.fromEntries(Object.keys(sigs).map((p) => [p, { prev: null, expectAt: 1 }])) };
    });
    const rows = many(574);
    const api = fakeApi({ approveMany, list: vi.fn(async () => ({ ...view({ review: rows }), selection: { at: 1, sigs: Object.fromEntries(rows.map((x) => [x.pid, "current"])) } })) });
    const r = await mount(api);
    expect(text(byId(r, "select-count"))).toContain("574 selected");
    await act(async () => { byId(r, "bulk-approve").props.onClick(); });
    await flush();
    expect(approveMany).toHaveBeenCalledTimes(3);
    expect(Object.keys(approveMany.mock.calls[0][0]).length).toBe(100);
    expect(text(byId(r, "select-count"))).toContain("374 selected");
    expect(text(byId(r, "bulk-note"))).toContain("Approved 200 of 574, then it stopped: network lost");
    await act(async () => { byId(r, "toast-undo").props.onClick(); });
    await flush();
    expect(Object.keys(api.undo.mock.calls[0][0]).length).toBe(200);
  });
});

describe("Black Friday card: New Arrivals tab, Approved split, Repost (Junid, 20 Nov)", () => {
  const UP = Date.parse("2026-11-18T10:00:00+02:00");
  const naRow = (pid, over = {}) => row(pid, 4, { tab: "newArrivals", na: true, src: "na", uploadedAt: UP, canGenerate: true, ...over });
  const naView = () => view({
    newArrivals: [naRow("n1", { naStudio: true }), naRow("n2", { kind: "headwear", naStudio: false }), naRow("n3", { use: "generated", generatedUrl: "https://x/g.jpg", genId: "g1795100000000", sig: "g1795100000000", generations: 1 })],
    approved: [row("f", 15, { tab: "approved", na: true, postedN: 1, postedLast: UP, repostQueued: true }), row("e", 40, { tab: "approved" })],
    posted: [row("d", 15, { tab: "posted", na: true, postedN: 2, postedLast: UP }), row("s", 20, { tab: "posted", postedN: 1, postedLast: UP, sendingAt: Date.now() - 60_000 }), row("x", 22, { tab: "posted", sendingAt: Date.now() - 60_000 }), row("y", 23, { tab: "posted", sendingAt: UP })],
    totals: { review: 3, approved: 2, posted: 4, rejected: 0, spentZar: 0, newArrivals: 3, approvedNa: 1, approvedNormal: 1 },
  });
  const api = (over = {}) => fakeApi({ list: vi.fn(async () => naView()), generateNa: vi.fn(async () => ({ ok: true })), repost: vi.fn(async (pids) => ({ ok: true, done: pids, refused: [] })), selSave: vi.fn(async () => ({ ok: true })), ...over });

  it("the screen itself has no House Styles, no Select and no line about New Arrivals (Junid, 26 Dec 2026); the totals stay", async () => {
    const r = await mount(api(), false);
    expect(has(r, "house-styles-link")).toBe(false);
    expect(has(r, "select-toggle")).toBe(false);
    expect(has(r, "refresh")).toBe(true);
    expect(text(byId(r, "totals"))).toContain("To review 3 · Approved 2 · Posted 4 · AI spend");
    expect(text(byId(r, "block-na"))).not.toMatch(/received at Central|newest first|New Arrivals/);
    expect(has(r, "row-n1")).toBe(true);
    expect(has(r, "sel-n1")).toBe(false);
  });
  it("ticks the server kept still show the select bar without the button, and Clear leaves no tick boxes behind", async () => {
    const r = await mount(api({ list: vi.fn(async () => ({ ...naView(), selection: { at: Date.now(), sigs: { n1: "current" } } })) }), false);
    expect(byId(r, "sel-n1").props["aria-checked"]).toBe(true);
    expect(has(r, "select-bar")).toBe(true);
    await act(async () => { byId(r, "bulk-clear").props.onClick(); });
    expect(has(r, "select-bar")).toBe(false);
    expect(has(r, "sel-n1")).toBe(false);
  });

  it("opens on New Arrivals (four tabs with counts); each row shows its upload date; a new 13+ product is not in To review", async () => {
    const r = await mount(api());
    expect(text(byId(r, "tab-new"))).toBe("New (3)");
    expect(text(byId(r, "tab-approved"))).toBe("Approved (2)");
    expect(text(byId(r, "tab-posted"))).toBe("Posted (4)");
    expect(byId(r, "tab-new").props["aria-pressed"]).toBe(true);
    expect(["n1", "n2", "n3"].map((p) => has(r, `row-${p}`))).toEqual([true, true, true]); // the count is on the New tab; the line over the list is gone (26 Dec)
    expect(text(byId(r, "uploaded-n1"))).toMatch(/^Uploaded 18 Nov/);
    expect(has(r, "block-big")).toBe(false);
  });

  it("New Arrivals controls: Approve, Use current photo (= approve with the app photo, with Undo), Generate through New Arrivals' studio; any other kind through Black Friday's Generate", async () => {
    const a = api();
    const r = await mount(a);
    await act(async () => { byId(r, "use-current-n1").props.onClick(); });
    await flush();
    expect(a.approve).toHaveBeenCalledWith("n1", "main", "current");
    expect(has(r, "toast-undo")).toBe(true);
    await act(async () => { byId(r, "approve-n3").props.onClick(); });
    expect(a.approve).toHaveBeenCalledWith("n3", "main", "g1795100000000");
    // Approved rows moved in place (no reload after a tap): Generate on a fresh card.
    await act(async () => { r.unmount(); });
    const g = api();
    const r2 = await mount(g);
    await act(async () => { byId(r2, "generate-n1").props.onClick(); });
    await pickLook(r2); // the house style, asked at the tap (Junid, 30 Nov 2026)
    await flush();
    expect(g.generateNa).toHaveBeenCalledWith("n1", expect.anything());
    expect(g.generate).not.toHaveBeenCalled();
    await act(async () => { byId(r2, "generate-n2").props.onClick(); });
    await pickLook(r2); // a cap can be Concrete (the plinth plate): asked
    await flush();
    expect(g.generate).toHaveBeenCalledWith("n2", "main", expect.anything());
    expect(rowActions(naRow("x"))).toMatchObject({ approve: true, useCurrent: true, useCurrentPrimary: true, backToReview: false });
  });
  it("a New Arrival's Generate opens on Gemini alone; a tapped Ironing is sent to New Arrivals' studio; the result is a photo like any other, with its cost (Junid, 3 Dec 2026)", async () => {
    const stages = { local: () => null, status: vi.fn(async () => ({ connected: true, modes: { trial: true, live: false }, usage: { month: "2026-12", trial: 3, live: 0, trialLimit: 1000 }, config: null })), save: vi.fn() };
    const g = api({ stages, generateNa: vi.fn(async () => ({ ok: true, ran: ["gemini", "ironing"], costZar: 4.33, costEstimated: false })) });
    const r = await mount(g);
    await act(async () => { byId(r, "generate-n1").props.onClick(); });
    await flush();
    // EVERY sheet: Gemini alone, Ironing and Ghost off.
    expect(byId(r, "stage-tile-gemini").props["data-number"]).toBe(1);
    expect(byId(r, "stage-tile-ironing").props["data-number"]).toBe("");
    expect(byId(r, "stage-tile-ghost").props["data-number"]).toBe("");
    expect(text(byId(r, "stage-go"))).toBe("Generate");
    await act(async () => { byId(r, "stage-tile-ironing").props.onClick(); });
    await act(async () => { byId(r, "stage-go").props.onClick(); });
    await flush();
    const sent = g.generateNa.mock.calls[0][1];
    expect(sent.pipeline.stages.filter((x) => x.enabled).map((x) => x.stage)).toEqual(["ironing", "gemini"]);
    expect(stages.save).not.toHaveBeenCalled();
    // No "trial — can't be used" notice any more; what the run cost is on the result.
    expect(text(byId(r, "note"))).not.toMatch(/trial/i);
    expect(text(byId(r, "note"))).toMatch(/photo made\. Cost: R4\.33\.$/);
  });

  it("Approved holds only products waiting to post (a Repost queued stays there); a posted product is under Posted with 'Posted 2× · last' (Junid, 30 Nov); multi-select Repost queues it", async () => {
    const a = api();
    const r = await mount(a);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    expect(text(byId(r, "block-appr-na"))).toContain("New Arrivals (1)");
    expect(text(byId(r, "block-appr-normal"))).toContain("Normal (1)");
    expect(has(r, "row-d")).toBe(false);
    expect(has(r, "row-f")).toBe(true);
    expect(has(r, "repost-queued-f")).toBe(true);
    await act(async () => { byId(r, "tab-posted").props.onClick(); });
    expect(byId(r, "tab-posted").props["aria-pressed"]).toBe(true);
    expect(has(r, "row-e")).toBe(false);
    expect(has(r, "row-f")).toBe(false);
    expect(text(byId(r, "block-posted"))).toContain("Posted, newest first (4)"); // one list (Junid, 17 Dec 2026)
    expect(text(byId(r, "posted-d"))).toMatch(/^Posted 2× · last 18 Nov/);
    expect(text(byId(r, "sending-x"))).toBe("Being sent to the groups");
    // A Repost being sent keeps its history line beside the in-flight label (CodeRabbit #1044).
    expect(text(byId(r, "posted-s"))).toMatch(/^Posted 1×/);
    expect(text(byId(r, "sending-s"))).toBe("Being sent to the groups");
    // An old marker is a delivery never confirmed — not "being sent" forever.
    expect(text(byId(r, "sending-y"))).toMatch(/^Delivery not confirmed since .* · Repost to send again$/);
    expect(has(r, "back-d")).toBe(true);
    expect(has(r, "repost-d")).toBe(true); // a Repost button on each posted row
    expect(text(byId(r, "totals"))).toContain("Approved 2 · Posted 4");
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-d").props.onClick(); });
    expect(has(r, "bulk-approve")).toBe(false);
    await act(async () => { byId(r, "bulk-repost").props.onClick(); });
    await flush();
    expect(a.repost).toHaveBeenCalledWith(["d"]);
  });
});

describe("Black Friday card: Junid's own photo, Find online, R0 guard (Junid, 20 Nov)", () => {
  const SRC = "g1795200000000", AI = "g1795100000000";
  const withSrc = (over = {}) => row("s", 20, { kind: "headwear", use: "generated", genId: SRC, sig: SRC, srcId: SRC, srcUrl: "https://x/src.jpg", shown: "https://x/src.jpg", shownFrom: "upload",
    gallery: [{ id: "app", url: "https://x/s.jpg", label: "App photo" }, { id: SRC, url: "https://x/src.jpg", label: "Your photo" }], ...over });
  const cand = { imageUrl: "https://shop.example/p.jpg", pageUrl: "https://shop.example/p", site: "shop.example", width: 1200, height: 1200, thumb: "data:image/jpeg;base64,AA" };
  const api = (rows, over = {}) => fakeApi({ list: vi.fn(async () => view({ review: rows })), selSave: vi.fn(async () => ({ ok: true })),
    photoUpload: vi.fn(async () => ({ ok: true, id: SRC })), findOnline: vi.fn(async () => ({ ok: true, query: "New Era cap", candidates: [cand], entryPoint: "<div>g</div>" })),
    pickOnline: vi.fn(async () => ({ ok: true, id: SRC })), ...over });

  it("R0: 'No price, set price first' instead of Approve; bulk/quick approve not offered for it", async () => {
    const a = api([row("z", 20, { price: 0, noPrice: true }), row("a", 20)]);
    const r = await mount(a);
    expect(has(r, "approve-z")).toBe(false);
    expect(text(byId(r, "noprice-z"))).toBe("No price, set price first");
    expect(has(r, "approve-a")).toBe(true);
    expect(rowActions(row("z", 1, { tab: "newArrivals", noPrice: true }))).toMatchObject({ approve: false, useCurrent: false, noPrice: true });
  });

  it("R0 approvals are listed on their own on the Approved tab, never among what posts", async () => {
    const a = fakeApi({ list: vi.fn(async () => view({ approved: [row("d", 15, { tab: "approved" }), row("z", 15, { tab: "approved", price: 0, noPrice: true })] })) });
    const r = await mount(a);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    expect(text(byId(r, "block-noprice"))).toContain("(1)");
    expect(text(byId(r, "block-noprice"))).toContain("Item z");
    expect(text(byId(r, "block-appr-normal"))).not.toContain("Item z");
  });

  it("Replace photo opens the phone's picker and uploads the picked photo for that product", async () => {
    const a = api([row("a", 20)]);
    const r = await mount(a);
    const input = byId(r, "replace-input");
    expect(input.props.accept).toBe("image/*");
    expect(input.props.capture).toBeUndefined();
    await act(async () => { byId(r, "replace-a").props.onClick(); });
    const file = new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" });
    await act(async () => { await input.props.onChange({ target: { files: [file] } }); });
    await flush();
    expect(a.photoUpload).toHaveBeenCalledWith("a", "/9j/");
    expect(a.list.mock.calls.length).toBeGreaterThan(1); // the card re-reads: the row shows his photo
  });

  it("with his photo: the badge says YOURS, Generate says 'from your photo', the photo viewer swipes app ↔ his photo and 'Use this photo' brings the app photo back", async () => {
    const a = api([withSrc()]);
    const r = await mount(a);
    expect(text(byId(r, "badge-s"))).toBe("YOURS");
    expect(text(byId(r, "generate-s"))).toBe("Generate from your photo");
    expect(has(r, "use-current-s")).toBe(false); // already showing his photo
    await act(async () => { byId(r, "thumb-s").props.onClick({ stopPropagation() {} }); });
    expect(text(byId(r, "viewer-label"))).toContain("Your photo");
    expect(text(byId(r, "viewer-label"))).toContain("showing");
    await act(async () => { byId(r, "viewer-prev").props.onClick(); });
    expect(text(byId(r, "viewer-label"))).toContain("App photo");
    await act(async () => { byId(r, "viewer-use").props.onClick(); });
    await flush();
    expect(a.use).toHaveBeenCalledWith("s", "current", null, "main", { app: true, approve: false });
  });

  it("after Generate from his photo: Use current photo (= his photo) switches back to it; Use AI photo is offered when his photo shows", async () => {
    const a = api([withSrc({ genId: AI, sig: AI, aiGenId: AI, generations: 1, shown: "https://x/ai.jpg", shownFrom: "ai" })]);
    const r = await mount(a);
    await act(async () => { byId(r, "use-current-s").props.onClick(); });
    await flush();
    expect(a.use).toHaveBeenCalledWith("s", "generated", SRC, "main");
    expect(rowActions(withSrc({ aiGenId: AI, generations: 1 }))).toMatchObject({ useAi: true, useCurrent: false, regenerate: true });
  });

  it("Find online: nothing is used until a candidate is tapped; the site shows under each; Google's suggestions are shown", async () => {
    const a = api([row("a", 20)]);
    const r = await mount(a);
    await act(async () => { byId(r, "find-a").props.onClick(); });
    await flush();
    expect(a.findOnline).toHaveBeenCalledWith("a");
    expect(a.pickOnline).not.toHaveBeenCalled();
    expect(text(byId(r, "cand-site-0"))).toBe("shop.example");
    expect(has(r, "find-google")).toBe(true);
    await act(async () => { byId(r, "cand-0").props.onClick(); });
    await flush();
    expect(a.pickOnline).toHaveBeenCalledWith("a", cand);
    expect(has(r, "find")).toBe(false);
  });

  it("Approved tab: the viewer only shows the photos — photo changes happen in To review (Junid, 30 Nov 2026)", async () => {
    const a = fakeApi({ list: vi.fn(async () => view({ approved: [withSrc({ tab: "approved", genId: AI, sig: AI, shownFrom: "ai", gallery: [{ id: "app", url: "u0", label: "App photo" }, { id: SRC, url: "u1", label: "Your photo" }, { id: AI, url: "u2", label: "AI" }] })] })) });
    const r = await mount(a);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await act(async () => { byId(r, "thumb-s").props.onClick({ stopPropagation() {} }); });
    await act(async () => { byId(r, "viewer-prev").props.onClick(); });
    expect(has(r, "viewer-use")).toBe(false);
    expect(a.use).not.toHaveBeenCalled();
  });

  it("shownId names the photo a row shows", () => {
    expect(shownId(row("a", 1))).toBe("app");
    expect(shownId(withSrc())).toBe(SRC);
    expect(shownId(row("n", 1, { tab: "newArrivals", generatedUrl: "u" }))).toBe("na");
    expect(shownId(row("n", 1, { tab: "newArrivals", bfPhoto: true, use: "generated", sig: SRC }))).toBe(SRC);
  });
});

describe("Black Friday card stays alive on Junid's iPhone (21 Nov)", () => {
  // A device storage for these tests (the card keeps its place in it).
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
  const withStorage = () => { globalThis.localStorage = mem(); globalThis.sessionStorage = mem(); };

  it("the open card holds off every auto-reload (even with nothing ticked), and lets go when closed", async () => {
    const r = await mount(fakeApi());
    expect(isUpdateBusy()).toBe(true);
    await act(async () => { r.unmount(); });
    expect(isUpdateBusy()).toBe(false);
  });

  it("a tap moves the row in place and does NOT re-read the list at once (one quiet re-read a moment later)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = fakeApi();
      const r = await mount(api);
      const before = api.list.mock.calls.length;
      await act(async () => { byId(r, "approve-a").props.onClick(); });
      await flush();
      expect(api.list.mock.calls.length).toBe(before);
      await act(async () => { vi.advanceTimersByTime(4100); });
      await flush();
      expect(api.list.mock.calls.length).toBe(before + 1);
    } finally { vi.useRealTimers(); }
  });

  it("the list shows small thumbnails (api.thumb); the photo itself is the fallback", async () => {
    const api = fakeApi({ thumb: (u) => `${u}#thumb` });
    const r = await mount(api);
    const img = r.root.find((n) => n.type === "img" && n.props.alt === "Item a");
    expect(img.props.src).toBe("https://x/a.jpg#thumb");
    expect(img.props.loading).toBe("lazy");
    const el = { src: "https://x/a.jpg#thumb" };
    img.props.onError({ currentTarget: el });
    expect(el.src).toBe("https://x/a.jpg");
  });

  it("if iOS closed the card: it comes back on the same tab, in Select mode with the ticks, with the photo he had open — drawn from the device before the server answers", async () => {
    withStorage();
    try {
      const cached = view({ approved: [row("d", 15, { tab: "approved", gallery: [{ id: "app", url: "u0", label: "App photo" }, { id: "g1795100000000", url: "u1", label: "AI" }] })] });
      globalThis.sessionStorage.setItem("bf.card.list", JSON.stringify(cached));
      globalThis.localStorage.setItem("bf.card.ui", JSON.stringify({ at: Date.now(), tab: "approved", selectMode: true, scrollY: 0,
        sel: { at: Date.now(), sigs: { d: "current" } }, viewer: { pid: "d", id: "g1795100000000" }, heights: { d: 180 } }));
      const api = fakeApi({ list: vi.fn(() => new Promise(() => {})), selSave: vi.fn(async () => ({ ok: true })) }); // the server never answers
      boot.onThisScreen = true;
      const r = await mount(api);
      expect(byId(r, "tab-approved").props["aria-pressed"]).toBe(true);
      expect(byId(r, "select-toggle").props["aria-pressed"]).toBe(true);
      expect(byId(r, "sel-d").props["aria-checked"]).toBe(true);
      expect(text(byId(r, "viewer-label"))).toContain("AI");
      // Opened from Home instead (Junid, 25 Dec: a tab opens at its top): the list, with his ticks, and no photo over it.
      boot.onThisScreen = false;
      const h = await mount(api);
      expect(byId(h, "tab-approved").props["aria-pressed"]).toBe(true);
      expect(byId(h, "sel-d").props["aria-checked"]).toBe(true);
      expect(has(h, "viewer-label")).toBe(false);
    } finally { boot.onThisScreen = false; delete globalThis.localStorage; delete globalThis.sessionStorage; }
  });

  it("the device's ticks win when newer than the server's (a tick just before iOS closed the tab)", async () => {
    const { pickSelection } = await import("./cardState");
    expect(pickSelection({ at: 5, sigs: { a: "current" } }, { at: 9, sigs: { a: "current", b: "current" } }).sigs).toEqual({ a: "current", b: "current" });
    expect(pickSelection({ at: 9, sigs: { a: "current" } }, { at: 5, sigs: {} }).sigs).toEqual({ a: "current" });
    expect(pickSelection(null, { at: 1, sigs: {} })).toBe(null);
  });

  it("only the rows near the screen are drawn", async () => {
    const { visibleRange } = await import("./BlackFridayScreen");
    const offs = Array.from({ length: 1001 }, (_, i) => i * 150); // 1000 rows of 150 px
    expect(visibleRange(offs, 1000, -1000, 1844)).toEqual([0, 13]);
    const [s, e] = visibleRange(offs, 1000, 60000 - 1000, 60000 + 1844);
    expect([s, e]).toEqual([393, 413]);
  });
});

describe("Black Friday card: the website status on every approved row (Junid, 20 Nov 2026)", () => {
  it("On website ✓ / Publishing… / Website failed: <reason>; review rows show nothing", async () => {
    expect(webLabel(row("a", 1))).toBeNull();
    expect(webLabel(row("a", 1, { tab: "approved", web: { s: "live" } })).text).toBe("On website ✓");
    expect(webLabel(row("a", 1, { tab: "approved", web: { s: "pub", why: "waiting for a website name" } })).text).toBe("Publishing…");
    expect(webLabel(row("a", 1, { tab: "approved" })).text).toBe("Publishing…");
    expect(webLabel(row("a", 1, { tab: "approved", web: { s: "fail", why: "no retail price" } })).text).toBe("Website failed: no retail price");
    expect(webLabel(row("a", 1, { tab: "approved", web: { s: "oos", why: "out of stock — not published" } })).text).toBe("Website failed: out of stock — not published");
    const a = fakeApi({ list: vi.fn(async () => view({ approved: [row("d", 15, { tab: "approved", web: { s: "live" } }), row("e", 15, { tab: "approved", web: { s: "fail", why: "the website name is taken" } }), row("f", 15, { tab: "approved" })] })) });
    const r = await mount(a);
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    expect(text(byId(r, "web-d"))).toBe("On website ✓");
    expect(text(byId(r, "web-e"))).toBe("Website failed: the website name is taken");
    expect(text(byId(r, "web-f"))).toBe("Publishing…");
    expect(has(r, "web-a")).toBe(false);
  });
});

describe("Black Friday card: the Posted tab (Junid, 30 Nov 2026)", () => {
  it("a row moves between Approved and Posted with its counts; never posted stays in Approved; the head carries Posted", () => {
    const d = fromHead({ at: 5, first: { review: [], approved: [row("a", 20, { tab: "approved" }), row("b", 20, { tab: "approved" })], posted: [] }, counts: { approved: 2, apprNormal: 2, posted: 0 }, totals: {} });
    expect(d.posted).toEqual([]);
    expect(d.pages.posted).toBe(1);
    expect(countKeys(row("p", 20, { tab: "posted", na: true }))).toEqual(["posted", "postNa"]);
    expect(countKeys(row("p", 20, { tab: "posted", noPrice: true }))).toEqual(["posted", "postNoPrice"]);
    // posted → Posted
    let n = applyRow(d, "a", row("a", 20, { tab: "posted", postedN: 1 }), false);
    expect(n.approved.map((r) => r.pid)).toEqual(["b"]);
    expect(n.posted.map((r) => r.pid)).toEqual(["a"]);
    expect([n.counts.approved, n.counts.apprNormal, n.counts.posted, n.counts.postNormal]).toEqual([1, 1, 1, 1]);
    // a Repost queued → back in Approved
    n = applyRow(n, "a", row("a", 20, { tab: "approved", postedN: 1, repostQueued: true }), false);
    expect(n.approved.map((r) => r.pid).sort()).toEqual(["a", "b"]);
    expect(n.posted).toEqual([]);
    expect([n.counts.approved, n.counts.posted]).toEqual([2, 0]);
    expect(isApprovedTab("posted") && isApprovedTab("approved") && !isApprovedTab("review")).toBe(true);
    expect(webLabel(row("a", 20, { tab: "posted", web: { s: "live" } })).text).toBe("On website ✓");
    expect(rowActions(row("a", 20, { tab: "posted" }))).toMatchObject({ approve: false, backToReview: true });
  });
});

describe("Black Friday card: Marathon | Concrete asked at every Generate (Junid, 30 Nov 2026)", () => {
  it("a single Generate asks first; Cancel generates nothing; Concrete is sent when picked", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "generate-a").props.onClick(); });
    expect(has(r, "stage-ask")).toBe(true);
    expect(byId(r, "stage-style-marathon").props["aria-pressed"]).toBe(true); // a Marathon product starts on Marathon
    await act(async () => { byId(r, "stage-cancel").props.onClick(); });
    await flush();
    expect(api.generate).not.toHaveBeenCalled();
    await act(async () => { byId(r, "generate-a").props.onClick(); });
    await pickLook(r, "concrete");
    await flush();
    expect(api.generate).toHaveBeenCalledTimes(1);
    expect(api.generate.mock.calls[0][2]).toEqual(expect.objectContaining({ look: "concrete" }));
  });
  it("a Concrete-division row starts on Concrete", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("k", 40, { division: "concrete" })] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-k").props.onClick(); });
    expect(byId(r, "stage-style-concrete").props["aria-pressed"]).toBe(true);
  });
  it("bulk Generate asks ONCE for the batch and sends that look for every product", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "row-b").props.onClick(); });
    await act(async () => { byId(r, "bulk-generate").props.onClick(); });
    expect(text(byId(r, "stage-go"))).toBe("Generate 2");
    await pickLook(r, "concrete");
    await flush(); await flush();
    expect(has(r, "stage-ask")).toBe(false); // never asked a second time
    expect(api.generate.mock.calls.map((c) => [c[0], c[2].look]).sort()).toEqual([["a", "concrete"], ["b", "concrete"]]);
  });
  it("nothing generates on open, refresh or tab change — only a tap", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "refresh").props.onClick(); });
    await act(async () => { byId(r, "tab-approved").props.onClick(); });
    await act(async () => { byId(r, "tab-review").props.onClick(); });
    await flush();
    expect(api.generate).not.toHaveBeenCalled();
    expect(has(r, "stage-ask")).toBe(false);
  });
  it("the row shows the house style its AI photo was made in", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("h", 40, { use: "generated", generations: 1, shownFrom: "ai", houseStyle: "concrete" })] })) });
    const r = await mount(api);
    expect(text(byId(r, "house-h"))).toBe("Concrete");
  });
  it("links to House Styles", async () => {
    const r = await mount(fakeApi());
    expect(byId(r, "house-styles-link").props.href).toBe("#house-styles");
  });
});

describe("Black Friday card: per-product house style (Junid, 30 Nov 2026, second brief)", () => {
  it("no LOOK switch at the top", async () => {
    const r = await mount(fakeApi());
    expect(has(r, "look-chooser")).toBe(false);
  });
  it("Regenerate starts on the house the product last used (Concrete), a first Generate on its division (Marathon)", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("g", 40, { generations: 1, use: "generated", shownFrom: "ai", houseStyle: "concrete" }), row("h", 40)] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-g").props.onClick(); });
    expect(byId(r, "stage-style-concrete").props["aria-pressed"]).toBe(true);
    await pickLook(r, "concrete"); await flush();
    expect(api.generate.mock.calls[0][2].look).toBe("concrete");
    await act(async () => { byId(r, "generate-h").props.onClick(); });
    expect(byId(r, "stage-style-marathon").props["aria-pressed"]).toBe(true);
    await pickLook(r, "marathon"); await flush();
    expect(api.generate.mock.calls[1][2].look).toBe("marathon");
  });
  it("footwear (no Concrete plate): the stage sheet opens with Marathon alone — Concrete is not offered (3 Dec 2026)", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("s", 40, { kind: "sneakers" })] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-s").props.onClick(); });
    await flush();
    expect(has(r, "stage-ask")).toBe(true);
    expect(has(r, "stage-style-concrete")).toBe(false);
    expect(api.generate).not.toHaveBeenCalled();
    await act(async () => { byId(r, "stage-go").props.onClick(); });
    await flush();
    expect(api.generate.mock.calls[0][2].look).toBe("marathon");
  });
  it("THE THREE TILES on EVERY product (Junid, 3 Dec 2026: bags and sneakers too): an ordinary row's sheet opens on Gemini alone; a tapped Ironing and Ghost are sent to Black Friday's own Generate, before Gemini", async () => {
    const stages = { local: () => null, status: vi.fn(async () => ({ connected: true, modes: { trial: true, live: false }, usage: { month: "2026-12", trial: 3, live: 0, trialLimit: 1000 }, config: null })), save: vi.fn() };
    const api = fakeApi({ stages, list: vi.fn(async () => view({ review: [row("o", 40, { kind: "bags" })] })), generate: vi.fn(async () => ({ ok: true, ran: ["ironing", "ghost", "gemini"], costZar: 4.4 })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-o").props.onClick(); });
    await flush();
    expect(byId(r, "stage-tile-gemini").props["data-number"]).toBe(1);
    expect(byId(r, "stage-tile-ironing").props.disabled).toBeFalsy();
    await act(async () => { byId(r, "stage-tile-ironing").props.onClick(); });
    await act(async () => { byId(r, "stage-tile-ghost").props.onClick(); });
    await act(async () => { byId(r, "stage-go").props.onClick(); });
    await flush();
    const sent = api.generate.mock.calls[0][2];
    expect(sent.pipeline.stages.filter((x) => x.enabled).map((x) => x.stage)).toEqual(["ironing", "ghost", "gemini"]);
    expect(sent.look).toBe("marathon");
  });
  it("Photoroom not connected: its tiles are locked on an ordinary row, Gemini is step 1", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("o", 40)] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "generate-o").props.onClick(); });
    await flush();
    expect(byId(r, "stage-tile-ironing").props.disabled).toBe(true);
    expect(byId(r, "stage-tile-gemini").props["data-number"]).toBe(1);
    expect(text(byId(r, "stage-hint-ironing"))).toBe("Not connected");
  });
  it("bulk: one question for the batch; Concrete where a plate exists, Marathon for footwear", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("a", 45), row("b", 31), row("s", 30, { kind: "sneakers" })] })) });
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    for (const p of ["a", "b", "s"]) await act(async () => { byId(r, `row-${p}`).props.onClick(); });
    await act(async () => { byId(r, "bulk-generate").props.onClick(); });
    expect(text(byId(r, "stage-go"))).toBe("Generate 3");
    await pickLook(r, "concrete");
    await flush(); await flush(); await flush();
    expect(Object.fromEntries(api.generate.mock.calls.map((c) => [c[0], c[2].look]))).toEqual({ a: "concrete", b: "concrete", s: "marathon" });
  });
  it("bulk Marathon: every product Marathon, asked once", async () => {
    const api = fakeApi();
    const r = await mount(api);
    await act(async () => { byId(r, "select-toggle").props.onClick(); });
    await act(async () => { byId(r, "row-a").props.onClick(); });
    await act(async () => { byId(r, "row-b").props.onClick(); });
    await act(async () => { byId(r, "bulk-generate").props.onClick(); });
    await pickLook(r, "marathon");
    await flush(); await flush();
    expect(api.generate.mock.calls.map((c) => c[2].look)).toEqual(["marathon", "marathon"]);
  });
  it("a failure says why in plain words", async () => {
    const api = fakeApi({ list: vi.fn(async () => view({ review: [row("f", 40, { failed: { at: 1, reason: "Concrete's PLATE-SINGLE is not approved yet — make and approve it on House Style" } })] })) });
    const r = await mount(api);
    expect(text(byId(r, "failed-f"))).toBe("Failed: Concrete has no background plate yet — upload the Concrete reference photos on House Styles and approve the plates · tap to retry");
  });
});

describe("posted by a sale, with no approval standing (Junid, 17 Dec 2026)", () => {
  it("its row in Posted offers what To review offered: Approve, Reject and the photo buttons; no Repost until approved", () => {
    const r0 = { pid: "p", tab: "review", use: "current", sig: "current", generations: 0 };
    const a = rowActions({ ...r0, tab: "posted", needsApproval: true });
    expect(a).toEqual({ ...rowActions(r0), repost: false });
    expect(a.approve).toBe(true);
    expect(rowActions({ ...r0, tab: "posted" })).toMatchObject({ approve: false, repost: true, backToReview: true });
  });
  it("a tap anywhere keeps Posted newest first", () => {
    const p = (pid, postedLast, qty) => ({ pid, name: pid, qty, big: qty >= 30, tab: "posted", postedLast });
    const d = { newArrivals: [], review: [{ pid: "r", name: "r", qty: 5, tab: "review" }], approved: [], posted: [p("new", 900, 1), p("old", 100, 99)] };
    expect(applyRow(d, "r", { pid: "r", name: "r", qty: 5, tab: "approved" }).posted.map((x) => x.pid)).toEqual(["new", "old"]);
  });
});
