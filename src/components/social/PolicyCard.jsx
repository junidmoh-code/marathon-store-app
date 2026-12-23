// ─── SOCIAL — THE POLICY TAB ──────────────────────────────────────────────────
// How many reels, photos and stories go out a day, and at what time — the
// knobs behind socialDailyAutopilot (functions/index.js), which reads exactly
// this record every morning at 06:00 SAST to build the day's batch. Nothing on
// this screen posts anything itself; it only decides what the unattended run
// will make tomorrow.
//
// ── ONE RECORD, ONE READER ───────────────────────────────────────────────────
// /social_policy is written here and read only by socialDailyAutopilot. A
// missing record is not a broken feature — the function has its own built-in
// defaults, the same ones this screen pre-fills with before anything has ever
// been saved, so the daily rhythm was never depending on this screen existing.
//
// ── TIMES, NOT JUST COUNTS ───────────────────────────────────────────────────
// The count of reels/photos/stories a day is simply how many time slots each
// section has — there is no separate number to keep in sync. Add a time, the
// count goes up; remove one, it goes down.
import React, { useEffect, useMemo, useState } from "react";
import { GRAY, GREEN, RED, BLUE_L, GLASS, bBlue, bGray, bRed, input as inputStyle } from "../stock/ui";
import { loadSocialPolicy, saveSocialPolicy, DEFAULT_POLICY_TIMES } from "./socialStore";
import { STORY_ALSO_POSTS_TO_FEED, REEL_ALSO_POSTS_TO_STORY } from "./socialCore";
import { asList } from "../../utils/rtdbList";
import { T, R, sg } from "../../theme/tokens";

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
];

const SECTION_TITLE = {
  ...sg.groupLabel, color: T.label2, margin: "22px 0 8px",
};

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
}

export default function PolicyCard({ onNotice, notice }) {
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
  };

  if (error) {
    return (
      <div style={{ padding: "12px 14px", fontSize: 12.5, color: RED, lineHeight: 1.6 }}>
        Couldn't load the policy: {error}
      </div>
    );
  }
  if (!loaded) {
    return <div style={{ padding: "12px 14px", fontSize: 12, color: GRAY }}>Loading…</div>;
  }

  return (
    <div style={{ padding: "12px 14px 40px" }}>
      <div style={{ fontSize: 13, color: T.label2, lineHeight: 1.6 }}>
        This is what runs on its own, every morning at 06:00 SAST — no approval needed, the same
        automated run this queue already fills up from. Change what it makes and when here.
      </div>

      {/* ── Today's timeline ── */}
      <div style={SECTION_TITLE}>Today's timeline</div>
      {timeline.length === 0 ? (
        <div style={{ fontSize: 13, color: T.label2, padding: "6px 2px" }}>Nothing scheduled — add a time below.</div>
      ) : (
        <div style={{ ...GLASS, ...sg.card, padding: "5px 15px", display: "flex", flexDirection: "column" }}>
          {timeline.map((row, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: i < timeline.length - 1 ? `1px solid ${T.separator}` : "none", fontSize: 14 }}>
              <span style={{ color: T.label, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{formatTime12h(row.time)}</span>
              <span style={{ color: T.label2, textAlign: "right" }}>{row.label}</span>
            </div>
          ))}
        </div>
      )}

      {SECTIONS.map((s) => {
        const list = asList(values[s.key]);
        return (
          <React.Fragment key={s.key}>
            <div style={SECTION_TITLE}>{s.label} — {list.length} a day</div>
            <div style={{ fontSize: 12, color: T.label3, marginBottom: 10, lineHeight: 1.45 }}>{s.hint}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {list.map((t, i) => (
                <div key={i} style={{ display: "flex", gap: 7, alignItems: "center" }}>
                  <input
                    type="time"
                    value={t}
                    disabled={busy}
                    onChange={(e) => changeTime(s.key, i, e.target.value)}
                    style={{ ...inputStyle, ...sg.field, minHeight: 46, boxSizing: "border-box", fontVariantNumeric: "tabular-nums", colorScheme: "dark", flex: "0 0 140px" }}
                  />
                  <button disabled={busy} onClick={() => removeTime(s.key, i)}
                          style={{ ...bRed, ...sg.danger, minHeight: 46, padding: "8px 14px", fontSize: 13 }}>
                    Remove
                  </button>
                </div>
              ))}
              {list.length === 0 && (
                <div style={{ fontSize: 11.5, color: GRAY }}>None today — no {s.label.toLowerCase()} will be made.</div>
              )}
            </div>
            <button disabled={busy || list.length >= MAX_PER_FORMAT} onClick={() => addTime(s.key)}
                    style={{ ...bGray, marginTop: 8, minHeight: 44, padding: "7px 15px", fontSize: 13,
                             opacity: list.length >= MAX_PER_FORMAT ? 0.45 : 1 }}>
              + Add a time
            </button>
            {list.length >= MAX_PER_FORMAT && (
              <div style={{ fontSize: 10.5, color: GRAY, marginTop: 5 }}>{MAX_PER_FORMAT} a day is the most one format runs.</div>
            )}
          </React.Fragment>
        );
      })}

      <div style={{ marginTop: 22, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button disabled={busy || overTotal} onClick={save}
                style={{ ...bBlue, ...sg.primary, minHeight: 50, padding: "12px 32px", fontSize: 15, opacity: busy || overTotal ? 0.5 : 1 }}>
          {busy ? "Saving…" : "Save"}
        </button>
        <span style={{ fontSize: 14, color: overTotal ? RED : GREEN, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
          {total} post{total === 1 ? "" : "s"} a day
        </span>
      </div>
      {/* ── WHAT THE NUMBERS ABOVE ACTUALLY PRODUCE ──────────────────────────
          The counts above are GENERATIONS — how many pictures get made and
          paid for. What reaches the accounts is more, because every story's
          picture is posted to the feed as well, so "1 photo" on this screen
          is not "1 photo on the feed". Spelling that out here is the whole
          reason this line exists: without it the screen quietly disagrees
          with the feed, and the screen looks wrong. Derived, never
          hardcoded — change a count above and this follows. */}
      {total > 0 && (() => {
        // ── WHAT THE NUMBERS ABOVE ACTUALLY PRODUCE ──────────────────────────
        // The counts are SLOTS — one item made per slot. What reaches the
        // accounts is more than that whenever stories are twinned, because a
        // story's picture is posted to the feed as well. Saying so here is the
        // whole point: without it the screen reads "1 photo" while four photos
        // land, and a screen that quietly disagrees with the feed is one you
        // stop trusting.
        //
        // Everything below is DERIVED. Change a count above and this follows,
        // and if the twin is ever switched off the sentence changes with it
        // rather than promising copies nobody is making.
        const twins = STORY_ALSO_POSTS_TO_FEED ? stories.length : 0;
        const feedPhotos = photos.length + twins;
        const feedPosts = feedPhotos + reels.length;
        // A reel's story twin shares the reel's ENCODED VIDEO, so it costs no
        // generation and no second encode — the same "nothing extra made"
        // argument the feed twin makes about a picture.
        const reelStories = REEL_ALSO_POSTS_TO_STORY ? reels.length : 0;
        const allStories = stories.length + reelStories;
        const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
        return (
          <div style={{ fontSize: 11.5, color: GRAY, marginTop: 8, lineHeight: 1.55 }}>
            On Instagram and Facebook that lands as <strong>{plural(feedPosts, "feed post", "feed posts")}</strong>
            {feedPosts > 0 && <> ({plural(feedPhotos, "photo", "photos")}, {plural(reels.length, "reel", "reels")})</>}
            {allStories > 0 && <> and <strong>{plural(allStories, "story", "stories")}</strong></>}.
            {twins > 0 && " Each story's picture goes on the feed too — one picture, both places, nothing extra made."}
            {reelStories > 0 && " Each reel goes out as a story too — the same video file, encoded once."}
          </div>
        );
      })()}
      {overBudget && (
        <div style={{ fontSize: 11.5, color: RED, marginTop: 8, lineHeight: 1.5 }}>
          Only <strong>{MAX_GENERATIONS_PER_DAY} pictures a day</strong> are paid for, so {shortfall} of
          these {total} would be skipped every day. Remove {shortfall} time{shortfall === 1 ? "" : "s"} above,
          or raise the cap in <code>functions/lib/social-budget.cjs</code> — that one is a decision about money.
        </div>
      )}
      {overTotal && (
        <div style={{ fontSize: 11.5, color: RED, marginTop: 8, lineHeight: 1.5 }}>
          {MAX_TOTAL_PER_DAY} a day is the most one unattended run makes — remove a time above to save.
        </div>
      )}

      {notice && (
        <div style={{ fontSize: 12, fontWeight: 700, padding: "12px 2px 0", color: notice.kind === "err" ? RED : GREEN }}>
          {notice.text}
        </div>
      )}
    </div>
  );
}
