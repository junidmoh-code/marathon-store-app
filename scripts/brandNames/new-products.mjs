#!/usr/bin/env node
// ─── BRAND CHECK ON NEWLY ADDED PRODUCTS — Mac mini job (S143-BRANDNAMES, Junid 23 Dec 2026) ───
// launchd com.marathon.brandnames, every 30 minutes. No staff step, no paid API, no listener, no whole-node read.
//   1. products created in the last LOOKBACK (a product id is "p" + its creation time), found in the till-search job's
//      local copy of the catalogue; only the few that need a look are read from the database, one by one;
//   2. the known-brands rules (plan.mjs) propose; the local model must read the SAME brand in the name;
//   3. holds.mjs: a name another product has, a lost code, a changed kind → not applied, written to review.jsonl;
//   4. applied through rename.mjs: old name kept in previousNames, logged, before-state on disk (undo: apply.mjs --undo).
// Ollama off, memory low, or the local catalogue copy missing/old → nothing is applied, the product waits for a later run.
//   node scripts/brandNames/new-products.mjs [--dry]
import { appendFileSync, mkdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { proposeName, brandsIn } from "./plan.mjs";
import { holdsFor } from "./holds.mjs";
import { room, readBrand, agrees } from "./localModel.mjs";
import { openDb, makeUndoStore, renameOne, loadJson, saveJson } from "./rename.mjs";
import { inAlternativesScope, needsVision } from "../../functions/lib/alt-enrich.mjs";

const HOUR = 36e5;
export const LOOKBACK_MS = 7 * 24 * HOUR;       // a product waits at most this long for the model
export const SETTLE_MS = 0.5 * HOUR;        // staff may still be typing the name
export const MAX_READ = 60, MAX_MODEL = 15, MAX_APPLY = 40;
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

async function main() {
  const dry = process.argv.includes("--dry"); const dir = join(homedir(), ".marathon", "brandnames"); mkdirSync(dir, { recursive: true });
  const log = (m) => console.log(`${new Date().toISOString()} brandnames ${m}`); const now = Date.now();
  const stFile = join(dir, "state.json"); const state = loadJson(stFile, { seen: {} });
  const review = (k, name, to, why) => { if (!dry) appendFileSync(join(dir, "review.jsonl"), JSON.stringify({ at: new Date().toISOString(), k, name, to: to || null, why }) + "\n"); log(`review ${k} ${JSON.stringify(name)} ${why}`); };
  // Every product's name, from the till-search job's local copy (kept fresh from the change log every 30 min).
  const cat = join(homedir(), ".marathon", "possearch", "state.json"); let names;
  try { if (now - statSync(cat).mtimeMs > CATALOGUE_MAX_AGE_MS) { log("the local catalogue copy is old; nothing applied"); return; } names = loadJson(cat, {}).products; } catch { names = null; }
  if (!names || Object.keys(names).length < 5000) { log("no usable local catalogue copy; nothing applied"); return; }
  const db = openDb();
  const fresh = Object.keys(names).filter((k) => /^p\d{13}/.test(k) && Number(k.slice(1, 14)) >= now - LOOKBACK_MS);
  const wanted = fresh.filter((k) => firstLook(k, names[k], state.seen[k], now).do === "ask")
    .sort((x, y) => !!proposeName(names[y].name) - !!proposeName(names[x].name)).slice(0, MAX_READ);
  const rows = {}; for (const k of wanted) { const v = (await db.ref(`products/${k}`).once("value")).val(); if (v) rows[k] = v; }
  const products = { ...names, ...rows }; const ask = []; let waiting = 0;
  for (const [k, p] of Object.entries(rows)) { const f = firstLook(k, p, state.seen[k], now); if (f.do === "ask") ask.push({ k, p, plan: f.plan }); else if (f.do === "wait") waiting++; else state.seen[k] = { name: p?.name ?? null, at: now }; }
  ask.sort((a, b) => !!b.plan - !!a.plan); // corrections first
  const good = []; let asked = 0;
  for (const x of ask) {
    if (asked >= MAX_MODEL) break; const r = await room(); if (!r.ok) { log(`model not asked: ${r.why}; ${ask.length - asked} wait`); break; }
    let a; try { a = await readBrand(x.p.name); } catch (e) { log(`model failed: ${e.message}; tries later`); break; }
    asked++; const v = verdict(x.plan, a); if (v.apply) good.push({ k: x.k, from: x.p.name, to: x.plan.to }); else { if (v.note) review(x.k, x.p.name, x.plan?.to, v.note); state.seen[x.k] = { name: x.p.name, at: now }; }
  }
  // Holds look at every proposal of this run together, so two new products can never end up with one name.
  const held = holdsFor(ask.filter((x) => x.plan).map((x) => ({ k: x.k, from: x.p.name, to: x.plan.to })), products);
  const store = makeUndoStore(join(dir, "undo")); let applied = 0;
  for (const g of good.slice(0, MAX_APPLY)) {
    const p = rows[g.k]; const web = (await db.ref(`shopify_publish/${g.k}`).once("value")).val();
    if (held.has(g.k)) { review(g.k, g.from, g.to, held.get(g.k)); state.seen[g.k] = { name: g.from, at: now }; continue; }
    // The website title: never one that follows this name. Not decided yet → a later run (it is not marked as seen).
    if (web && !web.cleanName && (web.liveState === "on" || web.desiredState === "on")) { log(`wait ${g.k}: its website title is not set yet`); continue; }
    if (inAlternativesScope(p) && needsVision(p, (await db.ref(`product_attributes/${g.k}`).once("value")).val())) { log(`wait ${g.k}: a rename now would start a paid photo read`); continue; }
    if (dry) { log(`would rename ${g.k} ${JSON.stringify(g.from)} -> ${JSON.stringify(g.to)}`); continue; }
    const r = await renameOne(db, g, { by: "S143-BRANDNAMES new-product brand check", uid: "s143-brandnames-job", store });
    log(`${r.ok ? "renamed" : "not renamed"} ${g.k} ${JSON.stringify(g.from)} -> ${JSON.stringify(g.to)} ${JSON.stringify(r)}`);
    if (r.ok) applied++; else review(g.k, g.from, g.to, r.why);
    state.seen[g.k] = { name: r.ok ? g.to : g.from, at: now }; if (!dry) saveJson(stFile, state);
    if (r.readBack === false) { review(g.k, g.from, g.to, "READ-BACK DIFFERS"); break; }
  }
  for (const [k, s] of Object.entries(state.seen)) if (now - s.at > 2 * LOOKBACK_MS) delete state.seen[k];
  if (!dry) saveJson(stFile, state);
  log(`new in 7 days ${fresh.length}, read ${Object.keys(rows).length}, just added ${waiting}, to ask ${ask.length}, asked ${asked}, renamed ${applied}`);
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  setTimeout(() => { console.log("brandnames ran 10 minutes; stopped"); process.exit(3); }, 10 * 60e3).unref();
  main().then(() => process.exit(0), (e) => { console.error(`${new Date().toISOString()} brandnames failed: ${e.message}`); process.exit(1); });
}
