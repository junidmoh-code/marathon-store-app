// The generic lifecycle. insightsLogStore.test.js exercises the same module
// through its /insights_log wrapper; these are the parts that wrapper never
// reaches: a non-array answer, no hold, and a source that answers inside open().
import { describe, it, expect, vi } from "vitest";
import { createRefCountedStore } from "./refCountedStore";

function clock() {
  let seq = 0; const timers = new Map();
  return {
    setTimeoutFn: (fn, ms) => { seq += 1; timers.set(seq, { fn, ms }); return seq; },
    clearTimeoutFn: (id) => timers.delete(id),
    fire: () => { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } },
    pending: () => timers.size,
  };
}

describe("createRefCountedStore", () => {
  it("opens ONE source for any number of consumers, and only on the first retain", () => {
    const open = vi.fn(() => () => {});
    const s = createRefCountedStore({ open, initial: null });
    expect(open).not.toHaveBeenCalled();
    s.retain(); s.retain(); s.retain();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it("holds the answer through the release delay, so a returning consumer reads it at once and nothing reopens", () => {
    const c = clock(); let push;
    const close = vi.fn();
    const open = vi.fn((onData) => { push = onData; return close; });
    const s = createRefCountedStore({ open, initial: "none", releaseDelayMs: 1000, ...c });
    s.retain(); push({ rows: 3 });
    s.release();                                   // the screen unmounts
    expect(close).not.toHaveBeenCalled();
    expect(s.getSnapshot()).toEqual({ rows: 3 });  // still there for the next screen
    s.retain();                                    // the next screen mounts
    expect(open).toHaveBeenCalledTimes(1);
    expect(c.pending()).toBe(0);                   // the pending release was cancelled
    expect(s.getSnapshot()).toEqual({ rows: 3 });
  });

  it("closes and drops the answer when the delay runs out with nobody back", () => {
    const c = clock(); let push; const close = vi.fn();
    const s = createRefCountedStore({ open: (onData) => { push = onData; return close; }, initial: "none", releaseDelayMs: 1000, ...c });
    const seen = []; s.subscribe(() => seen.push(s.getSnapshot()));
    s.retain(); push("big"); s.release(); c.fire();
    expect(close).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot()).toBe("none");
    expect(seen).toEqual(["big", "none"]);         // consumers are told it went
  });

  it("with no delay, the last release closes in the same tick", () => {
    const close = vi.fn();
    const s = createRefCountedStore({ open: () => close, releaseDelayMs: 0 });
    s.retain(); s.release();
    expect(close).toHaveBeenCalledTimes(1);
    expect(s._state()).toEqual({ consumers: 0, isOpen: false, hasPendingRelease: false });
  });

  it("destroy() closes NOW, cancels the pending release and drops the answer", () => {
    const c = clock(); let push; const close = vi.fn();
    const s = createRefCountedStore({ open: (onData) => { push = onData; return close; }, initial: null, releaseDelayMs: 1000, ...c });
    s.retain(); push("x"); s.release();
    expect(c.pending()).toBe(1);
    s.destroy();
    expect(close).toHaveBeenCalledTimes(1);
    expect(c.pending()).toBe(0);
    expect(s.getSnapshot()).toBe(null);
  });

  it("a source that answers synchronously inside open() is stored, and one closed inside its own answer stays closed", () => {
    const s = createRefCountedStore({ open: (onData) => { onData("now"); return () => {}; }, initial: null });
    s.retain();
    expect(s.getSnapshot()).toBe("now");

    const close = vi.fn(); let store;
    store = createRefCountedStore({ open: (onData) => { onData("first"); return close; }, initial: null });
    store.subscribe(() => { if (store.getSnapshot() === "first") store.destroy(); });
    store.retain();
    expect(close).toHaveBeenCalledTimes(1);
    expect(store._state().isOpen).toBe(false);
    expect(store.getSnapshot()).toBe(null);
  });

  it("normalize shapes what is stored", () => {
    let push;
    const s = createRefCountedStore({ open: (onData) => { push = onData; return () => {}; }, normalize: (d) => (d ? d.length : 0), initial: -1 });
    s.retain(); push([1, 2, 3]);
    expect(s.getSnapshot()).toBe(3);
  });
});
