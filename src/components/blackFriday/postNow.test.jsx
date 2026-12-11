// Done approving - post now (Junid, 11 Dec 2026): double tap, the second within 4 seconds.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { PostNowButton, POST_NOW_ARM_MS } from "./BlackFridayScreen";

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
