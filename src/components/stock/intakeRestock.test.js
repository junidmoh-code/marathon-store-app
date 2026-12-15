// S66 (15 Dec 2026): a receive's pop-up request is retried once if the call fails.
import { describe, it, expect, vi, beforeEach } from "vitest";
const calls = [];
let failFirst = true;
vi.mock("firebase/functions", () => ({ httpsCallable: () => (data) => { calls.push(data); if (failFirst) { failFirst = false; return Promise.reject(new Error("unavailable")); } return Promise.resolve({ data: { decided: "ask" } }); } }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "phone-123456" }) }));
import { requestIntakePopup } from "./intakeRestock";

describe("requestIntakePopup", () => {
  beforeEach(() => { calls.length = 0; failFirst = true; vi.useFakeTimers(); });
  it("retries once after a failed call (a receive during a deploy still gets its pop-up)", async () => {
    const p = requestIntakePopup({ id: "p1", category: "Perfume" });
    await vi.advanceTimersByTimeAsync(9000);
    expect(await p).toEqual({ decided: "ask" });
    expect(calls).toEqual([{ pid: "p1", deviceId: "phone-123456" }, { pid: "p1", deviceId: "phone-123456" }]);
  });
  it("a perfume is asked about on receive; a product with no category is not", async () => {
    failFirst = false;
    expect(await requestIntakePopup({ id: "p2", category: "Perfume" })).toEqual({ decided: "ask" });
    expect((await requestIntakePopup({ id: "p3" })).skipped).toBeTruthy();
  });
});
