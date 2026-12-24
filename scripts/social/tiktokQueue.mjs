// ── TIKTOK QUEUE — THE PURE PARTS ────────────────────────────────────────────
// What goes to TikTok, in what order, with what caption. No I/O here; the
// runner is tiktok-poster.mjs and the tests are tiktokQueue.test.mjs.
//
// THE QUEUE is every social_posts record that really went out on Instagram or
// Facebook (results.{instagram|facebook}.state === "ok"). A failed, discarded,
// draft or sample record never qualifies, and inside a family only the members
// that posted OK are used as sources.
//
// A FAMILY is one piece of content that went out in more than one shape: a
// feed post is the 4:5 twin of a story (twinOf), a story can be a reel's twin
// (videoFrom). TikTok gets each family ONCE, keyed by its root id, so the
// ledger can never post the same design twice.
//
//   · any member with a video → one VIDEO post (the reel's mp4);
//   · otherwise → one PHOTO post, preferring the 9:16 story render (it fills a
//     TikTok screen), then the story's own media, then the feed media.
//
// ORDER (Junid, 18 Dec 2026 20:30, replacing the 28 Nov photos-first order): VIDEOS first (they were paid for), oldest
// first; the generated studio photos follow, oldest first. Each new day's output joins the queue by itself. No stories:
// a family made only of story records (a story with no feed post or reel behind it) is never posted; a story that is
// the 9:16 twin of a feed post still supplies that post's render.
//
// SOURCE (Junid, 18 Dec 2026 20:30): only generated social content. A family whose media is not in the generated
// library (tiktokSource.mjs: aiStudio/social/ in the project bucket) is not in the queue at all, so no queue built
// from here (the poster, the handoff queue) can carry an app-gallery photo.

export const SLOTS = ["08:30", "18:30"];        // SAST
export const PER_SLOT = 3;
export const GAP_MIN_MS = 15 * 60000;
export const GAP_MAX_MS = 20 * 60000;
export const MAX_ATTEMPTS = 3;                  // refusals where TikTok created nothing
export const PHOTO_TITLE_MAX = 90;
export const PHOTO_DESC_MAX = 4000;
export const VIDEO_CAPTION_MAX = 2200;
export const VIDEO_MIN_S = 3;
export const VIDEO_MAX_S = 600;
export const PHOTO_MAX_W = 1080;
export const PHOTO_MAX_H = 1920;

import { candidateRefusal } from "./tiktokSource.mjs";

export const familyKey = (p) => (typeof p?.videoFrom === "string" && p.videoFrom) || (typeof p?.twinOf === "string" && p.twinOf) || p.id;

export const postedOk = (p) =>
  !!p && p.status === "posted" && ["instagram", "facebook"].some((k) => p.results?.[k]?.state === "ok");

const formatOf = (p) => p?.format || "feed";
/** The one product every member of the family shows, or null (a flat lay, a pairing): whose number goes on the photo. */
const onePid = (members) => {
  const pids = new Set(members.flatMap((m) => (Array.isArray(m.products) ? m.products : []).map((x) => x?.pid)));
  const [pid] = pids;
  return pids.size === 1 && typeof pid === "string" && pid ? pid : null;
};
const images = (p) => (Array.isArray(p?.media) ? p.media : []).filter((m) => m && m.type === "image" && typeof m.url === "string" && m.url);
const videos = (p) => (Array.isArray(p?.media) ? p.media : []).filter((m) => m && m.type === "video" && typeof m.url === "string" && m.url);


/** Every distinct product (by pid) across a family's records, with the price the record stored, if any. */
export function familyProducts(members) {
  const seen = new Map();
  for (const m of members) for (const p of Array.isArray(m?.products) ? m.products : []) {
    if (!p || typeof p !== "object") continue;
    const k = p.pid || `?${seen.size}`;
    if (!seen.has(k)) seen.set(k, { pid: p.pid || null, handle: p.handle || null, name: p.displayName || p.name || null, price: Number.isFinite(Number(p.price)) && p.price != null ? Number(p.price) : null });
  }
  return [...seen.values()];
}

/**
 * Is a price DRAWN INTO the picture/video that goes to TikTok, and what does it say?
 *   known    relabel-priced.mjs redraws a price on an old picture and records it (weekly.priceRand, one per product, in order)
 *   ocr      a designed picture (compositeSocialDesign draws name + price + outfit total on every generated post and
 *            stores none of it): the picture is read at check time
 *   (a generated reel carries the same design layer as the picture: S106 reads one frame of it like a picture)
 *   unknown  a picture or video that cannot be traced to a record
 * Looked at on 17 Dec 2026: the designed pictures in the backlog show "R850", "WHOLE OUTFIT R...", etc.
 */
export function drawnPrice(members, urls, media) {
  const src = media === "VIDEO"
    ? members.find((m) => videos(m).some((v) => urls.includes(v.url)))
    : members.find((m) => m?.artwork?.story?.url && urls[0] === m.artwork.story.url) || members.find((m) => images(m).some((i) => urls.includes(i.url)));
  if (!src) return { state: "unknown" };
  const prods = Array.isArray(src.products) ? src.products : [];
  if (src.engine === "none" || src.kind === "new_arrivals") return { state: "none" }; // no design layer
  if (src.engine === "reuse-relabelled" || src.weekly?.relabel) {
    const arr = [].concat(src.weekly?.priceRand ?? []);
    if (!arr.length || arr.length !== prods.length || !prods.every((p) => p?.pid) || arr.some((x) => !Number.isFinite(Number(x)))) return { state: "unknown" };
    return { state: "known", prices: Object.fromEntries(prods.map((p, i) => [p.pid, Number(arr[i])])) };
  }
  return { state: "ocr" };
}

/** One TikTok candidate per family, oldest first. `posts` is [{ id, ...record }]. */
export function buildQueue(posts, { onRefused = () => {} } = {}) {
  // Resolve chains (a feed twin of a reel's story twin) to the one root, over every record, posted or not.
  const byId = new Map(posts.map((p) => [p.id, p]));
  const root = (p) => { let k = p.id, cur = p; for (let i = 0; i < 5; i++) { const up = familyKey(cur); if (up === k || !byId.has(up)) return up; k = up; cur = byId.get(up); } return k; };
  const fams = new Map();
  for (const p of posts) {
    if (!postedOk(p)) continue;
    const k = root(p);
    if (!fams.has(k)) fams.set(k, []);
    fams.get(k).push(p);
  }
  const out = [];
  for (const [key, members] of fams) {
    if (members.every((m) => formatOf(m) === "story")) continue; // no stories
    const at = Math.min(...members.map((m) => m.postedAt || m.scheduledAt || m.createdAt || Infinity));
    const caption = members.map((m) => String(m.caption || "")).sort((a, b) => b.length - a.length)[0] || "";
    const kind = members.find((m) => m.kind)?.kind || "single";
    const isAigc = !/arrival/i.test(kind);
    const withVideo = members.find((m) => videos(m).length);
    if (withVideo) {
      out.push({ key, media: "VIDEO", urls: [videos(withVideo)[0].url], caption, kind, isAigc, at, ids: members.map((m) => m.id), products: familyProducts(members), drawn: drawnPrice(members, [videos(withVideo)[0].url], "VIDEO") });
      continue;
    }
    const story = members.find((m) => formatOf(m) === "story");
    const art = members.map((m) => m.artwork?.story?.url).find((u) => typeof u === "string" && u);
    let urls = art ? [art] : story && images(story).length ? images(story).map((m) => m.url) : [];
    if (!urls.length) { const any = members.find((m) => images(m).length); urls = any ? images(any).map((m) => m.url) : []; }
    if (!urls.length) continue;
    out.push({ key, media: "PHOTO", urls: urls.slice(0, 35), caption, kind, isAigc, at, ids: members.map((m) => m.id), pid: onePid(members), products: familyProducts(members), drawn: drawnPrice(members, urls.slice(0, 35), "PHOTO") });
  }
  // THE SOURCE RULE: nothing that is not generated social content is ever a candidate (tiktokSource.mjs): neither by where
  // its files are stored nor by what its record says it is (a "new arrivals" post or an engine:"none"/"reuse" post is a
  // photograph of the product itself, the app-gallery kind of picture).
  const byKey = new Map(fams);
  const productPhoto = (c) => (byKey.get(c.key) || []).some((m) => m?.kind === "new_arrivals" || m?.engine === "none" || m?.engine === "reuse");
  return out.filter((c) => { const why = candidateRefusal(c) || (productPhoto(c) ? "the post is a product photograph (new arrivals / no design), not generated social content" : null); if (why) onRefused(c, why); return !why; }).sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : 1));
}

/** May this family still be posted? Anything that reached TikTok, or may have, never goes again. */
export function eligible(entry) {
  if (!entry) return true;
  if (entry.state === "refused") return (entry.attempts || 0) < MAX_ATTEMPTS;
  return false; // sending, sent, live, failed, unknown
}

/** The next family: the oldest eligible VIDEO (paid for); a generated photo only once no video is left. */
export function pickNext(queue, ledger, _lastMedia, skip = new Set()) {
  const open = queue.filter((c) => !skip.has(c.key) && eligible(ledger?.families?.[c.key]));
  if (!open.length) return null;
  return open.find((c) => c.media === "VIDEO") || open[0];
}

/**
 * Should a run that stopped with this reason be tried again in a few minutes? Only our own side or TikTok being
 * briefly unavailable: never TikTok's audit refusal, a missing connection or a spam limit (those last for hours).
 */
export function retryable(reason) {
  const r = String(reason || "");
  if (/unaudited|not connected|disconnected|spam_risk|too_many|another run/i.test(r)) return false;
  return /check could not run|not reachable|ECONNREFUSED|fetch failed|timeout|aborted|HTTP 5\d\d|internal_error|rate_limit|transient|download failed/i.test(r);
}

/**
 * Quiet rule: which run outcomes reach Junid. Only real failures, each kind at most once a day:
 *   disconnected  TikTok was connected before and is not now (a reconnect is needed)
 *   unreachable   Signal Studio's poster did not answer on two runs in a row
 *   failed        TikTok said FAILED for a post, or a post's outcome is unknown
 *   crashed       the run itself threw
 * Never: the audit refusal (expected until TikTok passes the audit), waiting for the first connection, an empty queue.
 */
export function alertsFor(run, memory, now = Date.now(), day = (t) => new Date(t + 2 * 3600000).toISOString().slice(0, 10)) {
  const out = [];
  const once = (kind, text) => { if (memory.sent?.[kind] !== day(now)) out.push({ kind, text }); };
  if (run.connected === false && memory.everConnected && !run.unreachable) once("disconnected", `TikTok poster: @marathon.club7 is no longer connected to Signal Studio (${run.reason || "no reason given"}). TikTok posting has stopped until it is reconnected.`);
  if (run.unreachable && (memory.unreachableRuns || 0) >= 1) once("unreachable", `TikTok poster: Signal Studio did not answer on two runs in a row (${run.reason || "no answer"}). No TikTok posts are going out.`);
  if (run.failed?.length) once("failed", `TikTok poster: ${run.failed.length} post(s) failed at TikTok: ${run.failed.slice(0, 3).join("; ")}`);
  if (run.crashed) once("crashed", `TikTok poster crashed: ${String(run.crashed).slice(0, 200)}`);
  return out;
}

export function counts(queue, ledger) {
  const f = ledger?.families || {};
  const n = { total: queue.length, photos: 0, videos: 0, posted: 0, pending: 0, failed: 0, waiting: 0 };
  for (const c of queue) {
    n[c.media === "VIDEO" ? "videos" : "photos"]++;
    const e = f[c.key];
    if (!e || eligible(e)) n.waiting++;
    else if (e.state === "live") n.posted++;
    else if (e.state === "sent" || e.state === "sending") n.pending++;
    else n.failed++;
  }
  return n;
}

const HOUSE_SKIP = /^#(marathonclub|sneakersa|shoponline|southafrica|fyp|foryou|foryoupage|tiktok|sneakertok|ootd)$/i;
/** Caption body without its hashtags, plus 3 to 5 tags: up to 2 of the post's own, then the house ones. */
export function captionParts(caption, kind) {
  const text = String(caption || "");
  const seen = new Set();
  const own = (text.match(/#[\p{L}\p{N}_]+/gu) || []).filter((t) => !HOUSE_SKIP.test(t) && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 2);
  const body = text.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, "$1").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  const style = kind === "outfit" || kind === "lookbook" || kind === "flatlay" ? "#OOTD" : "#SneakerTok";
  const tags = [...new Set([...own, "#MarathonClub", style, "#SouthAfrica"])].slice(0, 5);
  return { body, tags };
}

/** Cut at a word boundary, never mid-word, with an ellipsis only when something was cut. */
export function cutWords(s, max) {
  const t = String(s || "").trim();
  if (t.length <= max) return t;
  let room = t.slice(0, Math.max(0, max - 1));
  if (/[\uD800-\uDBFF]$/.test(room)) room = room.slice(0, -1); // never half an emoji
  const at = room.lastIndexOf(" ");
  return `${(at > max * 0.6 ? room.slice(0, at) : room).replace(/[\s,.;:!-]+$/, "")}…`;
}

/** { title, description } within TikTok's limits for the media type. */
export function tiktokText(c) {
  const { body, tags } = captionParts(c.caption, c.kind);
  const tagLine = tags.join(" ");
  if (c.media === "VIDEO") {
    return { title: "", description: `${cutWords(body, VIDEO_CAPTION_MAX - tagLine.length - 2)}\n\n${tagLine}`.trim() };
  }
  const first = body.split(/(?<=[.!?])\s|\n/)[0] || body;
  return { title: cutWords(first, PHOTO_TITLE_MAX), description: `${cutWords(body, PHOTO_DESC_MAX - tagLine.length - 2)}\n\n${tagLine}`.trim() };
}

/** Retry delays for calls that created nothing (ms). */
export const backoff = (attempt) => Math.min(60000, 2000 * 2 ** attempt);

/** A random gap inside the slot spacing. */
export const slotGap = (rand = Math.random) => GAP_MIN_MS + Math.floor(rand() * (GAP_MAX_MS - GAP_MIN_MS));

/**
 * What a reply from Signal Studio's POST /tiktok/post means for the ledger (see social/local.ts).
 *   state:   sent | failed (may be live: never again) | refused (created nothing) | null (leave the entry as it was)
 *   attempt: counts toward MAX_ATTEMPTS (only problems with this item)
 *   abort:   stop the run (the account or service is the problem, not the item)
 */
export function classifyPost(status, json) {
  const kind = json?.kind;
  if (status === 200 && json?.publishId) return { state: "sent", attempt: false, abort: false };
  if (status === 0) return { state: "failed", attempt: false, abort: true };              // no answer at all
  if (kind === "unknown") return { state: "failed", attempt: false, abort: false };
  if (status === 409 && /already sent/.test(String(json?.error))) return { state: "failed", attempt: false, abort: false };
  if (status === 401 || status === 409) return { state: null, attempt: false, abort: true };
  if (status === 502) {
    if (["wait", "limit", "auth", "transient", "unaudited"].includes(kind)) return { state: null, attempt: false, abort: true };
    return { state: "refused", attempt: true, abort: false };                              // permanent: this item
  }
  if (status === 400) return { state: "refused", attempt: true, abort: false };
  return { state: "failed", attempt: false, abort: true };                                 // 500 or odd: may have posted
}

/** A sent post whose status never settled is given up on (never re-posted) after a day. */
export const STUCK_MS = 24 * 3600000;
