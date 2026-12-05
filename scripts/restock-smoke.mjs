#!/usr/bin/env node
// ─── RESTOCK SMOKE CHECK — is the live card still showing the restocks? ──────
// S32-RESTOCKFIX, 5 Dec 2026. On 5 Dec the Black Friday card's New Arrivals fell
// from 438 to 53 and lost every "Received again … Central now N" row: the card's
// precomputed list (bf_campaign_2026/cardIndex, rebuilt by the bfCardIndex*
// functions) was still being built by code from before #1100.
//
// READ ONLY, bounded: the stored list's head (one value), the window setting
// (one value), the receives of the last 2 days by key (limitToLast), and with
// --pid at most 30 pages of the New Arrivals tab. It writes nothing.
//
//   node scripts/restock-smoke.mjs                 → PASS / FAIL lines, exit 0 / 1
//   node scripts/restock-smoke.mjs --pid p123…     → also: that product is on the
//                                                    tab, marked "Received again"
//   node scripts/restock-smoke.mjs --json          → one JSON line (for a job)
//
// Run it after every functions deploy that touches blackFriday/, newArrivals/ or
// the bfCardIndex* functions (the Mac mini also runs it every 30 minutes:
// ~/brain/jobs/restock-guard).
import { adminRequire } from "./adminRequire.mjs";

const admin = adminRequire(import.meta.url)("firebase-admin");
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();

const MIN_FORMAT = 4;          // cardIndex FORMAT that carries the receive on each row
const DEFAULT_WINDOW = 40;     // restock.cjs DEFAULT_WINDOW_DAYS
const MAX_AGE_MIN = 45;        // the tick rebuilds a list older than 30 minutes
const RECENT_MS = 2 * 86_400_000;
const args = process.argv.slice(2);
const pidArg = args.includes("--pid") ? args[args.indexOf("--pid") + 1] : null;
const asJson = args.includes("--json");

const val = async (p) => (await db.ref(p).once("value")).val();
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s) : null; } catch { return null; } };

async function main() {
  const now = Date.now();
  const fails = [], info = {};
  const [rawHead, rawWindow] = await Promise.all([val("bf_campaign_2026/cardIndex/main/head"), val("settings/restockWindowDays")]);
  const head = parse(rawHead);
  const n = Number(rawWindow);
  const windowDays = Number.isFinite(n) && n >= 1 ? Math.min(Math.round(n), 120) : DEFAULT_WINDOW;
  if (!head) { fails.push("the card's stored list has no head"); return { fails, info }; }
  const rows = (head.first && head.first.newArrivals) || [];
  Object.assign(info, {
    builtAt: head.at ? new Date(head.at).toISOString() : null, ageMin: head.at ? Math.round((now - head.at) / 60000) : null,
    format: head.v, newArrivals: head.counts && head.counts.newArrivals, windowSetting: windowDays, windowOnCard: head.restockWindowDays || null,
    firstPageWithReceive: rows.filter((r) => r.receive).length, firstPageRestocks: rows.filter((r) => r.receive && r.receive.restock).length,
  });
  if (!(Number(head.v) >= MIN_FORMAT)) fails.push(`list format ${head.v} < ${MIN_FORMAT}: built by code without the restock rows (a bfCardIndex* function deployed from an old checkout?)`);
  if (head.restockWindowDays !== windowDays) fails.push(`card says window ${head.restockWindowDays || "none"}, setting is ${windowDays}`);
  if (info.ageMin !== null && info.ageMin > MAX_AGE_MIN) fails.push(`list is ${info.ageMin} min old (tick not rebuilding?)`);
  // A receive at Central in the last 2 days → the top of New Arrivals carries receive lines.
  const recent = await db.ref("settings/restocks").orderByKey().startAt(`t${now - RECENT_MS}`).limitToLast(50).once("value");
  info.receivesLast2Days = recent.numChildren();
  if (info.receivesLast2Days > 0 && info.firstPageWithReceive === 0) fails.push(`${info.receivesLast2Days} receives at Central in 2 days, but no row on the first page shows a receive`);
  if (pidArg) {
    let found = rows.findIndex((r) => r.pid === pidArg) >= 0 ? rows.find((r) => r.pid === pidArg) : null;
    let pos = found ? rows.indexOf(found) + 1 : null;
    for (let i = 1; !found && i < 30; i++) {
      const page = parse(await val(`bf_campaign_2026/cardIndex/main/pages/newArrivals/${i}`));
      if (!page) break;
      const j = (page.rows || []).findIndex((r) => r.pid === pidArg);
      if (j >= 0) { found = page.rows[j]; pos = i * (head.pageSize || 25) + j + 1; }
    }
    info.pid = found ? { pid: pidArg, position: pos, name: found.name, receive: found.receive || null } : { pid: pidArg, position: null };
    if (!found) fails.push(`${pidArg} is not on the New Arrivals tab`);
    else if (!(found.receive && found.receive.restock)) fails.push(`${pidArg} is on the tab but not marked Received again`);
  }
  return { fails, info };
}

main().then(({ fails, info }) => {
  if (asJson) console.log(JSON.stringify({ ok: !fails.length, fails, ...info }));
  else {
    console.log(JSON.stringify(info, null, 2));
    for (const f of fails) console.log(`FAIL ${f}`);
    if (!fails.length) console.log("PASS restock rows live on the card");
  }
  process.exit(fails.length ? 1 : 0);
}).catch((e) => { console.error(`FAIL smoke check did not run: ${e.message}`); process.exit(2); });
