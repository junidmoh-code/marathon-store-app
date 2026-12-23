#!/usr/bin/env node
// ── Blocked customers' orders: one pass (com.marathon.blockedorders, about once a minute) ──
// Carries out the hits the website-order poller recorded (onlineOrders/blockList.mjs, blockedOrders.mjs),
// and tells Junid if the check itself ever failed. Writes nothing to the database: only Shopify, email
// and its own files in ~/.config/marathon/blocklist.
//
//   node scripts/shopify/blocked-orders.mjs            says what is waiting, does nothing
//   node scripts/shopify/blocked-orders.mjs --commit   the real pass
import { readFileSync, writeFileSync, readdirSync, renameSync, mkdirSync, rmdirSync, statSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { graphql } from "./client.mjs";
import "./env.mjs";
import { STORE, IS_MARATHON } from "./storeConfig.mjs";
import { blockDir, loadList, noteError, HITS_DIR, ERRORS_FILE } from "./onlineOrders/blockList.mjs";
import { processHit, JUNID_TO } from "./onlineOrders/blockedOrders.mjs";

const COMMIT = process.argv.includes("--commit");
const DIR = blockDir();
const hitsDir = join(DIR, HITS_DIR);
const cardrecon = createRequire(new URL("../cardrecon/package.json", import.meta.url));
const user = process.env.CARD_RECON_IMAP_USER;
const pass = process.env.CARD_RECON_IMAP_PASSWORD;

let transport = null;
async function send({ to, subject, body, messageId }) {
  if (!user || !pass) throw new Error("no shop mailbox credential in .env");
  transport ||= cardrecon("nodemailer").createTransport({
    host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  await transport.sendMail({ from: `"Marathon Club" <${user}>`, to, subject, text: body, messageId });
}

/** One IMAP session on the folder with the given special use (\Sent, \All). */
async function inFolder(use, fn) {
  const { ImapFlow } = cardrecon("imapflow");
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user, pass }, logger: false, socketTimeout: 30000 });
  client.on("error", () => {});
  await client.connect();
  try {
    const box = (await client.list()).find((b) => b.specialUse === use);
    if (!box) throw new Error(`no ${use} folder`);
    const lock = await client.getMailboxLock(box.path);
    try { return await fn(client); } finally { lock.release(); }
  } finally { await client.logout().catch(() => {}); }
}
// imapflow returns false, not an error, when the server refuses a search: that is "unknown", never "not sent".
function found(result) {
  if (!Array.isArray(result)) throw new Error("the mailbox search failed");
  return result;
}
const wasSent = (messageId) => inFolder("\\Sent", async (c) => found(await c.search({ header: { "message-id": messageId } })).length > 0);

/** PayFast's answers about this order: from a PayFast domain, our order number in the subject. */
async function replies(rec) {
  const { simpleParser } = cardrecon("mailparser");
  const wanted = new RegExp(`order ${rec.name.replace(/[^#\w-]/g, "")}(?![\\w-])`, "i");
  return inFolder("\\All", async (c) => {
    const uids = found(await c.search({ from: "payfast", since: new Date(rec.mails.refund.sentAt - 86400e3) }));
    const out = [];
    for (const uid of uids) {
      const msg = await c.fetchOne(uid, { source: true }, { uid: false });
      const mail = await simpleParser(msg.source);
      const from = String(mail.from?.value?.[0]?.address || "").toLowerCase();
      // "request received" auto-acknowledgements say nothing about the money.
      if (!/@payfast\.(help|co\.za|io)$/.test(from) || !wanted.test(String(mail.subject || ""))) continue;
      const body = String(mail.text || "");
      if (/\b(we have received your|request (?:has been )?received)\b/i.test(body) && !/\b(processed|refunded)\b/i.test(body)) continue;
      out.push({ id: mail.messageId || String(uid), text: String(mail.text || "").trim() });
    }
    return out;
  });
}

const save = (path) => (rec) => {
  writeFileSync(`${path}.new`, JSON.stringify(rec, null, 1), { mode: 0o600 });
  renameSync(`${path}.new`, path);
};

/** A failure of the check (an unreadable list, a throw) reaches Junid, at most once in six hours. */
async function tellErrors() {
  let listError = null;
  try { loadList(DIR); } catch (e) { listError = e instanceof SyntaxError ? "the list is not valid JSON" : String(e?.message || e); }
  const stamp = join(DIR, "errors-told");
  const told = existsSync(stamp) ? statSync(stamp).mtimeMs : 0;
  const log = join(DIR, ERRORS_FILE);
  const fresh = existsSync(log) && statSync(log).mtimeMs > told;
  if ((!listError && !fresh) || Date.now() - told < 6 * 3600e3) return;
  const lines = existsSync(log) ? [...new Map(readFileSync(log, "utf8").trim().split("\n").map((l) => [l.slice(l.indexOf(" ") + 1), l])).values()].slice(-10).join("\n") : "";
  await send({
    to: JUNID_TO,
    subject: "[S134-BLOCKLIST] the blocked-customer block has a fault",
    body: `Something in the blocked-customer block failed. No other customer is affected. Where the check itself failed, the order went through as normal, a blocked customer's included.\n\n${listError ? `The list cannot be read now: ${listError}\n` : ""}${lines}`,
  });
  writeFileSync(stamp, new Date().toISOString());
}

/** A WhatsApp order Jamie refused before any payment (Jamie's blockedPhone.js): one email for each noted day. */
async function tellRefusals() {
  const d = join(DIR, "refusals");
  if (!existsSync(d)) return;
  for (const f of readdirSync(d).filter((x) => x.endsWith(".json"))) {
    await send({
      to: JUNID_TO,
      subject: "[S134-BLOCKLIST] a blocked customer tried to order on WhatsApp",
      body: `On ${f.replace(".json", "")} a WhatsApp order from a blocked customer was refused (matched on phone). Nothing was reserved and nothing was paid, so there is nothing to cancel or refund.`,
    });
    renameSync(join(d, f), join(d, `${f}.told`));
  }
}

async function main() {
  mkdirSync(hitsDir, { recursive: true, mode: 0o700 });
  const records = [];
  for (const f of readdirSync(hitsDir).filter((x) => x.endsWith(".json"))) {
    const path = join(hitsDir, f);
    try { records.push({ path, rec: JSON.parse(readFileSync(path, "utf8")) }); }
    // One unreadable record must not stop the others, or the emails that report it.
    catch { if (COMMIT) noteError(DIR, `the record ${f} cannot be read; that order needs cancelling and refunding by hand`); }
  }
  if (!COMMIT) {
    for (const { rec } of records) console.log(`${rec.name ?? rec.orderId} ${rec.store} ${rec.done ? "done" : "waiting"}`);
    console.log(`${records.length} hit(s). Dry run: nothing done.`);
    return;
  }
  if (IS_MARATHON) await tellErrors().catch((e) => console.error(`✗ could not email the check failure: ${String(e?.message || e)}`));
  if (IS_MARATHON) await tellRefusals().catch((e) => console.error(`✗ could not email a refused WhatsApp order: ${String(e?.message || e)}`));
  const others = new Set();
  for (const { path, rec } of records) {
    if (rec.done) continue;
    if (rec.store !== STORE.key) { others.add(rec.store); continue; }
    try {
      await processHit(rec, { graphql, send, wasSent, replies, save: save(path), now: Date.now, log: (l) => console.log(l), canRequest: IS_MARATHON });
    } catch (e) {
      console.error(`✗ ${rec.name ?? rec.orderId}: ${String(e?.message || e)}`);
      noteError(DIR, `${rec.name ?? rec.orderId}: the pass over it failed: ${String(e?.message || e)}`);
    }
  }
  // One Shopify store per process (storeConfig.mjs): another store's hit is handled by a child run for that store.
  if (IS_MARATHON) for (const store of others) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--commit"], { env: { ...process.env, SHOPIFY_STORE: store }, stdio: "inherit", timeout: 180000 });
    if (child.status !== 0) noteError(DIR, `the pass for the ${store} store failed`);
  }
}

// A hung connection must not stop the job for good: launchd starts a fresh pass.
setTimeout(() => process.exit(1), 5 * 60e3).unref();

// One pass at a time: a hand run beside the launchd job must not act twice.
mkdirSync(DIR, { recursive: true, mode: 0o700 });
const lock = join(DIR, `lock-${STORE.key}`);
try {
  if (existsSync(lock) && Date.now() - statSync(lock).mtimeMs > 10 * 60e3) rmdirSync(lock);
  if (COMMIT) mkdirSync(lock);
} catch {
  process.exit(0);
}
try { await main(); }
finally { if (COMMIT) rmdirSync(lock); }
process.exit(0);
