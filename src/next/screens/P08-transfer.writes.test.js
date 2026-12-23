// P08-transfer: with the made-up-data switch on (mocked), every write job of P08 may write.
import { describe, expect, it, vi } from "vitest";
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
import { mayWrite, WRITE_JOBS } from "../packages/P08-transfer.js";

describe("the write switch (mocked on)", () => {
  it("all five P08 write jobs are on in the made-up-data build", () => {
    expect(WRITE_JOBS.every((j) => mayWrite(j))).toBe(true);
  });
});
