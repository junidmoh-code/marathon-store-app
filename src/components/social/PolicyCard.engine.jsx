// ─── ENGINE of PolicyCard.jsx ───
// Moved out of PolicyCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePolicyEngine: the daily autopilot's times per format
import { useEffect, useMemo, useState } from "react";
import { loadSocialPolicy, saveSocialPolicy, DEFAULT_POLICY_TIMES } from "./socialStore";
import { STORY_ALSO_POSTS_TO_FEED, REEL_ALSO_POSTS_TO_STORY } from "./socialCore";
import { asList } from "../../utils/rtdbList";

/*@lift core1*/

// A safety ceiling, not a design opinion. socialDailyAutopilot generates
// sequentially and each Gemini call can take up to three minutes — the UI
// cannot let someone fat-finger a number that would blow the function's own
// 30-minute timeout or turn "a few dollars a day" into a real bill by
// accident. Matches MAX_ITEMS_PER_FORMAT / MAX_ITEMS_PER_DAY in
// functions/index.js — kept equal by eye, not by test: the function clamps
// to its own limit regardless, so a drift here is a UI that lets you type a
// number one save then silently trims, not a way to exceed it for real.
const MAX_PER_FORMAT = 6;
const MAX_TOTAL_PER_DAY = 8;
// ── THE SPEND CAP IS LOWER THAN THE SLOT CEILING, AND THE SCREEN MUST SAY SO ──
// MAX_TOTAL_PER_DAY (8) is how many slots one unattended RUN can finish.
// MAX_IMAGE_GENERATIONS_PER_DAY (4, functions/lib/social-budget.cjs) is how
// many pictures the day is allowed to PAY for. They are different limits for
// different reasons and the smaller one wins.
//
// Without this, a policy of six slots saves cleanly, reads "6 posts a day" in
// green, and then makes four — every day, silently, with the only trace in an
// alarm email. A screen that accepts a setting it knows will not be honoured
// is worse than one that refuses it.
//
// A MIRROR, like STORY_ALSO_POSTS_TO_FEED: the browser never spends anything,
// it only describes what the backend will do. socialFormat.test.js pins the
// two numbers together.
const MAX_GENERATIONS_PER_DAY = 4;

/**
 * How many of a day's slots the budget will not pay for.
 *
 * Exported and pure so it can be tested with numbers rather than by grepping
 * the file for the sentence it produces. A source-text assertion catches the
 * warning being DELETED and nothing else — it goes on passing while the
 * threshold is off by one or the expression is wired to the wrong constant,
 * which is the bug that would actually reach the owner.
 */
export function budgetShortfall(total, cap = MAX_GENERATIONS_PER_DAY) {
  const n = Number(total);
  if (!Number.isFinite(n) || n <= cap) return 0;
  return n - cap;
}

// `singular` is spelled out rather than derived (e.g. stripping a trailing
// "s") because "Stories" does not end in a plain "s" — a regex strip turned
// it into "Storie" on every row of the timeline below.
const SECTIONS = [
  {
    key: "reels", label: "Reels", singular: "Reel",
    // Same conditional shape as the stories hint below, and for the same
    // reason: the second sentence is true only while the backend is making
    // story twins. See REEL_ALSO_POSTS_TO_STORY in socialCore.js.
    hint: REEL_ALSO_POSTS_TO_STORY
      ? "A vertical video, made from a still and encoded when it actually sends — and posted as a story too, the same file."
      : "A vertical video, made from a still and encoded when it actually sends.",
  },
  { key: "photos", label: "Photos", singular: "Photo", hint: "The ordinary feed post — the square-ish 4:5 card." },
  {
    key: "stories", label: "Stories", singular: "Story",
    // The second sentence is only true while the backend is making twins, so
    // it is conditional rather than baked into the string. See
    // STORY_ALSO_POSTS_TO_FEED in socialCore.js.
    hint: STORY_ALSO_POSTS_TO_FEED
      ? "Vertical, one item, gone in 24 hours — and the same picture also goes on the feed."
      : "Vertical, one item, gone in 24 hours.",
  },
];/*@end core1*/
/*@lift core2*/

/** "08:00" -> "8:00 AM". Falls back to the raw string rather than throwing on
 * anything that isn't a clean HH:mm — a malformed value should be visible and
 * fixable, not hidden behind a crash. */
function formatTime12h(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return hhmm;
  const h = Number(m[1]);
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m[2]} ${period}`;
}

function nextSuggestedTime(times) {
  if (!times.length) return "09:00";
  const last = times[times.length - 1];
  const m = /^(\d{1,2}):(\d{2})$/.exec(last);
  if (!m) return "09:00";
  const h = (Number(m[1]) + 2) % 24;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}/*@end core2*/

export {
  MAX_PER_FORMAT, MAX_TOTAL_PER_DAY, MAX_GENERATIONS_PER_DAY, SECTIONS, formatTime12h, nextSuggestedTime,
};

export function usePolicyEngine({ onNotice, notice }) {/*@lift usePolicyEngine*/
  const [loaded, setLoaded] = useState(false);
  const [reels, setReels] = useState([]);
  const [photos, setPhotos] = useState([]);
  const [stories, setStories] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const setters = { reels: setReels, photos: setPhotos, stories: setStories };
  const values = { reels, photos, stories };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const p = await loadSocialPolicy();
        if (cancelled) return;
        // Nothing has EVER been saved: pre-fill with what the function
        // already runs by default, so the screen never opens looking empty
        // and wrong. This is NOT "all three lists are empty" — a deliberate
        // save of "0 reels, 0 photos, 0 stories" (everything off) is a real
        // saved policy and must come back exactly as saved, not bounce back
        // to the non-zero defaults the moment the tab is reopened.
        const start = p.saved ? p : DEFAULT_POLICY_TIMES;
        setReels(start.reels);
        setPhotos(start.photos);
        setStories(start.stories);
      } catch (err) {
        if (!cancelled) setError(String(err?.message || err));
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const total = reels.length + photos.length + stories.length;
  const overTotal = total > MAX_TOTAL_PER_DAY;
  // Not an error — the policy is legal and will save. It simply will not all
  // be made, and saying so here is the only place anyone would find out.
  const shortfall = budgetShortfall(total);
  const overBudget = !overTotal && shortfall > 0;

  // The timeline: every slot, from every section, in the order they'll
  // actually fire — this answers "what's posting when" without anyone having
  // to add up three separate lists by eye.
  const timeline = useMemo(() => {
    const rows = [];
    for (const s of SECTIONS) {
      for (const t of values[s.key]) rows.push({ time: t, label: s.singular });
    }
    return rows.sort((a, b) => a.time.localeCompare(b.time));
  }, [reels, photos, stories]);

  const addTime = (key) => {
    setters[key]((cur) => (cur.length >= MAX_PER_FORMAT ? cur : [...cur, nextSuggestedTime(cur)]));
  };
  const removeTime = (key, i) => {
    setters[key]((cur) => asList(cur).filter((_, idx) => idx !== i));
  };
  const changeTime = (key, i, val) => {
    setters[key]((cur) => asList(cur).map((t, idx) => (idx === i ? val : t)));
  };

  const save = async () => {
    setBusy(true);
    try {
      const res = await saveSocialPolicy({ reels, photos, stories });
      if (res.ok) onNotice({ kind: "ok", text: "Saved — tomorrow's 06:00 SAST run uses this." });
      else onNotice({ kind: "err", text: res.message });
    } finally {
      setBusy(false);
    }
  };/*@end usePolicyEngine*/
  return {
    loaded, setLoaded, reels, setReels, photos, setPhotos, stories, setStories, busy, setBusy, error, setError, setters, values, total, overTotal,
    shortfall, overBudget, timeline, addTime, removeTime, changeTime, save,
  };
}
