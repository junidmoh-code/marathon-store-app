"use strict";
// ─── AFTER AN INSTANT SAVE — what the cloud finishes, and what needs a person ─
// (S25-FASTSAVE, Junid 5 Dec 2026.) Save writes the product, its SKU/barcodes
// and its stock cells in one quick write (createProduct) and the phone sends
// the photo behind it. Two things follow here, pure so they are tested as
// written:
//
//   thumbPlan     the 300px WebP the tills read (products/{pid}/thumb_300.webp).
//                 The phone made it before — and iPhones never could (Safari
//                 cannot encode WebP), so every iPhone product had none. It is
//                 now made in the cloud from the product's own photo when one
//                 is missing. An existing thumbnail is never replaced — so after
//                 a studio photo is promoted the till keeps the old thumbnail,
//                 exactly as before this function existed.
//
//   findSaveIssues  products made by the Add Product form in the last 48 hours
//                 that are still missing a background step 30 minutes after
//                 the save — listed on the Add Product screen for a person.
//                 Never deleted, never re-created: a list only.

const BUCKET = "marathon-club.firebasestorage.app";
const PID_RE = /^p\d{6,16}$/;
const THUMB_WIDTH = 300;           // PHOTO_THUMB_MAX_EDGE (src/utils/productPhotoPaths.js) — width, height follows
const THUMB_QUALITY = 80;          // PHOTO_THUMB_QUALITY 0.8
const THUMB_CACHE_CONTROL = "public, max-age=0, must-revalidate";
const ISSUE_AFTER_MS = 30 * 60 * 1000;
const LOOKBACK_MS = 48 * 60 * 60 * 1000;

const thumbPath = (pid) => `products/${pid}/thumb_${THUMB_WIDTH}.webp`;

/** The Storage object a download URL points at, if it is in our bucket. */
function objectPathOf(url) {
  if (typeof url !== "string" || !/^https:\/\//.test(url)) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.hostname === "firebasestorage.googleapis.com") {
    const m = u.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
    if (!m || m[1] !== BUCKET) return null;
    try { return decodeURIComponent(m[2]); } catch { return null; }
  }
  if (u.hostname === "storage.googleapis.com") {
    const m = u.pathname.match(/^\/([^/]+)\/(.+)$/);
    if (!m || m[1] !== BUCKET) return null;
    try { return decodeURIComponent(m[2]); } catch { return null; }
  }
  return null;
}

/**
 * What to do for one photoUrl write. Only a photo stored under this product's
 * own folder is used (never a URL from elsewhere), and never the thumbnail
 * itself. → { make:false, why } | { make:true, source, target }
 */
function thumbPlan(pid, photoUrl) {
  if (!PID_RE.test(String(pid || ""))) return { make: false, why: "not an uploaded product id" };
  const source = objectPathOf(photoUrl);
  if (!source) return { make: false, why: "photo is not in our storage" };
  if (!source.startsWith(`products/${pid}/`) || /(^|\/)\.\.(\/|$)/.test(source) || source.includes("//")) return { make: false, why: "photo is not this product's" };
  const target = thumbPath(pid);
  if (source === target) return { make: false, why: "the photo is the thumbnail" };
  return { make: true, source, target };
}

/** The products saved by the form whose background steps are overdue. Pure. */
function findSaveIssues(products, nowMs) {
  const out = [];
  for (const [pid, p] of Object.entries(products || {})) {
    if (!p || typeof p !== "object" || !PID_RE.test(pid)) continue;
    if (p.mergedInto || p.deleted) continue;
    const at = Number(p.createdBy && p.createdBy.at);
    if (!Number.isFinite(at) || !(Number(p.newArrivalAt) > 0)) continue;   // not made by the Add Product form
    if (nowMs - at < ISSUE_AFTER_MS || nowMs - at > LOOKBACK_MS) continue;
    const missing = [];
    if (!p.photoUrl) missing.push("photo");
    if (!p.barcode) missing.push("barcode");
    if (!missing.length) continue;
    out.push({
      productId: pid, name: String(p.name || "").slice(0, 200), sku: p.sku != null ? String(p.sku) : null,
      savedAt: at, missing, deviceId: (p.createdBy && p.createdBy.deviceId) || null,
    });
  }
  return out.sort((a, b) => b.savedAt - a.savedAt);
}

module.exports = { BUCKET, THUMB_WIDTH, THUMB_QUALITY, THUMB_CACHE_CONTROL, ISSUE_AFTER_MS, LOOKBACK_MS, thumbPath, objectPathOf, thumbPlan, findSaveIssues };
