// ─── COST WATCH — WHAT FIREBASE IS COSTING, AND WHO IS SPENDING IT ───────────
//
// Super-admin only. Today and yesterday in dollars, a live ranking by device
// and by cause, and for each suggested fix a ready-to-paste Claude Code prompt
// behind a copy button.
//
// ─── THIS CARD MUST NOT BE EXPENSIVE ─────────────────────────────────────────
//
// It is a card about the cost of reading the database, so it reads as little
// as it possibly can. Three small nodes, by exact path, with `get()` rather
// than `onValue`: /cost_watch/daily/<today>, /cost_watch/daily/<yesterday> and
// /cost_watch/suggestions. Each is a few KB, written by the watcher on the Mac
// mini, already summarised — the per-hour detail with its full tables and
// largest-read lists is at /cost_watch/hourly and is deliberately NOT read
// here.
//
// It IS live, and it is live cheaply. `onValue` is opened on ONE node —
// /cost_watch/latest, a handful of fields the watcher stamps after each rollup
// — and a change there re-reads ONLY the two daily nodes, not the suggestions,
// which change when a day's totals change rather than on every tick. So the
// ranking updates on its own, and what streams continuously is a few dozen
// bytes rather than two full day summaries every ten minutes for as long as
// the card is left open. Subscribing to /cost_watch/daily directly would have
// been the obvious way and is the expensive one.
//
// ─── WHY IT CAN SAY "NO PERMISSION" AND THAT IS FINE ─────────────────────────
//
// The watcher writes /cost_watch with an admin credential, which bypasses
// rules. Reading it from here needs a rule that the watcher is forbidden to
// add — it prints it and keeps going. Until somebody adds it, this card shows
// the rule it needs rather than an error, and everything else the watcher does
// carries on working.

import { useCallback, useEffect, useRef, useState } from "react";
import { getDatabase, ref, get, onValue } from "firebase/database";
import { isSuperAdmin as isSuperAdminEmail, SUPER_ADMIN_RULE_EXPR } from "../../config/superAdmins";
import { T, R, TYPE, sg, FONT_SG } from "../../theme/tokens";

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
}

function Bar({ share }) {
  return (
    <div style={{ height: 6, background: T.fill2, borderRadius: R.pill, overflow: "hidden", marginTop: 6 }}>
      <div style={{ height: "100%", width: `${Math.max(2, Math.min(100, 100 * share))}%`, background: "#E8730A", borderRadius: R.pill }} />
    </div>
  );
}

function Ranking({ title, rows, total, unattributed = null }) {
  if ((!rows || !rows.length) && !unattributed) return null;
  return (
    <div style={{ ...sg.card, marginTop: 20, padding: "16px 16px 4px" }}>
      <div style={{ ...sg.groupLabel, marginBottom: 4 }}>{title}</div>
      {(rows || []).map((r) => (
        <div key={r.key} style={{ padding: "10px 0", borderTop: `1px solid ${T.separator}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontSize: 14, color: "#F0F2F7", wordBreak: "break-word", flex: 1 }}>{r.key}</span>
            <strong style={{ fontSize: 14, color: "#F0F2F7", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{money(r.usd)}</strong>
          </div>
          <Bar share={total ? r.usd / total : 0} />
        </div>
      ))}
      {unattributed && (
        <div style={{ padding: "10px 0", borderTop: `1px solid ${T.separator}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontSize: 14, color: "#FFD15C", flex: 1 }}>
              Unattributed — no known device or cause
            </span>
            <strong style={{ fontSize: 14, color: "#FFD15C", whiteSpace: "nowrap" }}>{money(unattributed.usd)}</strong>
          </div>
          <div style={{ fontSize: 12, color: T.label3, marginTop: 2 }}>
            {pct(unattributed.share)} of the bytes — inside the totals above, never folded into another line
          </div>
          <Bar share={total ? unattributed.usd / total : 0} />
        </div>
      )}
    </div>
  );
}

function Suggestion({ item }) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const onCopy = async () => {
    const ok = await copyText(item.prompt || "");
    setCopied(ok ? "copied" : "could not copy — open it and select the text");
    setTimeout(() => setCopied(false), 2600);
  };
  return (
    <div style={{ ...sg.card, padding: 16, marginTop: 12 }}>
      <div style={{ fontSize: 14, color: "#F0F2F7", fontWeight: 700 }}>{item.title}</div>
      {/* A cause with no measured cost yet must not read as "costs $0.00/day,
          saves $0.00/day", which says "this is free" — the opposite of why the
          entry is here. It says what it is: not measured yet. */}
      <div style={{ fontSize: 13, color: T.label3, marginTop: 6 }}>
        {item.costNowUsdPerDay > 0
          ? <>Costs {money(item.costNowUsdPerDay)}/day · saves about <strong style={{ color: T.greenText }}>{money(item.savingUsdPerDay)}/day</strong> ({money(item.savingUsdPerMonth)}/month)</>
          : <>Not yet measured over a full day — the prompt says so, and tells whoever runs it to size the saving from the capture.</>}
      </div>
      <div style={{ fontSize: 13, color: T.label3, marginTop: 4 }}>Risk: {item.riskShort || item.risk}</div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <button
          onClick={onCopy}
          style={{ ...sg.tinted, borderRadius: R.pill, padding: "8px 15px", minHeight: 40, fontSize: 14, cursor: "pointer" }}
        >
          {copied ? (copied === "copied" ? "Copied ✓" : copied) : "Copy prompt"}
        </button>
        <button
          onClick={() => setOpen((v) => !v)}
          style={{ ...sg.quiet, borderRadius: R.pill, padding: "8px 15px", minHeight: 40, fontSize: 14, cursor: "pointer" }}
        >
          {open ? "Hide" : "Show"} prompt
        </button>
      </div>
      {open && (
        <pre style={{ marginTop: 10, padding: 10, background: "#000", border: `1px solid ${T.separator}`, borderRadius: R.sm, color: T.label2, fontSize: 11, lineHeight: 1.45, overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {item.prompt}
        </pre>
      )}
    </div>
  );
}

export default function CostWatchCard({ authUser, onExit }) {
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
      <div style={{ padding: 24, color: T.label2, background: "transparent", minHeight: "100vh", fontFamily: FONT_SG }}>
        This card is for the account owner only.
        <div><button onClick={onExit} style={{ marginTop: 16, ...sg.quiet, borderRadius: R.pill, padding: "8px 19px", minHeight: 40 }}>Back</button></div>
      </div>
    );
  }

  const t = state.today;
  const y = state.yesterday;
  const delta = t && y ? t.usd - y.usd : null;
  // The day whose rankings are worth showing: today once it has rows, else
  // yesterday. Checked on length, because [] is truthy.
  const shown = (t?.byCause?.length || t?.byDevice?.length) ? t : y;

  return (
    <div style={{ background: "transparent", minHeight: "100vh", color: "#F0F2F7", padding: "16px 16px 60px", boxSizing: "border-box", maxWidth: 760, margin: "0 auto", fontFamily: FONT_SG }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h1 style={{ ...TYPE.title1, margin: 0 }}>Cost Watch</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => load()} style={{ ...sg.quiet, borderRadius: R.pill, padding: "8px 15px", minHeight: 40, fontSize: 14, cursor: "pointer" }}>Refresh</button>
          <button onClick={onExit} style={{ ...sg.quiet, borderRadius: R.pill, padding: "8px 15px", minHeight: 40, fontSize: 14, cursor: "pointer" }}>Back</button>
        </div>
      </div>
      <div style={{ fontSize: 13, color: T.label2, marginTop: 8 }}>
        Firebase Realtime Database download, measured continuously on the Mac mini.
      </div>

      {state.loading && <div style={{ ...sg.card, marginTop: 20, padding: "24px 16px", textAlign: "center", color: T.label2 }}>Reading…</div>}

      {state.error === "denied" && (
        <div style={{ ...sg.card, marginTop: 20, borderColor: T.amber, padding: 16 }}>
          <div style={{ color: "#FFD15C", fontWeight: 600, fontSize: 14 }}>The database rule for /cost_watch has not been added yet</div>
          <div style={{ fontSize: 13, color: T.label3, marginTop: 8 }}>
            The watcher writes this data with an admin credential, which bypasses rules, so it is being collected
            normally. Reading it from this card needs one rule, which the watcher is not allowed to add for itself.
            Add this inside <code>"rules"</code> in <code>database.rules.json</code> and deploy rules:
          </div>
          <pre style={{ marginTop: 10, padding: 10, background: "#000", border: `1px solid ${T.separator}`, borderRadius: R.sm, color: T.label2, fontSize: 12, overflowX: "auto" }}>{RULE_TEXT}</pre>
        </div>
      )}

      {state.error && state.error !== "denied" && (
        <div style={{ ...sg.card, marginTop: 20, padding: 16, color: T.redText, fontSize: 14 }}>Could not read the cost data: {state.error}</div>
      )}

      {!state.loading && !state.error && !t && !y && (
        <div style={{ ...sg.card, marginTop: 20, padding: "24px 16px", textAlign: "center", color: T.label2, fontSize: 14, lineHeight: 1.5 }}>
          No measured days yet. The watcher publishes its first summary within about an hour of starting.
        </div>
      )}

      {!state.loading && !state.error && (t || y) && (
        <>
          <div style={{ display: "flex", gap: 12, marginTop: 20 }}>
            {[{ label: "Today", d: t }, { label: "Yesterday", d: y }].map(({ label, d }) => (
              <div key={label} style={{ flex: 1, ...sg.card, padding: 16 }}>
                <div style={{ ...sg.groupLabel }}>{label}</div>
                <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: "-0.02em", fontVariantNumeric: "tabular-nums", marginTop: 4 }}>{d ? money(d.usd) : "—"}</div>
                {d && (
                  <div style={{ fontSize: 12, color: d.coverage < 0.995 ? "#FFD15C" : "#A7AFBD", marginTop: 4 }}>
                    {/* Coverage is stated on the face of the number, not in a
                        footnote. A low figure from a half-watched day must
                        never be mistaken for a cheap day. */}
                    {pct(d.coverage)} of the day measured
                    {d.coverage < 0.995 && d.hoursMissing?.length ? ` · ${d.hoursMissing.length}h missing` : ""}
                  </div>
                )}
              </div>
            ))}
          </div>

          {delta != null && (
            <div style={{ marginTop: 10, fontSize: 13, color: delta > 0 ? T.redText : T.greenText }}>
              {delta > 0 ? "Up" : "Down"} {money(Math.abs(delta))} on yesterday
              {(t.coverage < 0.995 || y.coverage < 0.995) && " — but the two days were measured for different lengths of time, so this is not like for like"}
            </div>
          )}

          {/* `shown` picks the first day that actually has rows: an empty
              array is truthy, so `t?.byDevice || y?.byDevice` would render a
              fresh day's empty ranking instead of falling back to yesterday.

              Unattributed is passed to the cause ranking as a ROW, always, at
              whatever size it is — including zero. The brief is explicit that
              these bytes are shown on their own line and never hidden, and a
              footnote that appears only above some threshold hides them
              precisely when somebody has half-fixed the attribution and
              stopped looking. */}
          <Ranking title="By device" rows={shown?.byDevice} total={shown?.usd} />
          <Ranking
            title="By cause"
            rows={shown?.byCause}
            total={shown?.usd}
            unattributed={shown ? { usd: shown.unattributedUsd ?? 0, share: shown.unattributedShare ?? 0 } : null}
          />

          {state.suggestions?.items?.length > 0 && (
            <div style={{ marginTop: 32 }}>
              <div style={{ ...sg.groupLabel, color: T.label2 }}>
                Suggested fixes — copy a prompt and paste it into Claude Code
              </div>
              {state.suggestions.notYetMeasured && (
                <div style={{ fontSize: 13, color: "#FFD15C", marginTop: 6 }}>
                  No full day has been measured yet, so these are not yet ranked by what they
                  actually cost here. The fixes and the prompts are correct; the figures fill in
                  as the capture runs.
                </div>
              )}
              {state.suggestions.items.map((item) => <Suggestion key={item.id} item={item} />)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
