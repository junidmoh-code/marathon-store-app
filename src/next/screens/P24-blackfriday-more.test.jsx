// P24-blackfriday-more (S145-REDESIGN): the pieces the independent check added say what today's cards say, and every
// tap stays behind P24's switch. Drawing only, made-up rows, spies for the engine: nothing leaves this process.
import React from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ push() {}, pop() {}, scrollers: new Map() }), useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));
vi.mock("../registry", () => ({ SCREENS: {} }));
vi.mock("../parts/osk.jsx", () => ({ oskWanted: () => false, useOsk: (t, o = {}) => ({ props: { inputMode: o.inputMode }, focus() {}, blur() {}, node: null }) }));
const TESTED = vi.hoisted(() => new Set());
vi.mock("./P24-blackfriday-parts.jsx", () => ({
  NOT_TESTED: "Not tested yet",
  tested: (job) => TESTED.has(job),
  guard: (job, fn) => (...a) => (TESTED.has(job) ? fn(...a) : undefined),
}));

const { BfFailedLine, BfMaxPerWindow, CandBoxTools, failedText, maxDraftOk } = await import("./P24-blackfriday-more.jsx");

let r = null;
async function draw(el) { await act(async () => { r = create(el); }); return r; }
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
const text = () => flat(r.toJSON());
const btn = (id) => r.root.find((x) => typeof x.type === "string" && x.props["data-testid"] === id);

describe("P24-blackfriday-more", () => {
  it("today's failed words, with tap to retry", () => {
    expect(failedText({ aiRejected: true })).toBe("AI photo rejected — app photo used · tap to retry");
    expect(failedText({ reason: "x" })).toMatch(/^Failed: .* · tap to retry$/);
    expect(failedText(null)).toBe("");
  });

  it("the failed line is a retry, off and reaching nothing until Generate is tested", async () => {
    const retry = vi.fn();
    const row = { pid: "p1", tab: "review", failed: { aiRejected: true } };
    await draw(<BfFailedLine r={row} gen={null} still={false} onRetry={retry} />);
    expect(text()).toContain("tap to retry");
    expect(text()).not.toContain("Not tested yet");   // said once at the top of the list, not on each row
    expect(btn("failed-p1").props.title).toMatch(/^Not tested yet/);
    expect(btn("failed-p1").props.disabled).toBe(true);
    btn("failed-p1").props.onClick();
    expect(retry).not.toHaveBeenCalled();
    TESTED.add("generate");
    await draw(<BfFailedLine r={row} gen={null} still={false} onRetry={retry} />);
    btn("failed-p1").props.onClick();
    expect(retry).toHaveBeenCalledWith(row);
    TESTED.delete("generate");
  });

  it("no failed line on Approved, while making, or with nothing failed", async () => {
    await draw(<BfFailedLine r={{ pid: "a", tab: "approved", failed: { reason: "x" } }} />);
    expect(r.toJSON()).toBe(null);
    await draw(<BfFailedLine r={{ pid: "b", tab: "review", failed: { reason: "x" }, generating: true }} />);
    expect(r.toJSON()).toBe(null);
    await draw(<BfFailedLine r={{ pid: "c", tab: "review", failed: { reason: "x" } }} gen="Making…" />);
    expect(r.toJSON()).toBe(null);
    await draw(<BfFailedLine r={{ pid: "d", tab: "review" }} />);
    expect(r.toJSON()).toBe(null);
  });

  it("Save of the album size follows the old rule: 5 to 30, not the same", () => {
    expect(maxDraftOk("", 12)).toBe(false);
    expect(maxDraftOk("12", 12)).toBe(false);
    expect(maxDraftOk("4", 12)).toBe(false);
    expect(maxDraftOk("31", 12)).toBe(false);
    expect(maxDraftOk("20", 12)).toBe(true);
  });

  it("max per window shows the size, the box and Save, all off until tested and given a save", async () => {
    const save = vi.fn();
    const S = { albumMax: 12, maxDraft: "20", setMaxDraft: vi.fn() };
    await draw(<BfMaxPerWindow S={S} busy={false} onSave={save} />);
    expect(text()).toContain("12 photos per album");
    expect(text()).toContain("Not tested yet");
    expect(btn("scheduling-max-save").props.disabled).toBe(true);
    expect(btn("scheduling-max-input").props.disabled).toBe(true);
    btn("scheduling-max-save").props.onClick();
    expect(save).not.toHaveBeenCalled();
    TESTED.add("schedule");
    await draw(<BfMaxPerWindow S={S} busy={false} />);
    expect(btn("scheduling-max-save").props.disabled).toBe(true);   // no save handed in yet: still off
    await draw(<BfMaxPerWindow S={S} busy={false} onSave={save} />);
    expect(btn("scheduling-max-save").props.disabled).toBe(false);
    btn("scheduling-max-save").props.onClick();
    expect(save).toHaveBeenCalledWith("20");
    TESTED.delete("schedule");
  });

  it("candidate box tools only with the box api and not for clothing", async () => {
    await draw(<CandBoxTools r={{ pid: "p2", name: "Plain Tee", kind: "clothing", category: "Clothing", categoryKey: "tshirts" }} C={{ api: { boxFind() {} } }} />);
    expect(r.toJSON()).toBe(null);
    await draw(<CandBoxTools r={{ pid: "p3", name: "Runner", kind: "shoe", category: "Footwear" }} C={{ api: {} }} />);
    expect(r.toJSON()).toBe(null);
    await draw(<CandBoxTools r={null} C={{ api: { boxFind() {} } }} />);
    expect(r.toJSON()).toBe(null);
  });
});
