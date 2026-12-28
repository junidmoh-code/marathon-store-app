// S66: the intake refill pop-up — which records it shows and in what order.
import { describe, it, expect, vi } from "vitest";
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: null, onAuthStateChanged: () => () => {} } }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "d1" }) }));
import { sheetSteps, mineAndPending, newestFirst, newestRestocks, putBackNotices, putBackKey, needsHubChoice, visibleSteps, canCancelStep, showingKey } from "./IntakeRefillSheet";
import { readFileSync } from "node:fs";

const rec = {
  kind: "sneaker", status: "pending", by: { uid: "u1", deviceId: "d1" },
  steps: {
    s1: { loc: "hub1", title: "Hub 1 refill required", lines: { "10": { size: "10", qty: 2 }, "6": { size: "6", qty: 3 }, "5_5": { size: "5.5", qty: 0 } } },
    s2: { loc: "hub3", title: "Hub 3 refill required", lines: {} },
  },
  done: { hub1: { "6": { qty: 3 } } },
};
describe("sheetSteps", () => {
  it("drops empty sizes and empty steps; sizes in shoe order; done carried", () => {
    const st = sheetSteps(rec);
    expect(st.map((s) => s.loc)).toEqual(["hub1"]);
    expect(st[0].lines.map((l) => l.size)).toEqual(["6", "10"]);
    expect(st[0].lines[0].done).toEqual({ qty: 3 });
  });
});
describe("S68 step 3 — Hub 2 takes what is left, on the spot", () => {
  it("shows s3 after s1 and s2", () => {
    const st = sheetSteps({
      kind: "clothing", status: "pending",
      steps: {
        s1: { loc: "marathon-pe", title: "Take to Marathon PE now", lines: { S: { size: "S", qty: 2 } } },
        s2: { loc: "concrete", title: "Take to Concrete now", lines: { S: { size: "S", qty: 2 } } },
        s3: { loc: "hub2", title: "Take to Hub 2 now", lines: { S: { size: "S", qty: 1 } } },
      },
    });
    expect(st.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(st[2].title).toBe("Take to Hub 2 now");
  });
});
describe("mineAndPending", () => {
  it("only this device's pending sneaker records; left / done / other device never", () => {
    expect(mineAndPending(rec, { deviceId: "d1", uid: "u9" })).toBe(true);
    expect(mineAndPending(rec, { deviceId: "d2", uid: "u1" })).toBe(false);
    expect(mineAndPending({ ...rec, status: "done" }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, left: { at: 1 } }, { deviceId: "d1" })).toBe(false);
    expect(mineAndPending({ ...rec, by: { uid: "u1" } }, { deviceId: "d1", uid: "u1" })).toBe(true);
  });
});

describe("S69 the product just saved comes first", () => {
  it("orders pending records newest save first, so an older Hub 2 step never hides a new Save", () => {
    const entries = [["p1796982035000", {}], ["p1796984395380", {}], ["p1796982408665", {}]];
    expect(entries.sort(newestFirst).map(([k]) => k)).toEqual(["p1796984395380", "p1796982408665", "p1796982035000"]);
  });
});
describe("S69 a restock of an older product sorts by when it was decided", () => {
  it("an old product id restocked now comes before a newer product saved earlier", () => {
    const e = [["p1796984395380", { at: 1796984395380 }], ["p1793024597110", { at: 1793024597110, restock: { at: 1796986000000 } }]];
    expect(e.sort(newestFirst).map(([k]) => k)).toEqual(["p1793024597110", "p1796984395380"]);
  });
});
describe("S69 restock watch list", () => {
  it("keeps this device's restocks and then the newest by restock time, max 20", () => {
    const list = Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`p${100 + i}`, { at: 1000 - i, deviceId: "x" }]));
    list.p1 = { at: 1, deviceId: "me" };
    const ids = newestRestocks(list, "me");
    expect(ids.length).toBe(20); expect(ids).toContain("p1"); expect(ids).toContain("p100"); expect(ids).not.toContain("p124");
  });
});

describe("S68 put-back notice — from the record, held until OK", () => {
  const T = Date.parse("2026-12-11T13:00:00Z");
  const base = (over = {}) => ({
    kind: "sneaker", status: "done", name: "Shoe", by: { deviceId: "d1" },
    steps: { s1: { loc: "hub1", lines: { "6": { size: "6", qty: 3 }, "7": { size: "7", qty: 2 } } } },
    done: { hub1: { "6": { qty: 1, at: T }, "7": { qty: 2, at: T } } }, ...over,
  });
  it("a closed record with fewer moved than planned still raises the notice", () => {
    const n = putBackNotices({ p1: base() }, { deviceId: "d1", nowMs: T + 60e3 });
    expect(n).toEqual([expect.objectContaining({ pid: "p1", size: "6", moved: 1, back: 2 })]);
  });
  it("is gone once acknowledged, on another device, or for old taps", () => {
    const rec = base();
    expect(putBackNotices({ p1: { ...rec, putBackAck: { [putBackKey(rec, "hub1", "6")]: { at: T } } } }, { deviceId: "d1", nowMs: T })).toEqual([]);
    expect(putBackNotices({ p1: rec }, { deviceId: "d2", nowMs: T })).toEqual([]);
    expect(putBackNotices({ p1: rec }, { deviceId: "d1", nowMs: T + 7 * 3600e3 })).toEqual([]);
    expect(putBackNotices({ p1: base({ done: { hub1: { "6": { qty: 1, at: Date.parse("2026-12-11T09:00:00Z") } } } }) }, { deviceId: "d1", nowMs: T })).toEqual([]);
  });
  it("a restock round keys its own acknowledgement", () => {
    expect(putBackKey({ round: 2 }, "hub1", "6")).toBe("r2_hub1_6");
    expect(putBackKey({}, "hub1", "6")).toBe("r0_hub1_6");
  });
});

// S70-DIVISION (Junid, 11 Dec 2026): ask first, then Hub 1 / Hub 2 for sneakers, then Hub 3.
describe("S70 division pop-up", () => {
  const me = { deviceId: "d1", uid: "u1" };
  const base = { kind: "sneaker", flow: "division", by: { deviceId: "d1", uid: "u1" } };
  it("a division-flow sneaker waiting for Marathon or Trophy shows", () => {
    expect(mineAndPending({ ...base, status: "ask" }, me)).toBe(true);
    expect(mineAndPending({ kind: "sneaker", status: "ask", by: base.by }, me)).toBe(false);   // a pre-S70 sneaker "ask" never existed
  });
  it("the hub choice comes up only once both shop steps are done", () => {
    const steps = { s1: { loc: "trophy", lines: { 6: { size: "6", qty: 1 } } }, s2: { loc: "marathon-pine", lines: { 6: { size: "6", qty: 1 } } } };
    expect(needsHubChoice({ ...base, status: "pending", steps })).toBe(false);
    const done = { trophy: { 6: { qty: 1 } }, "marathon-pine": { 6: { qty: 1 } } };
    expect(needsHubChoice({ ...base, status: "pending", steps, done })).toBe(true);
    expect(needsHubChoice({ ...base, status: "pending", steps, done, hubChoice: { hub: "hub2" } })).toBe(false);
    expect(needsHubChoice({ ...base, kind: "clothing", status: "pending", steps, done })).toBe(false);
  });
  it("step 4 (Hub 3) is listed after the chosen hub", () => {
    const r = { ...base, status: "pending", steps: { s3: { loc: "hub2", lines: { 6: { size: "6", qty: 3 } } }, s4: { loc: "hub3", lines: { 6: { size: "6", qty: 2 } } } } };
    expect(sheetSteps(r).map((s) => s.loc)).toEqual(["hub2", "hub3"]);
  });
});

describe("S131 the X on a location", () => {
  const r = { kind: "clothing", status: "pending", by: { uid: "u1" }, round: 1, steps: { s1: { loc: "marathon-pe", lines: { S: { size: "S", qty: 2 } } }, s2: { loc: "concrete", lines: { S: { size: "S", qty: 2 } } } }, done: {} };
  it("a cancelled location leaves the screen at once; the others stay", () => {
    expect(visibleSteps(r, "p1", {}).map((s) => s.loc)).toEqual(["marathon-pe", "concrete"]);
    expect(visibleSteps(r, "p1", { "p1/s1": true }).map((s) => s.loc)).toEqual(["concrete"]);
    expect(visibleSteps(r, "p1", { "p1/s1": true, "p1/s2": true })).toEqual([]);
  });
  it("the X is offered only while no size of the step was taken", () => {
    expect(canCancelStep(sheetSteps(r)[0])).toBe(true);
    expect(canCancelStep(sheetSteps({ ...r, done: { "marathon-pe": { S: { qty: 2 } } } })[0])).toBe(false);
  });
  it("a cancelled size is never a 'put back at Central' notice", () => {
    const c = { ...r, done: { "marathon-pe": { S: { qty: 0, cancelled: true, at: Date.parse("2026-12-21T10:00:00Z") } } } };
    expect(putBackNotices({ p1: c }, { uid: "u1", nowMs: Date.parse("2026-12-21T10:01:00Z") })).toEqual([]);
    const moved = { ...r, done: { "marathon-pe": { S: { qty: 1, at: Date.parse("2026-12-21T10:00:00Z") } } } };
    expect(putBackNotices({ p1: moved }, { uid: "u1", nowMs: Date.parse("2026-12-21T10:01:00Z") })).toHaveLength(1);
  });
});

describe("swiped away (Junid, 26 Dec 2026)", () => {
  it("the same record stays away; a restock of it, or another product, comes up", () => {
    const r = { at: 5000, round: 1 };
    expect(showingKey("p5", { ...r, done: { hub1: { 7: { qty: 1 } } } })).toBe(showingKey("p5", r));
    expect(showingKey("p5", { ...r, round: 2, restock: { at: 9000 } })).not.toBe(showingKey("p5", r));
    expect(showingKey("p6", r)).not.toBe(showingKey("p5", r));
  });
  it("hiding saves nothing", () => {
    const src = readFileSync("src/components/stock/IntakeRefillSheet.jsx", "utf8"), i = src.indexOf("const hide = ()"), line = src.slice(i, src.indexOf("\n", i));
    expect(line).toContain("setShut"); expect(line).not.toMatch(/update\(|httpsCallable|leave|ack|doCancel/i);
    expect(src).toContain("canClose: !busy");
  });
});
