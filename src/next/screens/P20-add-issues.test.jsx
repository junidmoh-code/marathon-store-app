// P20-add, "Needs a Person" (P20-add-issues.jsx): today's SaveIssuesList rows in kit parts, the list given
// by the caller (no read of its own), and its one option "Open" off: "Not ready yet" until S145L's lift is
// joined, the write switch behind it. Made-up products only. (react-test-renderer: this checkout has no DOM.)
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ calls: [] }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (fns, name) => (...a) => { m.calls.push([name, ...a]); return Promise.resolve({ data: {} }); } }));
vi.mock("../kit", () => {
  const Group = ({ header, children }) => <section data-header={header}>{header}{children}</section>;
  const Row = ({ title, sub, onClick, disabled, button, ...p }) => (onClick ? <button type="button" onClick={onClick} disabled={disabled} {...p}>{title}{sub}</button> : <div {...p}>{title}{sub}</div>);
  return { Group, Row };
});

import fs from "node:fs";
import { NeedsPerson, LIFT_READY, NOT_READY, NOT_TESTED, offReason } from "./P20-add-issues.jsx";
import { issueText } from "../../createProduct/SaveIssuesList.jsx";

let root;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); m.calls = []; root = null; });
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); vi.unstubAllGlobals(); });
const draw = async (el) => { await act(async () => { root = create(el); }); };
const words = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(words).join("") : words(n.children));
const text = () => words(root.toJSON());
const all = (pred) => root.root.findAll((n) => typeof n.type === "string" && pred(n.props));

const ISSUES = [
  { productId: "p1", name: "Test Runner One", sku: "SKU-1", savedAt: Date.parse("2026-12-23T08:00:00Z"), missing: ["photo"] },
  { productId: "p2", name: "Test Scent Two", savedAt: Date.parse("2026-12-23T08:05:00Z"), missing: ["photo", "barcode"] },
];

describe("Needs a Person", () => {
  it("draws nothing when nothing needs a person, as today", async () => {
    await draw(<NeedsPerson issues={[]} />); expect(root.toJSON()).toBeNull();
    await act(async () => { root.update(<NeedsPerson />); }); expect(root.toJSON()).toBeNull();
  });

  it("says each product, its SKU, when it was saved and what is missing, in today's words", async () => {
    await draw(<NeedsPerson issues={ISSUES} />);
    const t = text();
    expect(t).toContain("Needs a Person · 2");
    expect(t).toContain("Test Runner One"); expect(t).toContain("SKU SKU-1 · saved ");
    expect(t).toContain("Test Scent Two"); expect(t).not.toContain("SKU undefined");
    expect(t).toContain(`Saved, but ${issueText(["photo"])}.`);
    expect(t).toContain(`Saved, but ${issueText(["photo", "barcode"])}.`);
    expect(all((p) => p["data-save-issue"]).map((n) => n.props["data-save-issue"])).toEqual(["p1", "p2"]);
  });

  it("no Open without an onOpen, as AdminView gives none today", async () => {
    await draw(<NeedsPerson issues={ISSUES} />);
    expect(all((p) => p["data-act"] === "issue-open")).toHaveLength(0);
  });

  it("Open is off with 'Not ready yet' until the lift is joined, and a forced tap does nothing", async () => {
    expect(LIFT_READY).toBe(false);
    const onOpen = vi.fn();
    await draw(<NeedsPerson issues={ISSUES} onOpen={onOpen} />);
    const open = all((p) => p["data-act"] === "issue-open");
    expect(open).toHaveLength(2);
    for (const b of open) { expect(b.props.disabled).toBe(true); expect(words(b.children)).toContain(NOT_READY); }
    await act(async () => { open[0].props.onClick(); });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("without the test switch (no mock of writes.js) the job is off: Not tested yet once ready", () => {
    expect(offReason("issues.open", true)).toBe(NOT_TESTED);
    expect(offReason("issues.open", false)).toBe(NOT_READY);
  });

  it("reads, writes and calls nothing on opening or on a tap; no file input", async () => {
    await draw(<NeedsPerson issues={ISSUES} onOpen={() => {}} />);
    await act(async () => { all((p) => p["data-act"] === "issue-open")[0].props.onClick(); });
    expect(m.calls).toEqual([]);
    expect(root.root.findAll((n) => n.type === "input")).toHaveLength(0);
  });

  it("with the switch on (made-up-data build) the write check passes; the lift still holds it until joined", async () => {
    vi.resetModules();
    vi.doMock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
    try {
      const on = await import("./P20-add-issues.jsx");
      expect(on.offReason("issues.open", true)).toBeNull();
      expect(on.offReason("issues.open", false)).toBe(NOT_READY);
    } finally { vi.doUnmock("../writes"); vi.resetModules(); }
  });

  it("the file uses the one write switch and never __qa", () => {
    const src = fs.readFileSync(new URL("./P20-add-issues.jsx", import.meta.url), "utf8");
    expect(src).toContain('import { writeSwitch } from "../writes";');
    expect(src).toContain("const PASSED = {};");
    expect(src).toMatch(/if \(!mayWrite\("issues\.open"\)\) return;/);
    expect(src).not.toMatch(/__qa|httpsCallable|firebase/);
  });
});
