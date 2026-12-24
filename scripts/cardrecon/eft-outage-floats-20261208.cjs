// ─── S47-EFTFLOAT — EFT hand floats during the 8–9 Dec 2026 outages ─────────
// Junid, 10 Dec 2026 (authenticated [TO-BRAIN] email). The decisions are pure
// in eftOutageFloatsCore.cjs (tested in eftOutageFloats.test.mjs); this file
// only reads and writes.
//
//   node scripts/cardrecon/eft-outage-floats-20261208.cjs inventory --out=DIR
//   node scripts/cardrecon/eft-outage-floats-20261208.cjs plan      --out=DIR
//   node scripts/cardrecon/eft-outage-floats-20261208.cjs apply     --out=DIR
//   node scripts/cardrecon/eft-outage-floats-20261208.cjs verify    --out=DIR
//
// DIR must be OUTSIDE this public repo (customer names and amounts).
// Needs GOOGLE_APPLICATION_CREDENTIALS (the poller's service account) and,
// for the forwarded proofs, the poller's own .env (EFT_ENV=path, default
// ~/marathon-eftverdict-live/.env) for the mailbox and EFT_ALLOWED_ACCOUNTS.
//
// READS — never a whole node: /eft_manual_entries by key range (keys start
// with the entry's moment), /eft_pool by its "at" index (window − 7 days),
// /pos/sales by its "createdAt" index, single fingerprint claims by path,
// and the mailbox read-only (forwarded proofs from Gmail addresses, which no
// bank reader ran on).
//
// WRITES (apply only), all through the paths that already exist:
//   mark-used    the owner's mark-as-used transaction (poolTransactionStep +
//                markUsedOutsidePosDecision), reason naming the float, plus
//                the float link; then the create-only fingerprint claim —
//                exactly eftPoolSettle's markUsed branch
//   claim-spent  a HELD proof: its fingerprint claim gets spentBy = the
//                float's pool key (never replaces a spender, never moves the
//                holder) — it can then never settle, even if released
//   ingest-used  a forwarded proof the pool never had: filed exactly as
//                eftPoolManualApprove files an approved PDF — claim (holder +
//                spender), log row, used record — with the float's reason
//   Nothing is deleted, reversed or sent. Double spends are reported only.
//   The rollback file (every path's value BEFORE) is written before the first
//   write; each path's value AFTER is added as it lands.
//
// Server time: .info/serverTimeOffset (serverNowMs), never this machine's.
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const admin = require("../../functions/node_modules/firebase-admin");
const core = require("./eftOutageFloatsCore.cjs");
const { poolTransactionStep, markUsedOutsidePosDecision } = require("../../functions/lib/eft-settle.cjs");
const { EFT_FINGERPRINT_PATH, fingerprintClaimStep, paymentFingerprint } = require("../../functions/lib/eft-fingerprint.cjs");
const { selectReaderByContent } = require("../../functions/lib/eft-banks.cjs");
const { approvalGate } = require("../../functions/lib/eft-proof-gate.cjs");
const { parseAccountPolicies, destinationVerdict } = require("../../functions/lib/eft-destination.cjs");
const { maskAccountValue } = require("../../functions/lib/eft-text.cjs");
const {
  MANUAL_APPROVED_LOG_PATH, approvedKeyOf, proofIdentityOf, manualApprovedRecord, isManualApproved,
  approvedClaimDecision, approvedClaimStep, approvedLogKeyOf, approvedLogRecord,
} = require("../../functions/lib/eft-manual-approved.cjs");
const { pdfToLines } = require("../../functions/cardRecon/pdfText.js");

const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const ACTOR = { uid: "s47-eftfloat", name: "S47-EFTFLOAT for Junid", email: null };
const DAY_MS = 86400000;

const mode = process.argv[2];
const flag = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
const OUT = flag("out");
if (!["inventory", "plan", "apply", "verify"].includes(mode) || !OUT) {
  console.error("usage: eft-outage-floats-20261208.cjs inventory|plan|apply|verify --out=DIR");
  process.exit(2);
}
fs.mkdirSync(OUT, { recursive: true });
const REPO = fs.realpathSync(path.resolve(__dirname, "../.."));
const OUT_REAL = fs.realpathSync(OUT);
if (OUT_REAL === REPO || OUT_REAL.startsWith(REPO + path.sep)) {
  console.error("--out must be outside the repo (it holds customer names).");
  process.exit(2);
}

function readEnv(file) {
  try {
    return Object.fromEntries(fs.readFileSync(file, "utf8").split("\n").filter((l) => /^[A-Z_][A-Z0-9_]*=/.test(l))
      .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")]; }));
  } catch { return {}; }
}
const ENV = readEnv(process.env.EFT_ENV || path.join(os.homedir(), "marathon-eftverdict-live/.env"));

admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DB_URL });
const db = admin.database();
const val = async (p) => (await db.ref(p).once("value")).val();
async function serverNowMs() { return Date.now() + ((await val(".info/serverTimeOffset")) || 0); }

// ─── READS ───────────────────────────────────────────────────────────────────
async function readWindow() {
  const start = core.WINDOW_START_MS;
  const manualRows = (await db.ref("eft_manual_entries").orderByKey().startAt(String(start).padStart(13, "0")).once("value")).val() || {};
  const pool = (await db.ref("eft_pool").orderByChild("at").startAt(start - core.PROOF_DAYS_BEFORE * DAY_MS).once("value")).val() || {};
  // A hand entry's own record is older than the pool window only if it was
  // re-keyed — read any that are missing by path.
  for (const row of Object.values(manualRows)) if (row?.key && !pool[row.key]) pool[row.key] = await val(`eft_pool/${row.key}`);
  const sales = {};
  let cursor = start, lastKey = null;
  for (;;) {
    let q = db.ref("pos/sales").orderByChild("createdAt");
    q = lastKey ? q.startAt(cursor, lastKey) : q.startAt(cursor);
    const page = (await q.limitToFirst(500).once("value")).val() || {};
    const fresh = Object.entries(page).filter(([k]) => k !== lastKey);
    for (const [k, v] of fresh) sales[k] = v;
    if (!fresh.length || Object.keys(page).length < 500) break;
    const last = fresh.sort((a, b) => (a[1].createdAt - b[1].createdAt) || (a[0] < b[0] ? -1 : 1)).pop();
    cursor = last[1].createdAt; lastKey = last[0];
  }
  return { manualRows, pool, sales };
}

/** Proofs a customer forwarded from a Gmail address: recorded by the poller
 *  as unknown-bank, nothing read. Fetched read-only, each PDF read by the
 *  same bank readers the approve-from-proof path uses. */
async function readForwarded(pool) {
  const out = [];
  const fwd = Object.entries(pool).filter(([, r]) => r?.outcome === "unknown-bank" && (r.receivedAt ?? r.at) >= core.WINDOW_START_MS && r.messageId);
  if (!fwd.length) return out;
  if (!ENV.CARD_RECON_IMAP_USER || !ENV.CARD_RECON_IMAP_PASSWORD) {
    for (const [key, r] of fwd) out.push({ poolKey: key, from: r.from, subject: r.subject, error: "mailbox not configured — not read" });
    return out;
  }
  const modules = path.join(os.homedir(), "marathon-store-app/scripts/cardrecon/node_modules");
  const { ImapFlow } = require(path.join(modules, "imapflow"));
  const { simpleParser } = require(path.join(modules, "mailparser"));
  const client = new ImapFlow({
    host: ENV.CARD_RECON_IMAP_HOST || "imap.gmail.com", port: 993, secure: true, logger: false,
    auth: { user: ENV.CARD_RECON_IMAP_USER, pass: ENV.CARD_RECON_IMAP_PASSWORD.replace(/\s+/g, "") },
  });
  await client.connect();
  const lock = await client.getMailboxLock("[Gmail]/All Mail", { readOnly: true });
  try {
    for (const [key, r] of fwd) {
      const item = { poolKey: key, from: r.from, subject: r.subject ?? null, receivedAt: r.receivedAt ?? r.at, docs: [] };
      try {
        const uids = await client.search({ header: { "message-id": r.messageId } }, { uid: true });
        if (!uids.length) { item.error = "not found in the mailbox"; out.push(item); continue; }
        const msg = await client.fetchOne(String(uids[0]), { source: true }, { uid: true });
        const parsed = await simpleParser(msg.source);
        item.bodyText = String(parsed.text ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
        for (const [i, a] of (parsed.attachments ?? []).entries()) {
          const doc = { index: i, filename: a.filename ?? null, contentType: a.contentType };
          if (a.contentType === "application/pdf") {
            const extracted = await pdfToLines(a.content, { grouping: "bucket" });
            const lines = extracted.ok ? extracted.lines : [];
            const reader = extracted.ok ? selectReaderByContent(lines) : null;
            const parse = reader ? reader.parse(lines) : null;
            const gate = approvalGate({ lines, reader, parse });
            doc.readerId = reader?.id ?? null;
            doc.gateOk = gate.ok;
            doc.gateCode = gate.ok ? null : gate.code;
            if (parse?.ok !== false && parse) {
              doc.parse = { amountCents: parse.amountCents ?? null, reference: parse.reference ?? null, payer: parse.payer ?? null,
                bankRef: parse.bankRef ?? null, bankTs: parse.bankTs ?? null, accountTail: String(parse.accountMask ?? "").slice(-4) || null, beneficiaryName: parse.beneficiaryName ?? null };
            }
            doc.sha256 = createHash("sha256").update(a.content).digest("hex");
            const file = path.join(OUT, "proofs", `${key.slice(0, 12)}-${i}.pdf`);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, a.content);
            doc.file = file;
          }
          item.docs.push(doc);
        }
      } catch (e) { item.error = e?.message ?? String(e); }
      out.push(item);
    }
  } finally { lock.release(); await client.logout(); }
  return out;
}

// ─── THE PICTURE ─────────────────────────────────────────────────────────────
async function build() {
  const { manualRows, pool, sales } = await readWindow();
  const forwarded = await readForwarded(pool);
  const floats = core.floatsOf({ manualRows, pool, sales });
  const proofs = Object.entries(pool).filter(([, r]) => core.isProofRecord(r)).map(([k, r]) => [k, r, r.fingerprint ?? paymentFingerprint(r)]);
  const groups = core.paymentGroupsOf(proofs);
  let matches = core.matchFloats(floats, groups);
  // A float no pool proof fits may still have a FORWARDED proof (a second
  // document of the same money would otherwise make every match ambiguous,
  // so these are tried only for floats left without one).
  const fwdProofs = [];
  for (const f of forwarded) for (const d of f.docs ?? []) {
    if (!d.gateOk || !d.parse) continue;
    fwdProofs.push([`fwd:${f.poolKey}:${d.index}`, {
      reader: d.readerId, outcome: "recorded", status: "not-ingested", notIngested: true, amountCents: d.parse.amountCents,
      reference: d.parse.reference, payer: d.parse.payer, bankRef: d.parse.bankRef, bankTs: d.parse.bankTs, receivedAt: f.receivedAt, at: f.receivedAt,
      forwarded: { poolKey: f.poolKey, index: d.index, file: d.file, from: f.from, sha256: d.sha256 },
    }, null]);
  }
  const fwdGroups = core.paymentGroupsOf(fwdProofs);
  const left = matches.filter((m) => m.verdict === "none").map((m) => m.float);
  const second = new Map(core.matchFloats(left, fwdGroups).filter((m) => m.verdict !== "none").map((m) => [m.float.id, m]));
  matches = matches.map((m) => second.get(m.float.id) ?? m);

  const plan = [];
  for (const m of matches) {
    for (const g of m.groups) {
      const rec = g.primary.record;
      let a;
      if (rec.notIngested) a = { action: "ingest-used", key: g.primary.key };
      else {
        const claim = g.fingerprint ? await val(`${EFT_FINGERPRINT_PATH}/${g.fingerprint}`) : null;
        a = core.actionFor(m, g, claim);
        a.claimBefore = claim;
      }
      plan.push({ floatId: m.float.id, verdict: m.verdict, why: m.why, reason: core.blockReasonOf(m), fingerprint: g.fingerprint, copies: g.copies.map((c) => c.key), ...a, m, g });
    }
  }
  // (c) every proof received in the window
  const received = Object.entries(pool)
    .filter(([, r]) => r && r.reader !== "manual" && !r.manualEntry && (r.receivedAt ?? r.at) >= core.WINDOW_START_MS)
    .sort((a, b) => (a[1].receivedAt ?? a[1].at) - (b[1].receivedAt ?? b[1].at));
  return { manualRows, pool, sales, forwarded, floats, matches, plan, received, groups };
}

const initials = (name) => String(name ?? "").replace(/^\*/, "").split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase()).join("") || "—";

function inventoryText(b) {
  const L = [];
  const { sast, rand } = core;
  const mf = b.floats.filter((f) => f.kind === "manual");
  const verdictOf = new Map(b.matches.map((m) => [m.float.id, m]));
  const consumed = (f) => f.saleId ? `${f.receiptNumber ?? "?"} (${f.saleId}) ${f.storeId}/${f.tillId}${f.appliedCents != null && f.appliedCents !== f.amountCents ? `, applied ${rand(f.appliedCents)}` : ""}${f.remainder ? `, remainder ${rand(f.remainder.cents)} ${f.remainder.disposition} ${f.remainder.status}` : ""}` : (f.poolStatus === "unmatched" ? "UNUSED (still spendable at a till)" : `not consumed (${f.poolStatus})`);
  L.push(`S47-EFTFLOAT inventory — 8 Dec 00:00 SAST to ${sast(Date.now())}. Generated ${new Date().toISOString()}.`);
  for (const who of ["JUNID", "JAFER", "OTHER"]) {
    const list = mf.filter((f) => f.enteredBy === who);
    L.push("", `(a) ${who}: ${list.length} hand entr${list.length === 1 ? "y" : "ies"}`);
    for (const f of list) {
      const m = verdictOf.get(f.id);
      L.push(`  ${sast(f.at)}  ${f.storeId ?? "—"}  ${rand(f.amountCents)}  ref "${f.reference}"  customer ${f.customerName ?? "—"}  → ${consumed(f)}  [entry ${f.id.slice(0, 8)}; proof: ${m?.verdict ?? "?"}]`);
    }
  }
  const tf = b.floats.filter((f) => f.kind === "sale");
  L.push("", `(b) Till EFT sales that consumed no pool payment: ${tf.length}`);
  for (const f of tf) L.push(`  ${sast(f.at)}  ${f.storeId}/${f.tillId}  sale ${f.saleId} ${f.receiptNumber ?? ""}  ${rand(f.amountCents)}  ref "${f.reference ?? "—"}"  by ${f.cashierName ?? "—"}  ${f.reason ? `reason: ${f.reason}` : ""}`);
  if (!tf.length) L.push("  none — every EFT leg in the window carries a pool key (all four stores are enforced).");
  L.push("", `(c) Proofs received in the window: ${b.received.length} pool records`);
  for (const [k, r] of b.received) {
    const u = r.used ?? {};
    const state = r.status === "used" ? (u.outsidePos ? `USED outside the POS (${String(u.outsidePos.reason ?? "").slice(0, 60)})` : `USED ${u.sale?.receiptNumber ?? "?"}`)
      : r.status === "unmatched" ? "in pool, UNUSED" : r.outcome?.startsWith("held-") ? `in pool, HELD (${r.linkedHold ?? r.outcome})` : `not a payment (${r.outcome})`;
    L.push(`  ${sast(r.receivedAt ?? r.at)}  ${r.reader ?? "—"}  ${initials(r.payer)}  ref "${r.reference ?? "—"}"  ${Number.isInteger(r.amountCents) ? rand(r.amountCents) : "—"}  txn ${r.bankRef ?? "—"}  ${state}  [${k.slice(0, 8)}]${r.outcome === "unknown-bank" || r.outcome?.startsWith("refused") ? `  from ${r.from ?? "?"} "${String(r.subject ?? "").slice(0, 50)}"` : ""}`);
  }
  L.push("", `Forwarded from Gmail (no bank reader ran; read here, read-only): ${b.forwarded.length}`);
  for (const f of b.forwarded) {
    for (const d of f.docs ?? []) L.push(`  ${sast(f.receivedAt)}  from ${f.from}  ${d.readerId ?? d.contentType}  ${d.parse ? `${initials(d.parse.payer)} ref "${d.parse.reference}" ${rand(d.parse.amountCents)} txn ${d.parse.bankRef} paid ${sast(d.parse.bankTs)}` : `not readable (${d.gateCode ?? d.contentType})`}  — not in eft_pool as a payment`);
    if (f.error) L.push(`  ${sast(f.receivedAt)}  from ${f.from}  ${f.error}`);
  }
  L.push("", "MATCHES (reference + exact amount)");
  for (const m of b.matches) {
    const f = m.float;
    const acts = b.plan.filter((p) => p.floatId === f.id).map((p) => `${p.key.slice(0, 12)}: ${p.action}${p.detail ? ` — ${p.detail}` : ""}`);
    L.push(`  ${sast(f.at)} ${f.kind === "manual" ? core.entererName(f.enteredBy) : "till"} "${f.reference}" ${rand(f.amountCents)} → ${m.verdict.toUpperCase()} (${m.why})${acts.length ? `\n      ${acts.join("\n      ")}` : ""}`);
    for (const g of m.usedEarlier ?? []) {
      const r = g.primary.record, u = r.used ?? {};
      L.push(`      CHECK (report only): proof ${g.primary.key.slice(0, 12)} same reference and amount was USED BEFORE this float was typed — ${u.sale?.receiptNumber ?? "outside the POS"} ${u.storeId ?? ""}/${u.tillId ?? ""} ${sast(u.at)}. A repeat customer, or a double spend.`);
    }
  }
  return L.join("\n");
}

const strip = (b) => ({
  floats: b.floats, forwarded: b.forwarded,
  matches: b.matches.map((m) => ({ float: m.float.id, verdict: m.verdict, why: m.why, proofs: m.groups.map((g) => g.copies.map((c) => c.key)) })),
  plan: b.plan.map(({ m, g, ...p }) => p),
});

// ─── WRITES ──────────────────────────────────────────────────────────────────
async function ingestForwarded(p, at, { dry = false } = {}) {
  const fw = p.g.primary.record.forwarded;
  const pdf = fs.readFileSync(fw.file);
  if (createHash("sha256").update(pdf).digest("hex") !== fw.sha256) throw new Error("the saved PDF changed since it was read");
  const extracted = await pdfToLines(pdf, { grouping: "bucket" });
  const lines = extracted.ok ? extracted.lines : [];
  const reader = selectReaderByContent(lines);
  const parse = reader ? reader.parse(lines) : null;
  const gate = approvalGate({ lines, reader, parse });
  if (!gate.ok) throw new Error(`proof gate: ${gate.code}`);
  const identity = proofIdentityOf(parse, reader.id);
  if (!identity.ok) throw new Error(`identity: ${identity.code}`);
  const configured = String(ENV.EFT_ALLOWED_ACCOUNTS ?? "").trim();
  const account = destinationVerdict({ accountMask: parse.accountMask, destBankName: parse.destBankName, destBranchCode: parse.destBranchCode ?? null, allowedAccounts: parseAccountPolicies(configured), configured: !!configured });
  if (!account.ok) throw new Error(`destination: ${account.reason}`);
  const destination = { accountMask: maskAccountValue(parse.accountMask), beneficiaryName: parse.beneficiaryName ?? null, destBankName: parse.destBankName ?? null, accountTail: account.tail };
  const key = approvedKeyOf(identity.fingerprint);
  const claimPath = `${EFT_FINGERPRINT_PATH}/${identity.fingerprint}`;
  const before = { [`eft_pool/${key}`]: await val(`eft_pool/${key}`), [claimPath]: await val(claimPath) };
  if (before[`eft_pool/${key}`]) {
    if (isManualApproved(before[`eft_pool/${key}`])) return { key, already: true, before, after: before };
    throw new Error(`key ${key} taken by another record`);
  }
  const claim = before[claimPath];
  const holderRecord = claim && typeof claim.poolKey === "string" && claim.poolKey !== key ? await val(`eft_pool/${claim.poolKey}`) : null;
  const decision = approvedClaimDecision({ approvedKey: key, claim, holderRecord, now: at });
  if (decision.action === "refuse") throw new Error(`claim: ${decision.code} ${decision.message}`);
  const logPath = `${MANUAL_APPROVED_LOG_PATH}/${approvedLogKeyOf(at, key)}`;
  before[logPath] = await val(logPath);
  if (dry) return { key, before, dry: true, claimDecision: decision.action, reader: reader.id, identity: identity.bankRef ?? identity.syntheticRef, accountTail: account.tail };
  const entryId = `S47-${fw.sha256.slice(0, 20)}`;
  const built = manualApprovedRecord({ key, readerId: reader.id, parse, lines, identity, destination, actor: ACTOR, at, note: p.reason, filename: path.basename(fw.file), entryId, proof: null });
  if (!built.ok) throw new Error(`record: ${built.code}`);
  const linked = core.withFloatLink({ ok: true, value: built.value }, p.m).value;
  const record = { ...linked, used: { ...linked.used, outsidePos: { ...linked.used.outsidePos, reason: p.reason, forwardedFrom: { poolKey: fw.poolKey, from: fw.from ?? null } } } };
  let claimed = null;
  await db.ref(claimPath).transaction(approvedClaimStep({ approvedKey: key, at, stampOver: decision.holder ?? null }, (d) => { claimed = d; }));
  if (claimed?.spentBy !== key) throw new Error(`claim moved to ${claimed?.holder}`);
  await db.ref(logPath).transaction((cur) => (cur === null ? approvedLogRecord(record, key) : undefined));
  await db.ref(`eft_pool/${key}`).transaction((cur) => (cur === null ? record : undefined));
  const after = {};
  for (const k of Object.keys(before)) after[k] = await val(k);
  return { key, before, after };
}

async function apply(b, stamp) {
  // plan: the values a run WOULD change (no write is made); apply: the
  // rollback file proper, written before the first write.
  const rollbackFile = path.join(OUT, mode === "apply" ? `S47-EFTFLOAT-rollback-${stamp}.json` : `S47-EFTFLOAT-plan-before-${stamp}.json`);
  const todo = b.plan.filter((p) => ["mark-used", "claim-spent", "ingest-used"].includes(p.action));
  // BEFORE, for every path a write can touch — on disk before the first write.
  const entries = [];
  for (const p of todo) {
    const paths = [];
    if (p.action === "mark-used") { paths.push(`eft_pool/${p.key}`); if (p.fingerprint) paths.push(`${EFT_FINGERPRINT_PATH}/${p.fingerprint}`); }
    if (p.action === "claim-spent") paths.push(`${EFT_FINGERPRINT_PATH}/${p.fingerprint}`);
    let before = {};
    for (const q of paths) before[q] = await val(q);
    let check = null;
    if (p.action === "ingest-used") {
      try { const r = await ingestForwarded(p, await serverNowMs(), { dry: true }); before = r.before; check = r; }
      catch (err) { check = { error: err?.message ?? String(err) }; }
      console.log(`  ingest check for ${p.key}: ${JSON.stringify(check)}`);
    }
    entries.push({ check, floatId: p.floatId, action: p.action, proofKey: p.key, reason: p.reason, before, after: null,
      undo: p.action === "mark-used" ? "owner reversal (eftPoolReverse) of the proof, or restore `before`; a fingerprint claim that was absent before may be removed"
        : p.action === "claim-spent" ? "restore the claim to `before` (remove spentBy/outageFloat*)"
        : "remove the approved record, its log row and its claim (all three were absent before)" });
  }
  const save = () => fs.writeFileSync(rollbackFile, JSON.stringify({ worker: "S47-EFTFLOAT", writtenAt: new Date().toISOString(), entries }, null, 1));
  save();
  console.log(`${mode === "apply" ? "rollback file" : "plan (values a run would change; nothing written)"}: ${rollbackFile}`);
  if (mode !== "apply") return { rollbackFile, entries };
  for (const [i, p] of todo.entries()) {
    const e = entries[i];
    try {
      const at = await serverNowMs();
      if (p.action === "mark-used") {
        let decision = null;
        await db.ref(`eft_pool/${p.key}`).transaction(poolTransactionStep(
          (cur) => core.withFloatLink(markUsedOutsidePosDecision(cur, { at, actorUid: ACTOR.uid, actorName: ACTOR.name, reason: p.reason }), p.m),
          (d) => { decision = d; },
        ));
        if (!decision?.ok) throw new Error(`refused: ${decision?.code} ${decision?.message}`);
        const marked = await val(`eft_pool/${p.key}`);
        const fp = paymentFingerprint(marked ?? {});
        if (fp) await db.ref(`${EFT_FINGERPRINT_PATH}/${fp}`).transaction(fingerprintClaimStep(p.key, at));
      } else if (p.action === "claim-spent") {
        const res = await db.ref(`${EFT_FINGERPRINT_PATH}/${p.fingerprint}`).transaction(core.outageClaimStep({ spenderKey: p.spender, proofKey: p.key, at, reason: p.reason }));
        if (!res.committed) throw new Error("claim already carries a spender — left as it was");
      } else if (p.action === "ingest-used") {
        const r = await ingestForwarded(p, at);
        e.before = r.before; e.after = r.after; e.approvedKey = r.key;
      }
      if (!e.after) { e.after = {}; for (const q of Object.keys(e.before)) e.after[q] = await val(q); }
      e.ok = true;
      console.log(`✓ ${p.action} ${p.key.slice(0, 16)} — ${p.reason}`);
    } catch (err) {
      e.ok = false; e.error = err?.message ?? String(err);
      console.log(`✗ ${p.action} ${p.key.slice(0, 16)} — ${e.error}`);
    }
    save();
  }
  return { rollbackFile, entries };
}

// ─── VERIFY ──────────────────────────────────────────────────────────────────
function spendable(rec, claim, key = null) {
  if (!rec) return { spendable: false, why: "no record" };
  if (rec.outcome !== "recorded") {
    if (String(rec.outcome).startsWith("held-")) {
      if (claim && typeof claim.spentBy === "string") return { spendable: false, why: `held; fingerprint spent by ${claim.spentBy.slice(0, 8)} (can never settle, even if released)` };
      // A copy whose claim names ANOTHER record: the settle refuses it
      // (claimHolderCheck "duplicate"), and a held duplicate is never released.
      if (key && claim && typeof claim.poolKey === "string" && claim.poolKey !== key) return { spendable: false, why: `held copy; its fingerprint is held by ${claim.poolKey.slice(0, 8)}, so it can never settle` };
      return { spendable: false, why: "held (would settle only if the owner released it)", weak: true };
    }
    return { spendable: false, why: `not a payment (${rec.outcome})` };
  }
  if (rec.status === "used") return { spendable: false, why: `used${rec.used?.outsidePos ? " outside the POS" : ` by ${rec.used?.sale?.receiptNumber ?? "a sale"}`}` };
  return { spendable: true, why: `status ${rec.status}` };
}

async function verify(b) {
  const L = [];
  let bad = 0, weak = 0;
  for (const p of b.plan) {
    if (p.action === "double-spend" || p.action === "leave") continue;
    let key = p.key;
    if (p.action === "ingest-used" || key.startsWith("fwd:")) {
      const fwd = p.g.primary.record.forwarded;
      // The approved record for a forwarded proof is keyed by its identity.
      const pdf = fs.readFileSync(fwd.file);
      const lines = (await pdfToLines(pdf, { grouping: "bucket" })).lines ?? [];
      const reader = selectReaderByContent(lines);
      const id = reader ? proofIdentityOf(reader.parse(lines), reader.id) : null;
      key = id?.ok ? approvedKeyOf(id.fingerprint) : null;
      const rec = key ? await val(`eft_pool/${key}`) : null;
      const s = rec ? spendable(rec, null) : { spendable: false, why: "NOT INGESTED YET (forwarded only; a later bank notice would be held as the float's twin)", weak: true };
      if (s.weak) weak++;
      L.push(`  ${p.floatId.slice(0, 8)} forwarded proof → ${key ? key.slice(0, 12) : "—"}: ${s.why}`);
      continue;
    }
    const keys = [...new Set([key, ...p.copies])];
    for (const k of keys) {
      const rec = await val(`eft_pool/${k}`);
      const fp = rec?.fingerprint ?? paymentFingerprint(rec ?? {});
      const claim = fp ? await val(`${EFT_FINGERPRINT_PATH}/${fp}`) : null;
      const s = spendable(rec, claim, k);
      if (s.spendable) bad++;
      if (s.weak) weak++;
      L.push(`  ${p.floatId.slice(0, 8)} ${p.verdict} proof ${k.slice(0, 12)}${k === p.key ? "" : " (copy)"}: ${s.spendable ? "SPENDABLE ✗" : "not spendable"} — ${s.why}`);
    }
  }
  return { bad, weak, lines: L };
}

function pollerHealth() {
  const log = path.join(os.homedir(), "marathon-eftverdict-live/logs/card-recon-poll.log");
  try {
    const tail = fs.readFileSync(log, "utf8").trim().split("\n").slice(-400);
    const last = [...tail].reverse().find((l) => /^\d{4}\/\d{2}\/\d{2}, \d{2}:\d{2}:\d{2}/.test(l)) ?? "";
    const m = /^(\d{4})\/(\d{2})\/(\d{2}), (\d{2}):(\d{2}):(\d{2})/.exec(last);
    const at = m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+02:00`) : null;
    const errors = tail.filter((l) => /error|failed|✗/i.test(l) && !/0 FAILED AUTHENTICATION/.test(l)).slice(-3);
    return { lastLine: last.slice(0, 160), ageMin: at ? Math.round((Date.now() - at) / 60000) : null, recentErrors: errors.map((l) => l.slice(0, 200)) };
  } catch (e) { return { error: e.message }; }
}

function threeEntries(b) {
  // 8 Dec 17:24 / 17:25 / 17:26 SAST: one payment typed three times?
  const lo = Date.parse("2026-12-08T15:24:00Z"), hi = Date.parse("2026-12-08T15:27:00Z");
  const three = b.floats.filter((f) => f.kind === "manual" && f.at >= lo && f.at < hi);
  const L = three.map((f) => {
    const m = b.matches.find((x) => x.float.id === f.id);
    const prf = m?.groups.map((g) => `${g.primary.record.reader} txn ${g.primary.record.bankRef} ${g.primary.record.payer ? `payer ${initials(g.primary.record.payer)}` : ""}`).join("; ") || "no proof";
    return `  ${core.sast(f.at)} ${core.entererName(f.enteredBy)} "${f.reference}" ${core.rand(f.amountCents)} ${f.storeId}/${f.tillId} sale ${f.receiptNumber} customer ${f.customerName ?? "—"} — proof: ${prf}`;
  });
  const sameAmount = new Set(three.map((f) => f.amountCents)).size < three.length;
  const sameRef = new Set(three.map((f) => String(f.reference).toUpperCase())).size < three.length;
  const sameSale = new Set(three.map((f) => f.saleId)).size < three.length;
  const verdict = three.length === 3 && !sameAmount && !sameRef && !sameSale
    ? "Three different payments: different references, different amounts, three different sales. Not a duplicate entry."
    : `CHECK: ${three.length} entries; same amount ${sameAmount}, same reference ${sameRef}, same sale ${sameSale}.`;
  return { lines: L, verdict };
}

// ─── MAIN ────────────────────────────────────────────────────────────────────
(async () => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const b = await build();
  const text = inventoryText(b);
  if (mode === "inventory" || mode === "plan") {
    fs.writeFileSync(path.join(OUT, "S47-EFTFLOAT-inventory.txt"), text + "\n");
    fs.writeFileSync(path.join(OUT, "S47-EFTFLOAT-inventory.json"), JSON.stringify(strip(b), null, 1));
    console.log(text);
  }
  if (mode === "plan" || mode === "apply") {
    const todo = b.plan.filter((p) => ["mark-used", "claim-spent", "ingest-used"].includes(p.action));
    console.log(`\n${mode === "plan" ? "PLAN (dry run)" : "APPLY"}: ${todo.length} write(s); ${b.plan.filter((p) => p.action === "double-spend").length} double spend(s) reported only.`);
    for (const p of todo) console.log(`  ${p.action}  ${p.key.slice(0, 16)}  ${p.reason}`);
    for (const p of b.plan.filter((x) => x.action === "held-no-fingerprint")) console.log(`  UNRESOLVED (stays held, owner could release it): ${p.key.slice(0, 16)} — ${p.reason}`);
    const r = await apply(b, stamp);
    fs.writeFileSync(path.join(OUT, `S47-EFTFLOAT-${mode}-${stamp}.json`), JSON.stringify(strip(b), null, 1));
    if (mode === "apply") console.log(`\n${r.entries.filter((e) => e.ok).length}/${r.entries.length} applied. Rollback: ${r.rollbackFile}`);
  }
  if (mode === "verify") {
    const v = await verify(b);
    const h = pollerHealth();
    const t = threeEntries(b);
    const out = [
      `S47-EFTFLOAT verify — ${new Date().toISOString()}`,
      `Matched proofs spendable: ${v.bad}${v.weak ? ` (and ${v.weak} protected only by a hold or the twin rule)` : ""}`,
      ...v.lines,
      "", `Ingestion: last poller line ${h.ageMin ?? "?"} min ago — ${h.lastLine ?? h.error}`,
      ...(h.recentErrors?.length ? ["Recent error-looking lines:", ...h.recentErrors.map((l) => `  ${l}`)] : ["No error lines in the last 400."]),
      "", "8 Dec 17:24 / 17:25 / 17:26 entries:", ...t.lines, `  → ${t.verdict}`,
    ].join("\n");
    fs.writeFileSync(path.join(OUT, `S47-EFTFLOAT-verify-${stamp}.txt`), out + "\n");
    console.log(out);
    process.exitCode = v.bad ? 1 : 0;
  }
  process.exit(process.exitCode ?? 0);
})().catch((e) => { console.error(e); process.exit(1); });
