// AI Studio's stat cards (S145-REDESIGN, P22): "Photos to review" and "Reorder plan", as AiStudioView draws them today.
// The Reorder plan read is ONE path (insights/reorderPlan/status), onValue while AI Studio is open: copied word for word
// from src/App.jsx AiStudioView (between "@copy" and "@end"); P22-photos-studio-stats.test.js finds the same text there.
// "Names to review" (A027): today AiStudioView (src/App.jsx:3479) calls useNameProposals() at :3493 while AI Studio is
// on screen. That hook is imported here, not copied: one shared listener on aiAssistant/nameProposals through
// the shared live read (utils/sharedLiveRead.js), shared with Name Clean-up's host when both are open. It runs only
// while this stats card is mounted (AI Studio open). The count is today's pendingNames, word for word (@copy).
// A tap opens Name Clean-up (products.names) for someone who may open it; for anyone else it is a plain card, as today.
// Read only: nothing is written, nothing is called.
import React, { useEffect, useMemo, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
import { useNameProposals } from "../../engine/core";
import { useRoot } from "../engine";
import { useNav } from "../nav";
import { SCREENS } from "../registry";
import { Group, Row } from "../kit";

/*@copy aiTsMs*/
const aiTsMs = (v) => (typeof v === "number" ? v : Date.parse(v) || 0);
/*@end*/

export function useReorderStatus() {
  /*@copy reorderStatus*/
  const [reorderStatus, setReorderStatus] = useState(null);
  useEffect(() => {
    const unsub = onValue(ref(database, "insights/reorderPlan/status"),
      snap => setReorderStatus(snap.val()),
      err  => console.warn("reorderPlan/status read error:", err.message));
    return () => unsub();
  }, []);
  const reorderValue = useMemo(() => {
    if (reorderStatus?.state === "running") return "Running…";
    const t = aiTsMs(reorderStatus?.finishedAt) || aiTsMs(reorderStatus?.startedAt);
    return t ? new Date(t).toLocaleDateString("en-ZA", { day:"numeric", month:"short" }) : "Never run";
  }, [reorderStatus]);
  /*@end*/
  return { reorderStatus, reorderValue };
}

/** Names waiting for review: today's hook and today's count rule (App.jsx AiStudioView, pendingNames). */
export function useNamesToReview() {
  const nameProposals  = useNameProposals();
  /*@copy pendingNames*/
  const pendingNames  = useMemo(() => Object.values(nameProposals  || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [nameProposals]);
  /*@end*/
  return pendingNames;
}

/** The cards as kit rows. photos: the count waiting (the screen's own pending list). names: today's pendingNames.
 *  onNames: opens Name Clean-up; null when this person may not open it (then the card is not a button). */
export function StatsView({ photos, names, onNames = null, reorderStatus, reorderValue }) {
  return (
    <Group header="At a Glance">
      <Row icon="photos" title="Photos to Review" sub="awaiting approve / reject" value={String(photos ?? 0)} />
      <Row icon="sparkle" title="Names to Review" sub="awaiting approve / reject" value={String(names ?? 0)} data-act="names-to-review"
        {...(onNames ? { chevron: true, onClick: onNames } : {})} />
      <Row icon="chart" title="Reorder Plan" sub={reorderStatus?.state === "running" ? "analysis in progress" : "last analysis run"} value={reorderValue} />
    </Group>
  );
}

export function StudioStats({ photos }) {
  const s = useReorderStatus(), names = useNamesToReview(), app = useRoot(), nav = useNav();
  const onNames = SCREENS["products.names"] && app?.access?.canOpen?.("products.names") ? () => nav.push("products.names") : null;
  return <StatsView photos={photos} names={names} onNames={onNames} {...s} />;
}
