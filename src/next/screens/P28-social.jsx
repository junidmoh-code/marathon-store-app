// ─── SOCIAL (P28-social, S145F) ──────────────────────────────────────────────
// you.social: Queue, Album, Generate, Styles. you.social.settings: the policy.
// Every read, rule and write is today's: the hooks below were moved word for word
// out of the old Social cards by the lifter (scripts/diag/newapp/lift/P28-social.json),
// and the buttons call the same exported functions of socialStore.js with the same
// arguments as the old buttons. This file only draws.
//
// Nothing here can post: Approve and Post now only write what the old queue
// writes, and the publisher on the Mac mini does the rest, as today.
import React, { Component, useCallback, useMemo, useState } from "react";
import {
  PLATFORMS, PLATFORM_KEYS, CAPTION_MAX, FORMATS, QUEUE_FILTERS, STORY_ALSO_POSTS_TO_FEED, REEL_ALSO_POSTS_TO_STORY,
  platform, enabledPlatforms, isSendingSoon, describePost, resultLine, formatSlot, toLocalInput, fromLocalInput,
  captionFor, needsVerification, groupTwins,
} from "../../components/social/socialCore";
import {
  approvePost, unapprovePost, postNow, discardPost, retryPost, editCaption, reschedulePost, setPlatforms, resolveSending,
  parseTags, REF_NOTE_MAX, REF_PAGE_SIZE,
} from "../../components/social/socialStore";
import { isFit, albumEmptyState, formatRand } from "../../components/social/socialAlbum";
import { asList } from "../../utils/rtdbList";
import { STATUS_BADGE, usePostRowEngine, usePublisherStripEngine, useSocialQueueEngine } from "../../components/social/SocialView.engine.jsx";
import { FILTERS as ALBUM_FILTERS, useAlbumEngine } from "../../components/social/AlbumCard.engine.jsx";
import { FORMAT_INFO, useGenerateEngine } from "../../components/social/GenerateCard.engine.jsx";
import { useStyleLibraryEngine, useStyleTileEngine } from "../../components/social/StyleLibraryCard.engine.jsx";
import { MAX_GENERATIONS_PER_DAY, MAX_PER_FORMAT, MAX_TOTAL_PER_DAY, SECTIONS, formatTime12h, usePolicyEngine } from "../../components/social/PolicyCard.engine.jsx";
import { useRoot } from "../engine";
import { Button, Group, IconButton, Menu, Page, Photo, Row, Segmented, Sheet, Shelf, SkeletonRows, State, Switch, SwitchRow, Warn, cx, showToast } from "../kit";
import { useNav, useScreen } from "../nav";
import { CheckRow, DateField, Field, TextArea } from "../parts";
import { writeSwitch } from "../writes";
import { useGrow } from "./shared";

// The old cards raise { kind: "ok" | "err", text }. An "ok" went after 4 seconds;
// an error stayed. Module-level, so it never changes: AlbumCard's read depends on it.
export const notify = (n) => { if (n) showToast({ bad: n.kind === "err", icon: "check", text: n.text }, n.kind === "err" ? 0 : 4000); };

// ── Buttons that write stay off until their same-writes test AND review pass (Junid, 22:55) ──
// They are shown, switched off, with "Not tested yet" beside them; never hidden. The jobs:
// approve, unapprove, post-now, put-back, throw-away, save-caption, platforms, schedule,
// yes-posted, not-posted (the made-up data has no unconfirmed post: no same-writes job yet),
// discard-broken, delete-broken (a row that could not be drawn: no job yet), revive,
// generate (paid: never tested by pressing it), style-on, style-save, style-delete,
// add-refs (an upload: no job yet), policy-save.
// The one switch of the new app (src/next/writes.js). One key per write job; a key goes in PASSED
// only with a named passed same-writes test AND review.
const PASSED = {
  "save-caption": true,   // job P28-social/social: edit and save a caption; run 51461979195 (batch 3) + batch 4; review S145F KEYS-0115 PASS
  "unapprove": true,      // job P28-social/social: un-approve an approved post; run 51461979195 (batch 3) + batch 4; review S145F KEYS-0115 PASS
  "style-on": true,       // jobs P28-social/social: switch a style reference off, P28-social-t/...back on; run 51461979195 (batch 3) + batch 4; review S145F KEYS-0115 PASS
  "style-save": true,     // jobs P28-social/social: edit a style reference's note and save it, P28-social-t/...note and tags, saved; run 51461979195 (batch 3) + batch 4; review S145F KEYS-0115 PASS
};
const mayWrite = writeSwitch(PASSED);
/** Every writing handler goes through this: it starts with the switch, so Enter or a double tap cannot get round it. */
const gate = (job, fn) => (...a) => { if (!mayWrite(job)) return undefined; return fn(...a); };
const NOT_TESTED = "Not tested yet";
const Untested = ({ jobs }) => (jobs.every((j) => mayWrite(j)) ? null : <span className="nx-t-fn nx-l2" data-testid="not-tested">{NOT_TESTED}</span>);

const SEGMENTS = [["queue", "Queue"], ["album", "Album"], ["generate", "Generate"], ["styles", "Styles"]];
const STATUS_TONE = { draft: "nx-amber", approved: "nx-green", posting: "nx-amber", posted: "nx-green", failed: "nx-red" };
const title1 = (s) => String(s || "").replace(/^./, (c) => c.toUpperCase());
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ── One record that cannot be drawn is one row that says so (C335) ───────────
// Today's RowBoundary is a drawn old component, so it is not imported. The same
// behaviour from kit classes: it names the record, says what threw, clears
// itself when the record's rowKey changes, and offers Try Again and the action.
export class RowCatch extends Component {
  constructor(props) { super(props); this.state = { error: null, seenKey: props.resetKey }; }
  static getDerivedStateFromError(error) { return { error }; }
  static getDerivedStateFromProps(props, state) { return props.resetKey !== state.seenKey ? { error: null, seenKey: props.resetKey } : null; }
  componentDidCatch(error, info) { console.error(`[social] row ${this.props.recordId || "?"} crashed:`, error, info); }
  render() {
    if (!this.state.error) return this.props.children;
    const { recordId, label = "item", actionLabel, onAction, busy, job } = this.props;
    const off = !mayWrite(job);
    return (
      <div className="nx-item" role="alert" data-testid="row-broken">
        <span className="nx-row__t">
          <span className="nx-red">This {label} could not be shown</span>
          <span className="nx-t-fn nx-l2" style={{ overflowWrap: "anywhere" }}>{String(this.state.error?.message || this.state.error)}{recordId ? ` · ${recordId}` : ""}{off && onAction ? ` · ${actionLabel}: ${NOT_TESTED}` : ""}</span>
        </span>
        <button type="button" className="nx-cap nx-cap--grey" onClick={() => this.setState({ error: null })}>Try Again</button>
        {onAction && actionLabel && <button type="button" className="nx-cap nx-cap--tint" disabled={busy || off} data-act="row-action" data-write={job} onClick={gate(job, () => onAction())}>{actionLabel}</button>}
      </div>
    );
  }
}

// ── The publisher's heartbeat, and the button that revives it (C337) ─────────
const DOT = { down: "nx-red", late: "nx-yellow", ok: "nx-green" };
export function PublisherGroup() {
  const P = usePublisherStripEngine();
  if (P?.engineReady !== true) return null;                // today: says nothing until it knows
  return (
    <Group footer={P.said || undefined}>
      <Row title={<span className={cx("nx-dot", DOT[P.st.state] || "nx-l2")} data-testid="publisher">{P.st.text}</span>} />
      <Row button title={P.busy ? "Asking…" : "Revive Publisher"} sub={mayWrite("revive") ? undefined : NOT_TESTED} disabled={P.busy || !mayWrite("revive")} onClick={gate("revive", P.revive)} data-act="revive" data-write="revive" />
    </Group>
  );
}

// ── The queue (C338, C339) ───────────────────────────────────────────────────
// ── WORD FOR WORD ────────────────────────────────────────────────────────────
// Each piece marked "@copy <its name>" ... "@copy end" is copied word for word from the
// old drawing (it sits after the lifted part, so it could not be lifted). The writes are
// today's store calls, unchanged. P28-social.test.jsx finds each one, unchanged, in the old file.
function Cover({ media, size = 56 }) {
  /*@copy cover-src*/const first = (media || [])[0];
  const src = first && (first.thumbUrl || (first.type === "image" ? first.url : null));/*@copy end*/   // never a video body
  return <Photo src={src} size={size} icon={first?.type === "video" ? "screen" : "photos"} />;
}

function PostSheet({ E, post, twins, formats }) {
  // The old row's names, so that every copied piece below reads exactly as it does there.
  const { run, forAll, schedDraft, setSchedDraft, draftCaption, setDraftCaption } = E, onNotice = notify;
  const off = (job) => E.busy || !mayWrite(job);   // one key per write job
  // today's onBlur: the date is written on commit, not per keystroke. Only when focus leaves the field's box.
  const commitSched = (e) => {
    if (e && e.currentTarget.contains(e.relatedTarget)) return;
    /*@copy sched-blur*/if (schedDraft === null) return;
              const ms = fromLocalInput(schedDraft);
              setSchedDraft(null);
              if (ms === null) { onNotice({ kind: "err", text: "That is not a valid date and time." }); return; }
              if (ms === Number(post.scheduledAt)) return;   // nothing changed
              run(forAll((x) => reschedulePost(x.id, ms)), "Rescheduled.");/*@copy end*/
  };
  const media = asList(post.media), first = media[0];
  const results = post.results && Object.keys(post.results).length > 0 ? PLATFORM_KEYS.filter((k) => post.results[k]) : [];
  const footer = (
    <>
      <Untested jobs={["approve", "post-now", "unapprove", "put-back", "throw-away"]} />
      {post.status === "draft" && <Button busy={E.busy} disabled={off("approve") || !!E.notReady} data-act="approve" data-write="approve" onClick={gate("approve", () => /*@copy approve*/run(forAll((x) => approvePost(x.id)), "Approved — it goes out on its scheduled run.")/*@copy end*/)}>Approve</Button>}
      {post.status === "approved" && <Button busy={E.busy} disabled={off("post-now")} data-act="post-now" data-write="post-now" onClick={gate("post-now", () => /*@copy post-now*/run(forAll((x) => postNow(x.id)), "Going out on the next tick — within about two minutes.")/*@copy end*/)}>Post Now</Button>}
      {post.status === "approved" && <Button kind="grey" disabled={off("unapprove")} data-act="unapprove" data-write="unapprove" onClick={gate("unapprove", () => /*@copy unapprove*/run(forAll((x) => unapprovePost(x.id)), "Back in the queue — it will not be posted.")/*@copy end*/)}>Un-approve</Button>}
      {post.status === "failed" && <Button kind="tint" disabled={off("put-back")} data-act="retry" data-write="put-back" onClick={gate("put-back", () => /*@copy retry*/run(forAll((x) => (x.status === "failed" ? retryPost(x.id, x) : { ok: true })), "Back in the queue. Anything already posted stays posted.")/*@copy end*/)}>Put Back in the Queue</Button>}
      {post.status !== "discarded" && post.status !== "posted" && <Button kind="red" disabled={off("throw-away")} data-act="discard" data-write="throw-away" onClick={gate("throw-away", () => /*@copy discard*/run(forAll((x) => discardPost(x.id)), "Discarded.")/*@copy end*/)}>Throw Away</Button>}
    </>
  );
  return (
    <Sheet open={E.open} onClose={() => E.setOpen(false)} title={E.kind ? E.kind.label : post.kind} footer={footer} label="Post">
      {media.length > 1 && <Shelf items={media.map((m, i) => ({ key: String(i), label: `Picture ${i + 1}`, node: <Cover media={[m]} size={64} />, onClick: () => { if (m.url) window.open(m.url, "_blank", "noopener"); } }))} />}
      {first?.type === "image" && first.url && (
        <Group><Row icon="photos" title="Open Full Size" chevron onClick={() => window.open(first.url, "_blank", "noopener")} data-act="full-size" /></Group>
      )}
      {E.isSample ? (
        <Group header="Caption" footer="A lookbook sample: shown, never scheduled, never posted."><div className="nx-row nx-t-sub" style={{ whiteSpace: "pre-wrap" }}>{post.caption}</div></Group>
      ) : (<>
        <Group header="Caption" footer={E.captionDirty ? undefined : `${E.caption.length} of ${CAPTION_MAX}`}>
          <TextArea label="Caption" value={E.caption} max={CAPTION_MAX} rows={5} onChange={E.setDraftCaption} disabled={E.busy} />
          {E.captionDirty && <Row button title="Save Caption" sub={mayWrite("save-caption") ? undefined : NOT_TESTED} disabled={off("save-caption")} data-act="save-caption" data-write="save-caption" onClick={gate("save-caption", () => /*@copy save-caption*/run(() => editCaption(post.id, draftCaption).then((r) => { if (r.ok) setDraftCaption(null); return r; }), "Caption saved.")/*@copy end*/)} />}
          {E.captionDirty && <Row title="Cancel" disabled={E.busy} onClick={() => E.setDraftCaption(null)} data-act="cancel-caption" />}
        </Group>
        {post.link && <Group header="Link"><div className="nx-row nx-t-sub nx-amber" style={{ overflowWrap: "anywhere" }}>{post.link}</div></Group>}
        <Group header={<>Going To {!mayWrite("platforms") && `· ${NOT_TESTED}`}</>} footer={twins.length > 0 ? `The same picture also goes out as a ${twins.map((t) => (t.format || "feed")).join(" and ")} — one generation, published to ${formats.length} places. Every decision here applies to all of them.` : undefined}>
          {PLATFORMS.map((p) => { const on = post.platforms?.[p.key] === true; return <SwitchRow key={p.key} title={p.label} on={on} disabled={off("platforms")} data-write="platforms" onChange={gate("platforms", () => /*@copy platforms*/run(forAll((x) => setPlatforms(x.id, { ...x.platforms, [p.key]: !on })))/*@copy end*/)} />; })}
        </Group>
        <Group header={<>Scheduled For {!mayWrite("schedule") && `· ${NOT_TESTED}`}</>} footer="South African time. An approved post with no date goes out on the next run.">
          {/* DateField takes no onBlur or onKeyDown, so this box carries them; Enter blurs the field itself. */}
          <div onBlur={gate("schedule", commitSched)} onKeyDown={gate("schedule", (e) => { if (e.key === "Enter") e.target.blur?.(); })} data-write="schedule" data-off={mayWrite("schedule") ? undefined : ""}>
            <DateField label="Date and Time" type="datetime-local" value={schedDraft !== null ? schedDraft : toLocalInput(post.scheduledAt)} onChange={gate("schedule", setSchedDraft)} disabled={off("schedule")} />
          </div>
        </Group>
      </>)}
      {results.length > 0 && (
        <Group header="Send Results">
          {results.map((k) => {
            const state = post.results[k].state, unconfirmed = needsVerification(post, k), link = post.results[k].permalink;
            return (
              <React.Fragment key={k}>
                <Row title={platform(k).label} sub={<span className={state === "ok" ? "nx-green" : state === "skipped" ? "nx-l2" : "nx-red"}>{resultLine(post, k)}</span>}
                  right={link ? <button type="button" className="nx-cap nx-cap--grey" onClick={() => window.open(link, "_blank", "noopener")}>Open</button> : null} />
                {unconfirmed && <Row title={<span className="nx-yellow">Open {platform(k).label} and look. Is this post there?</span>} />}
                {unconfirmed && <Row button title="Yes, It Posted" sub={mayWrite("yes-posted") ? undefined : NOT_TESTED} disabled={off("yes-posted")} data-act="yes-posted" data-write="yes-posted" onClick={gate("yes-posted", () => /*@copy yes-posted*/run(() => resolveSending(post.id, k, true), "Marked as posted — it will not be sent again.")/*@copy end*/)} />}
                {unconfirmed && <Row button title="No, It Didn't" sub={mayWrite("not-posted") ? undefined : NOT_TESTED} disabled={off("not-posted")} data-act="not-posted" data-write="not-posted" onClick={gate("not-posted", () => /*@copy not-posted*/run(() => resolveSending(post.id, k, false), "Marked as not posted — it can be tried again.")/*@copy end*/)} />}
              </React.Fragment>
            );
          })}
        </Group>
      )}
      <Group footer={<>
        {isSendingSoon(post) && <Warn text="Due now. The publisher picks it up on its next tick, within about two minutes." />}
        {E.notReady && post.status === "draft" && <Warn text={`Can't approve yet. ${E.notReady}`} />}
        {enabledPlatforms(post).includes("tiktok") && <div>TikTok title: {captionFor(post, "tiktok").title || "—"}</div>}
        <div>{describePost(post)} · created {formatSlot(post.createdAt)}</div>
      </>}><div /></Group>
    </Sheet>
  );
}

function PostRow({ post, twins, formats, onChanged }) {
  const E = usePostRowEngine({ post, twins, formats, onChanged, onNotice: notify });
  const tone = STATUS_TONE[post.status] || "nx-l2";
  const where = `${enabledPlatforms(post).map((k) => platform(k).label).join(" · ") || "no platform"} · ${E.isSample ? "never scheduled" : formatSlot(post.scheduledAt)}`;
  return (
    <div className="nx-item" style={{ "--nx-ph": "56px" }}>
      <button type="button" className="nx-item__tap" aria-label={`${E.kind ? E.kind.label : post.kind}, ${post.status}`} aria-expanded={E.open} data-act="open-post" onClick={() => E.setOpen((o) => !o)} />
      <Cover media={post.media} />
      <span className="nx-row__t">
        <span className="nx-clip">{E.kind ? E.kind.label : post.kind} <span className={cx("nx-t-fn", tone)}>{title1((STATUS_BADGE[post.status] || STATUS_BADGE.draft).label)}</span>
          {formats.length > 1 && <span className="nx-t-fn nx-l2"> · {formats.map(title1).join(" + ")}</span>}
          {isSendingSoon(post) && <span className="nx-t-fn nx-amber"> · Going Out…</span>}</span>
        <span className="nx-t-fn nx-l2 nx-clip">{(post.caption || "").replace(/\s+/g, " ").slice(0, 90) || "no caption"}</span>
        <span className="nx-t-fn nx-l3 nx-clip">{where}</span>
      </span>
      <PostSheet E={E} post={post} twins={twins} formats={formats} />
    </div>
  );
}

function QueueBody() {
  const Q = useSocialQueueEngine({ notice: null, onNotice: notify }), { onChanged } = Q;
  const groups = useMemo(() => groupTwins(asList(Q.posts)), [Q.posts]);
  const [n, end] = useGrow(groups.length, Q.filter);
  const label = QUEUE_FILTERS.find((f) => f.key === Q.filter)?.label || Q.filter;
  const filterMenu = <Menu label="Show" items={QUEUE_FILTERS.map((f) => ({ text: f.label, icon: f.key === Q.filter ? "check" : undefined, onClick: () => Q.setFilter(f.key) }))} className="nx-row nx-row--button" ><span className="nx-row__t"><span>Show</span></span><span className="nx-row__v" data-testid="queue-filter">{label}</span></Menu>;
  return (
    <>
      <Group>{filterMenu}</Group>
      {Q.error ? <State icon="warning" title="The Queue Did Not Load" text={`${Q.error}. If this says permission denied, the database rule for social posts is not in place yet.`} action={{ text: "Try Again", onClick: Q.load }} />
        : Q.posts === null ? <SkeletonRows n={5} photo={56} />
        : !Q.posts.length ? <State icon={Q.filter === "draft" ? "check" : "photos"} title="Nothing Here" text={Q.filter === "sample" ? "Lookbook samples appear here once they are made." : Q.filter === "draft" ? "Generate some posts and they'll queue up for you." : undefined} />
        : <div>{groups.slice(0, n).map(({ lead: p, twins, formats }) => (
          <RowCatch key={p.id} job="discard-broken" recordId={p.id} label="post" resetKey={p.rowKey} actionLabel="Discard It"
            onAction={async () => { /*@copy broken-discard*/for (const x of [p, ...twins]) await discardPost(x.id); await onChanged();/*@copy end*/ }}>
            <PostRow post={p} twins={twins} formats={formats} onChanged={Q.onChanged} />
          </RowCatch>))}{end}</div>}
      {Q.truncated && <Group footer={<Warn text={`Showing the most recent ${asList(Q.posts).length}. There are more in this state.`} />}><div /></Group>}
    </>
  );
}

// ── The album (C332) ─────────────────────────────────────────────────────────
function AlbumBody({ products }) {
  const A = useAlbumEngine({ products, onNotice: notify });
  const [n, end] = useGrow(A.shown.length, A.filter);
  const st = albumEmptyState({ busy: A.busy, error: A.error, count: A.all.length });
  const reel = (e) => /*@copy reel*/e.format === "reel" || e.videoPath/*@copy end*/;   // today's tile badge and Reels filter
  return (
    <>
      <div style={{ padding: "0 var(--m-side) 8px" }}>
        <Segmented label="Album" options={ALBUM_FILTERS.map((f) => [f.key, f.label.replace(/\b\w/g, (c) => c.toUpperCase())])} value={A.filter} onChange={A.setFilter} />
        <div className="nx-t-fn nx-l2" style={{ marginTop: 6 }} data-testid="album-count">{A.busy ? "Reading the album…" : `${A.shown.length} of ${plural(A.all.length, "picture")}`}</div>
      </div>
      {A.busy ? <SkeletonRows n={5} photo={76} />
        : st.show ? <State icon={st.tone === "error" ? "warning" : "photos"} title={st.tone === "error" ? "The Album Did Not Load" : "No Pictures Yet"} text={st.tone === "empty" ? `${st.text} Backfill with scripts/social/backfill-social-library.mjs --commit.` : st.text} />
        : <div>{A.shown.slice(0, n).map((e) => (
          <div key={e.id} className="nx-item" style={{ "--nx-ph": "76px" }}>
            <button type="button" className="nx-item__tap" aria-label={`${e.kind}, ${plural(e.products.length, "product")}`} data-act="album-open" onClick={() => A.setOpenId(e.id === A.openId ? null : e.id)} />
            <Photo src={e.url} size={76} icon="photos" />
            <span className="nx-row__t">
              <span className="nx-clip">{title1(e.kind)}</span>
              <span className="nx-t-fn nx-l2 nx-clip">{isFit(e) ? `Fit · ${e.products.length}` : plural(e.products.length, "product")}{reel(e) ? <span className="nx-amber"> · Reel</span> : null}</span>
            </span>
          </div>))}{end}</div>}
      <Sheet open={!!(A.open && A.fit)} onClose={() => A.setOpenId(null)} title={A.open ? title1(A.open.kind) : " "} label="Picture" detent="large"
        footer={A.open && <><Button kind="grey" data-act="copy-link" onClick={() => A.copy(A.open.url, "Image link")}>Copy Image Link</Button><Button kind="grey" onClick={() => window.open(A.open.url, "_blank", "noreferrer")}>Open Full Size</Button></>}>
        {A.open && A.fit && <>
          <button type="button" className="nx-hero" aria-label="Open full size" onClick={() => window.open(A.open.url, "_blank", "noreferrer")}><Photo src={A.open.url} size="100%" icon="photos" /></button>
          <Group header={`${A.open.kind}${A.open.format ? ` · ${A.open.format}` : ""}${A.open.createdAt ? ` · ${new Date(A.open.createdAt).toLocaleDateString("en-ZA")}` : ""}`}
            footer={A.fit.items.length > 1 && !A.fit.complete ? <Warn text={`${A.fit.missingCount ? `${plural(A.fit.missingCount, "item")} no longer in the catalogue. ` : ""}This total covers ${A.fit.pricedCount} of ${A.fit.items.length} items, so it is not the price of the whole look.`} /> : undefined}>
            {A.fit.items.map((i) => <Row key={i.pid} title={<span className={i.missing ? "nx-yellow" : undefined}>{i.missing ? "No longer in the catalogue" : (i.name || i.pid)}</span>} sub={title1(i.slot || "item")}
              value={<span className={i.price === null ? "nx-yellow" : "nx-green"}>{i.price === null ? "No price" : formatRand(i.price)}</span>} />)}
            {A.fit.items.length > 1 && <Row title={<b>{A.fit.complete ? "Full Fit" : "Part of the Fit"}</b>} value={<b className={A.fit.complete ? "nx-green" : "nx-yellow"}>{formatRand(A.fit.total)}</b>} />}
          </Group>
        </>}
      </Sheet>
    </>
  );
}

// ── Generate (C333). The run is paid: the button says what it costs ─────────
function GenerateBody({ onGenerated }) {
  const G = useGenerateEngine({ onNotice: notify, notice: null, onGenerated });
  const r = G.report;
  return (
    <>
      <Group footer="Everything made here lands in the queue as a draft. Nothing is posted until you approve it."><div /></Group>
      <Group header="Format" footer={FORMAT_INFO[G.format].hint}>
        <div className="nx-row"><Segmented label="Format" options={FORMATS.map((f) => [f, FORMAT_INFO[f].label])} value={G.format} onChange={(f) => { if (!G.busy) G.setFormatChecked(f); }} /></div>
      </Group>
      <Group header="What to Make" footer={G.picked.length >= 4 ? "Four post types is the most one run makes." : undefined}>
        {G.kindChoices.map((k) => <CheckRow key={k.key} title={k.label} sub={k.hint} on={G.picked.includes(k.key)} disabled={G.busy} data-act={`kind-${k.key}`}
          value={<span className={k.generates ? "nx-amber" : "nx-green"}>{k.generates ? `~$${k.costUSD.toFixed(3)}` : "No image cost"}</span>} onChange={() => G.toggleKind(k.key)} />)}
      </Group>
      <Group header="Look" footer={G.style === "house" ? "Shot in your painted backdrop, matched from the photos in the Style library and the AI Studio Style Kit." : "Plain white studio. This is the advertising look — for an ordinary post, use the backdrop."}>
        <div className="nx-row"><Segmented label="Look" options={[["house", "Our Backdrop"], ["white", "Clean White"]]} value={G.style} onChange={(s) => { if (!G.busy) G.setStyle(s); }} /></div>
      </Group>
      <Group header="Propose For" footer="A starting position only — you change it per post in the queue.">
        {PLATFORMS.map((p) => { const on = G.platforms[p.key] === true; return <CheckRow key={p.key} title={p.label} on={on} disabled={G.busy} onChange={() => G.setPlatformSel((c) => ({ ...c, [p.key]: !on }))} />; })}
      </Group>
      <div style={{ padding: "4px var(--m-side) 0" }}>
        <Button busy={G.busy} disabled={!G.picked.length || !mayWrite("generate")} data-act="generate" data-write="generate" onClick={gate("generate", G.run)}>Generate {plural(G.picked.length, "post")}</Button>
        {!mayWrite("generate") && <div className="nx-t-fn nx-l2" style={{ textAlign: "center", marginTop: 6 }} data-testid="not-tested">{NOT_TESTED}</div>}
        <div className={cx("nx-t-fn nx-num", G.cost > 0 ? "nx-amber" : "nx-green")} style={{ textAlign: "center", marginTop: 6 }} data-testid="generate-cost">About ${G.cost.toFixed(3)}</div>
      </div>
      {G.busy && <Group footer="Making them. A generated scene takes about a minute each. Leave this open — switching tabs is safe, the run keeps going."><div /></Group>}
      {r && (
        <Group header="What Happened" footer={<>
          {r.candidates} product{r.candidates === 1 ? "" : "s"} were eligible (live on the storefront, in stock, not posted recently).
          {" "}Sales signal: {r.signal?.source === "unavailable" ? "unavailable — ranked on how recently things went live" : `${r.signal?.source}${r.signal?.coverage != null ? `, ${(r.signal.coverage * 100).toFixed(0)}% of till sales carry a product id` : ""}`}.
          {" "}Style references sent: {r.styleRefs?.sent ?? 0} of {r.styleRefs?.inLibrary ?? 0} in the library.
        </>}>
          {(r.created || []).map((c) => <Row key={c.postId} icon="check" title={c.kind} sub={`${plural(c.products, "product")}, $${Number(c.costUSD).toFixed(3)}${c.captionSource === "fallback" ? " · plain caption (the caption model was unavailable)" : ""}${c.captionSource === "not-needed" ? " · plain caption (a story has nowhere to show one)" : ""}`} />)}
          {(r.skipped || []).map((s, i) => <Row key={i} icon="warning" title={`${s.kind} not made`} sub={s.reason} />)}
          {(r.created || []).length > 0 && <Row button title="Go to the Queue" data-act="go-queue" onClick={onGenerated} />}
        </Group>
      )}
    </>
  );
}

// ── The style library (C340) ─────────────────────────────────────────────────
function RefSheet({ entry, open, onClose, onEdit, onDelete, busy }) {
  const T = useStyleTileEngine({ entry, onOpen: null, onEdit, onDelete, busy });
  const { draftNote, draftTags, setDraftNote, setDraftTags } = T;
  const save = async () => {
    /*@copy ref-save*/await onEdit(entry.id, {
                      ...(draftNote !== null ? { note: draftNote } : {}),
                      ...(draftTags !== null ? { tags: draftTags } : {}),
                    });
                    setDraftNote(null); setDraftTags(null);/*@copy end*/
  };
  return (
    <Sheet open={open} onClose={onClose} title={T.isVideo ? "Video" : "Photo"} label="Style reference"
      footer={<><Untested jobs={["style-save", "style-delete"]} />{T.dirty && <Button busy={busy} disabled={!mayWrite("style-save")} data-act="ref-save" data-write="style-save" onClick={gate("style-save", save)}>Save</Button>}<Button kind="red" disabled={busy || !mayWrite("style-delete")} data-act="ref-delete" data-write="style-delete" onClick={gate("style-delete", () => onDelete(entry))}>Delete</Button></>}>
      {T.isVideo && T.playing
        ? <video src={entry.url} controls autoPlay playsInline className="nx-hero" style={{ objectFit: "contain" }} />
        : <button type="button" className="nx-hero" aria-label={T.isVideo ? "Play" : "Open full size"} onClick={() => (T.isVideo ? T.setPlaying(true) : window.open(entry.url, "_blank", "noopener"))}><Photo src={entry.thumbUrl || entry.url} size="100%" icon={T.isVideo ? "screen" : "photos"} /></button>}
      <Group>
        <TextArea label="Note" placeholder="Note (optional)" max={REF_NOTE_MAX} rows={2} value={T.draftNote !== null ? T.draftNote : (entry.note || "")} onChange={T.setDraftNote} />
        <Field label="Tags" placeholder="comma separated" value={T.draftTags !== null ? T.draftTags : (entry.tags || []).join(", ")} onChange={T.setDraftTags} />
        <SwitchRow title="On" sub={mayWrite("style-on") ? "Off: the generator leaves it out." : NOT_TESTED} on={entry.enabled !== false} disabled={busy || !mayWrite("style-on")} data-write="style-on" onChange={gate("style-on", () => /*@copy ref-switch*/onEdit(entry.id, { enabled: entry.enabled === false })/*@copy end*/)} />
      </Group>
    </Sheet>
  );
}

function StylesBody() {
  const L = useStyleLibraryEngine({ onNotice: notify, notice: null });
  const [openId, setOpenId] = useState(null);
  const typed = parseTags(L.tags);
  return (
    <>
      <Group header="Add" footer={typed.length > 0 ? `Tags: ${typed.join(" · ")}` : "Photos and videos you like the look of. The generator uses these as style reference when it composes a post."}>
        <Field label="Note" placeholder="Optional" maxLength={REF_NOTE_MAX} value={L.note} onChange={L.setNote} />
        <Field label="Tags" placeholder="flat lay, outdoor, moody" value={L.tags} onChange={L.setTags} />
        <Row button title={L.busy ? (L.progress || "Working…") : "Add Photos or Videos"} sub={mayWrite("add-refs") ? undefined : NOT_TESTED} disabled={L.busy || !mayWrite("add-refs")} data-act="add-refs" data-write="add-refs" onClick={gate("add-refs", () => L.fileRef.current?.click())} />
      </Group>
      {mayWrite("add-refs") && <input ref={L.fileRef} type="file" multiple accept="image/*,video/*" onChange={gate("add-refs", L.handleFiles)} hidden />}   {/* uploads: not drawn at all while off */}
      {L.allTags.length > 0 && (
        <Group><Menu label="Tag" items={[{ text: "All", icon: L.tagFilter ? undefined : "check", onClick: () => L.setTagFilter(null) }, ...L.allTags.map(([t, c]) => ({ key: t, text: `${t} ${c}`, icon: L.tagFilter === t ? "check" : undefined, onClick: () => L.setTagFilter(t === L.tagFilter ? null : t) }))]} className="nx-row nx-row--button">
          <span className="nx-row__t"><span>Tag</span></span><span className="nx-row__v">{L.tagFilter || "All"}</span></Menu></Group>
      )}
      {L.error && <State icon="warning" title="The Library Did Not Load" text={`${L.error}. If this says permission denied, the database rule for style references is not in place yet.`} action={{ text: "Try Again", onClick: L.loadFirst }} />}
      {L.refs === null && !L.error && <SkeletonRows n={4} photo={56} />}
      {L.refs && L.refs.length === 0 && !L.error && <State icon="photos" title="Nothing Yet" text="Add the first few and the generator will start drawing on them." />}
      <div>{L.shown.map((entry) => (
        <RowCatch key={entry.id} job="delete-broken" recordId={entry.id} label="reference" busy={L.busy} resetKey={entry.rowKey} actionLabel="Delete It" onAction={() => L.onDelete(entry)}>
          <div className="nx-item" style={{ "--nx-ph": "56px", opacity: entry.enabled === false ? 0.45 : 1 }}>
            <button type="button" className="nx-item__tap" aria-label={entry.note || "Style reference"} data-act="ref-open" onClick={() => setOpenId(entry.id)} />
            <Photo src={entry.thumbUrl || entry.url} size={56} icon={entry.type === "video" ? "screen" : "photos"} />
            <span className="nx-row__t"><span className="nx-clip">{entry.note || (entry.type === "video" ? "Video" : "Photo")}</span><span className="nx-t-fn nx-l2 nx-clip">{(entry.tags || []).join(", ") || "No tags"}</span></span>
            <span className="nx-live"><Switch on={entry.enabled !== false} label={entry.enabled === false ? "Off" : "On"} disabled={L.busy || !mayWrite("style-on")} data-write="style-on" onChange={gate("style-on", () => L.onEdit(entry.id, { enabled: entry.enabled === false }))} /></span>
            <RefSheet entry={entry} open={openId === entry.id} onClose={() => setOpenId(null)} onEdit={L.onEdit} onDelete={async (x) => { await L.onDelete(x); setOpenId(null); }} busy={L.busy} />
          </div>
        </RowCatch>))}</div>
      {L.refs && L.refs.length > 0 && !L.done && <div style={{ padding: "8px var(--m-side) 16px" }}><Button kind="grey" busy={L.busy} data-act="load-more" onClick={L.loadMore}>Load {REF_PAGE_SIZE} More</Button></div>}
    </>
  );
}

// ── you.social ───────────────────────────────────────────────────────────────
export function SocialScreen() {
  const app = useRoot(), nav = useNav(), { active } = useScreen();
  const [seg, setSeg] = useState("queue");
  // The queue polls while a post is going out; today it stops when the screen is
  // left. Here it is drawn only while this screen is in front.
  const front = nav?.tab === "you" && active !== false;
  const toQueue = useCallback(() => setSeg("queue"), []);
  const settings = app?.access?.canOpen("you.social.settings") && <IconButton icon="gear" label="Social Settings" data-to="you.social.settings" onClick={() => nav.push("you.social.settings")} />;
  return (
    <Page title="Social" trail={settings} under={<Segmented label="Social" options={SEGMENTS} value={seg} onChange={setSeg} />} stick={56}>
      <PublisherGroup />
      {seg === "queue" && (front ? <QueueBody /> : <SkeletonRows n={5} photo={56} />)}
      {seg === "album" && <AlbumBody products={app?.products || []} />}
      {seg === "generate" && <GenerateBody onGenerated={toQueue} />}
      {seg === "styles" && <StylesBody />}
    </Page>
  );
}

// ── you.social.settings: the policy (C334) ───────────────────────────────────
export function landsAs({ reels, photos, stories }) {
  // The sentence under today's Save button, from the same two switches. The sums are today's, word for word.
  /*@copy lands-a*/const twins = STORY_ALSO_POSTS_TO_FEED ? stories.length : 0;
        const feedPhotos = photos.length + twins;
        const feedPosts = feedPhotos + reels.length;/*@copy end*/
  /*@copy lands-b*/const reelStories = REEL_ALSO_POSTS_TO_STORY ? reels.length : 0;
        const allStories = stories.length + reelStories;
        const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;/*@copy end*/
  return `On Instagram and Facebook that lands as ${plural(feedPosts, "feed post", "feed posts")}${feedPosts > 0 ? ` (${plural(feedPhotos, "photo", "photos")}, ${plural(reels.length, "reel", "reels")})` : ""}${allStories > 0 ? ` and ${plural(allStories, "story", "stories")}` : ""}.`
    + (twins > 0 ? " Each story's picture goes on the feed too — one picture, both places, nothing extra made." : "")
    + (reelStories > 0 ? " Each reel goes out as a story too — the same video file, encoded once." : "");
}

export function SocialSettings() {
  const P = usePolicyEngine({ onNotice: notify, notice: null });
  if (P.error) return <Page title="Social Settings"><State icon="warning" title="The Policy Did Not Load" text={String(P.error)} /></Page>;
  if (!P.loaded) return <Page title="Social Settings"><SkeletonRows n={6} photo={29} /></Page>;
  const footer = <div className="nx-foot"><Untested jobs={["policy-save"]} /><Button busy={P.busy} disabled={P.overTotal || !mayWrite("policy-save")} data-act="policy-save" data-write="policy-save" onClick={gate("policy-save", P.save)}>Save</Button></div>;   // Page draws footer as given: nx-foot gives it its place at the bottom
  return (
    <Page title="Social Settings" footer={footer}>
      <Group header="Today's Timeline" footer="This runs on its own every morning at 06:00 SAST, with no approval needed: the same automated run the queue already fills up from.">
        {P.timeline.length === 0 ? <Row title={<span className="nx-l2">Nothing scheduled. Add a time below.</span>} />
          : P.timeline.map((row, i) => <Row key={i} title={<span className="nx-num nx-amber">{formatTime12h(row.time)}</span>} value={row.label} />)}
      </Group>
      {SECTIONS.map((s) => {
        const list = asList(P.values[s.key]);
        return (
          <Group key={s.key} header={`${s.label}, ${list.length} a Day`} footer={list.length >= MAX_PER_FORMAT ? `${MAX_PER_FORMAT} a day is the most one format runs.` : s.hint}>
            {list.map((t, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center" }}>
                <div style={{ flex: 1, minWidth: 0 }}><DateField label={`${s.singular} ${i + 1}`} type="time" value={t} disabled={P.busy} onChange={(v) => P.changeTime(s.key, i, v)} /></div>
                <IconButton icon="minus" label={`Remove ${s.singular} ${i + 1}`} disabled={P.busy} data-act={`remove-${s.key}`} onClick={() => P.removeTime(s.key, i)} />
              </div>
            ))}
            {list.length === 0 && <Row title={<span className="nx-l2">None today: no {s.label.toLowerCase()} will be made.</span>} />}
            <Row button title="Add a Time" disabled={P.busy || list.length >= MAX_PER_FORMAT} data-act={`add-${s.key}`} onClick={() => P.addTime(s.key)} />
          </Group>
        );
      })}
      <Group header="A Day" footer={<>
        {P.total > 0 && <div>{landsAs(P)}</div>}
        {P.overBudget && <Warn text={`Only ${MAX_GENERATIONS_PER_DAY} pictures a day are paid for. So ${P.shortfall} of these ${P.total} would be skipped every day: remove ${plural(P.shortfall, "time")} above, or raise the cap in functions/lib/social-budget.cjs, which is a decision about money.`} />}
        {P.overTotal && <Warn text={`${MAX_TOTAL_PER_DAY} a day is the most one unattended run makes. Remove a time above to save.`} />}
      </>}>
        <Row title="Posts a Day" value={<span className={P.overTotal ? "nx-red" : "nx-green"} data-testid="policy-total">{P.total}</span>} />
      </Group>
    </Page>
  );
}
