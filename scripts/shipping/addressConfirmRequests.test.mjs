// Confirm address from the POS (Junid, 2 Dec 2026): the Mac mini half — a queued request applied through confirmAddress.
import { describe, it, expect } from "vitest";
import { applyConfirmRequest, readRequest, REQUESTS, MAX_TRIES, CLAIM_STALE_MS } from "./addressConfirmRequests.mjs";
import { addressGate } from "./addressHold.mjs";
import { fakeDb } from "./fakeDb.testutil.mjs";

const KEY = "19058595233941";
// #2555 as it was held (the town says Polokwane; the street line's Ngwaritsi is 1059's own place).
const ADDR = { address1: "Ngwaritsi haus NO 40119", city: "Polokwane", province: "Limpopo", zip: "1059", country: "South Africa", phone: "0820000000" };
const held = () => {
  const order = { key: KEY, orderNumber: 2555, status: "packed", fulfilState: "courier_failed", shipping: { address: { ...ADDR } } };
  const g = addressGate(order);
  return { ...order, courierError: g.reason, attention: { kind: "courier_failed" }, attentionOpen: true, fulfil: { state: "courier_failed" }, shipping: { ...order.shipping, addressHold: { ...g.hold, at: 1 } } };
};
const dbWith = (req, order = held()) => fakeDb({ online_orders: { [KEY]: order }, shipping_recon: { addressConfirmRequests: { [KEY]: req } } });
const order = (db) => db.root.online_orders[KEY];

describe("applyConfirmRequest", () => {
  it("Book as written (Junid): confirmed as-is, handed back to the ship step, the POS told, the request gone", async () => {
    const db = dbWith({ asIs: true, by: "junid", uid: "u1", at: 1, state: "queued" });
    const out = await applyConfirmRequest(db, KEY, { now: () => 50 });
    expect(out).toMatchObject({ state: "applied", handedBack: true });
    expect(order(db)).toMatchObject({ fulfilState: "pending" });
    expect(order(db).courierError).toBeUndefined();
    expect(order(db).attention).toBeUndefined();
    expect(order(db).shipping.addressHold).toMatchObject({ state: "confirmed", confirmedAsIs: true, resolvedBy: "junid" });
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "applied", by: "junid", asIs: true, handedBack: true, at: 50 });
    expect(db.root.shipping_recon.addressConfirmRequests?.[KEY] ?? null).toBeNull();
  });

  it("Fix the town (Yusuf): the corrected address agrees by itself, so the hold is CLEARED and the order re-booked", async () => {
    const db = dbWith({ asIs: false, city: "Ngwaritsi", by: "yusuf", state: "queued" });
    const out = await applyConfirmRequest(db, KEY, { now: () => 60 });
    expect(out).toMatchObject({ state: "applied", handedBack: true });
    expect(order(db).shipping.address.city).toBe("Ngwaritsi");
    expect(order(db).shipping.addressBefore.city).toBe("Polokwane");
    expect(order(db).shipping.addressHold).toMatchObject({ state: "cleared", resolvedBy: "yusuf" });
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "applied", city: "Ngwaritsi", cleared: true });
  });

  it("a fix that still disagrees is REFUSED with the reason, and nothing is written to the address", async () => {
    const db = dbWith({ asIs: false, zip: "4001", by: "junid", state: "queued" });
    const out = await applyConfirmRequest(db, KEY, { now: () => 70 });
    expect(out.state).toBe("refused");
    expect(order(db).shipping.address.zip).toBe("1059");
    expect(order(db).fulfilState).toBe("courier_failed");
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "refused", why: expect.stringMatching(/still does not agree/) });
    expect(db.root.shipping_recon.addressConfirmRequests?.[KEY] ?? null).toBeNull();
  });

  it("--as-is stays a person's decision: a request made as Jamie is refused by confirmAddress itself", async () => {
    const db = dbWith({ asIs: true, by: "jamie", state: "queued" });
    expect((await applyConfirmRequest(db, KEY, { now: () => 80 })).state).toBe("refused");
    expect(order(db).fulfilState).toBe("courier_failed");
    expect(order(db).shipping.addressConfirm.why).toMatch(/a person's decision/);
  });

  it("applied ONCE: a second event for the same request finds nothing; a fresh claim held by another process is left alone", async () => {
    const db = dbWith({ asIs: true, by: "junid", state: "queued" });
    let calls = 0;
    const confirm = async () => { calls++; return { ok: true, handedBack: true, cleared: false }; };
    await applyConfirmRequest(db, KEY, { now: () => 1000, confirm });
    expect((await applyConfirmRequest(db, KEY, { now: () => 1001, confirm })).state).toBe("skipped");
    expect(calls).toBe(1);
    const busy = dbWith({ asIs: true, by: "junid", state: "applying", claimedAt: 5000 });
    expect((await applyConfirmRequest(busy, KEY, { now: () => 5000 + CLAIM_STALE_MS - 1, confirm })).state).toBe("skipped");
    // …but a claim older than the stale window (a process that died mid-apply) is taken again.
    expect((await applyConfirmRequest(busy, KEY, { now: () => 5000 + CLAIM_STALE_MS + 1, confirm })).state).toBe("applied");
  });

  it("a failure is released for another try (\"retry\", picked up by the timer), and given up after MAX_TRIES with the reason shown", async () => {
    const db = dbWith({ asIs: true, by: "junid", state: "queued" });
    const confirm = async () => { throw new Error("network down"); };
    for (let i = 1; i < MAX_TRIES; i++) {
      expect((await applyConfirmRequest(db, KEY, { now: () => i * 10, confirm })).state).toBe("retry");
      expect(db.root.shipping_recon.addressConfirmRequests[KEY]).toMatchObject({ state: "retry", tries: i, lastError: "network down" });
    }
    expect((await applyConfirmRequest(db, KEY, { now: () => 999, confirm })).state).toBe("refused");
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "refused", why: expect.stringMatching(/network down/) });
    expect(db.root.shipping_recon.addressConfirmRequests?.[KEY] ?? null).toBeNull();
  });

  it("a request for an order that does not exist is dropped without writing anything under online_orders", async () => {
    const db = fakeDb({ shipping_recon: { addressConfirmRequests: { 123: { asIs: true, by: "junid", state: "queued" } } } });
    expect((await applyConfirmRequest(db, "123", { now: () => 1 })).state).toBe("refused");
    expect(db.root.online_orders ?? null).toBeNull();
    expect(db.root.shipping_recon.addressConfirmRequests?.["123"] ?? null).toBeNull();
  });

  it("an order that moved on while the request waited is never rewritten (re-checked at apply time)", async () => {
    const db = dbWith({ asIs: false, city: "Ngwaritsi", by: "junid", state: "queued" }, { ...held(), fulfilState: "done", courierError: null });
    expect((await applyConfirmRequest(db, KEY, { now: () => 5 })).state).toBe("refused");
    expect(order(db).shipping.address.city).toBe("Polokwane");
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "refused", why: expect.stringMatching(/not waiting on the address check/) });
  });

  it("a request claimed more than MAX_TRIES times (a process dying mid-apply) is given up at the claim, never applied again", async () => {
    let calls = 0;
    const db = dbWith({ asIs: true, by: "junid", state: "applying", claimedAt: 0, tries: MAX_TRIES });
    expect((await applyConfirmRequest(db, KEY, { now: () => CLAIM_STALE_MS + 1, confirm: async () => { calls++; return { ok: true }; } })).state).toBe("refused");
    expect(calls).toBe(0);
    expect(db.root.shipping_recon.addressConfirmRequests?.[KEY] ?? null).toBeNull();
  });

  it("an apply that landed but was never recorded (the process stopped) is recorded as applied on the retry, not refused", async () => {
    const db = dbWith({ asIs: true, by: "junid", at: 10, state: "applying", claimedAt: 10, tries: 1 });
    const { confirmAddress } = await import("./addressHold.mjs");
    await confirmAddress(db, KEY, { asIs: true, by: "junid", now: 11 }); // landed; the outcome write never happened
    const out = await applyConfirmRequest(db, KEY, { now: () => 10 + CLAIM_STALE_MS + 1 });
    expect(out).toMatchObject({ state: "applied", handedBack: true });
    expect(order(db).shipping.addressConfirm).toMatchObject({ state: "applied", recovered: true });
  });

  it("a repeated fix keeps the customer's ORIGINAL address in addressBefore", async () => {
    const { confirmAddress } = await import("./addressHold.mjs");
    const db = dbWith({ asIs: false, city: "Ngwaritsi", by: "junid", state: "queued" });
    await confirmAddress(db, KEY, { city: "Ngwaritsi", by: "junid", now: 1 });
    await confirmAddress(db, KEY, { city: "Ngwaritsi", by: "junid", now: 2 });
    expect(order(db).shipping.addressBefore.city).toBe("Polokwane");
  });

  it("an unsafe key is never read or written", async () => {
    const db = fakeDb({});
    expect((await applyConfirmRequest(db, "../users", {})).state).toBe("skipped");
    expect(db.writes).toHaveLength(0);
  });

  it("REQUESTS is under shipping_recon (no client rule opens it: only the POS callable's Admin SDK writes there)", () => {
    expect(REQUESTS).toBe("shipping_recon/addressConfirmRequests");
  });
});

describe("readRequest", () => {
  it("accepts as-is, or a fix with at least one part; the code must be 4 digits", () => {
    expect(readRequest({ by: "junid", asIs: true })).toEqual({ opts: { by: "junid", asIs: true } });
    expect(readRequest({ by: "yusuf", zip: " 1936 ", suburb: "Roshnee", city: "Vereeniging" })).toEqual({ opts: { by: "yusuf", asIs: false, zip: "1936", suburb: "Roshnee", city: "Vereeniging" } });
    expect(readRequest({ by: "yusuf" }).why).toMatch(/nothing to fix/);
    expect(readRequest({ by: "yusuf", zip: "19365" }).why).toMatch(/not 4 digits/);
    expect(readRequest({ asIs: true }).why).toMatch(/who made it/);
    expect(readRequest({ by: "junid", city: "a\u0000b" }).why).toMatch(/not a usable value/);
    expect(readRequest({ by: "junid", city: "x".repeat(81) }).why).toMatch(/not a usable value/);
  });
});
