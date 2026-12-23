// ─── P29-cards: CARD MACHINES, CARD TERMINALS AND COST WATCH DRAW EVERY STATE AND CALL WHAT TODAY'S CALL ──
// The screens only draw. Here the hosts give made-up engine values, the kit is drawn as plain elements, and
// the terminal forms run their real lifted engines (useTerminalFormEngine, useMoveFormEngine), so the payload
// each form hands to the admin call is the one today's form builds. The few lines that sat in today's drawing
// and are written again in the new screen are checked word for word against the old file.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";
import { wholeSource } from "../../engine/appSource";

const host = vi.hoisted(() => ({ cards: null, terms: null, cost: null, on: true, jobs: new Set() }));
const nav = vi.hoisted(() => ({ push: null }));
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: {} }));
vi.mock("../../components/PermissionsContext", () => ({ usePermissions: () => ({ permRecord: null, user: null }) }));
vi.mock("firebase/database", () => ({ ref: () => ({}), onValue: () => () => {}, get: async () => ({ exists: () => false }), getDatabase: () => ({}), query: () => ({}), orderByChild: () => ({}), limitToLast: () => ({}), startAt: () => ({}) }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => async () => { throw new Error("no server in a unit test"); } }));
vi.mock("../../components/shopify/imageDecode", () => ({ decodeImageFile: async () => ({}), isAcceptedImageFile: () => true, describePickedFile: () => "" }));
vi.mock("../../utils/useMySections", () => ({ useMySections: () => ({ sections: [2], registry: {} }) }));
vi.mock("../../utils/useNetwork", () => ({ useNetwork: () => ({ registry: {} }) }));
vi.mock("../hosts/P29-cards.jsx", async () => {
  const R = await import("react");
  return { useCards: () => host.cards, useTerminals: () => host.terms, useCost: () => host.cost, mayWrite: (job, i) => { if (i === undefined) host.jobs.add(job); return host.on !== false; },   // i: from .map, the row to the current app, not a button asking
    NotTested: () => R.createElement("span", { "data-testid": "not-tested" }, "Not tested yet") };
});
vi.mock("../nav", () => ({ useNav: () => ({ push: nav.push }), useScreen: () => ({ top: true }) }));
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, context, text, button, icon, right, check, busy, kind, trail, under, lead, red, detent, scrimCloses, label, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name, "data-busy": busy ? "" : undefined },
      context, trail, header, title, sub, value, text, right, children, footer);
  return {
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Button: box("Button"), State: box("State"),
    SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }), Warn: ({ text }) => R.createElement("span", null, text), Icon: () => null,
    IconButton: ({ icon, label, ...p }) => R.createElement("button", { ...p, "aria-label": label }),
    SplitBar: () => null,
    Segmented: ({ options, value, onChange, label }) => R.createElement("div", { "data-seg": label }, options.map(([v, t]) => R.createElement("button", { key: v, "data-opt": v, "aria-pressed": v === value, onClick: () => onChange(v) }, t))),
    Sheet: ({ open, title, children, footer }) => (open ? R.createElement("div", { "data-part": "Sheet" }, title, children, footer) : null),
    Alert: ({ open, title, message, buttons }) => (open ? R.createElement("div", { "data-part": "Alert" }, title, message, buttons.map((b) => R.createElement("button", { key: b.text, "data-alert": b.text, disabled: b.disabled, onClick: b.onClick }, b.text))) : null),
  };
});
vi.mock("../parts", async () => {
  const R = await import("react");
  return {
    CurrentAppRow: () => null,
    Field: ({ label, onChange, clean = (t) => t, error, hint, ...p }) => R.createElement("input", { ...p, "data-label": label, onChange: (e) => onChange(clean(e.target.value)) }),
    PickerRow: ({ label, options, value, onChange, disabled }) => R.createElement("select", { "data-label": label, value: value ?? "", disabled, onChange: (e) => onChange(e.target.value) }, options.map((o) => R.createElement("option", { key: o.value, value: o.value }, o.label))),
    DateField: ({ label, value, onChange }) => R.createElement("input", { "data-label": label, value, onChange: (e) => onChange(e.target.value) }),
  };
});

const { CardMachines } = await import("./P29-cards.jsx");
const { CardTerminals } = await import("./P29-cards-terminals.jsx");
const { CostWatch } = await import("./P29-cards-cost.jsx");

const text = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join(" ") : (n.children || []).map(text).join(" "));
const all = (t) => text(t.toJSON());
const mounted = [];
const render = (el) => { let t; act(() => { t = TestRenderer.create(el); }); mounted.push(t); return t; };
const byAct = (t, a) => t.root.findAll((n) => n.props?.["data-act"] === a && typeof n.type === "string");
const byLabel = (t, l) => t.root.find((n) => n.props?.["data-label"] === l && typeof n.type === "string");
const files = (t) => t.root.findAll((n) => n.type === "input" && n.props.type === "file");
afterEach(() => { host.on = true; act(() => { while (mounted.length) mounted.pop().unmount(); }); });

describe("buttons that write, while not tested yet", () => {
  it("are drawn, switched off, with Not tested yet beside them; nothing is sent", () => {
    host.on = false;
    host.cards = cards({ isOwner: true, chooserFor: CAM.tid });
    let t = render(<CardMachines />);
    expect(files(t).every((i) => i.props.disabled === true)).toBe(true);
    expect(t.root.findAll((n) => n.props?.["data-testid"] === "not-tested").length).toBeGreaterThan(0);
    // The handler itself refuses too, not only the disabled control.
    act(() => { files(t)[0].props.onChange({ target: { files: [{}], value: "" } }); });
    expect(host.cards.onPick).not.toHaveBeenCalled();
    host.cards = cards({ isOwner: true, typed: { tid: TYPED.tid, photo: null, text: "5" } });
    t = render(<CardMachines />);
    expect(byAct(t, "typed-submit")[0].props.disabled).toBe(true);
    act(() => { byAct(t, "typed-submit")[0].props.onClick(); });
    expect(host.cards.submitTypedOnly).not.toHaveBeenCalled();
    host.cards = cards({ isOwner: true, typed: { tid: CAM.tid, photo: { base64: "QQ==" }, text: "5" } });
    t = render(<CardMachines />);
    act(() => { byAct(t, "typed-submit")[0].props.onClick(); });
    expect(host.cards.submitTyped).not.toHaveBeenCalled();
    host.cards = cards({ work: { [CAM.tid]: { phase: "failed", reason: "dup", canReplace: true } }, lastPhoto: { current: { [CAM.tid]: "QQ==" } } });
    t = render(<CardMachines />);
    act(() => { byAct(t, "replace-capture")[0].props.onClick(); });
    expect(host.cards.send).not.toHaveBeenCalled();
    host.cards = cards({ isOwner: true }); host.terms = terms({ form: { mode: "move", tid: ROW.tid }, base: ROW });
    t = render(<CardTerminals />);
    expect(byAct(t, "ts-submit")[0].props.disabled).toBe(true);
    submitForm(t);
    expect(host.terms.call).not.toHaveBeenCalled();
    expect(byAct(t, "ts-reinstate")).toHaveLength(0);
    host.terms = terms({ confirmRetire: ROW.tid });
    t = render(<CardTerminals />);
    expect(t.root.find((n) => n.props?.["data-alert"] === `Yes, Retire ${ROW.tid}`).props.disabled).toBe(true);
    expect(byAct(t, "ts-reinstate")[0].props.disabled).toBe(true);
    act(() => { t.root.find((n) => n.props?.["data-alert"] === `Yes, Retire ${ROW.tid}`).props.onClick(); });
    act(() => { byAct(t, "ts-reinstate")[0].props.onClick(); });
    expect(host.terms.call).not.toHaveBeenCalled();
    // One job per write, as the host file lists them.
    for (const j of ["capture-photo", "capture-typed", "typed-only", "replace-capture", "move", "retire", "reinstate"]) expect(host.jobs.has(j), j).toBe(true);
  });

  it("each terminal form asks for its own job", () => {
    host.on = false; host.jobs.clear();
    host.cards = cards({ isOwner: true });
    for (const [form, job] of [[{ mode: "add" }, "terminal-add"], [{ mode: "add", prefill: { tid: "ABCD1234", bank: "standard-bank", mid: "" } }, "assign"], [{ mode: "edit", tid: ROW.tid }, "terminal-edit"], [{ mode: "replace", tid: ROW.tid }, "replace-tid"]]) {
      host.terms = terms({ form, base: form.tid ? ROW : null });
      const t = render(<CardTerminals />);
      expect(host.jobs.has(job), job).toBe(true);
      submitForm(t);
      expect(host.terms.call).not.toHaveBeenCalled();
    }
  });
});

// ── Card Machines ────────────────────────────────────────────────────────────
const CAM = { tid: "90000001", storeId: "pe", tillId: "t1", label: "Shop A Till 1" };
const EMAIL = { tid: "90000002", storeId: "pe", tillId: "t2", label: "Shop A Till 2", capture: "email" };
const TYPED = { tid: "90000003", storeId: "tr", tillId: "t2", label: "Shop B Till 2", capture: "typed" };
const cards = (x = {}) => {
  const list = x.list || [CAM, EMAIL, TYPED];
  return {
    isOwner: false, assignTid: null, settingsOpen: false, setSettingsOpen: vi.fn(), terminals: Object.fromEntries(list.map((t) => [t.tid, t])),
    intake: {}, nowMs: Date.parse("2026-12-23T10:00:00+02:00"), today: "2026-12-23", work: {}, lastPhoto: { current: {} }, lastTyped: { current: {} },
    chooserFor: null, setChooserFor: vi.fn(), typed: null, setTyped: vi.fn(), attaching: false, received: new Set(),
    cardGroups: [{ section: 2, name: "Section 2", cards: list }], terminalList: list, arrived: new Set(), refused: new Map(),
    summary: { line: "Waiting for 2 · 1 clean", waiting: 2, byTid: new Map() },
    send: vi.fn(), onPick: vi.fn(() => () => "picked"), onTypedPhoto: vi.fn((tid) => `typedPhoto:${tid}`), submitTyped: vi.fn(), submitTypedOnly: vi.fn(),
    ...x,
  };
};
const till = (t, tid) => t.root.find((n) => n.props?.["data-tid"] === tid && typeof n.type === "string");

describe("Card Machines", () => {
  it("loads, then says which of the two empty states it is", () => {
    host.cards = null;
    expect(render(<CardMachines />).root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
    host.cards = cards({ list: [], terminals: {} });
    expect(all(render(<CardMachines />))).toMatch(/No card machines are registered yet/);
    host.cards = cards({ list: [], terminals: { [CAM.tid]: CAM } });
    expect(all(render(<CardMachines />))).toMatch(/no card machines in your section yet/);
  });

  it("staff: a camera till opens the chooser with camera and gallery only; an email till cannot be tapped; a typed till is Junid's", () => {
    nav.push = vi.fn();
    host.cards = cards();
    let t = render(<CardMachines />);
    expect(all(t)).toMatch(/Waiting for 2 · 1 clean/);
    expect(t.root.findAll((n) => n.props?.["data-act"] === "settings")).toHaveLength(0);
    expect(till(t, EMAIL.tid).type).toBe("div");
    expect(till(t, TYPED.tid).type).toBe("div");
    expect(all(t)).toMatch(/Junid enters this/);
    act(() => { till(t, CAM.tid).props.onClick(); });
    expect(host.cards.setTyped).toHaveBeenCalledWith(null);
    expect(host.cards.setChooserFor).toHaveBeenCalledWith(CAM.tid);
    host.cards = cards({ chooserFor: CAM.tid });
    t = render(<CardMachines />);
    expect(files(t).map((i) => i.props.capture)).toEqual(["environment", undefined]);
    for (const i of files(t)) act(() => { i.props.onChange({ target: { files: [], value: "" } }); });
    expect(host.cards.onPick.mock.calls).toEqual([[CAM.tid], [CAM.tid]]);
    expect(byAct(t, "type-total")).toHaveLength(0);
  });

  it("the owner: the gear, Type the Total in the chooser, and the typed-only box", () => {
    nav.push = vi.fn();
    host.cards = cards({ isOwner: true, chooserFor: CAM.tid });
    let t = render(<CardMachines />);
    act(() => { byAct(t, "settings")[0].props.onClick(); });
    expect(nav.push).toHaveBeenCalledWith("you.cards.terminals");
    act(() => { byAct(t, "type-total")[0].props.onClick(); });
    expect(host.cards.setChooserFor).toHaveBeenCalledWith(null);
    expect(host.cards.setTyped).toHaveBeenCalledWith({ tid: CAM.tid, photo: null, text: "" });
    expect(till(t, TYPED.tid).type).toBe("button");

    host.cards = cards({ isOwner: true, typed: { tid: TYPED.tid, photo: null, text: "" } });
    t = render(<CardMachines />);
    expect(all(t)).toMatch(/Type the total to submit\./);
    expect(byAct(t, "typed-submit")[0].props.disabled).toBe(true);
    host.cards = cards({ isOwner: true, typed: { tid: TYPED.tid, photo: null, text: "2250" } });
    t = render(<CardMachines />);
    act(() => { byAct(t, "typed-submit")[0].props.onClick(); });
    expect(host.cards.submitTypedOnly).toHaveBeenCalledWith(TYPED.tid);
  });

  it("the owner's typed total on a camera till waits for the photo and the figure, then submits", () => {
    host.cards = cards({ isOwner: true, typed: { tid: CAM.tid, photo: null, text: "" } });
    let t = render(<CardMachines />);
    expect(all(t)).toMatch(/Add the slip photo and type the total to submit\./);
    expect(files(t).map((i) => i.props.onChange)).toEqual([`typedPhoto:${CAM.tid}`, `typedPhoto:${CAM.tid}`]);
    host.cards = cards({ isOwner: true, typed: { tid: CAM.tid, photo: { base64: "QQ==" }, text: "12" } });
    t = render(<CardMachines />);
    expect(all(t)).toMatch(/Photo attached/);
    expect(byAct(t, "typed-submit")[0].props.disabled).toBe(false);
    act(() => { byAct(t, "typed-submit")[0].props.onClick(); });
    expect(host.cards.submitTyped).toHaveBeenCalled();
  });

  it("states under a till: sending, received, the server's refusal with Replace, the mailbox's refusal, no card sales, unreadable feed", () => {
    host.cards = cards({ work: { [CAM.tid]: { phase: "busy", sending: true } } });
    expect(all(render(<CardMachines />))).toMatch(/Sending…/);
    host.cards = cards({ work: { [CAM.tid]: { phase: "received" } }, arrived: new Set([CAM.tid]), received: new Set([CAM.tid]) });
    let t = render(<CardMachines />);
    expect(all(t)).toMatch(/Received/);
    expect(t.root.findAll((n) => n.props?.["aria-label"] === "today's slip is received")).toHaveLength(1);
    const lastPhoto = { current: { [CAM.tid]: "QQ==" } }, lastTyped = { current: {} };
    host.cards = cards({ work: { [CAM.tid]: { phase: "failed", reason: "Already captured today; resubmit as a correction.", canReplace: true } }, lastPhoto, lastTyped });
    t = render(<CardMachines />);
    expect(all(t)).toMatch(/resubmit as a correction/);
    act(() => { byAct(t, "replace-capture")[0].props.onClick(); });
    expect(host.cards.send).toHaveBeenCalledWith(CAM.tid, "QQ==", true, undefined);
    host.cards = cards({ isOwner: true, work: { [TYPED.tid]: { phase: "failed", reason: "x", canReplace: true } }, lastTyped: { current: { [TYPED.tid]: "5" } } });
    t = render(<CardMachines />);
    act(() => { byAct(t, "replace-typed")[0].props.onClick(); });
    expect(host.cards.submitTypedOnly).toHaveBeenCalledWith(TYPED.tid, true);
    host.cards = cards({ refused: new Map([[EMAIL.tid, "Wrong date on the report."]]), summary: { line: "", waiting: 0, byTid: new Map([[TYPED.tid, "no-card"]]) }, intake: null });
    t = render(<CardMachines />);
    expect(all(t)).toMatch(/Its emailed report arrived today and was not recorded\. +Wrong date on the report\./);
    expect(all(t)).toMatch(/No card sales in POS today/);
    expect(all(t)).toMatch(/cannot be read right now/);
  });

  it("the POS's Assign link opens Card Terminals once, for the owner", () => {
    nav.push = vi.fn();
    host.cards = cards({ isOwner: true, settingsOpen: true, assignTid: "ABCD1234" });
    render(<CardMachines />);
    expect(host.cards.setSettingsOpen).toHaveBeenCalledWith(false);
    expect(nav.push).toHaveBeenCalledWith("you.cards.terminals");
  });
});

// ── Card Terminals ───────────────────────────────────────────────────────────
const STORES = [
  { storeId: "pe", label: "Shop A", section: 2, tills: [{ tillId: "t1", name: "Till 1" }, { tillId: "t2", name: "Till 2" }] },
  { storeId: "tr", label: "Shop B", section: 2, tills: [{ tillId: "t1", name: "Till 1" }] },
];
const ROW = { tid: "90000001", storeId: "pe", tillId: "t1", label: "Shop A Till 1", mid: "123" };
const OLD = { tid: "90000009", storeId: "tr", tillId: "t1", label: "Shop B Till 1", retiredAt: 5 };
const terms = (x = {}) => ({
  stores: STORES, loadErr: null, form: null, setForm: vi.fn(), confirmRetire: null, setConfirmRetire: vi.fn(), busy: false, msg: null, setMsg: vi.fn(),
  rows: [ROW, OLD], call: vi.fn(), base: null, open: [], assign: vi.fn(), groups: [{ section: 2, name: "Section 2", stores: STORES }], today: "2026-12-23",
  nowMs: Date.parse("2026-12-23T10:00:00+02:00"), assignDone: false, setAssignDone: vi.fn(), ...x,
});
const submitForm = (t) => act(() => { t.root.find((n) => n.type === "form").props.onSubmit({ preventDefault() {} }); });

describe("Card Terminals", () => {
  it("is the owner's only, as today", () => {
    host.cards = cards({ isOwner: false }); host.terms = null;
    expect(all(render(<CardTerminals />))).toMatch(/For the Owner Only/);
  });

  it("lists every terminal with today's actions; retired ones only Reinstate", () => {
    host.cards = cards({ isOwner: true }); host.terms = terms();
    const t = render(<CardTerminals />);
    expect(all(t)).toMatch(/90000001 · on Shop A · Till 1 · Both · MID 123/);
    expect(all(t)).toMatch(/retired/);
    for (const a of ["ts-edit", "ts-moved", "ts-replace", "ts-retire"]) expect(byAct(t, a)).toHaveLength(1);
    act(() => { byAct(t, "ts-reinstate")[0].props.onClick(); });
    expect(host.terms.call).toHaveBeenCalledWith({ action: "reinstate", terminal: { tid: OLD.tid } }, `${OLD.tid} reinstated.`);
    act(() => { byAct(t, "ts-edit")[0].props.onClick(); });
    expect(host.terms.setForm).toHaveBeenCalledWith({ mode: "edit", tid: ROW.tid });
  });

  it("Retire asks, Keep It keeps it, Yes retires", () => {
    host.cards = cards({ isOwner: true }); host.terms = terms({ confirmRetire: ROW.tid });
    const t = render(<CardTerminals />);
    act(() => { t.root.find((n) => n.props?.["data-alert"] === "Keep It").props.onClick(); });
    expect(host.terms.setConfirmRetire).toHaveBeenCalledWith(null);
    act(() => { t.root.find((n) => n.props?.["data-alert"] === `Yes, Retire ${ROW.tid}`).props.onClick(); });
    expect(host.terms.call).toHaveBeenCalledWith({ action: "retire", terminal: { tid: ROW.tid } }, `${ROW.tid} retired. Its history stays.`);
  });

  it("Add: the TID is cleaned as typed, store then till, and the payload is today's", () => {
    host.cards = cards({ isOwner: true }); host.terms = terms({ form: { mode: "add" } });
    const t = render(<CardTerminals />);
    act(() => { byLabel(t, "TID").props.onChange({ target: { value: "ab-12 cd" } }); });
    expect(byLabel(t, "TID").props.value).toBe("AB12CD");
    act(() => { byLabel(t, "Store").props.onChange({ target: { value: "pe" } }); });
    act(() => { byLabel(t, "Till").props.onChange({ target: { value: "t2" } }); });
    act(() => { byLabel(t, "Label").props.onChange({ target: { value: " Shop A Till 2 " } }); });
    act(() => { byLabel(t, "MID (optional)").props.onChange({ target: { value: "12a 3" } }); });
    act(() => { t.root.find((n) => n.props?.["data-opt"] === "email").props.onClick(); });
    submitForm(t);
    expect(host.terms.call).toHaveBeenCalledWith({ action: "add", terminal: { tid: "AB12CD", storeId: "pe", tillId: "t2", label: "Shop A Till 2", mid: "12 3", capture: "email" } }, "AB12CD added.");
  });

  it("Replace TID carries store and till; Standard Bank rides along", () => {
    host.cards = cards({ isOwner: true }); host.terms = terms({ form: { mode: "replace", tid: ROW.tid }, base: ROW });
    const t = render(<CardTerminals />);
    act(() => { byLabel(t, "New TID").props.onChange({ target: { value: "NEW1234" } }); });
    act(() => { t.root.find((n) => n.props?.["data-opt"] === "standard-bank").props.onClick(); });
    submitForm(t);
    expect(host.terms.call).toHaveBeenCalledWith({ action: "replace", oldTid: ROW.tid, terminal: { tid: "NEW1234", label: ROW.label, mid: "", capture: "both", bank: "standard-bank" } },
      `${ROW.tid} is retired and NEW1234 now takes its till.`);
  });

  it("Moved: store, till (label suggested), time in SAST, and today's payload", () => {
    host.cards = cards({ isOwner: true }); host.terms = terms({ form: { mode: "move", tid: ROW.tid }, base: ROW });
    const t = render(<CardTerminals />);
    act(() => { byLabel(t, "Now in store").props.onChange({ target: { value: "tr" } }); });
    act(() => { byLabel(t, "Now on till").props.onChange({ target: { value: "t1" } }); });
    expect(byLabel(t, "Label from then").props.value).toBe("Shop B Till 1");
    act(() => { byLabel(t, "Moved at (SAST)").props.onChange({ target: { value: "2026-12-20T09:30" } }); });
    submitForm(t);
    expect(host.terms.call).toHaveBeenCalledWith(
      { action: "move", terminal: { tid: ROW.tid, storeId: "tr", tillId: "t1", label: "Shop B Till 1", effectiveFrom: Date.parse("2026-12-20T09:30:00+02:00") } },
      `${ROW.tid} is on Shop B Till 1 from 2026-12-20 09:30 SAST.`);
  });

  it("the Assign link opens Add, prefilled, once the tills are in", () => {
    host.cards = cards({ isOwner: true, assignTid: "ABCD1234" }); host.terms = terms({ open: [{ tid: "ABCD1234", merchantNo: "777", key: "k" }] });
    render(<CardTerminals />);
    expect(host.terms.setAssignDone).toHaveBeenCalledWith(true);
    expect(host.terms.setForm).toHaveBeenCalledWith({ mode: "add", prefill: { tid: "ABCD1234", bank: "standard-bank", mid: "777" } });
  });

  it("the lines written again from today's drawing are word for word the old file's", () => {
    const old = wholeSource("components/cardrecon/TerminalSettings.jsx");
    const mine = readFileSync(new URL("./P29-cards-terminals.jsx", import.meta.url), "utf8");
    for (const line of [
      'call({ action: "replace", oldTid: form.tid, terminal: { tid: t.tid, label: t.label, mid: t.mid, capture: t.capture, ...(t.bank ? { bank: t.bank } : {}) } },',
      "`${form.tid} is retired and ${t.tid} now takes its till.`);",
      'call({ action: form.mode, terminal: t }, form.mode === "add" ? `${t.tid} added.` : `${t.tid} saved.`);',
      'call({ action: "move", terminal: t },',
      "`${t.tid} is on ${storeName(stores, t.storeId)} ${tillName(stores, t.storeId, t.tillId)} from ${sastWhen(t.effectiveFrom)} SAST.`)}",
      'call({ action: "reinstate", terminal: { tid: r.tid } }, `${r.tid} reinstated.`)',
      // the TID and MID clean-up while typing
      '.toUpperCase().replace(/[^A-Z0-9]/g, "")',
      '.replace(/[^\\d ]/g, "")',
      // a new store clears the till (and, when moving, the suggested label)
      '{ setStoreId(e.target.value); setTillId(""); }',
      '{ setStoreId(e.target.value); setTillId(""); if (!labelTyped) setLabel(""); }',
      // the move form's submit
      "if (ready && !busy) onSubmit({ tid: base.tid, storeId, tillId, label: label.trim(), effectiveFrom: atMs });",
    ]) {
      expect(old.includes(line), `old file: ${line}`).toBe(true);
      expect(mine.includes(line), `new file: ${line}`).toBe(true);
    }
  });

  it("the Assign effect is today's, word for word, deps included", () => {
    const old = wholeSource("components/cardrecon/TerminalSettings.jsx");
    const mine = readFileSync(new URL("./P29-cards-terminals.jsx", import.meta.url), "utf8");
    const from = old.indexOf("    if (!assignTid || assignDone || !stores) return;"), end = "}, [assignTid, assignDone, stores, open]);";
    expect(from).toBeGreaterThan(0);
    const body = old.slice(from, old.indexOf(end, from) + end.length);
    expect(body.split("\n")).toHaveLength(5);
    expect(mine.includes(body)).toBe(true);
  });

  it("the old file's own TerminalForm and MoveForm still submit through these lines", () => {
    // If today's file changes one of them, the word-for-word test above fails: the copy must then be redone.
    const old = wholeSource("components/cardrecon/TerminalSettings.jsx");
    expect(old.match(/setStoreId\(e\.target\.value\); setTillId\(""\);/g)).toHaveLength(2);
  });
});

// ── Cost Watch ───────────────────────────────────────────────────────────────
const DAY = (usd, x = {}) => ({ usd, coverage: 1, byDevice: [{ key: "Till tablet", usd: usd / 2 }], byCause: [{ key: "Orders list", usd: usd / 4 }], unattributedUsd: 0.1, unattributedShare: 0.02, ...x });
const cost = (x = {}) => ({ engineReady: true, isSuperAdmin: true, state: { loading: false }, load: vi.fn(), t: null, y: null, delta: null, shown: null, ...x });

describe("Cost Watch", () => {
  it("the card's own gate, loading, the missing rule, an error, no days", () => {
    host.cost = null;
    expect(render(<CostWatch />).root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
    host.cost = { type: "div" };
    expect(all(render(<CostWatch />))).toMatch(/for the account owner only/);
    host.cost = cost({ state: { loading: true } });
    expect(render(<CostWatch />).root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
    host.cost = cost({ state: { loading: false, error: "denied" } });
    expect(all(render(<CostWatch />))).toMatch(/"cost_watch": \{/);
    host.cost = cost({ state: { loading: false, error: "boom" } });
    expect(all(render(<CostWatch />))).toMatch(/Could Not Read the Cost Data/);
    host.cost = cost();
    expect(all(render(<CostWatch />))).toMatch(/No Measured Days Yet/);
  });

  it("today and yesterday, the ranking with unattributed on its own line, the suggestions; Refresh reloads", () => {
    const t = DAY(4), y = DAY(3, { coverage: 0.5, hoursMissing: [1, 2] });
    host.cost = cost({ t, y, delta: 1, shown: t, state: { loading: false, today: t, yesterday: y, suggestions: { notYetMeasured: true, items: [{ id: "a", title: "Narrow the orders read", costNowUsdPerDay: 1, savingUsdPerDay: 0.5, savingUsdPerMonth: 15, risk: "Low", prompt: "Do the thing." }] } } });
    const r = render(<CostWatch />);
    const s = all(r);
    expect(s).toMatch(/\$4\.00/);
    expect(s).toMatch(/50%\s+of the day measured\s+· 2h missing/);
    expect(s).toMatch(/Up\s+\$1\.00\s+on yesterday/);
    expect(s).toMatch(/not like for like/);
    expect(s).toMatch(/Unattributed — no known device or cause/);
    expect(s).toMatch(/No full day has been measured yet/);
    expect(s).toMatch(/Narrow the orders read/);
    expect(s).not.toMatch(/Do the thing\./);
    act(() => { byAct(r, "show-prompt")[0].props.onClick(); });
    expect(all(r)).toMatch(/Do the thing\./);
    act(() => { byAct(r, "refresh")[0].props.onClick(); });
    expect(host.cost.load).toHaveBeenCalledWith();
  });
});
