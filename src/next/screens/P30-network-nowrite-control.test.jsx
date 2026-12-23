// ─── P30-network: THE CHECK ABOVE CAN FAIL. With every write job on (as in the made-up-data build), opening TV Ads
// mounts the backgrounds, which make the missing thumbnail at once. P30-network-nowrite.test.jsx must catch exactly this.
// Each screen is mounted with its host, which runs today's lifted hook, over a fake Firebase that answers with
// made-up data and writes down every write, upload and server call. The owner is signed in, so every hook runs
// in full. Nothing may be written: TV backgrounds (which save missing thumbnails when opened) must not even mount.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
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
vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ pop: () => {}, push: () => {} }), useScreen: () => ({ canBack: true }) }));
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
const { TvScreens } = await import("./P30-network-tv.jsx");
const app = { authUser: { uid: "u1", email: "owner@example.com" }, products: [] };

describe("the no-write check can fail", () => {
  it("with every write job on, opening TV Ads makes the missing thumbnail: the fake catches it", async () => {
    expect(MADE_UP).toBe(true);
    let t;
    await act(async () => { t = TestRenderer.create(<><H.ScreensHost app={app} onExit={() => {}} onHeld={() => {}} /><TvScreens /></>); });
    for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(log.map((l) => l[0])).toContain("backfillThumbs");
    act(() => t.unmount());
  });
});
