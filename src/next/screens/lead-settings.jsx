// ─── ORDERS, STOCK AND PRODUCT SETTINGS (S145-REDESIGN) ──────────────────────
// Lists that lead to a screen, or show a value this device keeps today. Nothing
// here is a new setting. The screens behind the rows come from packages; until a
// package is in, its row opens the same thing in today's app, or is not shown.
import React from "react";
import { canManageDisplayChecks } from "../../config/displayChecks";
import { warehouseHubGroups } from "../../utils/sectionRouting";
import { useMySections } from "../../utils/useMySections";
import { useRoot, useShop } from "../engine";
import { Group, NavRow, Page, Row } from "../kit";
import { SCREENS, openOldApp } from "../registry";
import { AlertsGroup } from "./settings";

/** What a row does for this person: { open: true } its screen, { old: key } that place in today's app, or null: no row.
 *  who: { card, key } the card this person must have today, and where it is in today's app;
 *       owner: only the owner, whichever app it opens; also: { card, key } people who have it today without the new screen's card. */
export function rowDoes(app, key, { card, key: old, owner, also } = {}) {
  if (!app || (owner && app.isSuperAdmin !== true)) return null;
  if (SCREENS[key] && app.access.canOpen(key)) return { open: true };
  if (!SCREENS[key] && card && app.access.cards.has(card)) return { old };
  return also && app.access.cards.has(also.card) ? { old: also.key } : null;
}
/** Going to today's app loads another page, and the cart is only in this one: so not while there is something in it. */
export function OldAppRow({ to = "", ...p }) {
  const S = useShop(), held = !!S && (S.cart?.length > 0 || S.submitting === true);
  return <Row {...p} sub={held ? "Place the order or empty the cart first." : p.sub} chevron disabled={held} onClick={() => { if (!held) openOldApp(to); }} />;
}
/** rows: [key, icon, title, who] */
export function SettingsRows({ header, footer, rows }) {
  const app = useRoot();
  const list = rows.map(([key, icon, title, who]) => ({ key, icon, title, does: rowDoes(app, key, who) })).filter((r) => r.does);
  if (!list.length) return null;
  return (
    <Group header={header} footer={footer} inset={58}>
      {list.map((r) => (r.does.open ? <NavRow key={r.key} to={r.key} icon={r.icon} title={r.title} />
        : <OldAppRow key={r.key} icon={r.icon} title={r.title} value="Current App" data-old={r.key} to={r.does.old} />))}
    </Group>
  );
}
// Today the label printer is chosen where labels are printed: on Barcodes (BarcodeCatalog, BarcodePrint) and on Price Labels
// (PriceLabels, LabelPrintView). All save the one choice of this device. The new Printers screen has the Barcodes card, so
// someone with only Price Labels goes to that screen in today's app.
export const PRINTERS = ["stock.settings.printers", "printer", "Printers", { card: "barcodes", key: "stock.barcodes", also: { card: "price_labels", key: "stock.labels" } }];
export const PrintersGroup = () => <SettingsRows header="Labels" rows={[PRINTERS]} />;

/** Which hub this device works as: the value the hub picker saves today. */
function HubGroup() {
  const app = useRoot(); const { canSee, registry } = useMySections();
  if (!app?.access.canOpen("orders.queue")) return null;
  const hubs = warehouseHubGroups(registry, canSee).flatMap((g) => g.items);
  return (
    <Group header="Hub on This Device" footer="The hub this device opened last. Order alerts open its queue.">
      {hubs.map((h) => <Row key={h.id} title={h.label} check={h.id === app.hub} aria-pressed={h.id === app.hub} data-hub={h.id} onClick={() => { if (h.id !== app.hub) app.pickHub(h.id); }} />)}
    </Group>
  );
}
export const OrdersSettings = () => <Page title="Orders Settings"><HubGroup /><AlertsGroup /><PrintersGroup /></Page>;

export const StockSettings = () => (
  <Page title="Stock Settings">
    <SettingsRows header="Refills" rows={[
      ["stock.settings.engine", "sliders", "Engine Policy", { card: "engine_policy", key: "stock.settings" }],
      ["stock.settings.seating", "pin", "Seating and Arming"],   // today two tabs inside Engine Policy: the row above leads there
    ]} />
    <PrintersGroup />
  </Page>
);

// AI Studio's Style Kit and Spend are the owner's alone today (App.jsx AI_TOOLS: only Photo Studio has photoPerm). The
// ai_studio card is wider than that: people who may only make photos have it too.
const OWNER_AI = { card: "ai_studio", key: "products.photos", owner: true };
export const ProductsSettings = () => (
  <Page title="Product Settings">
    <SettingsRows header="Catalogue" rows={[["products.settings.taxonomy", "grid", "Categories and Sizes", { card: "admin", key: "products.settings" }]]} />
    <SettingsRows header="Photos" rows={[
      ["products.settings.styles", "photos", "House Styles"],
      ["products.settings.stylekit", "sparkle", "Style Kit", OWNER_AI],
      ["products.settings.spend", "coins", "AI Spend", OWNER_AI],
    ]} />
  </Page>
);

/** The same question as today's Settings tab of Display Checks: who manages the checks of the shop in front. */
export function maySetChecks(app) {
  if (!rowDoes(app, "shop.checks.settings")?.open) return false;
  const p = app.permRecord || {};
  return canManageDisplayChecks({ email: app.authUser?.email, permissions: p.permissions, destShop: p.destShop }, app.activeShopForMe || p.destShop || null);
}
