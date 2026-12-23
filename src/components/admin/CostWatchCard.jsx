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
/*@engine*/
import {
  money, pct, RULE_TEXT, useCostWatchEngine, useSuggestionEngine,
} from "./CostWatchCard.engine.jsx";
/*@engine end*/
/*@lifted core1: SAST_OFFSET_MS, sastDate, money, pct, RULE_TEXT, copyText (CostWatchCard.engine.jsx)*/

function Bar({ share }) {
  return (
    <div style={{ height: 4, background: "#2c2c2e", borderRadius: 2, overflow: "hidden", marginTop: 4 }}>
      <div style={{ height: "100%", width: `${Math.max(2, Math.min(100, 100 * share))}%`, background: "#0a84ff" }} />
    </div>
  );
}

function Ranking({ title, rows, total, unattributed = null }) {
  if ((!rows || !rows.length) && !unattributed) return null;
  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ fontSize: 13, color: "#8e8e93", marginBottom: 8, textTransform: "uppercase", letterSpacing: 0.6 }}>{title}</div>
      {(rows || []).map((r) => (
        <div key={r.key} style={{ padding: "8px 0", borderBottom: "1px solid #1c1c1e" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontSize: 14, color: "#f2f2f7", wordBreak: "break-word", flex: 1 }}>{r.key}</span>
            <strong style={{ fontSize: 14, color: "#f2f2f7", whiteSpace: "nowrap" }}>{money(r.usd)}</strong>
          </div>
          <Bar share={total ? r.usd / total : 0} />
        </div>
      ))}
      {unattributed && (
        <div style={{ padding: "8px 0", borderBottom: "1px solid #1c1c1e" }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "baseline" }}>
            <span style={{ fontSize: 14, color: "#ff9f0a", flex: 1 }}>
              Unattributed — no known device or cause
            </span>
            <strong style={{ fontSize: 14, color: "#ff9f0a", whiteSpace: "nowrap" }}>{money(unattributed.usd)}</strong>
          </div>
          <div style={{ fontSize: 12, color: "#8e8e93", marginTop: 2 }}>
            {pct(unattributed.share)} of the bytes — inside the totals above, never folded into another line
          </div>
          <Bar share={total ? unattributed.usd / total : 0} />
        </div>
      )}
    </div>
  );
}

function Suggestion({ item }) {/*@lifted useSuggestionEngine (CostWatchCard.engine.jsx)*/
  const {
    copied, open, setOpen, onCopy,
  } = useSuggestionEngine({ item });/*@back*/
  return (
    <div style={{ border: "1px solid #2c2c2e", borderRadius: 10, padding: 12, marginTop: 10, background: "#1c1c1e" }}>
      <div style={{ fontSize: 14, color: "#f2f2f7", fontWeight: 600 }}>{item.title}</div>
      {/* A cause with no measured cost yet must not read as "costs $0.00/day,
          saves $0.00/day", which says "this is free" — the opposite of why the
          entry is here. It says what it is: not measured yet. */}
      <div style={{ fontSize: 13, color: "#8e8e93", marginTop: 6 }}>
        {item.costNowUsdPerDay > 0
          ? <>Costs {money(item.costNowUsdPerDay)}/day · saves about <strong style={{ color: "#30d158" }}>{money(item.savingUsdPerDay)}/day</strong> ({money(item.savingUsdPerMonth)}/month)</>
          : <>Not yet measured over a full day — the prompt says so, and tells whoever runs it to size the saving from the capture.</>}
      </div>
      <div style={{ fontSize: 13, color: "#8e8e93", marginTop: 4 }}>Risk: {item.riskShort || item.risk}</div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        <button
          onClick={onCopy}
          style={{ background: "#0a84ff", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" }}
        >
          {copied ? (copied === "copied" ? "Copied ✓" : copied) : "Copy prompt"}
        </button>
        <button
          onClick={() => setOpen((v) => !v)}
          style={{ background: "transparent", color: "#0a84ff", border: "1px solid #0a84ff", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" }}
        >
          {open ? "Hide" : "Show"} prompt
        </button>
      </div>
      {open && (
        <pre style={{ marginTop: 10, padding: 10, background: "#000", borderRadius: 8, color: "#d1d1d6", fontSize: 11, lineHeight: 1.45, overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
          {item.prompt}
        </pre>
      )}
    </div>
  );
}

export default function CostWatchCard({ authUser, onExit }) {/*@lifted useCostWatchEngine (CostWatchCard.engine.jsx)*/
  const engine_ = useCostWatchEngine({ authUser, onExit });
  if (engine_?.engineReady !== true) return engine_;   // the piece drew something itself and stopped, as it did here
  const {
    state, load, t, y, delta, shown,
  } = engine_;/*@back*/

  return (
    <div style={{ background: "#000", minHeight: "100vh", color: "#f2f2f7", padding: "16px 16px 60px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Cost Watch</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => load()} style={{ background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" }}>Refresh</button>
          <button onClick={onExit} style={{ background: "#2c2c2e", color: "#f2f2f7", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 14, cursor: "pointer" }}>Back</button>
        </div>
      </div>
      <div style={{ fontSize: 13, color: "#8e8e93", marginTop: 4 }}>
        Firebase Realtime Database download, measured continuously on the Mac mini.
      </div>

      {state.loading && <div style={{ marginTop: 24, color: "#8e8e93" }}>Reading…</div>}

      {state.error === "denied" && (
        <div style={{ marginTop: 20, border: "1px solid #ff9f0a", borderRadius: 10, padding: 14, background: "#1c1c1e" }}>
          <div style={{ color: "#ff9f0a", fontWeight: 600, fontSize: 14 }}>The database rule for /cost_watch has not been added yet</div>
          <div style={{ fontSize: 13, color: "#8e8e93", marginTop: 8 }}>
            The watcher writes this data with an admin credential, which bypasses rules, so it is being collected
            normally. Reading it from this card needs one rule, which the watcher is not allowed to add for itself.
            Add this inside <code>"rules"</code> in <code>database.rules.json</code> and deploy rules:
          </div>
          <pre style={{ marginTop: 10, padding: 10, background: "#000", borderRadius: 8, color: "#d1d1d6", fontSize: 12, overflowX: "auto" }}>{RULE_TEXT}</pre>
        </div>
      )}

      {state.error && state.error !== "denied" && (
        <div style={{ marginTop: 20, color: "#ff453a", fontSize: 14 }}>Could not read the cost data: {state.error}</div>
      )}

      {!state.loading && !state.error && !t && !y && (
        <div style={{ marginTop: 20, color: "#8e8e93", fontSize: 14 }}>
          No measured days yet. The watcher publishes its first summary within about an hour of starting.
        </div>
      )}

      {!state.loading && !state.error && (t || y) && (
        <>
          <div style={{ display: "flex", gap: 12, marginTop: 20 }}>
            {[{ label: "Today", d: t }, { label: "Yesterday", d: y }].map(({ label, d }) => (
              <div key={label} style={{ flex: 1, border: "1px solid #2c2c2e", borderRadius: 10, padding: 14, background: "#1c1c1e" }}>
                <div style={{ fontSize: 12, color: "#8e8e93", textTransform: "uppercase", letterSpacing: 0.6 }}>{label}</div>
                <div style={{ fontSize: 28, fontWeight: 700, marginTop: 4 }}>{d ? money(d.usd) : "—"}</div>
                {d && (
                  <div style={{ fontSize: 12, color: d.coverage < 0.995 ? "#ff9f0a" : "#8e8e93", marginTop: 4 }}>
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
            <div style={{ marginTop: 10, fontSize: 13, color: delta > 0 ? "#ff453a" : "#30d158" }}>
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
            <div style={{ marginTop: 26 }}>
              <div style={{ fontSize: 13, color: "#8e8e93", textTransform: "uppercase", letterSpacing: 0.6 }}>
                Suggested fixes — copy a prompt and paste it into Claude Code
              </div>
              {state.suggestions.notYetMeasured && (
                <div style={{ fontSize: 13, color: "#ff9f0a", marginTop: 6 }}>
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
