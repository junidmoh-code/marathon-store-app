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
/*@engine*/
import {
  MAX_PER_FORMAT, MAX_TOTAL_PER_DAY, MAX_GENERATIONS_PER_DAY, SECTIONS, formatTime12h, usePolicyEngine,
} from "./PolicyCard.engine.jsx";
export {
  budgetShortfall,
} from "./PolicyCard.engine.jsx";
/*@engine end*/
/*@lifted core1: MAX_PER_FORMAT, MAX_TOTAL_PER_DAY, MAX_GENERATIONS_PER_DAY, budgetShortfall, SECTIONS (PolicyCard.engine.jsx)*/

const SECTION_TITLE = {
  fontSize: 10, letterSpacing: ".14em", textTransform: "uppercase",
  color: GRAY, fontWeight: 700, margin: "18px 0 7px",
};
/*@lifted core2: formatTime12h, nextSuggestedTime (PolicyCard.engine.jsx)*/

export default function PolicyCard({ onNotice, notice }) {/*@lifted usePolicyEngine (PolicyCard.engine.jsx)*/
  const {
    loaded, reels, photos, stories, busy, error, values, total, overTotal, shortfall, overBudget, timeline, addTime, removeTime, changeTime, save,
  } = usePolicyEngine({ onNotice, notice });/*@back*/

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
      <div style={{ fontSize: 12.5, color: GRAY, lineHeight: 1.6 }}>
        This is what runs on its own, every morning at 06:00 SAST — no approval needed, the same
        automated run this queue already fills up from. Change what it makes and when here.
      </div>

      {/* ── Today's timeline ── */}
      <div style={SECTION_TITLE}>Today's timeline</div>
      {timeline.length === 0 ? (
        <div style={{ fontSize: 12.5, color: GRAY, padding: "6px 2px" }}>Nothing scheduled — add a time below.</div>
      ) : (
        <div style={{ ...GLASS, padding: "10px 13px", display: "flex", flexDirection: "column", gap: 6 }}>
          {timeline.map((row, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
              <span style={{ color: BLUE_L, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{formatTime12h(row.time)}</span>
              <span style={{ color: "#dfe7ff" }}>{row.label}</span>
            </div>
          ))}
        </div>
      )}

      {SECTIONS.map((s) => {
        const list = asList(values[s.key]);
        return (
          <React.Fragment key={s.key}>
            <div style={SECTION_TITLE}>{s.label} — {list.length} a day</div>
            <div style={{ fontSize: 11.5, color: GRAY, marginBottom: 8 }}>{s.hint}</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
              {list.map((t, i) => (
                <div key={i} style={{ display: "flex", gap: 7, alignItems: "center" }}>
                  <input
                    type="time"
                    value={t}
                    disabled={busy}
                    onChange={(e) => changeTime(s.key, i, e.target.value)}
                    style={{ ...inputStyle, colorScheme: "dark", flex: "0 0 140px" }}
                  />
                  <button disabled={busy} onClick={() => removeTime(s.key, i)}
                          style={{ ...bRed, padding: "8px 12px", fontSize: "0.78rem" }}>
                    Remove
                  </button>
                </div>
              ))}
              {list.length === 0 && (
                <div style={{ fontSize: 11.5, color: GRAY }}>None today — no {s.label.toLowerCase()} will be made.</div>
              )}
            </div>
            <button disabled={busy || list.length >= MAX_PER_FORMAT} onClick={() => addTime(s.key)}
                    style={{ ...bGray, marginTop: 8, padding: "7px 13px", fontSize: "0.76rem",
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
                style={{ ...bBlue, padding: "12px 20px", fontSize: "0.9rem", opacity: busy || overTotal ? 0.5 : 1 }}>
          {busy ? "Saving…" : "Save"}
        </button>
        <span style={{ fontSize: 12, color: overTotal ? RED : GREEN, fontWeight: 700 }}>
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
