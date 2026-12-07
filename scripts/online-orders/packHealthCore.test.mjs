// Run: npx vitest run scripts/online-orders/packHealthCore.test.mjs
import { describe, it, expect } from "vitest";
import { stuckClaims, stuckShips, judgeCallableProbe, lastFastShipLineMs, fastShipRestartDue, STUCK_CLAIM_MS, RESTART_GAP_MS } from "./packHealthCore.mjs";

const NOW = Date.parse("2026-12-07T12:40:00Z");
const claim = (agoMs, over = {}) => ({ status: "ready", orderNumber: 3080, reserveOut: { 0: { qty: 1 } }, packClaim: { saleId: "S1", by: "y", at: NOW - agoMs }, ...over });

describe("stuck claims (the 6–7 Dec outage fingerprint)", () => {
  it("a claim older than 10 minutes with no pack and no sale is stuck", () => {
    const r = stuckClaims({ a: claim(STUCK_CLAIM_MS + 1) }, () => false, NOW);
    expect(r).toEqual([{ id: "a", orderNumber: 3080, at: NOW - STUCK_CLAIM_MS - 1, reserved: true }]);
  });
  it("a fresh claim, a packed order, a landed sale, a closed order and an exchange are not", () => {
    expect(stuckClaims({
      fresh: claim(60e3),
      packed: claim(STUCK_CLAIM_MS * 3, { pack: { saleId: "S1" } }),
      sold: claim(STUCK_CLAIM_MS * 3, { packClaim: { saleId: "LANDED", at: NOW - STUCK_CLAIM_MS * 3 } }),
      closed: claim(STUCK_CLAIM_MS * 3, { status: "cancelled" }),
      "exchange-1-2": claim(STUCK_CLAIM_MS * 3),
      none: { status: "ready" },
    }, (sid) => sid === "LANDED", NOW)).toEqual([]);
  });
});

describe("stuck ships", () => {
  it("a packed order with no waybill 15+ minutes after the pack", () => {
    const r = stuckShips({ a: { orderNumber: 1, pack: { at: NOW - 16 * 60e3 } }, b: { pack: { at: NOW - 60e3 } }, c: { pack: { at: NOW - 3600e3 }, shipping: { waybill: "Z1" } } }, NOW);
    expect(r.map((x) => x.id)).toEqual(["a"]);
  });
});

describe("callable probe", () => {
  it("unauthenticated is healthy; anything else is named", () => {
    expect(judgeCallableProbe({ status: 401, body: '{"error":{"status":"UNAUTHENTICATED"}}', ms: 300 })).toBeNull();
    expect(judgeCallableProbe({ status: 403, body: "Forbidden", ms: 100 })).toMatch(/403/);
    expect(judgeCallableProbe({ status: 503, body: "", ms: 100 })).toMatch(/503/);
    expect(judgeCallableProbe({ error: "timeout", ms: 20000 })).toMatch(/no answer/);
  });
});

describe("fast-ship", () => {
  it("reads the last SAST line", () => {
    expect(lastFastShipLineMs("junk\n2026/12/07, 14:16:22  fast-ship alive (0 shipping now)\n")).toBe(Date.parse("2026-12-07T12:16:22Z"));
    expect(lastFastShipLineMs("")).toBeNull();
  });
  it("restarts when silent or when waybills wait, never twice in 30 minutes", () => {
    expect(fastShipRestartDue({ lastLineMs: NOW - 60e3, stuckShipCount: 0, nowMs: NOW }).due).toBe(false);
    expect(fastShipRestartDue({ lastLineMs: NOW - 2 * 3600e3, stuckShipCount: 0, nowMs: NOW }).due).toBe(true);
    expect(fastShipRestartDue({ lastLineMs: NOW - 60e3, stuckShipCount: 2, nowMs: NOW }).due).toBe(true);
    expect(fastShipRestartDue({ lastLineMs: null, stuckShipCount: 0, lastRestartMs: NOW - RESTART_GAP_MS + 1, nowMs: NOW }).due).toBe(false);
  });
});
