// P07-restock screen: draws what the hosts give it; writing buttons are off ("Not tested yet") outside a made-up build.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ S: null, Q: null, chosen: [], on: true }));
vi.mock("../hosts/P07-restock", () => ({ useSource: () => h.S, useQueue: () => h.Q }));
vi.mock("../hosts/P07-restock-glue", () => ({ chooseLine: (S, hub, val) => h.chosen.push([hub, val]) }));
vi.mock("../hosts/P07-restock-queue", () => ({
  SENDING_MSG: "Sending…", isProblemMsg: (m) => /fail/i.test(m || ""), fmtSaDateTime: () => "23 Dec 10:00",
  useSupplyPanel: () => ({ sources: [], avail: {}, busy: false, pick: null, setPick() {}, q: 1, cap: 1, wantQty: 1, destLabel: "Hub 2", confirm() {}, setQty() {}, err: null, willNotDeduct: false, locationsReg: [] }),
}));
vi.mock("../../components/stock/locations", () => ({ labelFor: (id) => id }));
vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (x) => x }));
vi.mock("../nav", async (real) => ({ ...(await real()), useNav: () => ({ push: vi.fn() }), useScreen: () => ({ top: true, active: true }) }));
vi.mock("../registry", () => ({ SCREENS: {} }));
// The one write switch, mocked: h.on stands for a passed job (or the made-up build). The real one is checked below.
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => h.on }));
vi.mock("../engine", () => ({ useShop: () => null, shopNow: () => null, useRoot: () => ({ products: [] }) }));
vi.mock("./shared", () => ({ ProductPic: () => null, useGrow: (n) => [n, null] }));
vi.mock("./P10-moves.jsx", () => ({ ShelfChecksRow: () => null }));
vi.mock("../kit", () => {
  const Pass = ({ children }) => <>{children}</>;
  return {
    Page: ({ title, context, under, children }) => <div data-page={title}>{context}{under}{children}</div>,
    Group: ({ header, footer, children }) => <section>{header}{children}{footer}</section>,
    Row: ({ title, sub, right, onClick }) => <div onClick={onClick}>{title}{sub}{right}</div>,
    Menu: ({ items, label, children }) => <div data-menu={label}>{children}{items.map((i) => <button key={i.key} data-item={i.key} onClick={i.onClick}>{i.text}</button>)}</div>,
    Segmented: ({ options, onChange, label }) => <div data-seg={label}>{options.map(([v, t, n]) => <button key={v} data-seg-item={v} onClick={() => onChange(v)}>{t}{n}</button>)}</div>,
    SkeletonRows: () => <div data-loading="" />, State: ({ title }) => <div>{title}</div>, Warn: ({ text }) => <span>{text}</span>,
    Icon: () => null, Button: Pass, Sheet: Pass, Stepper: () => null, NavRow: ({ title }) => <div>{title}</div>,
  };
});

import { Restock, fulfilKey } from "./P07-restock";

const row = { rowKey: "r1", productId: "p1", size: "9", origin: "request" };
let line;
function makeQ(over = {}) {
  return {
    tab: "clothing", dest: "hub2", mode: "sneakers", byId: new Map(), now: Date.now(), statusText: "1 to pick",
    hasDetail: false, detailOpen: false, stable: { newCount: 0 }, viewingOnly: false, releaseErr: null,
    drawCards: [{ drawKey: "c1", productName: "Made-up Shoe", oldestMs: Date.now(), lines: [{ key: "l1", gone: false, item: { row } }] }],
    shadows: [], completedSale: [], groupedWaiting: [], covered: [], cappedSale: { covered: [] },
    lineFor: () => line, goneUndo: () => null, goneLabel: () => "", ...over,
  };
}
const draw = () => { let r; act(() => { r = create(<Restock />); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());
const act_ = (r, sel) => r.root.find((n) => n.type === "button" && n.props["data-act"] === sel);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", {});
  h.chosen = []; h.on = true;
  line = { remaining: 2, sent: 0, busy: false, canAct: true, msg: null, onToggleFulfil: vi.fn(), onOutOfStock: vi.fn(), fulfilOpen: false };
  h.S = {
    tab: "clothing", setTab: vi.fn(), sectionTabLoc: {}, hubBadges: { hub1: 3, hub2: 1 },
    hubLineCounts: { hub2: { sneakers: 1, clothing: 4 } },
    sourceTabs: [{ key: "hub1refill", label: "Hub 1 Refill" }, { key: "clothing", label: "Hub 2 Refill" }, { key: "refillhistory", label: "Refill History", kind: "history" }],
  };
  h.Q = makeQ();
});
afterEach(() => vi.unstubAllGlobals());

describe("which write key a send is", () => {
  it("a request for 5 with 3 at Central, sending 3, is a PART send (fulfilRequest writes the part-send shape)", () => {
    expect(fulfilKey(true, 3, 5)).toBe("fulfil-partial");   // q = cap = 3, wantQty = 5
  });
  it("sending all that is asked is a whole send; a sale line is its own key", () => {
    expect(fulfilKey(true, 5, 5)).toBe("fulfil-request");
    expect(fulfilKey(false, 1, 3)).toBe("fulfil-sale");
  });
});

describe("Restock screen", () => {
  it("waits for the host", () => {
    h.S = null;
    expect(draw().root.findAll((n) => n.props["data-loading"] !== undefined).length).toBe(1);
  });

  it("switches list in ONE tap, as today's tab bar: a Segmented with today's badges", () => {
    const r = draw();
    const seg = r.root.find((n) => n.props["data-seg"] === "List");
    expect(JSON.stringify(seg.findAll((n) => n.type === "button").map((b) => b.children))).toContain("Hub 1");
    act(() => { seg.find((n) => n.props["data-seg-item"] === "hub1refill").props.onClick(); });
    expect(h.S.setTab).toHaveBeenCalledWith("hub1refill");
  });

  it("keeps the Sneakers / Clothing row's space on a list without it, so switching list moves nothing", () => {
    h.Q = makeQ({ tab: "clothing", mode: null });
    const r = draw();
    expect(r.root.findAll((n) => n.props["data-seg"] === "Line").length).toBe(0);
    expect(r.root.findAll((n) => n.props["data-lines-room"] !== undefined).length).toBe(1);
    h.Q = makeQ();   // a list with the row: the row itself, no spare space
    const r2 = draw();
    expect(r2.root.findAll((n) => n.props["data-lines-room"] !== undefined).length).toBe(0);
  });

  it("uses a wrapping row of one-tap chips for more than four lists", () => {
    h.S.sourceTabs = [...h.S.sourceTabs, { key: "loc:hub3", label: "Hub 3" }, { key: "loc:marathon-pine", label: "Pine" }];
    const r = draw();
    expect(r.root.findAll((n) => n.props["data-seg"] === "List").length).toBe(0);
    act(() => { r.root.find((n) => n.props["data-tab-key"] === "loc:hub3").props.onClick(); });
    expect(h.S.setTab).toHaveBeenCalledWith("loc:hub3");
  });

  it("shows the open list, its card, and the line choice with counts", () => {
    const r = draw();
    expect(text(r)).toContain("Made-up Shoe");
    act(() => { r.root.find((n) => n.props["data-seg"] === "Line").find((n) => n.props["data-seg-item"] === "clothing").props.onClick(); });
    expect(h.chosen).toEqual([["hub2", "clothing"]]);
  });

  it("new rows wait behind a bar that floats over the list; it is not in the list's own rows", () => {
    vi.stubGlobal("document", { getElementById: () => ({}) }); vi.useFakeTimers();
    const showNew = vi.fn(); h.Q = makeQ({ stable: { newCount: 2, showNew } }); const r = draw();
    expect(r.root.findAll((n) => n.type === "section" && n.findAll((x) => x.type === "button" && x.props["data-act"] === "show-new").length)).toHaveLength(0);
    act(() => { act_(r, "show-new").props.onClick(); }); expect(showNew).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700); act(() => { act_(r, "show-new").props.onClick(); }); expect(showNew).toHaveBeenCalledTimes(1); vi.useRealTimers();
  });

  it("puts the waiting time under the product name, not beside it", () => {
    const r = draw();
    const col = r.root.find((n) => n.props.className === "nx-row__t" && n.findAll((c) => c.props.className === "nx-clip2").length === 1);
    expect(col.findAll((c) => typeof c.type === "function" && c.type.name === "Age").length).toBe(1);
  });

  it("never draws the list of the tab just left", () => {
    h.Q = makeQ({ tab: "hub1refill" });
    expect(text(draw())).not.toContain("Made-up Shoe");
  });

  it("the real switch is off for every Restock job on live data", async () => {
    const { writeSwitch } = await vi.importActual("../writes");
    const mayWrite = writeSwitch({});
    for (const job of ["fulfil-request", "fulfil-partial", "fulfil-sale", "out-of-stock-request", "out-of-stock-sale", "available", "complete-no-transfer", "undo", "undo-completed", "release-now"]) expect(mayWrite(job), job).toBe(false);
  });

  it("writing buttons are off, with Not tested yet, while their job has not passed", () => {
    h.on = false;
    let called = 0; line.onOutOfStock = () => { called += 1; };
    const r = draw();
    expect(act_(r, "out").props.disabled).toBe(true);
    expect(act_(r, "fulfil").props.disabled).toBe(false); // only opens the sheet
    line.canAct = false; // "Available" on a sale row answers at once: a write
    const r2 = draw();
    expect(act_(r2, "fulfil").props.disabled).toBe(true);
    expect(text(r)).toContain("Not tested yet");
    act(() => { act_(r, "out").props.onClick(); });   // the handler refuses too
    expect(called).toBe(0);
  });

  it("writing buttons work once their job has passed (or in the made-up build)", () => {
    const r = draw();
    expect(act_(r, "out").props.disabled).toBe(false);
    act(() => { act_(r, "out").props.onClick(); });
    expect(line.onOutOfStock).toHaveBeenCalled();
  });
});
