// ─── A READ THAT IS NOT DOWNLOADED AGAIN WHILE NOTHING HAS CHANGED ───────────
// Cost, 3 Dec 2026 (Junid: the Firebase bill must come down).
// The Realtime Database is billed by what it SENDS. Some functions re-read the
// same node every few minutes although it changes a few times a day: the Black
// Friday card's list re-read picks (531 KB), items/main (335 KB), photos,
// posted, idx, web … on every rebuild, 544 rebuilds on 2 Dec — 0.7 GB that day
// for data that was already in the instance's memory from the rebuild before.
//
// The database's REST API gives a node's ETag (a hash of its value) without the
// node: `GET <path>.json?print=silent` with `X-Firebase-ETag: true` answers
// `204 No Content` and the ETag — checked on live nodes, 3 Dec 2026: it is the
// same ETag the full read returns, and `null_etag` for a missing node. The bill
// is what the database SENDS, so that probe costs its headers. So, on each call:
//   1. nothing kept → the full read, keeping the ETag that came with its body;
//   2. a copy kept  → the probe; same ETag → the kept copy IS the value;
//   3. another ETag → the full read, as in 1.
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
// no access token, a timeout, an unexpected status, a body that is not JSON, a
// probe that answers with a body or without an ETag. The fallback is the old
// behaviour, so the worst case of this file is the old bill, never a wrong
// value.
"use strict";

const DEFAULT_MAX_CHARS = 48 * 1024 * 1024; // held text, all paths together, per instance
const DEFAULT_TIMEOUT_MS = 20_000;
const TOKEN_SLACK_MS = 5 * 60 * 1000;
const DEFAULT_PROBE_TIMEOUT_MS = 5_000;       // a bodiless 204 that takes longer is not worth waiting for
const DEFAULT_COOL_DOWN_MS = 5 * 60 * 1000;   // after a failed REST request: plain reads this long, then qualify again
// TWO NAMES, and the first may only ever be on a request that CANNOT return a body. The profiler cannot tell a
// bodiless answer from a download (it books both at the node's full size), but it records the REST user agent:
//   marathon-etag-probe/1 — the print=silent probe (204 + ETag, headers only). The cost watcher counts these at
//                           headers, so a request with a body under this name would be a download it never sees.
//   marathon-etag-read/1  — the full read (200 + body). Counted as the download it is.
// Do not change either prefix without changing the cost watcher.
const FN_NAME = String(process.env.FUNCTION_TARGET || process.env.K_SERVICE || "unknown").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 60) || "unknown";
const PROBE_AGENT = `marathon-etag-probe/1 (${FN_NAME})`;
const READ_AGENT = `marathon-etag-read/1 (${FN_NAME})`;

/**
 * The REST base of THIS database object — taken from the database itself (`db.ref().toString()` is its root URL),
 * never from the app's options: a database opened with another URL (getDatabase(app, url)) is then read from the
 * instance it belongs to, not from the app's default one. null when it is not a plain https host (a test's fake).
 */
function baseFromDb(db) {
  try {
    const url = String(db.ref().toString()).replace(/\/+$/, "");
    return /^https:\/\/[a-z0-9.-]+$/i.test(url) ? url : null;
  } catch { return null; }
}
/** …and null under the emulator, which is read the plain way. */
function restBaseOf(db) {
  if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) return null;
  return baseFromDb(db);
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

function createEtagReader({ fetchImpl = (...a) => globalThis.fetch(...a), now = () => Date.now(), maxChars = DEFAULT_MAX_CHARS, timeoutMs = DEFAULT_TIMEOUT_MS, probeTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS, tokenTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS, coolDownMs = DEFAULT_COOL_DOWN_MS, restBase = restBaseOf, log = (line) => console.log(line) } = {}) {
  const held = new Map(); // restPath → { etag, text }   (insertion order = least recently used first)
  let heldChars = 0;
  let token = null; // { value, until }
  let probeOff = false; // a probe answered with a body once: plain reads for the rest of this instance
  // THE FIRST PROBE OF AN INSTANCE RUNS ALONE (the qualifying probe). Until one has answered 204, exactly one
  // probe is in flight and the others wait for ITS answer — a bounded wait — and share it: 204 → they probe, in
  // parallel from then on; anything else → they all read the plain way at once. So if the server ever answers
  // a probe with a body, exactly ONE request carried the probe's name; and if it does not answer at all, every
  // caller is served by the SDK within one probe timeout, not one after another.
  let probeProven = false;
  let probeGate = null;   // Promise<"ok" | "fail"> while a qualifying probe is in flight
  let coolUntil = 0;      // plain reads until then (a REST request failed)
  let saidCool = false;
  // Said once per instance in the function's log, so a deploy that never probes is seen, not silent.
  let saidActive = false, saidPlain = false;
  const say = (line) => { try { log(line); } catch { /* a log line never fails a read */ } };
  /** Let go of a response body that is not used, so its connection is released and nothing more is downloaded. */
  const drop = async (res) => { try { if (res && res.body && typeof res.body.cancel === "function") await res.body.cancel(); } catch { /* already closed */ } };
  const stats = { notModified: 0, downloaded: 0, fallback: 0, lastFallback: null, probeOff: false, coolDowns: 0 };

  const forget = (key) => { const h = held.get(key); if (h) { heldChars -= h.text.length; held.delete(key); } };
  function hold(key, etag, text) {
    forget(key);
    if (text.length > maxChars) return;
    held.set(key, { etag, text });
    heldChars += text.length;
    for (const k of held.keys()) { if (heldChars <= maxChars) break; if (k !== key) forget(k); }
  }

  // ONE MINT AT A TIME: callers that need a token while one is being minted share that mint. Each waits for it
  // no longer than tokenTimeoutMs; a mint that fails or does not arrive is the plain read (and the cool-down).
  let minting = null;
  async function accessToken(db) {
    if (token && token.until - TOKEN_SLACK_MS > now()) return token.value;
    if (!minting) {
      const mine = (async () => {
        const t = await db.app.options.credential.getAccessToken();
        if (!t || !t.access_token) throw new Error("no access token");
        token = { value: t.access_token, until: now() + (Number(t.expires_in) > 0 ? Number(t.expires_in) * 1000 : 10 * 60 * 1000) };
        return token.value;
      })();
      minting = mine;
      const done = () => { if (minting === mine) minting = null; };
      mine.then(done, done); // also the no-op catch: a rejection that lands after everyone stopped waiting is handled
    }
    const mine = minting;
    let timer = null;
    try {
      return await Promise.race([mine, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("the access token did not arrive in time")), tokenTimeoutMs); })]);
    } catch (e) {
      if (minting === mine) minting = null; // a mint that hangs is not joined again after the cool-down
      throw e;
    } finally { clearTimeout(timer); }
  }

  /** The value at `path`. `sdkRead` (optional) replaces the fallback read — tests pass their own. */
  async function read(db, path, sdkRead = null) {
    const fallback = async (why) => {
      stats.fallback += 1; stats.lastFallback = why;
      if (!saidPlain) { saidPlain = true; say(`etag-read (${FN_NAME}): a plain read — ${why}`); }
      return sdkRead ? sdkRead() : (await db.ref(path).once("value")).val();
    };
    const base = restBase(db);
    const key = restPathOf(path);
    if (!base || !key) return fallback(!base ? "no REST base" : "not a plain path");
    if (probeOff) return fallback("probe answered with a body earlier");
    if (now() < coolUntil) return fallback("cool-down after a failed request");
    // A REST request failed (timeout, network, an unexpected status): plain reads for COOL_DOWN_MS, then ONE new
    // qualifying probe, alone, again. Nobody queues behind a database that is not answering.
    const cool = (why) => {
      if (now() < coolUntil) return; // already standing down
      coolUntil = now() + coolDownMs; probeProven = false; stats.coolDowns += 1;
      if (!saidCool) { saidCool = true; say(`etag-read (${FN_NAME}): plain reads for ${Math.round(coolDownMs / 1000)} s — ${why}`); }
    };
    const signal = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(ms) : undefined);
    const etagOf = (res) => (res.headers && typeof res.headers.get === "function" ? res.headers.get("etag") : null);
    // One request. The token may take a moment: whether the reader may still send is checked AFTER it arrives
    // (no request, and above all none under the probe's name, once a probe has answered with a body or a
    // cool-down has started). A single 401/403 is a stale token: it is dropped and the request sent once more.
    const send = async (url, agent, ms) => {
      for (let attempt = 0; ; attempt++) {
        const tok = await accessToken(db);
        if (probeOff) throw new Error("probe answered with a body earlier");
        if (now() < coolUntil) throw new Error("cool-down after a failed request");
        const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${tok}`, "X-Firebase-ETag": "true", "User-Agent": agent }, signal: signal(ms) });
        if (res.status !== 401 && res.status !== 403) return res;
        token = null;
        if (attempt > 0) return res;
        await drop(res);
      }
    };
    try {
      // Node's fetch keeps the connection open and reuses it (one TLS handshake per instance, not per read).
      let have = held.get(key);
      if (have) {
        // 1. THE PROBE — print=silent: the answer is 204 and the node's ETag, never a body.
        let open = null;
        if (!probeProven) {
          if (probeGate) {
            // Another caller is qualifying. Its result is everyone's: wait for it — never longer than a probe may
            // take — and unless it answered 204, read the plain way now (no second qualifying probe, no queue).
            let timer = null;
            const result = await Promise.race([probeGate, new Promise((r) => { timer = setTimeout(() => r("slow"), probeTimeoutMs); })]);
            clearTimeout(timer);
            if (result !== "ok") return fallback(result === "slow" ? "the qualifying probe did not answer in time" : "the qualifying probe failed");
            if (probeOff || now() < coolUntil) return fallback("cool-down after a failed request"); // started while waiting
            // The wait is over: use the copy kept NOW (it may have been replaced or evicted meanwhile).
            have = held.get(key);
          } else {
            probeGate = new Promise((r) => { open = r; });
          }
        }
        if (have) {
          let probe = null, verdict = "fail";
          try {
            probe = await send(`${base}/${key}.json?print=silent`, PROBE_AGENT, probeTimeoutMs);
            if (probe.status === 200) probeOff = true; // before the gate opens: no waiter ever sends a second one
            // Its own 204 is a good answer for THIS call; but it qualifies the instance only if no cool-down
            // started while it was in flight (another request failed meanwhile).
            else if (probe.status === 204 && etagOf(probe)) { verdict = "ok"; if (open && now() >= coolUntil) probeProven = true; }
          } finally {
            if (verdict !== "ok" && !probeOff) cool(probe ? `probe HTTP ${probe.status}` : "a probe did not answer");
            if (open) { probeGate = null; open(verdict === "ok" && now() < coolUntil ? "fail" : verdict); }
          }
          if (probe.status === 200) {
            // A probe must never carry a body. If one ever does, the marker would hide a real download from the
            // cost watcher: stop probing in this instance and read the plain way from here on. The body is
            // cancelled, not read: reading it would download the node only to throw it away.
            stats.probeOff = true;
            await drop(probe);
            forget(key);
            say(`etag-read (${FN_NAME}): a probe answered with a body — plain reads for the rest of this instance`);
            return fallback("probe answered with a body");
          }
          if (verdict !== "ok") { await drop(probe); forget(key); return fallback(probe.status === 204 ? "probe without an ETag" : `probe HTTP ${probe.status}`); }
          if (etagOf(probe) === have.etag) {
            // 2. Unchanged: the copy kept WITH this ETag is the value. (`have` is that copy, whatever else was evicted.)
            if (held.get(key) === have) { held.delete(key); held.set(key, have); } // most recently used
            stats.notModified += 1;
            return fromRest(have.text); // a fresh object every call: a caller may change what it is given
          }
        }
      }
      // 3. Changed, or nothing kept: the full read, under its OWN name, keeping the ETag that came WITH this body
      //    (never the probe's: the node may have changed again between the two).
      const res = await send(`${base}/${key}.json`, READ_AGENT, timeoutMs);
      if (res.status !== 200) { await drop(res); forget(key); cool(`HTTP ${res.status}`); return fallback(`HTTP ${res.status}`); }
      const text = await res.text();
      const value = fromRest(text);
      const etag = etagOf(res);
      if (etag) hold(key, etag, text); else forget(key);
      stats.downloaded += 1;
      if (!saidActive) { saidActive = true; say(`etag-read (${FN_NAME}): active — unchanged nodes are probed, not downloaded`); }
      return value;
    } catch (e) {
      forget(key);
      const why = String((e && e.message) || e).slice(0, 120);
      if (!probeOff) cool(why);
      return fallback(why);
    }
  }

  return { read, stats, _held: held, _heldChars: () => heldChars, _setFetchForTest: (f) => { fetchImpl = f; } };
}

// One reader per function instance, shared by every caller in it.
const shared = createEtagReader();

module.exports = { createEtagReader, PROBE_AGENT, READ_AGENT, fromRest, baseFromDb, restBaseOf, restPathOf, read: shared.read, stats: shared.stats };
