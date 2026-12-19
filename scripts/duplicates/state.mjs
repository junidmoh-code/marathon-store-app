// [S127-DUPLICATES] State directory, atomic JSON, lock, logging. STATE lives OUTSIDE the repo.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const stateDir = () => process.env.DUP_STATE_DIR || path.join(os.homedir(), ".marathon-duplicates");

export function paths(dir = stateDir()) {
  return {
    dir,
    products: path.join(dir, "products.json"), cursor: path.join(dir, "cursor.json"),
    photos: path.join(dir, "photos"), emb: path.join(dir, "emb"),
    rows: path.join(dir, "emb", "rows.json"), dino: path.join(dir, "emb", "dino.npy"), colour: path.join(dir, "emb", "colour.npy"),
    shortlistInput: path.join(dir, "shortlist-input.json"), pairs: path.join(dir, "pairs.json"),
    shortlist: path.join(dir, "shortlist.json"), identity: path.join(dir, "identity.json"),
    judged: path.join(dir, "judged.json"), failures: path.join(dir, "failures.json"), runs: path.join(dir, "runs.jsonl"), logs: path.join(dir, "logs"),
    judgeRaw: path.join(dir, "judge-raw"), judgeSystem: path.join(dir, "judge-system.txt"),
    published: path.join(dir, "published.json"), lock: path.join(dir, "lock"),
  };
}

export function ensureDirs(p) {
  for (const d of [p.dir, p.photos, p.emb, p.logs]) fs.mkdirSync(d, { recursive: true });
}

export function readJson(file, fallback = null) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; }
}

/** → { exists, value }. THROWS when the file exists but cannot be read or parsed (a read failure must never look like "empty"). */
export function readJsonStrict(file) {
  let txt;
  try { txt = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return { exists: false, value: null }; throw e; }
  try { return { exists: true, value: JSON.parse(txt) }; } catch (e) { throw new Error(`${path.basename(file)} exists but cannot be parsed: ${e.message}`); }
}

/** tmp + rename, so a reader never sees half a file. */
export function writeJsonAtomic(file, value, mode = 0o644) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value), { mode });
  fs.renameSync(tmp, file);
}

export const LOCK_MAX_AGE_MS = 12 * 3600e3;
/** The process probe (injectable for tests): is the pid alive, and what is its start time (`ps -o lstart=`)? */
export const defaultProbe = {
  alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } },
  lstart(pid) { const r = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 5e3 }); return r.status === 0 ? String(r.stdout).trim() || null : null; },
};

/** A lock is live only if its pid is alive AND that pid started when the lock says (pid reuse), and it is under 12 h old. */
export function lockIsLive(cur, now, probe = defaultProbe) {
  if (!cur || !Number.isFinite(cur.pid)) return false;
  if (now - Number(cur.startedAt ?? cur.at) > LOCK_MAX_AGE_MS) return false;
  if (!probe.alive(cur.pid)) return false;
  if (!cur.lstart) return true;
  const now_ = probe.lstart(cur.pid);
  return now_ == null ? true : now_ === cur.lstart; // `ps` failed or timed out while the pid is alive: assume LIVE, never steal
}

/** Atomic create (O_EXCL). → true when taken, false when a live run holds it. */
export function takeLock(file, now = Date.now(), probe = defaultProbe) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: now, lstart: probe.lstart(process.pid) }));
      fs.closeSync(fd);
      return true;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const cur = readJson(file);
    if (cur && Number.isFinite(cur.pid)) {
      if (lockIsLive(cur, now, probe)) return false;
    } else {
      let age = 0;
      try { age = now - fs.statSync(file).mtimeMs; } catch { /* vanished: retry */ }
      if (age < 60e3) return false; // being written right now
    }
    try { fs.unlinkSync(file); } catch { /* someone else removed it */ }
  }
  return false;
}
export function releaseLock(file) {
  const cur = readJson(file);
  if (cur && cur.pid === process.pid) { try { fs.unlinkSync(file); } catch { /* gone */ } }
}

export function makeLogger(p, tag = "run") {
  fs.mkdirSync(p.logs, { recursive: true });
  const file = path.join(p.logs, `${tag}-${new Date().toISOString().slice(0, 10)}.log`);
  return (...a) => {
    const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`;
    console.log(line);
    try { fs.appendFileSync(file, `${line}\n`); } catch { /* logging must never stop a run */ }
  };
}
