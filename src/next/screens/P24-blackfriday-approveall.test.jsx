// P24 products.bf, "Approve all 30+" on made-up data, every api a spy (nothing real is ever approved):
// without the writes mock the row is off with "Not tested yet" and a tap reaches nothing; without the lift it says
// "Not ready yet"; with the switch on (mock) and a lift, the tap hands the lift the old card's values and runs it.
// Opening and leaving call nothing.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../nav", () => ({ useNav: () => ({ push() {}, pop() {}, scrollers: new Map() }), useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {} }));

const mock = () => ({ createNodeMock: () => ({ addEventListener() {}, removeEventListener() {}, closest: () => null, scrollTop: 0, focus() {}, blur() {} }) });
let r = null;
async function draw(el) { await act(async () => { r = create(el, mock()); }); return r; }
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const btn = () => r.root.findAll((x) => x.type === "button" && x.props["data-testid"] === "approve-big")[0];
const press = async (b) => { await act(async () => { await b.props.onClick(); }); };

// The old card's closure (BlackFridayScreen.jsx, "Approve all 30+"), word for word, standing in for S145L's makeApproveBig.
const oldLift = ({ ensureAll, setNote, mainRef, d, run, api, sigOfRow, settle, findRow, undoOne, undoWith }) => async () => { if (!(await ensureAll("review"))) { setNote("Not every 30+ product could be loaded — nothing approved. Tap again."); return; } const dd = mainRef.current || d; run(() => api.approveBig(Object.fromEntries(dd.review.filter((x) => x.big).map((x) => [x.pid, sigOfRow(x)]))), { reload: true, undo: (x) => { if (!x || !x.pids || !x.pids.length) return null; settle(x.pids.map((pid) => ({ pid, row: findRow(pid) || { pid, name: pid, tab: "review", big: true }, label: "Approved ✓", undo: undoOne(x.undo, pid) }))); return { text: `Approved ${x.pids.length} with 30+`, reverse: undoWith(x.undo || {}) }; } }); };

function engine(over = {}) {
  const api = { approveBig: vi.fn(async () => ({ pids: ["p1"], undo: { p1: { prev: null } } })), selSave: vi.fn(), boxFind: vi.fn(), genQueue: vi.fn() };
  const d = { review: [{ pid: "p1", big: true, sig: "s1" }, { pid: "p2", big: false, sig: "s2" }] };
  let undoLine = null;
  const run = vi.fn(async (fn, o) => { const x = await fn(); undoLine = o.undo(x); return x; });
  return {
    tab: "review", bigToReview: 1, busy: false, api, d, mainRef: { current: null }, run,
    ensureAll: vi.fn(async () => true), setNote: vi.fn(), sigOfRow: (x) => x.sig, settle: vi.fn(), findRow: () => null,
    undoOne: (u, pid) => ({ [pid]: u[pid] }), undoWith: (u) => u, undoLine: () => undoLine, ...over,
  };
}
const quiet = (E) => { for (const f of Object.values(E.api)) expect(f).not.toHaveBeenCalled(); expect(E.run).not.toHaveBeenCalled(); expect(E.ensureAll).not.toHaveBeenCalled(); };

afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; vi.resetModules(); vi.doUnmock("../writes"); });

describe("products.bf: Approve all 30+, the real switch (no mock)", () => {
  it("off with Not tested yet even with the lift; the tap and the handler reach nothing; opening and leaving call nothing", async () => {
    const { ApproveAll30, approveAll30 } = await import("./P24-blackfriday-approveall.jsx");
    const E = engine(), lift = vi.fn(oldLift);
    await draw(<ApproveAll30 E={E} lift={lift} />);
    expect(text()).toContain("Approve all 30+ (1)"); expect(text()).toContain("Not tested yet"); expect(text()).not.toContain("Not ready yet");
    expect(btn().props.disabled).toBe(true);
    await press(btn());
    await approveAll30(E, lift);
    await act(async () => { r.unmount(); }); r = null;
    expect(lift).not.toHaveBeenCalled(); quiet(E);
  });

  it("without the lift: Not ready yet and Not tested yet", async () => {
    const { ApproveAll30 } = await import("./P24-blackfriday-approveall.jsx");
    await draw(<ApproveAll30 E={engine()} />);
    expect(text()).toContain("Not ready yet · Not tested yet"); expect(btn().props.disabled).toBe(true);
  });
});

describe("products.bf: Approve all 30+, switch on (made-up build, mocked)", () => {
  async function load() { vi.doMock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true })); return import("./P24-blackfriday-approveall.jsx"); }

  it("shown only on To review while a 30+ product waits", async () => {
    const { ApproveAll30 } = await load();
    await draw(<ApproveAll30 E={engine({ tab: "approved" })} lift={oldLift} />); expect(r.toJSON()).toBeNull();
    await draw(<ApproveAll30 E={engine({ bigToReview: 0 })} lift={oldLift} />); expect(r.toJSON()).toBeNull();
    await draw(<ApproveAll30 E={null} lift={oldLift} />); expect(r.toJSON()).toBeNull();
  });

  it("still Not ready yet without the lift: off, and a tap calls nothing", async () => {
    const { ApproveAll30, approveAll30 } = await load();
    const E = engine();
    await draw(<ApproveAll30 E={E} />);
    expect(text()).toContain("Not ready yet"); expect(text()).not.toContain("Not tested yet"); expect(btn().props.disabled).toBe(true);
    await press(btn()); await approveAll30(E, null);
    quiet(E);
  });

  it("off while the card is busy; the handler does nothing then either", async () => {
    const { ApproveAll30, approveAll30 } = await load();
    const E = engine({ busy: true }), lift = vi.fn(oldLift);
    await draw(<ApproveAll30 E={E} lift={lift} />);
    expect(btn().props.disabled).toBe(true); expect(text()).not.toContain("Not");
    await approveAll30(E, lift);
    expect(lift).not.toHaveBeenCalled(); quiet(E);
  });

  it("opening and leaving call nothing", async () => {
    const { ApproveAll30 } = await load();
    const E = engine(), lift = vi.fn(oldLift);
    await draw(<ApproveAll30 E={E} lift={lift} />);
    await act(async () => { r.unmount(); }); r = null;
    expect(lift).not.toHaveBeenCalled(); quiet(E);
  });

  it("the tap: the lift gets the old card's values; one approveBig with the 30+ signatures; reload; settle and the undo line", async () => {
    const { ApproveAll30 } = await load();
    const E = engine(), lift = vi.fn(oldLift);
    await draw(<ApproveAll30 E={E} lift={lift} />);
    expect(btn().props.disabled).toBe(false);
    await press(btn());
    expect(lift).toHaveBeenCalledTimes(1);
    expect(Object.keys(lift.mock.calls[0][0]).sort()).toEqual(["api", "d", "ensureAll", "findRow", "mainRef", "run", "setNote", "settle", "sigOfRow", "undoOne", "undoWith"]);
    expect(E.ensureAll).toHaveBeenCalledWith("review");
    expect(E.api.approveBig).toHaveBeenCalledTimes(1); expect(E.api.approveBig).toHaveBeenCalledWith({ p1: "s1" });
    expect(E.run.mock.calls[0][1].reload).toBe(true);
    expect(E.settle).toHaveBeenCalledWith([expect.objectContaining({ pid: "p1", label: "Approved ✓" })]);
    expect(E.undoLine().text).toBe("Approved 1 with 30+");
    expect(E.api.selSave).not.toHaveBeenCalled(); expect(E.api.boxFind).not.toHaveBeenCalled(); expect(E.api.genQueue).not.toHaveBeenCalled();
  });

  it("not every 30+ product loaded: the old note, nothing approved", async () => {
    const { ApproveAll30 } = await load();
    const E = engine({ ensureAll: vi.fn(async () => false) });
    await draw(<ApproveAll30 E={E} lift={oldLift} />);
    await press(btn());
    expect(E.setNote).toHaveBeenCalledWith("Not every 30+ product could be loaded — nothing approved. Tap again.");
    expect(E.api.approveBig).not.toHaveBeenCalled(); expect(E.run).not.toHaveBeenCalled();
  });
});
