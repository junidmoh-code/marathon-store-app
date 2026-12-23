import { describe, it, expect } from "vitest";
import { mayWrite, NOT_TESTED } from "../packages/P12-count.js";

// The one write switch (src/next/writes.js): outside the made-up build, every P12 write job stays off.
describe("P12-count write switch", () => {
  it("keeps every write job off until it has passed", () => {
    for (const job of ["hubSession", "hubConfirm", "hubAdjust", "hubRecord", "hubApply", "countMode", "enginePause",
      "sessionCommit", "countedSave", "countedMove", "countedClear", "countedUndo"]) expect(mayWrite(job)).toBe(false);
    expect(NOT_TESTED).toBe("Not tested yet");
  });
});
