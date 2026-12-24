// P09-intake: with the one write switch as it is outside the made-up-data build (no mock of ../writes), every
// write job of the package is off: its button is disabled with "Not tested yet", and its handler writes nothing.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { draw, fakePage } from "./P09-intake-testkit";

const D = vi.hoisted(() => ({ calls: [], data: {}, log: [] }));
vi.mock("react-dom", async (orig) => ({ ...(await orig()), createPortal: (node) => node }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, auth: { currentUser: { uid: "u1" }, onAuthStateChanged: (cb) => { cb({ uid: "u1" }); return () => {}; } } }));
vi.mock("../../device/deviceStamp", () => ({ deviceStamp: () => ({ deviceId: "d1" }) }));
vi.mock("firebase/database", () => {
  const at = (p) => p.split("/").filter(Boolean).reduce((n, k) => (n == null ? null : n[k] ?? null), D.data);
  return {
    ref: (_db, path = "") => ({ path }), query: (r) => r, orderByKey: () => null, limitToLast: () => null,
    onValue: (r, cb) => { cb({ val: () => at(r.path) }); return () => {}; },
    update: async (r, v) => { D.log.push({ path: r.path, v }); },
  };
});
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => async (data) => { D.log.push({ name, data }); return { data: {} }; } }));
vi.mock("../../components/stock/useStock", () => ({ useStockCells: () => ({ "marathon-pe": { c1: { M: { qty: 2 } } } }), useStockTargets: () => ({ hub1: {} }), useEngineConfig: () => ({}) }));
vi.mock("../../utils/useNetwork", () => ({ useNetwork: () => ({ registry: undefined }) }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ isSuperAdmin: true, permRecord: {} }) }));
vi.mock("../../components/stock/introduceExistingCore", async (orig) => ({ ...(await orig()), migrateToEngine: async (...a) => { D.calls.push(a); return {}; } }));
vi.mock("../nav", () => ({ useNav: () => ({ stacks: {}, tab: "stock", scrollers: new Map(), pop() {} }), useScreen: () => ({ id: "t", canBack: false, active: true }) }));
vi.mock("./shared", () => ({ ProductPic: () => null }));
vi.mock("../parts", () => ({ CurrentAppRow: () => null }));   // its own test: parts/currentapp.test.jsx
vi.mock("../engine", () => ({ createHost: (f) => ({ Host: () => null, use: () => f({ app: { products: [{ id: "c1", name: "Tee", productType: "clothing", sizes: ["M"] }] }, onHeld: () => {} }) }) }));

// The keys are on in P09-intake-tested.js now; this file keeps showing the off path, through the real switch with nothing
// passed (not a mock of ../writes), so the buttons and handlers still prove they hold while a key is off.
vi.mock("./P09-intake-tested", async () => { const { writeSwitch } = await import("../writes"); return { PASSED: {}, mayWrite: writeSwitch({}) }; });

fakePage();
const { MADE_UP } = await import("../writes");
const { mayWrite } = await import("./P09-intake-tested");
const { IntroduceProducts } = await import("./P09-intake.jsx");
const { IntakeSheet } = await import("./P09-intake-sheet.jsx");
const NOW = Date.now(), by = { uid: "u1" };

describe("while a key is off, every P09 write job holds (off path, nothing passed)", () => {
  it("the keys passed, and nothing else", async () => {
    const real = await vi.importActual("./P09-intake-tested");
    expect(Object.keys(real.PASSED)).toEqual(["introduce"]);
    for (const k of ["choose", "confirm", "cancel", "leave", "putback-ok", "notice-ok"]) expect(real.mayWrite(k), k).toBe(false);
    expect(real.mayWrite("anything else")).toBe(false);
  });
  it("the switch itself", () => {
    expect(MADE_UP).toBe(false);
    for (const k of ["introduce", "choose", "confirm", "cancel", "leave", "putback-ok", "notice-ok"]) expect(mayWrite(k), k).toBe(false);
  });
  it("Introduce: off, says so, and writes nothing", async () => {
    const S = await draw(<IntroduceProducts />);
    const b = S.find((p) => p["data-act"] === "introduce");
    expect(b.props.disabled).toBe(true);
    await S.tap(b);
    expect(S.text()).toContain("Not tested yet");
    expect(D.calls).toEqual([]);
    await S.done();
  });
  it("the pop-up: stores, sizes and the put-back OK are off, say so, and write nothing", async () => {
    const recs = {
      ask: { kind: "sneaker", flow: "division", status: "ask", name: "Shoe", by, at: NOW },
      take: { kind: "sneaker", status: "pending", name: "Shoe", by, at: NOW, steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } } },
      putBack: { kind: "sneaker", status: "done", name: "Shoe", by, at: NOW, steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } }, done: { hub1: { 8: { qty: 1, at: NOW - 600000 } } } },
      notice: { kind: "clothing", status: "nothing", notice: "Nothing here.", name: "Tee", by, at: NOW, steps: { s1: { loc: "hub1", lines: { 8: { size: "8", qty: 2 } } } } },
    };
    const taps = { ask: ["data-shop", "data-shop"], take: ["data-confirm"], putBack: ["data-put-back-ok"], notice: ["data-notice-ok"] };
    for (const [k, rec] of Object.entries(recs)) {
      D.data = { settings: { autosolve: { intake: { p1: rec } } } }; D.log = [];
      const S = await draw(<IntakeSheet />);
      for (const attr of taps[k]) {
        const b = S.find((p) => p[attr] !== undefined && typeof p.onClick === "function");
        expect(b, `${k} ${attr}`).toBeTruthy();
        expect(b.props.disabled, `${k} ${attr}`).toBe(true);
        await S.tap(b);
      }
      expect(S.text(), k).toContain("Not tested yet");
      expect(D.log, k).toEqual([]);
      await S.done();
    }
  });
});
