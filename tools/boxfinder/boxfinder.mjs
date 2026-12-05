#!/usr/bin/env node
// ─── FIND BOX — the Mac mini box finder (Junid, 5 Dec 2026) ───────────────────
// The background half of "Find box" (functions/boxFinder/core.cjs). It runs here, never on the phone:
//   1. box_finder/queue/{brandKey}: search the web for that brand's shoe box with OUR CONNECTED WEB SCRAPER
//      (Firecrawl, the connector on Junid's Claude account, used through the Claude Code CLI on the subscription —
//      never the paid API: ANTHROPIC_API_KEY is removed from the child's environment), download the photos, keep
//      the box-only ones (plain background, no shoe, no people — an automatic score plus a look at a contact sheet),
//      store the best in Storage box_finder/{key}/ and write box_finder/brands/{key}: the card shows 3.
//   2. box_finder/photoQueue/{pid} (AUTO MODE): does the product's photo show a plain/brown box? → photoBox/{pid}.
// The search step is pluggable (engines.mjs): another scraper only needs a function brand → [{ imageUrl, title, url }].
//
// Run:   node boxfinder.mjs                 the watcher (launchd com.marathon.boxfinder, KeepAlive)
//        node boxfinder.mjs --prewarm vans,nike,…   search these brands now (no tap needed), then exit
// Needs GOOGLE_APPLICATION_CREDENTIALS (a service account with RTDB + Storage).
import admin from "firebase-admin";
import sharp from "sharp";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { searchBoxImages, lookAtSheet, ENGINE_NAME, WORK_DIR } from "./engines.mjs";
import https from "node:https";

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);
// The ONE brand table (shared with the cloud functions).
const brands = require(fs.existsSync(path.join(HERE, "box-brands.cjs")) ? path.join(HERE, "box-brands.cjs") : path.join(HERE, "../../functions/lib/box-brands.cjs"));

const BUCKET = "marathon-club.firebasestorage.app";
const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const ROOT = "box_finder";
const KEEP = 5;            // boxes stored per brand (3 shown)
const LOOK_AT = 9;         // photos on the contact sheet
const MAX_BYTES = 10 * 1024 * 1024;
// Contact sheets go in the finder's own folder: the look step may read only there (engines.mjs).
const TMP = WORK_DIR;
const log = (...a) => console.log(new Date().toISOString(), ...a);

admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DB_URL, storageBucket: BUCKET });
const db = admin.database();
const bucket = admin.storage().bucket(BUCKET);

// ── downloading and scoring ─────────────────────────────────────────────────
// A web address from a search result is never allowed to reach this Mac's own network: public https hosts only.
// The address is checked AS THE CONNECTION IS MADE (the socket's own lookup — no second lookup to rebind), no
// redirect is followed, only an image is read, and the body is read with a byte cap.
export function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0 && (c === 0 || c === 2)) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("::ffff:") || v.startsWith("64:ff9b:") || v.startsWith("2001:db8");
}
function publicLookup(host, opts, cb) {
  dns.lookup(host, { all: true }).then((addrs) => {
    const bad = !addrs.length || addrs.some((a) => privateAddress(a.address));
    if (bad) return cb(new Error("not a public host"));
    if (opts && opts.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  }, cb);
}
export function download(url, { maxBytes = MAX_BYTES, timeoutMs = 20_000 } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch { return reject(new Error("not a web address")); }
    if (u.protocol !== "https:") return reject(new Error("not https"));
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, ""))) return reject(new Error("not a public host"));
    const req = https.get(u, { lookup: publicLookup, timeout: timeoutMs, headers: { "user-agent": "Mozilla/5.0 (Macintosh) box-finder" } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`HTTP ${res.statusCode}`)); }
      if (!/^image\//.test(String(res.headers["content-type"] || ""))) { res.resume(); return reject(new Error("not an image")); }
      if (Number(res.headers["content-length"]) > maxBytes) { res.resume(); return reject(new Error("too large")); }
      const parts = []; let n = 0;
      res.on("data", (d) => { n += d.length; if (n > maxBytes) { req.destroy(new Error("too large")); return; } parts.push(d); });
      res.on("end", () => resolve(Buffer.concat(parts)));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
  });
}

/** How plain the photo's edges are (0 busy … 1 plain), and how light. From a 64×64 copy's outer ring. */
export async function edgeStats(buf) {
  const { data, info } = await sharp(buf).rotate().flatten({ background: "#ffffff" }).resize(64, 64, { fit: "fill" }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = [];
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (x > 3 && x < info.width - 4 && y > 3 && y < info.height - 4) continue;
    const i = (y * info.width + x) * 3;
    px.push([data[i], data[i + 1], data[i + 2]]);
  }
  const mean = [0, 1, 2].map((c) => px.reduce((t, p) => t + p[c], 0) / px.length);
  const sd = [0, 1, 2].map((c) => Math.sqrt(px.reduce((t, p) => t + (p[c] - mean[c]) ** 2, 0) / px.length));
  const spread = (sd[0] + sd[1] + sd[2]) / 3;
  return { plain: Math.max(0, Math.min(1, 1 - spread / 40)), light: (mean[0] + mean[1] + mean[2]) / 3 / 255 };
}

// A title that says box only scores up; one about wearing, feet or the shoes themselves scores down.
export function titleScore(title, brand) {
  const t = String(title || "").toLowerCase();
  let s = 0;
  if (/empty|box only|boxes only|shoe ?box|shoebox|replacement box|storage box/.test(t)) s += 1;
  if (/\b(wearing|worn|on feet|model|outfit|look ?book|tiktok|youtube|unboxing video|haul)\b/.test(t)) s -= 2;
  if (/stock photo|istock|shutterstock|alamy|dreamstime|vector|clipart|mockup|template|behance|dribbble|concept|packaging design|redesign/.test(t)) s -= 1.5;
  if (brand && t.includes(String(brand).toLowerCase())) s += 0.5;
  return s;
}

/** A contact sheet of numbered tiles (1…n) for a look. → path of a PNG. */
async function contactSheet(bufs, file) {
  const T = 320, cols = 3, rows = Math.ceil(bufs.length / cols);
  const tiles = await Promise.all(bufs.map(async (b, i) => {
    const img = await sharp(b).rotate().flatten({ background: "#ffffff" }).resize(T - 8, T - 40, { fit: "contain", background: "#ffffff" }).png().toBuffer();
    const label = Buffer.from(`<svg width="${T}" height="36"><rect width="${T}" height="36" fill="#000"/><text x="10" y="27" font-size="26" font-family="Helvetica" font-weight="bold" fill="#ff0">${i + 1}</text></svg>`);
    return [{ input: label, left: (i % cols) * T, top: Math.floor(i / cols) * T }, { input: img, left: (i % cols) * T + 4, top: Math.floor(i / cols) * T + 36 }];
  }));
  await sharp({ create: { width: cols * T, height: rows * T, channels: 3, background: "#888888" } }).composite(tiles.flat()).png().toFile(file);
  return file;
}

async function upload(buf, dest) {
  const token = crypto.randomUUID();
  await bucket.file(dest).save(buf, { contentType: "image/jpeg", resumable: false, metadata: { cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } } });
  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(dest)}?alt=media&token=${token}`;
}

// ── one brand ───────────────────────────────────────────────────────────────
export async function findBoxes(brand, key) {
  const found = await searchBoxImages(brand);
  log(`[${key}] ${found.length} results from the search`);
  const seen = new Set();
  const list = found.filter((r) => r && /^https:\/\//.test(r.imageUrl || "") && !seen.has(r.imageUrl) && seen.add(r.imageUrl))
    .map((r) => ({ ...r, tscore: titleScore(r.title, brand) })).sort((a, b) => b.tscore - a.tscore).slice(0, 18);
  const got = [];
  await Promise.all(list.map(async (r) => {
    try {
      const buf = await download(r.imageUrl);
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height || Math.min(meta.width, meta.height) < 280) return;
      const ratio = meta.width / meta.height;
      if (ratio > 3 || ratio < 0.33) return;
      const e = await edgeStats(buf);
      got.push({ ...r, buf, w: meta.width, h: meta.height, plain: e.plain, light: e.light, auto: r.tscore + e.plain * 2 + e.light * 0.5 + Math.min(1, Math.min(meta.width, meta.height) / 1000) * 0.5 });
    } catch { /* unreadable: skipped */ }
  }));
  if (!got.length) throw new Error("no usable box photo was found online");
  got.sort((a, b) => b.auto - a.auto);
  const look = got.slice(0, LOOK_AT);
  // THE LOOK: one contact sheet, numbered; box only, plain background, no shoe, no people, the brand's own box.
  let verdict = null;
  const sheet = path.join(TMP, `boxfinder-${key}-${Date.now()}.png`);
  try {
    await contactSheet(look.map((x) => x.buf), sheet);
    verdict = await lookAtSheet(sheet, [
      `This is a contact sheet of ${look.length} numbered photos found online for a "${brand}" shoe box.`,
      `For EACH number say whether it is usable as a clean product photo of a ${brand} SHOE BOX ALONE:`,
      `boxOnly = only the box (lid on or off is fine; tissue paper is fine) — NO shoe, NO foot, NO person, NO hand visible;`,
      `plain = plain or studio background (white, grey, one flat colour), not a cluttered room or floor;`,
      `brand = the box clearly shows the ${brand} logo or design;`,
      `quality = 0-10 how sharp, well lit and front-on the box is.`,
    ].join(" "));
  } catch (e) { log(`[${key}] the look failed (${e.message}) — automatic score only`); }
  finally { fs.rm(sheet, { force: true }, () => {}); }
  for (let i = 0; i < look.length; i++) {
    const v = verdict && verdict.find((x) => Number(x.n) === i + 1);
    const x = look[i];
    if (v) { x.v = v; x.score = (v.boxOnly ? 6 : -6) + (v.brand ? 3 : -2) + (v.plain ? 2 : 0) + (Number(v.quality) || 0) * 0.3 + x.auto * 0.5; }
    else x.score = x.auto;
  }
  let keep = look.filter((x) => !x.v || (x.v.boxOnly && x.v.brand !== false));
  if (keep.length < 3) keep = look; // fewer than 3 clean ones: the best of the rest, Junid picks
  keep.sort((a, b) => b.score - a.score);
  keep = keep.slice(0, KEEP);
  const at = Date.now();
  const candidates = {};
  await Promise.all(keep.map(async (x, i) => {
    const id = `c${at}_${i}`;
    const full = await sharp(x.buf).rotate().flatten({ background: "#ffffff" }).resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer();
    const thumb = await sharp(x.buf).rotate().flatten({ background: "#ffffff" }).resize(240, 240, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    const p = `${ROOT}/${key}/${id}.jpg`;
    const [url, turl] = await Promise.all([upload(full, p), upload(thumb, `${ROOT}/${key}/${id}_t.jpg`)]);
    candidates[id] = {
      url, thumb: turl, path: p, sourceUrl: x.imageUrl, ...(x.url ? { pageUrl: x.url } : {}), ...(x.title ? { title: String(x.title).slice(0, 160) } : {}),
      score: Math.round(x.score * 100) / 100, ...(x.v ? { look: { boxOnly: !!x.v.boxOnly, plain: !!x.v.plain, brand: !!x.v.brand, quality: Number(x.v.quality) || 0 } } : {}),
    };
  }));
  return candidates;
}

async function runBrand(key, job) {
  const brand = (job && job.brand) || brands.brandName(key) || key;
  const ref = db.ref(`${ROOT}/brands/${key}`);
  log(`[${key}] searching for the ${brand} box…`);
  try {
    const candidates = await findBoxes(brand, key);
    await ref.update({ brand, state: "ready", at: Date.now(), searchedAt: Date.now(), engine: ENGINE_NAME, candidates, why: null });
    log(`[${key}] ready: ${Object.keys(candidates).length} boxes`);
  } catch (e) {
    log(`[${key}] failed: ${e.message}`);
    await ref.update({ brand, state: "failed", at: Date.now(), why: String(e.message).slice(0, 160) });
  }
  // Only the job that was run is removed (a newer tap's job stays for the next turn).
  if (job && job.at) await removeIfSame(`${ROOT}/queue/${key}`, job.at);
}

// ── auto mode: plain/brown box in the product photo? ─────────────────────────
async function runPhotoChecks(jobs) {
  const ok = [];
  for (const [pid, j] of jobs) {
    try { const u = new URL(j.photo); if (!/^(firebasestorage|storage)\.googleapis\.com$/.test(u.hostname)) throw new Error("not app storage"); ok.push({ pid, j, buf: await download(j.photo) }); }
    catch (e) {
      // A photo outside the app's storage is never checked (a lasting answer); a download that failed is asked
      // again on the next visit (no verdict written, the queue entry stays).
      log(`[photo ${pid}] unreadable (${e.message})`);
      if (/not app storage/.test(e.message)) { await db.ref(`${ROOT}/photoBox/${pid}`).set({ plain: false, at: Date.now(), photo: j.photo, why: "not in the app's storage" }); await removeIfSame(`${ROOT}/photoQueue/${pid}`, j.at); }
    }
  }
  if (!ok.length) return;
  const sheet = path.join(TMP, `boxfinder-photos-${Date.now()}.png`);
  let verdict = null;
  try {
    await contactSheet(ok.map((x) => x.buf), sheet);
    verdict = await lookAtSheet(sheet, [
      `This is a contact sheet of ${ok.length} numbered shop photos of shoes.`,
      `For EACH number: boxOnly = is a SHOE BOX visible in the photo at all (true/false); plain = that box is a plain box`,
      `(brown cardboard, kraft, white or grey, or with no visible brand logo) — false when the box shows a brand logo/design or when there is no box;`,
      `brand = the box shows a brand logo; quality = 0-10 how clearly the box is visible.`,
    ].join(" "));
  } catch (e) { log(`photo check failed (${e.message})`); }
  finally { fs.rm(sheet, { force: true }, () => {}); }
  if (!verdict) return; // asked again on the next visit
  for (let i = 0; i < ok.length; i++) {
    const v = verdict.find((x) => Number(x.n) === i + 1);
    const { pid, j } = ok[i];
    await db.ref(`${ROOT}/photoBox/${pid}`).set({ plain: !!(v && v.boxOnly && v.plain), box: !!(v && v.boxOnly), at: Date.now(), photo: j.photo });
    await removeIfSame(`${ROOT}/photoQueue/${pid}`, j.at);
  }
  log(`photo check: ${ok.length} photos`);
}

// Remove a queue entry only if it is still the job that was run (a newer tap's job stays) — in one transaction.
async function removeIfSame(p, at) {
  await db.ref(p).transaction((c) => (c && c.at === at ? null : c));
}

// ── the watcher ─────────────────────────────────────────────────────────────
// Each job (brand + its tap time) runs once, however many events announce it.
const ran = new Set();
const once = (key, job, fn) => { const id = `${key}@${job && job.at}`; if (ran.has(id)) return; ran.add(id); serial(fn); };
let chain = Promise.resolve();
const serial = (fn) => { chain = chain.then(fn).catch((e) => log(`job failed: ${e.message}`)); return chain; };
const photoWaiting = new Map();
let photoTimer = null;
function photoSoon() {
  if (photoTimer) return;
  photoTimer = setTimeout(() => {
    photoTimer = null;
    const batch = [...photoWaiting.entries()].slice(0, LOOK_AT);
    for (const [pid] of batch) photoWaiting.delete(pid);
    if (batch.length) serial(() => runPhotoChecks(batch));
    if (photoWaiting.size) photoSoon();
  }, 3_000);
}

async function main() {
  const i = process.argv.indexOf("--prewarm");
  if (i > 0) {
    for (const name of String(process.argv[i + 1] || "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const b = brands.brandOf(name) || { brand: name, key: brands.slug(name) };
      await runBrand(b.key, { brand: b.brand, at: null });
    }
    process.exit(0);
  }
  log(`box finder watching (${ENGINE_NAME})`);
  const q = db.ref(`${ROOT}/queue`);
  const onJob = (s) => { const job = s.val(); if (job && brands.KEY_RE.test(s.key)) once(s.key, job, () => runBrand(s.key, job)); };
  q.on("child_added", onJob);
  q.on("child_changed", onJob);
  const pq = db.ref(`${ROOT}/photoQueue`);
  const photoSeen = new Set();
  const onPhoto = (s) => { const j = s.val(); const id = `${s.key}@${j && j.at}`; if (j && j.photo && !photoSeen.has(id)) { photoSeen.add(id); photoWaiting.set(s.key, j); photoSoon(); } };
  pq.on("child_added", onPhoto);
  pq.on("child_changed", onPhoto);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
