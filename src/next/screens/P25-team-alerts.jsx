// ─── ORDER ALERTS: WHO IS ALERTED, AND FOR WHICH HUB (P25-team) ──────────────
// Today's PushAssignmentsCard (#admin/notifications), drawn again. The reads on
// open (the roster and the assignments in pages, then one token and one mute
// leaf per person), the guards and the one write are the old card's own, lifted
// word for word into push/PushAssignmentsCard.engine.jsx and run by
// OrderAlertsHost. Each failure keeps its own sentence, as today.
import React from "react";
import { hubInSections, useAlertRowEngine } from "../../push/PushAssignmentsCard.engine.jsx";
import { useRoot } from "../engine";
import { NOT_TESTED, mayWrite, ownerByEmail, useOrderAlerts } from "../hosts/P25-team.jsx";
import { Group, Page, Search, SkeletonRows, State, Warn } from "../kit";
import { CurrentAppRow } from "../parts";
import { useGrow } from "./shared";

export function OrderAlerts() {
  const app = useRoot(), P = useOrderAlerts();
  const rows = P?.filtered || [];
  const [n, end] = useGrow(rows.length, P?.search);
  if (!app) return <Page title="Order Alerts"><SkeletonRows n={8} photo={29} /></Page>;
  if (!ownerByEmail(app)) return <Page title="Order Alerts"><State icon="warning" title="Not Authorised" text="Order alerts are assigned by the account owner." /></Page>;
  if (!P) return <Page title="Order Alerts"><SkeletonRows n={8} photo={29} /></Page>;

  const failed = P.rows === null && P.loadError;
  const search = !failed && <Search value={P.search} onChange={P.setSearch} placeholder="Search Staff" />;
  // Each fact that could not be read says so in its own words (the header of PushAssignmentsCard.jsx says why).
  const warnings = [
    P.loadError && `Could not read the staff list. This screen may be showing nothing rather than nobody. ${P.loadError}`,
    P.assignError && `Who is already assigned could not be read. The switches show nothing known, not nobody assigned, and are locked until it can be read, because switching one from an unknown start would quietly clear the other hub. ${P.assignError}`,
    P.tokensError && `This screen cannot see whose device can be reached, so every row says "device unknown". Assignments still work. ${P.tokensError}`,
    P.mutesError && `This screen cannot see who has muted their own alerts, so no row can say. Assignments still work. ${P.mutesError}`,
    P.rosterTruncated && "There are more staff accounts than this screen reads in one go. This is not the whole list, and somebody may be missing from it. Nobody has been assigned or unassigned by that.",
    P.failedNames.length > 0 && `${P.failedNames.join(", ")} did not save. ${P.failedNames.length > 1 ? "Those rows have" : "That row has"} been put back. If this is the first time, the rules for alert assignments have not been published yet.`,
  ].filter(Boolean);
  const counts = P.rows !== null && [
    P.assignedCount === null ? `${P.rows.length} accounts. Assignments could not be read.` : `${P.assignedCount} of ${P.rows.length} assigned.`,
    P.hiddenPos > 0 && `${P.hiddenPos} till login${P.hiddenPos > 1 ? "s" : ""} not shown.`,
    P.undeliverable > 0 && `${P.undeliverable} assigned with no device: they will not receive anything.`,
    P.silenced > 0 && `${P.silenced} assigned but muted: they have switched their own alerts off.`,
  ].filter(Boolean).join(" ");

  return (
    <Page title="Order Alerts" under={search}>
      <CurrentAppRow screen="you.alerts" may={["alert-hub"].map(mayWrite)} />
      {warnings.map((w) => <div key={w.slice(0, 40)} className="nx-note" role="alert"><Warn text={w} /></div>)}
      {failed ? (
        <State icon="warning" title="The Staff List Did Not Load" text="There is nothing to show here. This is not an empty roster." action={{ text: "Try Again", onClick: () => { if (!P.loading) P.load(); } }} />
      ) : P.rows === null ? <SkeletonRows n={8} photo={29} />
        : !rows.length ? <State icon="search" title="No Results" text="No staff accounts match that." />
        : (<>
          <p className="nx-group__f nx-t-fn" data-testid="alert-counts">{counts}</p>
          <Group header="Staff" footer={<>
            Choose who is alerted when a shop places an order, and for which hub, and under Website Picks which shop staff are nudged about a website pick waiting on their floor. Nobody is alerted unless you switch a hub on here. Someone on more than one hub hears about each of them.
            <br /><br />"No device" means that person's browser has never been allowed to show alerts, so nothing reaches them until they open the app and switch New Order Alerts on. "Muted" means their device works and they switched those alerts off themselves; only they can switch them back on.
          </>}>
            {rows.slice(0, n).map((row, i) => (
              <AlertRow key={row.uid} row={row} last={i === rows.length - 1} busy={!!P.saving[row.uid]} locked={!!P.assignError || !mayWrite("alert-hub")} untested={!mayWrite("alert-hub")}
                saved={P.savedAt[row.uid] && Date.now() - P.savedAt[row.uid] < 2200} groups={P.groups} registry={P.registry} onToggle={(hub) => { if (!mayWrite("alert-hub")) return; P.toggleHub(row.uid, hub); }} />
            ))}
            {end}
          </Group>
        </>)}
    </Page>
  );
}

/** One person: name, the line that tells them apart, and a capsule per hub, as today. */
function AlertRow(props) {
  const { row, busy, saved, locked, untested, groups, registry, onToggle } = props;
  const { bits, sections, scopeText } = useAlertRowEngine(props);
  const device = row.devices === null ? "device unknown" : row.devices > 0 ? `${row.devices} device${row.devices > 1 ? "s" : ""}` : "no device";
  const deviceTone = row.devices === null ? "nx-l2" : row.devices > 0 ? "nx-green" : row.hubs.length ? "nx-amber" : "nx-l2";
  return (
    <div className="nx-row nx-row--2" data-alert-row={row.uid} style={{ flexWrap: "wrap", opacity: busy ? 0.55 : 1 }}>
      <span className="nx-row__t" style={{ flexBasis: "100%" }}>
        <span className="nx-clip">{row.name}<span className="nx-green nx-t-fn" style={{ marginLeft: 8, opacity: saved ? 1 : 0 }}>Saved</span></span>
        {/* The line as it reads before devices and mutes are known lies hidden under the real one, so it keeps its height when they arrive and nothing below jumps. */}
        <span className="nx-t-fn nx-l2" style={{ display: "grid" }}>
          <span aria-hidden="true" style={{ gridArea: "1 / 1", visibility: "hidden" }}>
            {bits.join(" · ")} · device unknown · mute unknown{scopeText && <> · {scopeText}</>}
          </span>
          <span style={{ gridArea: "1 / 1" }}>
            {bits.join(" · ")} · <span className={deviceTone}>{device}</span>
            {row.muted === true && <> · <span className="nx-amber">muted</span></>}
            {row.muted === null && <> · mute unknown</>}
            {scopeText && <> · <span data-section-scope="">{scopeText}</span></>}
          </span>
        </span>
      </span>
      {groups.map((group) => (
        <span key={group.section} data-hub-group={group.section} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, flexBasis: "100%" }}>
          {groups.length > 1 && <span className="nx-t-c1 nx-l2" style={{ flexBasis: "100%", textTransform: "uppercase" }}>{group.name}</span>}
          {group.hubs.map(({ id: hub, label }) => {
            const on = row.hubs.includes(hub);
            // Outside this account's section: cannot be switched on; still tappable while on, so an old assignment can be cleared.
            const outside = !on && !hubInSections(registry, sections, hub);
            return (
              <button key={hub} type="button" role="switch" aria-checked={on} aria-label={`${label} alerts for ${row.name}`} title={outside ? `${row.name} is not in ${group.name}` : undefined}
                className={on ? "nx-cap nx-cap--tint" : "nx-cap nx-cap--grey"} data-hub={hub} disabled={busy || locked || outside} onClick={() => onToggle(hub)}>{label}</button>
            );
          })}
        </span>
      ))}
      {untested && <span className="nx-t-c1 nx-l2" data-testid="not-tested" style={{ flexBasis: "100%" }}>{NOT_TESTED}</span>}
    </div>
  );
}
