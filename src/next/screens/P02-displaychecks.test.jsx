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
import { PASSED, keyHandlerOf, mayWrite } from "./P02-displaychecks.jsx";
import { PASSED as PASSED_SETTINGS, mayWrite as mayWriteSettings } from "./P02-displaychecks-settings.jsx";

// No mock of ../writes here: in a normal build every write job of the package is off.
describe("Display Checks write switch", () => {
  it("keeps every write job off until it has passed", () => {
    // An unknown key is off too, so the lists below alone prove little: nothing may be switched on yet at all.
    expect(PASSED).toEqual({});
    expect(PASSED_SETTINGS).toEqual({});
    for (const job of ["confirmed", "noStock", "noStockAnyway", "webHanded", "webNotFound", "webPutBack", "styleCode"]) expect(mayWrite(job)).toBe(false);
    for (const job of ["shopSwitch", "scope", "config", "roster"]) expect(mayWriteSettings(job)).toBe(false);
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
