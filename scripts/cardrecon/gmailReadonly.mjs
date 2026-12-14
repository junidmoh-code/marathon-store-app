// ─── A READ-ONLY GMAIL READER FOR THE inContact MAILBOX (Junid, 14 Dec 2026) ──
// FNB inContact alerts for the covered account go only to a second mailbox the
// IMAP poller cannot read. This reads THAT mailbox directly, with the
// gmail.readonly OAuth scope and nothing else, and only messages from
// inContact@fnb.co.za. It never labels, moves, marks, trashes or sends: the
// only non-GET request it can make is the OAuth refresh-token exchange against
// Google's token endpoint, which touches no mailbox.
//
// Plain fetch (injectable for tests) rather than a client library: three GETs
// and one token exchange do not need one, and the granted scope is read
// straight from the exchange response.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const GMAIL_READONLY_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const INCONTACT_SENDER = "inContact@fnb.co.za";
export const TOKEN_URL = "https://oauth2.googleapis.com/token";
const GMAIL_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const MAX_LISTED = 500;
const SEEN_MAX = 2000;

export class GmailRefusal extends Error {}

export function loadTokenFile(path) {
  let t;
  try { t = JSON.parse(readFileSync(path, "utf8")); } catch (err) { throw new GmailRefusal(`the gmail token file could not be read (${err.code || err.message})`); }
  for (const f of ["client_id", "client_secret", "refresh_token", "account"]) {
    if (!t || typeof t[f] !== "string" || !t[f].trim()) throw new GmailRefusal(`the gmail token file has no ${f}`);
  }
  return t;
}

export function listQuery(days) {
  const d = Math.max(1, Math.min(30, Math.floor(Number(days)) || 3));
  return `from:${INCONTACT_SENDER} newer_than:${d}d`;
}

/**
 * @param {{ token: {client_id,client_secret,refresh_token,account}, expectedAccount?: string, fetchImpl?: typeof fetch }} opts
 */
// A stalled connection must never hold the tick (heartbeat, next launchd run).
export const REQUEST_TIMEOUT_MS = 15000;
export const PASS_DEADLINE_MS = 90000;

export function createGmailReader({ token, expectedAccount = "", fetchImpl = globalThis.fetch }) {
  let access = null;     // { value, expiresAt }
  let verified = false;

  async function refresh() {
    const res = await fetchImpl(TOKEN_URL, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: token.client_id, client_secret: token.client_secret,
        refresh_token: token.refresh_token, grant_type: "refresh_token",
      }).toString(),
    });
    if (!res.ok) throw new GmailRefusal(`the gmail token exchange failed (HTTP ${res.status})`);
    const j = await res.json();
    const scopes = String(j.scope ?? "").split(/\s+/).filter(Boolean);
    if (!scopes.length) throw new GmailRefusal("the granted scope is not stated; refusing to read");
    const extra = scopes.filter((s) => s !== GMAIL_READONLY_SCOPE);
    if (extra.length || !scopes.includes(GMAIL_READONLY_SCOPE)) {
      throw new GmailRefusal(`the token carries scope beyond gmail.readonly (${extra.length} extra); refusing to read`);
    }
    if (!j.access_token) throw new GmailRefusal("the token exchange returned no access token");
    access = { value: j.access_token, expiresAt: Date.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000 - 60000 };
  }

  async function get(path, query) {
    if (!access || Date.now() >= access.expiresAt) await refresh();
    const url = `${GMAIL_BASE}${path}${query ? `?${new URLSearchParams(query)}` : ""}`;
    const res = await fetchImpl(url, { method: "GET", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { authorization: `Bearer ${access.value}` } });
    if (!res.ok) throw new Error(`gmail GET ${path.split("/")[1] || path} failed (HTTP ${res.status})`);
    return res.json();
  }

  async function profileEmail() {
    const j = await get("/profile");
    return String(j.emailAddress ?? "").trim().toLowerCase();
  }

  // The mailbox must be the one the owner consented for, before anything is read.
  async function assertAccount() {
    if (verified) return;
    const have = await profileEmail();
    const want = String(token.account).trim().toLowerCase();
    if (!have || have !== want) throw new GmailRefusal("the token belongs to a different mailbox than its account; refusing to read");
    const env = String(expectedAccount ?? "").trim().toLowerCase();
    if (env && have !== env) throw new GmailRefusal("the token's mailbox is not EFT_INCONTACT_GMAIL_ACCOUNT; refusing to read");
    verified = true;
  }

  async function listInContactIds({ days = 3 } = {}) {
    await assertAccount();
    const q = listQuery(days);
    const ids = [];
    let pageToken;
    do {
      const j = await get("/messages", { q, maxResults: "100", ...(pageToken ? { pageToken } : {}) });
      for (const m of j.messages || []) if (m?.id) ids.push(String(m.id));
      pageToken = j.nextPageToken;
    } while (pageToken && ids.length < MAX_LISTED);
    return ids.slice(0, MAX_LISTED);
  }

  async function getRaw(id) {
    await assertAccount();
    if (!/^[0-9a-zA-Z]{6,64}$/.test(String(id))) throw new Error("not a gmail message id");
    const j = await get(`/messages/${id}`, { format: "raw" });
    if (!j.raw) throw new Error("gmail returned no raw source");
    return Buffer.from(j.raw, "base64url");
  }

  return { listInContactIds, getRaw, profileEmail, assertAccount };
}

// ── The local list of ids already handled — atomic, bounded ──────────────────
// Entries are { at, key, done, lastTry }. The old format was a bare number
// (the time it was done); it still loads, as done.
function normEntry(v) {
  if (typeof v === "number") return { at: v, key: null, done: true, lastTry: v };
  if (v && typeof v === "object") return { at: Number(v.at) || 0, key: v.key ?? null, done: v.done === true, lastTry: Number(v.lastTry) || Number(v.at) || 0 };
  return null;
}
export function loadSeen(path) {
  try {
    const v = JSON.parse(readFileSync(path, "utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out = {};
    for (const [id, e] of Object.entries(v)) { const n = normEntry(e); if (n) out[id] = n; }
    return out;
  } catch { return {}; }
}
export function saveSeen(path, seen) {
  const entries = Object.entries(seen).sort((a, b) => b[1].lastTry - a[1].lastTry).slice(0, SEEN_MAX);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(Object.fromEntries(entries)));
  renameSync(tmp, path);
}

/**
 * Forget the seen entries whose stored message key is `key`, so the next tick
 * reads that message again (used by retry-eft-message.mjs). Returns how many
 * entries match; removes them only when `execute`.
 */
export function forgetSeenByKey(path, key, { execute = false } = {}) {
  const seen = loadSeen(path);
  const hit = Object.keys(seen).filter((id) => key && seen[id].key === key);
  if (execute && hit.length) { for (const id of hit) delete seen[id]; saveSeen(path, seen); }
  return hit.length;
}

/**
 * One tick's second pass. NEVER throws: a failure is logged and the tick
 * carries on. `handleRaw(buffer, id)` returns { done } — done means the
 * outcome is durably recorded (or the message is not ours), so the id is not
 * fetched again; a throw or done:false leaves it for the next tick.
 */
export async function runGmailPass({ reader, seenFile, days = 3, handleRaw, log = console.log, maxNew = 50, now = Date.now, deadlineMs = PASS_DEADLINE_MS }) {
  const stopAt = Date.now() + deadlineMs;
  const out = { listed: 0, fresh: 0, done: 0, pending: 0, errors: 0, failed: false };
  try {
    const ids = await reader.listInContactIds({ days });
    out.listed = ids.length;
    const seen = loadSeen(seenFile);
    // ORDER: never-tried ids first (newest first, as Gmail lists them), then
    // pending ones by oldest lastTry. Some slots are reserved for pending ids
    // so a flood of new mail cannot starve them, and every try stamps lastTry
    // so pending ids rotate.
    const never = ids.filter((id) => !seen[id]);
    const pending = ids.filter((id) => seen[id] && !seen[id].done).sort((x, y) => seen[x].lastTry - seen[y].lastTry);
    const reserve = Math.min(pending.length, Math.ceil(maxNew / 5));
    const fresh = [...never.slice(0, maxNew - reserve), ...pending].slice(0, maxNew);
    out.fresh = fresh.length;
    for (const id of fresh) {
      if (Date.now() > stopAt) { out.pending += 1; log("  ⚠ gunidmoh inContact: pass deadline reached — the rest next tick"); break; }
      const t = now();
      try {
        const raw = await reader.getRaw(id);
        const r = await handleRaw(raw, id);
        seen[id] = { at: t, key: r?.key ?? seen[id]?.key ?? null, done: !!r?.done, lastTry: t };
        if (r?.done) out.done++; else out.pending++;
      } catch (err) {
        out.errors++;
        seen[id] = { at: seen[id]?.at ?? t, key: seen[id]?.key ?? null, done: false, lastTry: t };
        log(`  ✗ gunidmoh inContact message: ${err.message} — retried next tick`);
      }
    }
    try { saveSeen(seenFile, seen); } catch (err) { log(`  ⚠ gunidmoh inContact: seen-list not written (${err.message}) — fingerprints and the ledger still stop repeats`); }
  } catch (err) {
    out.failed = true;
    log(`  ✗ gunidmoh inContact pass: ${err.message}`);
  }
  log(`· gunidmoh inContact: ${out.listed} listed, ${out.fresh} new, ${out.done} done, ${out.pending} left, ${out.errors} errors${out.failed ? ", PASS FAILED" : ""}`);
  return out;
}
