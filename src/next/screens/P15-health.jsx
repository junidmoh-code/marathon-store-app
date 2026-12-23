// ─── INVENTORY HEALTH, ONE CHECK AT A TIME, AND THE DECISION QUEUE'S DOOR (P15-health) ─
// Today: src/components/stock/HealthView.jsx, a dashboard of stat cards that open drill-ins in place. It is a
// GUARDED file (.github/scripts/junid-approved-guard.sh): it is read and never changed, lifted or copied.
//
// What is drawn here, and from what:
//   • Every number and every line that is a field of the scan's own snapshot (stock_exceptions/latest, through
//     useStockExceptions), the stranded-transit report, the engine's last runs, the retry list and the owner's
//     write-off list. Those are values the scan wrote; this file only puts them into words.
//   • The write-off rows, their 30-day count and the daily email line come from refusalWriteoffsCore.js (exported).
//   • Locations are named by locName (refusalWriteoffsCore.js, exported): the same names, then the network registry.
//
// What opens the current app instead (computed or written INSIDE HealthView, not exported, so not repeated here):
//   the Health score; Waiting for Hub 2 and the Auto Refills summary; Negative Inventory and its Fix; the Recount
//   "ask again" button; the Decision Queue (NoTargetQueue.jsx, also guarded). Cards that are another screen today
//   (Central to Hub 2, In Transit, Excess, Introduce Existing, Missing Products) link to that screen in the new app
//   when this person may open it, else open the current app. Lines in the hand-in.
import React, { useEffect, useMemo, useState } from "react";
import { REFUSAL_WRITEOFF_REJECTS, digestStatusLine, locName, recentCount, writeoffRows } from "../../components/stock/refusalWriteoffsCore";
import { decodeSizeKey } from "../../utils/sizeKey";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { useHealth } from "../hosts/P15-health.jsx";
import { Button, Group, NavRow, Page, Row, SkeletonRows, State, Warn } from "../kit";
import { useNav } from "../nav";
import { SCREENS, openOldApp } from "../registry";
import { ProductPic, clock, useGrow } from "./shared";

// ── small words ──
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sizeText = (s) => (s == null || s === "" || s === "_" ? "One size" : `Size ${s}`);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A time: the clock today, else the day and the clock. */
function when(v) {
  if (!v) return "–";
  const d = new Date(v); if (Number.isNaN(d.getTime())) return "–";
  const today = new Date(serverNowMs()).toDateString() === d.toDateString();
  return today ? clock(d.toISOString()) : `${d.getDate()} ${MON[d.getMonth()]} ${clock(d.toISOString())}`;
}
const MODE = { live: "Live", shadow: "Shadow", off: "Off" };

// ── every check: its title and what it is for, in a sentence or two ──
export const CHECKS = {
  activity: { title: "Engine Activity", about: "The last scans of the refill engine, newest first." },
  shortNotRequested: { title: "Short but Not Requested", about: "Shop sizes below their keep, with stock at the hub or Central, and no request on its way. Each line says why the engine left it." },
  refusalWriteoffs: { title: "Written Off After Refusal", owner: true },
  failedRefills: { title: "Rejected by the Warehouse", about: "Sizes the warehouse declined in the last 48 hours." },
  retryQueue: { title: "Retry Queue", about: "Refill requests the warehouse rejected. The engine asks again every 24 hours while there is stock upstream." },
  waitingForStock: { title: "Waiting for Stock", about: "Rejected by the warehouse. Asked again by itself the moment stock arrives at the source." },
  awaitingUpstream: { title: "Awaiting Transfer", about: "The chain is moving: these are asked for by the scan once their source has received stock." },
  awaitingSupplier: { title: "Waiting for Supplier", about: "Nothing upstream can fill these. Reorder from the supplier, or return stranded shop stock through Move Excess." },
  missingSizes: { title: "Missing Sizes", about: "Real demand and no stock anywhere. Your reorder list." },
  recountNeeded: { title: "Recount Needed", about: "Rejected again and again while the count says there is stock, so the count is the suspect. Recount the place and fix it with Count or Adjust." },
  shortfalls: { title: "Sale Shortfalls", about: "A sale or layby rang more than the place held. The sale stands, the count stopped at 0, and the difference is on the movement. Count the shelf." },
  unarmedFootwear: { title: "Unarmed Footwear", about: "Sizes with pairs at a hub that no policy, rule or row arms, so the engine never restocks them. The product's other sizes may be armed." },
  footwearPolicyDrift: { title: "Footwear Policy Drift", about: "Every footwear category at Hub 1 and Hub 2 follows one footwear policy. Each line is a way that is no longer true. Fix it on the Engine Policy card; the next scan clears the line." },
  divisionPolicy: { title: "Concrete Division Policy", about: "Every product seated at Pine, Concrete and Hub 3, size by size, against the division policy. Read only: fix a line on the Engine Policy card or the Seating tab; the next scan clears it." },
  unorderableFootwear: { title: "Unorderable Footwear", about: "Shoes with pairs in the network but no stock line at Hub 1 or Hub 2, so the order sheet cannot offer them. Seat it (Engine Policy, Seating, Move) or transfer it." },
  strandedTransit: { title: "Stranded in Transit", about: "Units parked in transit that the hourly sweep could not land by itself." },
};

/** The scan's count for a check, as today's card shows it. */
const useEx = () => { const H = useHealth(); return useMemo(() => { const ex = H?.exceptions || {}; return { ex, n: (k) => ex[k]?.count || 0, items: (k) => ex[k]?.items || [] }; }, [H?.exceptions]); };

/** The owner's write-offs and the daily email line, with the minute tick today's card has. */
function useWriteoffs(H) {
  const [now, setNow] = useState(() => serverNowMs());
  useEffect(() => { if (!H?.owner) return undefined; const id = setInterval(() => setNow(serverNowMs()), 60_000); return () => clearInterval(id); }, [H?.owner]);
  const list = useMemo(() => writeoffRows(H?.writeoffs?.value), [H?.writeoffs?.value]);
  const d = H?.digest;
  const line = d?.settled ? (d.error ? { tone: "fail", text: "Could not read how the daily email went." } : digestStatusLine(d.value, now)) : null;
  return { list, line, now, state: H?.writeoffs || {} };
}

/** The retry list as rows, one per size. */
function retryRows(retry) {
  const rows = [];
  for (const [dest, byPid] of Object.entries(retry || {})) for (const [pid, bySize] of Object.entries(byPid || {})) for (const [sizeKey, r] of Object.entries(bySize || {})) rows.push({ dest, pid, sizeKey, ...r });
  return rows;
}
/** The stranded report as rows, the ones a person must decide first. */
function strandedRows(v) {
  return [...(v?.refusals || []).map((r) => ({ ...r, kind: "refused" })), ...(v?.failures || []).map((r) => ({ ...r, kind: "failed" })), ...(v?.pending || []).map((r) => ({ ...r, kind: "pending" }))];
}

// ── a row that leaves for the current app ──
const OldRow = ({ id, title, sub, count }) => <Row title={title} sub={sub || "Opens in the current app"} count={count} chevron data-act={`old-${id}`} onClick={() => openOldApp("stock.health")} />;
/** Another package's screen when it exists and this person may open it; else the current app. */
function Elsewhere({ to, params, id, title, sub, count, badge }) {
  const app = useRoot();
  return SCREENS[to] && app?.access.canOpen(to) ? <NavRow to={to} params={params} title={title} sub={sub} count={count} badge={badge} /> : <OldRow id={id} title={title} sub={sub ? `${sub}. Opens in the current app` : undefined} count={count} />;
}
/** count: shown also when 0, as today's card shows it. badge: drawn red, for something that needs a person. */
const Check = ({ check, count, badge, sub, value }) => { const c = count == null ? undefined : String(count); return <NavRow to="stock.health.detail" params={{ check, title: CHECKS[check].title }} title={CHECKS[check].title} sub={sub} count={badge ? undefined : c} badge={badge ? c : undefined} value={value} />; };

// ════ stock.health ════
export function Health() {
  const app = useRoot(), H = useHealth(), { ex, n } = useEx(), W = useWriteoffs(H);
  if (!H) return <Page title="Inventory Health"><SkeletonRows n={8} photo={30} /></Page>;
  const runs = H.runs || [], last = runs[0], config = H.config, modes = Object.entries(config?.mode || {});
  const held = Number(last?.counts?.receiveHold?.intents) || 0;
  const st = H.stranded, strandedKnown = st?.settled && !st.error && !!st.value;   // the report's own three states; its counts are worked out inside HealthView, so none here
  const red = (k) => n(k) > 0;
  const wo = W.state;
  return (
    <Page title="Inventory Health">
      {held > 0 && <Group footer={<Warn text={`${plural(held, "Central refill")} held. For stock received in the last 2 hours.`} />}><Row icon="clock" title="Held for Receiving" value={held} /></Group>}
      <Group header="Engine" footer={[last ? `Last scan ${when(last.finishedAt || last.startedAt)}` : "No scans yet", ex.stats?.managedCells ? `${ex.stats.managedCells.toLocaleString()} managed sizes, ${n("belowTarget").toLocaleString()} below target` : ""].filter(Boolean).join(". ") + "."} inset={58}>
        {config && !config.enabled && <Row icon="bolt" title="Auto Refill" value="Off" />}
        {modes.map(([loc, mode]) => <Row key={loc} icon="building" title={locName(loc)} value={MODE[mode] || mode} />)}
        <NavRow to="stock.health.detail" params={{ check: "activity", title: "Engine Activity" }} icon="pulse" title="Engine Activity"
          sub={last?.counts ? `${last.counts.intents || 0} created, ${last.counts.shadow || 0} planned last scan` : undefined} />
        <OldRow id="score" title="Health Score" />
      </Group>

      <Group header="Needs a Person">
        <Check check="shortNotRequested" count={n("shortNotRequested")} badge={red("shortNotRequested")} sub="Shop below keep, stock upstream, nothing asked" />
        {H.owner && <NavRow to="stock.health.detail" params={{ check: "refusalWriteoffs", title: CHECKS.refusalWriteoffs.title }} title={CHECKS.refusalWriteoffs.title}
          value={!wo.settled ? "…" : undefined} badge={wo.error ? "!" : undefined} count={wo.settled && !wo.error ? recentCount(W.list, W.now) : undefined}
          sub={W.line?.tone === "fail" ? "Daily email problem. Tap for why." : W.line?.tone === "warn" ? "Daily email unconfirmed. Tap for why." : `Rejected ${REFUSAL_WRITEOFF_REJECTS} times in a row, last 30 days`} />}
        <Check check="recountNeeded" count={n("recountNeeded")} badge={red("recountNeeded")} sub="Rejected again and again while the count claims stock" />
        <OldRow id="negative" title="Negative Inventory" sub="Live count and the fix to 0. Opens in the current app" />
        <Check check="missingSizes" count={n("missingSizes")} badge={red("missingSizes")} sub="No stock anywhere. Your reorder list" />
        <Check check="shortfalls" count={n("shortfalls")} sub="Sales the books could not cover" />
        {SCREENS["stock.decisions"] && <NavRow to="stock.decisions" params={{ title: "Decisions" }} title="Decision Queue" count={n("noTarget")} sub="New supplier products and real decisions only" />}
        <Check check="strandedTransit" value={strandedKnown ? undefined : "–"}
          sub={!strandedKnown ? (st?.error ? "Report could not be read" : st?.settled ? "The sweep has not run yet" : "Loading") : "Parked units the hourly sweep cannot land"} />
      </Group>

      <Group header="Refills">
        <OldRow id="autorefills" title="Waiting for Hub 2" sub="Shop refills, in Warehouse, Clothing. Opens in the current app" />
        <Elsewhere to="stock.restock" params={{ dest: "hub2", title: "Restock" }} id="central" title="Waiting for Central" sub="Hub 2 restock, in Source, Hub 2 Refill" />
        <Check check="failedRefills" count={n("failedRefills")} badge={red("failedRefills")} sub="Declined by the warehouse, 48 hours" />
        <Check check="retryQueue" sub="Asked again by itself every 24 hours" />
        <Check check="waitingForStock" count={n("waitingForStock")} sub="Asked again by itself when stock arrives" />
        <Check check="awaitingUpstream" count={n("awaitingUpstream")} sub="Asked for by itself when stock lands" />
        <Check check="awaitingSupplier" count={n("awaitingSupplier")} sub="Upstream empty. Reorder or return excess" />
        <NavRow to="stock.health.detail" params={{ check: "activity", title: "Engine Activity" }} title="Stuck Refills" badge={n("stuckRefills") || undefined} count={n("stuckRefills") ? undefined : "0"} sub={`Waiting more than ${config?.staleIntentHours || 48} hours`} />
      </Group>

      <Group header="Stock">
        <Elsewhere to="stock.transit" id="intransit" title="In Transit" sub="Sends between buildings not yet received" />
        <Elsewhere to="stock.excess" id="excess" title="Excess Inventory" count={n("excess")} sub="Hub 2 and shops above target" />
        <Elsewhere to="stock.missing" id="missing" title="Missing Products" sub="At Central but not in the shops" />
        <Elsewhere to="stock.introduce" id="introduce" title="Introduce Existing" sub="Existing stock into engine management" />
      </Group>

      <Group header="Footwear and Policy">
        <Check check="unarmedFootwear" count={n("unarmedFootwear")} sub="Stocked sizes at a hub that nothing arms" />
        <Check check="footwearPolicyDrift" count={n("footwearPolicyDrift")} badge={red("footwearPolicyDrift")} sub="Categories not following the one footwear policy" />
        <Check check="divisionPolicy" value={ex.divisionPolicy ? undefined : "Off"} count={ex.divisionPolicy ? n("divisionPolicy") : undefined} badge={!!ex.divisionPolicy && red("divisionPolicy")}
          sub={ex.divisionPolicy ? "Pine, Concrete and Hub 3 sizes that do not match" : "Division policy switched off"} />
        <Check check="unorderableFootwear" count={n("unorderableFootwear")} sub="Pairs in the network, no line at either hub" />
      </Group>
    </Page>
  );
}

// ════ stock.health.detail: one list for every check ════
/** Rows of one product each: photo, name, then one line per size. */
function Products({ groups, reset }) {
  const app = useRoot(), byId = useMemo(() => new Map((app?.products || []).map((p) => [p.id, p])), [app?.products]);
  const [n, end] = useGrow(groups.length, reset, 30);
  return (
    <div role="list">
      {groups.slice(0, n).map((g) => {
        const p = byId.get(g.pid);
        return (
          <div role="listitem" key={g.key} className="nx-item" style={{ "--nx-ph": "56px", alignItems: "flex-start" }} data-pid={g.pid}>
            <ProductPic product={p || { id: g.pid }} size={56} />
            <span className="nx-row__t" style={{ flex: 1, minWidth: 0, display: "grid", gap: 2 }}>
              <span className="nx-clip2">{g.name || p?.name || g.pid || "–"}</span>
              {g.tag && <span className="nx-t-fn nx-amber">{g.tag}</span>}
              {g.lines.map((l, i) => <span key={i} className={`nx-t-fn ${l.faint ? "nx-l3" : "nx-l2"}`} data-line={l.id}>{l.text}</span>)}
            </span>
          </div>
        );
      })}
      {end}
    </div>
  );
}
/** One card per product, in the order the scan listed them. */
function byProduct(items, line, extra) {
  const m = new Map();
  for (const it of items || []) { const k = it.pid; if (!m.has(k)) m.set(k, { key: k, pid: k, lines: [], ...(extra ? extra(it) : {}) }); m.get(k).lines.push(...[].concat(line(it))); }
  return [...m.values()];
}
const About = ({ text }) => (text ? <p className="nx-t-sub nx-l2" style={{ margin: 0, padding: "0 var(--m-side) 12px" }}>{text}</p> : null);
const Clear = ({ title }) => <State icon="check" title={title} />;

const SNR_REASON = {
  recount: "The hub said \u201cnot there\u201d again and again while its count shows stock, and Central could not be asked instead. Recount the hub.",
  confirmed_out: "Refused at both the hub and Central in the last 14 days. The shelves beat the count.",
  upstream_blocked: "Central recently refused the hub's restock. The engine asks again after the wait.",
  cooldown: "Refused recently. The engine asks again by itself after the retry wait.",
  awaiting_upstream: "The hub is empty and its own restock is not open yet.",
  hub_no_target: "The hub keeps none of this size, or Central's units are already promised.",
  throttled: "Asked on the next scan. This scan reached its limit of requests.",
};
const UNARMED_REASON = {
  no_category_key: "no category on the record. Assign one",
  no_policy: "category not armed at this hub. Arm it in Engine Policy, or move the pairs",
  size_not_declared: "size is stocked but not on the record. Declare it",
  size_outside_run: "size is not in the hub's size policy. Widen the run",
};
const DIVISION_REASON = {
  missing: "policy keeps it, nothing arms it",
  unexpected: "policy keeps nothing, something arms it",
  explicit_row: "an explicit row overrides the policy",
  wrong_number: "armed with the wrong numbers",
  unrouted: "policy keeps it, no live source serves this size",
};
const keepText = (t) => (t ? `keep ${t.target}${t.reorderPoint != null ? `, ask at ${t.reorderPoint}` : ""}` : "no keep");
const showing = (shown, all, word = "") => (all > shown ? ` Showing ${word}${shown} of ${all}.` : "");

export function HealthDetail({ check }) {
  const H = useHealth(), app = useRoot(), { ex, n, items } = useEx(), W = useWriteoffs(H);
  const c = CHECKS[check];
  if (!c || (c.owner && app && !app.isSuperAdmin)) return <Page title="Health Check" large={false}><State icon="warning" title="Not Here" text="This check is not one you can open." /></Page>;
  if (!H) return <Page title={c.title} large={false}><SkeletonRows n={6} photo={56} /></Page>;
  const actor = app?.stockRole || null, canClear = actor === "admin" || actor === "warehouse";
  let body, about = c.about, footer = null;

  switch (check) {
    case "activity": {
      const runs = H.runs || [];
      body = runs.length ? <Group>{runs.map((r) => <Row key={r.id} title={when(r.finishedAt || r.startedAt)} sub={r.error ? String(r.error).slice(0, 60) : r.skipped ? String(r.skipped) : `${r.counts?.intents || 0} created, ${r.counts?.shadow || 0} planned, ${r.counts?.closes || 0} closed`} red={!!r.error} />)}</Group>
        : <State icon="pulse" title="No Scans Yet" />;
      if (n("stuckRefills")) about = `${about} ${plural(n("stuckRefills"), "refill")} waiting more than ${H.config?.staleIntentHours || 48} hours.`;
      break;
    }
    case "missingSizes":
      body = <Products reset={check} groups={byProduct(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.wanted} at ${locName(r.loc)}` }))} />; break;
    case "waitingForStock": case "awaitingUpstream":
      body = <Products reset={check} groups={byProduct(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.deficit} at ${locName(r.loc)}, from ${locName(r.source)}` }))} />; break;
    case "awaitingSupplier":
      body = <Products reset={check} groups={byProduct(items(check), (r) => ({ text: `${sizeText(r.size)}: need ${r.deficit} at ${locName(r.loc)}` }))} />; break;
    case "failedRefills":
      body = <Products reset={check} groups={byProduct(items(check), (r) => ({ text: `${sizeText(r.size)}, was for ${locName(r.dest)}${r.orderId ? `, ${r.orderId}` : ""}` }))} />;
      footer = <Group footer="Planned and live refills are shown in the current app."><OldRow id="autorefills" title="Auto Refills" /></Group>; break;
    case "retryQueue": {
      const rows = retryRows(H.retry);
      body = <Products reset={check} groups={byProduct(rows, (r) => ({ text: `${sizeText(decodeSizeKey(r.sizeKey))}: ${plural(r.retryCount || 0, "try", "tries")}, next ${when(r.nextRetryAt)}, ${locName(r.dest)} from ${locName(r.source)}` }))} />;
      if (!rows.length) body = <Clear title="Nothing to Retry" />; break;
    }
    case "recountNeeded": {
      const rs = items(check);
      body = <Products reset={check} groups={byProduct(rs, (r) => {
        const routed = r.passThrough === "raised" || r.passThrough === "in_flight" ? `Central is sending ${locName(r.source)} this shop's ${r.deficit}. The shop asks again when it lands.`
          : r.countDisputed ? `Stock was routed round this count. Recount ${locName(r.source)} (a Count or Adjust clears this).` : null;
        return [{ text: `${sizeText(r.size)} for ${locName(r.loc)}: ${r.countDisputed ? "count disputed" : r.rejections != null ? `said no ${plural(r.rejections, "time")}` : "both levels"}, ${locName(r.source)} shows ${r.showing}` }, ...(routed ? [{ text: routed, faint: true }] : [])];
      })} />;
      // The "Recounted, ask again" button writes inside HealthView (RecountChip): it is pressed there.
      if (canClear && rs.some((r) => r.rejections != null)) footer = <Group footer="After the recount, the engine is asked again from the current app."><OldRow id="recount" title="Recounted, Ask Again" /></Group>;
      break;
    }
    case "shortNotRequested": {
      const snr = ex.shortNotRequested || {}, shops = (snr.shops || []).map(locName);
      const summary = Object.entries(snr.byReason || {}).map(([k, x]) => `${x} ${k.replace(/_/g, " ")}`).join(", ");
      about = `${about}${shops.length ? ` Checked every scan for ${shops.join(" and ")}.` : ""}${(snr.shops || []).includes("marathon-pine") ? "" : " Pine has no keep numbers, so nothing there can be short."}${summary ? ` ${summary}.` : ""}${showing(items(check).length, n(check))}`;
      body = n(check) === 0 ? <Clear title="Every Short Size Has a Request on Its Way" />
        : <Products reset={check} groups={byProduct(items(check), (r) => [
          { id: `${r.loc}|${r.size}`, text: `${sizeText(r.size)}: ${locName(r.loc)} ${r.have} of ${r.keep}, ${locName(r.hub)} ${r.hubHas}, ${locName(r.upstream)} ${r.upHas}` },
          { text: SNR_REASON[r.reason] || `Not explained (${r.reason}). Report this.`, faint: true },
        ])} />;
      break;
    }
    case "unarmedFootwear":
      about = `${about}${showing(items(check).length, n(check), "the largest ")}`;
      body = n(check) === 0 ? <Clear title="Every Stocked Shoe Is Armed" />
        : <Products reset={check} groups={byProduct(items(check), (r) => [{ text: `${locName(r.loc)}: ${plural(r.units, "unit")} unarmed` }, ...(r.sizes || []).map((s) => ({ text: `${sizeText(s.size)}: ${s.units}, ${UNARMED_REASON[s.reason] || s.reason}`, faint: true }))], (r) => ({ tag: r.key || "No category" }))} />;
      break;
    case "footwearPolicyDrift":
      body = n(check) === 0 ? <Clear title="Footwear Is One Policy" />
        : <Group>{items(check).map((d, i) => <Row key={i} title={String(d.kind || "").replace(/_/g, " ").replace(/^./, (x) => x.toUpperCase())} sub={d.detail} red />)}</Group>;
      break;
    case "divisionPolicy": {
      const dp = ex.divisionPolicy;
      about = `${about}${showing(items(check).length, n(check))}`;
      const groups = [];
      for (const r of items(check)) { const k = `${r.loc}|${r.pid}`; let g = groups.find((x) => x.key === k); if (!g) { g = { key: k, pid: r.pid, tag: locName(r.loc), lines: [] }; groups.push(g); } g.lines.push({ text: `${sizeText(r.size)}: ${DIVISION_REASON[r.reason] || r.reason}. Policy ${keepText(r.expected)}, armed ${keepText(r.effective)}` }); }
      body = !dp ? <State icon="info" title="No Division Check" text="The latest scan has none: the Concrete division key is off, or the scan has not run since." />
        : <>
          <Group>{Object.entries(dp.perLoc || {}).map(([loc, t]) => <Row key={loc} title={locName(loc)} value={`${t.correct} of ${t.products} correct${t.mismatched ? `, ${t.mismatched} wrong` : ""}${t.switchedOff ? `, ${t.switchedOff} off` : ""}`} red={!!t.mismatched} />)}</Group>
          {n(check) === 0 ? <Clear title="Every Seated Product Keeps What the Policy Says" /> : <Products reset={check} groups={groups} />}
        </>;
      break;
    }
    case "unorderableFootwear":
      about = `${about}${showing(items(check).length, n(check), "the largest ")}`;
      body = n(check) === 0 ? <Clear title="Every Stocked Shoe Has a Hub Line" />
        : <Products reset={check} groups={items(check).map((r) => ({ key: r.pid, pid: r.pid, lines: Object.entries(r.byLoc || {}).map(([loc, u]) => ({ text: `${locName(loc)}: ${plural(u, "unit")}` })) }))} />;
      break;
    case "shortfalls": {
      const rows = items(check);
      about = `${about}${showing(rows.length, n(check), "the newest ")}`;
      body = rows.length === 0 ? <Clear title="No Recent Shortfalls" />
        : <Products reset={check} groups={byProduct(rows, (r) => ({ text: `${locName(r.loc)}, ${sizeText(r.size)}: ${r.uncovered} of ${r.sold} sold not covered${r.withheldReturns ? `, ${r.withheldReturns} returned held back` : ""}, ${plural(r.events, "sale")}, last ${when(r.lastTs)}` }))} />;
      break;
    }
    case "strandedTransit": {
      const st = H.stranded, known = st?.settled && !st.error && !!st.value, rows = known ? strandedRows(st.value) : [];
      about = known ? `${about} Last sweep ${when(st.value.computedAt)}, ${st.value.released || 0} released.` : st?.error ? "Could not read the sweep's report." : st?.settled ? "The hourly sweep has not run yet." : about;
      const WORD = { refused: "Needs a Decision", failed: "Failed", pending: "Pending" };
      body = !st?.settled ? <SkeletonRows n={3} /> : st.error ? <State icon="warning" title="This Report Did Not Load" text="Check the connection. It comes back by itself." />
        : known && rows.length === 0 ? <Clear title="Nothing Parked the Sweep Cannot Land" />
        : <Products reset={check} groups={rows.map((r) => ({ key: `${r.kind}|${r.lineId}`, pid: r.productId, name: r.productName, tag: WORD[r.kind], lines: [
          { text: `${sizeText(r.size || r.sizeKey)}, ${plural(r.qty ?? r.inTransitQty ?? "?", "unit")}, to ${locName(r.dest)}${r.shipmentId ? `, shipment ${r.shipmentId}` : ""}` },
          { text: r.why || r.reason || "", faint: true },
          { text: `${r.productId} · ${r.lineId}`, faint: true },
        ] }))} />;
      break;
    }
    case "refusalWriteoffs": {
      const list = W.list, units = list.reduce((t, r) => t + r.units, 0);
      about = `Sizes a place rejected ${REFUSAL_WRITEOFF_REJECTS} times in a row with no movement of that size there in between (before 5 Dec 2026: refused on 2 different days). Their count was erased so the size flows again. ${plural(list.length, "write-off")}, ${plural(units, "unit")}, newest first.`;
      const groups = [];
      for (const r of list) { let g = groups.find((x) => x.key === r.pid); if (!g) { g = { key: r.pid, pid: r.pid, name: undefined, fallback: r.productName, lines: [] }; groups.push(g); }
        g.lines.push({ id: r.id, text: `${r.size} at ${r.location}: ${r.units} written off${r.left != null ? `, ${r.left} left` : ""}` });
        g.lines.push({ text: r.refusals.map((x, i) => `${i ? "" : "Refused "}${x.when} by ${x.who}${x.device ? ` on phone ${x.device}` : ""}${x.forShop ? ` (for ${x.forShop})` : ""}`).join(", "), faint: true }); }
      const byId = new Map((app?.products || []).map((p) => [p.id, p]));
      groups.forEach((g) => { if (!byId.get(g.pid)?.name) g.name = g.fallback; });
      body = <>
        {W.line?.tone === "ok" && <Group><Row title="Daily Email" sub={W.line.text} data-digest-status="ok" /></Group>}
        {W.line && W.line.tone !== "ok" && <p className="nx-t-fn" style={{ margin: 0, padding: "0 var(--m-side) 12px" }} data-digest-status={W.line.tone}><Warn text={W.line.text} /></p>}
        {W.state.error ? <State icon="warning" title="Could Not Read the Write-offs" text="Check the connection. It comes back by itself." />
          : !W.state.settled ? <SkeletonRows n={3} />
          : list.length === 0 ? <Clear title="Nothing Has Been Written Off" />
          : <Products reset={check} groups={groups} />}
      </>;
      break;
    }
    default: body = null;
  }
  const empty = body && body.props && Array.isArray(body.props.groups) && body.props.groups.length === 0;
  return (
    <Page title={c.title} large={false}>
      <About text={about} />
      {empty ? <Clear title="Nothing Here" /> : body}
      {footer}
    </Page>
  );
}

// ════ stock.decisions ════
// The Decision Queue is NoTargetQueue.jsx (guarded). What a card shows, and every decision (targets, transfer,
// exclude, later, ignore until stock moves), is worked out and written inside that component and not exported.
// Until the owner says it may be shared, it is done in the current app.
export function Decisions() {
  const H = useHealth(), { n } = useEx(), nav = useNav();
  const count = n("noTarget");
  return (
    <Page title="Decisions">
      {!H ? <SkeletonRows n={2} photo={30} /> : (
        <div className="nx-state" data-testid="decisions" style={{ minHeight: "50vh" }}>
          <div className="nx-t-t3">{count ? plural(count, "Product") + " Waiting" : "Queue Clear"}</div>
          <div className="nx-t-sub nx-l2" style={{ maxWidth: 300 }}>New supplier products, sizes with no standard numbers, and stock left where it has no target. Deciding them sets targets, so for now it is done in the current app. It opens on Inventory Health: tap Decision Queue.</div>
          <Button data-act="old-decisions" onClick={() => openOldApp("stock.decisions")} style={{ width: "100%", maxWidth: 358 }}>Open in the Current App</Button>
          <Button kind="plain" onClick={() => nav.pop()} style={{ marginTop: 0 }}>Back</Button>
        </div>
      )}
    </Page>
  );
}
