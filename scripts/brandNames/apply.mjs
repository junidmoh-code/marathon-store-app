#!/usr/bin/env node
// [S143-BRANDNAMES] Applies an APPROVED list, or undoes one. Dry run unless --commit.
//   node scripts/brandNames/apply.mjs <approved.json> <undo-dir> [--only k1,k2] [--limit N] [--commit]
//   node scripts/brandNames/apply.mjs --undo <undo-dir> [--only k1,k2] [--commit]
// approved.json: [{ k, from, to }]. Names are re-checked against a freshly paged list of every product name first.
import { openDb, makeUndoStore, renameOne, undoOne, loadJson, saveJson } from "./rename.mjs";
import { holdsFor } from "./holds.mjs";
import { join } from "node:path";
const args = process.argv.slice(2); const commit = args.includes("--commit");
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const only = opt("--only")?.split(","); const limit = args.includes("--limit") ? Number(opt("--limit") ?? NaN) : Infinity;
if (!(limit > 0)) { console.error("--limit needs a number above 0"); process.exit(2); }
const WHO = { by: "S143-BRANDNAMES (Junid's instruction 23 Dec 2026: brand names)", uid: "s143-brandnames-admin" };
const db = openDb();

export async function allNames(database) { // narrow pages, never the whole node
  const out = {}; let after = null;
  for (;;) {
    let q = database.ref("products").orderByKey().limitToFirst(after ? 201 : 200); if (after) q = q.startAt(after);
    const rows = (await q.once("value")).val() || {}; const keys = Object.keys(rows).filter((k) => k !== after).sort();
    for (const k of keys) { const v = rows[k]; if (v && typeof v === "object") out[k] = { name: v.name, category: v.category, categoryKey: v.categoryKey, subcategory: v.subcategory }; }
    if (keys.length < 200) return out; after = keys.at(-1);
  }
}

if (opt("--undo")) {
  const dir = opt("--undo"); const before = loadJson(join(dir, "before-state.json"), {}); const last = new Map(loadJson(join(dir, "applied.json"), []).map((r) => [r.k, r]));
  let n = 0; for (const [k, r] of last) { if (only && !only.includes(k)) continue; if (n++ >= limit) break; const x = commit ? await undoOne(db, r, before[k], { ...WHO, by: "S143-BRANDNAMES undo" }) : { ok: "dry run" }; console.log(k, JSON.stringify(r.to), "->", JSON.stringify(before[k].name), JSON.stringify(x)); if (!x.ok) process.exitCode = 1; }
} else {
  const [file, dir] = args; const rows = loadJson(file, null); if (!rows || !dir || dir.startsWith("--")) { console.error("usage: apply.mjs <approved.json> <undo-dir> [--only] [--limit] [--commit]"); process.exit(2); }
  const held = holdsFor(rows, await allNames(db)); const store = makeUndoStore(dir); const res = loadJson(join(dir, "results.json"), {}); // a second run carries on where the first stopped
  const applied = new Set(Object.keys(res).filter((k) => res[k].ok)); let n = 0, bad = 0;
  for (const r of rows) {
    if (only ? !only.includes(r.k) : applied.has(r.k)) continue; if (n >= limit) break; n++;
    const x = held.has(r.k) ? { ok: false, why: held.get(r.k) } : commit ? await renameOne(db, r, { ...WHO, store }) : { ok: true, dry: true };
    if (commit && (x.ok || !res[r.k]?.ok)) { res[r.k] = x; saveJson(join(dir, "results.json"), res); }
    if (!x.ok || x.readBack === false) console.log(r.k, JSON.stringify(r.from), JSON.stringify(x));
    if (x.readBack === false && ++bad >= 1) { console.error("STOPPED: a read-back differs"); process.exitCode = 1; break; }
  }
  const v = Object.values(res); console.log({ thisRun: n, commit, appliedInAll: v.filter((x) => x.ok).length, readBackOk: v.filter((x) => x.readBack).length, refused: v.filter((x) => !x.ok).length });
}
process.exit(process.exitCode ?? 0);
