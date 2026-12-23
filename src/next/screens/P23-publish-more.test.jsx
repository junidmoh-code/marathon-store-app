// ─── P23-publish-more: the display parts the checklist found missing draw what today's screens draw ──
// Made-up items only. Nothing here can write: the parts take values in and draw them.
import { describe, it, expect, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: { currentUser: null } }));
vi.mock("firebase/database", () => ({ ref: () => ({}), get: async () => ({ exists: () => false, val: () => null }), set: async () => {}, update: async () => {}, runTransaction: async () => ({}), onValue: () => () => {} }));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytesResumable: () => ({}), getDownloadURL: async () => "", deleteObject: async () => {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => { throw new Error("never call the server in a test"); } }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ hasPermission: () => false, isSuperAdmin: false }) }));

import { GREEN, RED, AMBER, BLUE_L, GRAY } from "../../components/stock/ui";
import { RECONCILE_MAX_APPLY } from "../../components/shopify/publishShared";
import { AdminLinkRow, MediaBadges, ShopifyLineRow, tickTitle, toneOf } from "./P23-publish-more.jsx";

const draw = (el) => { let r; act(() => { r = TestRenderer.create(el); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());
const has = (r, id) => r.root.findAll((n) => n.props?.["data-testid"] === id && typeof n.type === "string").length > 0;

describe("MediaBadges (C323, today's Thumb words)", () => {
  it("marks the first photo PRIMARY and nothing else", () => {
    const r = draw(<MediaBadges item={{ id: "a", type: "photo" }} index={0} line={null} />);
    expect(has(r, "badge-primary")).toBe(true);
    expect(has(r, "badge-video")).toBe(false);
    expect(has(r, "badge-too-big")).toBe(false);
  });
  it("a later video: VIDEO with its length, not primary", () => {
    const r = draw(<MediaBadges item={{ id: "v", type: "video", durationMs: 12000 }} index={2} line={{ text: "on Shopify", color: GREEN }} />);
    expect(has(r, "badge-primary")).toBe(false);
    expect(text(r)).toContain("VIDEO 0:12");
    expect(has(r, "badge-too-big")).toBe(false);
  });
  it("a video Shopify refuses: NOT ON SHOPIFY", () => {
    const r = draw(<MediaBadges item={{ id: "v", type: "video" }} index={1} line={{ text: "too long", color: AMBER, tooBig: true }} />);
    expect(text(r)).toContain("NOT ON SHOPIFY");
    expect(text(r)).toContain("▶ VIDEO");
    // At 320 wide the 84px tile cannot hold it on one line: it wraps, at the kit's smallest size, and names itself in full.
    const badge = r.root.findAll((n) => n.props["data-testid"] === "badge-too-big")[0];
    expect(badge.props.className).toMatch(/nx-mtag--wrap/);
    expect(badge.props.className).toMatch(/nx-mtag--fit/);
    expect(badge.props.title).toBe("Not on Shopify");
  });
});

describe("ShopifyLineRow (C323, today's coloured Shopify line)", () => {
  it("draws nothing without a line", () => {
    expect(draw(<ShopifyLineRow line={null} />).toJSON()).toBe(null);
  });
  it("keeps today's colour as a kit tone", () => {
    expect(toneOf(GREEN)).toBe("nx-green");
    expect(toneOf(RED)).toBe("nx-red");
    expect(toneOf(AMBER)).toBe("nx-amber");
    expect(toneOf(BLUE_L)).toBe("nx-amber");
    expect(toneOf(GRAY)).toBe("nx-l2");
    const r = draw(<ShopifyLineRow line={{ text: "Shopify could not process it", color: RED }} />);
    expect(text(r)).toContain("Shopify could not process it");
    expect(text(r)).toContain("nx-red");
  });
});

describe("tickTitle (C329, today's checkbox title)", () => {
  it("the blocker first, then the cap, else nothing", () => {
    expect(tickTitle(null)).toBe(undefined);
    expect(tickTitle({ blocker: "no condition grade", atCap: true, selected: false })).toBe("no condition grade");
    expect(tickTitle({ blocker: null, atCap: true, selected: false })).toBe(`Selection is capped at ${RECONCILE_MAX_APPLY} per batch`);
    expect(tickTitle({ blocker: null, atCap: true, selected: true })).toBe(undefined);
    expect(tickTitle({ blocker: null, atCap: false, selected: false })).toBe(undefined);
  });
});

describe("AdminLinkRow (C324, link only on a live listing)", () => {
  it("nothing when not live or no link", () => {
    expect(draw(<AdminLinkRow live={false} url="https://example.test/admin/1" />).toJSON()).toBe(null);
    expect(draw(<AdminLinkRow live url={null} />).toJSON()).toBe(null);
  });
  it("live: opens the admin link in a new tab", () => {
    const open = vi.fn(); const was = globalThis.window?.open;
    globalThis.window = globalThis.window || {}; globalThis.window.open = open;
    const r = draw(<AdminLinkRow live url="https://example.test/admin/1" />);
    act(() => { r.root.find((n) => n.props?.["data-act"] === "shopify-admin" && n.type === "button").props.onClick(); });
    expect(open).toHaveBeenCalledWith("https://example.test/admin/1", "_blank", "noreferrer");
    globalThis.window.open = was;
  });
});
