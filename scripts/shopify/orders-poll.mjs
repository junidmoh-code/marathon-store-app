#!/usr/bin/env node
// ── Website orders → the app (Mac mini) ─────────────────────────────────────
// One tick of onlineOrders/poll.mjs against the live database and Shopify.
// reconcile-runner.mjs runs this FIRST in every reconciler tick, before
// reconcile.mjs, so the holds it writes are in place before any stock is
// pushed. docs/ONLINE-ORDERS.md is the contract.
//
//   node scripts/shopify/orders-poll.mjs            dry run: reads everything,
//                                                   prints what it WOULD write
//   node scripts/shopify/orders-poll.mjs --commit   the real tick
//   … --no-shopify                                  skip Shopify (keep/backfill only)
//   … --pretend-go-live=<ISO>                       dry run only: route older orders
//
// Credentials: Shopify through scripts/shopify/env.mjs (.env); Firebase Admin
// through Application Default Credentials; the attention email through the
// shop mailbox's SMTP (CARD_RECON_IMAP_USER / CARD_RECON_IMAP_PASSWORD in the
// same .env — the card-recon poller's sender). None is ever printed.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { graphql } from "./client.mjs";
import { readMoneyRecords } from "../lib/order-money.mjs";
import "./env.mjs";
import { serverNowMs } from "./publishNode.mjs";
import { runOrdersPoll } from "./onlineOrders/poll.mjs";
import { recordingDb } from "./onlineOrders/recordingDb.mjs";
import { heldMailSender } from "../lib/quietHeld.mjs";
import { REFUND_PAID } from "../shipping/stopCancelled.mjs";

const COMMIT = process.argv.includes("--commit");
// Dry run only: --pretend-go-live=2026-10-20T00:00:00Z shows how orders from
// before the real go-live WOULD be pulled in and routed. Never with --commit —
// those orders were rung by hand and must never be held or packed again.
const pretendArg = process.argv.find((a) => a.startsWith("--pretend-go-live="));
const pretendGoLiveMs = pretendArg ? Date.parse(pretendArg.split("=")[1]) : null;
if (pretendArg && (COMMIT || !Number.isFinite(pretendGoLiveMs))) {
  console.error("✗ --pretend-go-live takes an ISO date and is for dry runs only");
  process.exit(2);
}
const NO_SHOPIFY = process.argv.includes("--no-shopify");
// Junid's inbox — the address every alarm already goes to (card-recon,
// write-off digest). Fixed here, never read from .env.
const NOTIFY_TO = "junidmoh@gmail.com";
// Junid's WhatsApp (as Jimmy's src/jimmy/junid.js). Messages to him go through
// JIMMY'S OUTBOX — the one WhatsApp session on this mini that is linked and
// delivering (the broadcast gateway on :8080 was found unlinked, QR waiting,
// 25 Oct 2026). Queued exactly as marathon-dm-agent/bin/jimmy-send.mjs does;
// the Jimmy service sends it on its next tick (about two minutes).
const JUNID_WHATSAPP = "27813995333";
const JIMMY_DB = join(homedir(), "marathon-dm-agent", "data", "agent.db");

const fnRequire = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = fnRequire("firebase-admin");
const { resolveAssignment, saDateStringFromMs, isWebsiteStripEnabled } = fnRequire("./displayChecks/lib.cjs");
const { loadNetwork } = fnRequire("./lib/network-load.cjs");
const { loadStoreSettings } = fnRequire("./displayChecks/settings.cjs");

if (!admin.apps.length) {
  admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
}
const liveDb = admin.database();
const db = COMMIT ? liveDb : recordingDb(liveDb, (line) => console.log(`  [dry] ${line}`));

function mailSender() {
  const user = process.env.CARD_RECON_IMAP_USER;
  const pass = process.env.CARD_RECON_IMAP_PASSWORD;
  if (!user || !pass) return null;
  let nodemailer;
  try {
    nodemailer = createRequire(new URL("../cardrecon/package.json", import.meta.url))("nodemailer");
  } catch {
    return null;
  }
  const transport = nodemailer.createTransport({
    host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  return (mail) => transport.sendMail({ from: user, to: NOTIFY_TO, subject: mail.subject, text: mail.text });
}

// "Tell me on WhatsApp" (Junid, 25 Oct 09:52). null when Jimmy's outbox is not
// on this machine — the caller then emails instead.
function whatsappJunid() {
  if (!existsSync(JIMMY_DB)) return null;
  return async (text) => {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(JIMMY_DB);
    try {
      db.exec("PRAGMA busy_timeout = 5000;");
      // Never write into a database that is not Jimmy's (a fresh empty file, a moved one).
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'jimmy_outbox'").get()) throw new Error("Jimmy's outbox table is not there");
      db.prepare("INSERT INTO jimmy_outbox(to_person, kind, sub, text, media, ref, created_at) VALUES (?, 'junid', 'online_request', ?, NULL, 'orders-poll', ?)")
        .run(JUNID_WHATSAPP, String(text), Date.now());
    } finally { db.close(); }
  };
}

// The WhatsApp line is held, not queued in Jamie's outbox (Junid's quiet rule).
// whatsappJunid() above stays for a deliberate switch back.
function whatsappHeld() {
  const hold = heldMailSender({ source: "marathon-store-app:scripts/shopify/onlineOrders/onlinePiece.mjs", channel: "whatsapp" });
  return async (text) => { await hold({ subject: "Website order: a request needs your eye", text: String(text) }); };
}
void whatsappJunid;

// A refund that could not be paid out must still reach Junid: say so loudly
// when this machine has no mail sender for it (Sonnet review, #1016).
if (COMMIT && !mailSender()) console.error("⚠ NO MAIL SENDER (CARD_RECON_IMAP_USER / _PASSWORD or nodemailer missing): a refund that could not be paid out would be HELD, not emailed to Junid — fix .env");

// Refunds actually paid or being paid on orders not delivered yet (Jamie's state is 'shipped' from the booking on), from
// Jamie's refund list. Read only; nothing when it is not on this machine. A request is not here (Junid, 12 Dec 2026).
async function refundCases() {
  if (!existsSync(JIMMY_DB)) return Object.assign([], { partial: true });
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(JIMMY_DB, { readOnly: true });
  try {
    return db.prepare(`SELECT c.order_key orderKey, c.state, c.line_index lineIndex, c.amount_cents amountCents, COALESCE(c.quote_at, c.created_at) askedAt, c.dossier FROM jamie_refund_cases c
      JOIN jimmy_orders o ON o.order_key = c.order_key WHERE c.choice = 'refund' AND o.state <> 'delivered' AND c.state IN (${REFUND_PAID.map(() => "?").join(", ")})`)
      .all(...REFUND_PAID).map(({ dossier, ...c }) => {
        let s = null;
        try { s = JSON.parse(dossier || "{}")?.shopify; } catch { /* not readable: an order-level refund then never counts */ }
        return { ...c, itemsPaidCents: s ? (Number(s.receivedCents) || 0) - (Number(s.shippingCents) || 0) : 0 };
      });
  } finally { db.close(); }
}

// The blocked-customer check (onlineOrders/blockList.mjs). Imported here, inside a try, so that nothing
// wrong with it can ever stop orders coming in: without it every order goes through, and the failure is logged
// and noted for the blocked-orders job to email.
let screenOrder = null;
if (COMMIT) {
  try {
    const { makeScreen } = await import("./onlineOrders/blockList.mjs");
    screenOrder = makeScreen({ store: (await import("./storeConfig.mjs")).STORE.key, log: (line) => console.log(line) });
  } catch (e) {
    console.error(`⚠ blocked-customer check NOT RUNNING, every order goes through: ${String(e?.message || e)}`);
    // Noted where blocked-orders.mjs looks, with no import that could be the broken one.
    try {
      const { appendFileSync } = await import("node:fs");
      appendFileSync(join(process.env.BLOCKLIST_DIR || join(homedir(), ".config", "marathon", "blocklist"), "errors.log"), `${new Date().toISOString()} the check could not be loaded; every order goes through\n`);
    } catch { /* orders still come in */ }
  }
}

const started = Date.now();
try {
  const summary = await runOrdersPoll({
    db,
    screenOrder,
    pretendGoLiveMs,
    graphql: NO_SHOPIFY ? null : graphql,
    nowMs: () => serverNowMs(liveDb),
    // JUNID'S QUIET RULE (26 Nov 2026): only a refund that could not be paid
    // out automatically still emails him (sendRefundFailed — the swap path's
    // "may or may not have gone through" / "do it by hand" money). Every other
    // message this poll used to send him (attention, expensive waybill,
    // escalations, collect-extra, owed-back, the online-piece WhatsApp) is held
    // in ~/marathon-dm-agent/data/quiet-held.jsonl for Fable's daily review.
    send: COMMIT ? heldMailSender({ source: "marathon-store-app:scripts/shopify/orders-poll.mjs", decide: (m) => !/^Waybill R/.test(String(m?.subject || "")) }) : null,
    sendRefundFailed: COMMIT ? mailSender() : null,
    // A cancelled order the courier already has: emailed at once (Junid, 4 Dec 2026).
    sendStop: COMMIT ? mailSender() : null,
    refundCases,
    moneyRecords: readMoneyRecords, // a customer waiting for stock: no pick while money goes back (S179)
    whatsappJunid: COMMIT ? whatsappHeld() : null,
    increment: (n) => admin.database.ServerValue.increment(n),
    resolveAssignment,
    // A shop whose website strip is switched off is never routed to (it could
    // not see or close the entry). The strip is on unless the store's Display
    // Checks are switched OFF explicitly — a not-live store (Pine) keeps its
    // website strip (Junid, 12 Nov 2026). A read that fails counts as ON.
    displayFeedEnabled: async (shop) => {
      try { return isWebsiteStripEnabled(shop, await loadNetwork(liveDb), await loadStoreSettings(liveDb, shop)); }
      catch { return true; }
    },
    saDate: (ms) => saDateStringFromMs(ms),
    log: (line) => console.log(line),
  });
  const s = summary;
  if (s.missingIndex.size) console.log(`⚠ RULES NOT PASTED: /online_orders needs .indexOn [${[...s.missingIndex].join(", ")}] (docs/ONLINE-ORDERS.md)`);
  const busy = s.ingested || s.cancelled || s.flagged || s.entries || s.holds || s.fulfilled || s.fulfilFailed || s.mailed || s.errors.length;
  console.log(
    busy
      ? `orders: ${s.ingested} new · ${s.cancelled} cancelled · ${s.flagged} flagged · ${s.kept} open · ${s.entries} feed entr${s.entries === 1 ? "y" : "ies"} · ${s.holds} hold change(s) · ${s.fulfilled} fulfilled · ${s.fulfilFailed} fulfil failed · ${s.mailed} emailed${s.errors.length ? ` · ${s.errors.length} ERROR(S)` : ""} (${Date.now() - started} ms)${COMMIT ? "" : " — DRY RUN, nothing written"}`
      : `orders: quiet (${s.kept} open)${COMMIT ? "" : " — DRY RUN"}`,
  );
  process.exit(s.errors.length ? 1 : 0);
} catch (e) {
  console.error(`✗ orders poll failed: ${String(e?.message || e)}`);
  process.exit(1);
}
