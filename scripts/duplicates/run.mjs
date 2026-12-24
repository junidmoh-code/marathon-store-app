#!/usr/bin/env node
// [S127-DUPLICATES] The nightly entry: lock → collect → photos → embed → shortlist → judge (budget) → publish → runs.jsonl → unlock.
// Flags: --no-judge  --no-publish  --max-judge N  --dry-run  --only-step X  --limit N (collect smoke runs)
//   --dino-min X (default 0.80)  --score-min X (default 0.80): the shortlist thresholds
//   --only-step: collect | photos | embed | shortlist | judge | publish. Any failing step stops the run, exit 1 (publish never runs).
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { ensureDirs, makeLogger, paths, releaseLock, takeLock } from "./state.mjs";

export const STEPS = ["collect", "photos", "embed", "shortlist", "judge", "publish"];

export function parseArgs(argv) {
  const f = { noJudge: false, noPublish: false, dryRun: false, maxJudge: null, only: null, limit: null, dinoMin: null, scoreMin: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--no-judge") f.noJudge = true;
    else if (a === "--no-publish") f.noPublish = true;
    else if (a === "--dry-run") f.dryRun = true;
    else if (a === "--max-judge") f.maxJudge = Number(argv[++i]);
    else if (a === "--limit") f.limit = Number(argv[++i]);
    else if (a === "--dino-min") f.dinoMin = Number(argv[++i]);
    else if (a === "--score-min") f.scoreMin = Number(argv[++i]);
    else if (a === "--only-step") { f.only = argv[++i]; if (!f.only || f.only.startsWith("--")) throw new Error("--only-step needs a step name"); }
    else throw new Error(`unknown flag ${a}`);
  }
  if (f.dryRun) f.noJudge = true; // a dry run never spends the subscription
  if (f.only === "publish" && f.noPublish) throw new Error("--only-step publish cannot be combined with --no-publish");
  if (f.only && !STEPS.includes(f.only)) throw new Error(`--only-step must be one of ${STEPS.join(", ")}`);
  for (const k of ["dinoMin", "scoreMin"]) if (f[k] != null && !(f[k] > 0 && f[k] <= 1.2)) throw new Error(`--${k === "dinoMin" ? "dino-min" : "score-min"} needs a number in (0, 1.2]`);
  for (const k of ["maxJudge", "limit"]) if (f[k] != null && !(f[k] > 0)) throw new Error(`--${k === "maxJudge" ? "max-judge" : "limit"} needs a positive number`);
  return f;
}

/** Which steps run for these flags. */
export function plan(f) {
  if (f.only) return f.only === "judge" && f.noJudge ? [] : [f.only];
  return STEPS.filter((s) => !(s === "judge" && f.noJudge) && !(s === "publish" && f.noPublish));
}

async function main() {
  const f = parseArgs(process.argv.slice(2));
  const p = paths();
  ensureDirs(p);
  const log = makeLogger(p);
  if (!takeLock(p.lock)) { log("run: another run holds the lock — exiting"); return 0; }
  const t0 = Date.now();
  const summary = { at: new Date(t0).toISOString(), flags: f, steps: {}, status: "ok" };
  let rtdb = null;
  const getRtdb = async () => (rtdb ||= (await import("./fb.mjs")).makeRtdb());
  try {
    for (const step of plan(f)) {
      const s0 = Date.now();
      log(`── ${step}`);
      let res;
      if (step === "collect") res = (await import("./collect.mjs")).run({ rtdb: await getRtdb(), p, log, limit: f.limit });
      else if (step === "photos") res = (await import("./photos.mjs")).run({ p, log });
      else if (step === "embed") res = (await import("./embed.mjs")).run({ p, log });
      else if (step === "shortlist") res = (await import("./shortlist.mjs")).run({ rtdb: await getRtdb(), p, log, ...(f.dinoMin ? { dinoMin: f.dinoMin } : {}), ...(f.scoreMin ? { scoreMin: f.scoreMin } : {}) });
      else if (step === "judge") res = (await import("./judge.mjs")).run({ p, log, ...(f.maxJudge ? { maxJudge: f.maxJudge } : {}) });
      else res = (await import("./publish.mjs")).run({ rtdb: await getRtdb(), p, log, dryRun: f.dryRun, status: summary.steps.judge?.stopped || "ok" });
      res = await res;
      summary.steps[step] = { ms: Date.now() - s0, ...res };
      if (step === "embed" && res?.stopped === "memory") { summary.status = "stopped-memory"; log("run: memory pressure — stopping cleanly, nothing published"); process.exitCode = 3; break; }
    }
  } catch (e) {
    summary.status = "failed";
    summary.error = String(e?.message || e).slice(0, 500);
    log(`run: FAILED — ${summary.error}`);
    process.exitCode = 1;
  } finally {
    summary.ms = Date.now() - t0;
    try { fs.appendFileSync(p.runs, `${JSON.stringify(summary)}\n`); } catch { /* the log must not fail the run */ }
    releaseLock(p.lock);
    try { await rtdb?.admin?.app?.().delete(); } catch { /* exit anyway */ }
  }
  return process.exitCode || 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main().then((c) => process.exit(c || 0));
