// The Stock tab's waiting shipments, Adjust and sync line; install notes; empty lists; privacy page; the error screens. Beside today's own.
import React from "react";
import fs from "node:fs";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => {
  const store = new Map(), on = {};
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
  globalThis.window = Object.assign(globalThis.window || {}, { location: { pathname: "/new.html", search: "", hash: "", assign: null, reload: null }, navigator: { userAgent: "" }, matchMedia: () => ({ matches: false }),
    addEventListener: (n, f) => { (on[n] ||= new Set()).add(f); }, removeEventListener: (n, f) => { on[n]?.delete(f); } });
  return { store, fire: (n) => on[n]?.forEach((f) => f({})), held: {}, reads: 0, front: true, sync: { pending: 0, syncing: false }, empty: null, can: () => true, screens: {}, drawnShop: null, shop: null };
});
vi.mock("../../components/stock/stockHoldStore", () => ({ loadHeld: async () => { h.reads++; if (h.held instanceof Error) throw h.held; return h.held; }, loadHoldConfig: async () => ({ enabled: true, delegates: { u1: true } }) }));
vi.mock("../../components/stock/offlineQueue", () => ({ useSyncStatus: () => h.sync }));
vi.mock("../../utils/serverTime", () => ({ serverNowMs: () => Date.parse("2026-12-23T18:00:00Z") }));
vi.mock("../../offline/resumeFreshness", () => ({ currentEmptyListState: () => h.empty, subscribeFreshness: () => () => {} }));
vi.mock("../../offline/nodes", () => ({ MIRROR_LEGS: [] })); vi.mock("../../offline/serving", () => ({ isLegServing: () => false }));
vi.mock("../engine", () => ({ useRoot: () => ({ access: { canOpen: h.can }, drawn: (k) => !!h.screens[k] }), useShop: () => h.drawnShop, shopNow: () => h.shop }));
vi.mock("../nav", () => ({ useNav: () => ({ push() {} }), useScreen: () => ({ active: h.front }) }));
vi.mock("./index", () => ({ SCREEN_COMPONENTS: h.screens }));
vi.mock("../kit", () => { const Row = ({ title, sub, count, badge, onClick, disabled, ...p }) => <button onClick={onClick} disabled={disabled} data-act={p["data-act"]} data-count={count} data-badge={badge}>{title}|{sub}</button>; return { Row, NavRow: Row, Group: ({ header, footer, children }) => <section>{header}{children}{footer}</section> }; });

const { default: StockHoldCard } = await import("../../components/stock/StockHoldCard.jsx");
const { default: AppErrorBoundary } = await import("../../AppErrorBoundary.jsx");
const { AdjustRow, ShipmentCount, ShipmentRow, SyncLine, openAdjust } = await import("./lead-frame-stock.jsx");
const { EmptyList, INSTALL_KEY, IOS_KEY, InstallNotes, PrivacyPage, wantsIosHint } = await import("./lead-frame-notes.jsx");
const { Boundary, FrameBoundary } = await import("../boundary.jsx");
const OLD = fs.readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");

const Ship = ({ rows = true }) => <ShipmentCount>{rows && <ShipmentRow />}</ShipmentCount>;
const open = []; const draw = async (el) => { let t; await act(async () => { t = create(el); }); open.push(t); return t; };
const words = (t) => { const walk = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(walk).join("") : walk(n.children)); return walk(t.toJSON()).replace(/\s+/g, " ").trim(); };
const button = (t, text) => t.root.findAll((n) => n.type === "button" && n.children.some((c) => String(c).startsWith(text)))[0];
const tap = (b) => act(async () => { await b.props.onClick(); });
beforeEach(() => { h.store.clear(); Object.assign(h, { held: {}, reads: 0, front: true, sync: { pending: 0, syncing: false }, empty: null, can: () => true, drawnShop: null, shop: null }); delete h.screens["stock.setqty"]; Object.assign(window.location, { hash: "", assign: vi.fn(), reload: vi.fn() }); window.__pwaInstallPrompt = null; window.navigator.userAgent = ""; });
afterEach(async () => { while (open.length) { const t = open.pop(); await act(async () => t.unmount()); } vi.restoreAllMocks(); });

describe("Shipment Release: the number waiting (C158)", () => {
  const line = (shipmentId, qty) => ({ shipmentId, qty, productName: "Testing shoe" });
  it.each([["nothing", {}], ["one, late", { hub1: { a: line("2026-12-23_1400", 2) } }], ["over a day late", { hub1: { a: line("2026-12-21_1400", 1) } }], ["three, not all late", { hub1: { a: line("2026-12-23_1400", 2), b: line("2026-12-24_1400", 3) }, hub2: { c: line("2026-12-23_1400", 1) } }]])("%s: the same number, units and age as today's card, from one read", async (_, held) => {
    h.held = held; const t = await draw(<Ship />); expect(h.reads).toBe(1);
    const old = words(await draw(<StockHoldCard viewer={{ uid: "u1", email: "testing@example.com" }} onOpen={() => {}} />)); const b = t.root.findByType("button").props;
    const n = Number(old.match(/(\d+) shipments?/)?.[1] || 0); expect(old).toContain("Shipment Release"); expect(Number(b["data-count"] || b["data-badge"] || 0)).toBe(n);
    if (!n) { expect(words(t)).toContain("Nothing waiting"); return; }
    expect(words(t)).toContain(old.match(/\d+ units?/)[0]); const age = old.match(/oldest (.+?) past its window/); if (age) expect(words(t)).toContain(age[0]); expect(!!b["data-badge"]).toBe(!!age);
  });
  it("reads only while in front, again on coming back, and keeps its line when the read fails", async () => {
    h.front = false; const t = await draw(<Ship />); expect(h.reads).toBe(0); expect(words(t)).toContain("Boxes land when you confirm them");
    h.front = true; await act(async () => t.update(<Ship />)); expect(h.reads).toBe(1); await act(async () => t.update(<Ship />)); expect(h.reads).toBe(1);
    h.held = new Error("no line"); h.front = false; await act(async () => t.update(<Ship />)); h.front = true; await act(async () => t.update(<Ship />)); expect(words(t)).toContain("Boxes land when you confirm them");
  });
});

it("a search that takes the rows away and brings them back does not read again, and someone without the job never reads", async () => {
  h.held = { hub1: { a: { shipmentId: "2026-12-23_1400", qty: 2, productName: "Testing shoe" } } }; const t = await draw(<Ship />); expect(words(t)).toContain("2 units");
  await act(async () => t.update(<Ship rows={false} />)); await act(async () => t.update(<Ship />)); expect(h.reads).toBe(1); expect(words(t)).toContain("2 units");
  h.can = () => false; await draw(<Ship rows={false} />); expect(h.reads).toBe(1);
});

describe("Adjust and the sync line (C160, C161)", () => {
  it("opens today's Adjust tab until Set Quantity is drawn here", async () => {
    const push = vi.fn(); await openAdjust({ push }, {}); expect(push).not.toHaveBeenCalled(); expect(window.location.assign).toHaveBeenCalledWith("/");
    expect([h.store.get("marathon_role"), h.store.get("tabState:stock")]).toEqual(["stock", "adjust"]);
  });
  const CART = { cart: [{}], submitting: false }, PLACING = { cart: [], submitting: true };
  it.each([["something in the cart", CART], ["an order being placed", PLACING]])("does not leave with %s, and says why in the line that is always there", async (_, S) => {
    const free = await draw(<AdjustRow />); expect(words(free)).toBe("Adjust|Opens in the current app"); expect(free.root.findByType("button").props.disabled).toBeFalsy();
    h.drawnShop = h.shop = S; const t = await draw(<AdjustRow />); expect(words(t)).toBe("Adjust|Place the order or empty the cart first."); expect(t.root.findByType("button").props.disabled).toBe(true);
    await openAdjust({ push() {} }, {}); expect(window.location.assign).not.toHaveBeenCalled(); expect(h.store.get("marathon_role")).toBeUndefined();
  });
  it("a cart that fills between drawing and tapping is not lost", async () => {
    const t = await draw(<AdjustRow />); h.shop = CART; await act(async () => { await t.root.findByType("button").props.onClick(); }); expect(window.location.assign).not.toHaveBeenCalled();
  });
  it("stays on with a cart once Set Quantity is drawn here: then nothing is left behind", async () => {
    h.screens["stock.setqty"] = () => null; h.drawnShop = h.shop = CART; const t = await draw(<AdjustRow />); expect(t.root.findByType("button").props.disabled).toBe(false); expect(words(t)).not.toContain("current app");
    const push = vi.fn(); await openAdjust({ push }, { a: async () => ({ setStockMode() {} }) }); expect(push).toHaveBeenCalledWith("stock.setqty", { half: "adjust" });
  });
  it("then opens that screen on its Adjust half, also when its file has to be asked for again", async () => {
    h.screens["stock.setqty"] = () => null; const push = vi.fn(), setStockMode = vi.fn(); await openAdjust({ push }, { a: async () => ({ setStockMode }) });
    expect(setStockMode).not.toHaveBeenCalled(); expect(push).toHaveBeenCalledWith("stock.setqty", { half: "adjust" }); expect(window.location.assign).not.toHaveBeenCalled();
    await openAdjust({ push }, { a: async () => { throw new Error("no line"); } }); expect(push).toHaveBeenCalledTimes(2);
  });
  it("with no page (no document, as here) it still pushes; on a page, only while Stock home is the screen in front", async () => {
    h.screens["stock.setqty"] = () => null; const push = vi.fn(), files = { a: async () => ({}) };
    expect(typeof document).toBe("undefined"); await openAdjust({ push }, files); expect(push).toHaveBeenCalledWith("stock.setqty", { half: "adjust" });
    const asked = []; globalThis.document = { querySelector: (s) => { asked.push(s); return null; } };   // another screen in front, or a second quick tap
    try { await openAdjust({ push }, files); } finally { delete globalThis.document; }
    expect(push).toHaveBeenCalledTimes(1); expect(asked).toEqual([".nx-tabpane[data-on] .nx-screen[data-pos=\"top\"] [data-act=adjust]"]);
  });
  it("says today's words, only to someone with today's Stock screen", async () => {
    expect(words(await draw(<SyncLine />))).toBe("All synced"); h.sync = { pending: 3, syncing: true }; expect(words(await draw(<SyncLine />))).toBe("Syncing 3…");
    h.can = () => false; expect((await draw(<SyncLine />)).toJSON()).toBeNull();
  });
});

describe("on the home screen of the phone (A128, A129)", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  it("uses today's keys, event and tests", () => { for (const w of [`"${INSTALL_KEY}"`, `"${IOS_KEY}"`, "__pwaInstallPrompt", "pwa-install-available", "/iPad|iPhone|iPod/", "/^((?!chrome|android|crios|fxios).)*safari/i", "(display-mode: standalone)"]) expect(OLD).toContain(w); });
  it("Android: when the phone offers it, installs through the phone's own question, and stays away once closed", async () => {
    const t = await draw(<InstallNotes />); expect(t.toJSON()).toBeNull();
    const prompt = vi.fn(), closed = Promise.reject(new Error("closed")); closed.catch(() => {});   // made before anybody listens; the app's own waiting must still catch it
    window.__pwaInstallPrompt = { prompt, userChoice: closed }; await act(async () => h.fire("pwa-install-available"));
    await tap(button(t, "Install Marathon")); expect(prompt).toHaveBeenCalledTimes(1); expect(window.__pwaInstallPrompt).toBeNull(); expect(t.toJSON()).toBeNull(); expect(h.store.get(INSTALL_KEY)).toBeUndefined();
    window.__pwaInstallPrompt = { prompt, userChoice: Promise.resolve() }; const u = await draw(<InstallNotes />); await tap(button(u, "Not Now")); expect(u.toJSON()).toBeNull(); expect(h.store.get(INSTALL_KEY)).toBe("1");
    expect((await draw(<InstallNotes />)).toJSON()).toBeNull();
  });
  it("iPhone: only in Safari, not installed, not closed before", async () => {
    const win = { matchMedia: () => ({ matches: false }) }; expect(wantsIosHint({ userAgent: IPHONE }, win)).toBe(true);
    expect(wantsIosHint({ userAgent: IPHONE, standalone: true }, win)).toBe(false); expect(wantsIosHint({ userAgent: IPHONE }, { matchMedia: () => ({ matches: true }) })).toBe(false);
    expect(wantsIosHint({ userAgent: IPHONE.replace("Version/18.0", "CriOS/130.0") }, win)).toBe(false); expect(wantsIosHint({ userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36" }, win)).toBe(false);
    window.navigator.userAgent = IPHONE; const t = await draw(<InstallNotes />); expect(words(t)).toContain("Add to Home Screen"); await tap(button(t, "Do Not Show Again"));
    expect(t.toJSON()).toBeNull(); expect(h.store.get(IOS_KEY)).toBe("1"); expect((await draw(<InstallNotes />)).toJSON()).toBeNull();
  });
});

describe("an empty list (C353)", () => {
  it("says it is empty only when the copy is current", async () => {
    const say = async (p) => words(await draw(<EmptyList {...p}>All caught up</EmptyList>)); expect(await say({})).toBe("All caught up"); expect(await say({ loading: true })).toBe("Loading the latest…"); expect(await say({ failed: true })).toBe("Could not load the latest. Trying again…");
    h.empty = "loading"; expect(await say({})).toBe("Loading the latest…"); h.empty = "failed"; expect(await say({})).toBe("Could not load the latest. Trying again…");
  });
});

describe("the privacy page (A125)", () => {
  it("has every word of today's, and the same address", async () => {
    const t = await draw(<PrivacyPage />); const page = OLD.slice(OLD.indexOf("function PrivacyPage()"), OLD.indexOf("// ─── PWA: update banner"));
    const said = [...page.matchAll(/section\(\d, "([^"]+)"/g)].map((m) => m[1]); expect(said).toHaveLength(7); said.forEach((w, i) => expect(words(t)).toContain(`${i + 1}. ${w}`));
    const long = [...page.matchAll(/^\s+["`](.{40,})["`]\)\}$/gm)].map((m) => m[1]); expect(long).toHaveLength(5); for (const w of long) expect(words(t)).toContain(w);
    for (const w of ["Last updated: May 2026", "You may contact us at any time to request removal of your data by contacting us at", "For any privacy-related questions, contact us at", "or visit us at Marathon Club, Durban, South Africa.", "Marathon Club. All rights reserved."]) { expect(page).toContain(w); expect(words(t)).toContain(w); }
    const links = t.root.findAll((n) => n.type === "a").map((n) => n.props.href); expect(links).toHaveLength(2); for (const l of links) expect(page).toContain(l);
  });
});

describe("a screen that fails (C157, C255, C362)", () => {
  let bad; const Bad = () => { if (bad) throw bad; return "fine"; };
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => {}); });
  it("a crash: every way out of today's, and the same report", async () => {
    bad = new Error("null is not an object"); const back = vi.fn(); const t = await draw(<Boundary name="stock.home" onBack={back}><Bad /></Boundary>), o = await draw(<AppErrorBoundary><Bad /></AppErrorBoundary>);
    for (const w of ["This screen hit an error", "null is not an object"]) { expect(words(o)).toContain(w); expect(words(t)).toContain(w); }
    await tap(button(t, "Back")); expect(back).toHaveBeenCalled(); await tap(button(t, "Reload")); expect(window.location.reload).toHaveBeenCalledTimes(1);
    await tap(button(t, "Show Details")); const said = t.root.findByType("pre").children.join(""); for (const w of ["route: ", "message: null is not an object", "build: ", "component stack:", "error stack:"]) expect(said).toContain(w);
    await tap(button(t, "Hide Details")); expect(t.root.findAllByType("pre")).toHaveLength(0);
    const copied = []; vi.stubGlobal("navigator", { clipboard: { writeText: async (x) => { copied.push(x); } } }); await tap(button(t, "Copy Details")); expect(copied).toEqual([said]); expect(button(t, "Copied ✓")).toBeTruthy(); vi.unstubAllGlobals();
    bad = null; await tap(button(t, "Try Again")); expect(words(t)).toBe("fine");
  });
  it("a screen that could not be fetched says so, with Try Again and Reload the App", async () => {
    bad = new Error("Failed to fetch dynamically imported module: x.js"); const t = await draw(<Boundary name="x"><Bad /></Boundary>); expect(words(t)).toContain("This screen could not be loaded"); expect(words(t)).toContain("The connection dropped, or the app was updated while it was open.");
    expect(button(t, "Try Again")).toBeTruthy(); await tap(button(t, "Reload the App")); expect(window.location.reload).toHaveBeenCalled(); expect(button(t, "Back")).toBeUndefined();
  });
  it("an unseen host stays unseen; the whole frame offers Go Back, which clears the address", async () => {
    bad = new Error("x"); expect((await draw(<Boundary quiet name="h"><Bad /></Boundary>)).toJSON()).toBeNull();
    window.location.hash = "#new-arrivals"; const t = await draw(<FrameBoundary><Bad /></FrameBoundary>); expect(t.toJSON().props.className).toBe("nx-app"); bad = null; await tap(button(t, "Go Back")); expect(window.location.hash).toBe(""); expect(words(t)).toBe("fine");
  });
});
