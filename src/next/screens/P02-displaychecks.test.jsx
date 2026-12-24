// Availability's Enter key is the old search box's own handler, taken out of the lifted inputPanel. If the old
// search box ever changes shape, this fails loudly instead of the new screen silently losing Enter.
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("firebase/database", () => ({ ref: (db, path) => ({ path }), get: vi.fn(async () => ({ exists: () => false, val: () => null })) }));
vi.mock("../../firebase", () => ({ app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, auth: {}, googleProvider: {} }));
vi.mock("html5-qrcode", () => ({ Html5Qrcode: function () {}, Html5QrcodeSupportedFormats: {} }));
vi.mock("../../components/stock/barcodeListener", () => ({ installBarcodeListener: () => () => {}, subscribeBarcode: () => () => {} }));

import { useAvailabilityEngine } from "../../pages/DisplayChecks/AvailabilityView.engine.jsx";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { keyHandlerOf, mayWrite } from "./P02-displaychecks.jsx";
import { mayWrite as mayWriteSettings } from "./P02-displaychecks-settings.jsx";

const source = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

// The jobs switched on, each with its passed same-writes jobs and review named beside it in the screen.
const ON = {
  "./P02-displaychecks.jsx": ["check", "nostock", "override", "web-handed", "web-notfound", "web-putback"],
  "./P02-displaychecks-settings.jsx": ["switch", "scope", "roster"],
};
const ALL = {
  "./P02-displaychecks.jsx": ["check", "nostock", "override", "web-handed", "web-notfound", "web-putback", "stylecode"],
  "./P02-displaychecks-settings.jsx": ["switch", "scope", "config", "roster"],
};

// No mock of ../writes here: in a normal build only the passed jobs are on.
describe("Display Checks write switch", () => {
  it("switches on exactly the passed jobs, and no other", () => {
    // An unknown key is off too, so checking keys alone proves little: PASSED must hold exactly these keys, each true.
    for (const f of Object.keys(ON)) {
      const s = source(f).replace(/\/\/.*$/gm, "");   // code only, not the comments that name the jobs
      expect(s.match(/\bPASSED\b/g)).toHaveLength(2);   // "const PASSED = {...};" and "writeSwitch(PASSED)"
      expect(s).toMatch(/\bwriteSwitch\(PASSED\)/);
      const body = s.match(/\bconst PASSED = \{([\s\S]*?)\};/)[1];
      const keys = [...body.matchAll(/"([\w-]+)": true,/g)].map((m) => m[1]);
      expect(body.replace(/"([\w-]+)": true,/g, "").trim()).toBe("");   // nothing in it but those lines
      expect(keys).toEqual(ON[f]);
    }
    const may = { "./P02-displaychecks.jsx": mayWrite, "./P02-displaychecks-settings.jsx": mayWriteSettings };
    for (const f of Object.keys(ALL)) for (const job of ALL[f]) expect(may[f](job)).toBe(ON[f].includes(job));
  });
});

describe("Display Checks Availability", () => {
  it("finds the old search box's Enter handler in the lifted inputPanel", () => {
    let A = null;
    const Probe = () => { A = useAvailabilityEngine({ store: "shop-a", products: [], wide: false, active: false }); return null; };
    act(() => { TestRenderer.create(<Probe />); });
    expect(A && A.inputPanel).toBeTruthy();
    expect(typeof keyHandlerOf(A.inputPanel)).toBe("function");
  });
});
