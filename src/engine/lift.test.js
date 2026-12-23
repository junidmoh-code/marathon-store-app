import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { appSource } from "./appSource.js";
// The proof that moving logic out of App.jsx changed nothing: with every moved piece
// put back, the text is the live file it was taken from (main 4a2a0820), byte for byte.
// When main's App.jsx changes, run scripts/diag/newapp/lift.mjs on it and update this.
const LIVE_APP_SHA256 = "21cde155499cbc9fcaaf4e0c1f5e0a33616be24ee421866bf719ccc43c95abf3";
describe("the engine is App.jsx's own code", () => {
  it("puts back together to exactly the live App.jsx", () => {
    expect(createHash("sha256").update(appSource()).digest("hex")).toBe(LIVE_APP_SHA256);
  });
});
