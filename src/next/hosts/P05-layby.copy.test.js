// P05-layby: the one piece the hosts write again, a size's count on the stock cells, must stay the
// old tabs' own text (PineDesignerTab.jsx, and the same lookup in Hub3PullTab.jsx under another name).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stockSizeKey } from "../../utils/sizeKey";

const read = (f) => fs.readFileSync(path.resolve(__dirname, f), "utf8");
const LINES = [
  "const c = cells?.[pid]?.[stockSizeKey(size)] ?? cells?.[pid]?.[size];",
  'return c && typeof c.qty === "number" ? c.qty : 0;',
];

describe("P05-layby host: the count lookup", () => {
  it("is word for word the old Concrete tab's, and the Marathon tab's with its own name", () => {
    const host = read("./P05-layby.jsx"), pine = read("../../components/stock/PineDesignerTab.jsx"), hub3 = read("../../components/stock/Hub3PullTab.jsx");
    for (const l of LINES) { expect(host).toContain(l); expect(pine).toContain(l); expect(hub3).toContain(l.replaceAll("cells?.", "hub3Cells?.")); }
  });
  it("gives the same numbers", () => {
    const cells = { p1: { [stockSizeKey("8")]: { qty: 3 }, "9": { qty: 1 }, "10": { qty: "x" } } };
    const has = (pid, size) => { const c = cells?.[pid]?.[stockSizeKey(size)] ?? cells?.[pid]?.[size]; return c && typeof c.qty === "number" ? c.qty : 0; };
    expect([has("p1", "8"), has("p1", "9"), has("p1", "10"), has("p2", "8")]).toEqual([3, 1, 0, 0]);
  });
});
