// ─── THE REFILL QUEUE DOES NOT MOVE UNDER THE FINGER (Junid, 6 Dec 2026) ─────
// Rendered for real, with the live read driven by the test:
//   1. Fulfilling a line keeps its card in place, the line greyed "Sent ✓" and switched off.
//   2. A request arriving ABOVE the cards shown is not inserted: it waits behind the floating bar.
//   3. Leaving the Source tab (a KeepAlivePanes pane hidden) drops the greyed lines.
//   4. Presentation only: the fulfil writes are exactly what they were.
import { describe, it, expect, beforeEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const NOW = Date.parse("2026-08-07T10:00:00.000Z");
const paths = {};
const gets = {};
const listeners = {};   // path → [cb] — the live read, emitted by the test
const updateMock = vi.fn(() => Promise.resolve());
const txnMock = vi.fn(async (r, fn) => {
  const id = r.path.split("/")[1];
  const server = paths["refill_requests"]?.[id] ?? null;
  let next = fn(null);
  if (next === null && server !== null) next = fn(JSON.parse(JSON.stringify(server)));
  if (next === undefined) return { committed: false, snapshot: { val: () => server } };
  return { committed: true, snapshot: { val: () => next } };
});
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  onValue: (r, cb) => { (listeners[r.path] ||= []).push(cb); cb({ val: () => paths[r.path] ?? null }); return () => { listeners[r.path] = (listeners[r.path] || []).filter((x) => x !== cb); }; },
  update: (...a) => updateMock(...a),
  runTransaction: (...a) => txnMock(...a),
  serverTimestamp: () => ({ ".sv": "timestamp" }),
  get: (r) => Promise.resolve({ val: () => gets[r.path] ?? null }),
  push: () => Promise.resolve(),
  set: () => Promise.resolve(),
  increment: (n) => ({ increment: n }),
  goOffline: () => {}, goOnline: () => {},
}));
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1" } } }));
vi.mock("../PermissionsContext", () => ({ usePermissions: () => ({ permRecord: { stockRole: "warehouse" }, isSuperAdmin: false }) }));
const applyMovementMock = vi.fn(() => Promise.resolve({ ok: true }));
vi.mock("./applyMovement", () => ({ applyMovement: (...a) => applyMovementMock(...a) }));
vi.mock("../../utils/serverTime", () => ({ serverNowIso: () => new Date(NOW).toISOString(), serverNowMs: () => NOW }));

const { default: RefillQueue } = await import("./RefillQueue.jsx");
const { default: KeepAlivePanes } = await import("../shared/KeepAlivePanes.jsx");
const { _setBarGuardMsForTests } = await import("../shared/StableRow.jsx");
_setBarGuardMsForTests(0);   // the 700 ms tap guard is tested in shared/useStableList.test.jsx

const RELEASED_AT = "2026-08-07T03:00:00.000Z";      // before the 06:00 release → pickable
const OLDER = "2026-08-06T20:00:00.000Z";            // older still → sorts ABOVE everything
const PRODUCTS = [
  { id: "adi", name: "Adidas Adi 2000", photoUrl: null },
  { id: "boot", name: "Timberland 6-Inch", photoUrl: null },
  { id: "cap", name: "New Era Cap", photoUrl: null },
];
const fulfilCtx = { canTransfer: true, actorRole: "warehouse", locationsReg: undefined, knownLoc: () => true, resolveId: (p) => p.productId || null };

const textOf = (n) => (n == null || n === false ? "" : typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(textOf).join("") : textOf(n.children));
const rowLine = (tree, key) => tree.root.findAll((n) => n.props && n.props["data-row"] === key)[0];
const button = (node, label) => node.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).trim() === label);
const drawnRows = (tree) => tree.root.findAll((n) => n.type === "div" && n.props && n.props["data-row"] !== undefined).map((n) => n.props["data-row"]);
const greyOf = (tree, key) => tree.root.findAll((n) => n.type === "div" && n.props && n.props["data-stable-key"] === key)[0];
// The label laid over a settled line (not the line's own result text).
const labelOf = (tree, key) => textOf(greyOf(tree, key).findByProps({ "data-testid": "stable-row-label" }).children);
const emit = async (path) => { await act(async () => { for (const cb of listeners[path] || []) cb({ val: () => paths[path] ?? null }); }); };

beforeEach(() => {
  for (const k of Object.keys(paths)) delete paths[k];
  for (const k of Object.keys(gets)) delete gets[k];
  updateMock.mockClear(); txnMock.mockClear(); applyMovementMock.mockClear();
  paths["refill_requests"] = {
    adireq: { productId: "adi", size: "7", qty: 1, requestingLocation: "hub1", status: "open", createdAt: RELEASED_AT, createdFrom: { engine: true, source: "central" } },
    bootreq: { productId: "boot", size: "8", qty: 1, requestingLocation: "hub1", status: "open", createdAt: RELEASED_AT, createdFrom: { engine: true, source: "central" } },
  };
  paths["stock/hub1"] = null;
  paths["refill_engine/open"] = null;
  paths["config/refillEngine"] = null;
  gets["refill_requests/adireq"] = paths["refill_requests"].adireq;
  gets["refill_requests/bootreq"] = paths["refill_requests"].bootreq;
  gets["stock/central/adi/7"] = { qty: 3 };
  gets["stock/central/boot/8"] = { qty: 3 };
});

function mount(el) { let t; act(() => { t = TestRenderer.create(el); }); return t; }

describe("the refill queue does not move under the finger (Junid, 6 Dec 2026)", () => {
  it("fulfilling a line keeps its card in place, greyed 'Sent ✓', switched off — and writes exactly what it always did", async () => {
    const tree = mount(<RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} />);
    const before = drawnRows(tree);
    expect(before).toEqual(expect.arrayContaining(["req:adireq", "req:bootreq"]));
    await act(async () => { button(rowLine(tree, "req:adireq"), "Fulfil").props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // the writes: unchanged
    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    expect(applyMovementMock.mock.calls[0][0]).toMatchObject({ movementId: "rrf_adireq", from: "central", to: "hub1", qty: 1 });
    expect(updateMock.mock.calls.at(-1)[1]["refill_requests/adireq/status"]).toBe("fulfilled");
    // the server says fulfilled → the line leaves the work list, but not the screen
    paths["refill_requests"] = { ...paths["refill_requests"], adireq: { ...paths["refill_requests"].adireq, status: "fulfilled" } };
    await emit("refill_requests");
    expect(drawnRows(tree)).toEqual(before);
    const grey = greyOf(tree, "req:adireq");
    expect(grey.props["data-stable-done"]).toBe("done");
    expect(textOf(grey.children)).toContain("Sent ✓");
    const fs = grey.findByType("fieldset");
    expect(fs.props.disabled).toBe(true);
    expect(fs.props.style.pointerEvents).toBe("none");
    // no Undo on a request line (it never had one)
    expect(grey.findAll((n) => n.props && n.props["data-testid"] === "stable-row-undo")).toHaveLength(0);
    tree.unmount();
  });

  it("a new request that would sort ABOVE the cards shown is not inserted: the floating bar counts it; tapping merges it", async () => {
    const tree = mount(<RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} />);
    const before = drawnRows(tree);
    paths["refill_requests"] = { ...paths["refill_requests"], capreq: { productId: "cap", size: "M", qty: 1, requestingLocation: "hub1", status: "open", createdAt: OLDER, createdFrom: { engine: true, source: "central" } } };
    await emit("refill_requests");
    expect(drawnRows(tree)).toEqual(before);
    const bar = tree.root.findByProps({ "data-testid": "new-rows-bar" });
    expect(textOf(bar.children)).toBe("1 new, tap to show");
    expect(bar.props.style.position).toBe("fixed");
    expect(bar.props.style.bottom).toMatch(/px/);   // at the bottom of the screen, over the list
    await act(async () => { bar.props.onClick(); });
    expect(drawnRows(tree)).toEqual(["req:capreq", ...before]);
    expect(tree.root.findAll((n) => n.props && n.props["data-testid"] === "new-rows-bar")).toHaveLength(0);
    tree.unmount();
  });

  it("a BLOCKED Out of Stock leaves no wrong label: the line that then leaves as sent elsewhere says 'Sent ✓' (labels come from the data, not the tap)", async () => {
    const tree = mount(<RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} />);
    // Another device has just sent it: the server copy is fulfilled, the screen has not heard yet.
    paths["refill_requests"] = { ...paths["refill_requests"], bootreq: { ...paths["refill_requests"].bootreq, status: "fulfilled" } };
    await act(async () => { button(rowLine(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const txn = await txnMock.mock.results.find((x, i) => txnMock.mock.calls[i][0].path === "refill_requests/bootreq").value;
    expect(txn.committed).toBe(false);                     // the refusal was blocked, exactly as before
    await emit("refill_requests");
    expect(labelOf(tree, "req:bootreq")).toBe("Sent ✓");
    tree.unmount();
  });

  it("a line that leaves while its send is still on the wire says 'Sending…', then 'Sent ✓' once the send has ended", async () => {
    let finish;
    applyMovementMock.mockImplementationOnce(() => new Promise((res) => { finish = () => res({ ok: true }); }));
    const tree = mount(<RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} />);
    await act(async () => { button(rowLine(tree, "req:adireq"), "Fulfil").props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(finish).toBeTypeOf("function");
    paths["refill_requests"] = { ...paths["refill_requests"], adireq: { ...paths["refill_requests"].adireq, status: "fulfilled" } };
    await emit("refill_requests");
    expect(labelOf(tree, "req:adireq")).toBe("Sending…");
    await act(async () => { finish(); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(labelOf(tree, "req:adireq")).toBe("Sent ✓");
    tree.unmount();
  });

  it("Out of Stock: the line stays greyed 'Out of stock ✓' until the Source tab is left; coming back, it is gone", async () => {
    const App = ({ tab }) => (
      <KeepAlivePanes activeKey={tab}>
        {tab === "hub1refill" && <RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} />}
        {tab === "other" && <div>other tab</div>}
      </KeepAlivePanes>
    );
    const tree = mount(<App tab="hub1refill" />);
    await act(async () => { button(rowLine(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    // the refusal transaction ran exactly as before
    expect(txnMock.mock.calls.some(([r]) => r.path === "refill_requests/bootreq")).toBe(true);
    paths["refill_requests"] = { ...paths["refill_requests"], bootreq: { ...paths["refill_requests"].bootreq, status: "cancelled", rejectedBy: "warehouse", cancelReason: null } };   // the shape the refusal wrote
    await emit("refill_requests");
    expect(textOf(greyOf(tree, "req:bootreq").children)).toContain("Out of stock ✓");
    await act(async () => { tree.update(<App tab="other" />); });
    await act(async () => { tree.update(<App tab="hub1refill" />); });
    await act(async () => {});
    expect(drawnRows(tree)).toEqual(["req:adireq"]);
    expect(tree.root.findAll((n) => n.props && n.props["data-stable-done"])).toHaveLength(0);
    tree.unmount();
  });
});
