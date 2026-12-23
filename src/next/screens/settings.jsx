// ─── SETTINGS, THE IPHONE WAY (S145-REDESIGN) ────────────────────────────────
// One settings screen per area; every row reads and writes the value that exists
// today. A value the engine does not keep has no row here.
import React from "react";
import { labelFor } from "../../components/stock/locations";
import { mirrorStatus, useMirrorState } from "../../offline/MirrorDot.jsx";
import { downloadLine } from "../../offline/MirrorDownloadGate";
import { notificationSetting } from "../../push/NotificationSettingsRow.jsx";
import { useRoot, useShop } from "../engine";
import { Group, NavRow, Page, Row, SkeletonRows, SwitchRow, Warn } from "../kit";
import { useNav } from "../nav";
import { OldAppRow, PrintersGroup, maySetChecks } from "./lead-settings";
import { initials, personName } from "./shared";
import { isWide } from "./shop-wide";

/** New Order Alerts: the same switch, words and taps as the row at the bottom of today's home. */
export function AlertsGroup() {
  const app = useRoot(); const x = app && notificationSetting(app.push, app.mute);
  if (!x) return null;
  return (
    <Group header="Alerts" footer={x.trouble || x.error ? <Warn text={x.sub} /> : x.sub}>
      <SwitchRow icon="bell" title="New Order Alerts" on={x.on} disabled={x.busy} onChange={x.onToggle} />
      {x.showSilenceLink && <Row button title="Silence Alerts on All My Devices" disabled={x.busy} onClick={() => { if (!x.busy) x.setMuted(true); }} />}
    </Group>
  );
}
const WORDS = { ok: "Up to Date", behind: "Catching Up", offline: "Not Connected" };
export function OfflineGroup() {
  const s = useMirrorState(); if (!s) return null;
  const rows = s.legs.reduce((n, l) => n + (l.rows ?? 0), 0), late = s.legs.filter((l) => !l.ok);
  return (
    <Group header="Offline Copy" footer={s.download?.downloading ? downloadLine(s.download) : "This device keeps a copy, so the app opens at once and still shows the shop when the connection drops."}>
      <Row icon="copy" title="This Device's Copy" value={s.download?.downloading ? "Setting Up" : WORDS[mirrorStatus(s)]} />
      <Row title="Records Held" value={rows.toLocaleString("en-ZA")} />
      {s.photos !== null && <Row title="Pictures Held" value={s.photos.toLocaleString("en-ZA")} />}
      {s.pending > 0 && <Row title="Still Going Up" value={String(s.pending)} />}
      {late.map((l) => <Row key={l.name} title={l.name} value={l.reason ?? "behind"} />)}
    </Group>
  );
}

export function ShopSettings() {
  const S = useShop(), app = useRoot();
  if (!S) return <Page title="Shop Settings"><SkeletonRows n={3} photo={29} /></Page>;
  return (
    <Page title="Shop Settings">
      <Group header="Shop" footer="Orders placed on this device are for this shop, and ship to it.">
        {S.singleShop ? <Row icon="shop" title="Shop on This Device" value={labelFor(S.effectiveShop, S.shopRegistry)} /> : <NavRow to="shop.pick" icon="shop" title="Shop on This Device" value={labelFor(S.effectiveShop, S.shopRegistry)} />}
      </Group>
      {S.isDesktop && !isWide(S) && <Group header="This Computer" footer="Until then a computer shows the same screen as a phone."><Row icon="screen" title="Wide Screen" value="Not tested yet" /></Group>}
      <AlertsGroup />
      <OfflineGroup />
      {app?.access.canOpen("shop.checks") && <Group header="Display Checks" inset={58}><NavRow to="shop.checks" icon="check" title="Display Checks" />{maySetChecks(app) && <NavRow to="shop.checks.settings" icon="gear" title="Display Check Settings" />}</Group>}
    </Page>
  );
}
export function ShopPick() {
  const S = useShop(), nav = useNav();
  if (!S) return <Page title="Shop"><SkeletonRows n={3} photo={29} /></Page>;
  return (
    <Page title="Shop">
      <Group footer="Changing shop empties the cart. You are asked first.">
        {S.availableShops.map((s) => <Row key={s.id} title={labelFor(s.id, S.shopRegistry)} check={s.id === S.effectiveShop} onClick={() => { nav.pop(); S.requestShopSwitch(s.id); }} />)}
      </Group>
    </Page>
  );
}

export function YouDevice() {
  return <Page title="This Device"><AlertsGroup /><PrintersGroup /><OfflineGroup /><Group header="Current App" footer="The app staff use today. Same sign-in, same data."><OldAppRow icon="open" title="Open the Current App" /></Group></Page>;
}
export function YouAccount() {
  const app = useRoot(); if (!app) return null; const p = app.permRecord || {};
  return (
    <Page title="Account">
      <Group>
        <div className="nx-row" style={{ minHeight: 88 }}><span className="nx-avatar" style={{ width: 56, height: 56, fontSize: 20 }}>{initials(personName(app))}</span><span className="nx-row__t"><span className="nx-t-t3 nx-clip">{personName(app)}</span>{p.username && <span className="nx-t-sub nx-l2">{p.username}</span>}</span></div>
      </Group>
      <Group header="Works At">
        {p.destShop && <Row title="Shop" value={labelFor(p.destShop)} />}
        {app.stockRole && <Row title="Stock Role" value={String(app.stockRole)} />}
        <Row title="Areas You Can Open" value={app.areas.map((a) => a.label).join(", ")} />
      </Group>
      <Group><SignOutRow /></Group>
    </Page>
  );
}
/** The same clean-up as today's row: signing out also drops the #admin address. */
export function SignOutRow() {
  const app = useRoot();
  return <Row red title="Sign Out" onClick={async () => { await app.doSignOut(); if (window.location.hash === "#admin") window.location.hash = ""; }} />;
}
