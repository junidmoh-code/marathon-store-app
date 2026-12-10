// ─── THE APPROVED PHOTO IS THE DISPLAY PHOTO (S65-PHOTOSYNC, Junid 10 Dec 2026) ─
// Junid, 10 Dec 2026 19:48 (this replaces his 6 Dec S36 rule): "when a photo is
// approved, the product's display photo everywhere (Admin, store app, POS,
// offline mirror) switches to the approved one automatically, no manual step.
// Keep the original intake photos stored but no longer shown as the main photo."
//
// WHY EARLIER ATTEMPTS FAILED (so this one does not repeat them):
//   - S12 photomain (PR #1084) promoted the NEWEST GENERATED photo, approved or
//     not, every 30 minutes → unapproved AI photos became the app photo.
//   - S36 (PR #1129) then made every writer of photoUrl refuse a generated photo
//     (aiPhoto.studioPhotoPatch): approvals went to studioPhotoUrl only, so the
//     app/POS kept the intake photo for ever. S40/S44 kept that ("photoUrl is
//     never written").
//   - The only switch left was inside the Shopify publish legs (NA chain, BF web
//     publisher), which run AFTER naming and stock checks — a product whose name
//     failed or that sold out never reached it.
//
// THE RULE NOW: the approval itself (bf_campaign_2026/picks/{pid}: state
// "approved", shown = the exact image approved, approvedAt) decides the display
// photo, independent of Shopify. Only an APPROVED photo; never a generation that
// was not approved. The original stays stored in photoUrlOriginal (the generator,
// Regenerate and the Black Friday card's "Original" read it) and in photoHistory.
// photoSource { from: "approved", url, approvedAt } marks a switch made by this
// rule, so readers can tell "the original" apart (originalPhotoOf) and so a later
// human change (re-shoot, Undo, edit) is never fought.
//
// Pure: no Firebase import.
import { isAiPhotoUrl } from "./aiPhoto.js";

export const APPROVED_SOURCE = "approved";
const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;
// Writers whose change after an approval is NOT a human decision to keep: S36's one-off restore (the
// reversed rule) and this rule itself. Anything else newer than the approval (edit, undo, re-shoot …) wins.
const NOT_HUMAN = new Set(["photokeep_restore", APPROVED_SOURCE, `${APPROVED_SOURCE}_revert`]);

const isHttp = (u) => typeof u === "string" && /^https:\/\//.test(u);

/** The Storage object path inside a Firebase download URL, or null. Pure. */
export function objectPathOf(url) {
  try {
    const m = /\/o\/([^?]+)/.exec(new URL(String(url)).pathname);
    return m ? decodeURIComponent(m[1]) : null;
  } catch { return null; }
}

/** Same photo: the same Storage object (a new download token is not a new photo), else the same URL. Pure. */
export function samePhoto(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const pa = objectPathOf(a), pb = objectPathOf(b);
  return !!pa && pa === pb;
}

/** Did THIS rule put the current photoUrl there? Pure. */
export function isApprovedSwitch(product) {
  const s = product?.photoSource;
  return !!s && s.from === APPROVED_SOURCE && samePhoto(s.url, product?.photoUrl);
}

/**
 * The product's ORIGINAL photo (what the Black Friday card shows as "Original",
 * what a generation starts from): photoUrlOriginal while the display photo is an
 * approved switch, else photoUrl as before. Pure.
 */
export function originalPhotoOf(product) {
  const p = product || {};
  // An approved switch, or any generated photo shown (AI Studio's Approve): the kept original.
  if ((isApprovedSwitch(p) || isAiPhotoUrl(p.photoUrl)) && isHttp(p.photoUrlOriginal)) return String(p.photoUrlOriginal);
  return typeof p.photoUrl === "string" && p.photoUrl ? p.photoUrl : null;
}

/** The photo an approval makes the display photo, or null (not approved / no exact image). Pure. */
export function approvedUrlOf(pick) {
  if (!pick || pick.state !== "approved") return null;
  return isHttp(pick.shown) ? String(pick.shown) : null;
}

const approvedAtOf = (pick) => Number(pick?.approvedAt) || Number(pick?.at) || 0;

/**
 * PUBLISHED COUNTS AS APPROVED (Junid, 10 Dec 2026 reopen): a studio photo that is the MAIN image of a product
 * live on the website was approved — the app shows it too, not only card approvals. A synthetic pick for decide():
 * the product's generated studioPhotoUrl, when shopify_publish/{pid} is live and on and its first image is exactly
 * that photo. Approved at liveAt, so a re-shoot or edit after it went live still wins. null otherwise. Pure.
 *   publish: { state, liveState, liveAt, media: [first two entries] }
 */
export function publishedPick(product, publish) {
  const studio = product?.studioPhotoUrl;
  if (!isAiPhotoUrl(studio) || !isHttp(studio)) return null;
  if (!publish || publish.state !== "live" || publish.liveState !== "on") return null;
  const media = Array.isArray(publish.media) ? publish.media : [];
  const first = media.find((m) => m && typeof m === "object" && m.type !== "video");
  const path = first && (first.path || objectPathOf(first.url));
  if (!path || path !== objectPathOf(studio)) return null;
  return { state: "approved", shown: String(studio), approvedAt: Number(publish.liveAt) || 0, via: PUBLISHED_VIA };
}
export const PUBLISHED_VIA = "shopify";

/** The approval that decides: an approved card pick, else the published studio photo, else the card pick as is. */
// A card REJECTION of that same studio photo is an explicit "no" and wins over the listing. (A card approval that
// is taken back while its photo is the live listing's main image stays: published counts as approved.)
export function effectivePick(cardPick, published) {
  if (cardPick && cardPick.state === "approved") return cardPick;
  if (cardPick && cardPick.state === "rejected" && published && samePhoto(cardPick.shown, published.shown)) return cardPick;
  return published || cardPick || null;
}

function historyEntry(at, was, next, by) {
  return { url: was, at, by: by ?? null, source: APPROVED_SOURCE, replacedWith: next };
}

/**
 * What to do for one product given its approval (or the lack of one).
 *   product: { photoUrl, photoUrlOriginal, studioPhotoUrl, photoSource, photoUpdatedAt, mergedInto }
 *   pick:    bf_campaign_2026/picks/{pid} (null = none)
 *   at:      serverNowMs (history key, stamps)
 * → { action: "switch" | "revert" | "none", reason, url?, patch? }
 *
 * switch  — approved photo ≠ display photo, and nobody changed the photo by hand since the approval.
 * revert  — the display photo is one THIS rule set, and that approval is gone or now names another
 *           photo that is the original: the original comes back. (A different approved photo is a switch.)
 */
export function decide(pid, product, pick, { at, by = "script:s65-photosync" } = {}) {
  if (!PID_RE.test(String(pid ?? ""))) return { action: "none", reason: "bad-pid" };
  if (!(Number.isFinite(at) && at > 0)) return { action: "none", reason: "no-clock" };
  const p = product || {};
  if (!isHttp(p.photoUrl) && !isHttp(p.photoUrlOriginal)) return { action: "none", reason: "no-product-photo" };
  if (p.mergedInto) return { action: "none", reason: "merged" };
  const url = approvedUrlOf(pick);
  const approvedAt = approvedAtOf(pick);

  if (!url) {
    // No approval (taken back, rejected, never): undo only a switch this rule made.
    // A photo switched because it was PUBLISHED stays when the listing later goes off (sold out, unpublished):
    // published once is approved; only a person changes it back.
    if (isApprovedSwitch(p) && p.photoSource?.via === PUBLISHED_VIA) return { action: "none", reason: "published-kept" };
    if (isApprovedSwitch(p) && isHttp(p.photoUrlOriginal)) return revert(p, at, by, "approval-gone");
    return { action: "none", reason: "not-approved" };
  }
  if (samePhoto(url, p.photoUrl)) return { action: "none", reason: "already-shown" };

  // A HUMAN CHANGE SINCE THE APPROVAL WINS: a re-shoot (photoUpdatedAt is stamped by human uploads only), or any
  // photo write newer than the approval that is not S36's restore or this rule (edit, Undo photo, AI Studio …).
  if (Number(p.photoUpdatedAt) > approvedAt) return { action: "none", reason: "reshot-after-approval" };
  const src = p.photoSource;
  if (src && Number(src.at) > approvedAt && !NOT_HUMAN.has(String(src.from))) return { action: "none", reason: `changed-after-approval:${src.from}` };
  // Writers that stamp neither still leave a photoHistory entry (every photoUrl move records one).
  const later = latestHumanHistory(p.photoHistory);
  if (later && later.at > approvedAt) return { action: "none", reason: `changed-after-approval:history:${later.source}` };

  // The approval is of the ORIGINAL (he approved the app photo after a switch): bring it back.
  if (isApprovedSwitch(p) && samePhoto(url, p.photoUrlOriginal)) return revert(p, at, by, "original-approved");

  const patch = { photoUrl: url, photoSource: { from: APPROVED_SOURCE, at, url, approvedAt, ...(pick.via === PUBLISHED_VIA ? { via: PUBLISHED_VIA } : {}) } };
  const current = isHttp(p.photoUrl) ? p.photoUrl : null;
  // Keep the original: the photo shown now, unless it is itself an approved switch or a generated photo (then the
  // original already kept stays). Never overwrite a kept original with something else.
  if (!isHttp(p.photoUrlOriginal) && current && !isApprovedSwitch(p) && !isAiPhotoUrl(current) && !samePhoto(current, url)) {
    patch.photoUrlOriginal = current;
  }
  // The website and the poster keep reading studioPhotoUrl for a generated photo (aiPhoto.studioPhotoOf).
  if (isAiPhotoUrl(url) && p.studioPhotoUrl !== url) {
    patch.studioPhotoUrl = url;
    patch.studioPhotoSource = { from: APPROVED_SOURCE, at };
  }
  if (current) patch[`photoHistory/${at}`] = historyEntry(at, current, url, by);
  if (!current && !isHttp(p.photoUrlOriginal)) return { action: "none", reason: "no-original" };
  return { action: "switch", reason: "approved", url, patch };
}

/** The newest photoHistory entry written by someone other than S36's restore or this rule: { at, source } | null. */
function latestHumanHistory(h) {
  if (!h || typeof h !== "object") return null;
  let best = null;
  for (const [k, v] of Object.entries(h)) {
    if (!/^\d+$/.test(k) || !v || typeof v !== "object" || NOT_HUMAN.has(String(v.source))) continue;
    // A move TO a generated photo is automatic propagation (the old approval chain's shopify_publish, S12's
    // photomain) — never a person choosing a photo. A human re-shoot / edit / Undo installs a real photo.
    if (isAiPhotoUrl(v.replacedWith)) continue;
    const at = Number(k);
    if (!best || at > best.at) best = { at, source: String(v.source || "edit") };
  }
  return best;
}

function revert(p, at, by, reason) {
  const orig = String(p.photoUrlOriginal);
  if (samePhoto(orig, p.photoUrl)) return { action: "none", reason: "already-original" };
  const patch = { photoUrl: orig, photoSource: { from: `${APPROVED_SOURCE}_revert`, at, url: orig } };
  if (isHttp(p.photoUrl)) patch[`photoHistory/${at}`] = historyEntry(at, p.photoUrl, orig, by);
  return { action: "revert", reason, url: orig, patch };
}

/** The fields decide() reads, for child-by-child reads (never a whole product record). */
export const PRODUCT_FIELDS = Object.freeze(["photoUrl", "photoUrlOriginal", "studioPhotoUrl", "photoSource", "photoUpdatedAt", "mergedInto", "photoHistory"]);
