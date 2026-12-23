// P21-pricing-more.jsx (S145-REDESIGN): the words and pieces the checklist (docs/newapp/P21-pricing-checklist.md) found
// missing. Drawing only; nothing here reads or writes. Made-up values, no real product.
import React from "react";
import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";

vi.mock("../kit", async () => {
  const R = await import("react");
  const h = (R.default || R).createElement;
  return {
    Cover: ({ open, title, children }) => (open ? h("div", { "data-cover": title }, children) : null),
    Group: ({ children }) => h("section", null, children),
    Row: ({ title }) => h("div", { "data-row": "" }, title),
    Photo: ({ src }) => h("img", { src }),
  };
});

import { ASSIGN_HINT, NO_REGISTRY, NamedPhoto, SPECIALS_ABOUT, batchTag, runHeader } from "./P21-pricing-more.jsx";

const draw = (el) => { let r; act(() => { r = create(el); }); return r; };

describe("P21-pricing-more", () => {
  it("batchTag names the batch as today: first 20 letters, then …", () => {
    expect(batchTag({ batchId: "bulk_fill_2026-12-24T00-10-00Z", count: 3 })).toBe(" (batch bulk_fill_2026-12-24…)");
    expect(batchTag({ count: 3 })).toBe("");
    expect(batchTag(null)).toBe("");
  });
  it("NamedPhoto shows the photo and the product's name, and nothing when closed", () => {
    const r = draw(<NamedPhoto view={{ url: "https://example.test/a.jpg", name: "Test Shoe" }} onClose={() => {}} />);
    expect(r.root.findByProps({ "data-cover": "Test Shoe" })).toBeTruthy();
    expect(r.root.findByType("img").props.src).toBe("https://example.test/a.jpg");
    expect(r.root.findAllByProps({ "data-row": "" }).map((n) => n.props.children)).toEqual(["Test Shoe"]);
    act(() => { r.update(<NamedPhoto view={null} onClose={() => {}} />); });
    expect(r.root.findAllByProps({ "data-cover": "Test Shoe" })).toHaveLength(0);
  });
  it("NamedPhoto without a name says Photo and shows no name line", () => {
    const r = draw(<NamedPhoto view={{ url: "u" }} onClose={() => {}} />);
    expect(r.root.findByProps({ "data-cover": "Photo" })).toBeTruthy();
    expect(r.root.findAllByProps({ "data-row": "" })).toHaveLength(0);
  });
  it("runHeader gives the name, the key when it differs, and the count", () => {
    expect(runHeader({ label: "Clothing", sizes: ["S", "M", "L"] }, "clothing_std")).toBe("Clothing (clothing_std) · 3 sizes");
    expect(runHeader({ sizes: ["7"] }, "uk")).toBe("uk · 1 sizes");
    expect(runHeader({ label: "uk", sizes: [] }, "uk")).toBe("uk · 0 sizes");
  });
  it("today's words are kept", () => {
    expect(SPECIALS_ABOUT).toContain("the till charges");
    expect(SPECIALS_ABOUT).toContain("into Central or a hub");
    expect(ASSIGN_HINT).toBe("Filter to a group, select all, assign in one step.");
    expect(NO_REGISTRY).toContain("scripts/seed-product-taxonomy.mjs");
  });
});
