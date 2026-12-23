// ─── COST WATCH (P29-cards) ──────────────────────────────────────────────────
// Today's card: src/components/admin/CostWatchCard.jsx (lines A152, C196, C197).
// The owner only. Today and yesterday in dollars, the ranking by device and by
// cause (unattributed always on its own line), and each suggested fix with its
// prompt to copy.
//
// The reads (three gets and one listen on cost_watch/latest), the owner's own gate,
// Refresh and the copy are today's code, lifted word for word: useCostWatchEngine
// (in the host) and useSuggestionEngine. This file only draws.
import React from "react";
import { RULE_TEXT, money, pct, useSuggestionEngine } from "../../components/admin/CostWatchCard.engine.jsx";
import { useCost } from "../hosts/P29-cards.jsx";
import { Group, IconButton, Page, Row, SkeletonRows, SplitBar, State, Warn } from "../kit";

const PAD = { padding: "0 var(--m-side)" };
const PRE = { margin: "8px 16px 12px", padding: 10, borderRadius: 8, background: "var(--m-bg)", color: "var(--m-l2)", whiteSpace: "pre-wrap", wordBreak: "break-word", overflowX: "auto" };
const share = (usd, total) => [[Math.max(0, Number(usd) || 0), "amber", "share"], [Math.max(0, (Number(total) || 0) - (Number(usd) || 0)), null, "rest"]];

function Ranking({ title, rows, total, unattributed = null }) {
  if ((!rows || !rows.length) && !unattributed) return null;
  return (
    <Group header={title}>
      {(rows || []).map((r) => (
        <Row key={r.key} title={<span style={{ wordBreak: "break-word" }}>{r.key}</span>} value={<span className="nx-num">{money(r.usd)}</span>}
          sub={<SplitBar thin parts={share(r.usd, total)} />} />
      ))}
      {unattributed && (
        <Row title={<span className="nx-yellow">Unattributed — no known device or cause</span>} value={<span className="nx-num nx-yellow">{money(unattributed.usd)}</span>}
          sub={<span style={{ display: "grid", gap: 4 }}><span>{pct(unattributed.share)} of the bytes — inside the totals above, never folded into another line</span><SplitBar thin parts={share(unattributed.usd, total)} /></span>}
          data-testid="cost-unattributed" />
      )}
    </Group>
  );
}

function Suggestion({ item }) {
  const { copied, open, setOpen, onCopy } = useSuggestionEngine({ item });
  return (
    <Group>
      <Row title={<span style={{ fontWeight: 600 }}>{item.title}</span>}
        sub={<span style={{ display: "grid", gap: 2 }}>
          {/* A cause with no measured cost yet must not read as "costs $0.00/day". */}
          <span>{item.costNowUsdPerDay > 0
            ? <>Costs {money(item.costNowUsdPerDay)}/day · saves about <b className="nx-green">{money(item.savingUsdPerDay)}/day</b> ({money(item.savingUsdPerMonth)}/month)</>
            : <>Not yet measured over a full day — the prompt says so, and tells whoever runs it to size the saving from the capture.</>}</span>
          <span>Risk: {item.riskShort || item.risk}</span>
        </span>} />
      <Row button icon={copied === "copied" ? "check" : "copy"} title={copied ? (copied === "copied" ? "Copied" : copied) : "Copy Prompt"} data-act="copy-prompt" onClick={onCopy} />
      <Row button title={`${open ? "Hide" : "Show"} Prompt`} aria-expanded={open} data-act="show-prompt" onClick={() => setOpen((v) => !v)} />
      {open && <pre className="nx-t-c1" style={PRE}>{item.prompt}</pre>}
    </Group>
  );
}

export function CostWatch() {
  const E = useCost();
  const note = <div className="nx-t-sub nx-l2">How much the app downloads from its database, measured around the clock on the office computer.</div>;

  if (!E) return <Page title="Cost Watch" context={note}><SkeletonRows n={4} photo={29} /></Page>;
  // The card's own gate, as today: anyone else gets this sentence and nothing is read.
  if (E.engineReady !== true) {
    return <Page title="Cost Watch"><State icon="coins" title="For the Owner Only" text="This card is for the account owner only." /></Page>;
  }

  const { state, load, t, y, delta, shown } = E;
  const refresh = <IconButton icon="restock" label="Refresh" data-act="refresh" onClick={() => load()} />;
  let body;
  if (state.loading) body = <SkeletonRows n={5} photo={29} />;
  else if (state.error === "denied") {
    body = (
      <Group header="Not readable yet" footer={<>The watcher writes this data with an admin credential, which bypasses rules, so it is being collected normally. Reading it from this card needs one rule, which the watcher is not allowed to add for itself. Add this inside "rules" in database.rules.json and deploy rules.</>}>
        <div style={{ padding: "12px 16px 0" }} role="alert"><Warn text="The database rule for /cost_watch has not been added yet." /></div>
        <pre className="nx-t-fn" style={PRE} data-testid="cost-rule">{RULE_TEXT}</pre>
      </Group>
    );
  } else if (state.error) {
    body = <State icon="warning" title="Could Not Read the Cost Data" text={state.error} action={{ text: "Try Again", onClick: () => load() }} />;
  } else if (!t && !y) {
    body = <State icon="coins" title="No Measured Days Yet" text="The watcher publishes its first summary within about an hour of starting." />;
  } else {
    body = <>
      <Group footer={delta != null ? (
        <span className={delta > 0 ? "nx-red" : "nx-green"} data-testid="cost-delta">
          {delta > 0 ? "Up" : "Down"} {money(Math.abs(delta))} on yesterday
          {(t.coverage < 0.995 || y.coverage < 0.995) && " — but the two days were measured for different lengths of time, so this is not like for like"}
        </span>) : null}>
        {[{ label: "Today", d: t }, { label: "Yesterday", d: y }].map(({ label, d }) => (
          <Row key={label} title={label} data-testid={`cost-${label.toLowerCase()}`}
            sub={d ? <span className={d.coverage < 0.995 ? "nx-yellow" : undefined}>
              {/* Coverage on the face of the number: a half-watched day is never a cheap day. */}
              {pct(d.coverage)} of the day measured
              {d.coverage < 0.995 && d.hoursMissing?.length ? ` · ${d.hoursMissing.length}h missing` : ""}
            </span> : null}
            right={<span className="nx-t-t2 nx-num" style={{ fontWeight: 700 }}>{d ? money(d.usd) : "—"}</span>} />
        ))}
      </Group>
      <Ranking title="By device" rows={shown?.byDevice} total={shown?.usd} />
      <Ranking title="By cause" rows={shown?.byCause} total={shown?.usd}
        unattributed={shown ? { usd: shown.unattributedUsd ?? 0, share: shown.unattributedShare ?? 0 } : null} />
      {state.suggestions?.items?.length > 0 && <>
        <div className="nx-t-fn nx-l2" style={{ ...PAD, margin: "8px 0 6px", textTransform: "uppercase" }}>Suggested fixes — copy a prompt and paste it into Claude Code</div>
        {state.suggestions.notYetMeasured && (
          <div className="nx-t-fn nx-yellow" style={{ ...PAD, marginBottom: 8 }} data-testid="cost-not-measured">
            No full day has been measured yet, so these are not yet ranked by what they actually cost here. The fixes and the prompts are correct; the figures fill in as the capture runs.
          </div>
        )}
        {state.suggestions.items.map((item) => <Suggestion key={item.id} item={item} />)}
      </>}
    </>;
  }

  return <Page title="Cost Watch" context={note} trail={refresh}>{body}</Page>;
}
