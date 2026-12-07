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
import { searchBoxImages, searchLogoImages, lookAtSheet, safeBrand, ENGINE_NAME, WORK_DIR } from "./engines.mjs";
import { renderBox } from "./generator.mjs";
import https from "node:https";

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);
// The ONE brand table (shared with the cloud functions).
const brands = require(fs.existsSync(path.join(HERE, "box-brands.cjs")) ? path.join(HERE, "box-brands.cjs") : path.join(HERE, "../../functions/lib/box-brands.cjs"));
// The box kinds (S38, 7 Dec): the same helper as the app and boxFind (installed next to this file).
const { splitBoxKey, BOX_KINDS } = await import(fs.existsSync(path.join(HERE, "box-kinds.mjs")) ? path.join(HERE, "box-kinds.mjs") : path.join(HERE, "../../functions/lib/box-kinds.mjs"));

const BUCKET = "marathon-club.firebasestorage.app";
const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";
const ROOT = "box_finder";
const LIB = "box_library";   // S38-BOXFIX: the brand box library (functions/boxFinder/library.cjs)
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
export function titleScore(title, brand, kind = "shoe") {
  const t = String(title || "").toLowerCase();
  let s = 0;
  if (kind && kind !== "shoe") {
    // Another kind: its own words score up; a shoebox scores down (CodeRabbit, PR #1137).
    const own = { watch: /watch (box|case)|presentation box/, glasses: /(glasses|sunglass(es)?|eyewear) case|\bcase\b/, perfume: /perfume box|fragrance box|\bbox\b/, jewellery: /jewel(le)?ry box|gift box|\bbox\b/, bag: /dust ?bag/, cap: /(cap|hat) box/, belt: /belt box|gift box/, wallet: /wallet box|gift box/, gift: /gift box|packaging/ }[kind];
    if (own && own.test(t)) s += 1;
    if (/shoe ?box|shoebox/.test(t)) s -= 1.5;
  } else if (/empty|box only|boxes only|shoe ?box|shoebox|replacement box|storage box/.test(t)) s += 1;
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
// What the look asks for, per box kind (a shoe: exactly as before).
const LOOK_WHAT = {
  watch: ["watch box", "WATCH BOX", "NO watch outside the box (a watch inside the open box is fine), NO wrist, NO person, NO hand visible"],
  glasses: ["sunglasses case", "SUNGLASSES CASE", "NO glasses outside the case, NO face, NO person, NO hand visible"],
  perfume: ["perfume box", "PERFUME BOX (the outer carton)", "the bottle may stand beside or in front of it, but NO person, NO hand visible"],
  jewellery: ["jewellery box", "JEWELLERY BOX", "NO person, NO hand, NO jewellery being worn"],
  bag: ["dust bag", "DUST BAG (the cloth bag a handbag ships in) or the bag's box", "NO person, NO hand; the handbag itself must not be the main subject"],
  cap: ["cap box", "CAP BOX or hat box", "NO head, NO person, NO hand visible"],
  belt: ["belt box", "BELT BOX", "NO person, NO hand, NO belt being worn"],
  wallet: ["wallet box", "WALLET BOX", "NO person, NO hand visible"],
  gift: ["gift box", "GIFT BOX or packaging", "NO person, NO hand visible"],
};
export async function findBoxes(brand, key, modelLabel = null, kind = "shoe") {
  const found = await searchBoxImages(brand, modelLabel, kind);
  log(`[${key}] ${found.length} results from the search`);
  const seen = new Set();
  const list = found.filter((r) => r && /^https:\/\//.test(r.imageUrl || "") && !seen.has(r.imageUrl) && seen.add(r.imageUrl))
    .map((r) => ({ ...r, tscore: titleScore(r.title, brand, kind) })).sort((a, b) => b.tscore - a.tscore).slice(0, 18);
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
    const lw = LOOK_WHAT[kind];
    verdict = await lookAtSheet(sheet, lw ? [
      `This is a contact sheet of ${look.length} numbered photos found online for a "${brand}${modelLabel ? ` ${modelLabel}` : ""}" ${lw[0]}.`,
      `For EACH number say whether it is usable as a clean product photo of a ${brand} ${lw[1]} ALONE:`,
      `boxOnly = only the ${lw[0]} (open or closed is fine) — ${lw[2]}; a shoe box is NOT a ${lw[0]};`,
      `plain = plain or studio background (white, grey, one flat colour), not a cluttered room or floor;`,
      `brand = it clearly shows the ${brand} logo or design;`,
      `quality = 0-10 how sharp, well lit and front-on it is.`,
    ].join(" ") : [
      `This is a contact sheet of ${look.length} numbered photos found online for a "${brand}${modelLabel ? ` ${modelLabel}` : ""}" shoe box.`,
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

// ── the brand box library (S38-BOXFIX) ──────────────────────────────────────
const KIND_RANK = { upload: 3, photo: 2, generated: 1 };
const usable = (e) => !!(e && typeof e.url === "string" && /^https:\/\//.test(e.url));
/**
 * Put a box into a library slot. The Mac mini only ever FILLS a slot that is empty or holds a drawn box (a real photo
 * replaces a drawn one; a drawn one replaces a drawn one) — never a real photo, an upload or Junid's pick
 * (architect review, PR #1131: a model search or "Search again" must not replace the brand's box).
 */
export async function libraryPut(p, entry) {
  let wrote = false;
  await db.ref(p).transaction((cur) => {
    if (usable(cur) && cur.kind !== "generated") { wrote = false; return undefined; }
    if (usable(cur) && (KIND_RANK[entry.kind] || 0) < (KIND_RANK[cur.kind] || 0)) { wrote = false; return undefined; }
    wrote = true; return entry;
  });
  return wrote;
}
/** The best candidate that is the brand's own box alone (the look said so), or null. Pure. */
export function bestBranded(candidates) {
  const list = Object.entries(candidates || {}).filter(([, c]) => c && c.url && c.look && c.look.boxOnly && c.look.brand).sort((a, b) => (b[1].score || 0) - (a[1].score || 0));
  return list.length ? { id: list[0][0], ...list[0][1] } : null;
}

/** The box kind of a job (from its key: "{brand}--{kind}"; a bare brand key is a shoe), and the brand's own key. */
function kindOfKey(key) { const k = splitBoxKey(key); return BOX_KINDS[k.kind] ? k : { brandKey: key, kind: "shoe" }; }

async function runBrand(key, job) {
  const { brandKey, kind } = kindOfKey(key);
  const brand = (job && job.brand) || brands.brandName(brandKey) || brandKey;
  const model = job && job.model && /^[a-z0-9-]{1,30}$/.test(job.model) ? job.model : null;
  const modelLabel = model ? safeBrand(job.modelLabel || model).slice(0, 30) || null : null;
  const ref = db.ref(`${ROOT}/brands/${key}`);
  log(`[${key}] searching for the ${brand}${modelLabel ? ` ${modelLabel}` : ""} ${kind === "shoe" ? "box" : BOX_KINDS[kind].label}…`);
  let saved = false;
  try {
    const candidates = await findBoxes(brand, key, modelLabel, kind);
    await ref.update({ brand, state: "ready", at: Date.now(), searchedAt: Date.now(), engine: ENGINE_NAME, candidates, why: null });
    log(`[${key}] ready: ${Object.keys(candidates).length} boxes`);
    // S38: the best clean photo of the brand's own box goes into the library (the model's slot for a model search;
    // the brand's slot too while it has nothing real). A brand found once is never searched again.
    const best = bestBranded(candidates);
    if (best) {
      const entry = { brand, key, url: best.url, thumb: best.thumb, path: best.path, sourceUrl: best.sourceUrl || null, ...(best.pageUrl ? { pageUrl: best.pageUrl } : {}), kind: "photo", at: Date.now(), engine: "web" };
      if (model) saved = await libraryPut(`${LIB}/models/${key}__${model}`, { ...entry, model });
      // A model's photo (Air Force 1) is the brand's box only while the brand slot is EMPTY — never over even a drawn
      // brand box, or every shoe of the brand would show that model's box (architect review, PR #1131).
      const cur = model ? (await db.ref(`${LIB}/brands/${key}`).once("value")).val() : null;
      // A box Junid picked with Find box (box_finder/brands/{key}/chosen) is kept: it goes into the empty library slot
      // instead of the automatic candidate (CodeRabbit, PR #1131).
      const picked = (await db.ref(`${ROOT}/brands/${key}/chosen`).once("value")).val();
      const brandEntry = usable(picked) ? { brand, key, url: picked.url, thumb: picked.thumb || picked.url, ...(picked.path ? { path: picked.path } : {}), ...(picked.sourceUrl ? { sourceUrl: picked.sourceUrl } : {}), kind: "photo", at: Date.now(), engine: "pick" } : entry;
      const brandSaved = model && usable(cur) ? false : await libraryPut(`${LIB}/brands/${key}`, brandEntry);
      saved = saved || brandSaved;
      log(`[${key}] library: ${saved ? "saved" : "kept the box already there"} (${best.sourceUrl})`);
    } else log(`[${key}] no clean photo of the ${brand} box itself — the generator draws one`);
  } catch (e) {
    log(`[${key}] failed: ${e.message}`);
    await ref.update({ brand, state: "failed", at: Date.now(), why: String(e.message).slice(0, 160) });
  }
  // (d) Nothing real found: the free generator, unless the library already has a box for the brand.
  if (!saved) {
    const cur = (await db.ref(`${LIB}/brands/${key}`).once("value")).val();
    const picked = (await db.ref(`${ROOT}/brands/${key}/chosen`).once("value")).val();
    if (!usable(cur) && usable(picked)) await libraryPut(`${LIB}/brands/${key}`, { brand, key, url: picked.url, thumb: picked.thumb || picked.url, ...(picked.path ? { path: picked.path } : {}), kind: "photo", at: Date.now(), engine: "pick" });
    else if (!usable(cur)) genSoon(key, { brand, at: null, ...(job && job.known === false ? { known: false } : {}) });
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

// ── the free generator (S38-BOXFIX) ─────────────────────────────────────────
const logoBuf = new Map(); // key → Buffer | null (this run)
async function cachedLogo(key) {
  if (logoBuf.has(key)) return logoBuf.get(key);
  const e = (await db.ref(`${LIB}/logos/${key}`).once("value")).val();
  if (!e || !e.path) return null;
  try { const [b] = await bucket.file(e.path).download(); logoBuf.set(key, b); return b; } catch { return null; }
}
/** Find the brand's logo on the web (once, kept forever): the clearest image of the logo alone. → Buffer | null. */
export async function findLogo(brand, key) {
  const found = await searchLogoImages(brand);
  const seen = new Set();
  const list = found.filter((r) => r && /^https:\/\//.test(r.imageUrl || "") && !seen.has(r.imageUrl) && seen.add(r.imageUrl)).slice(0, 16);
  const got = [];
  await Promise.all(list.map(async (r) => {
    try {
      const buf = await download(r.imageUrl, { maxBytes: 6 * 1024 * 1024 });
      const m = await sharp(buf).metadata();
      if (!m.width || !m.height || Math.max(m.width, m.height) < 200) return;
      const ratio = m.width / m.height;
      if (ratio > 8 || ratio < 0.2) return;
      got.push({ ...r, buf, alpha: !!m.hasAlpha, auto: (m.hasAlpha ? 2 : 0) + (/png/i.test(m.format || "") ? 0.5 : 0) + (/logo/i.test(r.title || "") ? 0.5 : 0) });
    } catch { /* skipped */ }
  }));
  if (!got.length) return null;
  got.sort((a, b) => b.auto - a.auto);
  const look = got.slice(0, LOOK_AT);
  let verdict = null;
  const sheet = path.join(TMP, `boxfinder-logo-${key}-${Date.now()}.png`);
  try {
    await contactSheet(look.map((x) => x.buf), sheet);
    verdict = await lookAtSheet(sheet, [
      `This is a contact sheet of ${look.length} numbered images found online for the "${brand}" logo.`,
      `For EACH number: brand = it is the official ${brand} logo or wordmark; boxOnly = the logo ALONE (no product, no photo, no other logos, no text besides the logo);`,
      `plain = a plain or transparent background; quality = 0-10 how clean and sharp the logo is.`,
    ].join(" "));
  } catch (e) { log(`[${key}] logo look failed (${e.message})`); }
  finally { fs.rm(sheet, { force: true }, () => {}); }
  if (!verdict) return null; // never a logo nobody looked at
  const ok = look.map((x, i) => ({ x, v: verdict.find((y) => Number(y.n) === i + 1) })).filter((y) => y.v && y.v.brand && y.v.boxOnly && y.v.plain)
    .sort((a, b) => ((Number(b.v.quality) || 0) + b.x.auto) - ((Number(a.v.quality) || 0) + a.x.auto));
  if (!ok.length) return null;
  const png = await sharp(ok[0].x.buf).png().toBuffer();
  const p = `${LIB}/logos/${key}.png`;
  await bucket.file(p).save(png, { contentType: "image/png", resumable: false });
  await db.ref(`${LIB}/logos/${key}`).set({ brand, path: p, sourceUrl: ok[0].x.imageUrl, at: Date.now() });
  logoBuf.set(key, png);
  return png;
}
/** Draw the brand's box and save it in the library as "generated" (never over a real photo). */
export async function generateFor(key, job) {
  // S38 (7 Dec): the box KIND's shape (a watch box, a case, a dust bag …); the logo and colours are the BRAND's.
  // An unknown maker of a non-shoe (a first word like "LA" or "Shoulder"): a plain box, never a made-up name on it.
  const { brandKey, kind } = kindOfKey(key);
  const brand = (job && job.brand) || brands.brandName(brandKey) || brandKey;
  const plain = kind !== "shoe" && ((job && job.known === false) || (!brands.brandName(brandKey) && !(job && job.known === true)));
  const draw = async (logo) => {
    const jpg = await renderBox({ brand, key: brandKey, logo, kind, plain });
    const id = `g${Date.now()}`;
    const p = `${LIB}/${key}/${id}.jpg`;
    const thumb = await sharp(jpg).resize(240, 240, { fit: "contain", background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    const [url, turl] = await Promise.all([upload(jpg, p), upload(thumb, `${LIB}/${key}/${id}_t.jpg`)]);
    const wrote = await libraryPut(`${LIB}/brands/${key}`, { brand, key, url, thumb: turl, path: p, kind: "generated", logo: !!logo, at: Date.now(), engine: "render", ...(kind !== "shoe" ? { boxKind: kind } : {}) });
    log(`[${key}] generated ${kind === "shoe" ? "box" : BOX_KINDS[kind].label} ${plain ? "(plain)" : logo ? "with the logo" : "with the name"}: ${wrote ? "saved" : "a real box is there already — kept"}`);
    return wrote;
  };
  try {
    // The logo is the BRAND's (one per brand, shared by its shoebox, watch box, case …).
    const logo = plain ? null : await cachedLogo(brandKey);
    const wrote = await draw(logo);
    // No logo yet: the name now (seconds), the logo found in the background, then drawn again with it.
    if (wrote && !logo && !plain) searchSerial(async () => {
      try { const l = await findLogo(brand, brandKey); if (l) await genSerial(() => draw(l)); else log(`[${key}] no clean logo found — the name stays`); }
      catch (e) { log(`[${key}] logo search failed: ${e.message}`); }
    });
  } catch (e) { log(`[${key}] generator failed: ${e.message}`); }
  if (job && job.at) await removeIfSame(`${LIB}/genQueue/${key}`, job.at);
}

// ── the watcher ─────────────────────────────────────────────────────────────
// Each job (brand + its tap time) runs once, however many events announce it.
const ran = new Set();
// S38-BOXFIX: THREE LANES, so a tap never waits behind a batch of photo checks (John Richmond, 6 Dec: a search
// queued behind 6 photo-check batches waited minutes). Web searches, photo checks and the generator each run in turn
// in their own lane; the generator lane is fast (a render, ~1 s).
const lane = () => { let c = Promise.resolve(); return (fn) => { c = c.then(fn).catch((e) => log(`job failed: ${e.message}`)); return c; }; };
const searchSerial = lane();
const photoSerial = lane();
const genSerial = lane();
const once = (key, job, fn) => { const id = `${key}@${job && job.at}`; if (ran.has(id)) return; ran.add(id); searchSerial(fn); };
const genRan = new Set();
function genSoon(key, job) { const id = `${key}@${job && job.at}`; if (job && job.at && genRan.has(id)) return; genRan.add(id); genSerial(() => generateFor(key, job)); }
const photoWaiting = new Map();
let photoTimer = null;
function photoSoon() {
  if (photoTimer) return;
  photoTimer = setTimeout(() => {
    photoTimer = null;
    const batch = [...photoWaiting.entries()].slice(0, LOOK_AT);
    for (const [pid] of batch) photoWaiting.delete(pid);
    if (batch.length) photoSerial(() => runPhotoChecks(batch));
    if (photoWaiting.size) photoSoon();
  }, 3_000);
}

async function main() {
  const i = process.argv.indexOf("--prewarm");
  if (i > 0) {
    for (const spec of String(process.argv[i + 1] || "").split(",").map((s) => s.trim()).filter(Boolean)) {
      const [name, kind] = spec.split(":"); // "Cartier:watch" — a brand's box of that kind
      const b = brands.brandOf(name) || { brand: name, key: brands.slug(name) };
      await runBrand(kind && BOX_KINDS[kind] && kind !== "shoe" ? `${b.key}--${kind}` : b.key, { brand: b.brand, at: null });
    }
    await new Promise((r) => genSerial(r)); await new Promise((r) => searchSerial(r)); await new Promise((r) => genSerial(r));
    process.exit(0);
  }
  // S38: --generate key1,key2  draw these brands' boxes now (logo searched when not known), then exit.
  const g = process.argv.indexOf("--generate");
  if (g > 0) {
    for (const spec of String(process.argv[g + 1] || "").split(",").map((x) => x.trim()).filter(Boolean)) {
      const [name, kind] = spec.split(":");
      const b = brands.brandOf(name) || { brand: name, key: brands.slug(name) };
      await generateFor(kind && BOX_KINDS[kind] && kind !== "shoe" ? `${b.key}--${kind}` : b.key, { brand: b.brand, at: null });
    }
    await new Promise((r) => searchSerial(r)); await new Promise((r) => genSerial(r));
    process.exit(0);
  }
  log(`box finder watching (${ENGINE_NAME})`);
  const q = db.ref(`${ROOT}/queue`);
  const onJob = (s) => { const job = s.val(); if (job && brands.KEY_RE.test(s.key)) once(s.key, job, () => runBrand(s.key, job)); };
  q.on("child_added", onJob);
  q.on("child_changed", onJob);
  const gq = db.ref(`${LIB}/genQueue`);
  const onGen = (s) => { const job = s.val(); if (job && brands.KEY_RE.test(s.key)) genSoon(s.key, job); };
  gq.on("child_added", onGen);
  gq.on("child_changed", onGen);
  const pq = db.ref(`${ROOT}/photoQueue`);
  const photoSeen = new Set();
  const onPhoto = (s) => { const j = s.val(); const id = `${s.key}@${j && j.at}`; if (j && j.photo && !photoSeen.has(id)) { photoSeen.add(id); photoWaiting.set(s.key, j); photoSoon(); } };
  pq.on("child_added", onPhoto);
  pq.on("child_changed", onPhoto);
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
