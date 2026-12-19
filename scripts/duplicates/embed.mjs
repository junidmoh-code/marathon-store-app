// [S127-DUPLICATES] Step 3 shell — runs embed.py. Exit 3 from python = memory pressure: the run stops cleanly.
import { runPython } from "./pyenv.mjs";

export async function run({ p, log = () => {} }) {
  const r = await runPython("embed.py", [p.dir], { onErr: (s) => log(`embed.py: ${s.trim()}`) });
  if (r.code === 3) return { stopped: "memory", ...(r.last || {}) };
  if (r.code !== 0) throw new Error(`embed.py failed (exit ${r.code}): ${r.err.trim().split("\n").slice(-3).join(" | ").slice(0, 400)}`);
  log("embed: done", r.last);
  return r.last || {};
}
