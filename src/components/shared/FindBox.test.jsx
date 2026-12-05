// FIND BOX (Junid, 5 Dec 2026): the button, "finding box…", 3 thumbnails, a tap picks one and starts Generate with it.
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import FindBox, { isShoeRow, forgetBoxes, FIND_POLL_MS } from "./FindBox";

const r = { pid: "p1", name: "Vans off the wall black skateboard", kind: "sneakers" };
const box = (id, extra = {}) => ({ id, url: `https://b/${id}.jpg`, thumb: `https://b/${id}_t.jpg`, ...extra });
const ready = (choices, extra = {}) => ({ brand: "Vans", key: "vans", known: true, state: "ready", choices, chosenId: null, ...extra });
const testid = (t, id) => t.root.findAll((n) => n.props && n.props["data-testid"] === id);

describe("FindBox", () => {
  beforeEach(() => { forgetBoxes(); vi.useRealTimers(); });

  it("only shoes get it", () => {
    expect(isShoeRow({ kind: "sneakers" })).toBe(true);
    expect(isShoeRow({ kind: "clothing" })).toBe(false);
    expect(isShoeRow({ category: "Footwear" })).toBe(true);
    expect(isShoeRow({ categoryKey: "t-shirts" })).toBe(false);
  });

  it("finding box… while the Mac mini searches, then 3 thumbnails; a tap picks it and Generates with that brand box", async () => {
    vi.useFakeTimers();
    const api = { boxFind: vi.fn(async (d) => {
      if (d.action === "find") return { ...ready([]), state: "finding" };
      if (d.action === "status") return ready([box("c1"), box("c2"), box("c3")]);
      if (d.action === "choose") return ready([box(d.id, { chosen: true })], { chosenId: d.id });
      return {};
    }) };
    const onGenerate = vi.fn();
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={onGenerate} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "find", pid: "p1" });
    expect(JSON.stringify(t.toJSON())).toContain("finding box…");
    await act(async () => { await vi.advanceTimersByTimeAsync(FIND_POLL_MS + 10); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "status", key: "vans" });
    for (const id of ["c1", "c2", "c3"]) expect(testid(t, `box-p1-${id}`).length).toBe(1);
    await act(async () => { testid(t, "box-p1-c2")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "choose", key: "vans", id: "c2" });
    expect(onGenerate).toHaveBeenCalledWith(r, "vans");
    expect(testid(t, "findbox-panel-p1").length).toBe(0);
  });

  it("auto mode: a brand box ready for a plain-box photo is offered by itself and Generates with it on the tap", async () => {
    const onGenerate = vi.fn();
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={{ boxFind: vi.fn() }} onGenerate={onGenerate} offer={{ key: "vans", brand: "Vans", thumb: "https://b/t.jpg" }} />); });
    const chip = testid(t, "autobox-p1")[0];
    expect(JSON.stringify(t.toJSON())).toContain("Generate with the ");
    await act(async () => { chip.props.onClick(); });
    expect(onGenerate).toHaveBeenCalledWith(r, "vans");
  });

  it("a failed search says so in words, with Search again", async () => {
    const api = { boxFind: vi.fn(async () => ({ ...ready([]), state: "failed", why: "no usable box photo was found online" })) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={() => {}} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    expect(JSON.stringify(t.toJSON())).toContain("no usable box photo was found online");
    await act(async () => { testid(t, "findbox-again-p1")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenLastCalledWith({ action: "find", pid: "p1", again: true });
  });
});
