// P07-restock, Refill History: every piece copied from RefillHistory.jsx (a guarded
// file; Junid's yes, 23 Dec 2026) is still word for word the text of that file, and
// the copy holds every read the old screen makes, no more and no fewer. When the
// old file changes, this fails until the copy is taken again.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { wholeSource } from "../../engine/appSource";

const own = (f) => readFileSync(fileURLToPath(new URL(`./${f}`, import.meta.url)), "utf8");
const MARK = /\/\*<< ([\w/.]+) \*\/([\s\S]*?)\/\*>>\*\//g;
const OLD = "components/stock/RefillHistory.jsx";

describe("P07-restock-history.jsx", () => {
  const text = own("P07-restock-history.jsx");
  const pieces = [...text.matchAll(MARK)].map((m) => ({ from: m[1], body: m[2] }));
  it("has copied pieces, each closed, all from RefillHistory.jsx", () => {
    expect(pieces.length).toBeGreaterThan(0);
    expect((text.match(/\/\*<< /g) || []).length).toBe(pieces.length);
    expect((text.match(/\/\*>>\*\//g) || []).length).toBe(pieces.length);
    for (const p of pieces) expect(p.from).toBe(OLD);
  });
  it.each(pieces.map((p, i) => [i + 1, p.from, p.body]))("piece %i is word for word in %s", (_, from, body) => {
    expect(body.trim().length).toBeGreaterThan(0);
    expect(wholeSource(from).includes(body)).toBe(true);
  });

  // Every database touch of the old screen, and of the copy, outside comments.
  // A call is a touch only when the name is not part of a longer word or a method (byId.get): the text before it is
  // the start of a line or a character that is neither "." nor a word character (group 1, then left out).
  const TOUCH = /(^|[^.\w])((?:get|onValue|set|update|push|remove|runTransaction|readPathOnce)\([^\n]*)/gm;
  const touches = (src) => [...src.replace(/\/\/[^\n]*/g, "").matchAll(TOUCH)].map((m) => m[2].trim()).sort();
  it("reads exactly what RefillHistory.jsx reads, all inside copy marks, and writes nothing", () => {
    const old = touches(wholeSource(OLD)), copied = touches(pieces.map((p) => p.body).join("\n"));
    expect(old.length).toBeGreaterThan(0);
    expect(copied).toEqual(old);
    // Nothing outside the marks touches the database.
    const outside = text.replace(MARK, "");
    expect(outside).not.toMatch(/(^|[^.\w])(get|onValue|set|update|push|remove|runTransaction|readPathOnce)\(/m);
    // Never a live listener, never a write, here or there.
    expect(old.join("\n")).not.toMatch(/onValue|set\(|update\(|push\(|remove\(|runTransaction/);
  });
  it("the big pieces are there: the three request reads, the movement read, the buckets", () => {
    const body = pieces.map((p) => p.body).join("\n");
    for (const s of ['orderByChild("createdAt")', 'orderByChild("resolvedAt"), startAt', 'orderByChild("resolvedAt"), equalTo(null)',
      'orderByChild("ts")', "const bucketOf = (r) =>", "const TAB_KEYS", "const dayForward = shiftDay(day, +1, todayStr);"]) expect(body, s).toContain(s);
  });
});

it("the screen only draws: no database, no old drawn component", () => {
  const s = readFileSync(fileURLToPath(new URL("../screens/P07-restock-history.jsx", import.meta.url)), "utf8");
  expect(s).not.toMatch(/from\s+["'][^"']*(firebase|components\/|App)/);
  expect(s).toMatch(/from "\.\.\/hosts\/P07-restock-history"/);
});
