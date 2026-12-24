// The server "display on arrival" raise builds the app's own request — the bundle must be fresh and pure.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { bundleText, OUT } from "../../../scripts/build-display-auto-shared.mjs";

describe("functions/displayOnArrival/shared.generated.cjs", () => {
  it("is up to date (run node scripts/build-display-auto-shared.mjs)", async () => {
    expect(readFileSync(OUT, "utf8")).toBe(await bundleText());
  });
  it("pulls in no firebase or react", () => {
    expect(readFileSync(OUT, "utf8")).not.toMatch(/require\("(firebase|react)/);
  });
});
