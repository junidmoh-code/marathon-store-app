// Capitec reuses its 6-digit notification number (14 Dec 2026). Drives the
// poller's real ingest claim (claimIngestFingerprint) through an in-memory RTDB.
// Stand-in data only.
import { describe, it, expect } from "vitest";
import { claimIngestFingerprint, paymentFingerprint } from "./eftCore.mjs";

// Fake RTDB: transaction (undefined = abort) and once("value"). Empty-array
// children are deleted, as the real database does.
function fakeDb() {
  const data = {};
  const strip = (v) => {
    if (Array.isArray(v) && v.length === 0) return undefined;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const k of Object.keys(v)) { const s = strip(v[k]); if (s === undefined) delete v[k]; else v[k] = s; }
    }
    return v;
  };
  return {
    data,
    ref: (path) => ({
      once: async () => ({ val: () => (data[path] === undefined ? null : structuredClone(data[path])) }),
      transaction: async (update) => {
        const out = update(data[path] === undefined ? null : structuredClone(data[path]));
        if (out !== undefined) { const s = strip(structuredClone(out)); if (s === undefined) delete data[path]; else data[path] = s; }
      },
    }),
  };
}

const T_OLD = Date.parse("2026-11-09T10:00:00+02:00");
const T_NEW = Date.parse("2026-12-14T09:30:00+02:00");
const rec = (o) => ({ outcome: "recorded", status: "unmatched", reader: "capitec", bankRef: "123456", amountCents: 63000, bankTs: T_OLD, ...o });
const NOW = Date.parse("2026-12-14T12:00:00+02:00");

/** Ingest one record as the poller does: claim, then create-only write. */
async function ingest(db, key, candidate, now = NOW) {
  const record = await claimIngestFingerprint({ db, candidate, poolKey: key, now: () => now });
  if (!db.data[`eft_pool/${key}`]) db.data[`eft_pool/${key}`] = record;
  return record;
}

describe("a reused Capitec notification number", () => {
  it("a NEW different payment is recorded spendable on a v2 claim; its resend is held-duplicate of it; a resend of the OLD one is held-duplicate of the old", async () => {
    const db = fakeDb();
    const old = await ingest(db, "old1", rec({}), T_OLD);
    expect(old.outcome).toBe("recorded");
    db.data["eft_pool/old1"] = { ...old, status: "used" };

    const fresh = await ingest(db, "new1", rec({ amountCents: 110000, bankTs: T_NEW }));
    expect(fresh.outcome).toBe("recorded");
    expect(fresh.fingerprintScoped).toBe(true);
    expect(fresh.fingerprint).toBe(paymentFingerprint({ ...fresh }));
    expect(db.data[`eft_pool_fingerprints/${fresh.fingerprint}`].poolKey).toBe("new1");
    // the old claim is untouched
    expect(db.data[`eft_pool_fingerprints/${paymentFingerprint(rec({}))}`].poolKey).toBe("old1");

    const resendNew = await ingest(db, "new2", rec({ amountCents: 110000, bankTs: T_NEW + 60_000 }));
    expect(resendNew).toMatchObject({ outcome: "held-duplicate", duplicateOf: "new1", fingerprintScoped: true });
    expect(resendNew.reason).toMatch(/reused this transaction number/);

    const resendOld = await ingest(db, "old2", rec({ bankTs: T_OLD + 5_000 }));
    expect(resendOld).toMatchObject({ outcome: "held-duplicate", duplicateOf: "old1" });
    expect(resendOld.fingerprintScoped).toBeUndefined();
  });

  it("a different payment with no bankTs is held-no-bankref (safe side)", async () => {
    const db = fakeDb();
    await ingest(db, "old1", rec({}), T_OLD);
    const r = await ingest(db, "new1", rec({ amountCents: 110000, bankTs: undefined }));
    expect(r.outcome).toBe("held-no-bankref");
  });

  it("ORPHAN: a claim naming a record that was never written, older than 10 min, is taken over and recorded", async () => {
    const db = fakeDb();
    const fp = paymentFingerprint(rec({}));
    db.data[`eft_pool_fingerprints/${fp}`] = { poolKey: "ghost", at: NOW - 11 * 60_000 };
    const logs = [];
    const r = await claimIngestFingerprint({ db, candidate: rec({}), poolKey: "k1", now: () => NOW, log: (m) => logs.push(m) });
    expect(r.outcome).toBe("recorded");
    expect(db.data[`eft_pool_fingerprints/${fp}`]).toMatchObject({ poolKey: "k1", tookOverFrom: "ghost" });
    expect(logs.join("\n")).toMatch(/EFT_FP_ORPHAN/);
  });

  it("a young missing-holder claim (under 10 min) is left alone: held-duplicate as today", async () => {
    const db = fakeDb();
    const fp = paymentFingerprint(rec({}));
    db.data[`eft_pool_fingerprints/${fp}`] = { poolKey: "ghost", at: NOW - 2 * 60_000 };
    const r = await ingest(db, "k1", rec({}));
    expect(r).toMatchObject({ outcome: "held-duplicate", duplicateOf: "ghost" });
    expect(db.data[`eft_pool_fingerprints/${fp}`].poolKey).toBe("ghost");
  });

  it("a manually approved / spent claim is never scoped or taken over", async () => {
    const db = fakeDb();
    const fp = paymentFingerprint(rec({}));
    db.data[`eft_pool_fingerprints/${fp}`] = { poolKey: "hand1", at: 1, manualApproved: true };
    const r = await ingest(db, "k1", rec({ amountCents: 110000, bankTs: T_NEW }));
    expect(r).toMatchObject({ outcome: "held-duplicate", approvedByHand: "hand1" });
  });
});
