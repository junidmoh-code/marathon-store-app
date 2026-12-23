// ─── ENGINE of SaveIssuesList.jsx ───
// Moved out of SaveIssuesList.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useSaveIssuesEngine: saved products that need a person: asked on opening and every 10 minutes while in front
import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../firebase";

/*@lift core1*/
const REFRESH_MS = 10 * 60 * 1000;/*@end core1*/

export {
  REFRESH_MS,
};

export function useSaveIssuesEngine({ onOpen = null }) {/*@lift useSaveIssuesEngine*/
  const [issues, setIssues] = useState([]);
  useEffect(() => {
    let alive = true, call = null;
    const load = async () => {
      try {
        if (!call) call = httpsCallable(functions, "productSaveIssues", { timeout: 20000 });
        const res = await call({});
        if (alive) setIssues(Array.isArray(res?.data?.issues) ? res.data.issues : []);
      } catch { /* not deployed yet, no signal, no permission: show nothing, try again later */ }
    };
    load();
    const t = setInterval(() => { if (typeof document === "undefined" || !document.hidden) load(); }, REFRESH_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);/*@end useSaveIssuesEngine*/
  return {
    issues, setIssues,
  };
}
