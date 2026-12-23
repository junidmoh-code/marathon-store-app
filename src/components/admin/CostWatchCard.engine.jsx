// ─── ENGINE of CostWatchCard.jsx ───
// Moved out of CostWatchCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCostWatchEngine: what the database costs: today, yesterday and the suggestions
// useSuggestionEngine: copying one suggested prompt
import { useCallback, useEffect, useRef, useState } from "react";
import { getDatabase, ref, get, onValue } from "firebase/database";
import { isSuperAdmin as isSuperAdminEmail, SUPER_ADMIN_RULE_EXPR } from "../../config/superAdmins";

/*@lift core1*/

const SAST_OFFSET_MS = 2 * 3600 * 1000;
const sastDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + SAST_OFFSET_MS);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

const money = (n) => `$${Number(n || 0).toFixed(2)}`;
const pct = (n) => `${(100 * Number(n || 0)).toFixed(0)}%`;

const RULE_TEXT = `"cost_watch": {
  ".read": "auth != null && ${SUPER_ADMIN_RULE_EXPR}",
  ".write": false
}`;

/** Copy that works without the clipboard API, which is absent on http origins. */
async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the textarea path */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}/*@end core1*/

export {
  SAST_OFFSET_MS, sastDate, money, pct, RULE_TEXT, copyText,
};

export function useCostWatchEngine({ authUser, onExit }) {/*@lift useCostWatchEngine*/
  // ── THE COMPONENT'S OWN GATE ───────────────────────────────────────────────
  // Re-checked here, independently of the route gate that mounted it, on the
  // same email condition. Deleting either leaves a working gate. The card
  // reads nothing that is not already super-admin-only, but a cost breakdown
  // names people's devices and it should not render for anyone else.
  // isSuperAdmin (config/superAdmins.js), like every other super-admin gate in
  // this app: Junid or Jafer, compared lowercased and trimmed. The RTDB rule is
  // a strict === on the two addresses; Google sign-in delivers them lowercase,
  // so in practice the client and the rule admit the same two accounts.
  const isSuperAdmin = isSuperAdminEmail(authUser?.email);

  const [state, setState] = useState({ loading: true });

  // EVERY RUN TAKES A TICKET; a run whose ticket is stale writes nothing.
  // There are three independent triggers -- mount, the Refresh button, and the
  // /cost_watch/latest subscription -- and nothing orders them. Without this,
  // a Refresh tapped just as the watcher's ten-minute rollup fires can resolve
  // second and overwrite the fresher numbers with older ones, silently, with
  // nothing on screen looking wrong. The same guard, for the same reason, is
  // in PushAssignmentsCard.
  const loadGen = useRef(0);

  const load = useCallback(async ({ suggestions: withSuggestions = true } = {}) => {
    if (!isSuperAdmin) return;
    const gen = ++loadGen.current;
    const live = () => loadGen.current === gen;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const db = getDatabase();
      // The day strings are computed HERE, not memoised at mount: a card left
      // open across SAST midnight would otherwise keep refetching yesterday's
      // pair for ever.
      const today = sastDate(0);
      const yesterday = sastDate(-1);
      const [t, y, sg] = await Promise.all([
        get(ref(db, `cost_watch/daily/${today}`)),
        get(ref(db, `cost_watch/daily/${yesterday}`)),
        // The suggestions change when a day's totals change, not on every
        // rollup tick, so a subscription-triggered reload skips them.
        withSuggestions ? get(ref(db, "cost_watch/suggestions")) : Promise.resolve(null),
      ]);
      if (!live()) return;
      setState((s) => ({
        loading: false,
        today: t.exists() ? t.val() : null,
        yesterday: y.exists() ? y.val() : null,
        suggestions: sg ? (sg.exists() ? sg.val() : null) : s.suggestions,
      }));
    } catch (e) {
      if (!live()) return;
      // A missing rule reads as PERMISSION_DENIED. That is a known, expected
      // state with a known fix, so it is shown as the fix rather than as an
      // error somebody has to decode.
      const denied = /permission_denied/i.test(String(e?.message || e));
      setState({ loading: false, error: denied ? "denied" : String(e?.message || e) });
    }
  }, [isSuperAdmin]);

  useEffect(() => { load(); }, [load]);

  // LIVE, CHEAPLY. One subscription, to the smallest node the watcher writes.
  // Its first callback fires immediately with the current value, which would
  // double the initial load, so the first is skipped: `load()` above has
  // already fetched.
  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    let first = true;
    const unsub = onValue(
      ref(getDatabase(), "cost_watch/latest"),
      () => { if (first) { first = false; return; } load({ suggestions: false }); },
      () => { /* a denied read is already reported by load(); do not loop on it */ },
    );
    return () => unsub && unsub();
  }, [isSuperAdmin, load]);

  if (!isSuperAdmin) {
    return (
      <div style={{ padding: 24, color: "#8e8e93", background: "#000", minHeight: "100vh" }}>
        This card is for the account owner only.
        <div><button onClick={onExit} style={{ marginTop: 16, background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px" }}>Back</button></div>
      </div>
    );
  }

  const t = state.today;
  const y = state.yesterday;
  const delta = t && y ? t.usd - y.usd : null;
  // The day whose rankings are worth showing: today once it has rows, else
  // yesterday. Checked on length, because [] is truthy.
  const shown = (t?.byCause?.length || t?.byDevice?.length) ? t : y;/*@end useCostWatchEngine*/
  return {
    engineReady: true,   // it came to its end; anything else it returns is a drawing (or null) and a stop
    isSuperAdmin, state, setState, loadGen, load, t, y, delta, shown,
  };
}

export function useSuggestionEngine({ item }) {/*@lift useSuggestionEngine*/
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const onCopy = async () => {
    const ok = await copyText(item.prompt || "");
    setCopied(ok ? "copied" : "could not copy — open it and select the text");
    setTimeout(() => setCopied(false), 2600);
  };/*@end useSuggestionEngine*/
  return {
    copied, setCopied, open, setOpen, onCopy,
  };
}
