// P27-customers with the write switch ON (mocked, as in the made-up-data build): each control is live and calls the
// old engine's own function, which here is a mock. Nothing is sent: no real function is reached.
import { describe, expect, it, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("./shared", () => ({ useGrow: (n) => [n, null] }));
vi.mock("../parts", () => ({
  TextArea: ({ value, onChange, placeholder }) => <textarea aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />,
  CheckRow: ({ title, sub, on, onChange, ...p }) => <button type="button" role="checkbox" aria-checked={!!on} onClick={() => onChange(!on)} {...p}>{title}{sub}</button>,
}));
vi.mock("../kit", async (orig) => ({ ...(await orig()), Alert: () => null }));

const D = await import("./P27-customers-draw.jsx");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const draw = (el) => { let r; act(() => { r = TestRenderer.create(el); }); return r; };
const acts = (r, name) => r.root.findAll((n) => n.type === "button" && n.props["data-act"] === name);
const said = (r) => JSON.stringify(r.toJSON()).includes("Not tested yet");
const fmt = (iso) => (iso ? iso.slice(0, 10) : "—");

const people = [{ phone: "0000000001", name: "Test Customer A", firstOrderAt: "2026-01-02T10:00:00Z", lastOrderAt: "2026-03-04T10:00:00Z", orderCount: 3, optedIn: true }];
const cust = (over = {}) => ({ customerList: people, displayList: people, optedInList: people, search: "", setSearch: vi.fn(), fmt, broadcastMsg: "Made-up message", setBroadcastMsg: vi.fn(), sending: false, sendResult: null, sendBroadcast: vi.fn(), broadcasts: [], ...over });
const grp = (over = {}) => ({
  groups: [{ id: "g1", name: "Made-up Group One", participantCount: 12 }], loadError: null, selectedIds: new Set(["g1"]), hasGroups: true, caption: "Made-up", setCaption: vi.fn(),
  media: [], photoCount: 0, videoCount: 0, fileInputRef: { current: { click: vi.fn() } }, handleAddMedia: vi.fn(), removeMedia: vi.fn(), toggleGroup: vi.fn(), fetchGroups: vi.fn(), history: [],
  totalRecipients: 12, canSend: true, anyMediaPending: false, setShowConfirm: vi.fn(), selectedGroups: [], sending: false, sendError: null, sendSuccess: null, closeModal: vi.fn(), handleConfirmSend: vi.fn(), ...over,
});

describe("write switch on (mocked)", () => {
  it("marketing switch: on, and calls the old setCustomerOptIn with the phone and the new value", () => {
    const opt = vi.fn(); const r = draw(<D.CustomerList E={cust()} ready late={false} onOptIn={opt} />);
    const sw = r.root.findAll((n) => n.type === "button" && n.props.role === "switch")[0];
    expect(sw.props.disabled).toBe(false); act(() => { sw.props.onClick(); });
    expect(opt).toHaveBeenCalledWith("0000000001", false); expect(said(r)).toBe(false);
  });
  it("Send to N Customers: on, calls the engine's sendBroadcast", () => {
    const E = cust(); const r = draw(<D.CustomerBroadcast E={E} ready historyReady late={false} />);
    const b = acts(r, "customer-send")[0]; expect(b.props.disabled).toBe(false); act(() => { b.props.onClick(); });
    expect(E.sendBroadcast).toHaveBeenCalledTimes(1); expect(said(r)).toBe(false);
  });
  it("Add media, Send Broadcast and Confirm & Send: on, each calls its engine step", () => {
    const E = grp(); const r = draw(<><D.GroupBroadcastView E={E} rel={() => ""} maxPhotos={50} maxVideos={50} historyReady late={false} /><D.GroupSendBar E={E} /><D.ConfirmFooter E={E} /></>);
    expect(said(r)).toBe(false);
    const pick = vi.fn(); E.fileInputRef.current = { click: pick };   // the hidden file input (the test renderer has no DOM node)
    act(() => { acts(r, "add-media")[0].props.onClick(); }); expect(pick).toHaveBeenCalled();
    const file = r.root.findAll((n) => n.type === "input" && n.props.type === "file"); expect(file).toHaveLength(1);
    const ev = { target: { files: [] } }; act(() => { file[0].props.onChange(ev); }); expect(E.handleAddMedia).toHaveBeenCalledWith(ev);
    act(() => { acts(r, "open-send")[0].props.onClick(); }); expect(E.setShowConfirm).toHaveBeenCalledWith(true);
    act(() => { acts(r, "confirm-send")[0].props.onClick(); }); expect(E.handleConfirmSend).toHaveBeenCalledTimes(1);
  });
});
