// Weekly model-photo plan: 5 feed (18:30) + 5 story (12:30), Mon/Tue/Thu/Fri/Sat, re-using pictures
// already made. NO image generation, NO model call. functions/lib/social-weekly.cjs has the rules.
//   node scripts/social/weekly-model-plan.mjs            dry run: prints what it would queue
//   node scripts/social/weekly-model-plan.mjs --write    queue them (approved) — only what is missing
// Tops the queue up to the next 2 posting days; idempotent per format and SAST day.
import { createRequire } from "node:module";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const weekly = require("./lib/social-weekly.cjs");
const { loadCandidatesByPid } = require("./lookbook/load.cjs");
admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const WRITE = process.argv.includes("--write");
const nowMs = Date.now();

// Bounded reads only: the newest 400 queue records (keys are time-ordered push ids).
const recent = (await db.ref("social_posts").orderByKey().limitToLast(400).once("value")).val() || {};
const dayOf = (ms) => new Date(ms + 7200000).toISOString().slice(0, 10);
const haveDay = { feed: new Set(), story: new Set() };   // any status: a discarded post is not re-made
const sources = [], busy = new Map();
for (const [id, rec] of Object.entries(recent)) {
  const s = weekly.sourceFrom(id, rec); if (s) sources.push(s);
  for (const p of rec.products || []) if (p && p.pid) {
    const at = rec.status === "posted" ? Number(rec.postedAt) || 0 : Number(rec.scheduledAt) || 0;
    if (at > (busy.get(p.pid) || 0) && ["posted", "approved", "draft", "posting"].includes(rec.status)) busy.set(p.pid, at);
  }
}
for (const rec of Object.values(recent).filter((r) => r.generatedBy === weekly.GENERATED_BY)) if (haveDay[rec.format] && Number(rec.scheduledAt)) haveDay[rec.format].add(dayOf(Number(rec.scheduledAt)));
const slots = weekly.weekSlots(nowMs, 2)   // only the next 2 posting days: stock is checked at queue time
  .filter((s) => !(haveDay.feed.has(s.day) && haveDay.story.has(s.day)));
if (!slots.length) { console.log("plan: next 2 posting days already queued — nothing to add"); process.exit(0); }

const cands = await loadCandidatesByPid(db, [...new Set(sources.map((s) => s.pid))], { nowMs });
const live = new Map((cands || []).map((c) => [c.pid, c]));
const picks = weekly.pickSources(sources, live, busy, slots, nowMs);
console.log(`plan: ${sources.length} reusable model photos, ${live.size} still live and in stock, ${slots.length} slot day(s) open, ${picks.length} filled`);
if (picks.length < slots.length) console.error(`plan: SHORT by ${slots.length - picks.length} day(s) — not enough in-stock model photos not used in ${weekly.RECENT_DAYS} days`);
const updates = {};
for (const p of picks) {
  const [feed, story] = weekly.buildRecords(p, live.get(p.source.pid), nowMs);
  for (const rec of [feed, story]) {
    if (haveDay[rec.format].has(p.slot.day)) continue;     // write only the missing format
    const key = db.ref("social_posts").push().key;
    updates[`social_posts/${key}`] = rec;
    console.log(`  ${p.slot.day} ${rec.format.padEnd(5)} ${new Date(rec.scheduledAt + 7200000).toISOString().slice(11, 16)}  ${p.source.pid}  ${rec.caption}`);
  }
}
if (WRITE && Object.keys(updates).length) { await db.ref().update(updates); console.log(`queued ${Object.keys(updates).length} posts`); }
else console.log(WRITE ? "nothing to write" : "dry run — nothing written (use --write)");
process.exit(0);
