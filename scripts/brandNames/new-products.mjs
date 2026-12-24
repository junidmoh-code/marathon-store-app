#!/usr/bin/env node
// ─── BRAND CHECK ON NEWLY ADDED PRODUCTS — Mac mini job (S143-BRANDNAMES, Junid 23 Dec 2026) ───
// launchd com.marathon.brandnames, every 30 minutes. No staff step, no paid API, no listener, no whole-node read.
//   1. products created in the last LOOKBACK (a product id is "p" + its creation time), found in the till-search job's
//      local copy of the catalogue; only the few that need a look are read from the database, one by one;
//   2. the known-brands rules (plan.mjs) propose; a wording proven on 23 Dec goes ahead (clear.mjs),
//      for any other the local model must read the SAME brand in the name;
//   3. holds.mjs: a name another product has, a lost code, a changed kind → not applied, written to review.jsonl;
//   4. applied through rename.mjs: old name kept in previousNames, logged, before-state on disk (undo: apply.mjs --undo).
// Ollama off, memory low or Jamie busy → the doubtful names wait for a later run. The local catalogue copy missing/old → nothing is applied.
//   node scripts/brandNames/new-products.mjs [--dry]
import { appendFileSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { proposeName, brandsIn } from "./plan.mjs";
import { holdsFor } from "./holds.mjs";
import { isClear } from "./clear.mjs";
import { roomSoon, readBrand, noteOwnCall, agrees } from "./localModel.mjs";
import { openDb, makeUndoStore, renameOne, guard, loadJson, saveJson } from "./rename.mjs";

const HOUR = 36e5;
export const LOOKBACK_MS = 7 * 24 * HOUR;       // a product waits at most this long for the model
export const SETTLE_MS = 0.5 * HOUR;        // staff may still be typing the name
export const MAX_READ = 60, MAX_MODEL = 6, MAX_APPLY = 40, MAX_FAILS = 3;
export const CATALOGUE_MAX_AGE_MS = 3 * HOUR;

/** What to do with one new product, before the model is asked. Pure. → { do: "skip"|"wait"|"ask", why, plan? } */
export function firstLook(pid, p, seen, nowMs) {
  const created = Number(String(pid).match(/^p(\d{13})/)?.[1]);
  if (!p || !p.name || p.deactivated || p.mergedInto || p.category === "Price Products" || !created) return { do: "skip", why: "not a product to name" };
  if (seen?.name === p.name) return { do: "skip", why: "already looked at" };
  if ((p.previousNames || []).length) return { do: "skip", why: "already renamed once; a person's choice stands" };
  if (nowMs - created < SETTLE_MS) return { do: "wait", why: "just added" };
  const plan = proposeName(p.name); if (plan) return { do: "ask", plan };
  return brandsIn(p.name).length ? { do: "skip", why: "brand is right" } : { do: "ask", plan: null };
}
/** After the model answered. Pure. → { apply, note } */
export function verdict(plan, answer) {
  if (!plan) return { apply: false, note: answer.brand ? `model reads a brand the list does not know: ${answer.brand} (written "${answer.written}")` : null };
  return agrees(plan.brand, answer.brand) ? { apply: true, note: null } : { apply: false, note: `list says ${plan.brand}, model says ${answer.brand || "no brand"}` };
}

/** Bring the local names up to date from the change log (bounded). → false when it cannot be made current. */
export async function catchUp(db, names, cursor) {
  if (!cursor) return false; let at = cursor;
  for (let page = 0; page < 8; page++) {
    const rows = (await db.ref("mirror_changes").orderByKey().startAt(at).limitToFirst(501).once("value")).val() || {};
    const keys = Object.keys(rows).filter((k) => k !== at).sort();
    const pids = [...new Set(keys.map((k) => rows[k]).filter((r) => r?.n === "products" && /^[A-Za-z0-9_-]+$/.test(r.k || "")).map((r) => r.k))];
    for (const k of pids) { const n = (await db.ref(`products/${k}/name`).once("value")).val(); if (n) names[k] = { ...names[k], name: n }; else delete names[k]; }
    if (keys.length < 500) return true; at = keys.at(-1);
  }
  return false; // too far behind: another run
}

async function main() {
  const dry = process.argv.includes("--dry"); const dir = join(homedir(), ".marathon", "brandnames"); mkdirSync(dir, { recursive: true });
  const log = (m) => console.log(`${new Date().toISOString()} brandnames ${m}`); const now = Date.now();
  const stFile = join(dir, "state.json"); const state = { seen: {}, waiting: {}, fails: {}, ...loadJson(stFile, {}) };
  const save = () => { if (!dry) saveJson(stFile, state); };
  const review = (k, name, to, why) => { if (!dry) appendFileSync(join(dir, "review.jsonl"), JSON.stringify({ at: new Date().toISOString(), k, name, to: to || null, why }) + "\n"); log(`review ${k} ${JSON.stringify(name)} ${why}`); };
  const done = (k, name) => { state.seen[k] = { name, at: now }; delete state.waiting[k]; delete state.fails[k]; };
  // Every product's name, from the till-search job's local copy (kept fresh from the change log every 30 min).
  const cat = join(homedir(), ".marathon", "possearch", "state.json"); let copy = null;
  try { if (now - statSync(cat).mtimeMs > CATALOGUE_MAX_AGE_MS) { log("the local catalogue copy is old; nothing applied"); return; } copy = loadJson(cat, null); } catch { /* unreadable: below */ }
  const names = copy?.products;
  if (!names || Object.keys(names).length < 5000) { log("no usable local catalogue copy; nothing applied"); return; }
  const db = openDb(); const inWindow = (k) => /^p\d{13}/.test(k) && Number(k.slice(1, 14)) >= now - LOOKBACK_MS;
  for (const [k, w] of Object.entries(state.waiting)) if (names[k]?.name !== w.name) delete state.waiting[k]; else if (!inWindow(k)) { review(k, w.name, w.to, `not decided within 7 days: ${w.why}`); delete state.waiting[k]; delete state.fails[k]; }
  const fresh = Object.keys(names).filter(inWindow);
  const wanted = fresh.filter((k) => firstLook(k, names[k], state.seen[k], now).do === "ask")
    .sort((x, y) => !!state.waiting[x] - !!state.waiting[y] || !!proposeName(names[y].name) - !!proposeName(names[x].name) || (state.fails[x] || 0) - (state.fails[y] || 0)).slice(0, MAX_READ);
  const ask = []; let waiting = 0;
  for (const k of wanted) {
    const p = (await db.ref(`products/${k}`).once("value")).val(); if (!p) continue;
    const f = firstLook(k, p, state.seen[k], now); if (f.do === "skip") { done(k, p.name ?? null); continue; } if (f.do !== "ask") continue;
    // Renamed or undone before (both are logged): a person's choice stands, and an undo is never redone.
    if (f.plan && (await db.ref(`product_name_log/${k}`).limitToFirst(1).once("value")).exists()) { done(k, p.name); continue; }
    // Not possible yet (website title, paid photo read): it waits without using a turn at the model.
    const stop = f.plan ? await guard(db, k, p) : null; if (stop) { state.waiting[k] = { name: p.name, to: f.plan.to, why: stop }; waiting++; continue; }
    ask.push({ k, p, plan: f.plan });
  }
  const good = []; let asked = 0, failed = 0, answered = 0; const unread = [];
  for (const x of ask) if (x.plan && isClear(x.p.name, x.plan)) { x.answered = x.clear = true; good.push({ k: x.k, from: x.p.name, to: x.plan.to }); }
  const byList = good.length;
  for (const x of ask) {
    if (x.clear) continue;
    if (asked >= MAX_MODEL || failed >= 3 || Date.now() - now > 6 * 60e3) break; // well inside the 10-minute limit of a run
    const r = await roomSoon(); if (!r.ok) { log(`model not asked: ${r.why}`); break; }
    let a; asked++;
    try { a = await readBrand(x.p.name, { keepS: r.keepS }); await noteOwnCall(); } catch (e) {
      failed++; unread.push(x); log(`model failed on ${x.k}: ${e.message}`); continue;
    }
    x.answered = true; answered++; const v = verdict(x.plan, a);
    if (v.apply) good.push({ k: x.k, from: x.p.name, to: x.plan.to }); else { if (v.note) review(x.k, x.p.name, x.plan?.to, v.note); done(x.k, x.p.name); }
  }
  // A failure counts against the NAME only when the model answered others in this run; otherwise the model is what failed.
  if (answered) for (const x of unread) { state.fails[x.k] = (state.fails[x.k] || 0) + 1; if (state.fails[x.k] >= MAX_FAILS) { review(x.k, x.p.name, x.plan?.to, "the model could not read this name"); done(x.k, x.p.name); } }
  for (const g of good) state.waiting[g.k] = { name: g.from, to: g.to, why: "agreed, not written yet" };
  for (const x of ask) if (x.plan && !x.answered && !state.seen[x.k]) state.waiting[x.k] = { name: x.p.name, to: x.plan.to, why: "the local model had no room" };
  save(); let applied = 0;
  if (good.length && !(await catchUp(db, names, copy.cursor))) { log("the change log is too far ahead of the local names; applied on a later run"); return; }
  for (const x of ask) names[x.k] = x.p;
  // Holds look at every proposal of this run together, so two new products can never end up with one name.
  const held = holdsFor(ask.filter((x) => x.plan).map((x) => ({ k: x.k, from: x.p.name, to: x.plan.to })), names);
  const store = makeUndoStore(join(dir, "undo"));
  for (const g of good.slice(0, MAX_APPLY)) {
    if (held.has(g.k)) { review(g.k, g.from, g.to, held.get(g.k)); done(g.k, g.from); continue; }
    if (dry) { log(`would rename ${g.k} ${JSON.stringify(g.from)} -> ${JSON.stringify(g.to)}`); continue; }
    const r = await renameOne(db, g, { by: "S143-BRANDNAMES new-product brand check", uid: "s143-brandnames-job", store });
    log(`${r.ok ? "renamed" : "not renamed"} ${g.k} ${JSON.stringify(g.from)} -> ${JSON.stringify(g.to)} ${JSON.stringify(r)}`);
    if (r.ok) { applied++; done(g.k, g.to); } else if (r.wait) state.waiting[g.k] = { name: g.from, to: g.to, why: r.why }; else { review(g.k, g.from, g.to, r.why); done(g.k, g.from); }
    save(); if (r.readBack === false) { review(g.k, g.from, g.to, "READ-BACK DIFFERS"); break; }
  }
  for (const [k, s] of Object.entries(state.seen)) if (now - s.at > 2 * LOOKBACK_MS) delete state.seen[k];
  save(); log(`new in 7 days ${fresh.length}, looked at ${wanted.length}, waiting ${waiting}, decided by the list ${byList}, asked the model ${asked}, renamed ${applied}`);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  setTimeout(() => { console.log("brandnames ran 10 minutes; stopped"); process.exit(3); }, 10 * 60e3).unref();
  main().then(() => process.exit(0), (e) => { console.error(`${new Date().toISOString()} brandnames failed: ${e.message}`); process.exit(1); });
}
