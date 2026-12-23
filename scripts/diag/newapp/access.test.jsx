// The new app opens exactly what the old home opens, for every kind of person (people: access.mjs).
import fs from "node:fs";
import React from "react";
import { describe, it, expect, vi, beforeAll } from "vitest";
import TestRenderer, { act } from "react-test-renderer";

vi.hoisted(() => {
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
  const el = () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, appendChild() {}, removeChild() {}, addEventListener() {}, removeEventListener() {}, getContext: () => null });
  const g = globalThis;
  g.localStorage = mem(); g.sessionStorage = mem(); g.sessionStorage.setItem("qa.as", "none");
  g.location = { hash: "", search: "", pathname: "/", href: "http://qa.invalid/", origin: "http://qa.invalid", hostname: "qa.invalid", replace() {}, assign() {}, reload() {} };
  g.addEventListener = () => {}; g.removeEventListener = () => {}; g.dispatchEvent = () => true;
  g.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  g.innerWidth = 390; g.innerHeight = 844; g.history = { replaceState() {}, pushState() {} };
  g.document = { ...el(), visibilityState: "visible", hidden: false, body: el(), head: el(), documentElement: el(), createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
  g.window = g; g.IS_REACT_ACT_ENVIRONMENT = true;
  g.fetch = async () => ({ ok: false, status: 503, json: async () => null, text: async () => "" });
});
vi.mock("firebase/app", () => import("../signal-studio/app.js"));
vi.mock("firebase/auth", () => import("../signal-studio/auth.js"));
vi.mock("firebase/database", () => import("../signal-studio/database.js"));
vi.mock("firebase/functions", () => import("../signal-studio/functions.js"));
vi.mock("firebase/storage", () => import("../signal-studio/storage.js"));
vi.mock("firebase/messaging", () => import("../signal-studio/messaging.js"));

import { people } from "./access.mjs";
import AuthGate from "../../../src/components/AuthGate";
import { auth } from "../../../src/firebase";
import { useAppEngine } from "../../../src/engine/root";
import { useHomeEngine } from "../../../src/engine/home";
import { accessFor, useHoldAccess } from "../../../src/next/access";
import { SCREENS, tabKey } from "../../../src/next/registry";
import { screenForHash, screenForRole } from "../../../src/next/links";
import { canVerifyBrand } from "../../../src/components/concrete/concreteStore";
import { CONCRETE_PRODUCTS_CARD } from "../../../src/config/temporaryCards";
import { ROLES } from "../../../src/engine/core";
import { canReleaseStockHold } from "../../../src/config/stockHold";
import { enginePolicyVisibleForViewer } from "../../../src/config/enginePolicy";
import StockView from "../../../src/components/stock/StockView";

const wait = (ms) => act(() => new Promise((r) => setTimeout(r, ms)));
let now = null;
function Probe({ withStock }) {
  const app = useAppEngine(); const pressed = React.useRef(null);
  const home = useHomeEngine({ onSelect: (r) => { pressed.current = r; }, orders: app.orders, returnsLog: app.returnsLog, products: app.products, hasPermission: app.hasPermission,
    canAccessStock: app.canAccessStock, isSuperAdmin: app.isSuperAdmin, push: app.push, mute: app.mute });
  const stockHoldAllowed = useHoldAccess(app, true);   // as the new frame does once Stock has been opened
  now = { app, home, pressed, access: accessFor({ ...app, stockHoldAllowed }) };
  return <>
    <old-card id="hub_count">{home.hubCountCard}</old-card>
    <old-card id="stock_hold">{home.stockHoldCard}</old-card>
    <old-card id="display_registration">{home.displayRegCard}</old-card>
    {withStock && <old-stock><StockView products={app.products} orders={[]} onExit={() => {}} /></old-stock>}
  </>;
}
// ── Today's addresses, read out of today's code, not written down here ──
// engine/root.jsx says which address is which screen (const wantX = …), App.jsx says who gets it (view = who ? <Screen…).
const ROOT = fs.readFileSync(new URL("../../../src/engine/root.jsx", import.meta.url), "utf8"), OLD = fs.readFileSync(new URL("../../../src/App.jsx", import.meta.url), "utf8");
const WANT = [...ROOT.matchAll(/^ {2}const (want\w+) = (.*);$/gm)].filter((m) => m[1] !== "wantAdmin").map((m) => ({ name: m[1], is: new Function("hash", "CONCRETE_PRODUCTS_CARD", `return ${m[2]}`), literals: [...m[2].matchAll(/(startsWith\()?"(#[^"]+)"/g)].map((x) => (x[1] ? `${x[2]}qa-place` : x[2])) }));
const WHO = Object.fromEntries([...OLD.matchAll(/if \((want\w+)\) \{\n(?:\s*\/\/.*\n)*\s*view = (.*)\n\s*\? </g)].map((m) => [m[1], new Function("isSuperAdmin", "hasPermission", "deviceIdentity", "authUser", "permRecord", "canVerifyBrand", `return !!(${m[2]})`)]));
const ADDRESSES = [...new Set(WANT.flatMap((w) => w.literals))];
/** Does today's app open the screen of this address for this person? (Else it shows the owner's sign-in.) */
const oldOpens = (hash, app) => { const w = WANT.find((x) => x.is(hash, CONCRETE_PRODUCTS_CARD)); return WHO[w.name](app.isSuperAdmin, app.hasPermission, app.deviceIdentity, app.authUser, app.permRecord, canVerifyBrand); };

const text = (n) => (typeof n === "string" ? n : (n.children || []).map(text).join(""));

/** Signs the person in and answers what the old home shows, what of it opens, and what the new app opens. */
async function look(p, withStock) {
  window.__qa.set(`users/${p.uid}`, p.record); window.__qa.set("settings/stockHold/config", { enabled: true, delegates: p.delegate ? { [p.uid]: true } : {} });
  localStorage.clear();
  auth.currentUser = { uid: p.uid, email: p.email, isAnonymous: false, displayName: null, getIdToken: async () => "qa", getIdTokenResult: async () => ({ claims: p.claims }) };
  now = null; let tree;
  await act(async () => { tree = TestRenderer.create(<AuthGate LoginScreen={() => <signed-out />}><Probe withStock={withStock} /></AuthGate>); });
  for (let i = 0; i < 40 && !now; i++) await wait(25);
  if (!now) throw new Error(`${p.name}: never got past the sign-in`);
  await wait(220);
  const side = tree.root.findAll((x) => x.type === "old-card").filter((x) => x.children.length && x.children.some((c) => typeof c === "string" || c.findAll((y) => y.type === "button").length));
  const shown = new Map(now.home.groups.flatMap((g) => g.cards).map((c) => [c.key, c.onClick]));
  for (const s of side) shown.set(s.props.id, now.home[{ hub_count: "hubCountCard", stock_hold: "stockHoldCard", display_registration: "displayRegCard" }[s.props.id]].props.onOpen);
  // Press each card: a role the old app will not keep (hidden, not allowed) is a card that does not open.
  const refused = [], target = {};
  for (const [key, press] of shown) {
    now.pressed.current = null; const before = location.hash; press(); const hash = location.hash; location.hash = before; const role = now.pressed.current; target[key] = role || hash;
    if (!role) { if (hash && !oldOpens(hash, now.app)) refused.push(key); continue; }   // the card is there, but its address shows the owner's sign-in
    act(() => { now.app.setRole(role); }); if (now.app.role !== role) refused.push(key); act(() => { now.app.setRole(null); });
  }
  // Every address, and every screen a phone can have been left on.
  const links = Object.fromEntries(ADDRESSES.map((h) => [h, { old: oldOpens(h, now.app), next: screenForHash(h, now.access.canOpen) }]));
  // Three saved roles stay saved but show nothing, or a refusal, to someone without the right (App.jsx, the role list).
  const LATER = { stock_hold: () => canReleaseStockHold({ email: p.email, uid: p.uid }, { enabled: true, delegates: p.delegate ? { [p.uid]: true } : {} }), engine_policy: () => enginePolicyVisibleForViewer({ email: p.email, permFlags: p.record?.permFlags }), user_management: () => false };
  const left = Object.fromEntries(Object.values(ROLES).map((role) => { act(() => { now.app.setRole(role); }); const old = now.app.role === role && (!LATER[role] || LATER[role]()); act(() => { now.app.setRole(null); }); const key = screenForRole(role, null); return [role, { old, key, next: !!key && now.access.canOpen(key) }]; }));
  const tabs = withStock ? tree.root.findAll((x) => x.type === "old-stock")[0].findAll((x) => x.type === "button").map(text) : null;
  const out = { old: new Set(shown.keys()), refused, target, links, left, cards: now.access.cards, canOpen: now.access.canOpen, areas: now.access.areas.map((a) => a.key), tabs };
  await act(async () => { tree.unmount(); });
  return out;
}

// Not a card of today's home but part of one: whoever has it must have that card. Who has the tab itself is the last test below.
const PART_OF = { stock_admin: "stock" };
const PEOPLE = people([...new Set(Object.values(SCREENS).map((x) => x.card).filter(Boolean))]);
describe("the new app opens exactly the cards today's home shows", () => {
  const all = {}; const more = {}, fewer = {};
  const add = (o, k, name) => (o[k] = o[k] || []).push(name);
  beforeAll(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const p of PEOPLE) {
      const r = all[p.name] = await look(p, false); const opens = (k) => r.old.has(k) && !r.refused.includes(k);
      for (const k of new Set([...r.old, ...r.cards])) { if (r.cards.has(k) && !opens(PART_OF[k] || k)) add(more, k, p.name); if (!r.cards.has(k) && opens(k)) add(fewer, k, p.name); }
      for (const [key, x] of Object.entries(SCREENS)) if (x.card && r.canOpen(key) !== r.cards.has(x.card)) add(more, `screen ${key} disagrees with its card`, p.name);
    }
    if (process.env.ACCESS_SHOW) for (const [n, r] of Object.entries(all)) process.stdout.write(`${n}\t${[...r.old].join(" ")}\tREFUSED ${r.refused.join(" ")}\tAREAS ${r.areas.join(" ")}\n`);
  }, 600000);

  it("looked at every person, and they are not all alike", () => {
    expect(Object.keys(all)).toHaveLength(PEOPLE.length);
    expect(all.owner.old.size).toBeGreaterThan(35); expect([...all["no permissions at all"].old].sort()).toEqual(["barcodes", "photo_replacement", "price_labels", "stock_audit"]);
  });
  it("nobody is given a card the old home does not give them", () => { expect(more).toEqual({}); });
  it("nobody loses a card the old home gives them", () => { expect(fewer).toEqual({}); });
  it("the button of a screen that is not built opens the same place as that card", () => {
    const old = Object.assign({}, ...Object.values(all).map((r) => r.target)); const wrong = [];
    for (const [key, x] of Object.entries(SCREENS)) if (x.card && old[x.card] && (x.hash || x.role) !== old[x.card]) wrong.push(`${key}: opens ${x.hash || x.role}, the card opens ${old[x.card]}`);
    expect(SCREENS["products.publish"].role).toBe("shopify_publish");
    expect(wrong.sort()).toEqual(["shop.retag: opens #bf-sale-list, the card opens assistant", "products.settings.styles: opens #house-styles, the card opens #black-friday",
      // The same place: openOldApp also stores the role shopify_publish, and today's app goes by that; it knows only #shopify/<product> as an address (ShopifyPublishView.engine.jsx:36).
      "products.publish: opens #shopify, the card opens shopify_publish"].sort());   // the first two have no card of their own today: opened by a link, or from inside Black Friday
  });
  // Who, for each address or saved screen where the two differ.
  const differs = (part, gone) => { const o = {}; for (const [name, r] of Object.entries(all)) for (const [k, x] of Object.entries(r[part])) if (x.old !== !!x.next) add(o, `${k} ${x.next ? "opens only in the new app" : gone}`, name); return o; };
  it("read every address and its rule out of today's code", () => {
    expect(ADDRESSES.length).toBeGreaterThan(28); expect(WANT.map((w) => w.name).filter((n) => !WHO[n])).toEqual([]);
  });
  it("an address opens its own screen, for exactly the people it opens for today", () => {
    const wrong = Object.values(all).flatMap((r) => Object.entries(r.links)).filter(([h, x]) => x.next && !(h === SCREENS[x.next].hash || h.startsWith(`${SCREENS[x.next].hash}/`))).map(([h, x]) => `${h} opens ${x.next}`);
    expect([...new Set(wrong)]).toEqual([]);
    // KNOWN, and stricter than today: a card hidden from someone also closes its address. Today only the card goes.
    const known = Object.fromEntries(["concrete_products", "new_arrivals", "photo_replacement"].flatMap((k) => ["", "/"].map((end) => [`#${k.replace("_", "-")}${end} opens only in today's app`, [`everything, hides ${k}`]])));
    expect(differs("links", "opens only in today's app")).toEqual(known);
  });
  it("a phone left on a screen of today's app opens on that screen, for exactly the people who may", () => {
    // KNOWN: Returns has had no card since 29 Jul 2026; only a device left on it before that still opens it today.
    const { "returns is lost": returns, ...others } = differs("left", "is lost"); expect(returns).toContain("owner"); expect(others).toEqual({});
  });
  it("every tab the registry names is one today's app remembers", () => {
    expect([tabKey("admin"), tabKey("stock")]).toEqual(["marathon_admin_section", "tabState:stock"]);
    const known = { stock: fs.readFileSync(new URL("../../../src/components/stock/StockView.jsx", import.meta.url), "utf8"), admin: OLD, source: fs.readFileSync(new URL("../../../src/utils/sectionRouting.js", import.meta.url), "utf8") }; known.warehouse = known.source;
    expect(Object.entries(SCREENS).filter(([, x]) => x.tab && !known[x.role]?.includes(`"${x.tab}"`)).map(([k, x]) => `${k}: ${x.tab}`)).toEqual([]);
  });
  it("every card of the old home has a screen in the new app", () => {
    const has = new Set(Object.values(SCREENS).map((x) => x.card));
    expect([...new Set(Object.values(all).flatMap((r) => [...r.old]))].filter((k) => !has.has(k))).toEqual([]);
  });
});

describe("a screen that is one tab of the old Stock screen", () => {
  // registry key → the tab's name on the old Stock screen (StockView draws its own list for each person)
  const TAB = { "stock.transfer": "Transfer", "stock.transit": "In Transit", "stock.setqty": "Set Qty", "stock.movements": "History", "stock.excess": "Move Excess", "stock.count.session": "Count", "stock.count.review": "Counted", "stock.duplicates": "Duplicates", "stock.displays.records": "Display Records" };
  it("is open to exactly the people who have that tab", async () => {
    const wrong = [];
    for (const p of people(["stock"]).filter((x) => /^(owner|owner with no record|everything, hides (hub_sneaker_count|customers_db)|preset admin|preset warehouse|only stock_management|only stock role (admin|warehouse)|everything)$/.test(x.name))) {
      const r = await look(p, true); expect(r.tabs.some((t) => t.includes("Transfer"))).toBe(true);
      for (const [key, name] of Object.entries(TAB)) { const had = r.tabs.some((t) => t.trim() === name); if (had !== r.canOpen(key)) wrong.push(`${key}: ${p.name} ${had ? "has the tab but not the screen" : "is given the screen but has no such tab"}`); }
    }
    expect(wrong).toEqual([]);
  }, 120000);
});
