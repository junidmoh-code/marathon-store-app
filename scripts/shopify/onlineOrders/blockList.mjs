// ── Blocked customers: the check on a NEW website order (Junid, 21 Dec 2026 18:08, corrected 18:11) ──
// A new order from a blocked customer is never written to /online_orders, so no packing screen ever
// lists it and no courier is ever booked. This file only DECIDES and records the hit; cancelling,
// refunding and telling people is blockedOrders.mjs, run by its own launchd job.
//
// THE RULES, all Junid's:
//   · match ONLY on exact email, exact phone (+27 / 0 forms alike) or the FULL exact delivery address.
//     Never on a name. Nothing fuzzy, never a street, suburb or complex alone.
//   · FAIL OPEN: if the list cannot be read or the check throws, the order goes through as normal and
//     Junid is told. No other customer is ever held or delayed.
//   · only orders created from the list's `activeFrom` on: no existing order is ever touched.
//
// The list and the record of hits live on the Mac mini only (~/.config/marathon/blocklist), never in git.
import { readFileSync, writeFileSync, mkdirSync, linkSync, unlinkSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const blockDir = () => process.env.BLOCKLIST_DIR || join(homedir(), ".config", "marathon", "blocklist");
export const LIST_FILE = "blocked.json";
export const HITS_DIR = "hits";
export const ERRORS_FILE = "errors.log";

export function normEmail(v) {
  const s = String(v ?? "").trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+$/.test(s) ? s : null;
}

/** A South African number as +27XXXXXXXXX, however +27 / 27 / 0 was typed. Anything else: null (never matched). */
export function normPhone(v) {
  const s = String(v ?? "").trim();
  if (!/^\+?[\d\s().-]+$/.test(s)) return null;
  let d = s.replace(/\D/g, "");
  if (d.startsWith("0027")) d = d.slice(2);
  if (d.startsWith("270") && d.length === 12) d = `27${d.slice(3)}`; // +27 (0)82 …
  if (d.startsWith("27") && d.length === 11) return `+${d}`;
  if (d.startsWith("0") && !d.startsWith("00") && d.length === 10) return `+27${d.slice(1)}`;
  return null;
}

const squash = (v) => String(v ?? "").toLowerCase().replace(/[\s,.]+/g, " ").trim();

/** The whole delivery address as one string, or null when it is not a full address (no house number, or no town / code). */
export function normAddress(a) {
  if (!a) return null;
  const line1 = squash(a.address1);
  const city = squash(a.city);
  const zip = squash(a.zip);
  if (!/\d/.test(line1) || !city || !zip) return null;
  return [line1, squash(a.address2), city, zip].join("|");
}

/** Read and check the list. Throws when it cannot be read or is not a usable list (the caller fails open). */
export function loadList(dir = blockDir()) {
  const raw = JSON.parse(readFileSync(join(dir, LIST_FILE), "utf8"));
  const activeFromMs = Date.parse(raw?.activeFrom);
  if (!Number.isFinite(activeFromMs) || !Array.isArray(raw?.customers) || !raw.customers.length) {
    throw new Error("blocked list has no activeFrom or no customers");
  }
  const customers = raw.customers.map((c) => {
    const out = {
      id: String(c?.id ?? ""),
      emails: new Set((c?.emails ?? []).map(normEmail).filter(Boolean)),
      phones: new Set((c?.phones ?? []).map(normPhone).filter(Boolean)),
      addresses: new Set((c?.addresses ?? []).map(normAddress).filter(Boolean)),
    };
    if (!out.id || !(out.emails.size || out.phones.size || out.addresses.size)) throw new Error("a blocked entry has nothing to match on");
    return out;
  });
  return { activeFromMs, customers };
}

/** Pure: a Shopify order node against the list → { customerId, by: [...] } | null. No name is ever read. */
export function matchOrder(node, list) {
  const created = Date.parse(node?.createdAt);
  if (!(created >= list.activeFromMs)) return null;
  const emails = [node.email, node.customer?.defaultEmailAddress?.emailAddress].map(normEmail).filter(Boolean);
  const phones = [node.phone, node.customer?.defaultPhoneNumber?.phoneNumber, node.shippingAddress?.phone].map(normPhone).filter(Boolean);
  const address = normAddress(node.shippingAddress);
  for (const c of list.customers) {
    const by = [];
    if (emails.some((e) => c.emails.has(e))) by.push("email");
    if (phones.some((p) => c.phones.has(p))) by.push("phone");
    if (address && c.addresses.has(address)) by.push("delivery address");
    if (by.length) return { customerId: c.id, by };
  }
  return null;
}

/** Note a failure of the check for blockedOrders.mjs to email Junid. Never throws; holds no customer detail. */
export function noteError(dir, message) {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    appendFileSync(join(dir, ERRORS_FILE), `${new Date().toISOString()} ${String(message).replace(/\s+/g, " ").slice(0, 200)}\n`, { mode: 0o600 });
  } catch { /* nothing left to do: the order still goes through */ }
}

/** Create the hit record once: a whole file or none, and never over an existing one. */
export function recordHit(dir, hit) {
  const hits = join(dir, HITS_DIR);
  mkdirSync(hits, { recursive: true, mode: 0o700 });
  const path = join(hits, `${String(hit.orderId).replace(/\W/g, "")}.json`);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(hit, null, 1), { mode: 0o600 });
  try { linkSync(tmp, path); }
  catch (e) { if (e?.code !== "EEXIST") throw e; }
  finally { try { unlinkSync(tmp); } catch { /* a stray .tmp is ignored by the reader */ } }
}

/**
 * The poller's hook: (orderId, node) → true when the order is a blocked customer's and must not be taken in.
 * Synchronous, one small local file per process: a normal order waits for nothing.
 */
export function makeScreen({ dir = blockDir(), store = "marathon", log = () => {} } = {}) {
  let list = null;
  return (orderId, node) => {
    let hit;
    try {
      list ??= loadList(dir);
      hit = matchOrder(node, list);
    } catch (e) {
      // FAIL OPEN. A JSON parse error quotes the file's text, so only its kind is kept.
      const why = e instanceof SyntaxError ? "the list is not valid JSON" : String(e?.message || e);
      log(`  ⚠ blocked-customer check failed (${why}); ${node?.name ?? orderId} goes through as normal`);
      noteError(dir, `check failed, order ${node?.name ?? orderId} went through as normal: ${why}`);
      return false;
    }
    if (!hit) return false;
    // A record that cannot be written throws: the poller parks the order and tries again, so it stays hidden.
    try {
      recordHit(dir, { orderId: String(orderId), name: node.name ?? null, store, by: hit.by, customerId: hit.customerId, foundAt: Date.now() });
    } catch (e) {
      noteError(dir, `order ${node.name ?? orderId} matched and is kept off packing, but could not be recorded, so it is not cancelled or refunded yet: ${String(e?.code || e?.message || e)}`);
      throw e;
    }
    log(`  ⛔ ${node.name ?? orderId}: blocked customer (matched ${hit.by.join(", ")}) — not taken in`);
    return true;
  };
}
