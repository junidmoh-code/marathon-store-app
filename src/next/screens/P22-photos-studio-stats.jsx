// AI Studio's stat cards (S145-REDESIGN, P22): "Photos to review" and "Reorder plan", as AiStudioView draws them today.
// The Reorder plan read is ONE path (insights/reorderPlan/status), onValue while AI Studio is open: copied word for word
// from src/App.jsx AiStudioView (between "@copy" and "@end"); P22-photos-studio-stats.test.js finds the same text there.
// "Names to review" is not here: today it comes from the whole aiAssistant/nameProposals node (useNameProposals), the lead's call.
// Read only: nothing is written, nothing is called.
import React, { useEffect, useMemo, useState } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../../firebase";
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

/** The cards as kit rows. photos: the count waiting (the screen's own pending list). */
export function StatsView({ photos, reorderStatus, reorderValue }) {
  return (
    <Group header="At a Glance">
      <Row icon="photos" title="Photos to Review" sub="awaiting approve / reject" value={String(photos ?? 0)} />
      <Row icon="chart" title="Reorder Plan" sub={reorderStatus?.state === "running" ? "analysis in progress" : "last analysis run"} value={reorderValue} />
    </Group>
  );
}

export function StudioStats({ photos }) {
  const s = useReorderStatus();
  return <StatsView photos={photos} {...s} />;
}
