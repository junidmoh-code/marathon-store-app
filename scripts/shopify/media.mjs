// ── Product photos for the Shopify push ──────────────────────────────────────
// The reviewed PUBLISHING set (/shopify_publish/{pid}/photos, ordered, first
// = primary) wins when present; otherwise photos come from the record's own
// fields: photoUrl (the hero) plus gallery (extra angles, AI photo studio).
// Either way: public HTTPS Firebase Storage URLs, no signing. Alt text is the
// CLEANED name (the original may carry triggers and alt text is a pushed
// field). A product with no usable photo, or with any URL that does not
// answer 2xx, FAILS LOUDLY before any Shopify write — an imageless product
// never ships.
//
// buildMediaPlan is pure (unit-tested); preflightPhotoUrls and attachMedia do
// the I/O. productCreateMedia is asynchronous on Shopify's side, so
// attachMedia polls the read-back until every file is READY (or fails loudly
// on FAILED) — "created" alone does not prove the image landed.
import { createHash } from "node:crypto";
import { studioPhotoOf } from "../../src/utils/aiPhoto.js";

// ── THE WEBSITE NEVER GETS THE ORIGINAL BESIDE A STUDIO PHOTO ───────────────
// (Junid 5 Dec, again 24 Dec 2026). A saved publishing list wins over
// resolveMediaList's studio-only rule, and lists saved before 6 Dec (or given a
// staff studio upload since) still carry the intake photo. Every push to Shopify
// goes through here: when the set holds a studio photo, the product's intake
// photo is not sent. Nothing is removed from the app, the list or Storage.
// Studio = New Arrivals / Black Friday / publisher generations, and a staff
// upload only when it LEADS the list (a later upload may be a detail shot, and
// must never knock out the main photo). NOT photo_proposal: on some products photo.jpg is the real studio
// shot and the proposal is a stock cut-out. keepOriginal
// (/shopify_publish/{pid}/keepOriginalPhoto) holds a listing whose studio photo
// does not match its original.
const STUDIO_PATH_RE = /^products\/[^/]+\/(new_arrivals\/|black_friday\/|shopify\/gen_)/;
const UPLOAD_PATH_RE = /^products\/[^/]+\/shopify\/upload_/;
const INTAKE_PATH_RE = /^products\/[^/]+\/photo(_\d+)?\.(jpe?g|png|webp)$/i;
function pathOf(url) {
  try { return decodeURIComponent(/\/o\/([^?]+)/.exec(new URL(url).pathname)[1]); } catch { return ""; }
}
export function dropOriginals(urls, keepOriginal = false) {
  const isStudio = (u, i) => STUDIO_PATH_RE.test(pathOf(u)) || (i === 0 && UPLOAD_PATH_RE.test(pathOf(u)));
  if (keepOriginal || !urls.some(isStudio)) return urls;
  return urls.filter((u) => !INTAKE_PATH_RE.test(pathOf(u)));
}

// → [{ originalSource, alt, mediaContentType: "IMAGE" }] — the publishing set
// in its reviewed order when given, else hero first then gallery angles,
// de-duplicated. Throws when no usable photo exists.
export function buildMediaPlan(product, cleanTitle, publishPhotos = null, { studio = true, keepOriginal = false } = {}) {
  const urls = [];
  const push = (u) => {
    if (typeof u === "string" && u.trim() !== "" && !urls.includes(u)) urls.push(u);
  };
  if (Array.isArray(publishPhotos) && publishPhotos.length) {
    // The reviewed set REPLACES the record's photos wholesale — a removal in
    // the page must actually remove from the push, so no fallback mixing.
    for (const u of publishPhotos) push(u);
  } else if (studio && studioPhotoOf(product)) {
    // THE WEBSITE SHOWS THE STUDIO PHOTO ONLY (Junid 5 Dec; 6 Dec: kept apart from the app photo — aiPhoto.js).
    // Marathon only: a Concrete listing never takes Marathon's studio photo (studio: false).
    push(studioPhotoOf(product));
  } else {
    push(product?.photoUrl);
    for (const u of Array.isArray(product?.gallery) ? product.gallery : []) push(u);
  }
  if (urls.length === 0) {
    throw new Error("product has no photoUrl — an imageless product is never pushed");
  }
  // /products and /shopify_publish are client-writable; this privileged
  // script must not be a fetch-anything proxy (and Shopify must not be handed
  // arbitrary sources). Product photos live in THE APP'S Firebase Storage
  // bucket, full stop — host alone is not enough, since every Firebase
  // project shares firebasestorage.googleapis.com.
  const APP_STORAGE_PREFIX = "https://firebasestorage.googleapis.com/v0/b/marathon-club.firebasestorage.app/o/";
  for (const u of urls) {
    if (!/^https:\/\//.test(u)) {
      throw new Error(`photo URL is not public HTTPS: ${u.slice(0, 80)}`);
    }
    if (!u.startsWith(APP_STORAGE_PREFIX)) {
      throw new Error(`photo URL is not the app's Firebase Storage bucket — refusing: ${u.slice(0, 80)}`);
    }
  }
  const alt = String(cleanTitle ?? "").trim();
  if (!alt) throw new Error("media alt text requires the cleaned title");
  // `studio` is false for Concrete, whose list goes as it is.
  const send = studio ? dropOriginals(urls, keepOriginal) : urls;
  return send.map((originalSource) => ({ originalSource, alt, mediaContentType: "IMAGE" }));
}

// Every URL must answer 2xx BEFORE the product is created — a 404 photo must
// fail the push, not produce an imageless draft. HEAD first; some CDNs
// mishandle HEAD, so a failing HEAD gets one ranged-GET confirmation.
export async function preflightPhotoUrls(urls) {
  const failures = [];
  for (const url of urls) {
    let ok = false;
    try {
      // Bounded: one hung URL must not stall the whole run.
      const head = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(15000) });
      ok = head.ok;
      if (!ok) {
        const get = await fetch(url, { headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(15000) });
        ok = get.ok;
        if (get.body) await get.body.cancel();
      }
    } catch (e) {
      failures.push(`${url.slice(0, 100)} — ${String(e?.message || e)}`);
      continue;
    }
    if (!ok) failures.push(url.slice(0, 100));
  }
  if (failures.length) {
    throw new Error(`photo preflight failed (${failures.length}):\n  ${failures.join("\n  ")}`);
  }
}

// Fingerprint of a media plan's ordered source URLs. Stored on
// /shopify_sync/{pid} at attach time so a later run can VERIFY that what
// Shopify holds is exactly the reviewed set — Shopify rehosts files, so the
// read-back URLs can never be compared directly.
export function mediaFingerprint(mediaPlan) {
  return createHash("sha1")
    .update(JSON.stringify(mediaPlan.map((m) => m.originalSource)))
    .digest("hex");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Attach media to an existing product and wait for READY. graphql = the
// throttling client from client.mjs. Throws on userErrors, on any FAILED
// file, and on a poll timeout — the caller reports the product as incomplete.
export async function attachMedia(graphql, shopifyProductId, mediaPlan) {
  const created = await graphql(
    `mutation ($productId: ID!, $media: [CreateMediaInput!]!) {
      productCreateMedia(productId: $productId, media: $media) {
        media { id }
        mediaUserErrors { field message }
      }
    }`,
    { productId: shopifyProductId, media: mediaPlan },
    { mutation: true }
  );
  const errs = created.productCreateMedia.mediaUserErrors;
  if (errs?.length) {
    throw new Error(`productCreateMedia userErrors: ${JSON.stringify(errs)}`);
  }

  for (let attempt = 0; attempt < 15; attempt++) {
    const back = await graphql(
      `query ($id: ID!) {
        product(id: $id) {
          media(first: 50) { nodes { id status alt } }
        }
      }`,
      { id: shopifyProductId }
    );
    const nodes = back.product?.media?.nodes ?? [];
    const failed = nodes.filter((n) => n.status === "FAILED");
    if (failed.length) {
      throw new Error(
        `media processing FAILED for ${failed.length} file(s) on ${shopifyProductId} — ` +
          `the product must not ship imageless; fix the photo and re-run.`
      );
    }
    const ready = nodes.filter((n) => n.status === "READY").length;
    if (nodes.length >= mediaPlan.length && ready >= mediaPlan.length) {
      return { count: ready };
    }
    await sleep(2000);
  }
  throw new Error(`media on ${shopifyProductId} not READY after polling — verify in admin before re-running`);
}
