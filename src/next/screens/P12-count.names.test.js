// P12-count: every engine name a screen uses must be one the lifted engine really returns
// (review finding: H.onAdd did not exist, the engine's name is addProduct).
import path from "node:path";
import { describe, expect, it } from "vitest";
import { _raw } from "../../engine/appSource.js";

const root = path.resolve(__dirname, "../../..");
// The real reader: the test setup answers a read of an X.engine.jsx with one line (LIFTING.md).
const read = (f) => _raw.read(path.join(root, f), "utf8");
/** The names in the `return { ... }` of one exported hook of an engine file. */
function returned(file, hook) {
  const text = read(file), at = text.indexOf(`export function ${hook}(`);
  expect(at, `${hook} in ${file}`).toBeGreaterThan(-1);
  const body = text.slice(at), m = /\n {2}return \{([\s\S]*?)\n {2}\};/.exec(body);
  expect(m, `${hook} returns an object`).toBeTruthy();
  return new Set(m[1].split(/[\s,]+/).filter((w) => /^[A-Za-z_$][\w$]*$/.test(w)).concat("engineReady"));
}
const used = (file, letter) => new Set([...read(file).matchAll(new RegExp(`\\b${letter}\\.([A-Za-z_$][\\w$]*)`, "g"))].map((m) => m[1]));
const missing = (names, ...sets) => [...names].filter((n) => !sets.some((s) => s.has(n)));

describe("P12-count screens use only names their engines return", () => {
  it("hub count: H.* is useHubCountEngine", () => {
    const eng = returned("src/components/stock/HubSneakerCount.engine.jsx", "useHubCountEngine");
    expect(missing(used("src/next/screens/P12-count.jsx", "H"), eng)).toEqual([]);
  });
  it("hub count: E.* is one of the row, size, history and switch engines", () => {
    const sets = [
      returned("src/components/stock/HubSneakerCount.engine.jsx", "useHubCountRowEngine"),
      returned("src/components/stock/HubSneakerCount.engine.jsx", "useHubCountSizeEngine"),
      returned("src/components/stock/HubSneakerCount.engine.jsx", "useHubCountHistoryEngine"),
      returned("src/components/stock/CountModeToggle.engine.jsx", "useCountModeEngine"),
      returned("src/components/stock/EnginePauseToggle.engine.jsx", "useEnginePauseEngine"),
    ];
    expect(missing(used("src/next/screens/P12-count.jsx", "E"), ...sets)).toEqual([]);
  });
  it("stock take: E.* is useCountSessionEngine (plus the host's registry)", () => {
    const eng = returned("src/components/stock/CountSession.engine.jsx", "useCountSessionEngine");
    expect(missing(used("src/next/screens/P12-count-session.jsx", "E"), eng, new Set(["registry"]))).toEqual([]);
  });
  it("counted stock: E.* is useCountedReviewEngine (plus the host's registry)", () => {
    const eng = returned("src/components/stock/CountedStockReview.engine.jsx", "useCountedReviewEngine");
    expect(missing(used("src/next/screens/P12-count-review.jsx", "E"), eng, new Set(["registry"]))).toEqual([]);
  });
});
