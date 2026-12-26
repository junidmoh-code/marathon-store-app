import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { hashScreenOf, preloadListFor, dailyOf } from "./openingScreen.js";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("the key of the open screen", () => {
  it("an item opened INSIDE a screen never changes it (the screen must not be taken away)", () => {
    for (const h of ["", "#", "#product/p1", "#shopify/p1", "#anything"]) expect(hashScreenOf(h)).toBe("");
    expect(hashScreenOf("#admin/users/u1")).toBe(hashScreenOf("#admin/users"));
    expect(hashScreenOf("#house-styles/concrete")).toBe("#house-styles");
    expect(hashScreenOf("#bf-sale-list/trophy")).toBe("#bf-sale-list");
    expect(hashScreenOf("#black-friday/")).toBe(hashScreenOf("#new-arrivals"));
  });
  it("#admin is a screen only while it shows the sign-in", () => {
    expect(hashScreenOf("#admin", { signIn: true })).toBe("#admin");
    expect(hashScreenOf("#admin")).toBe("");
  });
  it("knows every hash screen App.jsx routes", () => {
    const app = appSource();
    const routed = [...app.matchAll(/const want[A-Z]\w* = [^;]*?hash === "(#[^"]+)"/g)].map((x) => x[1]).filter((h) => h !== "#admin");
    expect(routed.length).toBeGreaterThan(12);
    for (const h of routed) expect([h, hashScreenOf(h) !== ""]).toEqual([h, true]);
  });
});

describe("the screens fetched ahead", () => {
  it("a shop assistant gets no admin screen", () => {
    const l = preloadListFor({ hasPermission: (p) => p === "store_assistant" });
    expect(l[0]).toBe("AssistantView");
    for (const n of ["AdminView", "StockView", "BlackFridayScreen", "EnginePolicyCard", "AiStudioView", "InsightsView"]) expect(l).not.toContain(n);
  });
  it("a hidden card's screen is left out", () => {
    const all = { isSuperAdmin: true, canAccessStock: true };
    expect(preloadListFor(all)).toContain("AttentionView");
    expect(preloadListFor({ ...all, hidden: (k) => k === "attention" })).not.toContain("AttentionView");
  });
  // THE LIST CANNOT FALL BEHIND. A screen made lazy and forgotten here is fetched only when it is opened, and on a weak line
  // it does not open. So: every lazyScreen in App.jsx, with the gate its own route has, must be on the list of the person
  // that gate lets in. A gate this test does not know fails it: add the gate here and its flag to preloadListFor.
  it("every lazy screen App.jsx can open is on the list of whoever its route lets in, and of nobody it refuses", () => {
    const app = read(["../../App", "jsx"].join(".")), base = existsSync(new URL("../../screens/base.jsx", import.meta.url)) ? read("../../screens/base.jsx") : "";
    const perm = (p) => ({ hasPermission: (x) => x === p }), stock = { canAccessStock: true }, owner = { isSuperAdmin: true }, stockAdmin = { stockAdmin: true };
    const GATES = {
      "": [{}], authUser: [{}], stockAuditRouteOpen: [{}], isSuperAdmin: [owner], canAccessStock: [stock], displayRegRouteOpen: [stock],
      "(isSuperAdmin || deviceIdentity?.canManageCodes === true)": [owner, { deviceCodes: true }], "canVerifyBrand(authUser, permRecord)": [{ brandCheck: true }],
      displayChecksRouteOpen: [{ displayChecks: true }], hubCountRouteOpen: [{ hubCount: true }], stockHoldRouteOpen: [{ stockHold: true }],
      shopifyRouteOpen: [owner, stockAdmin, perm("shopify_publish")], socialRouteOpen: [owner, stockAdmin], tvAdRouteOpen: [owner, stockAdmin],
      aiStudioRouteOpen: [owner, perm("photo_generation")], "hasSlipScope(permRecord)": [{ cardSlip: true }],
      "enginePolicyVisibleForViewer({ email: authUser?.email, permFlags: permRecord?.permFlags })": [{ enginePolicy: true }],
    };
    const PERMS = Object.fromEntries([...(app + base).matchAll(/\[ROLES\.(\w+)\]:\s+"(\w+)"/g)].map((x) => [x[1], x[2]]));
    const names = [...app.matchAll(/^const (\w+) = lazyScreen\(/gm)].map((x) => x[1]), from = app.indexOf("let view = null;"), to = app.indexOf("const showClockWarning", from), routes = app.slice(from, to);
    expect(from > 0 && to > from).toBe(true);
    expect(names.length).toBeGreaterThan(40);
    const never = [];
    for (const name of names) {
      const at = [...routes.matchAll(new RegExp(`<${name}(?:Route)?[\\s/>]`, "g"))].map((x) => x.index);
      if (!at.length) { never.push(name); continue; }
      for (const i of at) {
        const text = routes.slice(routes.lastIndexOf("view = ", i) + 7, i).replace(/\/\/[^\n]*/g, "").trim(), guarded = /^guard\(ROLES\.(\w+),$/.exec(text);
        const who = guarded ? [owner, perm(PERMS[guarded[1]])] : GATES[text.replace(/\s*\?$/, "")];
        expect([name, "a gate this test knows", who ? true : text]).toEqual([name, "a gate this test knows", true]);
        for (const p of who) expect([name, JSON.stringify(p), preloadListFor(p).includes(name)]).toEqual([name, JSON.stringify(p), true]);
        const open = who.some((p) => !Object.keys(p).length);
        expect([name, "someone with no rights", preloadListFor({}).includes(name)]).toEqual([name, "someone with no rights", open]);
      }
    }
    expect(never).toEqual([]);   // a lazy line in App.jsx that no route draws is either a mistake or belongs in the file that draws it
    // and nothing on the list that App.jsx does not have (a renamed screen would be skipped in silence)
    const all = preloadListFor({ ...owner, ...stock, displayChecks: true, hubCount: true, enginePolicy: true, cardSlip: true, brandCheck: true, stockHold: true });
    expect(all.filter((n) => !names.includes(n))).toEqual([]);
    expect(new Set(all).size).toBe(all.length);
    for (const flag of ["brandCheck", "stockHold", "deviceCodes", "cardSlip", "enginePolicy", "hubCount", "displayChecks"]) expect(app).toMatch(new RegExp(`preloadListFor\\(\\{[\\s\\S]{0,900}?\\b${flag}: `));
  });
  it("daily: each role's work, most used first; admin and rare screens wait for quiet moments", () => {
    const perm = (...ps) => ({ hasPermission: (x) => ps.includes(x) }), of = (p) => dailyOf(preloadListFor(p));
    expect(of(perm("store_assistant"))).toEqual(["AssistantView", "BarcodeCatalog", "StockAuditView", "PriceLabels"]);
    expect(of({ ...perm("warehouse", "source"), canAccessStock: true, displayChecks: true, hubCount: true, stockHold: true })).toEqual(["WarehouseView", "SourceView", "DisplayChecks",
      "StockView", "BarcodeCatalog", "StockLocator", "HealthView", "MissingProductsScreen", "StockAuditView", "DisplayRegistrationView", "PriceLabels", "DuplicatesHome", "StockHoldRelease"]);
    const owner = of({ isSuperAdmin: true, canAccessStock: true, displayChecks: true });
    expect(owner.slice(0, 3)).toEqual(["AssistantView", "WarehouseView", "BlackFridayScreen"]);
    for (const n of ["AdminView", "InsightsView", "CustomersView", "UserManagement", "NetworkSettingsCard", "AiStudioView", "SocialView", "EnginePolicyCard", "MirrorFleetCard"]) expect(owner).not.toContain(n);
  });
  it("App.jsx names the daily ones from the same list, also while the saved rights are on view, and nothing for the TV", () => {
    const app = appSource();
    expect(app).toContain("setPreloadScreens(permSaved ? null : mine, dailyOf(mine));");
    expect(app).toContain("if (!authUser || role === ROLES.DISPLAY) { setPreloadScreens(null); return; }");
  });
  it("App.jsx shows the frame from the deferred key, never for Home or the TV board", () => {
    const app = appSource();
    expect(app).toContain("const drawnKey = useDeferredValue(screenKey);");
    expect(app).toContain('const opening = drawnKey !== screenKey && screenKey !== "home" && screenKey !== ROLES.DISPLAY;');
  });
});
