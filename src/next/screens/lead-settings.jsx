// ─── ORDERS, STOCK AND PRODUCT SETTINGS (S145-REDESIGN) ──────────────────────
// Lists that lead to a screen, or show a value this device keeps today. Nothing
// here is a new setting. The screens behind the rows come from packages; until a
// package is in, its row opens the same thing in today's app, or is not shown.
import React from "react";
import { canManageDisplayChecks } from "../../config/displayChecks";
import { warehouseHubGroups } from "../../utils/sectionRouting";
import { useMySections } from "../../utils/useMySections";
import { useRoot } from "../engine";
import { Group, NavRow, Page, Row } from "../kit";
import { SCREENS, openOldApp } from "../registry";
import { AlertsGroup } from "./settings";

/** What a row does for this person: "open" its screen, open today's app ("old"), or null: no row.
 *  today: { card, key } the card this person must have today, and the screen whose place in today's app it is. */
export function rowDoes(app, key, today) {
  if (SCREENS[key]) return app?.access.canOpen(key) ? "open" : null;
  return today && app?.access.cards.has(today.card) ? "old" : null;
}
/** rows: [key, icon, title, today] */
export function SettingsRows({ header, footer, rows }) {
  const app = useRoot();
  const list = rows.map(([key, icon, title, today]) => ({ key, icon, title, today, does: rowDoes(app, key, today) })).filter((r) => r.does);
  if (!list.length) return null;
  return (
    <Group header={header} footer={footer} inset={58}>
      {list.map((r) => (r.does === "open" ? <NavRow key={r.key} to={r.key} icon={r.icon} title={r.title} />
        : <Row key={r.key} icon={r.icon} title={r.title} value="Current App" chevron data-old={r.key} onClick={() => openOldApp(r.today.key)} />))}
    </Group>
  );
}
// Today the label printer is chosen on the Barcodes screen, by the people who have that card.
export const PRINTERS = ["stock.settings.printers", "printer", "Printers", { card: "barcodes", key: "stock.barcodes" }];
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

export const ProductsSettings = () => (
  <Page title="Product Settings">
    <SettingsRows header="Catalogue" rows={[["products.settings.taxonomy", "grid", "Categories and Sizes", { card: "admin", key: "products.settings" }]]} />
    <SettingsRows header="Photos" rows={[
      ["products.settings.styles", "photos", "House Styles"],
      ["products.settings.stylekit", "sparkle", "Style Kit", { card: "ai_studio", key: "products.photos" }],
      ["products.settings.spend", "coins", "AI Spend", { card: "ai_studio", key: "products.photos" }],
    ]} />
  </Page>
);

/** The same question as today's Settings tab of Display Checks: who manages the checks of the shop in front. */
export function maySetChecks(app) {
  if (rowDoes(app, "shop.checks.settings") !== "open") return false;
  const p = app.permRecord || {};
  return canManageDisplayChecks({ email: app.authUser?.email, permissions: p.permissions, destShop: p.destShop }, app.activeShopForMe || p.destShop || null);
}
