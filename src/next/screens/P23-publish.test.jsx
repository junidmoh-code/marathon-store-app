// ─── P23-publish: THE NEW ONLINE SHOP SCREENS DRAW EVERY STATE AND WRITE WHAT TODAY'S WRITE ──
// The real host runs the real lifted engines (ShopifyPublishTabs / ShopifyPublishView / ShopifyProductPage /
// MediaStrip .engine.jsx) over a FAKE shopifyPublishStore: nothing here can publish, and the paid photo call
// (generateProductPhotos, any httpsCallable) is a spy that must never be called. The kit is drawn as plain
// elements: what is checked is what the screens put in it. Made-up products only.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import fs from "node:fs";
import path from "node:path";

const S = vi.hoisted(() => ({ calls: [], keys: [], pipeline: {}, bodies: {}, hidden: new Set(), perms: new Set(), nav: [], old: [], paid: [] }));
// The one write switch: on here, so the buttons can be pressed (as in the made-up-data build). The same-writes gate
// test sets W.real and goes through the real src/next/writes.js, where nothing has passed yet.
const W = vi.hoisted(() => ({ real: false }));
vi.mock("../writes", async () => { const real = await vi.importActual("../writes"); return { MADE_UP: true, writeSwitch: (passed) => (job) => (W.real ? real.writeSwitch(passed)(job) : true) }; });

vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: { currentUser: { uid: "u-test" } } }));
vi.mock("firebase/database", () => ({ ref: () => ({}), child: () => ({}), get: async () => ({ exists: () => false, val: () => null }), set: async () => {}, update: async () => {}, runTransaction: async () => ({}), query: () => ({}), orderByChild: () => ({}), equalTo: () => ({}), startAt: () => ({}), endAt: () => ({}), limitToFirst: () => ({}), onValue: () => () => {} }));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytes: async () => ({}), uploadBytesResumable: () => ({}), getDownloadURL: async () => "", getBlob: async () => null, getMetadata: async () => ({}), deleteObject: async () => {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (payload) => { S.paid.push([name, payload]); throw new Error("never call the server in a test"); } }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ hasPermission: (k) => S.perms.has(k), isSuperAdmin: false }) }));
vi.mock("../../components/shopify/shopifyPublishStore", async () => {
  const { publishTarget } = await import("../../components/shopify/publishTarget.js");
  const w = (name, make) => async (pid, node, ...rest) => { S.calls.push([name, pid, ...rest]); S.aimed.push([name, publishTarget()]); if (S.gate) await S.gate; return { ok: true, node: make(node || {}, ...rest) }; };
  return {
    APP_STORAGE_PREFIX: "https://example.test/",
    loadPublishKeys: async () => S.keys,
    loadPipelineNodes: async () => ({ ...S.pipeline }),
    loadReviewHidden: async () => S.hidden,
    loadNodesFor: async (pids) => { S.calls.push(["loadNodesFor", ...pids]); const nodes = {}; for (const p of pids) if (S.bodies[p] || S.pipeline[p]) nodes[p] = S.bodies[p] || S.pipeline[p]; return { nodes, failed: [] }; },
    publishProduct: w("publishProduct", (n) => ({ ...n, state: n.state || "awaiting", condition: n.condition || "Excellent — no visible wear", desiredState: "on" })),
    setCondition: w("setCondition", (n, c) => ({ ...n, state: n.state || "awaiting", condition: c })),
    setDesiredState: w("setDesiredState", (n, want) => ({ ...n, desiredState: want })),
    setRrpDiscount: w("setRrpDiscount", (n, pct) => ({ ...n, rrpDiscountPct: pct })),
    approveName: w("approveName", (n, name) => ({ ...n, state: n.state || "awaiting", cleanName: name, nameApprovedAt: 1 })),
    applyNameProposal: w("applyNameProposal", (n) => ({ ...n, cleanName: "Proposed Runner" })),
    dismissNameProposal: w("dismissNameProposal", (n) => n),
    setPublishMedia: w("setPublishMedia", (n, list) => ({ ...n, media: list })),
    appendPublishMedia: w("appendPublishMedia", (n, list) => ({ ...n, media: list })),
  };
});
vi.mock("../../components/shopify/publishMediaCommit", () => ({
  commitPublishMedia: async (product, node0, op, list) => { S.calls.push(["commitPublishMedia", product.id, op, list.map((m) => m.url)]); return { res: { ok: true, node: { ...(node0 || {}), media: list } }, app: null }; },
}));
vi.mock("../../components/shopify/mediaUpload", () => ({ prepareMediaItem: async () => { throw new Error("no uploads in tests"); }, pickedKind: () => "photo", pickedFileProblem: () => null, newMediaId: () => "m-new" }));
vi.mock("../../components/shopify/appPhoto", () => ({ browserPrimaryPhotoDeps: {} }));
vi.mock("../engine", async () => {
  const R = await import("react");
  return { useShop: () => null, shopNow: () => null, createHost: (useEngine) => {
    let value = null; const subs = new Set(); const set = (v) => { value = v; subs.forEach((f) => f()); };
    return { Host: (props) => { const v = useEngine(props); R.useLayoutEffect(() => { set(v); }); R.useLayoutEffect(() => () => set(null), []); return null; },
      use: () => R.useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => value) };
  }, useRoot: () => null };
});
vi.mock("../nav", () => ({ useNav: () => ({ push: (k, p) => S.nav.push(["push", k, p]), pop: () => S.nav.push(["pop"]) }) }));
vi.mock("../registry", () => ({ SCREENS: {}, openOldApp: (k, h) => S.old.push([k, h]) }));
vi.mock("./shared", async () => { const R = await import("react"); return { ProductPic: () => R.createElement("span", { "data-part": "Pic" }) }; });
vi.mock("../parts/parts.css", () => ({}));
vi.mock("../parts", async () => {
  const R = await import("react");
  return { CurrentAppRow: (await vi.importActual("../parts/currentapp")).CurrentAppRow, TextArea: ({ label, value, onChange, max, rows, disabled, placeholder }) => R.createElement("textarea", { "aria-label": label, value, disabled, placeholder, onChange: (e) => onChange(e.target.value) }),
    Field: ({ onChange, onEnter, error, ...p }) => R.createElement("input", { ...p, "data-error": error || "", onChange: (e) => onChange(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") onEnter?.(e.target.value); } }) };
});
vi.mock("../kit", async (real) => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, context, text, button, icon, right, check, busy, kind, red, chevron, large, back, trail, under, stick, label, detent, lead, scrimCloses, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name, "data-check": check ? "" : undefined, "data-busy": busy ? "" : undefined },
      header, under, title, sub, value, text, right, children, footer);
  return { ...(await real()),
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Button: box("Button"), State: ({ title, text, action }) => R.createElement("div", { "data-part": "State" }, title, " ", text, action && R.createElement("button", { onClick: action.onClick, "data-act": "state-action" }, action.text)),
    SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }), Icon: () => null, IconButton: ({ label, onClick }) => R.createElement("button", { onClick, "aria-label": label }),
    Photo: ({ src }) => R.createElement("img", { src }),
    Search: ({ value, onChange, placeholder }) => R.createElement("input", { "data-part": "Search", value, placeholder, onChange: (e) => onChange(e.target.value) }),
    Segmented: ({ options, value, onChange, label }) => R.createElement("div", { "data-seg": label }, options.map(([v, t, n]) => R.createElement("button", { key: v, "data-v": v, "aria-pressed": v === value, onClick: () => onChange(v) }, t, n != null ? ` ${n}` : ""))),
    Sheet: ({ open, title, footer, children }) => (open ? R.createElement("div", { "data-part": "Sheet" }, title, children, footer) : null),
    Alert: ({ open, title, message, buttons }) => (open ? R.createElement("div", { "data-part": "Alert" }, title, message, buttons.map((b) => R.createElement("button", { key: b.text, "data-alert": b.text, disabled: b.disabled, onClick: b.onClick }, b.text))) : null),
    Shelf: ({ items }) => R.createElement("div", null, items.map((i) => R.createElement("button", { key: i.key, "aria-label": i.label, "data-thumb": i.key, onClick: i.onClick }, i.node))),
    SwitchRow: ({ title, on, onChange, disabled }) => R.createElement("button", { role: "switch", "aria-checked": !!on, disabled, "data-act": "switch", onClick: () => onChange(!on) }, title),
  };
});

const { PublishHost } = await import("../hosts/P23-publish.jsx");
const { PublishList, mayWrite } = await import("./P23-publish.jsx");
const ALL = ["grade", "batch", "publish", "cancel-publish", "media", "off-to-rename", "save-name", "use-name", "keep-name", "condition", "rrp", "switch-on", "switch-off"];
const { PublishDetail } = await import("./P23-publish-detail.jsx");
const { setPublishTarget, holdTarget, publishTarget } = await import("../../components/shopify/publishTarget.js");

const EXC = "Excellent — no visible wear";
const PRODUCTS = [
  { id: "p1", name: "Sneaker Runner Grey", retailPrice: 900, category: "Footwear" },
  { id: "p2", name: "Sneaker Court White", retailPrice: 1200, category: "Footwear" },
  { id: "p3", name: "Tee Plain Black", retailPrice: 300, category: "Clothing", concreteProduct: true },
  { id: "p4", name: "Sneaker Trail Olive", retailPrice: 1500, category: "Footwear" },
];
const AWAIT = (name, extra = {}) => ({ state: "awaiting", cleanName: name, cleanNameSource: "manual", photos: ["https://example.test/a.jpg"], ...extra });
const LIVE = { state: "live", liveState: "on", cleanName: "Trail Olive Sneaker", cleanNameSource: "manual", condition: EXC, photos: ["https://example.test/t.jpg"], liveAt: 1766400000000, adminUrl: "https://admin.example.test/p4" };

const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(""));
const all = (t) => [].concat(t.toJSON() || []).map(text).join(" ");
const find = (t, f) => t.root.findAll((n) => typeof n.type === "string" && f(n.props || {}, n));
const byAct = (t, a) => find(t, (p) => p["data-act"] === a);
const press = async (n) => { await act(async () => { await n.props.onClick(); }); await settle(); };
const settle = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const mounted = [];
async function render(el) { let t; await act(async () => { t = TestRenderer.create(el); }); mounted.push(t); await settle(); return t; }
const App = ({ children }) => <><PublishHost app={{ products: PRODUCTS }} onExit={() => {}} onHeld={(on) => S.held.push(on)} />{children}</>;

const loc = { hash: "" };
beforeEach(() => {
  W.real = false;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {}, location: loc, history: { back() {} }, scrollY: 0, scrollTo() {}, open: vi.fn() });
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem() {} });
  vi.stubGlobal("requestAnimationFrame", (f) => f());
  Object.assign(S, { calls: [], keys: ["p1", "p2", "p4"], pipeline: { p4: LIVE }, bodies: { p1: AWAIT("Runner Grey Sneaker"), p2: AWAIT("Court White Sneaker", { condition: EXC }) }, hidden: new Set(), perms: new Set(), nav: [], old: [], paid: [], held: [], gate: null, aimed: [] });
});
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); vi.unstubAllGlobals(); expect(S.paid).toEqual([]); });

describe("Online Shop list (C327-C330)", () => {
  it("loads, shows awaiting products of the Marathon store only, and reads bodies only for the rows shown", async () => {
    const t = await render(<App><PublishList /></App>);
    const out = all(t);
    expect(out).toMatch(/Runner Grey Sneaker/); expect(out).toMatch(/Court White Sneaker/);
    expect(out).not.toMatch(/Tee Plain Black/);            // Concrete-only: not Marathon's
    expect(out).not.toMatch(/Trail Olive Sneaker/);        // live: under Live, not Awaiting
    expect(out).toMatch(/Concrete 1/);                     // the Concrete tab's count
    // react-test-renderer draws without batching, so the live p4 may be asked for once before the pipeline lands; never the Concrete p3.
    const read = S.calls.filter((c) => c[0] === "loadNodesFor").flatMap((c) => c.slice(1));
    expect(read).toEqual(expect.arrayContaining(["p1", "p2"])); expect(read).not.toContain("p3");
    await press(find(t, (p) => p["data-v"] === "live")[0]);
    expect(all(t)).toMatch(/Trail Olive Sneaker/); expect(all(t)).toMatch(/Shopify Admin/);
  });

  it("the grade on a row writes setCondition(pid, node, grade), as today", async () => {
    const t = await render(<App><PublishList /></App>);
    await press(byAct(t, "grade")[0]);
    expect(S.calls.filter((c) => c[0] === "setCondition")).toEqual([["setCondition", "p2", EXC]]);   // rows sort by catalogue name: Court White first
  });

  it("batch: select, Publish Selected, then the going-live list, then one publishProduct per product in order", async () => {
    const t = await render(<App><PublishList /></App>);
    expect(find(t, (p) => p["data-testid"] === "batch-bar")).toHaveLength(0);
    await press(byAct(t, "select-all")[0]);
    expect(all(t)).toMatch(/2 of 25 selected/);
    await press(byAct(t, "batch")[0]);
    expect(all(t)).toMatch(/Put 2 Products Live\?/);
    expect(S.calls.filter((c) => c[0] === "publishProduct")).toEqual([]);   // nothing before the confirm
    await press(byAct(t, "batch-live")[0]);
    const pubs = S.calls.filter((c) => c[0] === "publishProduct");
    expect(pubs.map((c) => c.slice(1))).toEqual([["p2", "Court White Sneaker", "manual"], ["p1", "Runner Grey Sneaker", "manual"]]);
    expect(all(t)).toMatch(/2 publish intents saved/);
  });

  it("switching to Concrete starts the list afresh on the Concrete store", async () => {
    const t = await render(<App><PublishList /></App>);
    S.keys = ["p3"]; S.bodies = { p3: AWAIT("Plain Black Tee") }; S.pipeline = {};
    await press(find(t, (p) => p["data-v"] === "concrete")[0]);
    expect(all(t)).toMatch(/Plain Black Tee/); expect(all(t)).not.toMatch(/Runner Grey Sneaker/);
  });

  it("a row opens its product", async () => {
    const t = await render(<App><PublishList /></App>);
    await press(find(t, (p) => p["aria-label"] === "Open Runner Grey Sneaker")[0]);
    expect(S.nav).toEqual([["push", "products.publish.detail", { pid: "p1", title: "Online Shop" }]]);
  });
});

describe("Online Product (C323-C326, C331)", () => {
  it("shows loading until the list engine has the record", async () => {
    const t = await render(<PublishDetail pid="p1" />);
    expect(find(t, (p) => p["data-part"] === "Skeleton")).toHaveLength(1);
  });

  it("Publish without a grade says so and writes nothing; with a grade it asks, then publishProduct", async () => {
    let t = await render(<App><PublishDetail pid="p1" /></App>);
    await press(byAct(t, "publish")[0]);
    expect(all(t)).toMatch(/Pick a condition grade first/);
    expect(find(t, (p) => p["data-part"] === "Alert")).toHaveLength(0);
    await press(byAct(t, "condition")[0]);
    expect(S.calls.filter((c) => c[0] === "setCondition")).toEqual([["setCondition", "p1", EXC]]);
    await press(byAct(t, "publish")[0]);
    expect(all(t)).toMatch(/Put on the Public Online Shop\?/); expect(all(t)).toMatch(/Runner Grey Sneaker/);
    await press(find(t, (p) => p["data-alert"] === "Cancel")[0]);
    expect(S.calls.filter((c) => c[0] === "publishProduct")).toEqual([]);
    await press(byAct(t, "publish")[0]);
    await press(find(t, (p) => p["data-alert"] === "Put It Live")[0]);
    expect(S.calls.filter((c) => c[0] === "publishProduct")).toEqual([["publishProduct", "p1", "Runner Grey Sneaker", "manual"]]);
    expect(all(t)).toMatch(/Waiting for the reconciler run to send it to Shopify/);
    await press(byAct(t, "cancel-publish")[0]);
    expect(S.calls.filter((c) => c[0] === "setDesiredState")).toEqual([["setDesiredState", "p1", "off", { reasonCode: "publish_cancelled", detail: "the pending publish was cancelled from the product page" }]]);
    t = null;
  });

  it("a live product: the name is locked, Off writes switched_off, rename writes off_to_rename, RRP writes setRrpDiscount", async () => {
    const t = await render(<App><PublishDetail pid="p4" /></App>);
    expect(find(t, (p) => p["data-testid"] === "listing-name")[0].props.disabled).toBe(true);
    await press(byAct(t, "rrp-70")[0]);
    expect(S.calls.filter((c) => c[0] === "setRrpDiscount")).toEqual([["setRrpDiscount", "p4", 70]]);
    await press(byAct(t, "switch")[0]);
    expect(S.calls.filter((c) => c[0] === "setDesiredState")[0]).toEqual(["setDesiredState", "p4", "off", { reasonCode: "switched_off", detail: "switched off with the On/Off control on the product page" }]);
  });

  it("take it off to rename, and the name saves with Enter (approveName), never publishing", async () => {
    const t = await render(<App><PublishDetail pid="p4" /></App>);
    await press(byAct(t, "off-to-rename")[0]);
    expect(S.calls.filter((c) => c[0] === "setDesiredState")).toEqual([["setDesiredState", "p4", "off", { reasonCode: "off_to_rename", detail: "switched off from the product page so its listing name could be changed" }]]);
    const t2 = await render(<App><PublishDetail pid="p1" /></App>);
    const input = find(t2, (p) => p["data-testid"] === "listing-name")[0];
    await act(async () => { input.props.onChange({ target: { value: "Runner Grey Trainer" } }); });
    await act(async () => { find(t2, (p) => p["data-testid"] === "listing-name")[0].props.onKeyDown({ key: "Enter", target: { value: "Runner Grey Trainer" } }); });
    await settle();
    expect(S.calls.filter((c) => c[0] === "approveName")).toEqual([["approveName", "p1", "Runner Grey Trainer", "manual"]]);
    expect(S.calls.filter((c) => c[0] === "publishProduct")).toEqual([]);
  });

  it("photos: select, move, remove behind Keep/Remove; AI Studio only with the grant, and its paid Generate stays off", async () => {
    S.bodies.p1 = AWAIT("Runner Grey Sneaker", { photos: ["https://example.test/a.jpg", "https://example.test/b.jpg"] });
    let t = await render(<App><PublishDetail pid="p1" /></App>);
    expect(byAct(t, "move-left")).toHaveLength(0);
    await press(find(t, (p) => p["data-thumb"] && /Photo 2/.test(p["aria-label"]))[0]);
    expect(byAct(t, "ai-studio")).toHaveLength(0);           // no photo_generation grant
    await press(byAct(t, "move-left")[0]);
    expect(S.calls.filter((c) => c[0] === "commitPublishMedia")).toEqual([["commitPublishMedia", "p1", "set", ["https://example.test/b.jpg", "https://example.test/a.jpg"]]]);
    await press(byAct(t, "remove")[0]);
    expect(all(t)).toMatch(/Remove This Photo From the Shop\?/);
    await press(find(t, (p) => p["data-alert"] === "Keep")[0]);
    expect(S.calls.filter((c) => c[0] === "commitPublishMedia")).toHaveLength(1);
    S.perms = new Set(["photo_generation"]);
    t = await render(<App><PublishDetail pid="p2" /></App>);
    await press(find(t, (p) => p["data-thumb"] && /Photo 1/.test(p["aria-label"]))[0]);
    await press(byAct(t, "ai-studio")[0]);
    // The card is open (P23-publish-studio.jsx). Generate is paid: on the never-on list, so it is off even with every
    // write switched on here, and a press reaches no server call.
    const gen = byAct(t, "ai-generate")[0];
    expect(gen.props.disabled).toBe(true);
    expect(text(gen)).toContain("Not tested yet");
    await act(async () => { await gen.props.onClick(); });
    expect(S.paid).toEqual([]);
    expect(S.old).toEqual([]);
  });

  it("a video Shopify refuses: the tile's accessible name says the full words, Not on Shopify", async () => {
    S.bodies.p1 = AWAIT("Runner Grey Sneaker", { media: [{ id: "m1", type: "photo", url: "https://example.test/a.jpg" }, { id: "m2", type: "video", url: "https://example.test/v.mp4", bytes: 2_000_000_000 }] });
    const t = await render(<App><PublishDetail pid="p1" /></App>);
    const tile = find(t, (p) => p["data-thumb"] === "m2")[0];
    expect(tile.props["aria-label"]).toMatch(/not on Shopify/i);
  });

  it("opened from a stale #shopify/<pid>: the product page with its not-found words is on top, nothing pops, the address is not touched", async () => {
    // Why App.jsx must take the address away first: left in it, today's stale-hash guard clears it (popstate = Back).
    loc.hash = "#shopify/gone";
    await render(<App><PublishList /></App>);
    expect(loc.hash).toBe("");
    // As the new app opens it: products.publish carries hash "#shopify", App.jsx drops the address and hands it on.
    loc.hash = ""; S.nav = [];
    await render(<App><PublishList hash="#shopify/gone" /></App>);
    expect(S.nav).toEqual([["push", "products.publish.detail", { pid: "gone", title: "Online Shop" }]]);
    const d = await render(<App><PublishDetail pid="gone" /></App>);
    expect(all(d)).toMatch(/This Product Is No Longer Here/);
    expect(S.nav.filter((x) => x[0] === "pop")).toEqual([]);
    expect(loc.hash).toBe("");
    const { shopifyPidOf } = await import("./P23-publish.jsx");
    expect([shopifyPidOf("#shopify/p9"), shopifyPidOf("#shopify"), shopifyPidOf(undefined)]).toEqual(["p9", null, null]);
  });
});

// The keys in PASSED, read from the switch file itself, so the gate test follows PASSED without being edited:
// every key NOT in it must stay off and write nothing, exactly as strictly as before.
const PASSED_KEYS = (() => {
  const src = fs.readFileSync(path.resolve(__dirname, "./P23-publish.jsx"), "utf8");
  const block = src.match(/\nconst PASSED = \{([\s\S]*?)\};\n/);
  if (!block) throw new Error("PASSED not found in P23-publish.jsx");
  return [...block[1].matchAll(/^\s*"([^"]+)":\s*true,/gm)].map((m) => m[1]);
})();
const isOff = (k) => !PASSED_KEYS.includes(k);

describe("the same-writes gate", () => {
  it("every key not in PASSED (the real switch) is off: its button is shown, off, and says Not tested yet; Enter or a press saves nothing", async () => {
    W.real = true;
    expect(PASSED_KEYS.filter((k) => !ALL.includes(k))).toEqual([]);   // PASSED names only real P23 jobs
    expect(ALL.filter(isOff).filter((k) => mayWrite(k))).toEqual([]);
    expect(PASSED_KEYS.filter((k) => !mayWrite(k))).toEqual([]);
    expect((await vi.importActual("../writes")).MADE_UP).toBe(false);
    const list = await render(<App><PublishList /></App>);
    if (isOff("grade")) {
      expect(byAct(list, "grade").every((b) => b.props.disabled === true)).toBe(true);
      await press(byAct(list, "grade")[0]);
    }
    await press(byAct(list, "select-all")[0]);
    if (isOff("batch")) {
      expect(byAct(list, "batch")[0].props.disabled).toBe(true); expect(all(list)).toMatch(/Not tested yet/);
      await press(byAct(list, "batch")[0]);
      expect(byAct(list, "batch-live")).toHaveLength(0);
    }
    const t = await render(<App><PublishDetail pid="p1" /></App>);
    const DETAIL = [["publish", "publish"], ["condition", "condition"], ["rrp-65", "rrp"], ["rrp-70", "rrp"], ["gallery", "media"]];
    for (const [a, k] of DETAIL) if (isOff(k)) expect(byAct(t, a)[0].props.disabled, a).toBe(true);
    for (const [a, k] of [["publish", "publish"], ["condition", "condition"], ["rrp-70", "rrp"]]) if (isOff(k)) await press(byAct(t, a)[0]);
    if (isOff("save-name")) {
      const input = find(t, (p) => p["data-testid"] === "listing-name")[0];
      await act(async () => { input.props.onChange({ target: { value: "Runner Grey Trainer" } }); });
      expect(byAct(t, "save-name")[0].props.disabled).toBe(true);
      await press(byAct(t, "save-name")[0]);
      await act(async () => { find(t, (p) => p["data-testid"] === "listing-name")[0].props.onKeyDown({ key: "Enter", target: { value: "Runner Grey Trainer" } }); });
      await settle();
    }
    expect(S.calls.filter((c) => !c[0].startsWith("load"))).toEqual([]);
  });

  it("the keys that must stay off tonight (no batch-3 YES, or review FAIL, or paid) are not in PASSED", () => {
    const STAY_OFF = ["media", "studio.use", "studio.generate", "batch", "condition"];
    expect(STAY_OFF.filter((k) => PASSED_KEYS.includes(k))).toEqual([]);
  });
});

describe("the browser's one publish target", () => {
  it("another screen points it at Concrete: a write here still goes to this screen's store (Marathon)", async () => {
    const t = await render(<App><PublishList /></App>);
    setPublishTarget("concrete");                            // e.g. the Concrete house style panel, open elsewhere
    await press(find(t, (p) => p["data-act"] === "grade" && p["aria-label"]?.startsWith("Condition"))[0]);
    expect(S.aimed.filter((c) => c[0] === "setCondition")).toEqual([["setCondition", "marathon"]]);
    const d = await render(<App><PublishDetail pid="p4" /></App>);
    setPublishTarget("concrete");
    await press(byAct(d, "rrp-70")[0]);
    expect(S.aimed.filter((c) => c[0] === "setRrpDiscount")).toEqual([["setRrpDiscount", "marathon"]]);
  });

  it("held on the other store by work in flight: the old words, and nothing is written", async () => {
    const d = await render(<App><PublishDetail pid="p4" /></App>);
    setPublishTarget("concrete"); const release = holdTarget();
    try {
      await press(byAct(d, "rrp-70")[0]);
      expect(S.calls.filter((c) => c[0] === "setRrpDiscount")).toEqual([]);
      expect(all(d)).toMatch(/A publish is still running/);
      const t = await render(<App><PublishList /></App>);
      await press(byAct(t, "grade")[0]);
      expect(S.calls.filter((c) => c[0] === "setCondition")).toEqual([]);
      expect(all(t)).toMatch(/A publish is still running/);
    } finally { release(); setPublishTarget("marathon"); }
    expect(publishTarget()).toBe("marathon");
  });
});

describe("a write on its way holds the engine", () => {
  it("a product page's write holds the host until it lands, then lets go", async () => {
    const t = await render(<App><PublishDetail pid="p4" /></App>);
    expect(S.held.at(-1)).toBe(false);
    let land; S.gate = new Promise((r) => { land = r; });
    await act(async () => { byAct(t, "rrp-70")[0].props.onClick(); });   // a tap, not waiting for the write
    await settle();
    expect(S.calls.filter((c) => c[0] === "setRrpDiscount")).toHaveLength(1);
    expect(S.held.at(-1)).toBe(true);                       // in flight: a tab switch keeps the engine
    await act(async () => { land(); }); await settle();
    expect(S.held.at(-1)).toBe(false);                      // landed: let go
  });
});

describe("looks and words (S145-EYES 7 and 20)", () => {
  it("7: the tick is a kit button inside the row's margin, and the grade sits under the name, not in a column of its own", async () => {
    const t = await render(<App><PublishList /></App>);
    const tick = byAct(t, "select")[0];
    expect(tick.props.className).toMatch(/^nx-/);                       // the kit's reset: no browser square
    expect(String(tick.props.style.margin || "")).not.toMatch(/-/);     // no negative margin out of the row
    expect(tick.props.style.marginLeft).toBeUndefined();
    expect(tick.props.style.width).toBeGreaterThanOrEqual(44);          // the tap target stays 44 × 44
    expect(tick.props.style.height).toBeGreaterThanOrEqual(44);
    expect(tick.findAll((n) => typeof n.type === "string" && n.props.className === "nx-tick")).toHaveLength(1);
    const grade = byAct(t, "grade")[0];
    let up = grade.parent; while (up && !/nx-row__t/.test(up.props?.className || "")) up = up.parent;
    expect(up).toBeTruthy();
  });

  it("7: Blocked says why; plain words when the record gives no reason", async () => {
    const { blockedLine } = await import("./P23-publish.jsx");
    expect(blockedLine({ state: "blocked", condition: EXC, blockedReason: "Handle already used on Shopify" }, "Runner Grey Sneaker")).toBe("Blocked: Handle already used on Shopify");
    expect(blockedLine({ state: "blocked" }, "Runner Grey Sneaker")).toMatch(/^Blocked: Condition not set/);
    expect(blockedLine(null, "x")).toBe("Blocked: reason not given");
  });

  it("20: Condition and Description read the same grade: no grade → both say so; graded → the description, no hint", async () => {
    const { gradeNow } = await import("./P23-publish-detail.jsx");
    expect(gradeNow({ condition: EXC })).toEqual({ set: true, text: EXC });
    expect(gradeNow({ condition: "Excellent" }).set).toBe(false);
    expect(gradeNow(null).set).toBe(false);
    const t = await render(<App><PublishDetail pid="p1" /></App>);       // p1 has no grade
    expect(byAct(t, "grade-now")).toHaveLength(1);
    expect(all(t)).toMatch(/No grade is chosen yet/);
    expect(all(t)).toMatch(/no grade is chosen\. Set it under Condition/);
    expect(all(t)).not.toMatch(/Pick a condition grade\. The description/);
    const t2 = await render(<App><PublishDetail pid="p2" /></App>);      // p2 is graded Excellent
    expect(byAct(t2, "grade-now")).toHaveLength(0);
    expect(byAct(t2, "description-none")).toHaveLength(0);
    expect(all(t2)).not.toMatch(/No grade is chosen/);
  });
});
