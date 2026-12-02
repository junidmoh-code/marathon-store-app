// ─── A SECTION CHANGE MUST NOT READ THE SAME DATA AGAIN ──────────────────────
//
// Junid, 1 Dec 2026: "In Source, open the Refill section, check Closing, go to
// the Hub 1 section, come back: it loads again from scratch."
//
// Two things were being thrown away on every section change, and these tests
// hold both:
//
//   1. THE DATA. Each component that read a mirrored path rebuilt it from
//      IndexedDB for itself and dropped it on unmount. Now there is one
//      ref-counted store per path (mirroredPathStores.js): one read for any
//      number of screens, kept across a section change, handed to a mounting
//      screen on its FIRST render.
//   2. THE SCREEN. The section itself was unmounted. KeepAlivePanes keeps it
//      mounted and hidden, so its own state survives.
//
// Everything here goes through the PRODUCTION hooks — useStock's usePathState
// → useMirroredPath → the shared store — with only the bottom of the stack
// (the IndexedDB read, the health check, auth) replaced.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { useState } from "react";
import TestRenderer, { act } from "react-test-renderer";

const onValue = vi.fn(() => () => {});
vi.mock("firebase/database", () => ({
  ref: (db, path) => ({ path }), onValue: (...a) => onValue(...a), query: (r) => r,
  orderByKey: () => ({}), orderByChild: () => ({}), startAt: () => ({}), startAfter: () => ({}), endAt: () => ({}),
  limitToFirst: () => ({}), limitToLast: () => ({}), equalTo: () => ({}),
  get: vi.fn(), update: vi.fn(), push: vi.fn(), runTransaction: vi.fn(), set: vi.fn(), remove: vi.fn(),
  serverTimestamp: () => ({}), goOffline: () => {}, goOnline: () => {},
}));
vi.mock("firebase/auth", () => ({
  onAuthStateChanged: (auth, cb) => { cb({ uid: "u1", isAnonymous: false }); return () => {}; },
  getAuth: () => ({ currentUser: { uid: "u1", isAnonymous: false } }),
  GoogleAuthProvider: class {},
}));
vi.mock("../../firebase", () => ({
  database: {}, auth: { currentUser: { uid: "u1", isAnonymous: false } },
  storage: {}, app: {}, functions: {}, functionsUS: {}, googleProvider: {},
}));

// The sign-out signal, captured so a test can fire it.
const identityListeners = [];
vi.mock("../../utils/identityChange", () => ({
  onIdentityChange: (fn) => { identityListeners.push(fn); return () => {}; },
}));

// The bottom of the stack: what the device's local copy holds, and a count of
// every time it is rebuilt.
let world = {};
let readGate = null;   // when set, reads wait on it — "the rebuild is in flight"
const readMirroredPath = vi.fn(async (_db, path) => {
  if (readGate) await readGate;
  return path in world ? structuredClone(world[path]) : null;
});
vi.mock("../localReads", async (orig) => {
  const real = await orig();
  return { ...real, readMirroredPath: (...a) => readMirroredPath(...a) };
});
vi.mock("../mirrorDbHandle", () => ({ getMirrorDbHandle: () => Promise.resolve({}) }));
let verdict = "yes";
vi.mock("../health", () => ({ legVerdict: async () => verdict, isLegUsable: async () => verdict === "yes" }));

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

import { usePathState } from "../../components/stock/useStock";
import KeepAlivePanes from "../../components/shared/KeepAlivePanes.jsx";
import { setMirrorSwitchValue, _resetMirrorSwitchForTests } from "../killSwitch";
import { setServingLegs, _resetServingForTests } from "../serving";
import { bumpLegs, _resetMirrorSignalForTests } from "../mirrorSignal";
import { MIRROR_LEGS } from "../nodes";
import {
  HOLD_MS, destroyAllMirroredPathStores, _setHoldingForTests, _mirroredPathStoreStatsForTests, mirroredPathStore,
} from "../mirroredPathStores";

const REFILLS = { r1: { status: "open", productId: "p1", size: "9" }, r2: { status: "open", productId: "p2", size: "10" } };
const flush = async () => { for (let i = 0; i < 8; i += 1) await act(async () => { await Promise.resolve(); }); };
const reads = (path) => readMirroredPath.mock.calls.filter((c) => c[1] === path).length;

// A Source-like screen: sections that each read the shared refill list and
// their own shelf, behind a switcher. `renders` records what every render of
// every section was handed.
const renders = [];
function Section({ name, shelf }) {
  const requests = usePathState("refill_requests");
  const cells = usePathState(`stock/${shelf}`);
  const [opened, setOpened] = useState(0);            // the section's own UI state
  renders.push({ name, settled: requests.settled, rows: requests.value ? Object.keys(requests.value).length : 0, shelfSettled: cells.settled });
  return <button data-section={name} onClick={() => setOpened((n) => n + 1)}>{`${name}:${opened}`}</button>;
}
let setTab;
function Screen({ keepAlive }) {
  const [tab, set] = useState("hub2");
  setTab = set;
  const body = (
    <>
      {tab === "hub2" && <Section name="hub2" shelf="hub2" />}
      {tab === "hub1" && <Section name="hub1" shelf="hub1" />}
    </>
  );
  // The switcher's own read of the list, as SourceView has for its badges.
  const badge = usePathState("refill_requests");
  void badge;
  return keepAlive ? <KeepAlivePanes activeKey={tab}>{body.props.children}</KeepAlivePanes> : body;
}

beforeEach(() => {
  vi.useFakeTimers();
  store.clear(); renders.length = 0; readMirroredPath.mockClear(); onValue.mockClear();
  world = { refill_requests: REFILLS, "stock/hub1": { p1: { 9: { qty: 1 } } }, "stock/hub2": { p2: { 10: { qty: 2 } } } };
  verdict = "yes"; readGate = null;
  _resetMirrorSwitchForTests(); _resetServingForTests(); _resetMirrorSignalForTests();
  destroyAllMirroredPathStores();
  setMirrorSwitchValue(true);
  setServingLegs(MIRROR_LEGS.map((l) => l.name), "u1");
  _setHoldingForTests(true);
});
afterEach(() => {
  destroyAllMirroredPathStores();
  _setHoldingForTests(false);
  vi.useRealTimers();
});

describe("one local read per source across section switches", () => {
  it("three readers of the refill list cost ONE rebuild, and no live listener", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    expect(reads("refill_requests")).toBe(1);        // the switcher + the section share it
    expect(onValue).not.toHaveBeenCalled();
    r.unmount();
  });

  it("Hub 2 → Hub 1 → back to Hub 2: the list is read once in all, and each shelf once", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    await act(async () => { setTab("hub1"); }); await flush();
    await act(async () => { setTab("hub2"); }); await flush();
    await act(async () => { setTab("hub1"); }); await flush();
    expect(reads("refill_requests")).toBe(1);
    expect(reads("stock/hub2")).toBe(1);             // left, held, come back to — not read again
    expect(reads("stock/hub1")).toBe(1);
    expect(onValue).not.toHaveBeenCalled();
    r.unmount();
  });

  it("a section that mounts later is handed the rows on its FIRST render — no pending frame", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    renders.length = 0;
    await act(async () => { setTab("hub1"); });       // a brand-new component for Hub 1
    const first = renders.find((x) => x.name === "hub1");
    expect(first).toMatchObject({ settled: true, rows: 2 });
    await flush();
    // …and coming back to Hub 2 (remounted here — no keep-alive in this test)
    // finds BOTH its list and its shelf already there.
    renders.length = 0;
    await act(async () => { setTab("hub2"); });
    expect(renders.find((x) => x.name === "hub2")).toMatchObject({ settled: true, rows: 2, shelfSettled: true });
    expect(renders.every((x) => x.rows === 2)).toBe(true);
    r.unmount();
  });

  it("a change-feed pass re-reads ONCE for every screen showing the path, and nobody is shown an empty list meanwhile", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    let open; readGate = new Promise((res) => { open = res; });
    world.refill_requests = { ...REFILLS, r3: { status: "open", productId: "p3", size: "8" } };
    renders.length = 0;
    await act(async () => { bumpLegs(["refills"]); });
    await flush();
    expect(renders.every((x) => x.rows === 2 && x.settled)).toBe(true);   // the old rows stay up during the rebuild
    readGate = null; open();
    await flush();
    expect(reads("refill_requests")).toBe(2);                              // one more, not one per reader
    expect(renders[renders.length - 1].rows).toBe(3);
    r.unmount();
  });

  it("a pass that moves ANOTHER leg re-reads nothing here", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    await act(async () => { bumpLegs(["orders"]); }); await flush();
    expect(reads("refill_requests")).toBe(1);
    expect(reads("stock/hub2")).toBe(1);
    r.unmount();
  });
});

describe("the copy is held for a while, then given back", () => {
  it("leaving the whole screen keeps the copy for HOLD_MS — coming back inside it reads nothing", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    await act(async () => { r.unmount(); });
    expect(_mirroredPathStoreStatsForTests().refill_requests).toMatchObject({ consumers: 0, isOpen: true, hasPendingRelease: true });
    await act(async () => { vi.advanceTimersByTime(HOLD_MS - 1000); });
    renders.length = 0;
    await act(async () => { r = TestRenderer.create(<Screen />); });
    expect(renders[0]).toMatchObject({ settled: true, rows: 2 });           // painted from the held copy
    await flush();
    expect(reads("refill_requests")).toBe(1);
    r.unmount();
  });

  it("with nobody back, the copy is dropped when the hold runs out", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    await act(async () => { r.unmount(); });
    await act(async () => { vi.advanceTimersByTime(HOLD_MS + 1); });
    const s = _mirroredPathStoreStatsForTests();
    expect(s.refill_requests).toMatchObject({ isOpen: false, hasPendingRelease: false });
    expect(mirroredPathStore("refill_requests").getSnapshot().value).toBe(null);
  });

  it("a held 'cannot answer' is asked again by the next screen rather than handed over", async () => {
    verdict = "no";
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    expect(mirroredPathStore("refill_requests").getSnapshot().verdict).toBe("fallback");
    await act(async () => { r.unmount(); });
    // with nobody reading, the held "cannot answer" is not what a first render sees
    expect(mirroredPathStore("refill_requests").getSnapshot()).toMatchObject({ settled: false });
    expect(mirroredPathStore("refill_requests").getSnapshot().verdict).not.toBe("fallback");
    verdict = "yes";
    renders.length = 0;
    await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    expect(renders[renders.length - 1]).toMatchObject({ settled: true, rows: 2 });
    r.unmount();
  });
});

describe("sign-out closes every shared store, synchronously", () => {
  it("the identity change drops every copy inside the callback — no timer, nothing left open", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    expect(identityListeners.length).toBeGreaterThan(0);
    const held = mirroredPathStore("refill_requests");
    expect(held.getSnapshot().value).toEqual(REFILLS);
    // Fired OUTSIDE act and with no timer advance: what is true on the very
    // next line is what was done synchronously.
    for (const fn of identityListeners) fn(null);
    expect(held._state()).toEqual({ consumers: 0, isOpen: false, hasPendingRelease: false });
    expect(held.getSnapshot().value).toBe(null);
    expect(_mirroredPathStoreStatsForTests()).toEqual({});
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => { r.unmount(); });
  });

  it("a copy being HELD for nobody goes on sign-out too, and its timer with it", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen />); });
    await flush();
    await act(async () => { r.unmount(); });
    const held = mirroredPathStore("refill_requests");
    expect(held._state().hasPendingRelease).toBe(true);
    for (const fn of identityListeners) fn("someone-else");
    expect(held._state()).toEqual({ consumers: 0, isOpen: false, hasPendingRelease: false });
    expect(held.getSnapshot().value).toBe(null);
  });
});

describe("a section left is kept, with its own state", () => {
  it("KeepAlivePanes: the section is not unmounted, its state survives, and it is hidden — not removed", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen keepAlive />); });
    await flush();
    const btn = (name) => r.root.findAll((n) => n.props["data-section"] === name)[0];
    await act(async () => { btn("hub2").props.onClick(); });
    await act(async () => { btn("hub2").props.onClick(); });
    expect(btn("hub2").children.join("")).toBe("hub2:2");
    await act(async () => { setTab("hub1"); }); await flush();
    // Hub 2 is still in the tree, hidden, with its state.
    const pane = (k) => r.root.findAll((n) => n.props["data-keep-alive-pane"] === k)[0];
    expect(pane("hub2").props.hidden).toBe(true);
    expect(pane("hub2").props.style.display).toBe("none");
    expect(pane("hub1").props.hidden).toBe(false);
    expect(pane("hub1").props.style.display).toBe("contents");
    expect(btn("hub2").children.join("")).toBe("hub2:2");
    await act(async () => { setTab("hub2"); });
    expect(btn("hub2").children.join("")).toBe("hub2:2");
    expect(pane("hub2").props.hidden).toBe(false);
    // and the whole walk read each source once
    expect(reads("refill_requests")).toBe(1);
    expect(reads("stock/hub2")).toBe(1);
    expect(reads("stock/hub1")).toBe(1);
    r.unmount();
  });

  it("a hidden section is not re-rendered by its parent, but still follows its own data", async () => {
    let r; await act(async () => { r = TestRenderer.create(<Screen keepAlive />); });
    await flush();
    await act(async () => { setTab("hub1"); }); await flush();
    renders.length = 0;
    await act(async () => { setTab("hub1"); });                    // a parent re-render with nothing changed
    expect(renders.filter((x) => x.name === "hub2")).toEqual([]);
    world.refill_requests = { ...REFILLS, r3: { status: "open" } };
    await act(async () => { bumpLegs(["refills"]); }); await flush();
    const hidden = renders.filter((x) => x.name === "hub2");
    expect(hidden[hidden.length - 1].rows).toBe(3);                // current the moment it is shown again
    r.unmount();
  });

  it("keeps at most `max` sections; the one shown longest ago is dropped", async () => {
    function Many() {
      const [tab, set] = useState("a"); setTab = set;
      return (
        <KeepAlivePanes activeKey={tab} max={2}>
          {tab === "a" && <Section name="a" shelf="hub1" />}
          {tab === "b" && <Section name="b" shelf="hub1" />}
          {tab === "c" && <Section name="c" shelf="hub1" />}
        </KeepAlivePanes>
      );
    }
    let r; await act(async () => { r = TestRenderer.create(<Many />); });
    await act(async () => { setTab("b"); });
    await act(async () => { setTab("c"); });
    const keys = r.root.findAll((n) => n.props["data-keep-alive-pane"] != null).map((n) => n.props["data-keep-alive-pane"]);
    expect(keys.sort()).toEqual(["b", "c"]);
    await act(async () => { setTab("b"); });                       // showing b again makes c the oldest
    await act(async () => { setTab("a"); });
    const after = r.root.findAll((n) => n.props["data-keep-alive-pane"] != null).map((n) => n.props["data-keep-alive-pane"]);
    expect(after.sort()).toEqual(["a", "b"]);
    r.unmount();
  });

  it("a section nobody has come back to for five minutes is let go, and its data store with it; the one showing never is", async () => {
    function Two() {
      const [tab, set] = useState("a"); setTab = set;
      return (
        <KeepAlivePanes activeKey={tab} idleMs={5 * 60 * 1000}>
          {tab === "a" && <Section name="a" shelf="hub1" />}
          {tab === "b" && <Section name="b" shelf="hub1" />}
        </KeepAlivePanes>
      );
    }
    const paneKeys = (r) => r.root.findAll((n) => n.props["data-keep-alive-pane"] != null).map((n) => n.props["data-keep-alive-pane"]).sort();
    let r; await act(async () => { r = TestRenderer.create(<Two />); });
    await act(async () => { setTab("b"); });
    expect(paneKeys(r)).toEqual(["a", "b"]);
    await act(async () => { vi.advanceTimersByTime(4 * 60 * 1000); });
    expect(paneKeys(r)).toEqual(["a", "b"]);                       // not yet
    await act(async () => { vi.advanceTimersByTime(61 * 1000); });
    expect(paneKeys(r)).toEqual(["b"]);                            // a is unmounted; b, showing, stays
    await act(async () => { vi.advanceTimersByTime(60 * 60 * 1000); });
    expect(paneKeys(r)).toEqual(["b"]);
    r.unmount();
  });
});
