import { describe, it, expect, vi } from "vitest";

const gates = {};
vi.mock("./barcodeStore", () => ({
  ensureBarcode: (id) => new Promise((r) => { gates[id] = () => r({ code: `C-${id}` }); if (id === "fast") r({ code: "C-fast" }); }),
}));
const printed = [];
vi.mock("./printers", () => ({
  connectTransport: async () => ({}),
  defaultTransportId: () => "phomemo",
  printLabels: async ({ items }) => { printed.push(items[0].code); return { ok: true }; },
}));
const { startLabelPrint } = await import("./productLabel.js");

describe("label queue (review of #1141)", () => {
  it("a slow barcode does not hold the next label", async () => {
    const pSlow = startLabelPrint()({ id: "slow", name: "A" });
    await startLabelPrint()({ id: "fast", name: "B" });
    expect(printed).toEqual(["C-fast"]);
    gates.slow(); await pSlow;
    expect(printed).toEqual(["C-fast", "C-slow"]);
  });
});
