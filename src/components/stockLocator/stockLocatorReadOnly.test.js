// The Stock Locator imports and calls no writer — proved over the source, as
// stock/networkTotalsReadOnly.test.js does for Total Stock.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const HERE = dirname(fileURLToPath(import.meta.url));
const OWNED = readdirSync(HERE).filter((f) => /\.(js|jsx)$/.test(f) && !/\.test\./.test(f));

const FREE_CALL = (name) => `(^|[^.\\w])${name}\\s*\\(`;
const FORBIDDEN = [
  FREE_CALL("set"), FREE_CALL("update"), FREE_CALL("push"), FREE_CALL("remove"),
  "runTransaction", "setWithPriority", "onDisconnect", "\\bserverTimestamp\\b",
  "applyMovement", "setCellState", "logInsight",
  "httpsCallable", "uploadBytes", "uploadString", "deleteObject",
  FREE_CALL("fetch"), "XMLHttpRequest", "sendBeacon",
];
const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, " ").split("\n").map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1")).join("\n");
const source = (f) => readFileSync(join(HERE, f), "utf8");

describe("stock locator is read-only by construction", () => {
  it("owns the files we expect", () => {
    expect(OWNED).toEqual(expect.arrayContaining(["StockLocator.jsx", "useLocatorStock.js", "locatorCore.js", "locatorSearch.js"]));
  });
  for (const file of OWNED) {
    it(`${file} contains no write call`, () => {
      const body = code(source(file));
      for (const pattern of FORBIDDEN) expect(body, `${file}: ${pattern}`).not.toMatch(new RegExp(pattern, "m"));
    });
    it(`${file} imports no database, storage or functions SDK`, () => {
      for (const m of code(source(file)).matchAll(/from\s+["']([^"']+)["']/g)) {
        expect(m[1]).not.toMatch(/^firebase\/(database|storage|functions)$|applyMovement/);
      }
    });
  }
  it("would catch a write", () => {
    const body = code(`${source("locatorCore.js")}\nupdate(ref(db, "stock/x"), {});\n`);
    expect(FORBIDDEN.some((p) => new RegExp(p, "m").test(body))).toBe(true);
  });
});
