// [S127-DUPLICATES] Run a script with Jamie's venv python (READ-ONLY use: never pip install into it).
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

export const VENV_PYTHON = process.env.DUP_PYTHON || path.join(os.homedir(), "marathon-dm-agent/.venv/bin/python");
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** → { code, out, err, last: parsed last stdout JSON line | null } */
export function runPython(script, args, { timeoutMs = 3 * 3600e3, onErr = () => {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(VENV_PYTHON, ["-I", path.join(HERE, script), ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => { err += d; onErr(String(d)); });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: 1, out, err: `${err}${e.message}`, last: null }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      let last = null;
      for (const l of out.trim().split("\n").reverse()) { try { last = JSON.parse(l); break; } catch { /* next */ } }
      resolve({ code, out, err, last });
    });
  });
}
