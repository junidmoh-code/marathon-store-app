// Central's Source screen without the Marathon and Trophy tabs (Junid, 5 Dec
// 2026, S27-HUBMOVE): "Remove the Marathon and Trophy refill tabs from
// Central's Source screen, so Central only sees Hub 1, Hub 2, Hub 3, Pine and
// Concrete refills. Keep website orders (like #2715-EX) visible on Central,
// with their own section."
//
// Website orders never listed on the Marathon / Trophy tabs: a shop tab listed
// only first-batch legs and Central-sourced engine rows (sourceQueueLists), and
// a website order's Central request is a manual online_escalation row to a HUB.
// Central sees website orders in the "Website orders" strip mounted above every
// tab, and the escalation rows on the Hub 1 / Hub 2 tabs. Both are pinned here.
import { appSource } from "./testing/appSource.cjs";
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";

globalThis.window = globalThis.window || { matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
globalThis.document = globalThis.document || { addEventListener() {}, removeEventListener() {}, activeElement: null };

vi.mock("./firebase", () => ({ functions: {}, database: {}, auth: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => ({ data: { ok: true } }) }));
vi.mock("firebase/database", () => ({ getDatabase: () => ({}), ref: (_d, p) => ({ path: p }), get: async () => ({ val: () => null }) }));

const { sourceTabsFor, sourceTabKeys } = await import("./utils/sectionRouting");
const { SEED_REGISTRY, canSeeLocation } = await import("./utils/networkRegistry");
const { sourceQueueLists, countsTowardSourceQueue } = await import("./components/stock/firstBatchCore");
const { default: WebsiteOrdersStrip } = await import("./pages/DisplayChecks/WebsiteOrdersStrip.jsx");

const APP = appSource();
const code = (src) => src.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const SOURCE = (() => {
  const i = APP.indexOf("function SourceView(");
  const j = APP.indexOf("\nfunction ", i + 1);
  return code(APP.slice(i, j));
})();
const see = (sections) => (loc) => canSeeLocation(SEED_REGISTRY, sections, loc);

describe("Central's Source tabs: Hub 1, Hub 2, Hub 3, Pine, Concrete — no Marathon, no Trophy", () => {
  it("an account that sees both sections gets exactly those five lanes, then Refill History", () => {
    const tabs = sourceTabsFor(SEED_REGISTRY, see([1, 2]));
    expect(tabs.map((t) => t.label)).toEqual(["Hub 1 Refill", "Hub 2 Refill", "Hub 3 Refill", "Pine", "Concrete", "Refill History"]);
    expect(tabs.map((t) => t.loc)).toEqual(["hub1", "hub2", "hub3", "marathon-pine", "concrete", null]);
  });
  it("no viewer, and no push deep link, can reach a Marathon or Trophy tab", () => {
    for (const tabs of [sourceTabsFor(SEED_REGISTRY, see([2])), sourceTabsFor(SEED_REGISTRY, null)]) {
      expect(tabs.map((t) => t.loc)).not.toEqual(expect.arrayContaining(["marathon-pe"]));
      expect(tabs.map((t) => t.loc)).not.toEqual(expect.arrayContaining(["trophy"]));
    }
    const keys = sourceTabKeys(SEED_REGISTRY);
    for (const k of ["trophy", "marathonpe", "loc:trophy", "loc:marathon-pe"]) expect(keys).not.toContain(k);
  });
  it("SourceView draws its tabs from that list and mounts no shop lane for Marathon / Trophy", () => {
    expect(SOURCE).toContain("sourceTabsFor(srcNet, canSeeSrc)");
    expect(SOURCE).not.toMatch(/SOURCE_SHOP_/);
    expect(SOURCE).not.toMatch(/"(trophy|marathon-pe)"/);
  });
});

describe("website orders stay visible on Central, in their own section", () => {
  it("the Website orders strip is mounted ABOVE the tab panes — shown whichever tab is open", () => {
    const strip = SOURCE.indexOf('<ShelfChecksPanel loc="central" stripOnly />');
    const panes = SOURCE.indexOf("<KeepAlivePanes activeKey={tab}>");
    expect(strip).toBeGreaterThan(-1);
    expect(panes).toBeGreaterThan(strip);
  });
  it("the strip, as Central sees it, is headed \"Website orders\" and shows the order code (#2715-EX)", async () => {
    const row = { key: "online__2715__0", checkId: "C1", productId: "p1", productName: "Essentials Tee Olive", size: "M", qty: 1,
                  status: "open", kind: "online_pick", orderNumber: "2715-EX", orderId: "2715", lineIndex: 0 };
    let tree;
    await act(async () => { tree = TestRenderer.create(<WebsiteOrdersStrip store="central" rows={[row]} central />); });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain("Website orders");
    expect(text).toContain("#2715-EX");
    expect(text).toContain("Found");
  });
  it("a website order's Central request (online_escalation → a hub) still lists and counts on that hub's tab", () => {
    const esc = { productId: "p1", size: "M", qty: 1, requestingLocation: "hub2", status: "open",
                  createdFrom: { manual: true, source: "central", via: "online_escalation", ref: "#2715-EX" }, onlineRef: "#2715-EX" };
    expect(sourceQueueLists(esc)).toBe(true);
    expect(countsTowardSourceQueue(esc)).toBe(true);
    // …and it was never a Marathon / Trophy tab row: a shop tab listed first-batch and Central engine rows only.
    expect(sourceQueueLists({ ...esc, requestingLocation: "marathon-pe" }, new Set(["marathon-pe", "trophy"]))).toBe(false);
  });
});
