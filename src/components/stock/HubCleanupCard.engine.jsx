// ─── ENGINE of HubCleanupCard.jsx ───
// Moved out of HubCleanupCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useHubCleanupCardEngine: the hub count card: how far it is
import { useEffect, useState } from "react";
import { cleanupHubs } from "./hubCleanupCore";
import { loadCardSummary } from "./hubCountStore";
import { loadRegisterForCard } from "./hubCleanupStore";
import { loadStats } from "./duplicatesReviewStore";


export function useHubCleanupCardEngine({ onOpen }) {/*@lift useHubCleanupCardEngine*/
  const [hub, setHub] = useState(() => cleanupHubs()[0]);
  const [summary, setSummary] = useState(null);
  const [regUnits, setRegUnits] = useState(null);
  const [loading, setLoading] = useState(false);
  // [S127-DUPLICATES] one tiny get() of /config/duplicates/stats; undefined = reading, null = unreadable.
  const [dupCount, setDupCount] = useState(undefined);

  useEffect(() => {
    let off = false;
    loadStats().then((v) => { if (!off) setDupCount(Number(v?.readyGroups) || 0); })
      .catch(() => { if (!off) setDupCount(null); });
    return () => { off = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([loadCardSummary(hub), loadRegisterForCard(hub)])
      .then(([s, reg]) => {
        if (cancelled) return;
        setSummary(s);
        setRegUnits(Object.values(reg || {}).reduce((n, r) => n + (Number(r?.qty) || 0), 0));
      })
      .catch(() => { if (!cancelled) { setSummary(null); setRegUnits(null); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [hub]);

  const done = summary?.done || 0;
  const total = Math.max(summary?.total || 0, done);
  const complete = total > 0 && done >= total;/*@end useHubCleanupCardEngine*/
  return {
    hub, setHub, summary, setSummary, regUnits, setRegUnits, loading, setLoading, dupCount, setDupCount, done, total, complete,
  };
}
