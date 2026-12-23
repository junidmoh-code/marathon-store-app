// P20-add (S145-REDESIGN): "productOutbox" is one key kept in two files' PASSED lists: P19's host (where it decides
// whether today's outbox is started) and Still Saving (where it decides what the empty list may say). They must be
// flipped together: this reads both files and fails if they ever disagree.
import { describe, expect, it, vi } from "vitest";

const fs = await vi.importActual("node:fs");
const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
/** The productOutbox entry of a file's `const PASSED = { … };` (null when the key is not in it). */
function outboxEntry(src, file) {
  const m = /const PASSED = \{([^}]*)\};/.exec(src);
  if (!m) throw new Error(`${file}: no "const PASSED = { … };"`);
  const body = m[1].replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  const e = /["']?productOutbox["']?\s*:\s*([^,\s}]+)/.exec(body);
  return e ? e[1] : null;
}

describe("the productOutbox key", () => {
  it("is the same in P19's host and in Still Saving", () => {
    const host = outboxEntry(read("../hosts/P19-catalogue.jsx"), "hosts/P19-catalogue.jsx");
    const saving = outboxEntry(read("./P20-add-saving.jsx"), "screens/P20-add-saving.jsx");
    expect(saving).toBe(host);
  });
  it("both files gate on it by that name", () => {
    expect(read("../hosts/P19-catalogue.jsx")).toContain('mayWrite("productOutbox")');
    expect(read("./P20-add-saving.jsx")).toContain('mayWrite("productOutbox")');
  });
  it("the check sees a key that is set", () => {
    expect(outboxEntry('const PASSED = { "productOutbox": true };', "x")).toBe("true");
    expect(outboxEntry("const PASSED = {};", "x")).toBe(null);
  });
});
