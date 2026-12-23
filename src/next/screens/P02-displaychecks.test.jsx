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
import { keyHandlerOf } from "./P02-displaychecks.jsx";

describe("Display Checks Availability", () => {
  it("finds the old search box's Enter handler in the lifted inputPanel", () => {
    let A = null;
    const Probe = () => { A = useAvailabilityEngine({ store: "shop-a", products: [], wide: false, active: false }); return null; };
    act(() => { TestRenderer.create(<Probe />); });
    expect(A && A.inputPanel).toBeTruthy();
    expect(typeof keyHandlerOf(A.inputPanel)).toBe("function");
  });
});
