import { it, expect } from "vitest";
import { slowConnection } from "../tilePrefetch";
it("save-data and 2g-class lines are slow; anything else, or unknown, is not", () => {
  expect(slowConnection({ connection: { saveData: true } })).toBe(true);
  expect(slowConnection({ connection: { effectiveType: "2g" } })).toBe(true);
  expect(slowConnection({ connection: { effectiveType: "4g" } })).toBe(false);
  expect(slowConnection({})).toBe(false);
});
