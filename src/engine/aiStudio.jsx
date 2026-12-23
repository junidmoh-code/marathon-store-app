// ─── ENGINE: AI Studio: its tools, which one is open, and what waits in each ───
// Moved out of App.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN,
// 23 Dec 2026). The old screens and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; lift.test.js proves nothing changed.
import { useState, useEffect, useMemo } from "react";
import { ref, onValue } from "firebase/database";
import { database } from "../firebase";
import { usePermissions } from "../components/PermissionsContext";
import {
  PHOTO_MAP_BY_ID, usePersistedTab, useNameProposals, usePhotoProposals, AI_TOOLS, useIsNarrow, aiTsMs,
} from "./core";

export function useAiStudioEngine({ products, onExit }) {/*@lift useAiStudioEngine*/
  const { user, isSuperAdmin } = usePermissions();
  const [tool, setTool] = usePersistedTab("aistudio", "photos");
  // The tool list this viewer may use. A `photo_generation` holder gets the one
  // tool their permission buys; the super-admin gets all of them.
  const tools = useMemo(() => (isSuperAdmin ? AI_TOOLS : AI_TOOLS.filter((t) => t.photoPerm)), [isSuperAdmin]);
  // usePersistedTab restores whatever was last open — including, for an account
  // that used to be super-admin or that simply has a stale localStorage entry, a
  // tool this viewer is no longer allowed. Fall back to the first tool they DO
  // have rather than rendering a body the gate above already refused.
  const activeId = tools.some((t) => t.id === tool) ? tool : tools[0].id;
  const narrow = useIsNarrow(980);

  // Stat-row data — live, same sources the tools themselves use.
  const nameProposals  = useNameProposals();
  const photoProposals = usePhotoProposals();
  const pendingPhotos = useMemo(() => Object.values(photoProposals || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [photoProposals]);
  const pendingNames  = useMemo(() => Object.values(nameProposals  || {}).filter(v => v && v.status !== "approved" && v.status !== "rejected").length, [nameProposals]);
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

  // Same name → photo lookup InsightsView builds for InsightReorderTab.
  const productPhotoMap = useMemo(() => {
    const normKey = s => s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*-\s*/g, '-');
    const map = {}, byId = {};
    (products || []).forEach(p => {
      if (!p.name) return;
      const entry = { id: p.id, photoUrl: p.photoUrl || null, photo: p.photo || "", photoUpdatedAt: p.photoUpdatedAt, thumbAt: p.thumbAt };
      map[p.name] = entry;
      map[normKey(p.name)] = entry;
      if (p.id) byId[p.id] = entry;
    });
    map[PHOTO_MAP_BY_ID] = byId;
    return map;
  }, [products]);

  const badgeOf = (id) => id === "photos" ? pendingPhotos : id === "names" ? pendingNames : 0;/*@end useAiStudioEngine*/
  return {
    user, isSuperAdmin, tool, setTool, tools, activeId, narrow, nameProposals, photoProposals, pendingPhotos, pendingNames, reorderStatus,
    setReorderStatus, reorderValue, productPhotoMap, badgeOf,
  };
}
