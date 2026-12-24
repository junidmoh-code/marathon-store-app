// The Cloud Function runs functions/createProduct/shared.generated.cjs, which
// is createProductCore.js (and the pure modules it imports) compiled. This
// fails when the committed bundle is not exactly what the source builds to —
// so the server can never run an older rule than the phone.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { bundleText, OUT } from "../../scripts/build-create-product-shared.mjs";
import * as source from "./createProductCore.js";

describe("functions/createProduct/shared.generated.cjs", () => {
  it("is byte-for-byte the current source, compiled (run: node scripts/build-create-product-shared.mjs)", async () => {
    expect(readFileSync(OUT, "utf8")).toBe(await bundleText());
  });
  it("exports what the source exports, and pulls in no firebase", () => {
    const bundle = createRequire(import.meta.url)(OUT);
    expect(Object.keys(bundle).sort()).toEqual(Object.keys(source).sort());
    expect(readFileSync(OUT, "utf8")).not.toMatch(/require\(["']firebase/);
  });
});
