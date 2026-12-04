// ── THE WEEKLY MODEL-PHOTO PLAN: 5 FEED + 5 STORIES, NO NEW PICTURE ──────────
// Junid, 4 Dec 2026: five feed posts at 18:30 and five stories at 12:30 a week,
// on Monday, Tuesday, Thursday, Friday and Saturday, with the model photos, and
// NO paid per-image generation (generation is never automatic: AUTO_IMAGE_GENERATION).
//
// So this makes nothing. It re-uses pictures already paid for: a POSTED feed
// post whose record still carries both its 4:5 feed art and its 9:16 story art
// (every generated single does). Each pick must still be live on the website
// and in stock (checked by the caller through loadCandidatesByPid), and not
// posted or queued within RECENT_DAYS. Caption and link come from the LIVE
// product, never from the old post: an old caption can carry a stale name.
// PRICE GATE: the art has the name and price DRAWN INTO the picture, so a source is
// reusable only if its record stored the price it was drawn with (products[0].retailPrice)
// and that equals the live price now. Records made before this gate carry no price and
// are never reused: better no post than a wrong price on a public picture.
// Pure — no clock, no database.
"use strict";

const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 86400000;
const POST_DAYS = [1, 2, 4, 5, 6];        // Mon Tue Thu Fri Sat (getUTCDay)
const FEED_AT = { h: 18, m: 30 };
const STORY_AT = { h: 12, m: 30 };
const RECENT_DAYS = 21;
const GENERATED_BY = "weekly-model-plan";

/** Slots strictly after fromMs: [{ day: "2026-12-07", feedAt, storyAt }] — `count` of them. */
function weekSlots(fromMs, count = 5) {
  const out = [];
  const startDay = Math.floor((fromMs + SAST_OFFSET_MS) / DAY_MS);
  for (let d = 0; d < 400 && out.length < count; d++) {
    const dayIndex = startDay + d;
    const midnight = dayIndex * DAY_MS - SAST_OFFSET_MS;
    if (!POST_DAYS.includes(new Date(midnight + SAST_OFFSET_MS).getUTCDay())) continue;
    const feedAt = midnight + (FEED_AT.h * 60 + FEED_AT.m) * 60000;
    const storyAt = midnight + (STORY_AT.h * 60 + STORY_AT.m) * 60000;
    if (storyAt <= fromMs) continue;                    // a slot already gone is never back-dated
    out.push({ day: new Date(midnight + SAST_OFFSET_MS).toISOString().slice(0, 10), feedAt, storyAt });
  }
  return out;
}

/** A reusable model photo from an old posted feed record, or null. */
function sourceFrom(postId, rec) {
  if (!rec || rec.format !== "feed" || rec.status !== "posted" || rec.kind !== "single") return null;
  const feed = rec.artwork && rec.artwork.feed && rec.artwork.feed.url;
  const story = rec.artwork && rec.artwork.story && rec.artwork.story.url;
  const prods = Array.isArray(rec.products) ? rec.products : [];
  if (!feed || !story || prods.length !== 1 || !prods[0].pid) return null;
  const drawnPrice = Number(prods[0].retailPrice);
  if (!Number.isFinite(drawnPrice) || drawnPrice <= 0) return null;
  return { postId, pid: prods[0].pid, drawnPrice, slot: prods[0].slot || null, feedUrl: feed, storyUrl: story, postedAt: Number(rec.postedAt) || 0 };
}

/**
 * Pick one source per slot. `sources` newest-first or any order (sorted here, oldest-used first);
 * `live` = Map pid → candidate from buildCandidates (absent = not live / not in stock);
 * `busy` = Map pid → latest ms it was posted or is scheduled. Same pid never twice in one plan.
 */
function pickSources(sources, live, busy, slots, nowMs) {
  const eligible = [];
  const seen = new Set();
  for (const s of sources) {
    if (!s || seen.has(s.pid) || !live.has(s.pid)) continue;
    if (Number(live.get(s.pid).retailPrice) !== s.drawnPrice) continue;   // price changed since the art was drawn
    const last = Math.max(busy.get(s.pid) || 0, s.postedAt);
    if (nowMs - last < RECENT_DAYS * DAY_MS) continue;
    seen.add(s.pid);
    eligible.push({ ...s, last });
  }
  eligible.sort((a, b) => a.last - b.last);              // the one not seen for longest first
  return slots.map((slot, i) => (eligible[i] ? { slot, source: eligible[i] } : null)).filter(Boolean);
}

function captionFor(cand) {
  return `${cand.displayName || cand.name} — online now.`;
}

/** The two approved queue records for one pick (feed, story). No price, no model call. */
function buildRecords({ slot, source }, cand, nowMs) {
  const base = {
    kind: "single", engine: "reuse", style: "house", generatedBy: GENERATED_BY, costUSD: 0,
    link: cand.link,
    platforms: { facebook: true, instagram: true, tiktok: false },
    products: [{ pid: source.pid, ...(source.slot ? { slot: source.slot } : {}), displayName: cand.displayName, handle: cand.handle, name: cand.name }],
    status: "approved", createdAt: nowMs, reusedFrom: source.postId, captionSource: "template",
    caption: captionFor(cand),
  };
  return [
    { ...base, format: "feed", twinRole: "weekly-feed", scheduledAt: slot.feedAt, media: [{ type: "image", url: source.feedUrl }], artwork: { feed: { url: source.feedUrl } } },
    { ...base, format: "story", twinRole: "weekly-story", scheduledAt: slot.storyAt, media: [{ type: "image", url: source.storyUrl }], artwork: { story: { url: source.storyUrl } } },
  ];
}

module.exports = { POST_DAYS, FEED_AT, STORY_AT, RECENT_DAYS, GENERATED_BY, weekSlots, sourceFrom, pickSources, buildRecords, captionFor };
