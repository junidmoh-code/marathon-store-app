// Table, Steps, jobs, SplitView, SwipeRow, ScanField (S145-REDESIGN). There is no jsdom in this project: the few things a
// browser gives are made here, and what needs a real one is checked by scripts/diag/newapp/parts.look.mjs.
import React, { useState } from "react";
import TestRenderer, { act } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { isUpdateBusy } from "../../update/updateChecker";
import { currentAsk, hostAsk } from "./leave";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const had = { window: globalThis.window, document: globalThis.document };
let NavProvider, ScreenCtx, useNav, useLeaveGuard, Steps, startJob, useJobs, ScanField, SwipeRow, SplitView, useSplit, Table, BarRows, PeriodControl;
beforeAll(async () => {
  const w = new EventTarget(); w.matchMedia = (q) => ({ matches: q.includes("1100"), addEventListener() {}, removeEventListener() {} });
  globalThis.window = w; globalThis.document = { activeElement: null, getElementById: () => null, querySelectorAll: () => [] };
  ({ NavProvider, ScreenCtx, useNav } = await import("../nav")); ({ useLeaveGuard } = await import("./leaveguard")); ({ Steps, startJob, useJobs } = await import("./progress"));
  ({ ScanField, SwipeRow } = await import("./rows")); ({ SplitView, useSplit } = await import("./splitview")); ({ Table } = await import("./table")); ({ BarRows, PeriodControl } = await import("./chart"));
});
afterAll(() => { globalThis.window = had.window; globalThis.document = had.document; });

/** What a ref gets: enough of an element for these parts. */
const nodes = {};
const node = (el) => {
  const on = {}, attrs = new Set(); const n = { on, attrs, style: {}, scrollLeft: 0, offsetWidth: 76, closest: () => null, getBoundingClientRect: () => ({}), toggleAttribute: (a, v) => (v ? attrs.add(a) : attrs.delete(a)), addEventListener: (t, f) => { on[t] = f; }, removeEventListener: (t) => { delete on[t]; } };
  if (el.props.className) nodes[el.props.className] = n; return n;
};
let tree, off; const draw = async (x) => { await act(async () => { if (tree) tree.update(x); else tree = TestRenderer.create(x, { createNodeMock: node }); }); };
beforeEach(() => { off = hostAsk(); });
afterEach(async () => { await act(async () => { currentAsk()?.stay(); tree?.unmount(); }); tree = null; off(); vi.useRealTimers(); });
const text = (n) => (typeof n === "string" ? n : n.children.map(text).join("")); const all = (cls) => tree.root.findAll((n) => typeof n.type === "string" && String(n.props.className || "").split(" ").includes(cls));

it("Table: an empty value is a dash, 0 stays 0, a row opens, the total does not", async () => {
  const open = vi.fn(); await draw(<Table columns={[{ key: "n", label: "Shop" }, { key: "a", label: "6" }, { key: "b", label: "7" }]} rows={[{ id: "x", n: "Pine", a: 0, b: null }]} total={{ n: "All", a: 1234, b: 5 }} onRow={open} />);
  const [, row, sum] = all("nx-tb__r"); expect(row.children.map(text)).toEqual(["Pine", "0", "–"]); expect(text(sum.children[1])).toBe("1\u2009234");
  expect(sum.props.onClick).toBe(undefined); expect(sum.props.tabIndex).toBe(undefined); row.props.onClick(); expect(open.mock.calls[0][0].id).toBe("x");
});

it("BarRows: the largest fills the row, 0 and less have no bar, a sliver is the least, max can be given", async () => {
  const bars = () => all("nx-bar").map((b) => b.children[0].props.style.transform); const items = [["a", 200], ["b", 50], ["c", 1], ["d", 0], ["e", -4]].map(([label, value]) => ({ label, value }));
  await draw(<BarRows items={items} />); expect(bars()).toEqual(["scaleX(1)", "scaleX(0.25)", "scaleX(0.012)", "scaleX(0)", "scaleX(0)"]);
  await draw(<BarRows items={[{ label: "a", value: 200, text: "R 200" }]} max={400} />); expect(bars()).toEqual(["scaleX(0.5)"]); expect(text(tree.root)).toBe("aR 200");
  await draw(<BarRows items={[{ label: "a", value: 0 }]} />); expect(bars()).toEqual(["scaleX(0)"]); await draw(<BarRows items={[]} empty="No sales" />); expect(text(tree.root)).toBe("No sales");
});

it("PeriodControl: five ways, steps, a day is never emptied, no steps on All Time", async () => {
  const onMode = vi.fn(), onStep = vi.fn(), onDate = vi.fn(); const see = (p) => draw(<PeriodControl onMode={onMode} onStep={onStep} onDate={onDate} date="2026-12-23" text="29 Dec – 4 Jan" {...p} />); const act1 = (n) => tree.root.findByProps({ "data-act": n, type: "button" });
  await see({ mode: "week" }); const seg = all("nx-seg__b"); expect(seg.map(text)).toEqual(["Day", "Week", "Month", "Year", "All Time"]); seg[3].props.onClick(); expect(onMode).toHaveBeenCalledWith("year"); expect(text(all("nx-period__m")[0])).toBe("29 Dec – 4 Jan");
  act1("period-back").props.onClick(); act1("period-next").props.onClick(); expect(onStep.mock.calls).toEqual([[-1], [1]]); expect(act1("period-back").props["aria-label"]).toBe("Previous Week");
  await see({ mode: "day" }); expect(text(all("nx-period__m")[0])).toBe("Wed 23 Dec 2026"); const i = tree.root.findByType("input"); i.props.onChange({ target: { value: "" } }); expect(onDate).not.toHaveBeenCalled(); i.props.onChange({ target: { value: "2026-12-24" } }); expect(onDate).toHaveBeenCalledWith("2026-12-24");
  await see({ mode: "all" }); expect(text(all("nx-period__m")[0])).toBe("All Time"); expect(act1("period-next").props["data-hide"]).toBe(""); expect(tree.root.findAllByType("input")).toHaveLength(0);
});

it("Steps: Retry can be seen only on the failed step, and names it", async () => {
  const again = vi.fn(); await draw(<Steps onRetry={again} steps={[{ key: "a", title: "Save", state: "done" }, { key: "b", title: "Send", state: "fail", text: "No connection" }]} />);
  const b = tree.root.findAllByType("button"); expect(b.map((x) => x.props["data-hide"])).toEqual(["", undefined]); b[1].props.onClick(); expect(again).toHaveBeenCalledWith("b");
});

it("jobs: an earlier run cannot change, end, or let an update into the run that took its place", async () => {
  vi.useFakeTimers(); let list; const See = () => { list = useJobs(); return null; }; await draw(<See />);
  let a, b; await act(async () => { a = startJob("p", { title: "A", total: 4 }); }); expect(isUpdateBusy()).toBe(true); await act(async () => { a.done("ok"); }); expect(isUpdateBusy()).toBe(false); expect(list[0].state).toBe("done");
  await act(async () => { b = startJob("p", { title: "B", total: 4 }); }); expect(list).toHaveLength(1); expect(isUpdateBusy()).toBe(true);
  await act(async () => { a.step(3); a.fail("late"); vi.advanceTimersByTime(4000); }); expect(list[0]).toMatchObject({ title: "B", done: 0, state: "work" }); expect(isUpdateBusy()).toBe(true);
  await act(async () => { b.step(2); }); expect(list[0].done).toBe(2); await act(async () => { b.fail("no"); }); expect(isUpdateBusy()).toBe(false); await act(async () => { b.end(); }); expect(list).toEqual([]);
});

it("SplitView: a detail fills the right side; every way out of unsaved work asks", async () => {
  const push = vi.fn(); let left, right, info, type; const nav = { tab: "s", stacks: { s: [{ id: 1, key: "s.list" }] }, scrollers: new Map(), push, pop: vi.fn(), replace: vi.fn() };
  const List = () => { left = useNav(); info = useSplit(); return null; }; const Item = ({ id }) => { const [t, setT] = useState(""), n = useNav(); right = n; if (id === "two") type = setT; useLeaveGuard(!!t); return <b>{id}</b>; };
  await draw(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true, canBack: false }}><SplitView list={<List />} detail={{ "s.item": Item }} /></ScreenCtx.Provider></NavProvider>);
  const shown = () => tree.root.findAllByType("b").map(text), run = (f) => act(async () => { f(); });
  await run(() => left.push("s.other", {})); expect(push).toHaveBeenCalledWith("s.other", {}); expect(shown()).toEqual([]);
  await run(() => left.push("s.item", { id: "one" })); expect(push).toHaveBeenCalledTimes(1); expect(info.selected.params.id).toBe("one"); expect(shown()).toEqual(["one"]);
  await run(() => right.push("s.item", { id: "two" })); expect(shown()).toEqual(["one", "two"]); await run(() => type("x"));
  for (const way of [() => right.pop(), () => right.popToRoot(), () => right.replace("s.item", { id: "z" }), () => left.push("s.item", { id: "z" })]) { await run(way); expect(currentAsk()).toBeTruthy(); expect(shown()).toEqual(["one", "two"]); await run(() => currentAsk().stay()); }
  await run(() => right.popToRoot()); await run(() => currentAsk().leave()); expect(shown()).toEqual(["one"]);
});

it("SwipeRow: sideways opens it and one tap closes it; down the page never does", async () => {
  vi.useFakeTimers(); await draw(<SwipeRow actions={[{ text: "Remove", red: true, onClick() {} }]}><i /></SwipeRow>); const c = nodes["nx-swipe__c"], a = nodes["nx-swipe__a"]; let t = 1000;
  const send = (type, x, y, more = 20) => { const e = { type, timeStamp: (t += more), cancelable: true, touches: type === "touchend" ? [] : [{ clientX: x, clientY: y }], preventDefault: vi.fn(), stopPropagation: vi.fn() }; c.on[type](e); return e; };
  send("touchstart", 300, 300); send("touchmove", 290, 320); expect(send("touchmove", 180, 330).preventDefault).not.toHaveBeenCalled(); send("touchend"); expect(c.style.transform || "").toBe(""); expect(a.attrs.has("inert")).toBe(false);
  send("touchstart", 300, 300); send("touchmove", 285, 301); expect(send("touchmove", 200, 303).preventDefault).toHaveBeenCalled(); send("touchend"); expect(c.style.transform).toBe("translateX(-76px)"); expect(a.style.visibility).toBe("visible");
  expect(send("click", 0, 0, 10).stopPropagation).toHaveBeenCalled(); expect(c.style.transform).toBe("translateX(-76px)");      // the tap a swipe ends in
  expect(send("click", 0, 0, 400).stopPropagation).toHaveBeenCalled(); vi.advanceTimersByTime(300); expect(c.style.transform).toBe(""); expect(a.style.visibility).toBe("hidden"); expect(a.attrs.has("inert")).toBe(true);
  expect(send("click", 0, 0, 400).stopPropagation).not.toHaveBeenCalled();
});

it("ScanField: a fast burst is a scan and leaves the typed text; slow typing is a search; nothing is heard behind another screen", async () => {
  const scan = vi.fn(), enter = vi.fn(); let v; function F() { const [q, setQ] = useState("velo"); v = q; return <ScanField value={q} onChange={setQ} onScan={scan} onEnter={enter} />; }
  const see = (active) => draw(<ScreenCtx.Provider value={{ id: 1, top: true, active, canBack: false }}><F /></ScreenCtx.Provider>); await see(true); let t = 5000;
  const key = (k, gap) => act(async () => { t += gap; const i = tree.root.findByType("input"); i.props.onKeyDown({ key: k, timeStamp: t, target: { value: v }, nativeEvent: {}, preventDefault() {} }); if (k.length === 1) i.props.onChange({ target: { value: v + k } }); });
  await key("6", 500); for (const c of "001234") await key(c, 10); expect(v).toBe("velo6001234"); await key("Enter", 10); expect(scan).toHaveBeenCalledWith("6001234"); expect(v).toBe("velo"); expect(enter).not.toHaveBeenCalled();
  for (const c of " shoes") await key(c, 200); await key("Enter", 200); expect(enter).toHaveBeenCalledWith("velo shoes"); expect(scan).toHaveBeenCalledTimes(1);
  const outside = (s) => { for (const k of [...s, "Enter"]) { const e = new Event("keydown"); e.key = k; window.dispatchEvent(e); } }; outside("9876"); expect(scan).toHaveBeenLastCalledWith("9876"); expect(scan).toHaveBeenCalledTimes(2);
  await see(false); outside("5555"); expect(scan).toHaveBeenCalledTimes(2);
});
