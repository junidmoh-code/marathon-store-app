// P17-policy gap (S145A help): the Merge row is never a dead button. Without a merge screen it opens today's app on
// Duplicates; with one it opens that screen. It never writes and never reads.
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, create } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const push = vi.fn(), openOldApp = vi.fn();
const SCREENS = {};
vi.mock("../nav", () => ({ useNav: () => ({ push }) }));
vi.mock("../registry", () => ({ SCREENS, openOldApp: (...a) => openOldApp(...a) }));
vi.mock("../kit", () => ({ Row: ({ title, sub, onClick, disabled, button, ...p }) => <button type="button" onClick={onClick} disabled={disabled} data-sub={sub || ""} {...p}>{title}</button> }));

const { MergeRow } = await import("./P17-gap-merge.jsx");
const product = { id: "p-made-up-1", name: "Made Up Runner" };
const draw = (props) => { let r; act(() => { r = create(<MergeRow product={product} {...props} />); }); return r; };
const btn = (r) => r.root.findByType("button");

beforeEach(() => { push.mockReset(); openOldApp.mockReset(); delete SCREENS["stock.duplicates.merge"]; });

describe("P17 gap: Merge into another product", () => {
  it("opens today's app on Duplicates while the new app has no merge screen", () => {
    const onClose = vi.fn();
    const r = draw({ onClose });
    expect(btn(r).props.disabled).toBe(false);
    expect(btn(r).props["data-sub"]).toBe("Open in the Current App");
    act(() => btn(r).props.onClick());
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(openOldApp).toHaveBeenCalledWith("stock.duplicates");
    expect(push).not.toHaveBeenCalled();
  });
  it("opens the new merge screen with the product once it exists", () => {
    SCREENS["stock.duplicates.merge"] = { title: "Merge" };
    const r = draw({});
    act(() => btn(r).props.onClick());
    expect(push).toHaveBeenCalledWith("stock.duplicates.merge", { productId: "p-made-up-1", title: "Made Up Runner" });
    expect(openOldApp).not.toHaveBeenCalled();
  });
  it("is held while the sheet is busy, as today", () => {
    expect(btn(draw({ busy: true })).props.disabled).toBe(true);
  });
  it("has no write and no read in it", () => {
    const src = fs.readFileSync(path.join(__dirname, "P17-gap-merge.jsx"), "utf8");
    expect(src).not.toMatch(/firebase|httpsCallable|\bset\(|\bupdate\(|\bget\(|onValue|__qa|writeSwitch/);
  });
});
