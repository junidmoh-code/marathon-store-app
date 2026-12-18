#!/usr/bin/env node
// ── TIKTOK POSTER (Mac mini), 14 Nov 2026 ────────────────────────────────────
// Posts Marathon Club's existing Instagram/Facebook content to TikTok
// (@marathon.club7), through Signal Studio's local poster on this machine
// (~/marathon-photo-service, src/social/local.ts): Signal Studio owns the
// TikTok app keys and the verified URL prefix TikTok pulls media from.
//
//   node scripts/social/tiktok-poster.mjs --slot        launchd 08:30 / 18:30: 3 posts, 15-20 min apart
//   node scripts/social/tiktok-poster.mjs --kickoff 3   N posts now, 3 minutes apart
//   node scripts/social/tiktok-poster.mjs --dry-run     queue counts and the next 10 picks, each checked against the live website; posts nothing, writes nothing
//   node scripts/social/tiktok-poster.mjs --audit       the same check over the whole backlog: how many are postable, held and why
//   node scripts/social/tiktok-poster.mjs --status      Signal Studio connection + ledger counts
//
// READS RTDB ONLY (social_posts). It writes nothing to any Marathon system and
// never touches Instagram or Facebook. Its memory is the ledger,
// ~/.marathon-tiktok/ledger.json (outside the repo, so a reset never wipes it):
//
//   sending  → written BEFORE the post call: if we die mid-call, the family is
//              never tried again (it may be live; "never repost" wins)
//   sent     → TikTok accepted it (publish id); status polled until it settles
//   live     → PUBLISH_COMPLETE
//   failed   → TikTok said FAILED, or the call had no clear answer (unknown)
//   refused  → TikTok refused before creating anything; tried again on a later
//              run, at most MAX_ATTEMPTS times
//
// CHECK BEFORE POST (tiktokCheck.mjs, S102): every product of an item is checked against the live website right before
// its own post call: published, buyable, in stock; a price in the caption is replaced by the current one; a price drawn
// into the picture must be the current one. An item that fails is HELD (the run takes the next one; nothing is written
// to the ledger, so a stock hold clears itself). If the check itself cannot run (website down, 429, unreadable reply)
// the run posts nothing and Junid gets ONE email. There is no path to a post that skips it (--slot, --kickoff, retries).
//
// Not connected, Signal Studio down, token missing: one log line and exit 0.
// Nothing here ever blocks anything else. Failures show in Signal Studio's
// daily report (its "TikTok local poster" line) and in logs/tiktok-poster.log.
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { adminRequire } from "../adminRequire.mjs";
import { stampForPost } from "../photoNumber/stamp.mjs";
import { socialRegion } from "../photoNumber/social.mjs";
import {
  MAX_ATTEMPTS, PER_SLOT, PHOTO_MAX_H, PHOTO_MAX_W, STUCK_MS, VIDEO_MAX_S, VIDEO_MIN_S, alertsFor, backoff, buildQueue, classifyPost, counts, pickNext, retryable, slotGap, tiktokText,
} from "./tiktokQueue.mjs";
import { CheckUnavailable, checkCandidate } from "./tiktokCheck.mjs";
import { slotLoop } from "./tiktokRun.mjs";
import { readDrawnPrices } from "./tiktokOcr.mjs";
import { adminProduct } from "./tiktokAdmin.mjs";
import { FreshStore, FRESH_MIN, freshQueue, markPosted, refill } from "./tiktokFresh.mjs";
import { makeFresh, studioProducts } from "./tiktokFreshMake.mjs";
import { eligible } from "./tiktokQueue.mjs";

const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const STATUS = args.includes("--status");
const REFILL = args.includes("--refill"); // top the fresh buffer up now (and show it); posts nothing
const AUDIT = args.includes("--audit"); // like --dry-run, for the whole backlog: counts only, posts nothing
const SLOT = args.includes("--slot");
const kickIdx = args.indexOf("--kickoff");
const KICKOFF = kickIdx === -1 ? 0 : Math.max(1, Math.min(10, Number(args[kickIdx + 1]) || 3));

const HERE = dirname(fileURLToPath(import.meta.url));
const LOG = join(HERE, "..", "..", "logs", "tiktok-poster.log");
const STATE_DIR = process.env.TIKTOK_POSTER_STATE || join(homedir(), ".marathon-tiktok");
const LEDGER = join(STATE_DIR, "ledger.json");
const LOCK = join(STATE_DIR, "run.lock");
const HOLDS = join(STATE_DIR, "holds.json");   // items the check held recently: not looked at again until it expires (NOT the ledger; no hold ever blocks a post for good)
const FRESH = new FreshStore(STATE_DIR);       // fresh pictures made from live in-stock products (tiktokFresh.mjs)
const BACKLOG_SCAN = { maxHeld: 60, scanMs: 12 * 60000 }; // the backlog gets this much looking; then the fresh supply
const MEMORY = join(STATE_DIR, "alerts.json"); // quiet-rule memory: what was already said today, connection history
const RETRY_WAIT_MS = Number(process.env.TIKTOK_RETRY_WAIT_MS || 10 * 60000);
const RETRIES = 2; // a slot whose run stopped on a short outage is tried twice more, 10 minutes apart
const BASE = `http://127.0.0.1:${process.env.SIGNAL_LOCAL_POST_PORT || 8796}`;
const FFPROBE = existsSync("/opt/homebrew/bin/ffprobe") ? "/opt/homebrew/bin/ffprobe" : "ffprobe";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toLocaleString("en-ZA", { timeZone: "Africa/Johannesburg", hour12: false });
function log(line) {
  console.log(line);
  if (DRY || AUDIT) return;
  try {
    mkdirSync(dirname(LOG), { recursive: true });
    try { if (statSync(LOG).size > 512 * 1024) renameSync(LOG, `${LOG}.1`); } catch { /* none yet */ }
    appendFileSync(LOG, `${stamp()}  ${line}\n`);
  } catch { /* logging never stops a run */ }
}

/** SIGNAL_LOCAL_POST_TOKEN from the environment or ~/.env (the file Signal Studio reads). Never logged. */
function token() {
  if (process.env.SIGNAL_LOCAL_POST_TOKEN) return process.env.SIGNAL_LOCAL_POST_TOKEN;
  try {
    const m = /^\s*(?:export\s+)?SIGNAL_LOCAL_POST_TOKEN\s*=\s*["']?([^"'\s#]+)/m.exec(readFileSync(join(homedir(), ".env"), "utf8"));
    return m ? m[1] : null;
  } catch { return null; }
}

// A stock hold is looked at again after 90 minutes; any other costly hold after 36 h, or at once if the post record changed
// (fingerprint of picture, products and caption). Holds decided without a network call are free to repeat and are not kept.
const HOLD_TTL = { stock: 90 * 60000, default: 36 * 3600000 };
const fingerprint = (c) => `${c.urls?.[0]}|${(c.products || []).map((p) => p?.pid).join(",")}|${c.caption}`;
function readHolds() { try { const h = JSON.parse(readFileSync(HOLDS, "utf8")); return h && typeof h === "object" && !Array.isArray(h) ? h : {}; } catch { return {}; } }
function rememberHold(c, h) {
  if (DRY || STATUS || AUDIT || h.cheap) return;
  const all = readHolds(), t = Date.now();
  for (const k of Object.keys(all)) if (!(all[k]?.until > t)) delete all[k];
  all[c.key] = { until: t + (HOLD_TTL[h.kind] || HOLD_TTL.default), fp: fingerprint(c), kind: h.kind, reason: String(h.reason).slice(0, 200) };
  try { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(`${HOLDS}.tmp`, JSON.stringify(all, null, 1)); renameSync(`${HOLDS}.tmp`, HOLDS); } catch { /* best effort */ }
}
function readMemory() { try { return JSON.parse(readFileSync(MEMORY, "utf8")); } catch { return { sent: {} }; } }
function saveMemory(m) { try { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(MEMORY, JSON.stringify(m, null, 1)); } catch { /* best effort */ } }

/**
 * WhatsApp to Junid through the Jamie relay (same text at most once per 5 min, 30 a day, on the relay's side). Junid's
 * quiet rule (marathon-dm-agent src/jimmy/quietRule.js) lets a line through only as { urgent: true, alert: "outage" };
 * alertsFor already keeps this to real failures (TikTok posting stopped or broken), so every alert is sent that way.
 */
async function alertJunid(text) {
  try {
    const t = readFileSync(join(homedir(), ".config", "marathon", "alert-relay.token"), "utf8").trim();
    const r = await fetch("http://127.0.0.1:8789/alert-junid", { method: "POST", headers: { "content-type": "application/json", "x-alert-token": t }, body: JSON.stringify({ text, from: "tiktok-poster", urgent: true, alert: "outage" }), signal: AbortSignal.timeout(20000) });
    log(`alert to Junid (${r.status}): ${text}`);
    return r.ok;
  } catch (e) { log(`alert to Junid not sent (${e.message}): ${text}`); return false; }
}

/** One email to Junid through the brain mailer (his rule: email, not WhatsApp, for the check). Never the secrets; fails soft. */
const MAILER = join(homedir(), "brain", "bin", "mail.mjs");
function emailJunid(subject, text) {
  if (DRY || STATUS || AUDIT) return false;
  const f = join(tmpdir(), `tiktok-poster-mail-${process.pid}.txt`);
  try {
    writeFileSync(f, `${text}\n`);
    execFileSync(process.execPath, [MAILER, "send", subject, f], { timeout: 120000, stdio: "ignore" });
    log(`email to Junid: ${subject}`);
    return true;
  } catch (e) { log(`email to Junid not sent (${e.message}): ${subject}`); return false; }
  finally { rmSync(f, { force: true }); }
}

/** Quiet rule (tiktokQueue.alertsFor): only real failures reach Junid, each kind once a day. */
async function report(run) {
  if (DRY || STATUS || AUDIT) return;
  const m = readMemory(); m.sent ||= {};
  const day = new Date(Date.now() + 2 * 3600000).toISOString().slice(0, 10);
  for (const a of alertsFor(run, m)) if (await alertJunid(a.text)) m.sent[a.kind] = day;
  if (run.connected) m.everConnected = true;
  if (!run.crashed) m.unreachableRuns = run.unreachable ? (m.unreachableRuns || 0) + 1 : 0;
  if (run.connected) {
    if (run.unaudited) m.auditPendingSince ||= day;
    else if (run.posted && m.auditPendingSince) { log(`TikTok audit has passed: posts are going out as ${run.privacy || "public"} (pending since ${m.auditPendingSince})`); delete m.auditPendingSince; }
  }
  m.lastRun = { at: new Date().toISOString(), ...run };
  saveMemory(m);
}

/**
 * Families Junid already published (posted.json) or turned down (skipped.json) through the Higgsfield handoff
 * queue; tiktok-queue-server.mjs writes both when his Claude chat reports. Never posted from here.
 * An unreadable file stops the run, like an unreadable ledger: posting from a blank memory would repost.
 */
const HANDOFF_DIR = process.env.TIKTOK_QUEUE_DIR || join(homedir(), ".marathon-tiktok-queue");
function handoffTaken() {
  const keys = new Set();
  for (const f of ["posted.json", "skipped.json"]) {
    let map;
    try { map = JSON.parse(readFileSync(join(HANDOFF_DIR, f), "utf8")); } catch (e) { if (e.code === "ENOENT") continue; throw new Error(`handoff queue ${f} unreadable (${e.code || e.message}); not posting`); }
    if (!map || typeof map !== "object" || Array.isArray(map)) throw new Error(`handoff queue ${f} is not a map; not posting`);
    for (const k of Object.keys(map)) keys.add(k);
  }
  return keys;
}
function notPostedViaHandoff(queue) {
  const taken = handoffTaken();
  return queue.filter((c) => !taken.has(c.key));
}

/** Empty only when there is no ledger yet. An unreadable one stops the run: posting from a blank memory would repost. */
function readLedger() {
  let text;
  try { text = readFileSync(LEDGER, "utf8"); } catch (e) { if (e.code === "ENOENT") return { families: {}, last: null }; throw new Error(`ledger unreadable (${e.code}); not posting`); }
  const l = JSON.parse(text); // a parse error throws: not posting
  if (!l || !l.families || typeof l.families !== "object" || Array.isArray(l.families)) throw new Error("ledger has no families object; not posting");
  return l;
}
function saveLedger(l) {
  mkdirSync(STATE_DIR, { recursive: true });
  try { if (existsSync(LEDGER)) copyFileSync(LEDGER, `${LEDGER}.bak`); } catch { /* best effort */ }
  const tmp = `${LEDGER}.tmp`;
  writeFileSync(tmp, JSON.stringify(l, null, 1));
  renameSync(tmp, LEDGER);
}

/** One run at a time. A lock is stale only when the process that wrote it is gone (its age proves nothing). */
const NONCE = `${process.pid}:${randomUUID()}`;
let locked = false;
function lock() {
  mkdirSync(STATE_DIR, { recursive: true });
  try {
    if (existsSync(LOCK)) {
      const pid = Number(String(readFileSync(LOCK, "utf8")).split(":")[0]);
      let alive = false;
      if (!Number.isInteger(pid) || pid <= 0) alive = Date.now() - statSync(LOCK).mtimeMs < 6 * 3600000; // unreadable: only age can tell
      else { try { process.kill(pid, 0); alive = true; } catch (e) { alive = e.code === "EPERM"; } }
      if (alive) return false;
      rmSync(LOCK); // its owner died without releasing it
    }
    writeFileSync(LOCK, NONCE, { flag: "wx" });
    return (locked = true);
  } catch { return false; }
}
const touchLock = () => { try { if (locked) utimesSync(LOCK, new Date(), new Date()); } catch { /* gone */ } };
const unlock = () => { try { if (locked && readFileSync(LOCK, "utf8") === NONCE) rmSync(LOCK); } catch { /* gone */ } locked = false; };

async function local(path, { method = "GET", body, type } = {}) {
  const t = token();
  const res = await fetch(`${BASE}${path}`, {
    method, body, headers: { authorization: `Bearer ${t}`, ...(type ? { "content-type": type } : {}) }, signal: AbortSignal.timeout(180000),
  });
  let json = null;
  try { json = await res.json(); } catch { json = { error: `HTTP ${res.status}` }; }
  return { status: res.status, json };
}

/** Network or 5xx from our own server: worth a few tries with backoff. Never used for the post call itself. */
async function retrying(what, fn, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const r = await fn();
      if (r.status < 500 || i === tries - 1) return r;
      log(`  ${what}: HTTP ${r.status}, retrying`);
    } catch (e) {
      if (i === tries - 1) throw e;
      log(`  ${what}: ${e.message}, retrying`);
    }
    await sleep(backoff(i));
  }
}

async function download(url) {
  if (url.startsWith("file://")) { // a fresh picture made on this Mac (tiktokFresh.mjs)
    try { return readFileSync(new URL(url)); } catch (e) { const err = new Error(`download failed: ${e.message}`); err.service = false; throw err; }
  }
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.httpStatus = r.status; throw e; }
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === 3) {
        // The file itself is gone (4xx except 408/429): this item's problem. Anything else (5xx, 429, network) is
        // Storage or the network: the run stops and nothing is counted against the item.
        const s = e.httpStatus;
        const err = new Error(`download failed: ${e.message}`);
        err.service = !(s >= 400 && s < 500 && s !== 408 && s !== 429);
        throw err;
      }
      await sleep(backoff(i));
    }
  }
}

/**
 * The product's label number on the photo (scripts/photoNumber, Junid 17 Dec 2026). A photo that already went to Instagram
 * with it carries a mark and is left alone; a picture of several products has no one number. Any trouble: the photo as it was.
 */
let numberDb = null; // set in main
async function numbered(raw, pid) {
  if (!pid || !numberDb) return raw;
  try {
    const sharp = adminRequire(import.meta.url)("sharp");
    return (await stampForPost({ db: numberDb, sharp, bytes: raw, pid, channel: "tiktok", region: await socialRegion(sharp, raw), modules: join(HERE, "..", "..", "functions"), log })).bytes;
  } catch (e) { log(`photo number: ${pid} goes out WITHOUT its number (${e.message})`); return raw; }
}

/** JPEG within 1080x1920, whatever came in (PNG, WebP, oversize). */
async function photoBytes(buf) {
  const sharp = adminRequire(import.meta.url)("sharp");
  return sharp(buf).rotate().resize(PHOTO_MAX_W, PHOTO_MAX_H, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 90 }).toBuffer();
}

/** An MP4 TikTok will take: 3-600 s, H.264. Anything else is refused here rather than at TikTok. */
function checkVideo(buf) {
  const f = join(tmpdir(), `tiktok-probe-${process.pid}.mp4`);
  writeFileSync(f, buf);
  try {
    const j = JSON.parse(execFileSync(FFPROBE, ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", f]).toString());
    const v = (j.streams || []).find((s) => s.codec_type === "video");
    const dur = Number(j.format?.duration);
    if (!v) return "no video stream";
    if (!/mp4|mov/.test(j.format?.format_name || "")) return `not an MP4 (${j.format?.format_name})`;
    if (!(dur >= VIDEO_MIN_S && dur <= VIDEO_MAX_S)) return `duration ${dur}s outside ${VIDEO_MIN_S}-${VIDEO_MAX_S}s`;
    if (!["h264", "hevc"].includes(v.codec_name)) return `codec ${v.codec_name}`;
    return null;
  } finally { rmSync(f, { force: true }); }
}

/** Poll a publish id until it settles or ~3 minutes pass; updates the ledger entry in place. */
async function settle(entry, ledger) {
  if (Date.now() - (entry.at || 0) > STUCK_MS) {
    entry.state = "failed"; entry.lastError = "status never settled within a day; not reposted"; saveLedger(ledger); return entry;
  }
  for (let i = 0; i < 18; i++) {
    let r;
    try { r = await local(`/tiktok/post-status?publishId=${encodeURIComponent(entry.publishId)}`); } catch (e) { r = { status: 0, json: { error: e.message } }; }
    if (r.status === 200) {
      const s = r.json.status;
      entry.status = s;
      if (s === "PUBLISH_COMPLETE" || s === "SEND_TO_USER_INBOX") { entry.state = "live"; entry.postId = r.json.postId || null; entry.url = r.json.url || null; entry.at = Date.now(); saveLedger(ledger); return entry; }
      if (s === "FAILED") { entry.state = "failed"; entry.lastError = `TikTok FAILED: ${r.json.failReason || "no reason"}`; entry.at = Date.now(); saveLedger(ledger); return entry; }
    }
    await sleep(Math.min(20000, 5000 + i * 1000));
  }
  saveLedger(ledger);
  return entry; // still processing: the next run looks again
}

/** Returns { ok, abort }. abort: the account or the service is the problem; stop the run, count nothing. */
async function postOne(c, ledger) {
  const fam = ledger.families;
  const prev = fam[c.key];
  const restore = () => { if (prev) fam[c.key] = prev; else delete fam[c.key]; saveLedger(ledger); };
  const entry = { state: "sending", media: c.media, ids: c.ids, attempts: (prev?.attempts || 0) + 1, at: Date.now() };
  // Prepare everything that can fail without touching TikTok first.
  const files = [];
  try {
    for (const url of c.urls) {
      const raw = await download(url);
      let bytes = raw;
      if (c.media === "PHOTO") bytes = await photoBytes(await numbered(raw, c.pid));
      else { const bad = checkVideo(raw); if (bad) throw new Error(`video not usable: ${bad}`); }
      const up = await retrying("upload", () => local(`/tiktok/media?type=${c.media === "PHOTO" ? "jpg" : "mp4"}`, { method: "POST", body: bytes, type: "application/octet-stream" }));
      if (up.status !== 200) { const e = new Error(`upload refused: HTTP ${up.status} ${up.json?.error || ""}`.trim()); e.service = up.status !== 400; throw e; }
      files.push(up.json.name);
    }
  } catch (e) {
    // Our own tooling or Signal Studio failing is not this item's fault: stop the run and count nothing.
    if (e.service || e.code === "ENOENT" || /fetch failed|ECONNREFUSED/.test(e.message)) {
      log(`TikTok run stopped before posting ${c.key}: ${e.message}`);
      return { ok: false, abort: true, reason: e.message };
    }
    fam[c.key] = { ...entry, state: "refused", lastError: e.message.slice(0, 200) };
    saveLedger(ledger);
    log(`FAILED ${c.key} ${c.media}: ${e.message} (attempt ${entry.attempts}/${MAX_ATTEMPTS}, nothing sent to TikTok)`);
    return { ok: false, abort: false };
  }
  // Re-read the handoff marks after the slow media work: Junid's chat may have published this family meanwhile.
  // (A mark landing between this read and the post call can still slip through; that window is milliseconds.)
  if (handoffTaken().has(c.key)) { log(`skipped ${c.key}: already published or skipped through the Higgsfield handoff`); return { ok: false, abort: false }; }
  // THE CHECK, immediately before this item's own post call: every product read fresh (no cache) from the live website.
  // Held now (sold out meanwhile, price moved under a drawn price): nothing was written, the run takes the next item.
  let fin;
  try { fin = await checkCandidate(c, { readDrawn: readDrawnPrices, admin: adminProduct }); }
  catch (e) {
    if (!(e instanceof CheckUnavailable)) throw e;
    log(`TikTok run stopped before posting ${c.key}: ${e.message}`);
    return { ok: false, abort: true, checkFailed: true, reason: e.message };
  }
  if (!fin.ok) return { ok: false, abort: false, held: fin.hold };
  if (fin.changes.length) log(`caption price(s) updated for ${c.key}: ${fin.changes.map((x) => `${x.from} -> ${x.to}`).join(", ")}`);
  const { title, description } = tiktokText({ ...c, caption: fin.caption });
  fam[c.key] = entry;
  saveLedger(ledger); // "sending" is on disk before the one call that can create a post
  let r;
  try {
    r = await local("/tiktok/post", { method: "POST", type: "application/json", body: JSON.stringify({ media: c.media, files, title, description, isAigc: c.isAigc, brandOrganic: true }) });
  } catch (e) {
    r = { status: 0, json: { error: `no answer: ${e.message}` } };
  }
  const v = classifyPost(r.status, r.json);
  if (v.state !== "sent") {
    const why = String(r.json?.error || r.status).slice(0, 200);
    if (v.state === null) { restore(); log(`TikTok run stopped at ${c.key}: ${why} (nothing created, nothing counted)`); return { ok: false, abort: true, reason: `${why} [${r.json?.kind || r.status}]` }; }
    fam[c.key] = { ...entry, attempts: v.attempt ? entry.attempts : prev?.attempts || 0, state: v.state, lastError: v.state === "failed" ? `outcome unknown or failed: ${why}` : why };
    saveLedger(ledger);
    log(`FAILED ${c.key} ${c.media}: ${why}${v.state === "failed" ? " (may be live; never retried, check TikTok)" : ` (attempt ${entry.attempts}/${MAX_ATTEMPTS}, created nothing)`}`);
    // unknown: the post call itself got no clear answer (it may be live). Never an outage to retry: the run ends.
    return { ok: false, abort: v.abort, reason: why, unknown: v.state === "failed", failed: v.state === "failed" ? `${c.key}: ${why}` : null };
  }
  Object.assign(entry, { state: "sent", publishId: r.json.publishId, privacy: r.json.privacy, at: Date.now() });
  fam[c.key] = entry;
  ledger.last = { media: c.media, at: Date.now() };
  saveLedger(ledger);
  await settle(entry, ledger);
  log(`posted ${c.key} ${c.media} privacy=${entry.privacy} publish=${entry.publishId} status=${entry.status || "PROCESSING"}${entry.url ? ` ${entry.url}` : ""}`);
  return { ok: true, abort: false, privacy: entry.privacy, failed: entry.state === "failed" ? `${c.key}: ${entry.lastError}` : null };
}

/**
 * While TikTok refuses every post (audit pending): check the slot's next picks the way a real post would (download,
 * fit or probe), without sending anything to TikTok, so the queue is known to be ready the day the audit passes.
 */
async function verifyPicks(queue, ledger, n) {
  const sim = JSON.parse(JSON.stringify(ledger)); let ok = 0; const bad = [];
  for (let i = 0; i < n; i++) {
    const c = pickNext(queue, sim, null); if (!c) break;
    sim.families[c.key] = { state: "sent" };
    try {
      for (const url of c.urls) { const raw = await download(url); if (c.media === "PHOTO") await photoBytes(raw); else { const b = checkVideo(raw); if (b) throw new Error(b); } }
      ok++;
    } catch (e) { bad.push(`${c.key}: ${e.message}`); }
  }
  log(`TikTok audit pending: nothing can post to a public account yet; verified the next ${ok}/${n} pick(s) are ready${bad.length ? `, not ready: ${bad.join("; ")}` : ""}`);
}

/** Check one candidate for a dry run / audit: the same check a post gets, with the caption change shown. */
async function judge(c, cache) {
  try {
    const r = await checkCandidate(c, { cache, readDrawn: readDrawnPrices, admin: adminProduct });
    return r.ok ? { picked: true, changes: r.changes, caption: r.caption } : { picked: false, kind: r.hold.kind, reason: r.hold.reason };
  } catch (e) { if (e instanceof CheckUnavailable) return { error: e.message }; throw e; }
}

/** --dry-run: walk the queue in posting order exactly as a slot would, until 10 would be posted; nothing posted, nothing written. */
async function dryRun(queue, ledger) {
  const sim = JSON.parse(JSON.stringify(ledger)); const skip = new Set(); const cache = new Map(); let picked = 0, seen = 0, phase = "backlog", q = queue;
  while (picked < 10 && seen < 140) {
    const c = pickNext(q, sim, sim.last?.media, skip);
    if (!c) { if (phase === "backlog") { phase = "fresh"; q = freshQueue(FRESH); console.log(`\n-- backlog has nothing more to try; the fresh supply (${q.length} ready) --`); continue; } break; }
    if (phase === "backlog" && seen >= BACKLOG_SCAN.maxHeld) { phase = "fresh"; q = freshQueue(FRESH); console.log(`\n-- backlog looked at ${seen}; the fresh supply (${q.length} ready) --`); continue; }
    seen++; skip.add(c.key);
    const j = await judge(c, cache);
    if (j.error) { console.log(`\nCHECK COULD NOT RUN: ${j.error}\nA real run would post nothing and email Junid.`); return; }
    const { title, description } = tiktokText(j.picked ? { ...c, caption: j.caption } : c);
    console.log(`\n${j.picked ? `PICK ${++picked}` : "HELD"}: ${c.key} ${c.media} ${c.kind} (${(c.products || []).length} product(s)${c.drawn?.state === "none" ? "" : `, drawn price: ${c.drawn?.state}`})${j.picked ? "" : `\n  held (${j.kind}): ${j.reason}`}${j.picked && j.changes.length ? `\n  caption price changed: ${j.changes.map((x) => `${x.from} -> ${x.to}`).join(", ")}` : ""}\n  title: ${title}\n  ${description.replace(/\n/g, "\n  ")}`);
  }
  console.log(`\ndry run: ${picked} would be posted, ${seen - picked} held on the way. Nothing was posted or written.`);
}

/** --audit: the check over every pending item. Counts only. */
async function audit(queue, ledger) {
  const cache = new Map(); const by = {}; let ok = 0, n = 0;
  const open = queue.filter((c) => !ledger.families[c.key] || ledger.families[c.key].state === "refused");
  for (const c of open) {
    n++; const j = await judge(c, cache);
    if (j.error) { console.log(`CHECK COULD NOT RUN after ${n - 1} of ${open.length}: ${j.error}`); break; }
    if (j.picked) { ok++; console.log(`  pass ${c.key} ${c.media} ${c.kind}${j.changes.length ? ` caption ${j.changes.map((x) => `${x.from} -> ${x.to}`).join(", ")}` : ""}`); } else { const k = `${j.kind}: ${j.reason.replace(/p\d{10,}/g, "<pid>").replace(/\(.*?\)/g, "").replace(/R[\d,.]+/g, "R#")}`; by[k] = (by[k] || 0) + 1; }
  }
  console.log(`audit of ${n}/${open.length} pending items: ${ok} pass, ${n - ok} held`);
  for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1])) console.log(`  ${v}  ${k}`);
}

/** Pids already posted (or sent) to TikTok, from the backlog's products and the ledger: a fresh picture is never made for them. */
function postedPids(queue, ledger) {
  const out = new Set();
  for (const c of queue) if (!eligible(ledger.families[c.key])) for (const p of c.products || []) if (p.pid) out.add(p.pid);
  for (const [k, e] of Object.entries(ledger.families)) if (k.startsWith("fresh-") && !eligible(e)) out.add(k.slice(6));
  return out;
}

/** Bring the fresh buffer to its target. Any failure is logged and never stops a run (the buffer just stays as it was). */
async function refillFresh(admin, queue, ledger, show = false) {
  try {
    const db = admin.database();
    const { loadCandidatesByPid } = (await import("node:module")).createRequire(import.meta.url)("../../functions/lookbook/load.cjs");
    const store = FRESH;
    const r = await refill({
      store, log,
      deps: {
        check: (c) => checkCandidate(c, { readDrawn: readDrawnPrices, admin: adminProduct }),
        excluded: () => postedPids(queue, ledger),
        products: () => studioProducts(db, { skip: postedPids(queue, ledger) }),
        make: makeFresh({ db, store, admin: adminProduct, loadCandidatesByPid, log }),
      },
    });
    log(`TikTok fresh buffer: ${r.ready} ready${r.made ? ` (${r.made} made now)` : ""}${r.kept ? `, ${r.kept} sold out and kept` : ""}${r.discarded ? `, ${r.discarded} discarded` : ""}${r.skipped ? `, ${r.skipped} products skipped` : ""}${r.unavailable ? `; refill stopped, ${r.unavailable}` : ""}${r.ready < FRESH_MIN ? ` (BELOW ${FRESH_MIN})` : ""}`);
    return r;
  } catch (e) { log(`TikTok fresh buffer: refill failed (${String(e?.message || e).slice(0, 200)}); the buffer is as it was`); return null; }
}

/** One slot run. Returns what happened, for the retry decision and the quiet-rule report. */
async function runOnce(admin, want) {
  const run = { connected: false, posted: 0, failed: [] };
  let st;
  try {
    const r = await local("/tiktok/status");
    // 502 = TikTok's own answer passed through (kind: auth/transient/...): only a transient one is an outage.
    st = r.status === 200 ? r.json : { connected: false, reason: `Signal Studio answered HTTP ${r.status}: ${r.json?.error || ""} [${r.json?.kind || r.status}]`, unreachable: r.status >= 500 && r.json?.kind !== "auth" };
  } catch (e) { st = { connected: false, reason: `Signal Studio not reachable (${e.message})`, unreachable: true }; }
  run.connected = !!st.connected; run.reason = st.reason; run.unreachable = !!st.unreachable;
  if (!st.connected) { log(`TikTok: not connected in Signal Studio (${st.reason || "unknown"}); skipped`); return run; }

  const snap = await admin.database().ref("social_posts").once("value");
  const queue = notPostedViaHandoff(buildQueue(Object.entries(snap.val() || {}).map(([id, p]) => ({ id, ...p }))));
  if (!lock()) { log("TikTok: another run is in progress; skipped"); return run; }
  try {
    const ledger = readLedger();
    for (const e of Object.values(ledger.families).filter((x) => x.state === "sent" && x.publishId).slice(0, 5)) {
      await settle(e, ledger);
      if (e.state === "failed") run.failed.push(`${e.ids?.[0] || "?"}: ${e.lastError}`);
    }
    const n = counts(queue, ledger);
    const gap = () => (KICKOFF ? 3 * 60000 : slotGap());
    log(`TikTok run: ${want} post(s) as @${st.username} (${st.nickname}), privacy options ${JSON.stringify(st.privacyOptions)}; queue ${n.total} (${n.photos} photos, ${n.videos} videos): ${n.posted} live, ${n.pending} pending, ${n.failed} failed, ${n.waiting} waiting`);
    const cache = new Map(), holds = readHolds();
    await refillFresh(admin, queue, ledger); // before each slot: the fresh buffer back to its target (a failure here never stops the run)
    const common = {
      ledger, pickNext, log, gap, sleep, touch: touchLock, onHold: rememberHold,
      check: (c) => checkCandidate(c, { cache, readDrawn: readDrawnPrices, admin: adminProduct }),
      post: async (c) => { const res = await postOne(c, ledger); if (c.fresh && (res.ok || res.unknown || res.failed || !eligible(ledger.families[c.key]))) markPosted(FRESH, c.key); return res; }, // sent in any way: never made or posted again
      onAbort: async (res, rn) => { // an outcome TikTok never confirmed ends the slot too (CodeRabbit, PR #1023)
        if (/unaudited/.test(res.reason || "")) { rn.unaudited = true; await verifyPicks(queue, ledger, want - rn.posted); }
        else if (!res.unknown) rn.stopped = res.reason;
      },
    };
    const skipOf = (q) => q.filter((c) => { const v = holds[c.key]; return v?.until > Date.now() && v.until < Date.now() + 48 * 3600000 && v.fp === fingerprint(c); }).map((c) => c.key);
    // 1. the checked backlog first (bounded looking), 2. then the fresh supply, so a run still reaches `want`
    const r = await slotLoop({ ...common, queue, want, skipInit: skipOf(queue), ...BACKLOG_SCAN });
    const fq = freshQueue(FRESH);
    const ended = r.stopped || r.checkFailed || r.unaudited || r.unknown || r.reason; // an abort or failed check: no second phase
    if (r.posted < want && !ended && fq.length) {
      log(`TikTok: ${r.posted} of ${want} from the backlog; using the fresh supply (${fq.length} ready)`);
      const r2 = await slotLoop({ ...common, queue: fq, want: want - r.posted, skipInit: skipOf(fq) });
      r.posted += r2.posted; r.failed.push(...r2.failed); r.held.push(...r2.held); r.checked += r2.checked;
      r.short = r2.short; r.scanLimit = r.scanLimit || r2.scanLimit; r.freshShort = r2.short; r.privacy = r2.privacy || r.privacy;
      for (const k of ["checkFailed", "reason", "stopped", "unaudited"]) if (r2[k]) r[k] = r2[k];
    } else if (r.posted < want && !ended) { log("TikTok: the fresh supply is empty"); r.short = true; }
    else if (r.posted < want && r.scanLimit) r.short = true;
    run.checkRan = r.checked > 0 && !r.checkFailed; run.scanLimit = !!r.scanLimit; run.posted = r.posted; run.failed.push(...r.failed); run.held = r.held; run.short = !!r.short; run.checkFailed = r.checkFailed || null;
    if (r.privacy) run.privacy = r.privacy;
    if (r.reason) run.reason = r.reason;
    if (r.stopped) run.stopped = r.stopped;
    if (r.unaudited) run.unaudited = true;
    const m = counts(queue, ledger);
    log(`TikTok run done: ${run.posted}/${want} posted. ${m.posted} live, ${m.pending} pending, ${m.failed} failed, ${m.waiting} waiting`);
  } finally { unlock(); }
  return run;
}

async function main() {
  if (!DRY && !STATUS && !AUDIT && !SLOT && !KICKOFF && !REFILL) { console.log("usage: tiktok-poster.mjs --slot | --kickoff N | --dry-run | --audit | --status | --refill"); return; }
  const t = token();
  if (!t && !DRY && !AUDIT) { log("TikTok: SIGNAL_LOCAL_POST_TOKEN is not in ~/.env; skipped"); return; }

  let st = null;
  if (t) {
    try {
      const r = await local("/tiktok/status");
      st = r.status === 200 ? r.json : { connected: false, reason: `Signal Studio answered HTTP ${r.status}: ${r.json?.error || ""}` };
    } catch (e) { st = { connected: false, reason: `Signal Studio not reachable (${e.message})` }; }
  }

  const require = adminRequire(import.meta.url);
  const admin = require("firebase-admin");
  if (!admin.apps.length) admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
  numberDb = admin.database();

  if (REFILL) { // make the fresh pictures now; reads + local files only, never posts. Takes the run lock so it never overlaps a slot.
    if (!lock()) { console.log("another run is in progress; not refilling now"); return; }
    try {
    const snap = await admin.database().ref("social_posts").once("value");
    const queue = notPostedViaHandoff(buildQueue(Object.entries(snap.val() || {}).map(([id, p]) => ({ id, ...p }))));
    const r = await refillFresh(admin, queue, readLedger());
    console.log(JSON.stringify(r));
    } finally { unlock(); }
    return;
  }
  if (!DRY && !STATUS && !AUDIT) {
    // Posting: one run, and on a short outage (Signal Studio or TikTok briefly unavailable) up to RETRIES more,
    // RETRY_WAIT_MS apart, for what is still owed. The audit refusal, a missing connection and spam limits are never
    // retried within a slot. Junid hears only about real failures (report / alertsFor).
    const want = KICKOFF || (SLOT ? PER_SLOT : 1);
    const total = { connected: false, posted: 0, failed: [], held: [] };
    for (let attempt = 0; ; attempt++) {
      let run;
      try { run = await runOnce(admin, want - total.posted); }
      catch (e) { log(`TikTok run error: ${e?.stack || e}`); unlock(); run = { connected: total.connected, posted: 0, failed: [], crashed: e?.message || String(e) }; }
      const heldSeen = new Set(total.held.map((h) => h.key));
      Object.assign(total, { reason: undefined, stopped: undefined, unaudited: undefined }, run, {
        posted: total.posted + run.posted, failed: [...total.failed, ...run.failed],
        held: [...total.held, ...(run.held || []).filter((h) => !heldSeen.has(h.key))],
        // sticky: a failed check stays the slot's outcome until a later attempt actually completes a check
        checkFailed: run.checkFailed || (run.checkRan ? null : total.checkFailed || null), short: !!run.short });
      const why = run.crashed ? null : run.unreachable ? run.reason : run.stopped;
      if (!why || !retryable(why) || attempt >= RETRIES || total.posted >= want) break;
      log(`TikTok: run stopped on a short outage (${why}); trying again in ${Math.round(RETRY_WAIT_MS / 60000)} min (retry ${attempt + 1}/${RETRIES})`);
      await sleep(RETRY_WAIT_MS);
    }
    // ONE email per slot, after any retries: the check could not run (and so nothing more was posted), or too few postable items.
    const heldLine = total.held.length ? ` Held this slot: ${total.held.length} item(s), e.g. ${total.held.slice(0, 5).map((h) => `${h.key} (${h.reason})`).join("; ")}.` : "";
    if (total.checkFailed) emailJunid("[TikTok poster] check could not run - posts held", `${total.posted} of ${want} TikTok post(s) went out at ${stamp()} SAST. The stock/price check could not run (${total.checkFailed}), so nothing further was posted: the poster never posts without the check. It tries again at the next slot.${heldLine}`);
    else if (total.short && total.posted < want) emailJunid("[TikTok poster] fewer than 3 good items", `Only ${total.posted} of ${want} TikTok post(s) went out at ${stamp()} SAST: ${total.scanLimit ? "the slot stopped looking after too many held items" : "no more checked items were left (backlog and fresh supply)"}.${heldLine}`);
    await report(total);
    return;
  }

  // Every record, not only posted ones: a posted twin's parent may itself have failed, and the family root must
  // still resolve through it (buildQueue keeps only posted records as sources).
  const snap = await admin.database().ref("social_posts").once("value");
  const posts = Object.entries(snap.val() || {}).map(([id, p]) => ({ id, ...p }));
  const queue = notPostedViaHandoff(buildQueue(posts));
  const ledger = readLedger();
  const n = counts(queue, ledger);
  const summary = `queue ${n.total} (${n.photos} photos, ${n.videos} videos): ${n.posted} live, ${n.pending} pending, ${n.failed} failed, ${n.waiting} waiting`;

  if (DRY || STATUS || AUDIT) {
    console.log(`Signal Studio: ${st ? JSON.stringify(st) : "no token"}`);
    console.log(summary);
    if (DRY) await dryRun(queue, ledger);
    if (AUDIT) await audit(queue, ledger);
    return;
  }

}

main().then(() => process.exit(0), async (e) => { log(`TikTok run error: ${e?.stack || e}`); unlock(); await report({ crashed: e?.message || String(e) }).catch(() => {}); process.exit(0); });
