// P19-catalogue-more: today's words and the three-chip summary, drawn with the kit. No DOM, no data, no writes.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../nav", () => ({ useNav: () => ({ tab: "products", stacks: {}, scrollers: new Map(), push() {}, pop() {} }), useScreen: () => ({ id: "s1", top: true, active: true, canBack: true }) }));
vi.mock("../overlays", () => ({ useOverlay: () => {} }));

const M = await import("./P19-catalogue-more.jsx");
const flat = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(flat).join("") : flat(n.children));
let r = null;
async function draw(el) { await act(async () => { r = create(el); }); return flat(r.toJSON()); }

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(async () => { if (r) await act(async () => { r.unmount(); }); r = null; });

describe("P19-catalogue-more", () => {
  it("A037: the type, sizes and hubs, as today's rail chips (plural only when not one)", async () => {
    expect(await draw(<M.Summary type="clothing" sizes={1} hubs={2} />)).toBe("Clothing1 size · 2 hubs");
    expect(await draw(<M.Summary sizes={0} hubs={1} />)).toBe("Sneaker0 sizes · 1 hub");
    expect(r.root.findAll((x) => x.props["data-testid"] === "summary")).toHaveLength(1);
  });
  it("A030 / A033: today's subtitle and search words", async () => {
    expect(await draw(<M.ListContext />)).toBe("Add products, set sizes & pricing, and manage the catalogue.");
    expect(M.LIST_SEARCH).toBe("Search name, code or photo number…");
  });
  it("C207 / A025: today's spoken names and focus; A025 empty words", () => {
    expect(M.NAME_FIELD).toEqual({ autoFocus: true, "aria-label": "Product name" });
    expect(M.SUGGESTED_FIELD).toEqual({ "aria-label": "Suggested name (editable)" });
    expect(M.NAMES_EMPTY).toContain("No name suggestions to review.");
    expect(M.NAMES_EMPTY).toContain("don’t have a proposal yet.");
  });
  it("draws only: no handler, no input", async () => {
    await draw(<M.Summary type="sneaker" sizes={3} hubs={0} />);
    expect(r.root.findAll((x) => typeof x.type === "string" && (x.type === "input" || x.props.onClick))).toHaveLength(0);
  });
});
