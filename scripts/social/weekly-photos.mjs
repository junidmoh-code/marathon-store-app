// Weekly social from existing generated photos (functions/lib/social-weekly.cjs has the rules).
// Run by launchd 5 min before each slot:  --format story (12:25)  /  --format feed (18:25).
//   node scripts/social/weekly-photos.mjs --format feed             queue the due slot's post
//   node scripts/social/weekly-photos.mjs --preview 3 [--out dir]   dry run: next 3 posts, nothing written
// NO image generation, NO model call. The price is read from the live storefront at run time.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { stampForPost } from "../photoNumber/stamp.mjs";
import { socialRegion } from "../photoNumber/social.mjs";
import { numberExif, numberOn } from "../photoNumber/pill.mjs";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const sharp = require("sharp");
const w = require("./lib/social-weekly.cjs");
const { loadCandidatesByPid } = require("./lookbook/load.cjs");
const { STORAGE_BUCKET } = require("./lib/photo-scope.cjs");
admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const err = (...a) => console.error(new Date().toISOString(), ...a);
const ROOT = "social_weekly";

/** Unused "done" items, read lazily in pid order (point reads), until `want` qualify; status re-checked. */
async function loadPhotos(used, want = 30) {
  const keys = Object.keys((await db.ref("new_arrivals/by_status/done").limitToFirst(5000).once("value")).val() || {}).filter((k) => !used.has(k)).sort();
  const out = [];
  for (let i = 0; i < keys.length && out.length < want; i += 20) {
    await Promise.all(keys.slice(i, i + 20).map(async (pid) => {
      const [st, url, cat] = await Promise.all(["status", "generatedUrl", "categoryKey"].map((f) => db.ref(`new_arrivals/items/${pid}/${f}`).once("value").then((s) => s.val())));
      if (st === "done" && typeof url === "string" && url) out.push({ pid, url, cat: cat || "" });
    }));
  }
  return out;
}

async function fetchPrice(handle) {
  try {
    const r = await fetch(`https://marathonclub.co.za/products/${encodeURIComponent(handle)}.js`, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { price: null, why: `storefront ${r.status}` };
    const body = await r.json(), range = w.livePriceRange(body), p = range && range.from, title = w.liveTitle(body);
    if (!title) return { price: null, why: "no storefront title" };
    return p ? { price: p, priceTo: range.to, title } : { price: null, why: "no available priced variant" };
  } catch (e) { return { price: null, why: `price unreadable: ${String(e.message).slice(0, 60)}` }; }
}

/** The product's label number on a copy (scripts/photoNumber, Junid 17 Dec 2026). Any trouble: the same bytes, `stamped` false. */
const numbered = async (bytes, pid, region = null) => stampForPost({ db, sharp, bytes, pid, channel: "social", region,
  modules: fileURLToPath(new URL("../../functions", import.meta.url)), log });

/** Blurred full-bleed background + the whole photo contained: nothing is cropped, no text added (front: the copy with its number). */
async function compose(buf, format, front = buf) {
  const [W, H] = format === "story" ? [1080, 1920] : [1080, 1350];
  const bg = await sharp(buf).rotate().resize(W, H, { fit: "cover" }).blur(40).modulate({ brightness: 0.8 }).toBuffer();
  const fg = await sharp(front).rotate().resize(W, H, { fit: "inside" }).toBuffer();
  const number = await numberOn(sharp, front); // the mark stays with the finished picture, so TikTok never adds a second one
  return sharp(bg).composite([{ input: fg, gravity: "centre" }]).withExif(numberExif(number)).jpeg({ quality: 92 }).toBuffer();
}

async function getBytes(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`photo fetch ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function upload(buf, name) {
  const bucket = admin.storage().bucket(STORAGE_BUCKET), token = randomUUID(), path = `aiStudio/social/weekly/${name}`;
  await bucket.file(path).save(buf, { contentType: "image/jpeg", metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
  return `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Choose the next photo whose product is live, in stock, and has a readable live price. */
async function choose(photos, used, lastCat, skipLog) {
  const tried = new Set();
  for (let n = 0; n < 12; n++) {
    const photo = w.pickNext(photos, used, lastCat, (pid) => !tried.has(pid));
    if (!photo) return null;
    tried.add(photo.pid);
    const cands = await loadCandidatesByPid(db, [photo.pid], { nowMs: Date.now() });
    const cand = (cands || [])[0];
    if (!cand) { skipLog.push({ pid: photo.pid, why: "not live on the website or not in stock" }); continue; }
    const { price, priceTo, title, why } = await fetchPrice(cand.handle);
    if (!price) { skipLog.push({ pid: photo.pid, why }); continue; }
    return { photo, cand, price, priceTo, title };
  }
  return null;
}

/** Relabelled priced pictures (scripts/social/relabel-priced.mjs), not yet used, oldest key first. Posted BEFORE the
 *  studio photos. At post time every piece must still be live and its website price must still equal the price drawn
 *  on the picture; otherwise this picture is skipped and logged (never posted at a stale price). */
async function chooseRelabelled(used, skipLog) {
  const all = (await db.ref(`${ROOT}/relabel`).orderByKey().limitToFirst(300).once("value")).val() || {};
  let checked = 0;
  for (const [key, r] of Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (checked >= 6) break;   // bounded work per run
    if (used.has(`rl_${key}`) || r.failed || (r.staleAt && Date.now() - r.staleAt < 12 * 3600e3) || !r.ocrChecked || !r.sampleReview || r.sampleReview.ok !== true || !Array.isArray(r.pids) || !r.pids.length) continue;
    checked++;
    const cands = await loadCandidatesByPid(db, r.pids, { nowMs: Date.now() });
    const byPid = Object.fromEntries((cands || []).map((c) => [c.pid, c]));
    if (r.pids.some((p) => !byPid[p])) { skipLog.push({ relabel: key, why: "a product is not live or not in stock" }); await db.ref(`${ROOT}/relabel/${key}/staleAt`).set(Date.now()); continue; }
    const pieces = [];
    for (let i = 0; i < r.pids.length; i++) {
      const range = await fetchPrice(byPid[r.pids[i]].handle);
      if (!range.price) { skipLog.push({ relabel: key, why: range.why }); await db.ref(`${ROOT}/relabel/${key}/staleAt`).set(Date.now()); pieces.length = 0; break; }
      if (range.price !== range.priceTo || range.price !== Number(r.newPrices[i])) { skipLog.push({ relabel: key, why: `website price R${range.price} is not the drawn R${r.newPrices[i]}` }); await db.ref(`${ROOT}/relabel/${key}/staleAt`).set(Date.now()); pieces.length = 0; break; }
      pieces.push({ title: range.title, price: range.price, cand: byPid[r.pids[i]] });
      await sleep(600);
    }
    if (pieces.length !== r.pids.length) continue;
    return { relabel: key, r, pieces };
  }
  return null;
}

async function reconcile() {   // fill the posted record: status, where, when
  const logs = (await db.ref(`${ROOT}/log`).orderByKey().limitToLast(30).once("value")).val() || {};
  for (const [k, e] of Object.entries(logs)) {
    if (!e.postKey || ["posted", "failed", "expired"].includes(e.state)) continue;
    const p = (await db.ref(`social_posts/${e.postKey}`).once("value")).val();
    if (!p) continue;
    if (p.status === "approved" && Date.now() - Number(p.scheduledAt) > 20 * 60000) {   // never post a stale price
      await db.ref(`social_posts/${e.postKey}`).update({ status: "discarded", discardedReason: "weekly post not sent within 20 min of its slot — price may be stale" });
      await db.ref(`${ROOT}/log/${k}`).update({ state: "expired", status: "discarded" });
      err(`EXPIRED ${k}: not sent within 20 min of its slot, discarded`); continue;
    }
    const res = Object.fromEntries(Object.entries(p.results || {}).map(([pl, r]) => [pl, { state: r.state, permalink: r.permalink || null, at: r.at || null }]));
    const upd = { status: p.status, results: res };
    if (p.status === "posted") { upd.state = "posted"; upd.postedAt = p.postedAt || null; }
    else if (["failed", "discarded"].includes(p.status)) upd.state = "failed";
    await db.ref(`${ROOT}/log/${k}`).update(upd);
  }
}

const preview = Number(arg("preview")) || 0;
const format = arg("format");
if (!preview && !["story", "feed"].includes(format)) { err("need --format story|feed or --preview N"); process.exit(2); }

const used = new Set(Object.keys((await db.ref(`${ROOT}/used`).orderByKey().limitToLast(2000).once("value")).val() || {}));
const photos = await loadPhotos(used, preview ? 30 : 30);
let lastCat = (await db.ref(`${ROOT}/lastCat`).once("value")).val() || "";
log(`photos: ${photos.length} candidates loaded, ${used.size} used`);

if (preview) {
  const out = arg("out") || "/tmp/weekly-preview"; fs.mkdirSync(out, { recursive: true });
  const fm = ["story", "feed", "story"];
  for (let i = 0; i < preview; i++) {
    const skip = [], pick = await choose(photos, used, lastCat, skip);
    if (!pick) { log("preview: nothing usable", skip); break; }
    const buf = await getBytes(pick.photo.url);
    fs.writeFileSync(`${out}/${i + 1}-${fm[i % 3]}.jpg`, await compose(buf, fm[i % 3]));
    log(`preview ${i + 1} ${fm[i % 3]}: ${pick.photo.pid} [${pick.photo.cat}] caption="${w.captionFor(pick.title, pick.price, pick.priceTo)}" link=${pick.cand.link} skipped=${JSON.stringify(skip)}`);
    used.add(pick.photo.pid); lastCat = pick.photo.cat;
  }
  process.exit(0);
}

await reconcile();
const slot = w.dueSlot(Date.now(), format);
if (!slot) { log(`tick: no ${format} slot due`); process.exit(0); }
const claim = await db.ref(`${ROOT}/slots/${slot.key}`).transaction((cur) => (cur && !(cur.state === "claimed" && Date.now() - cur.at > 3 * 60000) ? undefined : { at: Date.now(), state: "claimed" }));
if (!claim.committed) { log(`slot ${slot.key} already handled`); process.exit(0); }

let rlKey = null;
try {
  const skip = [], rl = await chooseRelabelled(used, skip), pick = rl ? null : await choose(photos, used, lastCat, skip);
  if (rl) {
    rlKey = rl.relabel;
    const nowMs = Date.now();
    // the picture is the relabelled 9:16 story art; the feed gets its central 4:5 window (the design keeps its text inside it)
    const art = await getBytes(rl.r.newUrl);
    const meta = await sharp(art).metadata();
    if (Math.abs(meta.width / meta.height - 9 / 16) > 0.02) throw new Error(`relabelled art is ${meta.width}x${meta.height}, not 9:16`);
    const k = meta.height / 1920, ch = Math.round(1350 * k);   // central 4:5 window of the 9:16 art, scaled to the art's own size
    const buf = format === "feed" ? await sharp(art).extract({ left: 0, top: Math.round(235 * k), width: meta.width, height: Math.min(ch, meta.height - Math.round(235 * k)) }).resize(1080, 1350, { fit: "cover" }).jpeg({ quality: 92 }).toBuffer() : art;
    // One product: its number goes on the copy that is posted. Several products in one picture have no one number.
    const st = rl.r.pids.length === 1 ? await numbered(buf, rl.r.pids[0], await socialRegion(sharp, buf)) : { bytes: buf, stamped: false };
    const imageUrl = format === "feed" || st.stamped ? await upload(st.bytes, `${slot.key}-rl-${rl.relabel}.jpg`) : rl.r.newUrl;
    const caption = rl.pieces.map((p) => `${p.title} — ${w.rand(p.price)}`).join("\n") + "\nonline now.";
    const first = rl.pieces[0];
    const rec = { ...w.buildRecord({ format, at: slot.at, photo: { pid: rl.r.pids[0], url: rl.r.originalUrl }, cand: first.cand, price: first.price, title: first.title, imageUrl, nowMs }),
      caption, products: rl.pieces.map((p) => ({ pid: p.cand.pid, name: p.cand.name, displayName: p.cand.displayName, handle: p.cand.handle })), engine: "reuse-relabelled" };
    rec.weekly = { relabel: rl.relabel, oldPrices: rl.r.oldPrices, priceRand: rl.pieces.map((p) => p.price), priceReadAt: nowMs };
    const postKey = db.ref("social_posts").push().key;
    await db.ref().update({
      [`social_posts/${postKey}`]: rec,
      [`${ROOT}/used/rl_${rl.relabel}`]: { at: nowMs, slot: slot.key },
      [`${ROOT}/slots/${slot.key}`]: { at: nowMs, state: "queued", postKey },
      [`${ROOT}/log/${slot.key}`]: { state: "queued", format, scheduledAt: slot.at, relabel: rl.relabel, pids: rl.r.pids, caption, priceRand: rl.pieces.map((p) => p.price), drawnOld: rl.r.oldPrices, priceReadAt: nowMs, postKey, platforms: ["facebook", "instagram"] },
    });
    log(`queued ${slot.key} relabelled ${rl.relabel} "${caption.replace(/\n/g, " | ")}" (skipped ${skip.length})`);
    process.exit(0);
  }
  if (!pick) {
    err(`SKIPPED ${slot.key}: no usable photo (${JSON.stringify(skip).slice(0, 400)})`);
    await db.ref(`${ROOT}/slots/${slot.key}`).update({ state: "skipped", skipped: skip.slice(0, 12) });
    await db.ref(`${ROOT}/log/${slot.key}`).set({ state: "skipped", format, scheduledAt: slot.at, skipped: skip.slice(0, 12) });
    process.exit(0);
  }
  const nowMs = Date.now();
  const clean = await getBytes(pick.photo.url);
  const imageUrl = await upload(await compose(clean, format, (await numbered(clean, pick.photo.pid)).bytes), `${slot.key}-${pick.photo.pid}.jpg`);
  const rec = w.buildRecord({ format, at: slot.at, photo: pick.photo, cand: pick.cand, price: pick.price, priceTo: pick.priceTo, title: pick.title, imageUrl, nowMs });
  const postKey = db.ref("social_posts").push().key;
  await db.ref().update({
    [`social_posts/${postKey}`]: rec,
    [`${ROOT}/used/${pick.photo.pid}`]: { at: nowMs, slot: slot.key },
    [`${ROOT}/lastCat`]: pick.photo.cat,
    [`${ROOT}/slots/${slot.key}`]: { at: nowMs, state: "queued", postKey },
    [`${ROOT}/log/${slot.key}`]: { state: "queued", format, scheduledAt: slot.at, pid: pick.photo.pid, caption: rec.caption, priceRand: pick.price, priceReadAt: nowMs, postKey, platforms: ["facebook", "instagram"] },
  });
  log(`queued ${slot.key} ${pick.photo.pid} "${rec.caption}" (skipped ${skip.length})`);
} catch (e) {
  err(`ERROR ${slot.key}: ${e.message}`);
  // a relabelled picture that errors is parked (not retried every slot, and never blocks the studio photos)
  if (rlKey) await db.ref(`${ROOT}/relabel/${rlKey}/failed`).set({ at: Date.now(), why: String(e.message).slice(0, 200) }).catch(() => {});
  await db.ref(`${ROOT}/slots/${slot.key}`).update({ state: "error", why: String(e.message).slice(0, 200) }).catch(() => {});
  await db.ref(`${ROOT}/log/${slot.key}`).set({ state: "error", format, scheduledAt: slot.at, why: String(e.message).slice(0, 200) }).catch(() => {});
}
process.exit(0);
