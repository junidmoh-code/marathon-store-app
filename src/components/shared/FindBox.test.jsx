// FIND BOX (Junid, 5 Dec 2026): the button, "finding box…", 3 thumbnails, a tap picks one and starts Generate with it.
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import FindBox, { UploadBox, isShoeRow, hasBoxTools, boxKindOf, forgetBoxes, FIND_POLL_MS, FIND_WAIT_MS } from "./FindBox";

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

  it("Junid 7 Dec: every product that is not clothing gets the buttons (one shared helper)", () => {
    expect(hasBoxTools({ kind: "watches" })).toBe(true);
    expect(hasBoxTools({ category: "Clothing", categoryKey: "fitted-caps" })).toBe(true);
    expect(hasBoxTools({ category: "Accessories", categoryKey: "sunglasses" })).toBe(true);
    expect(hasBoxTools({ category: "Home", categoryKey: "candles" })).toBe(true);
    expect(hasBoxTools({ categoryKey: "t-shirts" })).toBe(false);
    expect(hasBoxTools({ kind: "clothing" })).toBe(false);
    expect(boxKindOf({ kind: "perfume" })).toBe("perfume");
  });

  it("Upload box on a watch says 'Use for all Cartier watches'", async () => {
    let t;
    await act(async () => { t = TestRenderer.create(<UploadBox pid="w1" brand="Cartier" kind="watch" api={{ boxFind: vi.fn() }} />); });
    await act(async () => { testid(t, "uploadbox-file-w1")[0].props.onChange({ target: { files: [new Blob(["x"])], value: "" } }); });
    expect(JSON.stringify(t.toJSON())).toContain("watches");
    expect(JSON.stringify(t.toJSON())).not.toContain("shoes");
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
    expect(api.boxFind).toHaveBeenCalledWith({ action: "status", key: "vans", pid: "p1" });
    for (const id of ["c1", "c2", "c3"]) expect(testid(t, `box-p1-${id}`).length).toBe(1);
    await act(async () => { testid(t, "box-p1-c2")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "choose", key: "vans", id: "c2", pid: "p1" });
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

  // ── S38-BOXFIX ──────────────────────────────────────────────────────────────
  it("a brand in the library: the box at once (no spinner), Generate with this box", async () => {
    const api = { boxFind: vi.fn(async () => ({ ...ready([]), state: "found", box: { url: "https://b/lib.jpg", thumb: "https://b/lib_t.jpg", kind: "photo", from: "brand" } })) };
    const onGenerate = vi.fn();
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={onGenerate} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    expect(testid(t, "findbox-found-p1").length).toBe(1);
    expect(JSON.stringify(t.toJSON())).not.toContain("finding box…");
    await act(async () => { testid(t, "findbox-use-p1")[0].props.onClick(); });
    expect(onGenerate).toHaveBeenCalledWith(r, "vans");
  });

  it("NEVER A HANGING SPINNER: still searching after the limit → 'No box found' with Generate box and Upload box", async () => {
    vi.useFakeTimers();
    const api = { boxFind: vi.fn(async (d) => (d.action === "generate" ? { ...ready([]), state: "generating" } : { ...ready([]), state: "finding" })) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={() => {}} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    expect(JSON.stringify(t.toJSON())).toContain("finding box…");
    await act(async () => { await vi.advanceTimersByTimeAsync(FIND_WAIT_MS + FIND_POLL_MS * 2); });
    const txt = JSON.stringify(t.toJSON());
    expect(txt).not.toContain("finding box…");
    expect(testid(t, "findbox-none-p1").length).toBe(1);
    expect(testid(t, "findbox-generate-p1").length).toBe(1);
    expect(testid(t, "uploadbox-p1").length).toBe(1);
    // Generate box: the free generator; the drawn box appears when the library has it.
    api.boxFind.mockImplementation(async (d) => (d.action === "generate" ? { ...ready([]), state: "generating" } : { ...ready([]), state: "found", box: { url: "https://b/g.jpg", thumb: "https://b/g_t.jpg", kind: "generated", from: "brand" } }));
    await act(async () => { testid(t, "findbox-generate-p1")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "generate", pid: "p1" });
    await act(async () => { await vi.advanceTimersByTimeAsync(FIND_POLL_MS + 10); });
    expect(testid(t, "findbox-found-p1").length).toBe(1);
    expect(JSON.stringify(t.toJSON())).toContain("drawn");
  });

  it("a callable that never answers is not a spinner either", async () => {
    vi.useFakeTimers();
    const api = { boxFind: vi.fn(() => new Promise(() => {})) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={() => {}} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(FIND_WAIT_MS + 10); });
    expect(JSON.stringify(t.toJSON())).not.toContain("finding box…");
    expect(testid(t, "findbox-none-p1").length).toBe(1);
  });

  it("without onGenerate (New Arrivals, AI Studio, product page): Use this box keeps it for the product", async () => {
    const api = { boxFind: vi.fn(async (d) => (d.action === "use" ? { ok: true } : { ...ready([]), state: "found", box: { url: "https://b/l.jpg", thumb: "https://b/l_t.jpg", kind: "photo", from: "brand" } })) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    expect(JSON.stringify(t.toJSON())).toContain("Use this box");
    await act(async () => { testid(t, "findbox-use-p1")[0].props.onClick(); });
    expect(api.boxFind).toHaveBeenCalledWith({ action: "use", pid: "p1" });
    expect(JSON.stringify(t.toJSON())).toContain("Box kept");
  });

  it("Upload box: choose a photo, tick 'use for all', Save → upload with forBrand", async () => {
    const api = { boxFind: vi.fn(async () => ({ brand: "Vans", key: "vans", state: "found", forBrand: true, box: { url: "https://b/u.jpg", thumb: "https://b/u_t.jpg", kind: "upload", from: "product" } })) };
    const onDone = vi.fn();
    const encode = vi.fn(async () => "QUJD");
    let t;
    await act(async () => { t = TestRenderer.create(<UploadBox pid="p1" brand="Vans" api={api} onDone={onDone} encode={encode} />); });
    const file = { name: "box.jpg", type: "image/jpeg" };
    globalThis.URL.createObjectURL = globalThis.URL.createObjectURL || (() => "blob:x");
    globalThis.URL.revokeObjectURL = globalThis.URL.revokeObjectURL || (() => {});
    await act(async () => { testid(t, "uploadbox-file-p1")[0].props.onChange({ target: { files: [file], value: "x" } }); });
    expect(JSON.stringify(t.toJSON())).toContain("Use for all ");
    await act(async () => { testid(t, "uploadbox-brand-p1")[0].props.onChange({ target: { checked: true } }); });
    await act(async () => { testid(t, "uploadbox-save-p1")[0].props.onClick(); });
    expect(encode).toHaveBeenCalledWith(file);
    expect(api.boxFind).toHaveBeenCalledWith({ action: "upload", pid: "p1", data: "QUJD", forBrand: true });
    expect(onDone).toHaveBeenCalled();
    expect(JSON.stringify(t.toJSON())).toContain("product's own photo is unchanged");
  });

  it("CodeRabbit #1131: a status call that hangs still ends the wait at the deadline", async () => {
    vi.useFakeTimers();
    const api = { boxFind: vi.fn((d) => (d.action === "find" ? Promise.resolve({ ...ready([]), state: "finding" }) : new Promise(() => {}))) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} onGenerate={() => {}} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(FIND_WAIT_MS + 10); });
    expect(JSON.stringify(t.toJSON())).not.toContain("finding box…");
    expect(testid(t, "findbox-generate-p1").length).toBe(1);
  });

  it("CodeRabbit #1131: a drawn box is not promised as kept", async () => {
    const api = { boxFind: vi.fn(async (d) => (d.action === "use" ? { ok: false, drawn: true } : { ...ready([]), state: "found", box: { url: "https://b/g.jpg", thumb: "https://b/g_t.jpg", kind: "generated", from: "brand" } })) };
    let t;
    await act(async () => { t = TestRenderer.create(<FindBox r={r} api={api} />); });
    await act(async () => { testid(t, "findbox-p1")[0].props.onClick(); });
    await act(async () => { testid(t, "findbox-use-p1")[0].props.onClick(); });
    expect(testid(t, "findbox-drawn-p1").length).toBe(1);
    expect(JSON.stringify(t.toJSON())).not.toContain("Box kept");
  });
});
