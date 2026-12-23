// Who sees which settings row, and that a screen whose package is not in yet does no harm.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ app: null, shop: null, push: null, old: null }));
vi.mock("../engine", () => ({ useRoot: () => h.app, useShop: () => h.shop }));
vi.mock("../nav", () => ({ useNav: () => ({ push: h.push, pop: () => {}, stacks: {}, tab: "you", scrollers: new Map() }), useScreen: () => ({ id: "1", active: true, top: true }) }));
vi.mock("../kit", async (real) => ({ ...(await real()), Page: ({ title, children }) => <main title={title}>{children}</main> }));
vi.mock("../registry", async (real) => ({ ...(await real()), openOldApp: (...a) => h.old(...a) }));
vi.mock("./shared", () => ({ initials: () => "T", personName: () => "Test" }));
vi.mock("../../push/NotificationSettingsRow.jsx", () => ({ notificationSetting: () => null }));
vi.mock("../../offline/MirrorDot.jsx", () => ({ mirrorStatus: () => "ok", useMirrorState: () => null }));
vi.mock("../../offline/MirrorDownloadGate", () => ({ downloadLine: () => "" }));
vi.mock("../../utils/useMySections", () => ({ useMySections: () => ({ canSee: (id) => id !== "hubz", registry: {} }) }));
vi.mock("../../utils/sectionRouting", () => ({ warehouseHubGroups: (_, canSee) => [{ section: 1, name: "One", items: [{ id: "hub1", label: "Hub 1" }, { id: "hub2", label: "Hub 2" }, { id: "hubz", label: "Hub Z" }].filter((x) => canSee(x.id)) }] }));
vi.mock("../../components/stock/locations", () => ({ labelFor: (x) => x }));

import { SCREENS } from "../registry";
import { OrdersSettings, ProductsSettings, StockSettings, maySetChecks, rowDoes } from "./lead-settings";
import { ShopSettings, YouDevice } from "./settings";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const person = (cards, over = {}) => { const set = new Set(cards); return { access: { cards: set, canOpen: (k) => !!SCREENS[k] && (!SCREENS[k].card || set.has(SCREENS[k].card)) }, hub: "hub1", pickHub: vi.fn(), permRecord: {}, ...over }; };
let r; const added = [];
const later = (key, card) => { if (!SCREENS[key]) { SCREENS[key] = { title: key, job: "", card }; added.push(key); } };
const draw = (C) => { act(() => { r = create(<C />); }); return r.root; };
const rows = (root) => root.findAllByType("button").map((b) => `${b.props["data-to"] ? "open" : b.props["data-old"] ? "old" : "row"}:${b.props["data-to"] || b.props["data-old"] || b.props["data-hub"] || "other"}`);
// Forget the packages that are in this checkout, so both states are tested whatever has been joined.
const KEYS = ["stock.settings.engine", "stock.settings.seating", "stock.settings.printers", "products.settings.taxonomy", "products.settings.stylekit", "products.settings.spend", "shop.checks.settings"];
const kept = {};
beforeEach(() => { h.push = vi.fn(); h.old = vi.fn(); h.shop = { singleShop: true, effectiveShop: "pe" }; for (const k of KEYS) { kept[k] = SCREENS[k]; delete SCREENS[k]; } });
afterEach(() => { act(() => r?.unmount()); r = null; added.splice(0).forEach((k) => delete SCREENS[k]); for (const k of KEYS) if (kept[k]) SCREENS[k] = kept[k]; });

describe("before the packages are in", () => {
  it("stock: the rows open today's app, each for the people with that card", () => {
    h.app = person(["engine_policy"]); expect(rows(draw(StockSettings))).toEqual(["old:stock.settings.engine"]);
    act(() => r.unmount()); h.app = person(["engine_policy", "barcodes"]);
    const root = draw(StockSettings); expect(rows(root)).toEqual(["old:stock.settings.engine", "old:stock.settings.printers"]);
    act(() => root.findAllByType("button").forEach((b) => b.props.onClick())); expect(h.old.mock.calls).toEqual([["stock.settings"], ["stock.barcodes"]]); expect(h.push).not.toHaveBeenCalled();
  });
  it("products: AI rows only with the AI Studio card, House Styles only with its own", () => {
    h.app = person(["admin"]); expect(rows(draw(ProductsSettings))).toEqual(["old:products.settings.taxonomy"]);
    act(() => r.unmount()); h.app = person(["admin", "ai_studio", "black_friday"]);
    expect(rows(draw(ProductsSettings))).toEqual(["old:products.settings.taxonomy", "open:products.settings.styles", "old:products.settings.stylekit", "old:products.settings.spend"]);
  });
  it("a person with none of the cards, or not known yet, sees no rows", () => {
    for (const app of [person([]), null]) for (const C of [StockSettings, ProductsSettings, OrdersSettings]) { h.app = app; expect(rows(draw(C))).toEqual([]); act(() => r.unmount()); }
    expect(rowDoes(null, "no.such.key", { card: "admin", key: "x" })).toBe(null);
  });
});

describe("when the packages are in", () => {
  it("the same rows open the new screens, and Seating and Arming appears", () => {
    later("stock.settings.engine", "engine_policy"); later("stock.settings.seating", "engine_policy"); later("stock.settings.printers", "barcodes");
    h.app = person(["engine_policy", "barcodes"]); const root = draw(StockSettings);
    expect(rows(root)).toEqual(["open:stock.settings.engine", "open:stock.settings.seating", "open:stock.settings.printers"]);
    act(() => root.findAllByType("button")[1].props.onClick()); expect(h.push).toHaveBeenCalledWith("stock.settings.seating", undefined); expect(h.old).not.toHaveBeenCalled();
  });
  it("a registered screen this person may not open is not offered in today's app either", () => { later("stock.settings.printers", "barcodes"); h.app = person(["engine_policy"]); expect(rows(draw(StockSettings))).toEqual(["old:stock.settings.engine"]); });
});

describe("Orders Settings", () => {
  it("shows the hubs this person may see, ticks this device's, and saves only a change", () => {
    h.app = person(["warehouse"]); const root = draw(OrdersSettings), b = root.findAllByType("button");
    expect(rows(root)).toEqual(["row:hub1", "row:hub2"]); expect(b.map((x) => x.props["aria-pressed"])).toEqual([true, false]);
    act(() => b[0].props.onClick()); expect(h.app.pickHub).not.toHaveBeenCalled(); act(() => b[1].props.onClick()); expect(h.app.pickHub).toHaveBeenCalledWith("hub2");
  });
  it("no hubs for someone without the warehouse card", () => { h.app = person(["customer"]); expect(rows(draw(OrdersSettings))).toEqual([]); });
});

describe("Printers in This Device", () => {
  it("only with the barcodes card", () => {
    later("stock.settings.printers", "barcodes");
    h.app = person(["barcodes"]); expect(rows(draw(YouDevice))).toContain("open:stock.settings.printers");
    act(() => r.unmount()); h.app = person(["assistant"]); expect(rows(draw(YouDevice))).not.toContain("open:stock.settings.printers");
  });
});

describe("Display Check Settings in Shop Settings", () => {
  const manager = (over) => person(["assistant", "display_checks"], { authUser: { email: "test@example.com" }, permRecord: { permissions: ["display_manager"], destShop: "marathon-pe" }, activeShopForMe: "marathon-pe", ...over });
  const has = () => { const got = rows(draw(ShopSettings)).includes("open:shop.checks.settings"); act(() => r.unmount()); return got; };
  it("not there before its package is", () => { h.app = manager(); expect(has()).toBe(false); });
  it("there for who manages this shop's checks, and for nobody else", () => {
    later("shop.checks.settings", "display_checks");
    h.app = manager(); expect(maySetChecks(h.app)).toBe(true); expect(has()).toBe(true);
    h.app = manager({ activeShopForMe: "trophy" }); expect(has()).toBe(false);
    h.app = manager({ permRecord: { permissions: [], destShop: "marathon-pe" } }); expect(has()).toBe(false);
  });
});
