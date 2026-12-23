import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { keepOrder, useHeldOrder, useOrderAnswered } from "./shoplist";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const P = (ids) => ids.split("").map((id) => ({ id }));
const S0 = (over = {}) => ({ effectiveShop: "pe", mode: "sneaker", deferredSearch: "", splitOn: false, lastOrders: [], popularItems: [], sneakerHubsOfShop: ["hub1"], sneakerCellsOf: () => ({ settled: true }), photoGrid: P("abc"), ...over });
let seen;
const List = ({ S, active = true }) => { const ok = useOrderAnswered(S), list = useHeldOrder(S, ok, active); seen = ok ? list.map((p) => p.id).join("") : "waiting"; return null; };
let r;
const show = (S, active) => act(() => { if (r) r.update(<List S={S} active={active} />); else r = create(<List S={S} active={active} />); });
beforeEach(() => { vi.useFakeTimers(); r = null; });
afterEach(() => { act(() => r?.unmount()); vi.useRealTimers(); });

describe("when the list may be drawn", () => {
  it("waits for the hubs, the stock and the popular shoes", () => {
    show(S0({ sneakerHubsOfShop: [] })); expect(seen).toBe("waiting");
    show(S0({ sneakerCellsOf: () => ({ settled: false }) })); expect(seen).toBe("waiting");
    show(S0({ popularItems: null })); expect(seen).toBe("waiting");
    show(S0()); expect(seen).toBe("abc");
  });
  it("never waits longer than a second", () => {
    const late = S0({ sneakerCellsOf: () => ({ settled: false }) });
    show(late); act(() => vi.advanceTimersByTime(999)); expect(seen).toBe("waiting");
    act(() => vi.advanceTimersByTime(1)); expect(seen).toBe("abc");
  });
  it("does not wait for a hub that failed, or for popular shoes in clothing", () => {
    show(S0({ mode: "clothing", popularItems: null, sneakerCellsOf: () => ({ error: true }) })); expect(seen).toBe("abc");
  });
});

describe("once it is on the screen", () => {
  it("late stock does not move a row", () => {
    show(S0({ sneakerCellsOf: () => ({ settled: false }) })); act(() => vi.advanceTimersByTime(1000));
    show(S0({ photoGrid: P("bca") })); expect(seen).toBe("abc");
  });
  it("a product that goes leaves, a new one stands at the end", () => {
    show(S0()); show(S0({ photoGrid: P("dca") })); expect(seen).toBe("acd");
    show(S0({ photoGrid: P("dbca") })); expect(seen).toBe("acdb");
  });
  it("rows carry the newest product, not the one first drawn", () => {
    const now = [{ id: "b", price: 2 }, { id: "a", price: 3 }];
    expect(keepOrder(now, ["a", "b"])).toEqual([{ id: "a", price: 3 }, { id: "b", price: 2 }]);
  });
  it.each([["search", { deferredSearch: "x" }], ["shop", { effectiveShop: "trophy" }], ["an order placed", { lastOrders: [{ id: "001" }] }], ["the price search", { splitOn: true }]])("takes a fresh order after: %s", (_, over) => {
    show(S0()); show(S0({ photoGrid: P("cab"), ...over })); expect(seen).toBe("cab");
  });
  it("closing the note of a placed order moves nothing", () => {
    show(S0({ lastOrders: [{ id: "001" }] })); show(S0({ photoGrid: P("cab") })); expect(seen).toBe("abc");
  });
  it("takes a fresh order when the screen was away", () => {
    show(S0()); show(S0({ photoGrid: P("cab") }), false); show(S0({ photoGrid: P("cab") }), true); expect(seen).toBe("cab");
  });
});
