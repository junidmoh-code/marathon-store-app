// ─── A READ THAT IS NOT DOWNLOADED AGAIN WHILE NOTHING HAS CHANGED ───────────
// Cost, 3 Dec 2026 (Junid: the Firebase bill must come down to $90 a month).
// The Realtime Database is billed by what it SENDS. Some functions re-read the
// same node every few minutes although it changes a few times a day: the Black
// Friday card's list re-read picks (531 KB), items/main (335 KB), photos,
// posted, idx, web … on every rebuild, 544 rebuilds on 2 Dec — 0.7 GB that day
// for data that was already in the instance's memory from the rebuild before.
//
// The database's REST API answers a conditional request. A read sent with
// `X-Firebase-ETag: true` comes back with an ETag (a hash of the value); the
// same read sent again with `If-None-Match: <etag>` comes back `304 Not
// Modified` with NO BODY when the value is byte-for-byte what it was. Measured
// on 3 Dec 2026: 1,500 such answers for an 80 KB node in 38 seconds put nothing
// on network/sent_bytes_count, the figure the bill is made of (the profiler and
// sent_payload_bytes_count still report the node's size for a 304 — they count
// what was looked at, not what was sent). So:
//
//   read(db, path)  → the value at path, exactly what db.ref(path).once("value")
//                     gives — the SERVER decides on every call whether the copy
//                     held here is still the value. Nothing is ever served from
//                     age: there is no TTL and no "probably unchanged".
//
// The held copy is this function instance's memory and nothing else. A cold
// instance downloads once, like before; a warm one downloads only what changed.
//
// WHAT IT IS NOT FOR: a query (orderBy/limit/startAt) — the REST API refuses an
// ETag on a query (400), and this reader refuses a path with a "?" rather than
// find that out in production.
//
// ANY doubt falls back to the ordinary Admin SDK read, which is what ran before
// this file existed: no REST base URL (a test's fake database, the emulator),
// no access token, a timeout, any status other than 200/304, a body that is
// not JSON, a 304 for a path no copy is held of. The fallback is the old
// behaviour, so the worst case of this file is the old bill, never a wrong
// value.
"use strict";

const DEFAULT_MAX_CHARS = 48 * 1024 * 1024; // held text, all paths together, per instance
const DEFAULT_TIMEOUT_MS = 20_000;
const TOKEN_SLACK_MS = 5 * 60 * 1000;
// EVERY request this reader sends names itself. The profiler books a 304 at the node's full size (it counts what
// was looked at, not what was sent), and it records the REST user agent — so the cost watcher files reads carrying
// this marker on their own line instead of counting them as download. Do not change the "marathon-etag-probe/1"
// prefix without changing the watcher (marathon-cost-watch lib/attribute.mjs).
const PROBE_AGENT = `marathon-etag-probe/1 (${String(process.env.FUNCTION_TARGET || process.env.K_SERVICE || "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60) || "unknown"})`;

/** The REST base of a real Admin database, or null (a fake, the emulator). */
function restBaseOf(db) {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) return null;
  try {
    const url = db && db.app && db.app.options && db.app.options.databaseURL;
    return typeof url === "string" && /^https:\/\/[a-z0-9.-]+$/i.test(url.replace(/\/+$/, "")) ? url.replace(/\/+$/, "") : null;
  } catch { return null; }
}

/** "a/b c" → "a/b%20c"; null for anything that is not a plain child path. */
function restPathOf(path) {
  const p = String(path || "").replace(/^\/+|\/+$/g, "");
  if (!p || /[?#[\]$]|\.\./.test(p)) return null;
  const parts = p.split("/");
  if (parts.some((s) => !s || s.startsWith("."))) return null;
  return parts.map(encodeURIComponent).join("/");
}

/**
 * REST JSON → exactly what the Admin SDK's val() gives. The one difference between the two (found against the
 * live database, 3 Dec 2026): a list with missing indices comes back from the SDK with HOLES (`[ , , "16:15"]`)
 * and from REST with nulls (`[null, null, "16:15"]`). The database never stores null, so a null inside an array
 * can only be a missing index; it is made a hole again, or Object.keys / forEach / `in` would see entries the
 * SDK read never had.
 */
function fromRest(text) {
  const fix = (v) => {
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { if (v[i] === null) delete v[i]; else fix(v[i]); } }
    else if (v && typeof v === "object") for (const k of Object.keys(v)) fix(v[k]);
    return v;
  };
  return fix(JSON.parse(text));
}

function createEtagReader({ fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now(), maxChars = DEFAULT_MAX_CHARS, timeoutMs = DEFAULT_TIMEOUT_MS, restBase = restBaseOf } = {}) {
  const held = new Map(); // restPath → { etag, text }   (insertion order = least recently used first)
  let heldChars = 0;
  let token = null; // { value, until }
  const stats = { notModified: 0, downloaded: 0, fallback: 0, lastFallback: null };

  const forget = (key) => { const h = held.get(key); if (h) { heldChars -= h.text.length; held.delete(key); } };
  function hold(key, etag, text) {
    forget(key);
    if (text.length > maxChars) return;
    held.set(key, { etag, text });
    heldChars += text.length;
    for (const k of held.keys()) { if (heldChars <= maxChars) break; if (k !== key) forget(k); }
  }

  async function accessToken(db) {
    if (token && token.until - TOKEN_SLACK_MS > now()) return token.value;
    const cred = db.app.options.credential;
    const t = await cred.getAccessToken();
    if (!t || !t.access_token) throw new Error("no access token");
    token = { value: t.access_token, until: now() + (Number(t.expires_in) > 0 ? Number(t.expires_in) * 1000 : 10 * 60 * 1000) };
    return token.value;
  }

  /** The value at `path`. `sdkRead` (optional) replaces the fallback read — tests pass their own. */
  async function read(db, path, sdkRead = null) {
    const fallback = async (why) => {
      stats.fallback += 1; stats.lastFallback = why;
      return sdkRead ? sdkRead() : (await db.ref(path).once("value")).val();
    };
    const base = restBase(db);
    const key = restPathOf(path);
    if (!base || !key) return fallback(!base ? "no REST base" : "not a plain path");
    let res;
    try {
      const have = held.get(key);
      const headers = { Authorization: `Bearer ${await accessToken(db)}`, "X-Firebase-ETag": "true", "User-Agent": PROBE_AGENT };
      if (have) headers["If-None-Match"] = have.etag;
      // Node's fetch keeps the connection open and reuses it (one TLS handshake per instance, not per read).
      res = await fetchImpl(`${base}/${key}.json`, { headers, signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined });
      if (res.status === 304) {
        // The copy must still be here (another call may have evicted it while this one was in flight).
        const now_ = held.get(key);
        if (!have || !now_ || now_.etag !== have.etag) return fallback("304 without a held copy");
        held.delete(key); held.set(key, now_); // most recently used
        stats.notModified += 1;
        return fromRest(now_.text); // a fresh object every call: a caller may change what it is given
      }
      if (res.status === 401 || res.status === 403) token = null;
      if (res.status !== 200) return fallback(`HTTP ${res.status}`);
      const text = await res.text();
      const value = fromRest(text);
      const etag = res.headers && typeof res.headers.get === "function" ? res.headers.get("etag") : null;
      if (etag) hold(key, etag, text); else forget(key);
      stats.downloaded += 1;
      return value;
    } catch (e) {
      forget(key);
      return fallback(String((e && e.message) || e).slice(0, 120));
    }
  }

  return { read, stats, _held: held, _heldChars: () => heldChars };
}

// One reader per function instance, shared by every caller in it.
const shared = createEtagReader();

module.exports = { createEtagReader, PROBE_AGENT, fromRest, restBaseOf, restPathOf, read: shared.read, stats: shared.stats };
