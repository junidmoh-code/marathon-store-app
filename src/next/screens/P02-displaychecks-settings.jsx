// ─── DISPLAY CHECK SETTINGS (P02-displaychecks, line C250) ───────────────────
// Today's Settings tab of the Display Checks module, as its own screen. Every read and save is the
// old tab's own (pages/DisplayChecks/SettingsView.engine.jsx, lifted word for word): the five reads
// of displayChecks_settings/{store} and users when the screen is in front, and the four set() writes
// (enabled + scope, config, roster). Who may: the module's canManage (index.engine.jsx), and the
// shop's on/off switch and scope only for the owner (isSuper), exactly as index.jsx passes them.
import React from "react";
import { DISPLAY_SCOPES, DISPLAY_SCOPE_LABELS, isDisplayChecksStoreEnabled } from "../../config/displayChecks";
import { DAYS, useDisplayCheckSettingsEngine } from "../../pages/DisplayChecks/SettingsView.engine.jsx";
import { useDisplayChecks } from "../hosts/P02-displaychecks.jsx";
import { Button, Group, Page, Row, SkeletonRows, State, SwitchRow, Warn } from "../kit";
import { useNav, useScreen } from "../nav";
import { CurrentAppRow, DateField, NumberField, PickerRow } from "../parts";
import { writeSwitch } from "../writes";
import { NotTested, ShopContext, shopsUnder } from "./P02-displaychecks.jsx";

// BUTTONS THAT WRITE (Junid, 23 Dec 2026, 22:55): the preview runs on live data, so each save ships
// switched off, with "Not tested yet" beside it, until its same-writes job AND the review have passed.
// The one app-wide switch (../writes) decides; a job goes in PASSED as true only with a named passed test
// and review. Each handler checks again. Jobs: switch (On/Off), scope (What Goes on the Check),
// config (Check Engine Save), roster (Save Roster).
const PASSED = {
  "switch": true, // jobs: P02-displaychecks/settings: owner switches the shop off | P02-displaychecks/settings: owner switches the shop on; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "scope": true, // jobs: P02-displaychecks/settings: owner changes what goes on the check; run 51461979195; review S145A review-keys.md PASS 76b1423b
  "roster": true, // jobs: P02-displaychecks/settings: lock and save the roster | P02-displaychecks/settings: a person for Monday, roster saved; run 51461979195; review S145A review-keys.md PASS 76b1423b
};
export const mayWrite = writeSwitch(PASSED);

const TITLE = "Display Check Settings";

export function DisplayChecksSettings() {
  const E = useDisplayChecks(), scr = useScreen(), front = useNav().tab === "shop";
  if (!E) return <Page title={TITLE}><SkeletonRows n={8} photo={0} /></Page>;
  // As today: the tab is drawn only for canManage; a shop switched to where this person may not manage shows why.
  if (!E.canManage) return <Page title={TITLE} context={<ShopContext E={E} />} under={shopsUnder(E)}><State icon="gear" title="For Managers" text="Only people who manage display checks at this shop can change these settings." /></Page>;
  // Read only while this screen is in front, as the old tab read only while it was the active one.
  return <SettingsBody E={E} active={front && scr.top} />;
}

function SettingsBody({ E, active }) {
  const S = useDisplayCheckSettingsEngine({ store: E.store, wide: false, active, isSuper: E.isSuper });
  const store = E.store;
  const page = (children) => <Page title={TITLE} context={<ShopContext E={E} />} under={shopsUnder(E)}>{children}</Page>;
  if (!store) return page(<State icon="shop" title="No Store Selected" />);
  if (!S.loaded) return page(<SkeletonRows n={8} photo={0} />);

  const networkOn = isDisplayChecksStoreEnabled(store, undefined, {});
  const said = S.sw.enabled === null ? `Not set. Following the store's network setting (${networkOn ? "on" : "off"}).` : `Set by you: ${S.sw.enabled ? "on" : "off"}.`;
  const msg = (m) => (m ? (m.ok ? <span className="nx-green" role="status">{m.text}</span> : <Warn text={m.text} />) : null);
  const canSwitch = mayWrite("switch"), canScope = mayWrite("scope"), canConfig = mayWrite("config"), canRoster = mayWrite("roster");

  // The weekday choices are the shop's own people. A saved person who is no longer one of them is still shown by name, not chosen again.
  const staff = S.staff.map((x) => ({ value: x.uid, label: x.name }));
  const dayOptions = (k) => {
    const d = S.roster.days?.[k];
    return d?.uid && !staff.some((o) => o.value === d.uid) ? [...staff, { value: d.uid, label: d.name || d.uid, disabled: true }] : staff;
  };

  return page(<>
    <CurrentAppRow screen="shop.checks" may={[...(E.isSuper ? [canSwitch, canScope] : []), canConfig, canRoster]} />
    {/* The shop's switch and what goes on the check: the owner only, as today. */}
    {E.isSuper && <>
      <Group header="Display Check at This Store" footer={<span data-testid="dc-switch">{S.swMsg ? msg(S.swMsg) : said}{!canSwitch && <><br /><NotTested /></>}</span>}>
        {[[true, "On"], [false, "Off"]].map(([v, label]) => (
          <Row key={label} title={label} check={S.sw.enabled === v} aria-pressed={S.sw.enabled === v} disabled={S.savingSw || !canSwitch} data-act={`switch-${label.toLowerCase()}`}
            onClick={() => { if (!mayWrite("switch")) return; S.saveSwitch({ enabled: v, scope: S.sw.scope }); }} />
        ))}
      </Group>
      <Group header="What Goes on the Check" footer={<>Which sold items create a display check at this store.{!canScope && <><br /><NotTested /></>}</>}>
        {DISPLAY_SCOPES.map((sc) => (
          <Row key={sc} title={DISPLAY_SCOPE_LABELS[sc]} check={S.sw.scope === sc} aria-pressed={S.sw.scope === sc} disabled={S.savingSw || !canScope} data-act={`scope-${sc}`}
            onClick={() => { if (!mayWrite("scope")) return; const sw = S.sw; S.saveSwitch({ enabled: sw.enabled === null ? isDisplayChecksStoreEnabled(store, undefined, {}) : sw.enabled, scope: sc }); }} />
        ))}
      </Group>
    </>}

    <Group header="Check Engine" footer={msg(S.msg) || "The engine picks these up on its next run."}>
      <NumberField label="Wake Delay" suffix="min" value={numOrNull(S.cfg.wakeDelayMinutes)} onChange={(v) => S.setCfg((c) => ({ ...c, wakeDelayMinutes: v ?? "" }))}
        hint="How long a held check waits before it re-opens after stock reappears." data-testid="dc-wake" />
      <NumberField label="Repeat Window" suffix="min" value={numOrNull(S.cfg.repeatWindowMinutes)} onChange={(v) => S.setCfg((c) => ({ ...c, repeatWindowMinutes: v ?? "" }))}
        hint="A re-sell of the same size inside this window won't raise a second check." data-testid="dc-repeat" />
      <DateField type="time" label="Close Time" value={S.cfg.closeTime} onChange={(v) => S.setCfg((c) => ({ ...c, closeTime: v }))} hint="Store close (SAST). Outstanding checks roll over after this." />
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 16px 12px" }}>
        <Button kind="tint" data-act="save-config" busy={S.saving} disabled={!canConfig} onClick={() => { if (!mayWrite("config")) return; S.saveConfig(); }}>Save</Button>
        {!canConfig && <NotTested />}
      </div>
    </Group>

    <Group header="Weekly Roster" footer={msg(S.rosterMsg) || "Whoever is set for a weekday gets that day's checks. Lock freezes the week."}>
      <SwitchRow title="Locked" sub={S.roster.locked ? "Locked. The week is frozen" : "Draft"} on={S.roster.locked} onChange={(v) => S.setRoster((r) => ({ ...r, locked: v }))} />
      {S.staffError ? <Row title={<Warn text="Couldn't load the staff list. Open Settings again to retry." />} />
        : S.staff.length === 0 ? <Row title={<Warn text={`No staff are scoped to this store (destShop = ${store}) yet, so there's no one to assign. Set their store in User Management first.`} />} />
          : DAYS.map(([k, label]) => (
            <PickerRow key={k} label={label} title={`Who Checks on ${label}`} value={S.roster.days?.[k]?.uid || null} empty="—" options={dayOptions(k)}
              disabled={S.roster.locked} onChange={(uid) => S.setDay(k, uid)} />
          ))}
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 16px 12px" }}>
        <Button kind="tint" data-act="save-roster" busy={S.savingRoster} disabled={S.staff.length === 0 || !canRoster} onClick={() => { if (!mayWrite("roster")) return; S.saveRoster(); }}>Save Roster</Button>
        {!canRoster && <NotTested />}
      </div>
    </Group>
  </>);
}

/** The field shows a number; today's box held text, and the engine's save reads either the same way (Number(x) || 0). */
const numOrNull = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
