// P09-intake: the new intake pop-up makes exactly the calls and record writes today's makes, tap for tap.
// Both are drawn over the same made-up records; firebase is a fake that only records.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { draw, fakePage } from "./P09-intake-testkit";

const F = vi.hoisted(() => ({ data: {}, log: [], fail: null }));
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));   // on here; off: P09-intake-off.test.jsx
vi.mock("react-dom", async (orig) => ({ ...(await orig()), createPortal: (node) => node }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: { uid: "u1" }, onAuthStateChanged: (cb) => { cb({ uid: "u1" }); return () => {}; } } }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "d1" }) }));
vi.mock("firebase/database", () => {
  const at = (p) => p.split("/").filter(Boolean).reduce((n, k) => (n == null ? null : n[k] ?? null), F.data);
  return {
    ref: (_db, path = "") => ({ path }), query: (r) => r, orderByKey: () => null, limitToLast: () => null,
    onValue: (r, cb) => { cb({ val: () => at(r.path) }); return () => {}; },
    update: async (r, v) => { F.log.push({ k: "update", path: r.path, v }); },
  };
});
vi.mock("firebase/functions", () => ({
  httpsCallable: (_f, name) => async (data) => { F.log.push({ k: "call", name, data }); if (F.fail) { const e = new Error("no"); e.code = F.fail; throw e; } return { data: {} }; },
}));

fakePage();
const { default: OldSheet } = await import("../../components/stock/IntakeRefillSheet.jsx");
const { IntakeSheet } = await import("./P09-intake-sheet.jsx");

const NOW = Date.now(), by = { uid: "u1" }, PID = "p1";
const REC = {
  ask: { kind: "sneaker", flow: "division", status: "ask", name: "Shoe", by, at: NOW },
  hub: { kind: "sneaker", flow: "division", status: "pending", name: "Shoe", by, at: NOW, steps: { s1: { loc: "marathon-pe", lines: { 8: { size: "8", qty: 1 } } } }, done: { "marathon-pe": { 8: { qty: 1, at: NOW } } } },
  take: { kind: "sneaker", status: "pending", name: "Shoe", by, at: NOW, reason: "New stock", steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 }, 9: { size: "9", qty: 1 } } } } },
  finish: { kind: "clothing", status: "pending", name: "Tee", by, at: NOW, steps: { s1: { loc: "marathon-pe", lines: { M: { size: "M", qty: 1 } } } }, done: { "marathon-pe": { M: { qty: 1, at: NOW } } } },
  putBack: { kind: "sneaker", status: "done", name: "Shoe", by, at: NOW, steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } }, done: { hub1: { 8: { qty: 1, at: NOW - 600000 } } } },
  notice: { kind: "clothing", status: "nothing", notice: "No number for this category at Trophy.", name: "Tee", by, at: NOW },
};
afterEach(() => { F.log = []; F.fail = null; });

/** A tap: an attribute and its value, or the words on a button. */
const pick = (S, t) => (t instanceof RegExp ? S.button(t) : S.find((p) => p[t[0]] !== undefined && (t[1] === undefined || String(p[t[0]]) === t[1]) && typeof p.onClick === "function"));
/** Draw one sheet over the record, do the taps, and give back what it called and wrote. */
async function run(Sheet, rec, taps) {
  F.data = { settings: { autosolve: { intake: { [PID]: rec } } } }; F.log = [];
  const S = await draw(<Sheet />);
  for (const t of taps) { const n = pick(S, t); expect(n, String(t)).toBeTruthy(); await S.tap(n); }
  await S.done();
  return F.log.map(({ k, name, path, data, v }) => (k === "call" ? { name, data } : { path, keys: Object.keys(v) }));
}
const same = async (rec, oldTaps, newTaps = oldTaps) => {
  const a = await run(OldSheet, rec, oldTaps), b = await run(IntakeSheet, rec, newTaps);
  expect(a.length, "today's sheet did something").toBeGreaterThan(0);
  expect(b).toEqual(a);
  return a;
};

describe("the new intake pop-up calls and writes what today's does", () => {
  it("choosing a store takes two taps", async () => {
    const a = await same(REC.ask, [["data-shop", "trophy"], ["data-shop", "trophy"]]);
    expect(a).toEqual([{ name: "intakeAutoSolveChoose", data: { pid: PID, shop: "trophy" } }]);
  });
  it("one tap on a store saves nothing", async () => {
    expect(await run(IntakeSheet, REC.ask, [["data-shop", "trophy"]])).toEqual([]);
  });
  it("choosing a hub", async () => { await same(REC.hub, [["data-hub", "hub2"], ["data-hub", "hub2"]]); });
  it("a size taken", async () => {
    const a = await same(REC.take, [["data-confirm", "9"]]);
    expect(a).toEqual([{ name: "intakeAutoSolveConfirm", data: { pid: PID, step: "s1", key: "9" } }]);
  });
  it("cancelling a step asks first, then cancels", async () => {
    const a = await same(REC.take, [["data-cancel-x"], ["data-cancel-yes"]], [["data-cancel-x"], /^Yes, Cancel Hub 1$/]);
    expect(a).toEqual([{ name: "intakeAutoSolveCancel", data: { pid: PID, step: "s1" } }]);
  });
  it("Back on the cancel question cancels nothing", async () => {
    expect(await run(IntakeSheet, REC.take, [["data-cancel-x"], /^Back$/])).toEqual([]);
  });
  it("finishing a shop step", async () => { await same(REC.finish, [["data-finish"]]); });
  it("the put-back notice's OK", async () => {
    const a = await same(REC.putBack, [["data-put-back-ok"]]);
    expect(a[0].path).toBe(`settings/autosolve/intake/${PID}/putBackAck`);
  });
  it("the put-back notice is drawn with the kit, with today's words", async () => {
    F.data = { settings: { autosolve: { intake: { [PID]: REC.putBack } } } };
    const S = await draw(<IntakeSheet />);
    const t = S.text();
    for (const w of ["Shoe", "Size 8: only 1 moved", "Put 1 back at Central", "OK, 1 back at Central"]) expect(t).toContain(w);
    expect(S.find((p) => typeof p.style === "object" && p.style?.zIndex !== undefined)).toBeNull();
    await S.done();
  });
  it("leaving a product the server refuses", async () => {
    F.fail = "permission-denied";
    const a = await run(OldSheet, REC.take, [["data-confirm", "8"], /^Can't finish/]);
    F.fail = "permission-denied";
    const b = await run(IntakeSheet, REC.take, [["data-confirm", "8"], /^Can't Finish/]);
    expect(b).toEqual(a);
    expect(a.map((x) => x.path || x.name)).toEqual(["intakeAutoSolveConfirm", `settings/autosolve/intake/${PID}`]);
  });
  it("a nothing-to-move record with no step left draws nothing, as today (the lifted piece stops at line 201)", async () => {
    for (const Sheet of [OldSheet, IntakeSheet]) {
      F.data = { settings: { autosolve: { intake: { [PID]: REC.notice } } } };
      const S = await draw(<Sheet />);
      expect(S.find((p) => p["data-intake-sheet"] !== undefined)).toBeNull();
      await S.done();
    }
  });
  it("the nothing-to-move notice, when a step is still open, is shown by both", async () => {
    const rec = { ...REC.notice, steps: REC.take.steps };
    for (const Sheet of [OldSheet, IntakeSheet]) {
      F.data = { settings: { autosolve: { intake: { [PID]: rec } } } };
      const S = await draw(<Sheet />);
      expect(S.text()).toContain(REC.notice.notice);
      await S.done();
    }
  });
  it("the nothing-to-move notice's OK writes the same noticeAck", async () => {
    const a = await same({ ...REC.notice, steps: REC.take.steps }, [/^OK$/], [["data-notice-ok"]]);
    expect(a).toEqual([{ path: `settings/autosolve/intake/${PID}`, keys: ["noticeAck"] }]);
  });
  it("draws nothing when nothing waits", async () => {
    F.data = {};
    const S = await draw(<IntakeSheet />);
    expect(S.find((p) => p["data-intake-sheet"] !== undefined)).toBeNull();
    await S.done();
  });
});
