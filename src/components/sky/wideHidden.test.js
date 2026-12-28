// EVERYTHING THE "ONE BACK" RULE HIDES ON A WIDE SCREEN, BY NAME (styles/tabs/b2.css: .b2-dup and .one-back under the app header).
// It may hide a second way back and the screen's own name, which the header shows, and nothing else (Junid, 26 Dec 2026: "nothing
// should change"). A new mark anywhere, or other words inside a marked box, fails here until somebody has looked at it.
import { it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";

const traverse = traverseModule.default || traverseModule, root = new URL("../../", import.meta.url);
const files = readdirSync(root, { recursive: true }).filter((f) => /\.jsx$/.test(f) && !/\.test\.jsx$/.test(f)).sort();
const css = readFileSync(new URL("styles/tabs/b2.css", root), "utf8");
const attr = (el, n) => el.openingElement.attributes.find((a) => a.name?.name === n);
const value = (a) => (a?.value?.type === "StringLiteral" ? a.value.value : "");

function marked() {
  const out = [];
  for (const f of files) {
    const code = readFileSync(new URL(f, root), "utf8"); if (!/b2-dup|one-back/.test(code)) continue;
    traverse(parse(code, { sourceType: "module", plugins: ["jsx"] }), { JSXElement(path) {
      const cls = attr(path.node, "className"); if (!cls || !/(^|[\s"'`])(b2-dup|one-back)\b/.test(code.slice(cls.start, cls.end))) return;
      if (value(attr(path.node, "aria-hidden")) === "true") return;                               // left alone by the rule: an icon
      const words = [], add = (t) => { const w = t.replace(/\s+/g, " ").trim(); if (w) words.push(w); };
      add(value(attr(path.node, "aria-label")));
      path.traverse({
        JSXText(p) { add(p.node.value); },
        JSXExpressionContainer(p) { if (p.parent.type === "JSXElement" && !/^JSX|Logical|Conditional|Comment|Empty/.test(p.node.expression.type)) add(`{${code.slice(p.node.expression.start, p.node.expression.end)}}`); },
        ConditionalExpression(p) { for (const n of [p.node.consequent, p.node.alternate]) if (n.type === "StringLiteral" && p.parentPath.parent.type === "JSXElement") add(n.value); },
        JSXAttribute(p) { if (p.node.name.name === "aria-label" && p.parentPath.parentPath !== path) add(value(p.node)); },
      });
      out.push(`${f}: ${words.join(" / ") || "(no words)"}`);
    } });
  }
  return out;
}

it("the wide rule leaves the icon in Engine policy and the line in Displays alone", () => {
  const rule = css.split("\n").find((l) => l.includes(".one-back)") && l.includes("display: none"));
  expect(rule).toContain(':is(.b2-dup:not([aria-hidden="true"], .dr-head > div), .one-back)');
  expect(css).toMatch(/@media \(min-width: 700px\) \{ [^\n]*\.dr-head > \.b2-dup > h1 \{ display: none !important; \} \}/);
});
it("it hides only these second Backs and names", () => { expect(marked()).toMatchInlineSnapshot(`
  [
    "App.jsx: Cancel",
    "components/TvAdSettingsCard.jsx: TV Ad / Close",
    "components/UserManagement.jsx: Back to home",
    "components/UserManagement.jsx: Staff / {title}",
    "components/admin/CostWatchCard.jsx: Back",
    "components/admin/CostWatchCard.jsx: Cost Watch",
    "components/admin/CostWatchCard.jsx: Back",
    "components/admin/MirrorFleetCard.jsx: Back",
    "components/admin/MirrorFleetCard.jsx: Mirror Fleet",
    "components/admin/MirrorFleetCard.jsx: Back",
    "components/admin/NetworkSettingsCard.jsx: Back",
    "components/admin/NetworkSettingsCard.jsx: Network",
    "components/admin/NetworkSettingsCard.jsx: Done",
    "components/admin/OnlineOrdersSettingsCard.jsx: Back",
    "components/admin/OnlineOrdersSettingsCard.jsx: Online orders",
    "components/admin/OnlineOrdersSettingsCard.jsx: Done",
    "components/admin/ShippingCard.jsx: Back",
    "components/admin/ShippingCard.jsx: Shipping",
    "components/admin/ShippingCard.jsx: Back",
    "components/admin/StyleCodeBypass.jsx: ← Back to the style code",
    "components/admin/StyleCodeGate.jsx: ← Back",
    "components/bfCandidates/BfCandidatesScreen.jsx: Back",
    "components/bfCandidates/BfCandidatesScreen.jsx: New Arrivals Candidates",
    "components/bfCandidates/BfSaleStoreList.jsx: Back",
    "components/bfCandidates/BfSaleStoreList.jsx: New Arrivals sale: re-tag list",
    "components/blackFriday/BlackFridayScreen.jsx: Back to Approved / ← Approved",
    "components/blackFriday/BlackFridayScreen.jsx: Back / ←",
    "components/blackFriday/BlackFridayScreen.jsx: New Arrivals",
    "components/cardrecon/CardReconScreen.jsx: ← Home",
    "components/cardrecon/CardReconScreen.jsx: Card machines",
    "components/cardrecon/CardSlipScreen.jsx: ← Home",
    "components/cardrecon/CardSlipScreen.jsx: Card slip",
    "components/concrete/ConcreteProductsCard.jsx: ← Home",
    "components/concrete/ConcreteProductsCard.jsx: Concrete products",
    "components/houseStyles/HouseStylesPage.jsx: Back / ← / House Styles",
    "components/newArrivals/NewArrivalsScreen.jsx: Back / ←",
    "components/newArrivals/NewArrivalsScreen.jsx: New Arrivals",
    "components/photoReplacement/PhotoReplacementScreen.jsx: Back",
    "components/photoReplacement/PhotoReplacementScreen.jsx: 📷 Photo Replacement",
    "components/shopify/ShopifyProductPage.jsx: ← Publishing",
    "components/shopify/ShopifyPublishView.jsx: ← Publishing",
    "components/stock/AttentionView.jsx: ← Back",
    "components/stock/AttentionView.jsx: Attention",
    "components/stock/BarcodeCatalog.jsx: ← Home",
    "components/stock/DisplayRegistrationView.jsx: Display Registration / What is standing on the wall, and what is not.",
    "components/stock/DisplayRegistrationView.jsx: Exit",
    "components/stock/DuplicatesHome.jsx: Back",
    "components/stock/EnginePolicyCard.jsx: Back",
    "components/stock/EnginePolicyCard.jsx: Back",
    "components/stock/EnginePolicyCard.jsx: Engine Policy",
    "components/stock/EnginePolicyCard.jsx: Back",
    "components/stock/HealthView.jsx: ← Dashboard / ← Exit / Inventory Health",
    "components/stock/HubCleanup.jsx: Hubs / Back",
    "components/stock/HubSneakerCount.jsx: Back",
    "components/stock/MarketingView.jsx: ← Back",
    "components/stock/MarketingView.jsx: Marketing",
    "components/stock/MissingProductsScreen.jsx: ← Back",
    "components/stock/MissingProductsScreen.jsx: History",
    "components/stock/NetworkTotals.jsx: ← Exit / Total Stock",
    "components/stock/PriceLabels.jsx: ← Home",
    "components/stock/StockAuditView.jsx: Stock Audit / Done",
    "components/stock/StockHoldRelease.jsx: ← Back",
    "components/stock/StockHoldRelease.jsx: Shipment Release",
    "components/stockLocator/StockLocator.jsx: Back",
    "device/DeviceCodesCard.jsx: Device codes",
    "device/DeviceCodesCard.jsx: Back",
    "pages/DisplayChecks/index.jsx: ‹ Back",
    "push/PushAssignmentsCard.jsx: Back",
    "push/PushAssignmentsCard.jsx: ‹ Back",
    "push/PushAssignmentsCard.jsx: Order alerts",
    "screens/AdminView.jsx: ← Exit",
    "screens/AdminView.jsx: All products",
    "screens/AdminView.jsx: Products",
    "screens/AiStudioView.jsx: ⇄ Switch View",
    "screens/AiStudioView.jsx: {RoleIcons.ai_studio} / AI Studio",
    "screens/BroadcastGroupsView.jsx: Exit",
    "screens/BroadcastGroupsView.jsx: Group Broadcast",
    "screens/CustomerView.jsx: ← Exit",
    "screens/CustomerView.jsx: ← Back",
    "screens/CustomerView.jsx: Order Tracking",
    "screens/CustomersView.jsx: ← Exit",
    "screens/InsightsView.jsx: ← Exit",
    "screens/ReturnsView.jsx: ← Exit",
    "screens/SourceView.jsx: Exit",
    "screens/WarehouseView.jsx: ← Exit",
  ]
`); });
