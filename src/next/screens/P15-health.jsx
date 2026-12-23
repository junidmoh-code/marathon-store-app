// ─── INVENTORY HEALTH, ONE CHECK AT A TIME, AND DECISIONS (P15-health) ───────
// Today: src/components/stock/HealthView.jsx (GUARDED): a dashboard of stat cards that open drill-ins in place.
// Here: stock.health is one row per card, with the same number; stock.health.detail is one list for every card.
//
// Where the numbers come from: hosts/P15-health.jsx runs HealthView's first part, COPIED WORD FOR WORD (lines
// 53-77, 260-269, 273-407), so every count, the score, the engine's mode and every read are today's. The two
// buttons that write (Fix to 0, Recounted) and the Auto Refills summary are copied word for word in
// P15-health-copied.jsx. This file only draws. HealthView.jsx is unchanged.
//
// Cards that are another screen today (Central to Hub 2, In Transit, Excess, Introduce Existing, Missing
// Products) link to that screen of the new app for a person who may open it, else open the current app.
import React from "react";
import { REFUSAL_WRITEOFF_REJECTS, recentCount } from "../../components/stock/refusalWriteoffsCore";
import { useRoot } from "../engine";
import { fmtTs, groupByProduct, locLabel, useHealth } from "../hosts/P15-health.jsx";
import { Button, Group, Menu, Icon, NavRow, Page, Row, SkeletonRows, State, Warn } from "../kit";
import { useNav } from "../nav";
import { SCREENS, openOldApp } from "../registry";
import { ProductPic, useGrow } from "./shared";
import { autoRefillRoute, decodeSizeKey, retryCountOf, retryRowsOf, useAutoRefillRows, useNegativeFix, useRecount } from "./P15-health-copied.jsx";

// BUTTONS THAT WRITE (Junid, 22:55): off, with "Not tested yet" beside them, until their same-writes test AND their
// review have passed. Then the lead switches the one that passed to true. On a test build (made-up data, the fakes
// put window.__qa there) they are on, so writes.mjs can compare them with today's.
export const WRITES_ON = { negativeFix: false, recount: false, attentionLists: false };
export const writeOn = (k) => WRITES_ON[k] || (typeof window !== "undefined" && !!window.__qa);
export const NotTested = () => <span className="nx-t-fn nx-l3" data-not-tested="">Not tested yet</span>;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sizeText = (s) => (s == null || s === "" || s === "_" ? "One size" : `Size ${s}`);
const MODE = { live: "Live", shadow: "Shadow", off: "Off" };

// ── every check: its title and what it is for ──
export const CHECKS = {
  activity: { title: "Engine Activity", about: "Recent scans." },
  autorefills: { title: "Auto Refills", about: "Monitoring only. Staff fill these in Warehouse, Clothing (shop refills) and Source, Hub 2 Refill (hub restock). Shadow entries are previews." },
  shortNotRequested: { title: "Short but Not Requested", about: "Shop sizes below their keep, with stock at the hub or Central, and no request on its way. Checked every scan." },
  refusalWriteoffs: { title: "Written Off After Refusal", owner: true },
  retryQueue: { title: "Rejected, Waiting Retry", about: "Refill requests rejected by the warehouse. The engine retries every 24 hours while stock exists upstream." },
  waitingForStock: { title: "Waiting for Stock", about: "Rejected by the warehouse. Reopens by itself the moment stock arrives at the source." },
  awaitingUpstream: { title: "Awaiting Previous Transfer", about: "The chain is flowing. These legs are created by the scan after their source receives stock." },
  awaitingSupplier: { title: "Waiting for Supplier", about: "Nothing upstream can fill these. Reorder from the supplier, or return stranded shop stock through Move Excess." },
  missingSizes: { title: "Missing Sizes", about: "Real demand, no stock anywhere. Reorder candidates." },
  recountNeeded: { title: "Recount Needed", about: "Rejected again and again while the count claims stock, so the count is the suspect. Recount the place, fix it with Count or Adjust, then tap Recounted." },
  negative: { title: "Negative Inventory" },
  shortfalls: { title: "Sale Shortfalls", about: "A sale or layby rang more units than the place held. The sale stands, the count stopped at 0, the difference is on the movement. Per place, over the scan's window. Count the shelf." },
  unarmedFootwear: { title: "Unarmed Footwear", about: "Sizes holding units at a hub where no policy, rule or row arms that size, so the engine never restocks them. The product's other sizes may be armed." },
  footwearPolicyDrift: { title: "Footwear Policy Drift", about: "Every footwear category at Hub 1 and Hub 2 follows one footwear policy (Engine Policy, Footwear). Each line is a way that is no longer true. Fix it on the Engine Policy card; the next scan clears the line." },
  divisionPolicy: { title: "Concrete Division Policy", about: "Every product seated at Pine, Concrete and Hub 3, every size, checked by the hourly scan against the division policy. Read only: fix a line on the Engine Policy card or the Seating tab; the next scan clears it." },
  unorderableFootwear: { title: "Unorderable Footwear", about: "Shoes with units in the network but no stock line at Hub 1 or Hub 2, so the order sheet cannot offer them. Seat it (Engine Policy, Seating, Move) or transfer it." },
  strandedTransit: { title: "Stranded in Transit" },
};

const OldRow = ({ id, title, sub, count, value }) => <Row title={title} sub={sub} count={count} value={value} chevron data-act={`old-${id}`} onClick={() => openOldApp("stock.health")} />;
/** Another package's screen when it exists and this person may open it; else the current app. */
function Elsewhere({ to, params, id, title, sub, count, badge }) {
  const app = useRoot();
  return SCREENS[to] && app?.access.canOpen(to) ? <NavRow to={to} params={params} title={title} sub={sub} count={count} badge={badge} />
    : <OldRow id={id} title={title} sub={sub ? `${sub}. Opens in the current app` : "Opens in the current app"} count={count} />;
}
/** A card: its number as today (also 0). red: today's card is red, drawn as a red badge. */
const Check = ({ check, title, n, red, sub, value }) => { const c = n == null ? undefined : String(n);
  return <NavRow to="stock.health.detail" params={{ check, title: CHECKS[check].title }} title={title || CHECKS[check].title} sub={sub} value={value} count={red ? undefined : c} badge={red ? c : undefined} />; };

// ════ stock.health ════
export function Health() {
  const H = useHealth();
  if (!H) return <Page title="Inventory Health"><SkeletonRows n={8} photo={30} /></Page>;
  const { count, config, lastRun, managed, score, modeSummary, liveNegatives, migratableLive, ex } = H;
  const neg = liveNegatives == null ? count("negativeCells") : liveNegatives.length;
  const wo = H.writeoffState, retry = retryCountOf(H.retryState);
  return (
    <Page title="Inventory Health">
      {H.heldForReceive > 0 && <Group footer={<Warn text={`${H.heldForReceive} Central refill${H.heldForReceive === 1 ? "" : "s"} held for stock received in the last 2 hours.`} />}><Row icon="clock" title="Held for Receiving" value={H.heldForReceive} /></Group>}
      <Group header="Engine" inset={58}
        footer={`${lastRun ? `Last scan ${fmtTs(lastRun.finishedAt || lastRun.startedAt)}` : "No scans yet"}${managed ? `, ${managed.toLocaleString()} managed sizes` : ""}.`}>
        <Row icon="pulse" title="Inventory Health" value={score == null ? "—" : `${score}%`} red={score != null && score < 50} data-testid="health-score" />
        <NavRow to="stock.health.detail" params={{ check: "activity", title: "Engine Activity" }} icon="bolt" title="Auto Refill Status" value={modeSummary}
          sub={lastRun?.counts ? `${lastRun.counts.intents || 0} created, ${lastRun.counts.shadow || 0} planned last scan` : undefined} />
        {Object.entries(config?.mode || {}).map(([loc, mode]) => <Row key={loc} icon="building" title={locLabel(loc)} value={MODE[mode] || mode} />)}
      </Group>

      <Group header="Needs a Person">
        <Check check="shortNotRequested" n={count("shortNotRequested")} red={!!count("shortNotRequested")} sub="Shop below keep, stock upstream, nothing asked" />
        {H.isSuperAdmin && <NavRow to="stock.health.detail" params={{ check: "refusalWriteoffs", title: CHECKS.refusalWriteoffs.title }} title="Written Off After Refusal"
          value={!wo.settled ? "…" : undefined} badge={wo.settled && (wo.error || H.digestLine?.tone === "fail") ? (wo.error ? "!" : String(recentCount(H.writeoffList, H.digestNowMs))) : undefined}
          count={wo.settled && !wo.error && H.digestLine?.tone !== "fail" ? String(recentCount(H.writeoffList, H.digestNowMs)) : undefined}
          sub={H.digestLine?.tone === "fail" ? "Daily email problem. Tap for why" : H.digestLine?.tone === "warn" ? "Daily email unconfirmed. Tap for why" : `Rejected ${REFUSAL_WRITEOFF_REJECTS} times in a row (2 days before 5 Dec), last 30 days`} />}
        <Check check="recountNeeded" n={count("recountNeeded")} red={!!count("recountNeeded")} sub="Rejected again and again while the count claims stock" />
        <Check check="negative" n={neg} red={!!neg} sub="Live count, one-tap fix" />
        <Check check="missingSizes" n={count("missingSizes")} red={!!count("missingSizes")} sub="Zero stock anywhere. Your reorder list" />
        <Check check="shortfalls" n={count("shortfalls")} sub="Recent sales the books could not cover" />
        {SCREENS["stock.decisions"] && <NavRow to="stock.decisions" params={{ title: "Decision Queue" }} title="Decision Queue" count={String(count("noTarget"))} sub="New supplier products and real decisions only" />}
        <Check check="strandedTransit" n={H.strandedKnown ? H.strandedRows.length : undefined} value={H.strandedKnown ? undefined : "—"} red={H.strandedKnown && !!H.strandedNeedsHuman}
          sub={!H.strandedKnown ? (H.strandedState.error ? "Report unreadable" : H.strandedState.settled ? "Sweep has not run yet" : "Loading") : H.strandedNeedsHuman ? "Parked units the hourly sweep cannot land" : "Hold-lane units land on their own"} />
      </Group>

      <Group header="Refills">
        <Check check="autorefills" title="Waiting for Hub 2" n={H.storeWaiting} sub="Store refills, in Warehouse, Clothing" />
        <Elsewhere to="stock.restock" params={{ dest: "hub2", title: "Restock" }} id="central" title="Waiting for Central" count={String(H.centralQueue)} sub="Hub 2 restock, in Source, Hub 2 Refill" />
        <Check check="autorefills" title="Rejected / Failed" n={count("failedRefills")} red={!!count("failedRefills")} sub="Declined by the warehouse (48h)" />
        <Check check="retryQueue" title="Retry Queue" n={retry} sub="Rejected, retried every 24h" />
        <Check check="waitingForStock" n={count("waitingForStock")} sub="Rejected demand, reopens on arrival" />
        <Check check="awaitingUpstream" title="Awaiting Transfer" n={count("awaitingUpstream")} sub="Chain flowing, created when stock lands" />
        <Check check="awaitingSupplier" n={count("awaitingSupplier")} sub="Upstream empty. Reorder or return excess" />
        <NavRow to="stock.health.detail" params={{ check: "activity", title: "Engine Activity" }} title="Stuck Refills" badge={count("stuckRefills") ? String(count("stuckRefills")) : undefined} count={count("stuckRefills") ? undefined : "0"} sub={`Waiting > ${config?.staleIntentHours || 48}h`} />
      </Group>

      <Group header="Stock">
        <Elsewhere to="stock.transit" id="intransit" title="In Transit" count={String(H.transitOpen.length)} sub={H.transitStale ? `${H.transitStale} stale or short. Chase the box` : "Sends between buildings awaiting receive"} />
        <Elsewhere to="stock.excess" id="excess" title="Excess Inventory" count={String(count("excess"))} sub="Hub 2 and shops above target" />
        <Elsewhere to="stock.missing" id="missing" title="Missing Products" sub="At Central but not in the shops" />
        <Elsewhere to="stock.introduce" id="introduce" title="Introduce Existing" count={String(migratableLive ?? count("unintroduced"))} sub="Existing stock into engine management, one tap" />
      </Group>

      <Group header="Footwear and Policy">
        <Check check="unarmedFootwear" n={count("unarmedFootwear")} sub="Stocked sizes at a hub that no policy, rule or row arms" />
        <Check check="footwearPolicyDrift" n={count("footwearPolicyDrift")} red={!!count("footwearPolicyDrift")} sub="Categories not following the one footwear policy" />
        <Check check="divisionPolicy" n={ex.divisionPolicy ? count("divisionPolicy") : undefined} value={ex.divisionPolicy ? undefined : "—"} red={!!ex.divisionPolicy && !!count("divisionPolicy")}
          sub={ex.divisionPolicy ? "Seated Pine, Concrete and Hub 3 sizes whose keep does not match" : "Division policy switched off"} />
        <Check check="unorderableFootwear" n={count("unorderableFootwear")} sub="Units in the network, no line at either hub" />
      </Group>
    </Page>
  );
}

// ════ stock.health.detail ════
/** Rows of one product each: photo, name, a small tag, then its lines. A line may carry a node (a button). */
function Products({ groups, reset }) {
  const H = useHealth();
  const [n, end] = useGrow(groups.length, reset, 30);
  return (
    <div role="list">
      {groups.slice(0, n).map((g) => {
        const p = H?.byId.get(g.pid);
        return (
          <div role="listitem" key={g.key} className="nx-item" style={{ "--nx-ph": "56px", alignItems: "flex-start" }} data-pid={g.pid}>
            <ProductPic product={p || { id: g.pid }} size={56} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0, display: "grid", gap: 4 }}>
              <span className="nx-clip2">{g.name || H?.nameOf(g.pid)}</span>
              {g.tag && <span className={`nx-t-fn ${g.red ? "nx-red" : "nx-amber"}`}>{g.tag}</span>}
              {g.lines.map((l, i) => (l.node ? <span key={l.key || i} className="nx-live">{l.node}</span>
                : <span key={i} className={`nx-t-fn ${l.faint ? "nx-l3" : "nx-l2"}`} data-line={l.id}>{l.text}</span>))}
            </span>
          </div>
        );
      })}
      {end}
    </div>
  );
}
/** groupByProduct (copied, HealthView 260-269) into rows for Products. */
const grouped = (items, line, extra) => groupByProduct(items).map(([pid, rows]) => ({ key: pid, pid, lines: rows.flatMap((r) => [].concat(line(r))), ...(extra ? extra(rows) : {}) }));
const About = ({ text }) => (text ? <p className="nx-t-sub nx-l2" style={{ margin: 0, padding: "0 var(--m-side) 12px" }}>{text}</p> : null);
const Clear = ({ title }) => <State icon="check" title={title} />;
const shownOf = (shown, all, word = "") => (all > shown ? ` Showing ${word}${shown} of ${all}.` : "");

// Words for the reasons the scan writes (today's own words, HealthView lines 619-625, 656-659, 705-709).
const SNR_REASON = {
  recount: "Hub said \u201cnot there\u201d repeatedly while its count shows stock, and Central could not be asked instead (it has none, has refused, or its units are promised). Recount the hub.",
  confirmed_out: "Refused at both the hub and Central in the last 14 days. The shelves beat the count.",
  upstream_blocked: "Central recently refused the hub's restock. The engine asks again after the cooldown.",
  cooldown: "Refused recently. The engine asks again on its own after the retry window.",
  awaiting_upstream: "Hub is empty and its own restock is not open yet.",
  hub_no_target: "The hub keeps none of this size (a deliberate 0) or Central's units are already promised.",
  throttled: "Raised on the next scan. This scan hit its request cap.",
};
const UNARMED_REASON = {
  no_category_key: "no category on the record. Assign one",
  no_policy: "category not armed at this hub. Arm it in Engine Policy, or move the units",
  size_not_declared: "size is stocked but not on the record. Declare it",
  size_outside_run: "size is not in the hub's per-size policy. Widen the run",
};
const DIVISION_REASON = {
  missing: "policy keeps it, nothing arms it",
  unexpected: "policy keeps nothing, something arms it",
  explicit_row: "an explicit row overrides the policy",
  wrong_number: "armed with the wrong numbers",
  unrouted: "policy keeps it, no live source serves this size",
};
const keepText = (t) => (t ? `keep ${t.target}${t.reorderPoint != null ? `, ask at ${t.reorderPoint}` : ""}` : "no keep");

/** One negative line, with the admin's Fix to 0 (copied hook). */
function NegativeLine({ row, actorRole }) {
  const { state, fix } = useNegativeFix({ row, actorRole }); const on = writeOn("negativeFix");
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44 }}>
      <span className="nx-t-fn" style={{ flex: 1 }}><b>{row.size}</b> <span className="nx-red">{row.qty} · {locLabel(row.loc)}</span></span>
      {actorRole === "admin" && <>{!on && <NotTested />}<button type="button" className="nx-cap nx-cap--tint" data-act="negfix" disabled={!on || state === "busy"} onClick={fix}>{state === "busy" ? "…" : state === "failed" ? "Retry" : "Fix to 0"}</button></>}
    </span>
  );
}
/** One recount line, with "Recounted, ask again" for admin and warehouse (copied hook). */
function RecountLine({ row, actorRole }) {
  const { state, canClear, clear, routed } = useRecount({ row, actorRole }); const on = writeOn("recount");
  return (
    <span style={{ display: "grid", gap: 2 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44 }}>
        <span className="nx-t-fn" style={{ flex: 1 }}><b>{row.size || "One size"}</b> <span className="nx-red">for {locLabel(row.loc)} · {row.countDisputed ? "count disputed" : row.rejections != null ? `${row.rejections}× no` : "both levels"} · {locLabel(row.source)} shows {row.showing}</span></span>
        {canClear && row.rejections != null && <>{!on && <NotTested />}<button type="button" className="nx-cap nx-cap--tint" data-act="recount" disabled={!on || state === "busy" || state === "cleared"} onClick={clear}>{state === "busy" ? "…" : state === "cleared" ? "Cleared" : state === "failed" ? "Retry" : "Recounted, Ask Again"}</button></>}
      </span>
      {routed && <span className="nx-t-fn nx-l2" data-routed="">{routed}</span>}
    </span>
  );
}

function AutoRefills({ H }) {
  const A = useAutoRefillRows({ shadow: H.shadow, openIndex: H.openEngine });
  const failed = H.items("failedRefills");
  const card = (c) => { const { route, queue } = autoRefillRoute(c); return { key: c.key, pid: c.pid, tag: `${route} · ${c.kind === "shadow" ? "Auto (Shadow)" : "Auto, Live"}`, lines: [{ text: `${c.sizes.map((s) => `${s.size}×${s.qty}`).join(" · ")}, in ${queue}` }] }; };
  return <>
    {A.dests.length > 0 && <div style={{ padding: "0 var(--m-side) 8px" }}>
      <Menu label={`Destination: ${A.destFilter === "all" ? "All" : locLabel(A.destFilter)}`} className="nx-cap nx-cap--grey"
        items={[{ key: "all", text: "All", icon: A.destFilter === "all" ? "check" : undefined, onClick: () => A.setDestFilter("all") }, ...A.dests.map((d) => ({ key: d, text: locLabel(d), icon: A.destFilter === d ? "check" : undefined, onClick: () => A.setDestFilter(d) }))]}>
        <span data-pick="dest" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span className="nx-l2" style={{ fontWeight: 400 }}>Destination</span>{A.destFilter === "all" ? "All" : locLabel(A.destFilter)}<Icon name="down" size={12} /></span>
      </Menu></div>}
    {A.storeRows.length > 0 && <><div className="nx-group__h nx-t-fn">Waiting for Hub 2 ({A.storeRows.length})</div><Products reset="store" groups={A.storeRows.map(card)} /></>}
    {A.hubRows.length > 0 && <><div className="nx-group__h nx-t-fn">Waiting for Central ({A.hubRows.length})</div><Products reset="hub" groups={A.hubRows.map(card)} /></>}
    {failed.length > 0 && <><div className="nx-group__h nx-t-fn">Rejected by warehouse (48h)</div>
      <Products reset="failed" groups={failed.map((r, i) => ({ key: `f${i}`, pid: r.pid, tag: "Rejected", red: true, lines: [{ text: `size ${r.size} · was for ${locLabel(r.dest)} · ${r.orderId || ""}` }] }))} /></>}
    {!A.rows.length && !failed.length && <Clear title="Nothing Planned or in Flight" />}
  </>;
}

export function HealthDetail({ check }) {
  const H = useHealth(), app = useRoot();
  const c = CHECKS[check];
  if (!c || (c.owner && app && !app.isSuperAdmin)) return <Page title="Health Check" large={false}><State icon="warning" title="Not Here" text="This check is not one you can open." /></Page>;
  if (!H) return <Page title={c.title} large={false}><SkeletonRows n={6} photo={56} /></Page>;
  const { count, items, ex, actorRole } = H;
  let body = null, about = c.about;

  switch (check) {
    case "activity":
      body = H.runs.length ? <Group>{H.runs.map((r) => <Row key={r.id} title={fmtTs(r.finishedAt || r.startedAt)} red={!!r.error}
        sub={r.error ? String(r.error).slice(0, 60) : r.skipped ? r.skipped : `${r.counts?.intents || 0} created · ${r.counts?.shadow || 0} planned · ${r.counts?.closes || 0} closed`} />)}</Group> : <State icon="pulse" title="No Scans Yet" />;
      break;
    case "autorefills": body = <AutoRefills H={H} />; break;
    case "missingSizes":
      body = <Products reset={check} groups={grouped(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.wanted} · ${locLabel(r.loc)}` }))} />; break;
    case "waitingForStock": case "awaitingUpstream":
      body = <Products reset={check} groups={grouped(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.deficit} · ${locLabel(r.loc)} ← ${locLabel(r.source)}` }))} />; break;
    case "awaitingSupplier":
      body = <Products reset={check} groups={grouped(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.deficit} · ${locLabel(r.loc)}` }))} />; break;
    case "retryQueue": {
      const rows = retryRowsOf(H.retryState);
      about = `${about} ${plural(rows.length, "size")}.`;
      body = <Products reset={check} groups={grouped(rows, (r) => ({ text: `${sizeText(decodeSizeKey(r.sizeKey))}: ${r.retryCount || 0}× · next ${fmtTs(r.nextRetryAt)} · ${locLabel(r.dest)} ← ${locLabel(r.source)}` }))} />;
      break;
    }
    case "recountNeeded":
      body = <Products reset={check} groups={grouped(items(check), (r) => ({ key: `${r.loc}|${r.size}`, node: <RecountLine row={r} actorRole={actorRole} /> }))} />; break;
    case "negative": {
      const rows = H.liveNegatives || [];
      about = H.liveNegatives == null ? "Loading live stock…" : actorRole === "admin" ? "Live. Fix books a correcting adjustment to 0; the line goes when it lands." : "Live. An admin can zero these.";
      body = H.liveNegatives != null && rows.length === 0 ? <Clear title="No Negative Counts Anywhere" />
        : <Products reset={check} groups={grouped(rows, (r) => ({ key: `${r.loc}|${r.size}`, node: <NegativeLine row={r} actorRole={actorRole} /> }))} />;
      break;
    }
    case "shortNotRequested": {
      const snr = ex.shortNotRequested || {}, shops = (snr.shops || []).map(locLabel);
      const summary = Object.entries(snr.byReason || {}).map(([k, n]) => `${n} ${k.replace(/_/g, " ")}`).join(" · ");
      about = `${about}${shops.length ? ` For ${shops.join(" and ")}.` : ""}${(snr.shops || []).includes("marathon-pine") ? "" : " Pine has no keep numbers, so nothing there can be short."}${summary ? ` ${summary}.` : ""}${shownOf(items(check).length, count(check))}`;
      body = count(check) === 0 ? <Clear title="Every Short Shop Size Has a Request on Its Way" />
        : <Products reset={check} groups={grouped(items(check), (r) => [
          { id: `${r.loc}|${r.size}`, text: `${r.size || "one size"}: ${locLabel(r.loc)} ${r.have}/${r.keep} · ${locLabel(r.hub)} ${r.hubHas} · ${locLabel(r.upstream)} ${r.upHas}` },
          { text: SNR_REASON[r.reason] || `Unexplained (${r.reason}). Report this.`, faint: true },
        ], () => ({ tag: "Nothing asked", red: true }))} />;
      break;
    }
    case "unarmedFootwear":
      about = `${about}${shownOf(items(check).length, count(check), "the largest ")}`;
      body = count(check) === 0 ? <Clear title="Every Stocked Shoe at Every Hub Is Armed" />
        : <Products reset={check} groups={grouped(items(check), (r) => [{ text: `${locLabel(r.loc)} · ${plural(r.units, "unit")} unarmed` }, ...(r.sizes || []).map((sz) => ({ text: `${sz.size || "one size"}: ${sz.units} · ${UNARMED_REASON[sz.reason] || sz.reason}`, faint: true }))], (rows) => ({ tag: rows[0]?.key || "No category" }))} />;
      break;
    case "footwearPolicyDrift":
      body = count(check) === 0 ? <Clear title="Footwear Is One Policy" />
        : <Group>{items(check).map((d, i) => <Row key={i} title={String(d.kind || "").replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase())} sub={d.detail} red />)}</Group>;
      break;
    case "divisionPolicy": {
      const dp = ex.divisionPolicy, groups = [];
      about = `${about}${shownOf(items(check).length, count(check))}`;
      for (const r of items(check)) { const k = `${r.loc}|${r.pid}`; let g = groups.find((x) => x.key === k); if (!g) { g = { key: k, pid: r.pid, tag: locLabel(r.loc), red: true, lines: [] }; groups.push(g); }
        g.lines.push({ text: `${r.size || "one size"}: ${DIVISION_REASON[r.reason] || r.reason}: policy ${keepText(r.expected)}, armed ${keepText(r.effective)}` }); }
      body = !dp ? <State icon="info" title="No Division Audit" text="Not in the latest scan: the Concrete division key is off, or the scan has not run since this check was added." />
        : <><Group>{Object.entries(dp.perLoc || {}).map(([loc, t]) => <Row key={loc} title={locLabel(loc)} red={!!t.mismatched} value={`${t.correct}/${t.products} correct${t.mismatched ? ` · ${t.mismatched} wrong` : ""}${t.switchedOff ? ` · ${t.switchedOff} off` : ""}`} />)}</Group>
          {count(check) === 0 ? <Clear title="Every Seated Product Keeps What the Policy Says" /> : <Products reset={check} groups={groups} />}</>;
      break;
    }
    case "unorderableFootwear":
      about = `${about}${shownOf(items(check).length, count(check), "the largest ")}`;
      body = count(check) === 0 ? <Clear title="Every Stocked Shoe Has a Hub Line" />
        : <Products reset={check} groups={items(check).map((r) => ({ key: r.pid, pid: r.pid, tag: "Seated nowhere", lines: Object.entries(r.byLoc || {}).map(([loc, u]) => ({ text: `${locLabel(loc)}: ${plural(u, "unit")}` })) }))} />;
      break;
    case "shortfalls": {
      const rows = ex?.shortfalls?.items || [];
      about = `${about}${shownOf(rows.length, count(check), "the newest ")}`;
      body = rows.length === 0 ? <Clear title="No Recent Shortfalls" />
        : <Products reset={check} groups={grouped(rows, (r) => ({ text: `${locLabel(r.loc)} · size ${r.size} · ${r.uncovered} of ${r.sold} sold uncovered${r.withheldReturns ? ` · ${r.withheldReturns} return unit(s) held back` : ""} · ${r.events} event(s) · last ${fmtTs(r.lastTs)}` }))} />;
      break;
    }
    case "strandedTransit": {
      const st = H.strandedState, v = H.strandedTransit;
      const HUB_NAMES = { hub1: "Hub 1", hub2: "Hub 2", hub3: "Hub 3" };
      about = H.strandedKnown ? `Hourly sweep, last ${fmtTs(v.computedAt)}, ${v.released || 0} released last run.` : st.error ? "Could not read the sweep's report." : st.settled ? "The hourly sweep has not run yet." : "Loading…";
      const WORD = { pending: "Pending", failed: "Failed", refused: "Needs a decision" };
      body = H.strandedKnown && H.strandedRows.length === 0 ? <Clear title="Nothing Parked the Sweep Cannot Land" />
        : <Products reset={check} groups={H.strandedRows.map((r) => ({ key: `${r.kind}|${r.lineId}`, pid: r.productId, name: r.productName || H.nameOf(r.productId), tag: WORD[r.kind], red: r.kind !== "pending", lines: [
          { text: `Size ${r.size || r.sizeKey} · ${r.qty ?? r.inTransitQty ?? "?"} unit(s) · to ${HUB_NAMES[r.dest] || locLabel(r.dest)}${r.shipmentId ? ` · shipment ${r.shipmentId}` : ""}` },
          { text: r.why || r.reason || "", faint: true },
          { text: `${r.productId} · ${r.lineId}`, faint: true },
        ] }))} />;
      break;
    }
    case "refusalWriteoffs": {
      const list = H.writeoffList, units = list.reduce((t, r) => t + r.units, 0), line = H.digestLine, ws = H.writeoffState;
      about = `Sizes a place rejected ${REFUSAL_WRITEOFF_REJECTS} times in a row with no stock movement of that size there in between (before 5 Dec 2026: refused on 2 different days). Their count was erased so the size flows again. ${plural(list.length, "write-off")}, ${plural(units, "unit")} (newest first).`;
      const groups = [];
      for (const r of list) { let g = groups.find((x) => x.key === r.pid); if (!g) { g = { key: r.pid, pid: r.pid, name: H.nameOf(r.pid) !== r.pid ? H.nameOf(r.pid) : r.productName, tag: "Written off", lines: [] }; groups.push(g); }
        g.lines.push({ id: r.id, text: `${r.size}: ${r.location} · ${r.units} written off${r.left != null ? ` · ${r.left} left` : ""}` });
        g.lines.push({ faint: true, text: r.refusals.map((x, i) => `${i ? " · " : "Refused "}${x.when} by ${x.who}${x.device ? ` on phone ${x.device}` : ""}${x.forShop ? ` (for ${x.forShop})` : ""}`).join("") }); }
      body = <>
        {line && (line.tone === "ok" ? <Group><Row title="Daily Email" sub={line.text} data-digest-status="ok" /></Group>
          : <p className="nx-t-fn" style={{ margin: 0, padding: "0 var(--m-side) 12px" }} data-digest-status={line.tone}><Warn text={line.text} /></p>)}
        {ws.error ? <State icon="warning" title="Could Not Read the Write-offs" />
          : ws.settled && list.length === 0 ? <Clear title="Nothing Has Been Written Off" />
          : <Products reset={check} groups={groups} />}
      </>;
      break;
    }
    default: body = null;
  }
  return (
    <Page title={c.title} large={false}>
      <About text={about} />
      {body}
    </Page>
  );
}

// ════ stock.decisions ════ (P15-health-decisions.jsx when it is built; this is the door until then)
export function Decisions() {
  const H = useHealth(), nav = useNav();
  const n = H ? H.count("noTarget") : 0;
  return (
    <Page title="Decision Queue">
      {!H ? <SkeletonRows n={2} photo={30} /> : (
        <div className="nx-state" data-testid="decisions" style={{ minHeight: "50vh" }}>
          <div className="nx-t-t3">{n ? `${plural(n, "Product")} Waiting` : "Queue Clear"}</div>
          <div className="nx-t-sub nx-l2" style={{ maxWidth: 300 }}>Genuinely new supplier products, numeric-size quantities, assortment leftovers. For now it opens in the current app, on Inventory Health: tap Decision Queue.</div>
          <Button data-act="old-decisions" onClick={() => openOldApp("stock.decisions")} style={{ width: "100%", maxWidth: 358 }}>Open in the Current App</Button>
          <Button kind="plain" onClick={() => nav.pop()} style={{ marginTop: 0 }}>Back</Button>
        </div>
      )}
    </Page>
  );
}
