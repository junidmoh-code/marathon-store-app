// P07-restock: every piece copied from a guarded old file (Junid's yes, 23 Dec 2026)
// is still word for word the text of that file. When the old file changes, this
// fails until the copy is taken again, so the two can never drift apart.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { wholeSource } from "../../engine/appSource";

const FILES = ["P07-restock-source.jsx", "P07-restock-queue.jsx", "P07-restock-glue.js", "../screens/P07-restock.jsx"];
const own = (f) => readFileSync(fileURLToPath(new URL(`./${f}`, import.meta.url)), "utf8");
const MARK = /\/\*<< ([\w/.]+) \*\/([\s\S]*?)\/\*>>\*\//g;

describe.each(FILES)("%s", (f) => {
  const text = own(f);
  const pieces = [...text.matchAll(MARK)].map((m) => ({ from: m[1], body: m[2] }));
  it("has copied pieces, each closed", () => {
    expect(pieces.length).toBeGreaterThan(0);
    expect((text.match(/\/\*<< /g) || []).length).toBe(pieces.length);
    expect((text.match(/\/\*>>\*\//g) || []).length).toBe(pieces.length);
  });
  it.each(pieces.map((p, i) => [i + 1, p.from, p.body]))("piece %i is word for word in %s", (_, from, body) => {
    expect(body.trim().length).toBeGreaterThan(0);
    expect(wholeSource(from).includes(body)).toBe(true);
  });
});

it("the big pieces are there: the queue's logic and the supply panel's, inside copy marks", () => {
  const q = [...own("P07-restock-queue.jsx").matchAll(MARK)].map((m) => m[2]).join("\n");
  for (const s of ["const fulfilRequest = async", "const rejectRequest = async", "const fulfilSale = async", "const releaseNow = async",
    "claimPickTxn(cur,", "refusalTxn(cur, fields", "const pickedAvail = pick && avail", "const goneLabel = (row) =>"]) expect(q, s).toContain(s);
});
