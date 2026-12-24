// ─── P03-cardslip: THE NEW CARD SLIP SCREEN DRAWS EVERY STATE AND SENDS WHAT TODAY'S SENDS ──
// The screen only draws: tills come from the host (useCardSlipEngine), each till's photos, total and send from
// useTillSlipEngine (both lifted word for word from CardSlipScreen.jsx). Here the host is given made-up tills, the
// kit is drawn as plain elements, and the real till engine runs against a fake cardBatchCapture.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const host = vi.hoisted(() => ({ v: null }));
const calls = vi.hoisted(() => []);
const made = vi.hoisted(() => ({ up: true }));   // false: the real switch (src/next/writes.js) decides, as on live data
vi.mock("../writes", async (real) => { const w = await real(); return { ...w, writeSwitch: (passed) => { const may = w.writeSwitch(passed); return (job) => made.up || may(job); } }; });
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: {} }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ permRecord: null, user: null }) }));
vi.mock("firebase/database", () => ({ ref: () => ({}), onValue: () => () => {} }));
vi.mock("firebase/functions", () => ({
  httpsCallable: () => async (payload) => { calls.push(payload); if (calls.fail) throw calls.fail; return { data: calls.reply ? calls.reply(payload) : SENT }; },
}));
vi.mock("../../components/shopify/imageDecode", () => ({
  decodeImageFile: async (file) => ({ source: { file }, width: 1000, height: 2000, release: () => {} }),
  isAcceptedImageFile: () => true, describePickedFile: () => "",
}));
vi.mock("../hosts/P03-cardslip.jsx", () => ({ useCardSlip: () => host.v }));
// The kit and the parts drawn as plain elements: what is checked is what the screen puts in them.
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, context, text, button, icon, right, check, busy, kind, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name, "data-busy": busy ? "" : undefined },
      context, header, title, sub, value, text, right, children, footer);
  return { Page: box("Page"), Group: box("Group"), Row: box("Row"), Button: box("Button"), State: box("State"), SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }),
    Warn: ({ text }) => R.createElement("span", null, text), Icon: () => null };
});
vi.mock("../parts", async () => {
  const R = await import("react");
  return { CurrentAppRow: () => null, Field: ({ label, prefix, onChange, ...p }) => R.createElement("input", { ...p, "aria-label": label, onChange: (e) => onChange(e.target.value) }) };
});

const SENT = { ok: true, received: true, receipt: { at: Date.parse("2026-12-23T18:01:00+02:00"), dayYmd: "2026-12-23" } };
const { CardSlip } = await import("./P03-cardslip.jsx");

const ABSA = { tid: "67000001", storeId: "marathon-pe", tillId: "till-1", label: "Till 1", typed: false, photoFirst: false, portal: false };
const TYPED = { ...ABSA, tid: "67000005", storeId: "trophy", tillId: "till-2", label: "Till 2", typed: true };
const REPORT = { ...ABSA, tid: "67000003", tillId: "till-3", label: "Till 3", photoFirst: true };
const PORTAL = { ...REPORT, photoFirst: false, portal: true };
const engine = (tills, extra = {}) => ({ tills, confirmed: true, sentByTid: {}, day: Date.parse("2026-12-23T10:00:00+02:00"), recheck: vi.fn(), ...extra });

const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(" "));
const all = (t) => text(t.toJSON() && { children: [].concat(t.toJSON()) });
const mounted = [];
const render = (v) => { host.v = v; let t; act(() => { t = TestRenderer.create(<CardSlip />); }); mounted.push(t); return t; };
const byAct = (t, a) => t.root.findAll((n) => n.props?.["data-act"] === a && typeof n.type === "string");
const files = (t) => t.root.findAll((n) => n.type === "input" && n.props.type === "file");
const pick = async (input, n = 1) => { await act(async () => { await input.props.onChange({ target: { files: Array.from({ length: n }, (_, i) => ({ name: `slip${i}.jpg` })), value: "" } }); }); };
const press = async (b) => { await act(async () => { await b.props.onClick(); }); };
const submit = (t) => byAct(t, "submit")[0];

afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); });
beforeEach(() => {
  calls.length = 0; calls.fail = null; calls.reply = null;
  globalThis.document = { createElement: () => ({ getContext: () => ({ drawImage: () => {} }), toDataURL: () => "data:image/jpeg;base64,QUJDRA==" }) };
  globalThis.window = {}; made.up = true;   // made-up data: Submit is on, as in the test build
});
afterEach(() => { delete globalThis.window; });

describe("Card Slip, the new screen", () => {
  it("today's status: unknown (no answer, an error, another day) says nothing, as today's screen; known says in or not", () => {
    const unknown = all(render(engine([ABSA])));
    expect(unknown).not.toMatch(/Checking|Today's slip is in|No slip sent yet today/);
    expect(all(render(engine([ABSA], { sentByTid: { 67000001: null } })))).toMatch(/No slip sent yet today/);
  });

  it("on live data Submit is switched off, with Not tested yet beside it", async () => {
    made.up = false;
    const t = render(engine([ABSA]));
    await pick(files(t)[0]);
    expect(submit(t).props.disabled).toBe(true);
    expect(all(t)).toMatch(/Not tested yet/);
    await press(submit(t));   // the handler asks too: a press that gets past the button sends nothing
    expect([...calls]).toEqual([]);
  });

  it("loads, then says when no till is set up", () => {
    expect(render(null).root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
    expect(all(render(engine([])))).toMatch(/isn't set up here yet\. Tell Junid/);
  });

  it("a photo-only till: camera and library, no number box, Submit waits for the photo", async () => {
    const t = render(engine([ABSA]));
    expect(files(t).map((i) => i.props.capture)).toEqual(["environment", undefined]);
    expect(files(t)[1].props.multiple).toBe(false);
    expect(t.root.findAll((n) => n.type === "input" && n.props.inputMode === "decimal")).toHaveLength(0);
    expect(submit(t).props.disabled).toBe(true);
    expect(all(t)).toMatch(/Add the slip photo to submit\./);
    await pick(files(t)[0]);
    expect(all(t)).toMatch(/Photo attached/);
    expect(byAct(t, "retake")).toHaveLength(1);
    expect(submit(t).props.disabled).toBe(false);
    await press(submit(t));
    expect([...calls]).toEqual([{ action: "slip", pickedTid: "67000001", photos: [{ base64: "QUJDRA==" }] }]);
    expect(all(t)).toMatch(/Sent — thank you/);
    expect(all(t)).toMatch(/Received at 18:01/);
    await press(byAct(t, "again")[0]);
    expect(t.root.findAll((n) => n.props?.["data-testid"] === "slip-form")).toHaveLength(1);
  });

  it("a typed-total till sends the total as typed", async () => {
    const t = render(engine([TYPED]));
    await pick(files(t)[0]);
    const box = t.root.find((n) => n.type === "input" && n.props.inputMode === "decimal");
    expect(box.props.id).toBe("slip-total-67000005");
    act(() => { box.props.onChange({ target: { value: "1234.50" } }); });
    await press(submit(t));
    expect(calls[0]).toEqual({ action: "slip", pickedTid: "67000005", photos: [{ base64: "QUJDRA==" }], declaredTotal: "1234.50" });
  });

  it("a Standard Bank till: several photos, Add Photo, Start Again, at most six", async () => {
    const t = render(engine([REPORT]));
    expect(all(t)).toMatch(/Photograph the end-of-day report/);
    expect(files(t)[1].props.multiple).toBe(true);
    await pick(files(t)[1], 2);
    expect(all(t)).toMatch(/2 photos attached/);
    expect(byAct(t, "add-photo")).toHaveLength(1);
    expect(byAct(t, "start-again")).toHaveLength(1);
    await pick(files(t).find((i) => i.props.capture === "environment"), 5);
    expect(all(t)).toMatch(/Not sent — try again\. At most 6 photos/);
    await press(submit(t));
    expect(calls[0].photos).toHaveLength(2);
  });

  it("a SimplyBLU till asks for nothing; the backup slip opens the form", async () => {
    const t = render(engine([PORTAL]));
    expect(all(t)).toMatch(/comes automatically from SimplyBLU/);
    expect(files(t)).toHaveLength(0);
    await press(byAct(t, "backup")[0]);
    expect(files(t)).toHaveLength(2);
    expect(all(t)).toMatch(/optional/);
  });

  it("a refusal is Not sent, in the server's words; an ok without a receipt is not Sent", async () => {
    calls.reply = () => ({ ok: false, reason: "This slip prints another till's number." });
    const t = render(engine([ABSA]));
    await pick(files(t)[0]);
    await press(submit(t));
    expect(all(t)).toMatch(/Not sent — try again\. This slip prints another till's number\./);
    calls.reply = () => ({ ok: true });
    await press(submit(t));
    expect(all(t)).toMatch(/The server did not confirm it kept the slip\./);
  });

  it("today's status comes from the host, and Submit waits for a confirmed till", async () => {
    const t = render(engine([ABSA], { sentByTid: { 67000001: { at: Date.parse("2026-12-23T17:30:00+02:00") } }, confirmed: false }));
    expect(all(t)).toMatch(/Today's slip is in/);
    expect(all(t)).toMatch(/Sent at 17:30/);
    await pick(files(t)[0]);
    expect(submit(t).props.disabled).toBe(true);
    expect(all(t)).toMatch(/Checking your till… one moment\./);
  });
});
