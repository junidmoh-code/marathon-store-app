// ─── P30-network: OPENING ANY OF THE FIVE SCREENS WRITES NOTHING (the real write switch, no mock) ──
// Each screen is mounted with its host, which runs today's lifted hook, over a fake Firebase that answers with
// made-up data and writes down every write, upload and server call. The owner is signed in, so every hook runs
// in full. Nothing may be written: TV backgrounds (which save missing thumbnails when opened) must not even mount.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("firebase/database", async () => (await import("./P30-network-fakefb.js")).db);
vi.mock("firebase/storage", async () => (await import("./P30-network-fakefb.js")).storage);
vi.mock("firebase/auth", async (orig) => ({ ...(await orig()), onAuthStateChanged: (_a, cb) => { cb({ uid: "u1", email: "owner@example.com" }); return () => {}; } }));
vi.mock("firebase/functions", async () => (await import("./P30-network-fakefb.js")).functions);
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: { currentUser: { uid: "u1" } }, app: {} }));
vi.mock("../../config/superAdmins", async (orig) => ({ ...(await orig()), isSuperAdmin: () => true }));
vi.mock("../../utils/tvBackgroundOps", async (orig) => {
  const { log } = await import("./P30-network-fakefb.js");
  return { ...(await orig()), backfillThumbs: async (...a) => { log.push(["backfillThumbs", a[1]?.length]); } };
});
vi.mock("../engine", async (orig) => ({ ...(await orig()), useRoot: () => ({ authUser: { uid: "u1", email: "owner@example.com" } }) }));
vi.mock("../nav", () => ({ useNav: () => ({ pop: () => {}, push: () => {} }), useScreen: () => ({ canBack: true }), NavProvider: ({ children }) => children, ScreenCtx: undefined }));   // the last two: parts/splitview reads them
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, text, right, button, icon, check, red, busy, kind, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, text, right, children, footer);
  return {
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Button: box("Button"), State: box("State"), Warn: ({ text }) => R.createElement("span", null, text), Icon: () => null,
    SkeletonRows: () => null, showToast: () => {}, Sheet: () => null, Alert: () => null,
    Switch: ({ disabled }) => R.createElement("button", { "data-part": "Switch", disabled }),
    SwitchRow: ({ title, disabled }) => R.createElement("button", { "data-part": "SwitchRow", disabled }, title),
    Segmented: ({ label }) => R.createElement("div", { "data-seg": label }),
  };
});

const { log } = await import("./P30-network-fakefb.js");
const H = await import("../hosts/P30-network.jsx");
const { MADE_UP } = await import("../writes");
const SCREENS = {
  "orders.online": [H.OnlineOrdersHost, (await import("./P30-network-online.jsx")).WebsiteOrders],
  "you.network": [H.NetworkHost, (await import("./P30-network.jsx")).NetworkSettings],
  "you.shipping": [H.ShippingHost, (await import("./P30-network-shipping.jsx")).ShippingSettings],
  "you.mirror": [H.MirrorHost, (await import("./P30-network-mirror.jsx")).MirrorFleet],
  "you.screens": [H.ScreensHost, (await import("./P30-network-tv.jsx")).TvScreens],
};
const app = { authUser: { uid: "u1", email: "owner@example.com" }, products: [] };
const mounted = [];
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); log.length = 0; });

describe("opening a P30 screen writes nothing", () => {
  it("the switch is the real one: this is not a made-up-data build", () => { expect(MADE_UP).toBe(false); });

  for (const [key, [Host, Screen]] of Object.entries(SCREENS)) {
    it(`${key}: mounted with its host and today's hook, nothing is written`, async () => {
      let t;
      await act(async () => { t = TestRenderer.create(<><Host app={app} onExit={() => {}} onHeld={() => {}} /><Screen /></>); });
      mounted.push(t);
      for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      expect(log).toEqual([]);
      const s = JSON.stringify(t.toJSON());
      expect(s).not.toContain("For the Owner Only");
      if (key === "you.screens") { expect(s).toContain("Open in the Current App"); expect(s).toContain("Not tested yet"); }
    });
  }
});
