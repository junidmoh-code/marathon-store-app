// A027: "Names to Review" on AI Studio's stats uses TODAY's hook (engine/core useNameProposals, the real code), whose one
// shared listener is subscribeLivePath("aiAssistant/nameProposals"). Here subscribeLivePath is a spy: the test shows it
// subscribes when the stats mount, unsubscribes when they unmount (AI Studio closed), and the count is today's rule.
// No firebase is reached; made-up data only.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

const L = vi.hoisted(() => ({ subs: [], unsubs: 0, push: [], canOpen: true }));
vi.mock("../../firebase", () => ({ app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, googleProvider: {}, auth: { currentUser: null, onAuthStateChanged: () => () => {} } }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: null }) }));
vi.mock("firebase/database", async (orig) => {
  const real = await orig(), stub = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === "function" ? () => ({}) : real[k];
  return { ...stub, ref: (_d, path) => ({ path }), onValue: () => () => {} };
});
vi.mock("../../utils/sharedLiveRead", () => ({
  subscribeLivePath: (path, cb) => { const s = { path, cb }; L.subs.push(s); return () => { L.unsubs += 1; s.gone = true; }; },
  subscribeLiveQuery: () => () => {}, childQueryKey: () => "",
}));
vi.mock("../engine", () => ({ useRoot: () => ({ access: { canOpen: () => L.canOpen } }) }));
vi.mock("../nav", () => ({ useNav: () => ({ push: (k) => L.push.push(k) }) }));
vi.mock("../registry", () => ({ SCREENS: { "products.names": {} } }));
vi.mock("../kit", async () => {
  const R = await import("react");
  return {
    Group: ({ children }) => R.createElement("div", null, children),
    Row: ({ title, value, onClick, ...p }) => R.createElement(onClick ? "button" : "div", { "data-act": p["data-act"], onClick }, title, " ", value),
  };
});

const { StudioStats } = await import("./P22-photos-studio-stats.jsx");
const names = () => L.subs.filter((s) => s.path === "aiAssistant/nameProposals");
const row = (t) => t.root.findAll((n) => n.type === "button" && n.props["data-act"] === "names-to-review")[0];

beforeEach(() => { L.subs = []; L.unsubs = 0; L.push = []; L.canOpen = true; });

describe("A027 Names to Review: today's shared listener, only while AI Studio's stats are on screen", () => {
  it("subscribes once on mount and unsubscribes on unmount", () => {
    let t; act(() => { t = TestRenderer.create(<StudioStats photos={0} />); });
    expect(names().length).toBe(1);
    expect(L.unsubs).toBe(0);
    act(() => { t.unmount(); });
    expect(L.unsubs).toBe(1);
    expect(names()[0].gone).toBe(true);
  });
  it("counts as today's pendingNames: every entry not approved and not rejected; nothing before data comes", () => {
    let t; act(() => { t = TestRenderer.create(<StudioStats photos={0} />); });
    expect(JSON.stringify(t.toJSON())).toContain("Names to Review");
    expect(row(t).children.join("")).toContain("0");
    act(() => { names()[0].cb({ val: () => ({ a: { status: "pending" }, b: { status: "approved" }, c: { status: "rejected" }, d: {}, e: null, f: { status: "error" } }) }); });
    expect(row(t).children.join("")).toContain("3");     // a, d, f
    act(() => { names()[0].cb({ val: () => null }); });
    expect(row(t).children.join("")).toContain("0");
    act(() => { t.unmount(); });
  });
  it("a tap opens Name Clean-up (products.names); no button for someone who may not open it", () => {
    let t; act(() => { t = TestRenderer.create(<StudioStats photos={0} />); });
    act(() => { row(t).props.onClick(); });
    expect(L.push).toEqual(["products.names"]);
    act(() => { t.unmount(); });
    L.canOpen = false;
    act(() => { t = TestRenderer.create(<StudioStats photos={0} />); });
    expect(row(t)).toBeUndefined();
    act(() => { t.unmount(); });
  });
});
