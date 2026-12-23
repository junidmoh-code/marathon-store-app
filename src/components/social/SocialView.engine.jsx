// ─── ENGINE of SocialView.jsx ───
// Moved out of SocialView.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePublisherStripEngine: the publisher's heartbeat and the revive request
// usePostRowEngine: one queue item and the decisions on it
// useSocialQueueEngine: the approval queue, one status filter at a time
import { useCallback, useEffect, useState } from "react";
import { GRAY, GREEN, RED, AMBER, BLUE_L } from "../stock/ui";
import { QUEUE_FILTERS, postKind, postReadiness, isSendingSoon } from "./socialCore";
import { asList } from "../../utils/rtdbList";
import { loadPostsByStatuses } from "./socialStore";
import { requestPublisherRevive, loadPublisherHeartbeat } from "./socialStore";
import { publisherStatus } from "./publisherHealth";

/*@lift core1*/

const STATUS_BADGE = {
  draft: { label: "draft", color: AMBER, border: "rgba(251,191,36,.55)" },
  approved: { label: "approved", color: GREEN, border: "rgba(74,222,128,.7)" },
  posting: { label: "posting…", color: BLUE_L, border: "rgba(74,127,255,.5)" },
  posted: { label: "posted", color: GREEN, border: "rgba(74,222,128,.8)" },
  failed: { label: "failed", color: RED, border: "rgba(248,113,113,.6)" },
  discarded: { label: "discarded", color: GRAY, border: "rgba(255,255,255,.18)" },
  // A lookbook sample: shown, never scheduled, never posted.
  sample: { label: "sample", color: "#C4A7FF", border: "rgba(196,167,255,.6)" },
};/*@end core1*/

export {
  STATUS_BADGE,
};

export function usePublisherStripEngine() {/*@lift usePublisherStripEngine*/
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
  const colour = st.state === "down" ? RED : st.state === "late" ? AMBER : st.state === "ok" ? GREEN : GRAY;/*@end usePublisherStripEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    tick, setTick, readErr, setReadErr, busy, setBusy, said, setSaid, read, revive, st, colour,
  };
}

export function usePostRowEngine({ post, twins = [], formats = [], onChanged, onNotice }) {/*@lift usePostRowEngine*/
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
  };/*@end usePostRowEngine*/
  return {
    open, setOpen, draftCaption, setDraftCaption, schedDraft, setSchedDraft, busy, setBusy, kind, notReady, caption, captionDirty, isSample, all, forAll,
    run,
  };
}

export function useSocialQueueEngine({ notice, onNotice }) {/*@lift useSocialQueueEngine*/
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

  const onChanged = useCallback(async () => { await load(); }, [load]);/*@end useSocialQueueEngine*/
  return {
    filter, setFilter, posts, setPosts, truncated, setTruncated, error, setError, statuses, load, anySending, onChanged,
  };
}
