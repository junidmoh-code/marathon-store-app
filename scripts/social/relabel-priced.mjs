// Redraw ONLY the price on the existing priced model pictures (Junid, 4 Dec 14:06): free local tools,
// no generation, no paid API. Originals are never touched; a relabelled picture is a NEW file with a record
// (social_weekly/relabel/{libraryKey}: old prices, new prices, time, both urls) so any one can be put back.
//   node scripts/social/relabel-priced.mjs --out dir          dry run: writes pictures locally, prints the table
//   node scripts/social/relabel-priced.mjs --out dir --write  also uploads + records
// A picture is HELD (never posted) unless: every piece is live with ONE website price (not size-dependent);
// OCR finds the OLD drawn price where the design says it is; the background beside the label is smooth;
// OCR reads the NEW price back off the finished picture. Layout = functions/lib/social-design.cjs verticalLayout.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const sharp = require("sharp");
const design = require("./lib/social-design.cjs");
const w = require("./lib/social-weekly.cjs");
const { loadCandidatesByPid } = require("./lookbook/load.cjs");
const { STORAGE_BUCKET } = require("./lib/photo-scope.cjs");
admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const OUT = arg("out") || "/tmp/relabel"; fs.mkdirSync(OUT, { recursive: true });
const WRITE = process.argv.includes("--write");
const ONLY = arg("only");
// pictures that failed the Opus eye review: held, never uploaded
const EXCLUDE = new Set((arg("exclude") || "").split(",").filter(Boolean));
const REVIEW = arg("review");   // note recorded with each written picture, e.g. "opus-4dec-round4"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TESS = process.env.TESSERACT || "/opt/homebrew/bin/tesseract";

async function webRange(handle) {
  for (let t = 0; t < 6; t++) {
    try {
      const r = await fetch(`https://marathonclub.co.za/products/${encodeURIComponent(handle)}.js`, { signal: AbortSignal.timeout(15000) });
      if (r.status === 429) { await sleep(3000 * (t + 1)); continue; }
      return r.ok ? w.livePriceRange(await r.json()) : null;
    } catch { await sleep(1000); }
  }
  return null;
}

const SC = (W, H) => { const sc = Math.max(W / 1080, H / 1920); return { sc, ox: (W - 1080 * sc) / 2 }; };
const CAP = 0.686;   // Archivo cap height / em (social-design.cjs ASCENT note)

/** Text lines in the label column of the picture, found by contrast (not by trusting the layout: names, and so
 *  line counts, have changed since the picture was made). Returns [{x0,x1,y0,y1,capTop,capBot}] top to bottom. */
function detectLines(px, W, H, lightInk) {
  const { sc, ox } = SC(W, H), X0 = Math.floor(ox + 60 * sc), X1 = Math.min(W - 1, Math.floor(ox + 520 * sc)), Y0 = Math.floor(330 * sc), Y1 = Math.min(H - 1, Math.floor(1600 * sc));
  const lum = (x, y) => px[(y * W + x) * 3 + 1];
  const rows = [];
  for (let y = Y0; y < Y1; y++) {
    const vals = []; for (let x = X0; x <= X1; x++) vals.push(lum(x, y));
    const med = vals.slice().sort((a, b) => a - b)[vals.length >> 1];
    let n = 0, lo = X1, hi = X0;
    for (let x = X0; x <= X1; x++) if (lightInk ? lum(x, y) - med > 55 : med - lum(x, y) > 55) { n++; if (x < lo) lo = x; if (x > hi) hi = x; }
    rows.push(n >= 3 ? { y, lo, hi } : null);
  }
  const lines = []; let cur = null;
  rows.forEach((r, i) => {
    const y = Y0 + i;
    if (r) { if (!cur) cur = { y0: y, y1: y, x0: r.lo, x1: r.hi }; else { cur.y1 = y; cur.x0 = Math.min(cur.x0, r.lo); cur.x1 = Math.max(cur.x1, r.hi); } }
    else if (cur && !rows.slice(i, i + 3).some(Boolean)) { lines.push(cur); cur = null; }
  });
  if (cur) lines.push(cur);
  return lines.filter((l) => l.y1 - l.y0 >= 9);
}

async function ocrBox(buf, bx, lightInk) {
  const crop = sharp(buf).extract({ left: Math.max(0, bx.x0), top: Math.max(0, bx.y0), width: Math.max(8, bx.x1 - bx.x0), height: Math.max(8, bx.y1 - bx.y0) }).greyscale().resize({ width: (bx.x1 - bx.x0) * 4 });
  const img = await (lightInk ? crop.negate() : crop).normalise().extend({ top: 20, bottom: 20, left: 20, right: 20, background: "#ffffff" }).png().toBuffer();
  const f = `${OUT}/_ocr.png`; fs.writeFileSync(f, img);
  try { return execFileSync(TESS, [f, "stdout", "--psm", "7", "-c", "tessedit_char_whitelist=R0123456789,"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).replace(/[^R0-9]/g, ""); } catch { return ""; }
}

/** Erase the old label: per row, interpolate between the pixels just left and right of the box (keeps gradients and shadows),
 *  then add the grain of the strip to the right of the box (its mirror minus its own row mean), so concrete grain survives.
 *  Returns false when that strip is not smooth (a product, texture or text sits beside the label) — the picture is held. */
function erase(px, W, bx, Hh) {
  const bw = bx.x1 - bx.x0, bh = bx.y1 - bx.y0, sx = bx.x1 + 6;
  if (sx + bw >= W || bx.x0 < 6) return false;
  const at = (x, y, c) => px[(y * W + x) * 3 + c];
  let dev = 0, n = 0;
  for (let y = 0; y < bh; y++) {
    let mean = 0; for (let x = 0; x < bw; x++) mean += at(sx + x, bx.y0 + y, 1); mean /= bw;
    for (let x = 0; x < bw; x++) { dev += Math.abs(at(sx + x, bx.y0 + y, 1) - mean); n++; }
  }
  if (dev / n > 9) return false;
  const out = Buffer.from(px);
  for (let y = 0; y < bh; y++) for (let c = 0; c < 3; c++) {
    const yy = bx.y0 + y;
    // edge colours averaged over 3 columns and +-4 rows, so row noise does not become streaks
    let L = 0, R = 0, k = 0;
    for (let dy = -4; dy <= 4; dy++) for (let dx = 2; dx <= 4; dx++) { L += at(bx.x0 - dx, Math.max(0, Math.min(Hh - 1, yy + dy)), c); R += at(bx.x1 + dx, Math.max(0, Math.min(Hh - 1, yy + dy)), c); k++; }
    L /= k; R /= k;
    let m = 0; for (let x = 0; x < bw; x++) m += at(sx + x, yy, c); m /= bw;
    for (let x = 0; x < bw; x++) {
      const grain = at(sx + (bw - 1 - x), yy, c) - m;
      out[(yy * W + bx.x0 + x) * 3 + c] = Math.max(0, Math.min(255, Math.round(L + (R - L) * ((x + 0.5) / bw) + grain * 0.6)));
    }
  }
  out.copy(px);
  return true;
}

const lib = (await db.ref("social_library").orderByKey().limitToLast(400).once("value")).val() || {};
const entries = Object.entries(lib).map(([k, v]) => ({ k, kind: v.kind, format: v.format, pids: (v.products || []).map((p) => p.pid), url: v.media && v.media[0] && v.media[0].url })).filter((e) => e.url && e.pids.length && (!ONLY || e.k === ONLY) && !EXCLUDE.has(e.k));
const pids = [...new Set(entries.flatMap((e) => e.pids))];
const cand = {};
for (let i = 0; i < pids.length; i += 30) for (const c of await loadCandidatesByPid(db, pids.slice(i, i + 30), { nowMs: Date.now() })) cand[c.pid] = c;
const web = {};
for (const pid of Object.keys(cand)) { web[pid] = await webRange(cand[pid].handle); await sleep(600); }

const report = [];
for (const e of entries) {
  const row = { key: e.k, kind: e.kind, status: "?", why: null };
  report.push(row);
  try {
    if (e.pids.some((p) => !cand[p])) { row.status = "out"; row.why = "product not live/in stock"; continue; }
    if (e.pids.some((p) => !web[p])) { row.status = "out"; row.why = "no available website price"; continue; }
    const drawn = e.pids.map((p) => Number(cand[p].retailPrice)), now = e.pids.map((p) => web[p].from);
    if (e.pids.some((p) => web[p].from !== web[p].to)) { row.status = "held"; row.why = "price differs by size"; continue; }
    if (drawn.every((d, i) => d === now[i])) { row.status = "match"; continue; }          // posts as is
    if (e.format === "feed" || e.kind === "lookbook") { row.status = "held"; row.why = `${e.kind}/${e.format} design not reproducible`; continue; }
    const r = await fetch(e.url, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`photo ${r.status}`);
    const orig = Buffer.from(await r.arrayBuffer());
    const { data, info } = await sharp(orig).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const W = info.width, H = info.height;
    const sum = (arr) => arr.reduce((x, y) => x + y, 0);
    // older pictures (flat-lays, outfits) may carry a WHOLE OUTFIT total under the pieces; the design of the day did not always: try both
    let found = null, lightInk = true, expectOld = [], expectNew = [];
    for (const withTotal of e.pids.length > 1 ? [false, true] : [false]) {
      const eo = drawn.map((v) => `R${v}`), en = now.map((v) => `R${v}`);
      if (withTotal) { eo.push(`R${sum(drawn)}`); en.push(`R${sum(now)}`); }
      for (const li of [true, false]) {
        const lines = detectLines(data, W, H, li), prices = [];
        for (const l of lines) {
          const got = await ocrBox(orig, { x0: l.x0 - 4, x1: l.x1 + 4, y0: l.y0 - 3, y1: l.y1 + 3 }, li);
          if (process.env.DEBUG) console.error(li ? "light" : "dark", JSON.stringify(l), `got="${got}"`);
          if (/^R\d{2,}$/.test(got)) prices.push({ ...l, got });
        }
        // the candidates must contain the expected prices as an in-order subsequence (stray reads, e.g. of the web address, are skipped)
        const picked = []; let at = 0;
        for (const want of eo) { while (at < prices.length && prices[at].got !== want) at++; if (at >= prices.length) break; picked.push(prices[at++]); }
        if (picked.length === eo.length) { found = picked; lightInk = li; expectOld = eo; expectNew = en; break; }
      }
      if (found) break;
    }
    if (!found) { row.status = "held"; row.why = "old prices not found as drawn (label differs from the design)"; continue; }
    let bad = null;
    const oldB = found.map((l) => ({ x0: l.x0 - 4, x1: l.x1 + 4, y0: l.y0 - 3, y1: l.y1 + 3, line: l }));
    // 2. erase the old labels, 3. draw the new ones with the design's own text renderer
    const px = Buffer.from(data);
    if (!oldB.every((b) => erase(px, W, b, H))) { row.status = "held"; row.why = "background beside label not smooth"; continue; }
    const ink = lightInk ? "#F4F1EA" : "#141414";
    const { sc, ox } = SC(W, H);
    const els = found.map((l, i) => {
      // cap height from the leftmost glyph columns ('R'), so a comma's tail does not count
      let top = l.y1, bot = l.y0;
      for (let y = l.y0; y <= l.y1; y++) for (let x = l.x0; x < l.x0 + Math.max(6, Math.round((l.y1 - l.y0) * 0.45)); x++) {
        const v = data[(y * W + x) * 3 + 1], ref = data[(y * W + Math.max(0, l.x0 - 8)) * 3 + 1];
        if (lightInk ? v - ref > 55 : ref - v > 55) { if (y < top) top = y; if (y > bot) bot = y; }
      }
      const rawSize = (bot - top + 1) / CAP / sc;
      const designSizes = []; for (let k = 1; k >= 0.5; k -= 0.05) designSizes.push(27 * k, 60 * k);
      const size = designSizes.reduce((best, d) => (Math.abs(d - rawSize) < Math.abs(best - rawSize) ? d : best), designSizes[0]), weight = size > 40 ? 700 : 600, letterSpacing = size > 40 ? -0.5 * (size / 60) : 0;
      return `<text x="${((72 * sc + ox) / sc).toFixed(2)}" y="${(((bot + 1)) / sc).toFixed(2)}" font-family="${design.FONT}" font-weight="${weight}" font-size="${size.toFixed(2)}" fill="${ink}" stroke="${ink}" stroke-width="@@SW@@" letter-spacing="${letterSpacing.toFixed(2)}">${design.rand(Number(expectNew[i].slice(1)))}</text>`;
    });
    const base = await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
    const renderWith = async (sw) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${(W / sc).toFixed(2)} ${(H / sc).toFixed(2)}">${els.join("").replaceAll("@@SW@@", String(sw))}</svg>`;
      return sharp(base).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
    };
    // ink of the leading "R" of every line, original vs redrawn: pick the stroke that matches the original weight
    const inkOf = (d, l) => { let n = 0; const ref0 = d[(l.y0 * W + Math.max(0, l.x0 - 8)) * 3 + 1]; for (let y = l.y0; y <= l.y1; y++) for (let x = l.x0; x < l.x0 + Math.max(6, Math.round((l.y1 - l.y0) * 0.45)); x++) { const v = d[(y * W + x) * 3 + 1]; if (lightInk ? v - ref0 > 55 : ref0 - v > 55) n++; } return n; };
    const want = found.reduce((a, l) => a + inkOf(data, l), 0);
    let out = null, bestGap = 9;
    for (const sw of [0, 0.25, 0.5, 0.75, 1, 1.25]) {
      const cand = await renderWith(sw);
      const { data: cd } = await sharp(cand).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const gap = Math.abs(found.reduce((a, l) => a + inkOf(cd, l), 0) / Math.max(1, want) - 1);
      if (gap < bestGap) { bestGap = gap; out = cand; }
    }
    row.inkGap = Number(bestGap.toFixed(3));
    const { data: outPx } = await sharp(out).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    // 4. read the NEW prices back off the finished picture, line by line, and compare with the website
    for (let i = 0; i < found.length; i++) {
      const l = found[i], got = await ocrBox(out, { x0: l.x0 - 4, x1: l.x1 + 24, y0: l.y0 - 3, y1: l.y1 + 3 }, lightInk);
      if (got !== expectNew[i]) { bad = `read-back failed (read "${got}", expected "${expectNew[i]}")`; break; }
    }
    if (bad) { row.status = "held"; row.why = bad; continue; }
    const file = `${OUT}/${e.k}.jpg`; fs.writeFileSync(file, out);
    Object.assign(row, { status: "relabelled", old: drawn, new: now, file, original: e.url, pids: e.pids });
    if (WRITE) {
      const bucket = admin.storage().bucket(STORAGE_BUCKET), token = randomUUID(), p = `aiStudio/social/relabelled/${e.k}-${Date.now()}.jpg`;
      await bucket.file(p).save(out, { contentType: "image/jpeg", metadata: { metadata: { firebaseStorageDownloadTokens: token } } });
      row.newUrl = `https://firebasestorage.googleapis.com/v0/b/${STORAGE_BUCKET}/o/${encodeURIComponent(p)}?alt=media&token=${token}`;
      await db.ref(`social_weekly/relabel/${e.k}`).set({ at: Date.now(), oldPrices: drawn, newPrices: now, pids: e.pids, kind: e.kind, originalUrl: e.url, newUrl: row.newUrl, ocrChecked: true, sampleReview: REVIEW ? { ok: true, by: REVIEW, at: Date.now() } : null });
    }
  } catch (err) { row.status = "held"; row.why = `error: ${String(err.message).slice(0, 80)}`; }
}
fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
const c = {}; for (const r of report) c[`${r.status}${r.why ? " — " + r.why.replace(/\(read.*/, "").replace(/"[^"]*"/g, "") : ""}`] = (c[`${r.status}${r.why ? " — " + r.why.replace(/\(read.*/, "").replace(/"[^"]*"/g, "") : ""}`] || 0) + 1;
console.log(JSON.stringify(c, null, 1));
process.exit(0);
