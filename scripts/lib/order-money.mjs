// ── What Jamie's own records say about an order's money (READ ONLY) ─────────
// Jamie's database on this Mac (~/marathon-dm-agent/data/agent.db) is the only place that knows whether a customer's
// money already went back another way: a PayFast refund asked for by hand, a refund list, an EFT, cash at the till.
// Shopify knows none of that. Two callers (S179, Junid 29 Dec 2026):
//   credit-back.mjs   a line closed by store credit is reopened only when no refund stands beside it
//   orderAgent        an order waiting for stock is picked again only when nobody wants the money back
// Nothing here writes. Not readable → { readable: false }: every caller treats that as "do not go on".
import { homedir } from "node:os";
import path from "node:path";

export const JAMIE_DB = path.join(homedir(), "marathon-dm-agent", "data", "agent.db");
/** jimmy_money_log states in which money went, or may have gone (marathon-dm-agent refunds/moneyLog.js LIVE_STATES). */
export const LIVE_MONEY = new Set(["checking", "executing", "pending", "needs_payfast", "paying", "unknown", "done", "bank_details", "bank_confirm", "queued_api", "eft_details"]);
/** Entries that are a credit, or a credit taken back: not money to the customer's bank. */
const CREDIT_KINDS = new Set(["credit", "credit_reversal", "debit"]);
/** Refund cases that never stand for money: no refund asked, or a later decision replaced it. DECLINED is a wish all the same. */
const NO_MONEY_CASE = new Set(["NONE", "SUPERSEDED", "DECLINED"]);
const NO_WISH_CASE = new Set(["NONE", "SUPERSEDED"]);
/** Words on Jamie's Refunds tab (kv refund_pinned) that say plainly there is NO refund. Any other words count as one. */
export const PIN_CLEARED_RE = /^\s*(?:not refunded\b|parcel on its way\b|removed from (?:the )?refund\b)/i;

const parse = (v, or) => { if (v == null || v === "") return or; return JSON.parse(v); };
const digits = (s) => String(s ?? "").replace(/\D/g, "");

/** The order's records over an open node:sqlite database. A missing table or bad JSON throws: never read as "nothing there". */
export function moneyRecordsOver(sqlite, orderNumber) {
  const n = digits(orderNumber);
  if (!n) throw new Error("no order number");
  const all = (sql, ...a) => sqlite.prepare(sql).all(...a);
  const kv = (k) => all("SELECT v FROM kv WHERE k = ?", k)[0]?.v ?? null;
  const batches = all("SELECT day, state, rows FROM jamie_refund_batches WHERE state != 'void'").filter((b) => parse(b.rows, []).some((r) => digits(r?.order) === n)).map((b) => ({ day: b.day, state: b.state }));
  const pin = parse(kv("refund_pinned"), {})[n] ?? null;
  return {
    readable: true, orderNumber: n,
    money: all("SELECT id, kind, amount_cents, reference, shopify_id, status, note, line_key, released_at, at, done_at, order_gid FROM jimmy_money_log WHERE order_number = ? ORDER BY id", n),
    cases: all("SELECT id, line_index, state, choice, reference, money_log_id, reason FROM jamie_refund_cases WHERE order_number = ?", n),
    batches, pin: pin == null ? null : String(pin), settledInStore: kv(`settled_in_store:${n}`) != null,
  };
}

/** → the records, or { readable: false, why }. Opens Jamie's database read-only and closes it. Never throws. */
export async function readMoneyRecords(orderNumber, { file = JAMIE_DB } = {}) {
  let sqlite = null;
  try {
    const { DatabaseSync } = await import("node:sqlite");
    sqlite = new DatabaseSync(file, { readOnly: true });
    sqlite.exec("PRAGMA busy_timeout = 5000");
    return moneyRecordsOver(sqlite, orderNumber);
  } catch (e) {
    return { readable: false, why: String(e?.message || e).slice(0, 160) };
  } finally {
    try { sqlite?.close(); } catch { /* already closed */ }
  }
}

/** Just before a waiting line goes to picking: money back or wanted back on Jamie's records (unreadable counts)? → words | null. */
export async function waitMoneyStop(moneyRecords, order, i) {
  if (!moneyRecords) return null; // a caller without the reader (tests, other shops): the agent checked when it asked
  return refundOnRecord(await moneyRecords(order.orderNumber || String(order.shopifyName || "").replace(/\D/g, "")), i, { wish: true });
}

/** Is this credit plainly for something other than line i (the delivery fee, or another line)? Unlabelled ones are not. PURE. */
export function creditIsElsewhere(row, i) {
  const key = String(row?.line_key || "");
  if (key === "delivery-fee") return true;
  const m = /^line_choice:[^:]*:(\d+)$/.exec(key) || /^R-\d+-L(\d+)$/.exec(key);
  return !!m && Number(m[1]) !== i;
}

/**
 * Is the customer's money going back, gone back, or (wish: true) asked back, for line i or the whole order? PURE.
 * With `wish`, store credit already given for the line counts too: the customer has something instead of the goods.
 * → plain words, or null. `creditRow` is the store credit under judgement: a case that is only about that credit is not a refund.
 */
export function refundOnRecord(records, i, { wish = false, creditRow = null } = {}) {
  if (!records?.readable) return "Jamie's money records could not be read";
  const refund = records.money.find((r) => !CREDIT_KINDS.has(r.kind) && !r.released_at && LIVE_MONEY.has(String(r.status)));
  if (refund) return `a refund of R${Number(refund.amount_cents) / 100} is on record for this order (${refund.status})`;
  if (records.batches.length) return `the order is on a refund list (${records.batches.map((b) => b.day).join(", ")})`;
  if (records.settledInStore) return "the order was settled with the customer in the shop";
  if (records.pin && !PIN_CLEARED_RE.test(records.pin)) return `the order is marked on Jamie's Refunds tab: "${records.pin.slice(0, 120)}"`;
  const given = wish && records.money.find((r) => r.kind === "credit" && !r.released_at && LIVE_MONEY.has(String(r.status)) && !creditIsElsewhere(r, i));
  if (given) return `store credit of R${Number(given.amount_cents) / 100} may be given for this line (${given.reference || `entry ${given.id}`})`;
  const quiet = wish ? NO_WISH_CASE : NO_MONEY_CASE;
  const ofThisCredit = (c) => !!creditRow && c.choice !== "refund" && ((c.money_log_id != null && Number(c.money_log_id) === Number(creditRow.id)) || (!!creditRow.reference && (c.reference === creditRow.reference || String(c.reason || "").includes(creditRow.reference))));
  const open = records.cases.find((c) => (c.line_index == null || Number(c.line_index) === i) && !quiet.has(String(c.state)) && !ofThisCredit(c));
  if (open) return `a refund case is on record (${open.id}: ${open.state})`;
  return null;
}
