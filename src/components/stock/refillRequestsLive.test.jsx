// [S125] The Refill queue's live fallback read: narrow queries, merged, with the
// whole node as the safety net. Renders the real useRefillRequests hook.
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { recentWindowStartIso, refillLiveKeys, mergeRefillAnswers } from "./refillRequestsLive";

const subs = {};
const keyOf = (r) => (r.q ? `${r.path}?${r.q.join("&")}` : r.path);
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path: path ?? "" }),
  query: (r, ...cons) => ({ path: r.path, q: cons.map((c) => c.tag) }),
  orderByChild: (c) => ({ tag: `orderByChild=${c}` }),
  orderByKey: () => ({ tag: "orderByKey" }),
  equalTo: (v) => ({ tag: `equalTo=${v}` }),
  startAt: (v) => ({ tag: `startAt=${v}` }),
  limitToLast: (n) => ({ tag: `limitToLast=${n}` }),
  onValue: (r, cb, errCb) => { const k = keyOf(r); subs[k] = { cb, errCb }; return () => { delete subs[k]; }; },
  goOffline: vi.fn(), goOnline: vi.fn(),
  update: vi.fn(), get: vi.fn(),
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1" } } }));

const { useRefillRequests, useRefillRequestsState, _setNarrowRefillForTests, narrowRefillInMode } = await import("./useStock.js");
const { _resetSharedLiveReadsForTests } = await import("../../utils/sharedLiveRead.js");

let seen;
function Probe({ status }) { seen = useRefillRequests(status); return null; }
const mount = (status) => { let t; act(() => { t = TestRenderer.create(<Probe status={status} />); }); return t; };
const snap = (v) => ({ val: () => v });
const openKey = () => Object.keys(subs).find((k) => k.endsWith("equalTo=null"));
const recentKey = () => Object.keys(subs).find((k) => k.includes("startAt="));

beforeEach(() => { _setNarrowRefillForTests(true); _resetSharedLiveReadsForTests(); for (const k of Object.keys(subs)) delete subs[k]; seen = undefined; });

describe("recentWindowStartIso", () => {
  it("is SA midnight at the start of yesterday", () => {
    // 19 Dec 2026 09:50 SAST = 07:50Z → yesterday 18 Dec 00:00 SAST = 17 Dec 22:00Z
    expect(recentWindowStartIso(Date.parse("2026-12-19T07:50:00Z"))).toBe("2026-12-17T22:00:00.000Z");
    // 00:30 SAST on the 19th (= 22:30Z on the 18th) is still the 19th in SA
    expect(recentWindowStartIso(Date.parse("2026-12-18T22:30:00Z"))).toBe("2026-12-17T22:00:00.000Z");
    // 23:30 SAST on the 18th (= 21:30Z) is the 18th → window starts 17 Dec 00:00 SAST
    expect(recentWindowStartIso(Date.parse("2026-12-18T21:30:00Z"))).toBe("2026-12-16T22:00:00.000Z");
  });
  it("names both queries completely", () => {
    const k = refillLiveKeys(Date.parse("2026-12-19T07:50:00Z"));
    expect(k.open).toBe("refill_requests?orderByChild=resolvedAt&equalTo=null");
    expect(k.recent).toContain("startAt=2026-12-17T22%3A00%3A00.000Z");
  });
  it("merge: the recent answer wins for a row in both", () => {
    expect(mergeRefillAnswers({ a: { status: "open" }, b: { status: "open" } }, { a: { status: "fulfilled" } }))
      .toEqual({ a: { status: "fulfilled" }, b: { status: "open" } });
    expect(mergeRefillAnswers(null, null)).toEqual({});
  });
});

describe("the narrow read is a production-only mode, like the listener hold", () => {
  it("is on in every mode but the test runner", () => {
    expect(narrowRefillInMode("production")).toBe(true);
    expect(narrowRefillInMode("development")).toBe(true);
    expect(narrowRefillInMode("test")).toBe(false);
  });
  it("switched off, the hook reads the whole node (what the chokepoint tests expect)", () => {
    _setNarrowRefillForTests(false);
    mount("open");
    expect(subs["refill_requests"]).toBeTruthy();
    expect(openKey()).toBeUndefined();
  });
});

describe("useRefillRequests on a device the mirror is not serving", () => {
  it("opens the two narrow queries and NEVER the whole node", () => {
    mount("open");
    expect(openKey()).toBeTruthy();
    expect(recentKey()).toBeTruthy();
    expect(subs["refill_requests"]).toBeUndefined();
  });
  it("answers only when BOTH queries have, then merges them", () => {
    mount();
    expect(seen).toEqual([]);
    act(() => { subs[openKey()].cb(snap({ r1: { status: "open", qty: 1 } })); });
    expect(seen).toEqual([]);                       // still waiting on the recent query
    act(() => { subs[recentKey()].cb(snap({ r2: { status: "fulfilled" } })); });
    expect(seen.map((r) => r.id).sort()).toEqual(["r1", "r2"]);
  });
  it('status "open" still filters to open rows', () => {
    mount("open");
    act(() => { subs[openKey()].cb(snap({ r1: { status: "open" } })); subs[recentKey()].cb(snap({ r2: { status: "fulfilled" } })); });
    expect(seen.map((r) => r.id)).toEqual(["r1"]);
  });
  it("a row that is fulfilled leaves the open answer and arrives in the recent one — it keeps reading fulfilled", () => {
    mount();
    act(() => { subs[openKey()].cb(snap({ r1: { status: "open" } })); subs[recentKey()].cb(snap({})); });
    expect(seen.find((r) => r.id === "r1").status).toBe("open");
    act(() => { subs[openKey()].cb(snap(null)); subs[recentKey()].cb(snap({ r1: { status: "fulfilled" } })); });
    expect(seen.find((r) => r.id === "r1").status).toBe("fulfilled");
  });
  it("an error on either query falls back to the whole node — the screen is never blanked", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mount();
    act(() => { subs[openKey()].errCb(new Error("Index not defined")); });
    expect(subs["refill_requests"]).toBeTruthy();   // the old whole-node read is open
    act(() => { subs["refill_requests"].cb(snap({ w1: { status: "open" }, w2: { status: "fulfilled" } })); });
    expect(seen.map((r) => r.id).sort()).toEqual(["w1", "w2"]);
    warn.mockRestore();
  });
  it("an error on the RECENT query falls back too", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mount();
    act(() => { subs[recentKey()].errCb(new Error("permission_denied")); });
    expect(subs["refill_requests"]).toBeTruthy();
    warn.mockRestore();
  });
  it("unmount releases both narrow queries", () => {
    const t = mount();
    expect(openKey() && recentKey()).toBeTruthy();
    act(() => { t.unmount(); });
    expect(openKey()).toBeUndefined();
    expect(recentKey()).toBeUndefined();
  });
  it("unmount after a fallback releases the whole-node listener too", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = mount();
    act(() => { subs[openKey()].errCb(new Error("permission_denied")); });
    expect(subs["refill_requests"]).toBeTruthy();
    act(() => { t.unmount(); });
    expect(subs["refill_requests"]).toBeUndefined();
    expect(recentKey()).toBeUndefined();
    warn.mockRestore();
  });
});

describe("useRefillRequestsState (Missing Products): the same two narrow queries, never the whole node", () => {
  it("opens open + recent, settles on both, and subscribes to nothing else", () => {
    let st;
    function P() { st = useRefillRequestsState(); return null; }
    act(() => { TestRenderer.create(<P />); });
    expect(Object.keys(subs).every((k) => k !== "refill_requests")).toBe(true);
    expect(openKey()).toBeTruthy();
    expect(recentKey()).toBeTruthy();
    act(() => { subs[openKey()].cb(snap({ a: { status: "open" } })); subs[recentKey()].cb(snap({ b: { status: "fulfilled" } })); });
    expect(Object.keys(st.value).sort()).toEqual(["a", "b"]);
    expect(st.settled).toBe(true);
  });
});

describe("Missing Products / Missing Footwear: a cancelled query never becomes the whole node (S147)", () => {
  const hooks = {
    "Missing Products": () => { const st = useRefillRequestsState(); return st.value && Object.keys(st.value).sort(); },
    "Missing Footwear": () => useRefillRequests(undefined, { onlyNarrow: true }).map((r) => r.id).sort(),
  };
  for (const [name, use] of Object.entries(hooks)) {
    it(`${name}: asked again small, the last known rows stay, and it recovers by itself`, () => {
      vi.useFakeTimers();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        let got;
        function P() { got = use(); return null; }
        let t; act(() => { t = TestRenderer.create(<P />); });
        act(() => { subs[openKey()].cb(snap({ a: { status: "open" } })); subs[recentKey()].cb(snap({ b: { status: "fulfilled" } })); });
        expect(got).toEqual(["a", "b"]);
        const key = openKey();
        for (let i = 0; i < 6; i += 1) {
          const dead = subs[key];
          act(() => { dead.errCb(new Error("permission_denied")); });
          if (i === 0) expect(got).toEqual(["a", "b"]);
          act(() => { vi.advanceTimersByTime(60_000); });
          expect(subs["refill_requests"]).toBeUndefined();
          expect(subs[key]).toBeTruthy();
          expect(subs[key]).not.toBe(dead);
        }
        act(() => { subs[key].cb(snap({ a: { status: "open" }, c: { status: "open" } })); });
        expect(got).toEqual(["a", "b", "c"]);
        const last = subs[key];
        act(() => { last.errCb(new Error("permission_denied")); });
        act(() => { t.unmount(); });
        act(() => { vi.advanceTimersByTime(120_000); });
        expect(subs[key]).toBe(last);                 // not asked for again after the screen closed
        expect(recentKey()).toBeUndefined();
      } finally { warn.mockRestore(); vi.useRealTimers(); }
    });
  }
  it("a read that stays refused is reported as failed, not as an empty list", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      let st;
      function P() { st = useRefillRequestsState(); return null; }
      act(() => { TestRenderer.create(<P />); });
      act(() => { subs[openKey()].errCb(new Error("permission_denied")); });
      expect(st.settled).toBe(false);
      act(() => { vi.advanceTimersByTime(2000); });
      act(() => { subs[openKey()].errCb(new Error("permission_denied")); });
      expect(st).toMatchObject({ settled: true, error: true, value: null });
    } finally { warn.mockRestore(); vi.useRealTimers(); }
  });
});
