// ─── THE FIFTEEN-MINUTE DISPLAY REFILL IS UNTOUCHED ─────────────────────────
//
// Owner constraint (2026-09-24): "DO NOT TOUCH the existing automatic display
// refill that fires ~15 minutes after a sneaker sells. Its trigger, timing and
// output stay byte-for-byte the same. Add a test proving it is unchanged."
//
// The automatic path is two blocks of App.jsx:
//   TRIGGER — marking a Display Partner order READY stamps
//             displayRefillScheduledAt / displayRefillHub and nulls the four
//             resolution fields (the "Display Partner refill scheduling
//             (Phase 9)" block in updateStatus);
//   TIMING  — the Display Refill card lists a task once
//             DISPLAY_REFILL_DELAY_MS (15 min) has passed since that stamp
//             (the dueRefills useMemo).
//
// Both are pinned by the SHA-256 of their exact bytes as they stood on main at
// 95a5284b, the commit this work branched from. Any edit — a character, a
// comment, a reordered field — fails here. If the owner ever changes that path
// on purpose, re-derive the hashes from the new main in the same PR.
//
// RE-DERIVED ON PURPOSE (S34, Junid 9 Dec 2026): a customer's display-partner
// order no longer schedules the refill at READY (awaitsDisplaySale) — the
// server raises it when the till SELLS the order in the display size
// (functions/displayOnArrival/displayOnSale.js). The checkout literal gained
// displayAwaitsSale. TIMING (the 15-minute due rule) is unchanged.
//
// RE-DERIVED ON PURPOSE (S68, Junid 11 Dec 2026): the one-open-request guard
// in this block now also sees new-stock requests (no shop) and other hubs'.
// What the block writes is unchanged.
//
// And the wall walk's new request is checked against the TRIGGER's own field
// list, so "lands on the same card, in the same shape" is read off the code
// rather than restated in a test.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { wallWalkOrder } from "./displayRequestCore";
import { isOpenDisplayRequest } from "./displayRowCore";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = appSource();
const slice = (a, b) => {
  const i = APP.indexOf(a);
  const j = APP.indexOf(b, i);
  if (i < 0 || j < 0) return null;
  return APP.slice(i, j + b.length);
};
const sha = (s) => createHash("sha256").update(s).digest("hex");

const TRIGGER = slice("    // ── Display Partner refill scheduling (Phase 9)", "    updateOrder(order.id, patch);");
const TIMING = slice("  const DISPLAY_REFILL_DELAY_MS", "  }, [orders, selectedHub, nowTick]);");

describe("the automatic display refill, byte for byte", () => {
  it("TRIGGER — the READY scheduling block, with Junid's S34 change", () => {
    expect(TRIGGER).not.toBeNull();
    expect(TRIGGER.length).toBe(5125);
    expect(sha(TRIGGER)).toBe("0476c316b43bb5b100ed6431d5ad1cd3125a6bac45150e6eee93a319f0ee00fb");
    // S34: a customer partner order going READY schedules nothing.
    expect(TRIGGER).toContain("if (status === STATUS.READY && awaitsDisplaySale(order) && productIsFootwear(resolveProductById(order.productId))) {");
  });

  it("TIMING — the Display Refill card's due rule is exactly main@95a5284b's", () => {
    expect(TIMING).not.toBeNull();
    expect(TIMING).toMatch(/const DISPLAY_REFILL_DELAY_MS = 15 \* 60 \* 1000;/);
    expect(TIMING.length).toBe(2057);
    expect(sha(TIMING)).toBe("7b55ebceac1f19b947a6ade7dbd9669cd787573c8cf186f191da274ac50e5361");
  });

  // Re-derived for Junid's 9 Nov 2026 instruction: a send at any in-service hub
  // registers the display. The TRIGGER and TIMING pins above, the 15-minute
  // auto-raise, are untouched.
  it("SEND — the refill resolution (setDisplayRefillStatus), with Junid's 9 Nov change", () => {
    const i = APP.indexOf("  const setDisplayRefillStatus = async");
    const S = APP.slice(i, APP.indexOf("  const undoDisplayRefill = async", i));
    expect(i).toBeGreaterThan(0);
    expect(sha(S)).toBe("204bf1168c4a7ac4a6e4c0bc3572f6f10ef05744e69686cf61ad9b3085b61c24");
  });

  it("CHECKOUT — the partner order's creation literal, with displayAwaitsSale (S34)", () => {
    const i = APP.indexOf("          requestDisplayPartner: item.requestDisplayPartner || false,");
    const C = APP.slice(i, APP.indexOf("          displayRefilledBy:           null,", i));
    expect(i).toBeGreaterThan(0);
    expect(sha(C)).toBe("fff40c017c5bd69c12001dd1333618e60a527756f744c05518898fff579832e9");
  });

  it("CARD — the due-card render is main@95a5284b's plus ONE block, gated on wallWalk", () => {
    const i = APP.indexOf("      {/* Due cards — grouped by day");
    let R = APP.slice(i, APP.indexOf("      {/* Completed cards", i));
    const a = R.indexOf("                    {/* A wall-walk");
    expect(a).toBeGreaterThan(0);
    const end = "                    )}\n";
    const b = R.indexOf(end, a);
    const added = R.slice(a, b + end.length);
    // The addition renders ONLY for a wall-walk order, which the auto path never mints.
    expect(added).toMatch(/\{order\.wallWalk === true && \(/);
    expect((added.match(/&& \(/g) || []).length).toBe(1);
    R = R.slice(0, a) + R.slice(b + end.length);
    expect(sha(R)).toBe("602b6e7ad0ae8c9fd7c3a4e3780f70be0b12086bd720c784d8dbce1a689be431");
  });

  it("an auto-scheduled order still reads as an OPEN request until the picker resolves it", () => {
    const auto = { requestDisplayPartner: true, status: "collected", destShop: "trophy", productId: "p1",
                   displayRefillScheduledAt: "2026-09-24T09:00:00.000Z", displayRefillStatus: null };
    expect(isOpenDisplayRequest(auto)).toBe(true);
    expect(isOpenDisplayRequest({ ...auto, displayRefillStatus: "refilled" })).toBe(false);
  });
});

describe("the wall walk's request lands on the same card, in the same shape", () => {
  const order = wallWalkOrder({
    orderId: "042", store: "trophy", hub: "hub2",
    product: { id: "p1", name: "Shoe" }, nowIso: "2026-09-24T10:00:00.000Z", by: "u1",
  });

  it("carries every field the TRIGGER writes, with the TRIGGER's values", () => {
    // The fields assigned in the scheduling branch, read off the code.
    const branch = TRIGGER.slice(TRIGGER.indexOf("} else {"), TRIGGER.indexOf("} else if (status !== STATUS.COLLECTED)"));
    const fields = [...branch.matchAll(/patch\.(\w+)\s*=\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]);
    expect(fields.map(([f]) => f)).toEqual([
      "displayRefillScheduledAt", "displayRefillHub", "displayRefillStatus",
      "displayRefilledAt", "displayRefillStockDepletedAt", "displayRefilledBy",
    ]);
    for (const [f, rhs] of fields) {
      if (rhs === "null") expect(order[f]).toBeNull();
      else if (rhs === "now") expect(order[f]).toBe("2026-09-24T10:00:00.000Z");
      else expect(order[f]).toBe(order.placedAtHub);           // placedAtHub || tag || "hub1"
    }
  });

  it("passes every filter the card's due rule applies (for the hub that holds the shoe)", () => {
    expect(order.requestDisplayPartner).toBe(true);
    expect(order.displayRefillScheduledAt).toBeTruthy();
    expect(order.displayRefillHub).toBe("hub2");
    expect(order.displayRefillStatus).toBeNull();
    expect(isOpenDisplayRequest(order)).toBe(true);
  });

  it("a Pine or Concrete request is filed under its own universe, for Hub 3's card", () => {
    const pine = wallWalkOrder({ orderId: "P1", store: "marathon-pine", hub: "hub3", product: { id: "p1", name: "Shoe" }, nowIso: "2026-11-09T10:00:00.000Z", by: "u1" });
    const conc = wallWalkOrder({ orderId: "C1", store: "concrete", hub: "hub3", product: { id: "p1", name: "Shoe" }, nowIso: "2026-11-09T10:00:00.000Z", by: "u1" });
    expect(pine.placedStore).toBe("pine");
    expect(conc.placedStore).toBe("concrete");
    expect(order.placedStore).toBe("central");
    for (const o of [pine, conc]) { expect(o.displayRefillHub).toBe("hub3"); expect(o.placedAtHub).toBe("hub3"); }
  });

  it("names no size — the picker chooses it at Send", () => {
    expect(order.size).toBeNull();
    expect(order.sentSize).toBeNull();
  });
});
