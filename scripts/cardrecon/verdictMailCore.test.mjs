// ─── JUNID'S EFT VERDICT EMAIL — tested on records the confirmer really writes ─
// Every record below is built by the confirmer's OWN functions (eftPoolRecord,
// destinationVerdict, immediacyVerdict, applyFingerprintHold,
// unknownBankRecord), so a change to what the confirmer writes shows up here
// rather than drifting past a hand-written fixture.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  eftPoolRecord, destinationVerdict, immediacyVerdict, paymentDateVerdict, parsePaymentDateCutoff, applyFingerprintHold, unknownBankRecord,
} from "./eftCore.mjs";
import { noReaderReason } from "./eftBanks.mjs";
import { OWNER } from "./intakeRules.mjs";
import {
  eftVerdict, failedCheck, decidingReason, verdictMail, parseVerdictMode, shouldSendVerdict,
  drainVerdictEmails, verdictSenderOk, STRANGER_EMAILS_PER_TICK, maskIdentifier, formatRands, formatSast, outboxAdd, outboxRemove, confirmerRecord, catchupMail,
  EFT_VERDICT_TO, EFT_VERDICT_SUBJECT_PREFIX, EFT_VERDICT_FROM_NAME,
} from "./verdictMailCore.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

const SHOP_ACCOUNT = "62012345678";
const message = { messageId: "<m@fnb>", from: "FNB <inContact@fnb.co.za>", subject: "FNB: payment notification", receivedAt: 1792242000000 };
const passAuth = { pass: true, fromDomain: "fnb.co.za", dkimDomain: "fnb.co.za", detail: "dkim=pass, signed by fnb.co.za, aligned with fnb.co.za" };
const failAuth = { pass: false, fromDomain: "fnb.co.za", dkimDomain: "evil.example", detail: "dkim=pass for evil.example, which is not aligned with fnb.co.za" };
const parsed = (over = {}) => ({
  ok: true, amountCents: 125050, reference: "INV 1042", payer: "T MOKOENA",
  bankTs: 1792241940000, bankRef: "FNB20261017ABC9876", paymentType: "Immediate",
  accountMask: "XXXXXXX5678", destBankName: "FNB", beneficiaryName: "MARATHON", ...over,
});

// The fixture is a payment of 17 Oct 2026 — before the default cutoff (fix 8,
// 2026-10-20) — so the chain runs with the cutoff Junid would have had then;
// the stale case below runs it against the default.
const CUTOFF_THEN = parsePaymentDateCutoff("2026-10-01");

/** The confirmer's own decision chain for one parsed FNB payment. */
function decide({ auth = passAuth, p = parsed(), accounts = [SHOP_ACCOUNT], holder = "pool-1", reader = "fnb", cutoff = CUTOFF_THEN } = {}) {
  const account = p.ok ? destinationVerdict({ accountMask: p.accountMask, destBankName: p.destBankName, allowedAccounts: accounts, configured: accounts.length > 0 }) : null;
  const timing = p.ok ? immediacyVerdict({ parsed: p, reader, receivedAt: message.receivedAt }) : null;
  const dated = p.ok ? paymentDateVerdict({ parsed: p, cutoff }) : null;
  const record = eftPoolRecord({ message, verdict: auth, parsed: p, account, timing, dated, reader, rawText: "Amount R1,250.50 from 62834519234", at: 1792242005000 });
  return applyFingerprintHold(record, { fingerprint: record.bankRef ? `${reader}~${record.bankRef}` : null, holder, poolKey: "pool-1" });
}

describe("APPROVED — a payment that passed every check", () => {
  const record = decide();
  const mail = verdictMail(record, { poolKey: "pool-1" });

  it("is the confirmer's spendable record, and the email says APPROVED", () => {
    expect(record).toMatchObject({ outcome: "recorded", status: "unmatched" });
    expect(eftVerdict(record)).toBe("APPROVED");
    expect(mail.verdict).toBe("APPROVED");
    expect(mail.subject).toBe(`${EFT_VERDICT_SUBJECT_PREFIX} APPROVED — R1,250.50 · FNB`);
  });

  it("leads with the verdict and \"all checks passed\" on the first line", () => {
    const first = mail.text.split("\n")[0];
    expect(first.startsWith("APPROVED — ")).toBe(true);
    expect(first).toMatch(/all checks passed/i);
    expect(first).toMatch(/dated by the bank on or after the cutoff/);
  });

  it("carries the details, masked — never a full account or transaction number", () => {
    expect(mail.text).toContain("Bank: FNB");
    expect(mail.text).toContain("Amount: R1,250.50");
    expect(mail.text).toContain("Reference: INV 1042");
    expect(mail.text).toContain("Paid into: XXXXXXX5678 (FNB)");
    expect(mail.text).toContain("Bank transaction id: ••••••••9876");
    expect(mail.text).toContain("Notification arrived: 2026-10-17 15:00:00 SAST");
    expect(mail.text).toContain("Pool record: pool-1");
    expect(mail.text).not.toContain(SHOP_ACCOUNT);
    expect(mail.text).not.toContain("FNB20261017ABC9876");
    expect(mail.text).not.toContain("62834519234"); // the raw text never travels
  });
});

describe("REJECTED — every reason the confirmer can refuse names its check", () => {
  const cases = [
    {
      name: "wrong destination account",
      record: decide({ p: parsed({ accountMask: "XXXXXXX1111" }) }),
      outcome: "refused-account", check: "Wrong destination account", says: /account ending 1111/,
    },
    {
      name: "not an immediate / real-time payment (the bank prints a normal-clearing payment)",
      record: decide({ reader: "absa", p: parsed({ immediate: false, paymentType: "Normal" }) }),
      outcome: "refused-not-immediate", check: "Not an immediate (real-time) payment", says: /Not an immediate payment/,
    },
    {
      name: "not an immediate / real-time payment (dated beyond the next business day)",
      record: decide({ p: parsed({ bankTs: message.receivedAt + 10 * 24 * 3600 * 1000 }) }),
      outcome: "refused-not-immediate", check: "Not an immediate (real-time) payment", says: /beyond the next business day, not treated as settled/,
    },
    {
      name: "payment dated before the cutoff (a 17 Oct payment against the default 2026-10-20 cutoff)",
      record: decide({ cutoff: parsePaymentDateCutoff(undefined) }),
      outcome: "refused-stale-date", check: "Payment dated before the cutoff", says: /the bank dates this payment 2026-10-17, and only payments dated 2026-10-20 or later/,
    },
    {
      name: "signature / DKIM failed",
      record: decide({ auth: failAuth }),
      outcome: "refused-auth", check: "Signature check failed (DKIM)", says: /Failed authentication/,
    },
    {
      name: "duplicate — bank transaction id already seen",
      record: decide({ holder: "pool-0" }),
      outcome: "held-duplicate", check: "Duplicate — bank transaction id already seen", says: /same bank transaction id/,
    },
    {
      name: "no bank transaction id",
      record: decide({ p: parsed({ bankRef: null }) }),
      outcome: "held-no-bankref", check: "No bank transaction id", says: /no bank transaction id/i,
    },
    {
      name: "unknown / unverified bank sender",
      record: unknownBankRecord({ message: { ...message, from: "pay@paymebank.example" }, fromDomain: "paymebank.example", rawText: "Payment of R500", at: 1 }),
      outcome: "unknown-bank", check: "Unknown bank sender", says: /paymebank\.example.*NOT one of the banks/,
    },
    {
      name: "unparseable",
      record: decide({ p: { ok: false, reason: 'The Amount line reads "R one thousand" — refused rather than guessed.' } }),
      outcome: "refused-parse", check: "Unreadable notification", says: /Amount line/,
    },
    {
      name: "unparseable — no reader for this bank's format",
      record: decide({ p: { ok: false, reason: noReaderReason("tymebank.co.za") } }),
      outcome: "refused-parse", check: "Unreadable notification", says: /No payment-notification reader exists for tymebank\.co\.za/,
    },
  ];

  for (const c of cases) {
    it(`${c.name}: REJECTED, naming "${c.check}" in the subject and the first line`, () => {
      expect(c.record.outcome).toBe(c.outcome);
      const mail = verdictMail(c.record, { poolKey: "k" });
      expect(mail.verdict).toBe("REJECTED");
      expect(failedCheck(c.record)).toBe(c.check);
      expect(mail.subject.startsWith(`${EFT_VERDICT_SUBJECT_PREFIX} REJECTED — ${c.check}`)).toBe(true);
      const first = mail.text.split("\n")[0];
      expect(first.startsWith(`REJECTED — ${c.check}: `)).toBe(true);
      expect(first).toMatch(c.says);
      expect(mail.text).not.toContain(SHOP_ACCOUNT);
      expect(mail.text).not.toContain("62834519234");
    });
  }

  it("a held payment is never APPROVED, even though it carries an amount", () => {
    expect(eftVerdict(decide({ holder: "pool-0" }))).toBe("REJECTED");
  });

  it("an outcome nobody has named yet is still REJECTED, with the raw outcome on show", () => {
    expect(eftVerdict({ outcome: "something-new" })).toBe("REJECTED");
    expect(failedCheck({ outcome: "something-new" })).toMatch(/something-new/);
    expect(eftVerdict(null)).toBe("REJECTED");
    // "recorded" alone is not enough: only an unmatched (spendable) record, or one spent after it was approved, is approved.
    expect(eftVerdict({ outcome: "recorded", status: "used" })).toBe("APPROVED");
    expect(eftVerdict({ outcome: "recorded", status: "held" })).toBe("REJECTED");
    expect(eftVerdict({ outcome: "recorded" })).toBe("REJECTED");
  });

  it("account digits in a reason are struck out before they reach the inbox", () => {
    const r = decidingReason({ outcome: "refused-parse", reason: "Read 62834519234 where the amount should be" });
    expect(r).not.toContain("62834519234");
    expect(r).toContain("⋯234");
  });

  it("a reference typed as an account number keeps only its last four; a phone reference stays matchable", () => {
    const mail = verdictMail(decide({ p: parsed({ reference: "62834519234" }) }));
    expect(mail.text).not.toContain("62834519234");
    expect(mail.text).toContain("Reference: ••9234");
    expect(verdictMail(decide({ p: parsed({ reference: "082 555 1234" }) })).text).toContain("Reference: ••1234");
    expect(verdictMail(decide({ p: parsed({ reference: "INV 1042" }) })).text).toContain("Reference: INV 1042");
  });

  it("an unknown-bank email says the signature was not checked, rather than printing the raw state", () => {
    const r = unknownBankRecord({ message, fromDomain: "paymebank.example", rawText: "x", at: 1 });
    expect(verdictMail(r).text).toContain("Signature (DKIM): not checked (a bank this pool is not set up for)");
  });

  it("a subject or body carrying newlines stays one header line", () => {
    const mail = verdictMail({ outcome: "refused-parse", reason: "line one\r\nBcc: x@y.z", amountCents: 100 });
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.text.split("\n")[0]).not.toMatch(/\r/);
  });
});

describe("every verdict, always (Junid's standing rule, 7 Dec 2026)", () => {
  it("no setting turns them off: unset, all, off, rejected or a typo all mean ALL; anything but all is reported as ignored", () => {
    expect(parseVerdictMode(undefined)).toEqual({ mode: "all", warning: null });
    expect(parseVerdictMode("")).toEqual({ mode: "all", warning: null });
    expect(parseVerdictMode("ALL")).toEqual({ mode: "all", warning: null });
    for (const v of ["off", "none", "0", "rejected", "rejected-only", "rejectd"]) {
      const m = parseVerdictMode(v);
      expect(m.mode).toBe("all");
      expect(m.warning).toMatch(/EFT_VERDICT_EMAILS .* ignored: every EFT verdict is emailed/);
    }
  });
  it("both verdicts are sent whatever mode a caller passes", () => {
    for (const mode of ["all", "off", "rejected", undefined]) {
      expect(shouldSendVerdict("APPROVED", mode)).toBe(true);
      expect(shouldSendVerdict("REJECTED", mode)).toBe(true);
    }
  });
});

describe("sending a tick's verdicts", () => {
  const FROM = "marathon6631@gmail.com";
  const stranger = (n) => ({
    record: unknownBankRecord({ message: { ...message, from: `pay@bank${n}.example` }, fromDomain: `bank${n}.example`, rawText: "Payment received", at: 1 }),
    poolKey: `u${n}`,
  });

  it("one email per payment: no cap, no roll-up, even for a burst of unknown banks", async () => {
    const sent = [];
    const marked = [];
    const queue = [1, 2, 3, 4, 5, 6].map(stranger).concat([{ record: decide(), poolKey: "p" }]);
    const out = await drainVerdictEmails({ queue, mode: "all", from: FROM, send: async (m) => { sent.push(m); }, onSent: async (x) => { marked.push(x.poolKey); } });
    expect(sent).toHaveLength(7);
    expect(out.rolledUp).toBe(0);
    expect(sent.every((m) => m.to === EFT_VERDICT_TO && m.subject.startsWith(EFT_VERDICT_SUBJECT_PREFIX))).toBe(true);
    expect(marked).toEqual(["u1", "u2", "u3", "u4", "u5", "u6", "p"]);
  });

  it("a failed send never stops the others and is never marked, so the ledger sends it again", async () => {
    let tries = 0;
    const marked = [];
    const out = await drainVerdictEmails({
      queue: [{ record: decide(), poolKey: "a" }, { record: decide({ auth: failAuth }), poolKey: "b" }, { record: decide(), poolKey: "c" }],
      mode: "all", from: FROM,
      send: async () => { tries += 1; if (tries === 2) throw new Error("535 bad credentials"); },
      onSent: async (x) => { marked.push(x.poolKey); },
    });
    expect(tries).toBe(3);
    expect(out).toMatchObject({ unsent: 1, failed: ["b"], error: "535 bad credentials" });
    expect(marked).toEqual(["a", "c"]);
  });

  it("a mark that fails to write never throws (the ledger checks again)", async () => {
    const out = await drainVerdictEmails({ queue: [{ record: decide(), poolKey: "a" }], from: FROM, send: async () => {}, onSent: async () => { throw new Error("db down"); } });
    expect(out.sent).toHaveLength(1);
  });

  it("the outbox: one entry per payment, hand entries never, removed only once sent", () => {
    let o = outboxAdd([], { poolKey: "a", record: { outcome: "recorded" }, at: 1 });
    o = outboxAdd(o, { poolKey: "a", record: { outcome: "recorded" }, at: 2 });
    o = outboxAdd(o, { poolKey: "b", record: { outcome: "held-duplicate" }, at: 3 });
    expect(o.map((x) => x.poolKey)).toEqual(["a", "b"]);
    expect(outboxRemove(o, ["a"]).map((x) => x.poolKey)).toEqual(["b"]);
    expect(confirmerRecord({ outcome: "recorded", reader: "manual" })).toBe(false);
    expect(confirmerRecord({ outcome: "recorded", manualApproved: true })).toBe(false);
    expect(confirmerRecord({ outcome: "unknown-bank" })).toBe(true);
  });

  it("the catch-up: ONE email listing every missed verdict in order, counts in the subject and the body", () => {
    const now = 1_800_000_000_000;
    const m = catchupMail([["x", { outcome: "recorded", status: "unmatched", at: now - 1000, amountCents: 75000, reader: "capitec" }], ["y", { outcome: "held-duplicate", status: "held", at: now - 5000, amountCents: 12000, reader: "fnb" }]], { since: now - 86400e3, until: now });
    expect(m.subject).toMatch(/^\[EFT confirmer\] CATCH-UP — 2 verdict email\(s\) you missed since/);
    expect(m.text).toContain("1 APPROVED, 1 REJECTED");
    expect(m.text.indexOf("REJECTED — Duplicate")).toBeLessThan(m.text.indexOf("APPROVED — R750.00"));
  });
});

describe("formatting", () => {
  it("rands, SAST and masking", () => {
    expect(formatRands(123456789)).toBe("R1,234,567.89");
    expect(formatRands(5)).toBe("R0.05");
    expect(formatRands(null)).toBeNull();
    expect(formatSast(Date.UTC(2026, 9, 17, 22, 30, 0))).toBe("2026-10-18 00:30:00 SAST");
    expect(maskIdentifier("ABC")).toBe("•••");
    expect(maskIdentifier("1234567890123456")).toBe("••••••••3456");
    expect(maskIdentifier(null)).toBeNull();
  });
});

// The poller's wiring, read from source like the fingerprint-ordering test in
// eftCore.test.mjs: the email follows the write and only a WRITTEN record is
// emailed, at all three places the confirmer writes a pool record.
describe("the poller emails only after a pool record is written", () => {
  const src = readFileSync(resolve(HERE, "email-poller.mjs"), "utf8");
  it("the batch path: after the pool writes and the \\Seen flag, only for written records", () => {
    const write = src.indexOf("if (decision?.write) { written.push(record); writtenKeys.push(poolKey); }");
    const mail = src.indexOf("emailVerdict(written[i], writtenKeys[i])");
    expect(write).toBeGreaterThan(-1);
    expect(mail).toBeGreaterThan(src.indexOf('messageFlagsAdd(range, ["\\\\Seen"], { uid: true }).catch((err) =>', write));
  });
  it("the forgery-with-attachments path and the unknown-bank path: only when the create-only write landed", () => {
    expect(src).toMatch(/if \(d\?\.write\) \{\n\s+console\.log\([^\n]+\n\s+emailVerdict\(forgery, key\);/);
    expect(src).toMatch(/if \(!decision\?\.write\) return;[^\n]*\n\s+unknownBankThisRun \+= 1;\n[^\n]+\n\s+emailVerdict\(record, key\);/);
  });
  it("the queue is sent only after the mailbox session is closed", () => {
    expect(src).toMatch(/try \{ await client\.logout\(\); \} catch[^\n]*\n[^\n]*\n\s+await sendVerdicts\(\);/);
    expect(src).toMatch(/function emailVerdict\(record, poolKey\) \{\n\s+if \(verdictSend\) verdictQueue\.push\(\{ record, poolKey \}\);\n/);
    // The outbox keeps it on disk until sent (Junid, 7 Dec 2026), never throwing into the write path.
    expect(src).toMatch(/try \{\n\s+if \(!cfgDryRun && confirmerRecord\(record\)\) saveOutbox\(outboxAdd\(loadOutbox\(\), \{ poolKey, record, at: Date\.now\(\) \}\)\);\n\s+\} catch/);
  });
  it("a dry run sets up no sender", () => {
    expect(src).toMatch(/if \(!cfg\.dryRun\) \{\n\s+const transport = nodemailer\.createTransport[\s\S]{0,400}verdictSend = /);
  });
});

describe("the outbox in the poller (Junid, 7 Dec 2026)", () => {
  const src = readFileSync(resolve(HERE, "email-poller.mjs"), "utf8");
  it("an unreadable outbox is kept aside and said, never overwritten blind", () => {
    expect(src).toMatch(/renameSync\(OUTBOX_PATH, aside\)/);
    expect(src).toMatch(/EFT verdict outbox unreadable/);
  });
  it("written atomically, owner only; sent ones removed only after the send", () => {
    expect(src).toMatch(/writeFileSync\(tmp, JSON\.stringify\(list\), \{ mode: 0o600 \}\);\n\s+renameSync\(tmp, OUTBOX_PATH\);/);
    const send = src.indexOf("await drainVerdictEmails({ queue, mode: verdictMode");
    expect(src.indexOf("saveOutbox(outboxRemove(loadOutbox(), out.sent.map((m) => m.poolKey)))")).toBeGreaterThan(send);
  });
});

describe("the catch-up never shows a bank transaction id", () => {
  it("a reference carrying the bank's id is masked", () => {
    const m = catchupMail([["x", { outcome: "recorded", status: "used", at: 1_800_000_000_000, amountCents: 1000, reader: "fnb", bankRef: "5TG59DVQ", reference: "PAY 5TG59DVQ" }]], { since: 1, until: 1_800_000_000_001 });
    expect(m.text).not.toContain("5TG59DVQ");
  });
});
