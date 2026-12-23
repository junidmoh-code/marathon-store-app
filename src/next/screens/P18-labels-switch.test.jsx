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

// ── PrinterStatusLine (for P14): today's status text, attempts behind a toggle ──
describe("PrinterStatusLine", () => {
  it("shows the status of today's printer store, and its USB attempts on a tap", async () => {
    globalThis.navigator ??= { userAgent: "test" };
    const st = await import("../../components/stock/printers/printerStatus");
    st.setPrinterStatus({ state: "none", detail: "made-up detail", lines: ["made-up attempt 1", "made-up attempt 2"] });
    const { default: React } = await import("react");
    const { default: TestRenderer, act } = await import("react-test-renderer");
    const { PrinterStatusLine } = await import("./P18-labels-printers.jsx");
    let t; act(() => { t = TestRenderer.create(React.createElement(PrinterStatusLine)); });
    const all = () => JSON.stringify(t.toJSON());
    expect(all()).toContain("No label printer reachable");
    expect(all()).toContain("made-up detail");
    expect(all()).not.toContain("made-up attempt 1");
    act(() => { t.root.findAll((n) => n.type === "button" && JSON.stringify(n.props.children).includes("USB Attempts"))[0].props.onClick(); });
    expect(all()).toContain("made-up attempt 1");
  });
});
