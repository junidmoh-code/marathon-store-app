// ─── P18-labels: EVERY PRINT IS OFF WITHOUT THE MADE-UP BUILD (S145-REDESIGN) ──
// No mock of ../writes here: this is what the preview gets. Each P18 print handler
// must do nothing, and each key must answer false, until PASSED names it.
import { describe, it, expect, vi } from "vitest";

vi.mock("../../firebase", () => ({ database: { fake: true }, auth: { currentUser: null }, functions: {}, storage: {} }));
vi.mock("firebase/database", () => ({ ref: () => ({}), get: async () => ({ val: () => null }), set: async () => {}, runTransaction: async () => ({}), onValue: () => () => {} }));
// The USB watch and the USB chooser are recorded here, never run: with the switch off nothing may call them.
const usb = vi.hoisted(() => ({ watch: [], choose: [] }));
vi.mock("../../components/stock/printers", async (orig) => ({ ...(await orig()), startUsbPrinterWatch: (...a) => { usb.watch.push(a); }, chooseUsbPrinter: (...a) => { usb.choose.push(a); }, defaultTransportId: () => "xprinter" }));
// Page needs the app's nav; here only what is inside it matters.
vi.mock("../kit", async (orig) => ({ ...(await orig()), Page: ({ children }) => children }));

const A = await import("./P18-labels-act.jsx");
// KEYS ONLY: barcodesPrint, barcodesTestPrint and priceLabelsPrint are on (S145-KEYS.tsv, run 51461979195, review K2); the rest stay off.
const ON = ["barcodesPrint", "barcodesTestPrint", "priceLabelsPrint"];
const JOBS = ["printSheetOpen", "printSheetPrint", "printerWatch"];

describe("P18 write switch, as on the preview", () => {
  it("exactly the three passed keys are on; the print sheet and the USB watch stay off", () => {
    for (const job of ON) expect(A.mayWrite(job)).toBe(true);
    expect(Object.keys(A.PASSED).sort()).toEqual([...ON].sort());
    for (const job of JOBS) expect(A.mayWrite(job)).toBe(false);
    expect(A.printSheetMayOpen()).toBe(false);
    expect(A.printerWatchMayStart()).toBe(false);
  });
  it("the print sheet handler prints nothing; the three passed ones go through to today's print", () => {
    const E = { doPrint: vi.fn(), doTest: vi.fn() }, P = { doPrint: vi.fn() }, L = { print: vi.fn() };
    A.printChosen(E); A.testPrint(E); A.printSheet(P); A.printPrices(L);
    expect(E.doPrint).toHaveBeenCalledTimes(1);
    expect(E.doTest).toHaveBeenCalledTimes(1);
    expect(P.doPrint).not.toHaveBeenCalled();
    expect(L.print).toHaveBeenCalledTimes(1);
  });
});

// ── The USB printer watch: never started, and the chooser never asked, while "printerWatch" is off ──
describe("printer status parts with the switch off", () => {
  it("PrinterStatusRows, PrinterStatusLine and the Printers screen never start the USB watch, and show Not tested yet", async () => {
    const { default: React } = await import("react");
    const { default: TestRenderer, act } = await import("react-test-renderer");
    const M = await import("./P18-labels-printers.jsx");
    for (const C of [M.PrinterStatusRows, M.PrinterStatusLine, M.Printers]) {
      let t; act(() => { t = TestRenderer.create(React.createElement(C)); });
      const all = JSON.stringify(t.toJSON());
      expect(all).toContain("Not tested yet");
      expect(all).not.toContain("Choose USB Printer");
      act(() => t.unmount());
    }
    expect(usb.watch).toEqual([]);
    expect(usb.choose).toEqual([]);
  });
  it("control: the same mock does see the watch start once printerWatch is passed", async () => {
    const { default: React } = await import("react");
    const { default: TestRenderer, act } = await import("react-test-renderer");
    const M = await import("./P18-labels-printers.jsx");
    A.PASSED.printerWatch = true;
    try {
      let t; act(() => { t = TestRenderer.create(React.createElement(M.PrinterStatusLine)); });
      expect(usb.watch.length).toBe(1);
      act(() => t.unmount());
    } finally { delete A.PASSED.printerWatch; usb.watch.length = 0; }
  });
});
