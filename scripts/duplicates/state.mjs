// [S127-DUPLICATES] State directory, atomic JSON, lock, logging. STATE lives OUTSIDE the repo.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const stateDir = () => process.env.DUP_STATE_DIR || path.join(os.homedir(), ".marathon-duplicates");

export function paths(dir = stateDir()) {
  return {
    dir,
    products: path.join(dir, "products.json"), cursor: path.join(dir, "cursor.json"),
    photos: path.join(dir, "photos"), emb: path.join(dir, "emb"),
    rows: path.join(dir, "emb", "rows.json"), dino: path.join(dir, "emb", "dino.npy"), colour: path.join(dir, "emb", "colour.npy"),
    shortlistInput: path.join(dir, "shortlist-input.json"), pairs: path.join(dir, "pairs.json"),
    shortlist: path.join(dir, "shortlist.json"), identity: path.join(dir, "identity.json"),
    judged: path.join(dir, "judged.json"), runs: path.join(dir, "runs.jsonl"), logs: path.join(dir, "logs"),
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

/** tmp + rename, so a reader never sees half a file. */
export function writeJsonAtomic(file, value, mode = 0o644) {
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(value), { mode });
  fs.renameSync(tmp, file);
}

export const LOCK_STALE_MS = 6 * 3600e3;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** → true when taken, false when a live (non-stale) lock exists. */
export function takeLock(file, now = Date.now()) {
  const cur = readJson(file);
  if (cur && Number.isFinite(cur.pid) && now - Number(cur.at) < LOCK_STALE_MS && alive(cur.pid) && cur.pid !== process.pid) return false;
  fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: now }));
  return true;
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
