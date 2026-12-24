// Done approving - post now (Junid, 11 Dec 2026): double tap, the second within 4 seconds.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PostNowButton, POST_NOW_ARM_MS, RUN_POLL_MS } from "./BlackFridayScreen";

const btn = (t) => t.root.findByProps({ "data-testid": "post-now" });
const label = (t) => btn(t).props.children;

describe("PostNowButton", () => {
  afterEach(() => vi.useRealTimers());
  it("arms on the first tap, posts on the second", () => {
    const api = { brainPostNow: vi.fn(() => Promise.resolve({ ok: true })) };
    const run = vi.fn((fn) => fn());
    let t;
    act(() => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={run} lastAt={null} />); });
    expect(label(t)).toBe("Done approving - post now");
    act(() => btn(t).props.onClick());
    expect(label(t)).toBe("Tap again to post");
    expect(api.brainPostNow).not.toHaveBeenCalled();
    act(() => btn(t).props.onClick());
    expect(api.brainPostNow).toHaveBeenCalledTimes(1);
    expect(label(t)).toBe("Done approving - post now");
  });
  it("disarms by itself when the second tap does not come", () => {
    vi.useFakeTimers();
    const api = { brainPostNow: vi.fn() };
    const run = vi.fn((fn) => fn());
    let t;
    act(() => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={run} lastAt={null} />); });
    act(() => btn(t).props.onClick());
    act(() => { vi.advanceTimersByTime(POST_NOW_ARM_MS + 10); });
    expect(label(t)).toBe("Done approving - post now");
    act(() => btn(t).props.onClick());
    expect(api.brainPostNow).not.toHaveBeenCalled();
  });
  it("shows when it was last pressed", () => {
    let t;
    act(() => { t = TestRenderer.create(<PostNowButton api={{}} busy={false} run={() => {}} lastAt={Date.parse("2026-12-11T18:30:00Z")} />); });
    expect(t.root.findByProps({ "data-testid": "post-now-last" }).props.children.join("")).toMatch(/Last pressed .*20:30/);
  });
});

// ONE BUTTON, START / PAUSE / RESUME (S71-POSTTOGGLE).
describe("PostNowButton as a start / pause / resume toggle", () => {
  afterEach(() => vi.useRealTimers());
  const status = (t) => t.root.findByProps({ "data-testid": "post-now-status" }).props.children;
  const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
  it("start, pause mid-run, resume: each a double tap, each read from the poster's live state", async () => {
    let state = { state: "idle", sent: 0, total: 0 };
    const api = {
      brainRun: vi.fn(async () => state),
      brainPostNow: vi.fn(async () => { state = { state: "posting", sent: 12, total: 40 }; return { ok: true }; }),
      brainPauseRun: vi.fn(async () => { state = { state: "paused", sent: 12, total: 40, pausedFor: "button" }; return { ok: true, run: state }; }),
    };
    const run = vi.fn((fn) => fn());
    vi.useFakeTimers();
    let t;
    await act(async () => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={run} lastAt={null} />); });
    await flush();
    expect(label(t)).toBe("Done approving - post now");
    // start
    act(() => btn(t).props.onClick()); expect(label(t)).toBe("Tap again to post");
    await act(async () => { btn(t).props.onClick(); });
    expect(api.brainPostNow).toHaveBeenCalledTimes(1);
    expect(label(t)).toBe("Pause posting");
    // the live poll brings the count
    await act(async () => { vi.advanceTimersByTime(RUN_POLL_MS + 5); });
    await flush();
    expect(label(t)).toBe("Pause posting");
    expect(status(t)).toBe("Posting 12 of 40 - tap twice to pause");
    // pause mid-run: one tap only arms; nothing paused
    act(() => btn(t).props.onClick()); expect(label(t)).toBe("Tap again to pause");
    expect(api.brainPauseRun).not.toHaveBeenCalled();
    await act(async () => { btn(t).props.onClick(); });
    await flush();
    expect(api.brainPauseRun).toHaveBeenCalledTimes(1);
    expect(label(t)).toBe("Resume posting");
    expect(status(t)).toBe("Paused: 12 of 40 posted. Nothing more goes out (an album already being sent finishes first). Resume posts the rest and anything approved since.");
    // resume = a new press
    act(() => btn(t).props.onClick()); expect(label(t)).toBe("Tap again to resume");
    await act(async () => { btn(t).props.onClick(); });
    expect(api.brainPostNow).toHaveBeenCalledTimes(2);
    expect(label(t)).toBe("Pause posting");
  });
  it("a pause from anywhere else shows on the button", async () => {
    vi.useFakeTimers();
    let state = { state: "posting", sent: 3, total: 9 };
    const api = { brainRun: vi.fn(async () => state), brainPostNow: vi.fn(), brainPauseRun: vi.fn() };
    let t;
    await act(async () => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={(fn) => fn()} lastAt={null} />); });
    await flush();
    expect(label(t)).toBe("Pause posting");
    state = { state: "paused", sent: 3, total: 9, pausedFor: null };
    await act(async () => { vi.advanceTimersByTime(RUN_POLL_MS + 5); });
    await flush();
    expect(label(t)).toBe("Resume posting");
    expect(status(t)).toBe("Paused: 3 of 9 posted. Nothing more goes out. Resume posts the rest and anything approved since.");
  });
  it("nothing to post and paused: the plain Done approving button", async () => {
    const api = { brainRun: vi.fn(async () => ({ state: "idle", sent: 0, total: 0 })), brainPostNow: vi.fn(), brainPauseRun: vi.fn() };
    let t;
    await act(async () => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={(fn) => fn()} lastAt={null} runState={{ state: "idle" }} />); });
    await flush();
    expect(label(t)).toBe("Done approving - post now");
  });
});

describe("PostNowButton live state never goes back in time", () => {
  afterEach(() => vi.useRealTimers());
  it("a check that started before the tap is dropped", async () => {
    let resolveOld;
    const api = {
      brainRun: vi.fn().mockImplementationOnce(() => new Promise((r) => { resolveOld = r; })).mockImplementation(async () => ({ state: "paused", sent: 4, total: 8, pausedFor: "button" })),
      brainPostNow: vi.fn(), brainPauseRun: vi.fn(async () => ({ ok: true, run: { state: "paused", sent: 4, total: 8, pausedFor: "button" } })),
    };
    let t;
    await act(async () => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={(fn) => fn()} lastAt={null} runState={{ state: "posting", sent: 4, total: 8 }} />); });
    expect(label(t)).toBe("Pause posting");
    act(() => btn(t).props.onClick());
    await act(async () => { btn(t).props.onClick(); });
    expect(label(t)).toBe("Resume posting");
    await act(async () => { resolveOld({ state: "posting", sent: 4, total: 8 }); });
    expect(label(t)).toBe("Resume posting");
  });
  it("overnight it says when it continues", async () => {
    const api = { brainRun: vi.fn(async () => ({ state: "posting", sent: 5, total: 14, waitsTill: "08:00" })), brainPostNow: vi.fn(), brainPauseRun: vi.fn() };
    let t;
    await act(async () => { t = TestRenderer.create(<PostNowButton api={api} busy={false} run={(fn) => fn()} lastAt={null} />); });
    await act(async () => { await Promise.resolve(); });
    expect(t.root.findByProps({ "data-testid": "post-now-status" }).props.children).toBe("Posting 5 of 14 - continues at 08:00 - tap twice to pause");
  });
});
