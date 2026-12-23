// Missing layby parcels: counted beside today's own banner, and the list says what today's list says.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const h = vi.hoisted(() => ({ screens: {}, push: null }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: null }, functions: {}, app: {} }));
vi.mock("./index", () => ({ SCREEN_COMPONENTS: h.screens }));
vi.mock("../nav", () => ({ useNav: () => ({ push: (...a) => h.push(...a) }) }));
vi.mock("../kit", () => ({ Group: ({ header, children }) => <section>{header}{children}</section>, Row: ({ title, sub, value, onClick, ...p }) => <button onClick={onClick} data-act={p["data-act"]}>{title}|{sub}|{value}</button>,
  Sheet: ({ open, children }) => (open ? <section data-sheet="">{children}</section> : null), State: ({ title }) => <p>{title}</p> }));
const { default: LaybyTab, LaybyExceptionsBanner } = await import("../../components/layby/LaybyTab.jsx");
const { MissingParcels, answered, missingParcels, missingText } = await import("./lead-frame-layby.jsx");

const NOW = Date.parse("2026-12-23T10:00:00Z"), HOUR = 3600000, iso = (ms) => new Date(NOW + ms).toISOString();
const parcel = (key, over = {}) => ({ key, laybyId: key, invoiceNo: `L-${key}`, status: "inTransitToStorage", storageHub: "hub1", originStore: "trophy", createdBy: "Testing Person", customerName: "Testing Customer", createdAt: iso(-30 * HOUR), scanDeadline: iso(-6 * HOUR), ...over });
const laybys = [parcel("1"), parcel("2", { scanDeadline: iso(0) }), parcel("3", { scanDeadline: iso(1) }), parcel("4", { scanDeadline: null }), parcel("5", { status: "inStorage" }), parcel("6", { storageHub: "hub2" }), parcel("7", { storageHub: undefined })];
const hub = (over) => ({ selectedHub: "hub1", laybys, nowTick: NOW, setLaybySub: vi.fn(), ...over });
const open = []; const draw = (el) => { let t; act(() => { t = create(el); }); open.push(t); return t; };
const words = (t) => { const walk = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(walk).join("") : walk(n.children)); return walk(t.toJSON()); };
beforeEach(() => { h.push = vi.fn(); delete h.screens["orders.layby"]; });
afterEach(() => { while (open.length) { const t = open.pop(); act(() => t.unmount()); } });

describe("missing layby parcels (A074, C233)", () => {
  it.each([["hub1", laybys], ["hub2", laybys], ["hub3", laybys], ["hub1", []], ["hub1", undefined]])("%s: the number is today's banner's", (selectedHub, list) => {
    const old = words(draw(<LaybyExceptionsBanner laybys={list} selectedHub={selectedHub} nowMs={NOW} />)); const n = missingParcels(hub({ selectedHub, laybys: list })).length;
    expect(n).toBe(old ? Number(old.match(/^\d+/)[0]) : 0); const mine = draw(<MissingParcels H={hub({ selectedHub, laybys: list })} />);
    expect(words(mine)).toContain(n ? `${n} Layby Parcel${n > 1 ? "s" : ""} Missing` : list?.length ? "None missing in transit" : "Missing parcels show here");
    expect(!!mine.root.findByType("button").props.onClick).toBe(n > 0);
  });
  it("says that none is missing only once the answer is known: an empty list is also what loading and a refusal give", () => {
    expect([[], undefined, [parcel("5", { status: "inStorage" })]].map((l) => answered(hub({ laybys: l })))).toEqual([false, false, true]);
    for (const l of [[], undefined]) expect(words(draw(<MissingParcels H={hub({ laybys: l })} />))).not.toMatch(/none|no parcels/i);
    expect(words(draw(<MissingParcels H={hub({ laybys: [parcel("5", { status: "inStorage" })] })} />))).toContain("None missing in transit");
  });
  it("finds parcels to test with, and nothing at hubC", () => {
    expect(missingParcels(hub()).length).toBeGreaterThan(1); expect(missingParcels(hub({ selectedHub: "hubC" }))).toEqual([]); expect(draw(<MissingParcels H={hub({ selectedHub: "hubC" })} />).toJSON()).toBeNull();
    expect([missingText(0, false), missingText(0, true), missingText(1, true), missingText(2, true)]).toEqual(["Missing parcels show here", "No parcels missing", "1 parcel missing in transit, find it today", "2 parcels missing in transit, find them today"]);
  });
  it("opens its own list while the Layby screen is not drawn, with every fact of today's list", async () => {
    const H = hub(), t = draw(<MissingParcels H={H} />); await act(async () => { await t.root.findByType("button").props.onClick(); }); const mine = words(t);
    const old = words(draw(<LaybyTab selectedHub="hub1" laybys={laybys} pulls={[]} nowMs={NOW} initialSub="exceptions" />));
    for (const l of missingParcels(H)) { expect(old).toContain(l.invoiceNo); expect(mine).toContain(l.invoiceNo); }
    for (const w of ["overdue 6h", "Testing Person", "Testing Customer", "30h ago", "1d ago"].filter((x) => old.includes(x))) expect(mine).toContain(w);
    expect(old).toContain("overdue 6h"); expect(h.push).not.toHaveBeenCalled(); expect(H.setLaybySub).not.toHaveBeenCalled();
  });
  it("opens the Layby screen on its missing half once that is drawn, as today's banner does", async () => {
    h.screens["orders.layby"] = () => null; const H = hub(), t = draw(<MissingParcels H={H} />); await act(async () => { await t.root.findByType("button").props.onClick(); });
    expect(H.setLaybySub).toHaveBeenCalledWith("exceptions"); expect(h.push).toHaveBeenCalledWith("orders.layby");
  });
});
