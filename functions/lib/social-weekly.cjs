// ── WEEKLY SOCIAL FROM THE EXISTING GENERATED PHOTOS (no new generation) ─────
// Junid, 4 Dec 2026: 5 feed posts at 18:30 and 5 stories at 12:30 a week (Mon, Tue, Thu, Fri, Sat),
// using generated photos that already exist; never a picture with a price drawn in; the CURRENT
// WEBSITE price goes in the caption, read live at posting time; no live price = no post.
// Photos: new_arrivals/items/{pid}/generatedUrl for status "done" — studio shots, no text, no price.
// The job runs 5 minutes before each slot, reads the storefront price then, writes ONE approved
// post due at the slot. Pure helpers here; the script does the I/O.
"use strict";

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;
const POST_DAYS = [1, 2, 4, 5, 6];                // Mon Tue Thu Fri Sat (getUTCDay)
const SLOT = { story: { h: 12, m: 30 }, feed: { h: 18, m: 30 } };
const GENERATED_BY = "weekly-photos";

/** SAST calendar day "YYYY-MM-DD" and weekday of an instant. */
function sastDay(ms) { const d = new Date(ms + SAST_OFFSET_MS); return { day: d.toISOString().slice(0, 10), dow: d.getUTCDay() }; }

/** The slot this run is for: format + epoch ms, or null when today is no posting day / nothing within 20 min ahead. */
function dueSlot(nowMs, format) {
  const { day, dow } = sastDay(nowMs);
  if (!POST_DAYS.includes(dow)) return null;
  const s = SLOT[format]; if (!s) return null;
  const at = Date.parse(`${day}T${String(s.h).padStart(2, "0")}:${String(s.m).padStart(2, "0")}:00+02:00`);
  if (at < nowMs - 5 * 60000 || at > nowMs + 20 * 60000) return null;   // a late run is not back-dated past 5 min
  return { day, format, at, key: `${day}-${format}` };
}

/** Live storefront price from a /products/{handle}.js body (cents, integers): { from, to } in rand over AVAILABLE
 *  variants, floored (never above the real price); null if none. Caption says "from" when they differ. */
function livePriceRand(body) {
  const r = livePriceRange(body); return r ? r.from : null;
}
function livePriceRange(body) {
  if (!body || !Array.isArray(body.variants) || body.available === false) return null;
  const ok = body.variants.filter((v) => v && v.available !== false && Number.isFinite(Number(v.price)) && Number(v.price) > 0);
  if (!ok.length) return null;
  const c = ok.map((v) => Number(v.price));
  return { from: Math.floor(Math.min(...c) / 100), to: Math.floor(Math.max(...c) / 100) };
}

const rand = (n) => `R${Number(n).toLocaleString("en-ZA").replace(/\s/g, ",")}`;

/** The caption names the LIVE storefront title (internal product names are not for customers) and the live price. */
function captionFor(title, price, to) {
  const t = String(title || "").trim();
  return to && to > price ? `${t} — from ${rand(price)} online now.` : `${t} — ${rand(price)} online now.`;
}

/** Next photo: unused, a category different from the last post's, deterministic order by pid. */
function pickNext(photos, used, lastCat, liveOk) {
  const pool = photos.filter((p) => !used.has(p.pid) && liveOk(p.pid));
  if (!pool.length) return null;
  pool.sort((a, b) => (a.pid < b.pid ? -1 : 1));
  return pool.find((p) => p.cat !== lastCat) || pool[0];
}

function buildRecord({ format, at, photo, cand, price, priceTo, title, imageUrl, nowMs }) {
  return {
    format, kind: "single", engine: "reuse", style: "studio", generatedBy: GENERATED_BY, costUSD: 0,
    status: "approved", createdAt: nowMs, scheduledAt: at, captionSource: "template", caption: captionFor(title, price, priceTo),
    link: cand.link, platforms: { facebook: true, instagram: true, tiktok: false },
    media: [{ type: "image", url: imageUrl }],
    products: [{ pid: photo.pid, name: cand.name, displayName: cand.displayName, handle: cand.handle }],
    weekly: { sourcePhoto: photo.url, priceRand: price, priceToRand: priceTo || price, priceReadAt: nowMs },
  };
}

/** Storefront title from the same /products/{handle}.js body; null when absent. */
const liveTitle = (body) => (body && typeof body.title === "string" && body.title.trim() ? body.title.trim() : null);

module.exports = { livePriceRange, liveTitle, POST_DAYS, SLOT, GENERATED_BY, sastDay, dueSlot, livePriceRand, rand, captionFor, pickNext, buildRecord };
