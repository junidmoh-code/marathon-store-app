import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect, vi, beforeAll } from "vitest";
import React from "react";
import TestRenderer from "react-test-renderer";
import { readFileSync } from "node:fs";
import { nameSuggestionsAllowed } from "./nameSuggestionRule";

vi.mock("../../firebase", () => ({
  app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, googleProvider: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
vi.mock("firebase/database", async (orig) => {
  const real = await orig();
  const stub = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === "function" ? vi.fn(() => ({})) : real[k];
  const off = () => () => {};
  return { ...stub, onValue: off, onChildAdded: off, onChildChanged: off, onChildRemoved: off,
           get: async () => ({ val: () => null, exists: () => false }) };
});
vi.mock("../../offline/MirroredImg.jsx", () => ({
  MirroredImg: ({ productId, src, ...rest }) => <img src={src} data-mirrored={productId} {...rest} />,
}));
beforeAll(() => {
  globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: "", hash: "" } };
  globalThis.document ??= { addEventListener() {}, removeEventListener() {}, activeElement: null };
});
const { CustomerSuggestionDropdown } = await import("../../screens/AssistantView.jsx");

const customers = [{ name: "Ahmed Khan", phone: "0711111111", orderCount: 2 }, { name: "Ahmed Ali", phone: "0722222222", orderCount: 1 }];
const draw = (props) => JSON.stringify(TestRenderer.create(<CustomerSuggestionDropdown customers={customers} onPick={() => {}} onAddNew={() => {}} {...props} />).toJSON());

describe("S97 name suggestions follow the phone box (both forms share this component)", () => {
  it("rule: empty allows, any digit hides", () => {
    expect(nameSuggestionsAllowed("")).toBe(true);
    expect(nameSuggestionsAllowed(undefined)).toBe(true);
    expect(nameSuggestionsAllowed("0")).toBe(false);
    expect(nameSuggestionsAllowed("0712")).toBe(false);
  });
  it("new number then a matching name: no list, no Add new customer row", () => {
    const out = draw({ mode: "name", query: "Ahmed", phone: "0733333333" });
    expect(out).toBe("null");
  });
  it("known number: the phone suggestion shows (unchanged)", () => {
    const out = draw({ mode: "phone", query: "0711", phone: "0711" });
    expect(out).toContain("Ahmed Khan");
  });
  it("name first with no number: suggestions and Add new customer show as today", () => {
    const out = draw({ mode: "name", query: "Ahmed", phone: "" });
    expect(out).toContain("Ahmed Khan");
    expect(out).toContain("Add new customer");
  });
  it("number cleared: suggestions return", () => {
    expect(draw({ mode: "name", query: "Ahmed", phone: "0733333333" })).toBe("null");
    expect(draw({ mode: "name", query: "Ahmed", phone: "" })).toContain("Ahmed Ali");
  });
});

describe("S97 both order forms pass the phone box to the name dropdown", () => {
  const APP = appSource();
  it("desktop Confirm order (nameDD) and phone/tablet Checkout (nameDropdownOpen)", () => {
    const names = [...APP.matchAll(/<CustomerSuggestionDropdown[^>]*mode="name"[^>]*>/g)].map((m) => m[0]);
    const withNl = [...APP.matchAll(/<CustomerSuggestionDropdown\s[^>]*?mode="name"[\s\S]*?\/>/g)].map((m) => m[0]);
    expect(withNl.length).toBe(2);
    for (const t of withNl) expect(t).toContain("phone={customerPhone}");
    expect(names.length).toBeGreaterThan(0);
  });
  it("Add new customer still only closes the list; the typed name and number are saved by the untouched path", () => {
    expect(APP).toContain("onAddNew={() => setNameDD(false)}");
    expect(APP).toContain("onAddNew={() => setNameDropdownOpen(false)}");
  });
});
