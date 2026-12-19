// [S127-DUPLICATES] Step 5 — Opus judges each shortlisted pair, on the Claude SUBSCRIPTION only (never the paid API).
// The call pattern is COPIED from ~/marathon-dm-agent/src/jimmy/subscription.js (not imported).
// The pure parts (env scrub, args, stream parse, stop rules, verdict parse) are exported and unit-tested; the
// loop takes an injectable `invoke` so it is tested without ever starting `claude`.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { SYSTEM_PROMPT, buildJudgeContent } from "./judgePrompt.mjs";
import { readJson, writeJsonAtomic } from "./state.mjs";

export const USAGE_STOP = 0.74;
export const MAX_MINUTES = 90;
export const DEFAULT_MAX_JUDGE = 150;
export const USAGE_RECHECK_EVERY = 20;
export const FAIL_STREAK_STOP = 3;
export const RAW_KEEP_MS = 14 * 24 * 3600e3;
export const USAGE_PCT_BIN = path.join(os.homedir(), "brain/bin/usage-pct");

// ── pure ──
export const PAID_ENV_RE = /^(?:ANTHROPIC_(?:API_KEY|AUTH_TOKEN|BASE_URL|MODEL|CUSTOM_HEADERS|SMALL_FAST_MODEL|DEFAULT_\w+_MODEL)|ANTHROPIC_(?:FOUNDRY|BEDROCK|VERTEX)_\w+|CLAUDE_CODE_USE_(?:BEDROCK|VERTEX|FOUNDRY)|CLAUDE_CODE_SKIP_\w+_AUTH|AWS_BEARER_TOKEN_BEDROCK|VERTEX_REGION_\w+|CLOUD_ML_REGION|OPENROUTER_API_KEY|OPENAI_API_KEY)$/;
export function subscriptionEnv(base = process.env) {
  const env = { ...base };
  for (const k of Object.keys(env)) if (PAID_ENV_RE.test(k)) delete env[k];
  env.PATH = `/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:${env.PATH || ""}`;
  return env;
}

export const noFable = (m) => (/fable/i.test(String(m || "")) ? "opus" : m);
export const claudeArgs = ({ sysFile, model = "opus" }) => [
  "-p", "--model", noFable(model), "--output-format", "stream-json", "--verbose", "--system-prompt-file", sysFile, "--tools", "",
  "--strict-mcp-config", "--no-session-persistence", "--setting-sources", "", "--input-format", "stream-json",
];

export function usageOf(j) {
  const u = j?.usage || {};
  const models = Object.entries(j?.modelUsage || {});
  return {
    input: Number(u.input_tokens) || 0, output: Number(u.output_tokens) || 0,
    providers: models.map(([, v]) => v?.provider).filter(Boolean),
    models: models.map(([k]) => k),
    fallbackCredit: u.fallback_credit ?? null, // non-null = stop
  };
}

/** rate_limit_event.rate_limit_info → { status, utilization (highest window), usingOverage } | null. */
export function rateLimitOf(info) {
  if (!info || typeof info !== "object") return null;
  let utilization = Number.isFinite(Number(info.utilization)) && info.utilization != null ? Number(info.utilization) : null;
  for (const w of Object.values(info.unifiedWindows || {})) {
    if (w && w.utilization != null && Number.isFinite(Number(w.utilization)) && (utilization == null || Number(w.utilization) > utilization)) utilization = Number(w.utilization);
  }
  return { status: info.status || null, utilization, usingOverage: !!(info.isUsingOverage || info.overageInUse) };
}

/** stream-json stdout → { j: result object, rateLimit }. The LAST rate_limit_event wins. */
export function parseStream(out = "") {
  let j = null, info = null;
  for (const l of String(out).split("\n").map((s) => s.trim()).filter(Boolean)) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o?.type === "rate_limit_event") info = o.rate_limit_info || info;
    else if (o?.type === "result") j = o;
  }
  return { j, rateLimit: rateLimitOf(info) };
}

/**
 * What one call tells the loop. → { text, utilization, hardStop, softStop, failure }
 *   hardStop: the answer must not be kept and judging ends (is_error, rate limit rejected, overage in use,
 *             fallback_credit, a provider that is not firstParty)
 *   softStop: the answer is kept, judging ends after it (utilization >= usageStop)
 *   failure : this pair failed (no result / non-zero exit), retried next run; counts toward the failure streak
 */
export function evaluateCall({ out = "", code = 0 }, { usageStop = USAGE_STOP } = {}) {
  const { j, rateLimit } = parseStream(out);
  const usage = usageOf(j);
  const utilization = rateLimit?.utilization ?? null;
  const base = { text: j ? String(j.result ?? "") : "", utilization, usage };
  if (j?.is_error) return { ...base, hardStop: "is_error" };
  if (rateLimit?.status === "rejected") return { ...base, hardStop: "rate limit rejected" };
  if (rateLimit?.usingOverage) return { ...base, hardStop: "overage in use" };
  if (usage.fallbackCredit != null) return { ...base, hardStop: "fallback_credit" };
  const fable = usage.models.find((m) => /fable/i.test(m));
  if (fable) return { ...base, hardStop: `model ${fable} is Fable, never allowed` };
  const notOpus = usage.models.find((m) => !/opus/i.test(m));
  if (notOpus) return { ...base, hardStop: `model ${notOpus} is not Opus` };
  if (usage.providers.some((p) => p !== "firstParty")) return { ...base, hardStop: `provider ${usage.providers.join(",")} is not firstParty` };
  const softStop = utilization != null && utilization >= usageStop ? `utilization ${utilization} >= ${usageStop}` : null;
  if (!j || code !== 0) return { ...base, softStop, failure: !j ? "no result in the stream" : `exit ${code}` }; // the reading counts even when the call failed
  return { ...base, softStop };
}

/** The model's answer → { ok, verdict } | { ok:false, why }. ONE strict JSON object; anything else fails. */
export function parseVerdict(text) {
  let o;
  // One JSON object; a ```json fence around it is tolerated (stripped), nothing else is.
  const t = String(text ?? "").trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, "$1");
  try { o = JSON.parse(t); } catch { return { ok: false, why: "not JSON" }; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return { ok: false, why: "not an object" };
  if (!["same", "different", "unsure"].includes(o.verdict)) return { ok: false, why: "bad verdict" };
  const c = o.confidence;
  if (typeof c !== "number" || !Number.isFinite(c) || c < 0 || c > 1) return { ok: false, why: "bad confidence" };
  if (typeof o.reason !== "string") return { ok: false, why: "no reason" };
  return { ok: true, verdict: { verdict: o.verdict, confidence: c, reason: o.reason.replace(/\s+/g, " ").trim().slice(0, 300) } };
}

/** `usage-pct` stdout/exit → { pct: highest % or null, fresh: exit 0 }. A STALE value (exit 2) still counts for the 74 % ceiling. */
export function parseUsagePct(stdout, code) {
  const pcts = [...String(stdout).matchAll(/^\s*(\d+(?:\.\d+)?)%/gm)].map((m) => Number(m[1]));
  return { pct: pcts.length ? Math.max(...pcts) : null, fresh: code === 0 };
}

export function readUsagePct(bin = USAGE_PCT_BIN) {
  const r = spawnSync(bin, [], { encoding: "utf8", timeout: 30e3 });
  return { ...parseUsagePct(r.stdout, r.status), raw: String(r.stdout || r.stderr || "").trim().split("\n")[0] };
}

/** `claude auth status` stdout → { ok, why }. Copied from dm-agent subscription.js parseLogin. Pure. */
export function parseLogin(stdout) {
  let st = null;
  try { st = JSON.parse(stdout); } catch { st = null; }
  if (!st?.loggedIn) return { ok: false, why: "claude is not logged in on this Mac mini" };
  if (st.authMethod !== "claude.ai") return { ok: false, why: `claude is logged in by ${st.authMethod}, not the claude.ai subscription` };
  if (st.apiProvider && st.apiProvider !== "firstParty") return { ok: false, why: `claude answers through ${st.apiProvider}, not the subscription` };
  return { ok: true, plan: st.planTier || st.subscriptionType || "subscription" };
}

// ── I/O ──
function findClaude() {
  if (process.env.DUP_CLAUDE_BIN) return process.env.DUP_CLAUDE_BIN;
  for (const c of [path.join(os.homedir(), ".local/bin/claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"]) if (fs.existsSync(c)) return c;
  return "claude";
}

/** Preflight: `claude auth status` (no model call). Judging does not start unless it is the claude.ai subscription. */
export function loginStatus() {
  const r = spawnSync(findClaude(), ["auth", "status"], { env: subscriptionEnv(), encoding: "utf8", timeout: 30e3 });
  if (r.error) return { ok: false, why: `claude could not be run (${r.error.message})` };
  return parseLogin(r.stdout);
}

/** One `claude -p` call. cwd = an empty temp dir. → { out, err, code, ms }. The raw stream is kept (0600) by the caller. */
export function invokeClaude({ content, sysFile, timeoutMs = 5 * 60e3 }) {
  return new Promise((resolve) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "dup-judge-"));
    const t0 = Date.now();
    let out = "", err = "";
    const child = spawn(findClaude(), claudeArgs({ sysFile }), { env: subscriptionEnv(), cwd, stdio: ["pipe", "pipe", "pipe"] });
    const done = (code) => { clearTimeout(timer); fs.rmSync(cwd, { recursive: true, force: true }); resolve({ out, err, code, ms: Date.now() - t0 }); };
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { err += e.message; done(1); });
    child.on("close", (code) => done(code ?? 1));
    child.stdin.on("error", () => {});
    child.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  });
}

function pruneRaw(dir, now) {
  try { for (const f of fs.readdirSync(dir)) { const fp = path.join(dir, f); if (now - fs.statSync(fp).mtimeMs > RAW_KEEP_MS) fs.rmSync(fp, { force: true }); } } catch { /* none yet */ }
}

const factsOf = (pid, rec, identity) => ({
  name: rec.name, brand: rec.brand, category: rec.category, price: rec.retailPrice,
  codes: [...new Set([rec.styleCodeNormalised, rec.styleCode, ...(identity[pid]?.c || [])].filter(Boolean))],
  aliases: (identity[pid]?.a || []).map((t) => t.join(" ")),
});

/**
 * Judge the shortlist in order. Stops (keeping everything judged so far) on any STOP condition.
 * deps are injectable for tests: invoke, usage, now.
 * → { judged, failed, skipped, missingImages, stopped: string|null, usagePct }
 */
export const NO_READING_STOP = 5; // calls in a row without any usage reading (usage-pct value or the call's own)
export const PAIR_FAILS_SKIP = 3;    // same photoKeys failed this often: skipped until a photo changes

export async function run({ p, log = () => {}, maxJudge = DEFAULT_MAX_JUDGE, maxMinutes = MAX_MINUTES, usageStop = USAGE_STOP,
  invoke = invokeClaude, usage = readUsagePct, login = loginStatus, now = () => Date.now() }) {
  const t0 = now();
  const products = readJson(p.products, {}) || {};
  const shortlist = readJson(p.shortlist, []) || [];
  const identity = readJson(p.identity, {}) || {};
  const judged = readJson(p.judged, {}) || {};
  const failures = readJson(p.failures, {}) || {};
  const res = { judged: 0, failed: 0, skipped: 0, missingImages: 0, stopped: null, usagePct: null };
  const stop = (why) => { res.stopped = why; log(`judge: STOP — ${why}`); return res; };

  const lg = login();
  if (!lg.ok) return stop(`login check failed: ${lg.why}: judging nothing this run`);

  const u0 = usage();
  res.usagePct = u0.pct;
  // usage-pct goes STALE when Jamie has made no call for 30 min (common at night). Then the judge measures
  // for itself: every call's own rate_limit_event must carry a utilization, or judging stops.
  let haveReading = u0.pct != null && u0.fresh !== false; // a stale value is no reading — but it still caps at 74 %
  let sinceReading = 0; // calls since the last real reading
  if (!haveReading) log(`judge: usage-pct ${u0.pct == null ? "unknown" : `stale (${u0.pct}%)`} (${u0.raw || "usage-pct failed"}): judging on each call's own rate-limit reading`);
  if (u0.pct != null && u0.pct >= usageStop * 100) return stop(`usage ${u0.pct}% >= ${usageStop * 100}%: judging nothing this run`);

  fs.mkdirSync(p.judgeRaw, { recursive: true, mode: 0o700 });
  pruneRaw(p.judgeRaw, now());
  fs.writeFileSync(p.judgeSystem, SYSTEM_PROMPT, { mode: 0o600 });

  let transportStreak = 0, sinceCheck = 0, calls = 0;
  const saveFailures = () => writeJsonAtomic(p.failures, failures);
  for (const row of shortlist) {
    const { a: pa, b: pb } = row; // never re-split the pairId
    const ra = products[pa], rb = products[pb];
    if (!ra?.photoKey || !rb?.photoKey) continue;
    const keys = [ra.photoKey, rb.photoKey];
    const same = (k) => k?.[0] === keys[0] && k?.[1] === keys[1];
    const prior = judged[row.pairId];
    if (prior && same(prior.photoKeys)) { res.skipped++; continue; }
    const fl = failures[row.pairId];
    if (fl && same(fl.photoKeys) && fl.fails >= PAIR_FAILS_SKIP) { res.skipped++; continue; }
    if (calls >= maxJudge) return stop(`reached --max-judge ${maxJudge}`);
    if (now() - t0 > maxMinutes * 60e3) return stop(`wall clock past ${maxMinutes} min`);
    if (sinceCheck >= USAGE_RECHECK_EVERY) {
      sinceCheck = 0;
      const u = usage();
      if (u.pct != null) { res.usagePct = u.pct; if (u.fresh !== false) { haveReading = true; sinceReading = 0; } }
      if (u.pct != null && u.pct >= usageStop * 100) return stop(`usage ${u.pct}% on re-check`);
    }
    let imgA, imgB;
    try {
      imgA = fs.readFileSync(path.join(p.photos, `${pa}-${ra.photoKey}.jpg`)).toString("base64");
      imgB = fs.readFileSync(path.join(p.photos, `${pb}-${rb.photoKey}.jpg`)).toString("base64");
    } catch { res.missingImages++; continue; }
    sinceCheck++; calls++;
    const content = buildJudgeContent({ a: factsOf(pa, ra, identity), b: factsOf(pb, rb, identity), imgA, imgB });
    const call = await invoke({ content, sysFile: p.judgeSystem });
    fs.writeFileSync(path.join(p.judgeRaw, `${row.pairId}.jsonl`), call.out || call.err || "", { mode: 0o600 });
    const ev = evaluateCall(call, { usageStop });
    if (ev.hardStop) return stop(ev.hardStop);
    if (ev.utilization != null) { res.usagePct = Math.round(ev.utilization * 100); haveReading = true; sinceReading = 0; } else sinceReading++;
    let failure = ev.failure || null, verdict = null;
    const transport = !!ev.failure;
    if (!failure) {
      const v = parseVerdict(ev.text);
      if (v.ok) verdict = v.verdict; else failure = v.why;
    }
    if (failure) {
      res.failed++;
      // only an unusable ANSWER counts toward the permanent skip; a transport failure (no result / non-zero exit) is not the pair's fault
      failures[row.pairId] = { fails: (same(fl?.photoKeys) ? fl.fails : 0) + (transport ? 0 : 1), lastWhy: failure, photoKeys: keys };
      saveFailures();
      log(`judge: ${row.pairId} failed: ${failure}`);
      // only TRANSPORT failures (no result / non-zero exit) count toward the streak: a model that answers badly is not an outage
      if (transport) { if (++transportStreak >= FAIL_STREAK_STOP) return stop(`${FAIL_STREAK_STOP} failures in a row`); } else transportStreak = 0;
    } else {
      transportStreak = 0;
      if (failures[row.pairId]) { delete failures[row.pairId]; saveFailures(); }
      judged[row.pairId] = { ...verdict, a: pa, b: pb, score: row.score, footwear: !!row.footwear, photoKeys: keys, at: now(), model: "opus", ms: call.ms, utilization: ev.utilization };
      writeJsonAtomic(p.judged, judged); // after every pair: a crash loses nothing
      res.judged++;
      log(`judge: ${row.pairId} → ${verdict.verdict} ${verdict.confidence}`);
    }
    // the call's answer (if it parsed) is already paid for and kept above; now the guards
    if (ev.softStop) return stop(ev.softStop);
    if (!haveReading) return stop("no usage reading from usage-pct or from the call: stopping to protect Jamie's share");
    if (sinceReading >= NO_READING_STOP) return stop(`${NO_READING_STOP} calls without a usage reading`);
  }
  log("judge: done", res);
  return res;
}
