// P17-policy gap (S145A help): the Merge row always opens today's app where this product's own Merge is (its "⋯" on
// the Order screen), whether or not the new app has a merge screen. It never writes, never reads and creates no request.
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const leave = vi.fn();
const shop = { held: false };
const SCREENS = {};
vi.mock("../registry", () => ({ SCREENS, openOldApp: () => { throw new Error("must leave through useLeave"); } }));
// lead-exits: leaving for today's app goes through useLeave (a cart in hand holds it); R2 F1.
vi.mock("./lead-exits.js", () => ({ CART_FIRST: "Place the order or empty the cart first.", useLeave: () => ({ held: shop.held, leave: (...a) => leave(...a) }) }));
const root = { app: null };
const canOpenOrder = (yes) => ({ access: { canOpen: (k) => yes && k === "shop.browse" } });
vi.mock("../engine", () => ({ useRoot: () => root.app }));
vi.mock("../kit", () => ({ Row: ({ title, sub, onClick, disabled, button, ...p }) => <button type="button" onClick={onClick} disabled={disabled} data-sub={sub || ""} {...p}>{title}</button> }));

const { MergeRow } = await import("./P17-gap-merge.jsx");
const product = { id: "p-made-up-1", name: "Made Up Runner" };
const draw = (props) => { let r; act(() => { r = create(<MergeRow product={product} {...props} />); }); return r; };
const btn = (r) => r.root.findByType("button");

beforeEach(() => { leave.mockReset(); shop.held = false; delete SCREENS["stock.duplicates.merge"]; root.app = canOpenOrder(true); });

describe("P17 gap: Merge into another product", () => {
  it("opens today's app on the Order screen, where this product's ⋯ holds Merge", () => {
    const onClose = vi.fn();
    const r = draw({ onClose });
    expect(btn(r).props.disabled).toBe(false);
    expect(btn(r).props["data-sub"]).toMatch(/^Open in the Current App/);
    act(() => btn(r).props.onClick());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledWith("shop.browse");
  });
  it("still opens today's app when the new app has a merge screen registered", () => {
    SCREENS["stock.duplicates.merge"] = { title: "Merge" };
    const r = draw({});
    act(() => btn(r).props.onClick());
    expect(leave).toHaveBeenCalledWith("shop.browse");
    expect(leave).not.toHaveBeenCalledWith("stock.duplicates");
  });
  it("is not drawn for someone who cannot open today's Order screen (a stock admin without Store Assistant)", () => {
    root.app = canOpenOrder(false);
    const r = draw({});
    expect(r.toJSON()).toBeNull();
    expect(r.root.findAllByType("button")).toHaveLength(0);
    expect(leave).not.toHaveBeenCalled();
  });
  it("is not drawn while the app is not there yet", () => {
    root.app = null;
    expect(draw({}).toJSON()).toBeNull();
  });
  it("is off while a cart or an order is in hand, says why, and a tap does not leave", () => {
    shop.held = true;
    const onClose = vi.fn();
    const r = draw({ onClose });
    expect(btn(r).props.disabled).toBe(true);
    expect(btn(r).props["data-sub"]).toBe("Place the order or empty the cart first.");
    act(() => btn(r).props.onClick());
    expect(leave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
  it("never calls openOldApp itself", () => {
    const code = fs.readFileSync(path.join(__dirname, "P17-gap-merge.jsx"), "utf8").replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/openOldApp\s*\(/);
    expect(code).toMatch(/const \{ held, leave \} = useLeave\(\);/);
  });
  it("is held while the sheet is busy, as today", () => {
    expect(btn(draw({ busy: true })).props.disabled).toBe(true);
  });
  it("has no write, no read, no request, no switch and no new-app merge screen", () => {
    const src = fs.readFileSync(path.join(__dirname, "P17-gap-merge.jsx"), "utf8");
    const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
    expect(code).not.toMatch(/firebase|httpsCallable|\bset\(|\bupdate\(|\bget\(|onValue|__qa|writeSwitch|mayWrite|PASSED|refill_requests|stock_targets|placeRefillRequests|[Rr]equest\(|nav\.push|stock\.duplicates/);
  });
});
