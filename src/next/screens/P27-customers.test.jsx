// P27-customers drawing, on made-up values only (no real names or numbers). Nothing is ever sent: every send,
// upload and opt-in action is a mock, and the tests prove those buttons are OFF ("Not tested yet") and call nothing.
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

vi.mock("./shared", () => ({ useGrow: (n) => [n, null] }));
vi.mock("../parts", () => ({
  TextArea: ({ value, onChange, placeholder, hint }) => <span><textarea aria-label={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />{hint}</span>,
  CheckRow: ({ title, sub, on, onChange, ...p }) => <button type="button" role="checkbox" aria-checked={!!on} onClick={() => onChange(!on)} {...p}>{title}{sub}</button>,
}));
vi.mock("../kit", async (orig) => ({ ...(await orig()), Alert: () => null }));

const D = await import("./P27-customers-draw.jsx");
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const draw = (el) => { let r; act(() => { r = TestRenderer.create(el); }); return r; };
const acts = (r, name) => r.root.findAll((n) => n.type === "button" && n.props["data-act"] === name);
/** All the words drawn, in order, with each element's own pieces joined ("4" + " sent" = "4 sent"). */
const flat = (j) => (j == null ? "" : typeof j === "string" ? j : Array.isArray(j) ? j.map(flat).join("|") : (j.children || []).map((c) => (typeof c === "string" ? c : `|${flat(c)}|`)).join(""));
const text = (r) => flat(r.toJSON());
const loading = (r) => r.root.findAll((n) => n.props?.role === "status" && n.props?.["aria-label"] === "Loading").length > 0;
const headers = (r) => r.root.findAll((n) => typeof n.props?.className === "string" && n.props.className.includes("nx-group__h")).map((n) => n.children.join(""));
const fmt = (iso) => (iso ? iso.slice(0, 10) : "—");

const people = [
  { phone: "0000000001", name: "Test Customer A", firstOrderAt: "2026-01-02T10:00:00Z", lastOrderAt: "2026-03-04T10:00:00Z", orderCount: 3, optedIn: true },
  { phone: "", name: "Test Customer B", firstOrderAt: "2026-02-02T10:00:00Z", lastOrderAt: "2026-02-02T10:00:00Z", orderCount: 1, optedIn: false },
];
const cust = (over = {}) => ({
  customerList: people, displayList: people, optedInList: [people[0]], search: "", setSearch: vi.fn(), fmt,
  broadcastMsg: "", setBroadcastMsg: vi.fn(), sending: false, sendResult: null, sendBroadcast: vi.fn(), broadcasts: [],
  ...over,
});

describe("Customer List (A009)", () => {
  it("draws every customer with orders, dates and the marketing word; the switches are off with \"Not tested yet\"", () => {
    const r = draw(<D.CustomerList E={cust()} ready late={false} onOptIn={null} />);
    const t = text(r);
    for (const w of ["Test Customer A", "0000000001", "3 orders", "2026-01-02", "Marketing on", "Test Customer B", "No phone", "1 order", "No marketing", "Not tested yet"]) expect(t).toContain(w);
    const sw = r.root.findAll((n) => n.type === "button" && n.props.role === "switch");
    expect(sw).toHaveLength(2); for (const s of sw) expect(s.props.disabled).toBe(true);
  });
  it("without a passed job the write switch is off for every P27 job, and a tap on a switch writes nothing", () => {
    for (const job of ["opt-in", "send-customers", "add-media", "send-broadcast", "confirm-send"]) expect(D.mayWrite(job)).toBe(false);
    const opt = vi.fn(); const r = draw(<D.CustomerList E={cust()} ready late={false} onOptIn={opt} />);
    act(() => { r.root.findAll((n) => n.type === "button" && n.props.role === "switch")[0].props.onClick(); });
    expect(opt).not.toHaveBeenCalled();
  });
  it("empty and no results are told apart; a read not yet answered is never an empty list", () => {
    expect(text(draw(<D.CustomerList E={cust({ customerList: [], displayList: [] })} ready late={false} onOptIn={null} />))).toContain("No Customers Yet");
    expect(text(draw(<D.CustomerList E={cust({ displayList: [], search: "zz" })} ready late={false} onOptIn={null} />))).toContain("No customers match your search.");
    const w = draw(<D.CustomerList E={cust({ customerList: [], displayList: [] })} ready={false} late={false} onOptIn={null} />);
    expect(loading(w)).toBe(true); expect(text(w)).not.toContain("No Customers Yet");
    const late = text(draw(<D.CustomerList E={cust({ customerList: [], displayList: [] })} ready={false} late onOptIn={null} />));
    expect(late).toContain("Still Loading"); expect(late).not.toContain("No Customers Yet"); expect(late).not.toContain("Did Not Load");
  });
});

describe("old Broadcast tab (A010): never sends", () => {
  it("the send button is off with \"Not tested yet\", even with a message and opted-in customers", () => {
    const E = cust({ broadcastMsg: "Made-up message" }); const r = draw(<D.CustomerBroadcast E={E} ready historyReady late={false} canSend={false} />);
    const b = acts(r, "customer-send"); expect(b).toHaveLength(1);
    expect(b[0].props.disabled).toBe(true); expect(b[0].props.onClick).toBeUndefined();
    const t = text(r); expect(t).toContain("Not tested yet"); expect(t).toContain("Send to 1 Customer"); expect(t).toContain("marathon_broadcast"); expect(t).toContain("No broadcasts sent yet");
    expect(E.sendBroadcast).not.toHaveBeenCalled();
  });
  it("history rows and the result line, as today", () => {
    const E = cust({ sendResult: "Sent to 0 customers", broadcasts: [{ message: "Made-up sale", sentAt: "2026-03-01T08:00:00Z", recipientCount: 4 }] });
    const t = text(draw(<D.CustomerBroadcast E={E} ready historyReady late={false} canSend={false} />));
    expect(t).toContain("Made-up sale"); expect(t).toContain("4 sent"); expect(t).toContain("Sent to 0 customers");
  });
});

const stats = (over = {}) => ({
  total: 4, newInPeriod: [{}, {}], repeat: [{}], dow: [0, 1, 0, 0, 0, 1, 0], dowMax: 1, peakDow: 1, avgNewPerDay: 0.5,
  mostOrders: [{ key: "k1", name: "Test Customer A", phone: "0000000001", all: 3, inPeriod: 1, returns: 1, first: "2026-01-02", last: "2026-03-04" }],
  mostReturns: [{ key: "k1", name: "Test Customer A", phone: "0000000001", all: 4, returns: 1, first: "2026-01-02", last: "2026-03-04" }],
  newest: [], recentActive: [], totalReturns: 1, orderKey: "all", trend: [{ label: "Jan", value: 1 }, { label: "Feb", value: 2 }], ...over,
});
describe("Insights (A007)", () => {
  it("KPIs, weekday peak, boards, empty boards, and a tap opens the customer", () => {
    const onDrill = vi.fn(), setPeriod = vi.fn();
    const E = { stats: stats(), period: "all", setPeriod, DOW: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], fmt };
    const r = draw(<D.CustomerInsights E={E} ready late={false} onDrill={onDrill} />); const t = text(r);
    for (const w of ["Total Customers", "New (All Time)", "0.5", "25%", "1 with 2+ orders", "Busiest: ", "Mon", "Most Orders", "4 orders · 25% returned", "Nothing yet in this window."]) expect(t).toContain(w);
    act(() => { acts(r, "drill")[0].props.onClick(); }); expect(onDrill).toHaveBeenCalledWith(E.stats.mostOrders[0]);
    act(() => { r.root.findAll((n) => n.type === "button" && n.props["aria-pressed"] === false)[0].props.onClick(); }); expect(setPeriod).toHaveBeenCalledWith("month");
  });
  it("this month: its words; no new customers: the peak is a dash", () => {
    const E = { stats: stats({ newInPeriod: [], peakDow: -1 }), period: "month", setPeriod: vi.fn(), DOW: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], fmt };
    const t = text(draw(<D.CustomerInsights E={E} ready late={false} onDrill={vi.fn()} />));
    expect(t).toContain("New This Month"); expect(t).toContain("This month, by day"); expect(t).toContain("—");
  });
});

describe("one customer (A008)", () => {
  it("orders capped at 40, returns only when any, capped at 20", () => {
    const orders = Array.from({ length: 45 }, (_, i) => ({ orderNumber: 100 + i, productName: `Made-up Shoe ${i}`, size: "8", timestamp: `2026-02-${String((i % 27) + 1).padStart(2, "0")}T10:00:00Z` }));
    const r = draw(<D.CustomerDetailView drill={{ name: "Test Customer A", phone: "0000000001" }} orders={orders} rets={[]} fmt={fmt} />);
    const t = text(r); expect(t).toContain("Made-up Shoe 39"); expect(t).not.toContain("Made-up Shoe 40"); expect(headers(r)).toEqual(["Orders"]);
    const rets = Array.from({ length: 22 }, (_, i) => ({ orderNumber: 200 + i, productName: `Made-up Return ${i}`, timestamp: "2026-02-03T10:00:00Z" }));
    const t2 = text(draw(<D.CustomerDetailView drill={{ name: "Test Customer A", phone: "" }} orders={[]} rets={rets} fmt={fmt} />));
    expect(t2).toContain("No orders on record."); expect(t2).toContain("No phone on file"); expect(t2).toContain("Made-up Return 19"); expect(t2).not.toContain("Made-up Return 20");
  });
});

const grp = (over = {}) => ({
  groups: [{ id: "g1", name: "Made-up Group One", participantCount: 12, isAdmin: true }, { id: "g2", name: "", participantCount: 1 }],
  loadError: null, selectedIds: new Set(["g1"]), hasGroups: true, caption: "", setCaption: vi.fn(), media: [], photoCount: 0, videoCount: 0,
  fileInputRef: { current: null }, handleAddMedia: vi.fn(), removeMedia: vi.fn(), toggleGroup: vi.fn(), fetchGroups: vi.fn(), history: [],
  totalRecipients: 12, canSend: true, anyMediaPending: false, setShowConfirm: vi.fn(), selectedGroups: [], sending: false, sendError: null, sendSuccess: null,
  closeModal: vi.fn(), handleConfirmSend: vi.fn(), ...over,
});
const rel = () => "2 hrs ago";
describe("Group Broadcast (A130-A132): never sends", () => {
  it("groups, admin tag, the id when no name, a tap toggles; media Add and Send are off with \"Not tested yet\"", () => {
    const E = grp(); const r = draw(<><D.GroupBroadcastView E={E} rel={rel} maxPhotos={50} maxVideos={50} historyReady late={false} canMedia={false} /><D.GroupSendBar E={E} canSend={false} /></>);
    const t = text(r);
    for (const w of ["Made-up Group One", "12", "people", "admin", "g2", "1", "person", "Photos: ", "0/50", "No broadcasts yet.", "Sending to ", "Not tested yet", "Send Broadcast"]) expect(t).toContain(w);
    act(() => { r.root.findAll((n) => n.props?.["data-group"] === "g2" && n.type === "button")[0].props.onClick(); }); expect(E.toggleGroup).toHaveBeenCalledWith("g2");
    const add = acts(r, "add-media"); expect(add[0].props.disabled).toBe(true); expect(add[0].props.onClick).toBeUndefined();
    expect(r.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);   // no file input at all while off
    const send = acts(r, "open-send"); expect(send[0].props.disabled).toBe(true); expect(send[0].props.onClick).toBeUndefined();
    expect(E.setShowConfirm).not.toHaveBeenCalled(); expect(E.handleConfirmSend).not.toHaveBeenCalled();
  });
  it("loading, the error with Try Again, and none returned are three different things", () => {
    expect(loading(draw(<D.GroupBroadcastView E={grp({ groups: null })} rel={rel} maxPhotos={50} maxVideos={50} historyReady late={false} canMedia={false} />))).toBe(true);
    const E = grp({ groups: [], loadError: "Made-up failure" }); const r = draw(<D.GroupBroadcastView E={E} rel={rel} maxPhotos={50} maxVideos={50} historyReady late={false} canMedia={false} />);
    expect(text(r)).toContain("Made-up failure"); expect(text(r)).not.toContain("No groups returned");
    act(() => { acts(r, "retry-groups")[0].props.onClick(); }); expect(E.fetchGroups).toHaveBeenCalled();
    expect(text(draw(<D.GroupBroadcastView E={grp({ groups: [] })} rel={rel} maxPhotos={50} maxVideos={50} historyReady late={false} canMedia={false} />))).toContain("No groups returned by the broadcast service.");
  });
  it("history rows: time, FAILED, counts, caption; history not yet answered is not \"No broadcasts yet\"", () => {
    const history = [{ id: "h1", timestamp: "2026-03-01T08:00:00Z", status: "error", groupCount: 1, totalRecipients: 1, mediaCount: 2, captionPreview: "Made-up caption" }];
    const t = text(draw(<D.GroupBroadcastView E={grp({ history })} rel={rel} maxPhotos={50} maxVideos={50} historyReady late={false} canMedia={false} />));
    for (const w of ["2 hrs ago", "FAILED", "1 group", "~1 recipient", "2 media", "Made-up caption"]) expect(t).toContain(w);
    const w = text(draw(<D.GroupBroadcastView E={grp()} rel={rel} maxPhotos={50} maxVideos={50} historyReady={false} late={false} canMedia={false} />));
    expect(w).not.toContain("No broadcasts yet.");
  });
  it("the confirmation: groups, caption, media counts, error with Retry; sent: ID, time, Done", () => {
    const E = grp({ selectedGroups: [{ id: "g1", name: "Made-up Group One", participantCount: 12 }], caption: " Hello made-up ", media: [{ id: "m", kind: "image", status: "done" }], sendError: "Made-up send error" });
    const r = draw(<><D.ConfirmBody E={E} /><D.ConfirmFooter E={E} canSend={false} /></>); const t = text(r);
    for (const w of ["Sending to 1 group, ~12 recipients", "Hello made-up", "1 photo, 0 videos", "Made-up send error", "Retry", "Cancel", "Not tested yet"]) expect(t).toContain(w);
    const S = grp({ sendSuccess: { broadcastId: "made-up-id", durationMs: 1500 } }); const t2 = text(draw(<><D.ConfirmBody E={S} /><D.ConfirmFooter E={S} canSend={false} /></>));
    for (const w of ["Broadcast queued successfully.", "made-up-id", "1.5", "Done"]) expect(t2).toContain(w);
  });
  it("Confirm & Send is off by itself too, even if the sheet were opened", () => {
    const E = grp(); const off = acts(draw(<D.ConfirmFooter E={E} />), "confirm-send");
    expect(off[0].props.disabled).toBe(true); expect(off[0].props.onClick).toBeUndefined(); expect(E.handleConfirmSend).not.toHaveBeenCalled();
    expect(text(draw(<D.ConfirmFooter E={E} />))).toContain("Not tested yet");
  });
});

// The two percentages are the old CustomerInsights drawing's own sums (App.jsx), written again in the new drawing.
// These tests fail the day either side changes, so the two can never drift apart.
describe("copied sums are still word for word the old ones", () => {
  const oldApp = readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");
  const mine = readFileSync(new URL("./P27-customers-draw.jsx", import.meta.url), "utf8");
  for (const piece of [
    "const repeatPct = stats.total ? Math.round(stats.repeat.length / stats.total * 100) : 0;",
    "${Math.round(c.returns / Math.max(1, c.all) * 100)}% returned",
  ]) {
    it(piece.slice(0, 40), () => {
      expect(oldApp.split(piece).length - 1).toBe(1);
      expect(mine.split(piece).length - 1).toBe(1);
    });
  }
});
