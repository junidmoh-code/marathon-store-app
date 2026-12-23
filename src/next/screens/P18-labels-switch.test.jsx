// ─── P18-labels: EVERY PRINT IS OFF WITHOUT THE MADE-UP BUILD (S145-REDESIGN) ──
// No mock of ../writes here: this is what the preview gets. Each P18 print handler
// must do nothing, and each key must answer false, until PASSED names it.
import { describe, it, expect, vi } from "vitest";

vi.mock("../../firebase", () => ({ database: { fake: true }, auth: { currentUser: null } }));
vi.mock("firebase/database", () => ({ ref: () => ({}), get: async () => ({ val: () => null }), set: async () => {}, runTransaction: async () => ({}), onValue: () => () => {} }));

const A = await import("./P18-labels-act.jsx");
const JOBS = ["barcodesPrint", "barcodesTestPrint", "printSheetOpen", "printSheetPrint", "priceLabelsPrint"];

describe("P18 write switch, as on the preview", () => {
  it("every P18 print job is off", () => {
    for (const job of JOBS) expect(A.mayWrite(job)).toBe(false);
    expect(A.printSheetMayOpen()).toBe(false);
  });
  it("the handlers themselves print nothing (Enter or a double tap cannot get round the disabled button)", () => {
    const E = { doPrint: vi.fn(), doTest: vi.fn() }, P = { doPrint: vi.fn() }, L = { print: vi.fn() };
    A.printChosen(E); A.testPrint(E); A.printSheet(P); A.printPrices(L);
    expect(E.doPrint).not.toHaveBeenCalled();
    expect(E.doTest).not.toHaveBeenCalled();
    expect(P.doPrint).not.toHaveBeenCalled();
    expect(L.print).not.toHaveBeenCalled();
  });
});
