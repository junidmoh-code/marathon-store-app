// [S127-DUPLICATES] Step 4 shell — python does the cosine maths, node applies the signals (lib.mjs buildShortlist).
import { createRequire } from "node:module";
import { runPython } from "./pyenv.mjs";
import { DINO_MIN, SCORE_MIN, buildShortlist, isEligible, siblingPairSet } from "./lib.mjs";
import { readJson, writeJsonAtomic } from "./state.mjs";

// The app's own fold of /label_aliases + /style_code_index into { pid: { c: [codes], a: [[tokens]] } }.
const { buildIdentityMap } = createRequire(import.meta.url)("../../functions/lib/label-identity.cjs");

export async function run({ rtdb, p, log = () => {}, dinoMin = DINO_MIN, scoreMin = SCORE_MIN }) {
  const products = readJson(p.products, {}) || {};
  const eligible = Object.fromEntries(Object.entries(products).filter(([, r]) => isEligible(r)).map(([pid, r]) => [pid, r.photoKey]));
  writeJsonAtomic(p.shortlistInput, eligible);
  const py = await runPython("shortlist.py", [p.dir, String(dinoMin)]);
  if (py.code !== 0) throw new Error(`shortlist.py failed (exit ${py.code}): ${py.err.trim().split("\n").slice(-3).join(" | ").slice(0, 400)}`);
  const pairs = readJson(p.pairs, []);
  // small nodes, read once per run (same as the identity callable): ~150 KB together
  const [aliases, styleIndex, dismissed] = await Promise.all([rtdb.get("label_aliases"), rtdb.get("style_code_index"), rtdb.get("config/duplicates/dismissed")]);
  const identity = buildIdentityMap(aliases, styleIndex);
  const { shortlist, drops } = buildShortlist({ pairs, products, identity, siblings: siblingPairSet(styleIndex), dismissed, scoreMin });
  writeJsonAtomic(p.shortlist, shortlist);
  // identity for the shortlisted pids only: the judge shows their codes / aliases without reading Firebase again
  const ids = {};
  for (const r of shortlist) for (const pid of [r.a, r.b]) if (identity[pid]) ids[pid] = identity[pid];
  writeJsonAtomic(p.identity, ids);
  const res = { eligible: Object.keys(eligible).length, candidatePairs: pairs.length, shortlisted: shortlist.length,
    shortlistedFootwear: shortlist.filter((r) => r.footwear).length, drops, ...(py.last || {}) };
  log("shortlist: done", res);
  return res;
}
