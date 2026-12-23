// Every banner beside today's own: shown at the same moments, with the same button. No page here: a small stand-in for `document`.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => {
  const floor = { id: "nx-float" };
  globalThis.document = { getElementById: () => floor, querySelector: () => null, body: {}, addEventListener() {}, removeEventListener() {}, visibilityState: "visible", querySelectorAll: () => [] };
  globalThis.window = Object.assign(globalThis.window || {}, { addEventListener() {}, removeEventListener() {}, location: { pathname: "/", search: "", hash: "" } });
  const on = (get) => { const subs = new Set(); return { subs, sub: (f) => { subs.add(f); f(get()); return () => subs.delete(f); }, tell: () => subs.forEach((f) => f(get())) }; };
  const st = { update: false, hosted: false, tv: false, offset: 0, bt: null, apply: 0, connect: 0, flush: 0 };
  return { st, up: on(() => st.update), host: on(() => st.hosted), clock: on(() => st.offset), bt: on(() => st.bt) };
});
vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (n) => n }));
vi.mock("../../update/updateChecker.js", () => ({ applyUpdate: () => { h.st.apply++; }, isTvScreen: () => h.st.tv, isUpdateBannerHosted: () => h.st.hosted, onUpdateAvailable: h.up.sub, onUpdateBannerHosted: h.host.sub }));
vi.mock("../../utils/serverTime", () => ({ onServerTimeOffsetChange: h.clock.sub, serverNowMs: () => Date.now() + h.st.offset, saDateString: () => "2026-12-23" }));
vi.mock("../../btHandoff/handoff.js", () => ({ FAIL_AFTER_MS: 45000, readPairing: () => ({ shop: "trophy" }), btHandoff: () => ({ subscribe: h.bt.sub, status: () => { h.st.looks = (h.st.looks || 0) + 1; return h.st.bt; },flush: async () => { h.st.flush++; }, prepareFromGesture: () => { h.st.connect++; } }) }));
vi.mock("../kit", () => ({ Icon: () => null, IconButton: ({ label, onClick }) => <button aria-label={label} onClick={onClick} />, Button: ({ children, kind, ...p }) => <button {...p}>{children}</button>,
  Sheet: ({ open, title, children, footer, onClose }) => (open ? <section data-sheet={title} onClose={onClose}>{title}{children}{footer}</section> : null) }));
vi.mock("../nav", () => ({ useScreen: () => ({ active: h.st.front !== false }) }));

const S = await import("../../utils/activeStore.js");
const { default: OldUpdate } = await import("../../update/UpdateBanner.jsx");
const { default: OldPush } = await import("../../push/PushBanner.jsx");
const { default: OldClock } = await import("../../components/ClockWarningBanner.jsx");
const { default: OldBt } = await import("../../btHandoff/BtHandoffStatus.jsx");
const { default: OldStore } = await import("../../components/ActiveStoreLayer.jsx");
const off = await import("./lead-frame-banners.jsx");
globalThis.__MADE_UP_DATA__ = true; vi.resetModules();
vi.doMock("../../utils/activeStore", () => S); vi.doMock("../../utils/activeStore.js", () => S);
const N = await import("./lead-frame-banners.jsx");   // the build on made-up data: every button on

const open = []; const draw = (el) => { let t; act(() => { t = create(el); }); open.push(t); return t; };
const words = (t) => { const walk = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(walk).join("") : walk(n.children)); return walk(t.toJSON()).replace(/\s+/g, " ").trim(); };
const act1 = (t, name) => t.root.findAll((n) => n.type === "button" && n.props["data-act"] === name)[0];
const tap = (b) => act(() => { b.props.onClick(); });
const later = (ms = 700) => act(() => { vi.advanceTimersByTime(ms); });
beforeEach(() => { vi.useFakeTimers({ now: new Date("2026-12-23T10:00:00Z") }); Object.assign(h.st, { update: false, hosted: false, tv: false, offset: 0, bt: null, apply: 0, connect: 0, flush: 0, front: true }); });
afterEach(() => { while (open.length) { const t = open.pop(); act(() => t.unmount()); } vi.useRealTimers(); });

describe("update ready (C361)", () => {
  it.each([[true, false, false], [true, true, false], [true, false, true], [false, false, false], [false, true, true]])("ready %s, another banner has it %s, TV %s: shown when today's is", (update, hosted, tv) => {
    Object.assign(h.st, { update, hosted, tv });
    expect(!!draw(<N.UpdateBanner />).toJSON()).toBe(!!draw(<OldUpdate />).toJSON());
  });
  it("comes and goes with the checker, and a tap calls the same reload", () => {
    const t = draw(<N.UpdateBanner />); expect(t.toJSON()).toBeNull();
    h.st.update = true; act(() => h.up.tell()); expect(words(t)).toContain("Update Ready");
    tap(act1(t, "update")); expect(h.st.apply).toBe(0);          // a finger that was already on its way
    later(); tap(act1(t, "update")); expect(h.st.apply).toBe(1);
  });
  it("is outside the frame when there is none, and in its floating layer when there is", () => {
    h.st.update = true; const t = draw(<N.UpdateBanner />); expect(t.toJSON().props.className).toBe("nx-updout");
    const f = draw(<N.StoreNotes />); expect(t.toJSON().props.className).toBe("nx-upd");
    act(() => f.unmount()); open.pop(); expect(t.toJSON().props.className).toBe("nx-updout");
  });
});

describe("an alert while the app is open (C360)", () => {
  const banner = { title: "New order", body: "Testing shoe, size 8" };
  it("says what today's says, and nothing without one", () => {
    expect(draw(<N.PushBanner banner={null} />).toJSON()).toBeNull();
    const t = words(draw(<N.PushBanner banner={banner} />)); expect(words(draw(<OldPush banner={banner} />))).toContain(banner.body);
    for (const w of [banner.title, banner.body, "Tap to open"]) expect(t).toContain(w);
  });
  it("opens, dismisses, and does not take a tap in its first moment", () => {
    const go = vi.fn(), no = vi.fn(); const t = draw(<N.PushBanner banner={banner} onOpen={go} onDismiss={no} />);
    tap(act1(t, "push-open")); expect(go).not.toHaveBeenCalled(); later(); tap(act1(t, "push-open")); expect(go).toHaveBeenCalledTimes(1);
    tap(t.root.findAll((n) => n.type === "button" && n.props["aria-label"] === "Dismiss")[0]); expect(no).toHaveBeenCalledTimes(1);
    act(() => t.update(<N.PushBanner banner={{ ...banner, title: "Another" }} onOpen={go} onDismiss={no} />));
    tap(act1(t, "push-open")); expect(go).toHaveBeenCalledTimes(1);
  });
});

describe("the clock is wrong (C262)", () => {
  const MIN = 60000;
  it.each([[0], [4 * MIN], [5 * MIN], [-5 * MIN], [24 * 60 * MIN], [NaN]])("offset %s: shown when today's is, with the same words", (offset) => {
    h.st.offset = offset; draw(<N.StoreNotes />); const a = draw(<N.ClockWarningBanner />), b = draw(<OldClock />);
    expect(!!a.toJSON()).toBe(!!b.toJSON()); if (b.toJSON()) expect(`⚠${words(a).replace(/ (?=Today)/, "")}`).toBe(words(b));
    expect(a.root.findAll((n) => n.type === "button")).toHaveLength(0);   // it cannot be closed
  });
  it("crosses midnight by itself", () => {
    h.st.offset = 24 * 60 * MIN; draw(<N.StoreNotes />); const t = draw(<N.ClockWarningBanner />); const before = words(t);
    later(13 * 60 * MIN); expect(words(t)).not.toBe(before);
  });
});

describe("another shop (C257, C258)", () => {
  let log;
  beforeEach(() => {
    S.__resetActiveStoreForTests(); log = vi.fn(async () => ({})); const m = new Map();
    S.__setActiveStoreDepsForTests({ storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }, log, today: () => "2026-12-23" });
    S.bindActiveStore({ uid: "u1", homeShop: "marathon-pe", signIn: "s" });
  });
  const old = (t, id) => t.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id)[0];
  it("asks with today's words; Cancel changes nothing, Yes switches", () => {
    const t = draw(<N.StoreNotes />), o = draw(<OldStore />); expect(words(t)).toBe("");
    act(() => S.requestSwitch("concrete"));
    for (const w of ["You are leaving MARATHON PE and working in CONCRETE.", "Everything you pick, check, hand over or order will count for CONCRETE.", "Yes, switch to CONCRETE"]) { expect(words(t)).toContain(w); expect(words(o)).toContain(w); }
    tap(act1(t, "switch-no")); expect(S.getActiveStore().activeShop).toBe("marathon-pe"); expect(words(t)).toBe(""); expect(log).not.toHaveBeenCalled();
    act(() => S.requestSwitch("concrete")); tap(act1(t, "switch-yes")); expect(S.getActiveStore().activeShop).toBe("concrete");
    expect(words(t)).toContain("Working in CONCRETE"); expect(old(o, "store-away-banner")).toBeTruthy();
  });
  it("the page takes no taps while the answered question slides away, and takes them again after", () => {
    const heard = new Set(), add = vi.spyOn(window, "addEventListener").mockImplementation((k, f, c) => { if (k === "click" && c === true) heard.add(f); });
    const rem = vi.spyOn(window, "removeEventListener").mockImplementation((k, f, c) => { if (k === "click" && c === true) heard.delete(f); });
    const t = draw(<N.StoreNotes />); expect(heard.size).toBe(0);
    for (const answer of ["switch-no", "switch-yes"]) {
      act(() => S.requestSwitch("concrete")); expect(heard.size).toBe(0);                  // the question itself can be answered
      tap(act1(t, answer)); expect(heard.size).toBe(1);
      const e = { preventDefault: vi.fn(), stopPropagation: vi.fn() }; [...heard][0](e); expect(e.stopPropagation).toHaveBeenCalledTimes(1); expect(e.preventDefault).toHaveBeenCalledTimes(1);
      later(N.AWAY_MS - 10); expect(heard.size).toBe(1); later(20); expect(heard.size).toBe(0);
    }
    add.mockRestore(); rem.mockRestore();
  });
  it("Back goes home at once, and logs what today's button logs", async () => {
    const go = async (press) => { act(() => S.requestSwitch("trophy")); act(() => S.confirmSwitch()); await act(async () => {}); log.mockClear(); press(); await act(async () => {}); expect(S.getActiveStore().activeShop).toBe("marathon-pe"); return log.mock.calls.map(([{ id, clientAtMs, ...e }]) => e); };
    const t = draw(<N.StoreNotes />), o = draw(<OldStore />);
    const mine = await go(() => tap(act1(t, "back-home"))), theirs = await go(() => tap(old(o, "store-back-home")));
    expect(mine.length).toBeGreaterThan(0); expect(mine).toEqual(theirs); expect(words(t)).toBe("");
  });
  it("on live data, until tested: nothing new is drawn and today's is not hidden", () => {
    const t = draw(<off.StoreNotes />); act(() => S.requestSwitch("concrete")); expect(words(t)).toBe("");
    const own = (x) => x.root.findAll((n) => n.type === "i")[0].props["data-nx-own"]; expect(own(t)).toBe(""); expect(own(draw(<N.StoreNotes />))).toBe("back ask");
  });
});

describe("orders not yet on the till (C256, A069)", () => {
  const s = (over) => ({ enabled: true, failing: true, pending: 2, till: "Till 1", needsGesture: false, needsRepair: false, lastError: null, ...over });
  it.each([[null], [s({ enabled: false })], [s({ failing: false })], [s()], [s({ lastError: "connect timed out" })], [s({ needsGesture: true, pending: 1 })], [s({ needsRepair: true, needsGesture: true })]])("%o: shown, and with a button, when today's is", (bt) => {
    h.st.bt = bt; draw(<N.StoreNotes />); const a = draw(<N.BtHandoffStatus />), b = draw(<OldBt />); expect(!!a.toJSON()).toBe(!!b.toJSON());
    const n = (t) => t.root.findAll((x) => x.type === "button").length; expect(n(a)).toBe(n(b)); expect(h.st.flush).toBe(2);
    if (n(a)) { tap(act1(a, "bt-connect")); expect(h.st.connect).toBe(1); }
    if (bt?.lastError) expect(words(a)).toContain(bt.lastError);
  });
  it("only over the screen in front", () => {
    h.st.bt = s(); h.st.front = false; draw(<N.StoreNotes />); expect(draw(<N.BtHandoffStatus />).toJSON()).toBeNull();
  });
  it("on live data, until tested: says what waits, sends nothing by opening or by a tap", () => {
    h.st.bt = s({ needsGesture: true }); draw(<off.StoreNotes />); const t = draw(<off.BtHandoffStatus />);
    expect(words(t)).toContain("2 orders not yet on Till 1"); expect(words(t)).toContain("Not tested yet"); expect(words(t)).not.toContain("Tap Connect"); const b = act1(t, "bt-connect"); expect(b.props.disabled).toBe(true);
    tap(b); expect([h.st.flush, h.st.connect]).toEqual([0, 0]);
  });
  it("switched off, it never says that anything is being tried, and says what the person can do", () => {
    h.st.bt = s({ lastError: "connect timed out" }); draw(<off.StoreNotes />); const t = words(draw(<off.BtHandoffStatus />));
    expect(t).toBe("2 orders not yet on Till 1. Not tested yet here. To send them, open Store Assistant in the current app.".replace(". Not", ".Not"));
    h.st.bt = s({ needsRepair: true }); expect(words(draw(<off.BtHandoffStatus />))).toContain("Scan the pairing QR on the till again, in the current app.");
  });
  it("switched off, an order that was young at the start is found by looking every 15 seconds; that sends nothing and ends with the note", () => {
    h.st.bt = s({ failing: false, pending: 1 }); h.st.looks = 0; draw(<off.StoreNotes />); const t = draw(<off.BtHandoffStatus />); expect(words(t)).toBe("");
    h.st.bt = s({ pending: 1 }); later(14000); expect(words(t)).toBe(""); later(1500); expect(words(t)).toContain("1 order not yet on Till 1.");
    expect([h.st.looks, h.st.flush, h.st.connect]).toEqual([1, 0, 0]);
    act(() => t.unmount()); open.splice(open.indexOf(t), 1); later(60000); expect(h.st.looks).toBe(1);
  });
  it("switched on it does not look by itself: the sending tells it", () => {
    h.st.bt = s(); h.st.looks = 0; draw(<N.StoreNotes />); draw(<N.BtHandoffStatus />); later(60000); expect(h.st.looks).toBe(0);
  });
});
