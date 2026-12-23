// ─── SOCIAL — THE FULL-PAGE TAB ──────────────────────────────────────────────
// One place where every piece of generated content waits for Junid. A home-row
// entry opens THIS page; four tabs sit under one sticky header:
//
//   Queue          the approval queue (Part 1) — the point of the whole thing
//   Style library  photos and videos he likes, feeding the generator (Part 2)
//   Generate       pick a post type, produce the post (Part 3)
//   Policy         how many reels/photos/stories a day and at what times, for
//                  the unattended 06:00 SAST run (socialDailyAutopilot)
//
// Chrome is copied from ShopifyPublishView, not invented: the same top bar,
// the same sticky filter row, the same stock/ui.js tokens, the same
// separator-list rows. NO MODALS — an expanded row edits in place, exactly as
// the publishing product page does.
//
// ── WHAT THIS SCREEN CAN AND CANNOT DO ───────────────────────────────────────
// It can approve, edit the caption, change platforms, reschedule and discard.
// It CANNOT post. The browser never talks to Instagram, Facebook or TikTok —
// it cannot hold the tokens, exactly as it cannot hold the Shopify client
// secret. Approving writes `status: "approved"` and stops; the Mac mini
// publisher (scripts/social/publish.mjs, launchd, alongside the Shopify
// reconciler) is what sends, and it re-checks approval itself at the moment of
// sending.
//
// ── LOAD DISCIPLINE ──────────────────────────────────────────────────────────
// Posts are read one bounded indexed query per status; the style library pages
// newest-first and lazily; every thumbnail is loading="lazy" and a video
// reference shows its captured poster frame, never a <video src>. See
// socialStore.js for the read contract this screen is built to.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FONT, GRAY, GREEN, RED, AMBER, BLUE_L, GLASS, tabOn, tabOff, input as inputStyle, bBlue, bGray, bGreen, bRed } from "../stock/ui";
import {
  PLATFORMS, PLATFORM_KEYS, QUEUE_FILTERS, CAPTION_MAX,
  postKind, platform, enabledPlatforms, postReadiness, isSendingSoon, describePost, resultLine,
  formatSlot, toLocalInput, fromLocalInput, captionFor, needsVerification, groupTwins,
} from "./socialCore";
import { asList } from "../../utils/rtdbList";
import {
  loadPostsByStatuses, approvePost, unapprovePost, postNow, discardPost, retryPost,
  editCaption, reschedulePost, setPlatforms, resolveSending,
} from "./socialStore";
import RowBoundary from "./RowBoundary";
import StyleLibraryCard from "./StyleLibraryCard";
import GenerateCard from "./GenerateCard";
import PolicyCard from "./PolicyCard";
import AlbumCard from "./AlbumCard";
import { requestPublisherRevive, loadPublisherHeartbeat } from "./socialStore";
import { publisherStatus } from "./publisherHealth";
import { T, R, sg } from "../../theme/tokens";

const TABS = [
  { key: "queue", label: "Queue" },
  { key: "album", label: "Album" },
  { key: "library", label: "Style library" },
  { key: "generate", label: "Generate" },
  { key: "policy", label: "Policy" },
];

// ── PUBLISHER STATE, AND THE BUTTON THAT REVIVES IT ──────────────────────────
// The publisher is a launchd agent on a Mac mini. On 31 Aug 2026 it stopped
// firing for 625 minutes and the only cure was an ssh session and a launchctl
// command. Owner: "I need one quick button to revive without having to open a
// session."
//
// The browser cannot reach the mini — no public address, and opening a port
// for this would be a security hole to save a click. So the button writes a
// timestamped REQUEST to RTDB and the mini's watchdog, which polls every two
// minutes, does the kickstart. That is why the confirmation says "within two
// minutes" rather than pretending it is instant.
function PublisherStrip() {
  const [tick, setTick] = useState(undefined);   // undefined = not read yet
  const [readErr, setReadErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState(null);

  const read = useCallback(async () => {
    const r = await loadPublisherHeartbeat();
    setTick(r.ok ? r.lastTickAt : null);
    setReadErr(r.ok ? null : r.message || "unknown error");
  }, []);
  useEffect(() => { read(); }, [read]);

  const revive = async () => {
    setBusy(true);
    const r = await requestPublisherRevive();
    setBusy(false);
    setSaid(r.ok
      ? "Asked the Mac mini to restart the publisher — it picks this up within two minutes."
      : (r.message || "Could not send the request."));
    if (r.ok) setTimeout(read, 2500);
  };

  if (tick === undefined) return null;           // say nothing until we know
  // A heartbeat that could not be READ is not a missing heartbeat.
  const st = readErr
    ? { state: "unknown", text: `Couldn't read the publisher's heartbeat: ${readErr}` }
    : publisherStatus(tick, Date.now());
  const colour = st.state === "down" ? RED : st.state === "late" ? AMBER : st.state === "ok" ? GREEN : GRAY;

  return (
    <div style={{ ...sg.card, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
                  padding: "8px 12px", margin: "12px 14px 8px",
                  border: `1px solid ${st.state === "down" ? "rgba(255,69,58,.5)" : T.cardRim}`,
                  borderRadius: R.md }}>
      <span style={{ width: 8, height: 8, borderRadius: 8, background: colour, flex: "0 0 auto" }} />
      <span style={{ fontSize: 13, fontWeight: 600, color: colour, minWidth: 0 }}>{st.text}</span>
      <button onClick={revive} disabled={busy}
              style={{ ...bGray, fontSize: 13, minHeight: 44, borderRadius: R.sm, marginLeft: "auto" }}>
        {busy ? "asking…" : "Revive publisher"}
      </button>
      {said && <span style={{ fontSize: 12, color: T.label3, flexBasis: "100%" }}>{said}</span>}
    </div>
  );
}

const STATUS_BADGE = {
  draft: { label: "draft", color: AMBER, border: "rgba(251,191,36,.55)" },
  approved: { label: "approved", color: GREEN, border: "rgba(74,222,128,.7)" },
  posting: { label: "posting…", color: "#D3D8E2", border: "rgba(211,216,226,.5)" },
  posted: { label: "posted", color: GREEN, border: "rgba(74,222,128,.8)" },
  failed: { label: "failed", color: RED, border: "rgba(248,113,113,.6)" },
  discarded: { label: "discarded", color: GRAY, border: "rgba(255,255,255,.18)" },
  // A lookbook sample: shown, never scheduled, never posted.
  sample: { label: "sample", color: "#FFD6AD", border: "rgba(255,197,143,.6)" },
};

// Where one queue item goes: "REEL + STORY", "STORY + FEED". The twins are
// one picture published to two surfaces, not two posts (groupTwins).
function SurfacesChip({ formats }) {
  if (!formats || formats.length < 2) return null;
  return (
    <span style={{ fontSize: 11, fontWeight: 800, color: T.label2, border: `1px solid ${T.cardRim}`, background: T.fill2,
                   borderRadius: R.pill, padding: "3px 9px", whiteSpace: "nowrap", flexShrink: 0 }}>
      {formats.map((f) => f.toUpperCase()).join(" + ")}
    </span>
  );
}

// The picture at full size, one tap away. Images only: a video's poster frame
// is not the post.
function FullSize({ media, large }) {
  const first = (media || [])[0];
  if (!first || first.type !== "image" || !first.url) return null;
  return (
    <a href={first.url} target="_blank" rel="noopener noreferrer"
       style={{ display: "block", marginBottom: 12, width: large ? "100%" : 160, maxWidth: 420 }}>
      <img src={first.url} alt="" loading="lazy"
           style={{ width: "100%", borderRadius: R.sm, border: `1px solid ${T.cardRim}`, background: T.elev3, display: "block" }} />
      <span style={{ display: "inline-block", padding: "8px 0", fontSize: 12, fontWeight: 700, color: T.accentText }}>Open full size</span>
    </a>
  );
}

// The gap between pressing Post now and the post appearing. Up to one tick.
// Shown as its own chip rather than by changing the status, because the status
// is still genuinely "approved" — the publisher has not claimed it yet, and
// writing "posting" here would be the queue guessing at something the claim
// transaction owns.
function SendingChip() {
  return (
    <span style={{ fontSize: 11, fontWeight: 800, color: AMBER, border: `1px solid ${AMBER}55`, background: `${AMBER}22`,
                   borderRadius: R.pill, padding: "3px 9px", whiteSpace: "nowrap", flexShrink: 0 }}>
      GOING OUT…
    </span>
  );
}

function StatusChip({ status }) {
  const b = STATUS_BADGE[status] || STATUS_BADGE.draft;
  return (
    <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".04em", color: b.color, border: `1px solid ${b.border}`, background: T.fill2,
                   borderRadius: R.pill, padding: "3px 9px", whiteSpace: "nowrap", flexShrink: 0 }}>
      {b.label.toUpperCase()}
    </span>
  );
}

// A post's cover. Videos show their poster frame if the generator or the
// uploader captured one; if not, a plain marker — NEVER a <video src>, which
// would have the row fetch a media body to render a 56px square.
function Cover({ media }) {
  const first = (media || [])[0];
  const src = first && (first.thumbUrl || (first.type === "image" ? first.url : null));
  const box = {
    width: 84, height: 105, borderRadius: R.sm, flexShrink: 0,
    background: T.elev3, border: `1px solid ${T.separator}`,
    display: "flex", alignItems: "center", justifyContent: "center",
    fontSize: 11, color: T.label3, overflow: "hidden",
  };
  if (!src) return <div style={box}>{first?.type === "video" ? "VIDEO" : "—"}</div>;
  return (
    <div style={box}>
      <img src={src} alt="" loading="lazy" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
    </div>
  );
}

// ── ONE QUEUE ROW ────────────────────────────────────────────────────────────
// Collapsed: cover, kind, platforms, schedule, status. Expanded: the caption in
// an editable box, the platform switches, the date, the per-platform result
// lines, and the decisions. Editing happens IN THE ROW — no modal, matching the
// Shopify product page's treatment.
function PostRow({ post, twins = [], formats = [], onChanged, onNotice }) {
  const [open, setOpen] = useState(false);
  const [draftCaption, setDraftCaption] = useState(null);
  const [schedDraft, setSchedDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const kind = postKind(post.kind);
  // What stops this from being APPROVED. Deliberately NOT postBlocker: that
  // refuses anything not already approved, so a draft always fails it. Gating
  // the button on it greyed it forever; keying only its OPACITY on it left the
  // button clickable but painted dead, which reads to a person as broken in
  // exactly the same way. Both are now the same single question.
  // Every surface must be ready, not only the lead (twins: see groupTwins).
  const notReady = postReadiness(post) || twins.map((t) => postReadiness(t)).find(Boolean) || null;
  const caption = draftCaption !== null ? draftCaption : (post.caption || "");
  const captionDirty = draftCaption !== null && draftCaption.trim() !== (post.caption || "").trim();
  const isSample = post.status === "sample";
  // A decision about the item is a decision about every surface it goes to —
  // but only a surface in the SAME state as the one on screen. A twin the
  // publisher has already claimed (posting) or that has posted is never
  // overwritten by a button keyed on its lead's status. Every member is
  // tried; the first failure is the one reported.
  const all = [post, ...twins].filter((p) => p.status === post.status);
  const forAll = (fn) => async () => {
    let failed = null;
    for (const p of all) {
      const r = await fn(p);
      if (r && r.ok === false && !failed) failed = r;
    }
    return failed || { ok: true };
  };

  const run = async (fn, okMsg) => {
    setBusy(true);
    try {
      const res = await fn();
      if (res && res.ok === false) onNotice({ kind: "err", text: res.message });
      else {
        if (okMsg) onNotice({ kind: "ok", text: okMsg });
        await onChanged();
      }
    } finally { setBusy(false); }
  };

  return (
    <div style={{ ...sg.card, padding: 11, marginBottom: 12 }}>
      <div onClick={() => setOpen((o) => !o)} className="sg-press"
           style={{ display: "flex", gap: 12, alignItems: "flex-start", cursor: "pointer" }}>
        <Cover media={post.media} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
            <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: "-0.015em" }}>{kind ? kind.label : post.kind}</span>
            <StatusChip status={post.status} />
            <SurfacesChip formats={formats} />
            {isSendingSoon(post) && <SendingChip />}
          </div>
          <div style={{ fontSize: 13, color: T.label2, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {(post.caption || "").replace(/\s+/g, " ").slice(0, 90) || "no caption"}
          </div>
          <div style={{ fontSize: 12, color: T.label3, marginTop: 6, fontVariantNumeric: "tabular-nums" }}>
            {enabledPlatforms(post).map((k) => platform(k).label).join(" · ") || "no platform"}
            {" · "}
            {isSample ? "never scheduled" : formatSlot(post.scheduledAt)}
          </div>
        </div>
        <span style={{ fontSize: 12, color: GRAY, flexShrink: 0 }}>{open ? "▾" : "▸"}</span>
      </div>

      {open && (
        <div style={{ paddingTop: 12, marginTop: 12, borderTop: `1px solid ${T.separator}` }}>
          {/* ── The media strip. Read-only here: a generated frame is discarded
              by discarding the post, not by quietly editing its contents. ── */}
          {asList(post.media).length > 1 && (
            <div style={{ display: "flex", gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
              {asList(post.media).map((m, i) => (
                <Cover key={i} media={[m]} />
              ))}
            </div>
          )}

          <FullSize media={post.media} large={isSample} />
          {isSample ? (
            <div style={{ fontSize: 11.5, color: GRAY, lineHeight: 1.5, marginBottom: 6 }}>{post.caption}</div>
          ) : (<>
          <div style={{ ...sg.groupLabel, marginBottom: 6 }}>
            Caption
          </div>
          <textarea
            value={caption}
            maxLength={CAPTION_MAX}
            onChange={(e) => setDraftCaption(e.target.value)}
            rows={5}
            style={{ ...inputStyle, ...sg.field, width: "100%", boxSizing: "border-box", resize: "vertical", lineHeight: 1.45, fontSize: 14 }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 5, gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: T.label3, fontVariantNumeric: "tabular-nums" }}>{caption.length}/{CAPTION_MAX}</span>
            {captionDirty && (
              <div style={{ display: "flex", gap: 6 }}>
                <button disabled={busy} onClick={() => setDraftCaption(null)} style={{ ...bGray, minHeight: 44, padding: "6px 14px", fontSize: 13 }}>Cancel</button>
                <button disabled={busy}
                        onClick={() => run(() => editCaption(post.id, draftCaption).then((r) => { if (r.ok) setDraftCaption(null); return r; }), "Caption saved.")}
                        style={{ ...bBlue, ...sg.tinted, minHeight: 44, padding: "6px 14px", fontSize: 13 }}>Save caption</button>
              </div>
            )}
          </div>

          {post.link && (
            <div style={{ fontSize: 11, color: BLUE_L, marginTop: 8, wordBreak: "break-all" }}>{post.link}</div>
          )}
          {twins.length > 0 && (
            <div style={{ fontSize: 11, color: GRAY, marginTop: 8, lineHeight: 1.5 }}>
              The same picture also goes out as a {twins.map((t) => (t.format || "feed")).join(" and ")} — one
              generation, published to {formats.length} places. Every decision below applies to all of them.
            </div>
          )}

          {/* ── Platforms ── */}
          <div style={{ ...sg.groupLabel, margin: "16px 0 8px" }}>
            Going to
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {PLATFORMS.map((p) => {
              const on = post.platforms?.[p.key] === true;
              return (
                <button key={p.key} disabled={busy}
                        onClick={() => run(forAll((x) => setPlatforms(x.id, { ...x.platforms, [p.key]: !on })))}
                        style={{ ...(on ? tabOn : tabOff), minHeight: 44, padding: "6px 14px", fontSize: 13 }}>
                  {p.label}
                </button>
              );
            })}
          </div>

          {/* ── Schedule ── */}
          <div style={{ ...sg.groupLabel, margin: "16px 0 8px" }}>
            Scheduled for
          </div>
          {/* ── WRITES ON COMMIT, NOT ON KEYSTROKE ────────────────────────
              A datetime-local fires change on every edited segment, so writing
              from onChange sent a database write per keystroke — and, worse,
              wrote whatever half-typed date existed in between. Typing the year
              passes through "0002", which parses to 1902 and is refused, so the
              reviewer got an error toast while still typing a perfectly valid
              date. The draft is local until blur or Enter. ── */}
          <input
            type="datetime-local"
            value={schedDraft !== null ? schedDraft : toLocalInput(post.scheduledAt)}
            disabled={busy}
            onChange={(e) => setSchedDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            onBlur={() => {
              if (schedDraft === null) return;
              const ms = fromLocalInput(schedDraft);
              setSchedDraft(null);
              if (ms === null) { onNotice({ kind: "err", text: "That is not a valid date and time." }); return; }
              if (ms === Number(post.scheduledAt)) return;   // nothing changed
              run(forAll((x) => reschedulePost(x.id, ms)), "Rescheduled.");
            }}
            style={{ ...inputStyle, ...sg.field, minHeight: 46, maxWidth: "100%", boxSizing: "border-box", fontSize: 14, fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
          />
          <div style={{ fontSize: 10.5, color: GRAY, marginTop: 4 }}>
            South African time. An approved post with no date goes out on the next run.
          </div>
          </>)}

          {/* ── What each platform did ── */}
          {post.results && Object.keys(post.results).length > 0 && (
            <>
              <div style={{ ...sg.groupLabel, margin: "16px 0 8px" }}>
                Send results
              </div>
              {PLATFORM_KEYS.filter((k) => post.results[k]).map((k) => {
                const state = post.results[k].state;
                const unconfirmed = needsVerification(post, k);
                return (
                  <div key={k} style={{ marginBottom: unconfirmed ? 9 : 3 }}>
                    <div style={{ fontSize: 11.5, color: state === "ok" ? GREEN : state === "skipped" ? GRAY : RED }}>
                      <strong>{platform(k).label}</strong> — {resultLine(post, k)}
                      {post.results[k].permalink && (
                        <> · <a href={post.results[k].permalink} target="_blank" rel="noopener noreferrer"
                               style={{ color: BLUE_L }}>open</a></>
                      )}
                    </div>
                    {/* ── THE ANSWER ONLY A PERSON HAS ────────────────────
                        We asked the platform to publish and never heard back.
                        The publisher will not guess — guessing wrong posts
                        twice — so it holds the item and asks here. Without
                        this control the held state was a dead end. ── */}
                    {unconfirmed && (
                      <div style={{ marginTop: 5, paddingLeft: 2 }}>
                        <div style={{ fontSize: 11, color: AMBER, marginBottom: 5, lineHeight: 1.45 }}>
                          Open {platform(k).label} and look. Is this post there?
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button disabled={busy}
                                  onClick={() => run(() => resolveSending(post.id, k, true), "Marked as posted — it will not be sent again.")}
                                  style={{ ...bGreen, ...sg.ok, minHeight: 44, padding: "6px 14px", fontSize: 13 }}>
                            Yes, it posted
                          </button>
                          <button disabled={busy}
                                  onClick={() => run(() => resolveSending(post.id, k, false), "Marked as not posted — it can be tried again.")}
                                  style={{ ...bGray, minHeight: 44, padding: "6px 14px", fontSize: 13 }}>
                            No, it didn't
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}

          {/* ── Decisions ── */}
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginTop: 16 }}>
            {post.status === "draft" && (
              <button disabled={busy || !!notReady}
                      onClick={() => run(forAll((x) => approvePost(x.id)), "Approved — it goes out on its scheduled run.")}
                      style={{ ...bGreen, ...sg.primary, minHeight: 46, padding: "10px 22px", opacity: notReady ? 0.45 : 1, cursor: notReady ? "not-allowed" : "pointer" }}>
                Approve
              </button>
            )}
            {post.status === "approved" && (
              <button disabled={busy} onClick={() => run(forAll((x) => unapprovePost(x.id)), "Back in the queue — it will not be posted.")}
                      style={{ ...bGray, minHeight: 46 }}>
                Un-approve
              </button>
            )}
            {/* ── POST NOW ────────────────────────────────────────────────
                Only ever on an APPROVED item, so it cannot become a way to
                publish something that never passed the approval gate. It moves
                the schedule to now; the publisher on the mini does the posting
                on its next tick, with every existing check still applied. ── */}
            {post.status === "approved" && (
              <button disabled={busy}
                      onClick={() => run(forAll((x) => postNow(x.id)), "Going out on the next tick — within about two minutes.")}
                      style={{ ...bGreen, ...sg.primary, minHeight: 46, padding: "10px 22px" }}>
                Post now
              </button>
            )}
            {post.status === "failed" && (
              <button disabled={busy} onClick={() => run(forAll((x) => (x.status === "failed" ? retryPost(x.id, x) : { ok: true })), "Back in the queue. Anything already posted stays posted.")}
                      style={{ ...bBlue, ...sg.tinted, minHeight: 46 }}>
                Put back in the queue
              </button>
            )}
            {post.status !== "discarded" && post.status !== "posted" && (
              <button disabled={busy} onClick={() => run(forAll((x) => discardPost(x.id)), "Discarded.")} style={{ ...bRed, ...sg.danger, minHeight: 46, marginLeft: "auto" }}>
                Throw away
              </button>
            )}
          </div>
          {isSendingSoon(post) && (
            <div style={{ fontSize: 11.5, color: AMBER, marginTop: 8 }}>
              Due now — the publisher picks it up on its next tick, within about two minutes.
            </div>
          )}
          {notReady && post.status === "draft" && (
            <div style={{ fontSize: 11.5, color: AMBER, marginTop: 8 }}>Can't approve yet — {notReady}</div>
          )}

          {/* ── EXACTLY WHAT WILL BE SENT ───────────────────────────────────
              The queue stores one caption; each platform receives it shaped to
              its own fields (TikTok splits a 150-char title off the front).
              Showing it here means the difference is never a surprise after
              the fact. ── */}
          {enabledPlatforms(post).includes("tiktok") && (
            <div style={{ marginTop: 12, fontSize: 11, color: GRAY, lineHeight: 1.5 }}>
              <strong style={{ color: "#F0F2F7" }}>TikTok title:</strong> {captionFor(post, "tiktok").title || "—"}
            </div>
          )}
          <div style={{ fontSize: 10.5, color: GRAY, marginTop: 10 }}>
            {describePost(post)} · created {formatSlot(post.createdAt)}
          </div>
        </div>
      )}
    </div>
  );
}

// ── THE QUEUE ────────────────────────────────────────────────────────────────
function Queue({ notice, onNotice }) {
  const [filter, setFilter] = useState("draft");
  const [posts, setPosts] = useState(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState(null);

  const statuses = QUEUE_FILTERS.find((f) => f.key === filter)?.statuses || [filter];

  const load = useCallback(async () => {
    setError(null);
    try {
      const { posts: p, truncated: t } = await loadPostsByStatuses(statuses);
      setPosts(p);
      setTruncated(t);
    } catch (err) {
      setPosts([]);
      setError(String(err?.message || err));
    }
    // statuses is a fresh array every render (QUEUE_FILTERS.find), so it is
    // compared by its own content, not identity — join() gives a stable key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses.join(",")]);

  useEffect(() => { load(); }, [load]);

  // ── WHILE SOMETHING IS ON ITS WAY OUT, WATCH FOR IT LANDING ────────────────
  // The queue is otherwise loaded once. That is right for a list somebody is
  // reading, and wrong for the two minutes after Post now: the row would go on
  // saying "GOING OUT…" long after the post had actually landed, which is a
  // worse lie than the silence it replaced.
  //
  // So it polls ONLY while at least one post is genuinely due and unclaimed,
  // and stops the moment none is. No websocket, no listener left running on a
  // screen nobody is looking at, and no polling at all in the normal case.
  // asList, not `posts.some`. `posts` starts as null — that is deliberate, it
  // is how the render below tells "still loading" from "genuinely nothing here"
  // — and this line ran on the FIRST render, before any fetch. It threw
  // "null is not an object (evaluating 's.some')" on every single open of the
  // card, which is the outage this branch exists to fix (introduced #441).
  const anySending = asList(posts).some((p) => isSendingSoon(p));
  useEffect(() => {
    if (!anySending) return undefined;
    const t = setInterval(() => { load(); }, 20000);
    return () => clearInterval(t);
  }, [anySending, load]);

  const onChanged = useCallback(async () => { await load(); }, [load]);

  return (
    <div style={{ padding: "6px 14px 0" }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
        {QUEUE_FILTERS.map(({ key, label }) => (
          <button key={key} onClick={() => setFilter(key)}
                  style={{ ...(filter === key ? tabOn : tabOff), flex: "1 1 96px", minHeight: 44, padding: "6px 14px", fontSize: 13 }}>
            {label}
          </button>
        ))}
      </div>

      {notice && (
        <div style={{ fontSize: 12, fontWeight: 700, padding: "8px 2px", color: notice.kind === "err" ? RED : GREEN }}>
          {notice.text}
        </div>
      )}
      {error && (
        <div style={{ ...sg.danger, borderRadius: R.md, fontSize: 13, padding: "11px 13px", lineHeight: 1.5, marginBottom: 10, overflowWrap: "anywhere" }}>
          Couldn't load the queue: {error}
          <div style={{ color: T.label2, fontWeight: 400, marginTop: 6 }}>
            If this says permission denied, the /social_posts console rule has not been
            pasted yet — run <code>node scripts/social/print-social-rules.mjs</code>.
          </div>
        </div>
      )}
      {!error && posts === null && <div style={{ ...sg.card, fontSize: 13, color: T.label2, padding: "15px 17px" }}>Loading…</div>}
      {!error && posts && posts.length === 0 && (
        <div style={{ ...sg.card, fontSize: 14, color: T.label2, padding: "27px 19px", textAlign: "center", lineHeight: 1.6 }}>
          Nothing here.{filter === "sample" ? " Lookbook samples appear here once they are made." : ""}{filter === "draft" ? " Generate some posts and they'll queue up for you." : ""}
        </div>
      )}
      {/* Each row inside its OWN boundary. One post that cannot render is one
          red row with its id and a Discard button — not the whole card gone.
          Discard is the right escape hatch here because it is reversible: the
          record keeps every field and moves to the "discarded" filter, where
          it can be looked at rather than being lost. */}
      {groupTwins(asList(posts)).map(({ lead: p, twins, formats }) => (
        <RowBoundary key={p.id} recordId={p.id} label="post" resetKey={p.rowKey}
                     actionLabel="Discard it"
                     onAction={async () => { for (const x of [p, ...twins]) await discardPost(x.id); await onChanged(); }}>
          <PostRow post={p} twins={twins} formats={formats} onChanged={onChanged} onNotice={onNotice} />
        </RowBoundary>
      ))}
      {truncated && (
        <div style={{ fontSize: 11, color: AMBER, padding: "12px 2px" }}>
          Showing the most recent {asList(posts).length} — there are more in this state.
        </div>
      )}
    </div>
  );
}

export default function SocialView({ products = [], onExit }) {
  const [tab, setTab] = useState("queue");
  const [notice, setNotice] = useState(null);
  const onNotice = useCallback((n) => {
    setNotice(n);
    if (n && n.kind === "ok") setTimeout(() => setNotice((cur) => (cur === n ? null : cur)), 4000);
  }, []);

  return (
    <div className="sg-screen" style={{ minHeight: "100vh", background: "transparent", color: "#fff", fontFamily: FONT, maxWidth: 880, margin: "0 auto", overflowX: "hidden", paddingBottom: 40 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "50px 14px 12px" }}>
        <div onClick={onExit} className="sg-press"
             style={{ ...sg.quiet, borderRadius: R.pill, padding: "0 13px", minHeight: 44, boxSizing: "border-box", display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <span style={{ fontSize: 13, color: T.label }}>← Switch View</span>
        </div>
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 11, color: T.label2, letterSpacing: "0.04em" }}>Viewing as:</div>
          <div style={{ fontSize: 17, fontWeight: 800, color: T.accentText, letterSpacing: "0.04em" }}>SOCIAL</div>
        </div>
        <div style={{ width: 92 }} />
      </div>

      <div className="sg-blur" style={{ ...sg.bar, position: "sticky", top: 0, zIndex: 20, padding: "10px 14px 12px" }}>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {TABS.map(({ key, label }) => (
            <button key={key} onClick={() => setTab(key)}
                    style={{ ...(tab === key ? tabOn : tabOff), flex: "1 1 96px", minHeight: 44, padding: "7px 12px", fontSize: 13 }}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <PublisherStrip />

      {tab === "queue" && <Queue notice={notice} onNotice={onNotice} />}
      {tab === "album" && <AlbumCard products={products} onNotice={onNotice} />}
      {tab === "library" && <StyleLibraryCard onNotice={onNotice} notice={notice} />}
      {tab === "generate" && <GenerateCard products={products} onNotice={onNotice} notice={notice} onGenerated={() => setTab("queue")} />}
      {tab === "policy" && <PolicyCard onNotice={onNotice} notice={notice} />}
    </div>
  );
}
