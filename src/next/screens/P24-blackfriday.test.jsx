// P24 products.bf on made-up data: it draws the old card's lists and words, the tabs and Select work, and every
// button that saves, posts or makes a photo is off with "Not tested yet" — a tap on it reaches no api call.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = { value: null };
vi.mock("../hosts/P24-blackfriday.jsx", () => ({ useBlackFriday: () => host.value }));
// LongList measures the page (a browser's layout): here every row of every section is simply drawn.
vi.mock("../parts", () => ({ LongList: ({ sections, Row, props, keyOf }) => sections.map((s) => <div key={s.key}><b>{s.label} ({s.count})</b>{s.items.map((x) => <Row key={keyOf(x)} {...props(x)} />)}</div>) }));
// The kit's Cover draws into the page's overlay layer (a browser's document): here it simply draws its children.
vi.mock("../kit", async (real) => ({ ...(await real()), Cover: ({ open, children }) => (open ? <div data-testid="cover">{children}</div> : null) }));
// The float layer is a portal into the page (a browser's document): here it is drawn in place.
vi.mock("react-dom", async (real) => ({ ...(await real()), createPortal: (el) => el }));
import { BlackFriday, BfRow, Float, SlotRow } from "./P24-blackfriday.jsx";
import { ApproveAll30 } from "./P24-blackfriday-approveall.jsx";
import { BfMaxPerWindow, maxDraftOk } from "./P24-blackfriday-more.jsx";
import { makeApproveBig, makeSaveAlbumMax } from "../../components/blackFriday/BlackFridayScreen.engine.jsx";
import { NavProvider, ScreenCtx } from "../nav";
import { tested } from "./P24-blackfriday-parts.jsx";
import { visibleAnchor } from "../../components/blackFriday/cardState.js";

const row = (pid, over = {}) => ({ pid, name: `Item ${pid}`, price: 300, qty: 40, sizes: "M-XL", kind: "clothing", big: true, shown: `https://x/${pid}.jpg`, use: "current", tab: "review", generations: 0, ...over });
const api = new Proxy({}, { get: (o, k) => (o[k] = o[k] || vi.fn(() => Promise.resolve({ ok: true }))) });
const calls = () => Object.values(api).reduce((n, f) => n + (f.mock ? f.mock.calls.length : 0), 0);
function fake(over = {}) {
  const on = Object.fromEntries(["approve", "reject", "reset", "repost", "use", "generate", "retry", "gallery", "replace", "findOnline", "toggle", "longPress"].map((k) => [k, vi.fn()]));
  on.pending = new Set(); on.totals = null; on.thumb = null;
  const rows = [row("a"), row("b", { qty: 31 })];
  return {
    api, on, d: { rejected: [{ pid: "r", name: "Old thing" }], meta: {}, brain: null, cached: false }, t: { review: 2, approved: 0, posted: 0, spentZar: 0 }, tab: "review",
    nNew: 0, nReview: 2, nApproved: 0, nPosted: 0, busy: false, pending: new Set(), gens: {}, selected: new Map(), selectMode: false, queue: { review: [], queued: [] },
    mainRows: rows, naRows: [], apprNoPrice: [], apprNa: [], apprNormal: [], postRows: [], big: rows, mid: [], underRows: [], tot: () => null, tabDone: true, bigToReview: 2,
    goTab: vi.fn(), setSelectMode: vi.fn(), clearSel: vi.fn(), setShowUnder: vi.fn(), setShowRejected: vi.fn(), refreshAll: vi.fn(), run: vi.fn(), ensureAll: vi.fn(), picked: [],
    fileRef: { current: null }, moreRef: { current: null }, mainRef: { current: null }, viewer: null, find: null, quick: null, ...over,
  };
}
const nav = { scrollers: new Map(), stacks: { products: [] }, tab: "products", push: vi.fn(), pop: vi.fn() };
const mock = () => ({ addEventListener() {}, removeEventListener() {}, scrollTop: 0, toggleAttribute() {} });
const draw = (el) => { let r; act(() => { r = create(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true }}>{el}</ScreenCtx.Provider></NavProvider>, { createNodeMock: mock }); }); return r; };
const text = (r) => JSON.stringify(r.toJSON());
const byId = (r, id) => r.root.find((n) => n.props["data-testid"] === id && typeof n.type === "string");

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("window", { innerWidth: 390, innerHeight: 800, addEventListener() {}, removeEventListener() {} }); });
afterEach(() => { vi.unstubAllGlobals(); host.value = null; });

describe("products.bf", () => {
  it("nothing is switched on before its same-writes test and review", () => { for (const a of ["approve", "reject", "bulk", "undo"]) expect(tested(a)).toBe(false); });

  it("draws the totals, the four tabs with counts and the Not tested line", () => {
    host.value = fake();
    const r = draw(<BlackFriday />);
    expect(byId(r, "totals").children.join("")).toContain("To review 2");
    expect(r.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);   // Replace photo is off: no picker drawn
    const t = text(r);
    for (const w of ["New", "To review", "Approved", "Posted", "Not tested yet", "Approve all 30+ (2)", "Rejected (1)", "Show under 13"]) expect(t).toContain(w);
  });

  it("opening not tested yet: Not tested yet, and the way to today's card", () => {
    host.value = { off: true };
    const t = text(draw(<BlackFriday />));
    expect(t).toContain("Not tested yet"); expect(t).toContain("Open in the Current App"); expect(t).not.toContain("To review");
  });

  it("the tabs work; Select is off until bf.select is tested (it saves the selection)", () => {
    const E = host.value = fake();
    const r = draw(<BlackFriday />);
    const sel = byId(r, "select-toggle"); expect(sel.props.disabled).toBe(true); expect(byId(r, "select-not-tested").children).toEqual(["Not tested yet"]); act(() => { sel.props.onClick(); });
    expect(E.setSelectMode).not.toHaveBeenCalled(); expect(E.clearSel).not.toHaveBeenCalled();
    const seg = r.root.find((n) => n.props.label === "Black Friday lists" && typeof n.props.onChange === "function");
    act(() => { seg.props.onChange("posted"); });
    expect(E.goTab).toHaveBeenCalledWith("posted");
  });

  it("Approve all 30+ is off and reaches no api", async () => {
    const E = host.value = fake();
    const r = draw(<BlackFriday />);
    const b = r.root.find((n) => n.type === "button" && n.props["data-testid"] === "approve-big");
    expect(b.props.disabled).toBe(true);
    await act(async () => { b.props.onClick && b.props.onClick(); });
    expect(E.ensureAll).not.toHaveBeenCalled(); expect(E.run).not.toHaveBeenCalled(); expect(calls()).toBe(0);
  });

  it("a row: its words, and every saving button off, with no tap reaching the engine", () => {
    const E = host.value = fake();
    const r = draw(<BfRow r={row("a", { failed: { reason: "timeout" } })} gen={null} picked={false} />);
    const t = text(r);
    expect(t).toContain("Item a"); expect(t).toContain("R300"); expect(t).toContain("M-XL"); expect(t).toContain("Not tested yet");
    const caps = r.root.findAll((n) => n.type === "button" && /nx-cap\b/.test(n.props.className || ""));
    const ids = caps.map((b) => b.props["data-testid"]);
    expect(ids).toContain("approve-a"); expect(ids).toContain("reject-a");
    for (const b of caps) {
      expect(b.props.disabled).toBe(true); expect(b.props.onClick).toBeUndefined();
    }
    for (const k of ["approve", "reject", "use", "generate", "replace", "findOnline", "reset", "repost"]) expect(E.on[k]).not.toHaveBeenCalled();
    expect(calls()).toBe(0);
  });

  it("a row in Select mode: the tick is off until bf.select is tested", () => {
    const E = host.value = fake({ selectMode: true });
    const r = draw(<BfRow r={row("a")} gen={null} picked={false} />);
    act(() => { byId(r, "sel-a").props.onClick(); });
    expect(E.on.toggle).not.toHaveBeenCalled(); expect(calls()).toBe(0);
  });

  it("Not tested yet is said once in the list, at the top; every off button on a row stays off, its title saying so; photos whole", () => {
    host.value = fake();
    const r = draw(<BlackFriday />);
    const words = (node) => node.findAll((n) => true).flatMap((n) => n.children.filter((c) => typeof c === "string")).join(" ");
    for (const pid of ["a", "b"]) {
      const row = byId(r, `row-${pid}`);
      expect(words(row)).not.toContain("Not tested yet");
      const off = row.findAll((n) => n.type === "button" && n.props["data-act"] && n.props.disabled);
      expect(off.length).toBeGreaterThan(0);
      for (const b of off) expect(b.props.title).toBe("Not tested yet");
      expect(byId(r, `thumb-img-${pid}`).props.style).toMatchObject({ objectFit: "contain" });
    }
    // once at the top of the list. Kept apart: Select's own note in the header, and Approve all 30+'s reason under it
    // (S145F's control at the top, one line, not a row).
    const list = words(r.root).replace(words(byId(r, "select-not-tested")), "").replace(words(byId(r, "approve-big")), "");
    expect(list.match(/Not tested yet/g)).toHaveLength(1);
  });

  it("the opened photo fills its box and is fitted inside it (contain), so it shows at any width", () => {
    const a = row("a");
    host.value = fake({ api: { photos: null, thumb: null }, viewer: { pid: "a" }, viewerRow: a, viewerIx: 0, viewerList: [a], viewerAt: { current: null }, savePlace: vi.fn(), setViewer: vi.fn(), stepViewer: vi.fn(), approveInViewer: vi.fn(), useFromViewer: vi.fn(), regenerateInViewer: vi.fn(), setZoom: vi.fn(), note: null });
    const r = draw(<BlackFriday />);
    const imgs = r.root.findAll((n) => n.type === "img" && n.props["data-testid"] === "viewer-img");
    expect(imgs.length).toBeGreaterThan(0);
    for (const img of imgs) {
      expect(img.props.style).toMatchObject({ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" });
      expect(img.parent.parent.type).toBe("button"); expect(img.parent.parent.props.className).toMatch(/\bnx-ph\b/);   // .nx-ph is position: relative
    }
  });

  it("a decided row shows only its result and Undo, as today: no Find Box / Upload Box", () => {
    const E = host.value = fake();
    E.on.boxApi = { boxFind: vi.fn(), boxUpload: vi.fn() };
    const shoe = (over) => row("s", { kind: "sneakers", category: "Footwear", ...over });
    const boxes = (r) => r.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === "box-s").length;
    expect(boxes(draw(<BfRow r={shoe()} gen={null} picked={false} />))).toBe(1);   // undecided: the boxes, as today
    const r = draw(<BfRow r={shoe({ _settled: { label: "Approved ✓", undo: vi.fn() } })} gen={null} picked={false} />);
    expect(boxes(r)).toBe(0);
    expect(text(r)).toContain("Approved ✓"); expect(byId(r, "settled-undo-s")).toBeTruthy();
    expect(boxes(draw(<BfRow r={shoe({ _gone: true })} gen={null} picked={false} />))).toBe(0);
  });

  it("each row carries data-row-pid, which today's cardState.js reads to remember the product you were at", () => {
    host.value = fake();
    const r = draw(<BlackFriday />);
    expect(byId(r, "row-a").props["data-row-pid"]).toBe("a"); expect(byId(r, "row-b").props["data-row-pid"]).toBe("b");
  });

  it("Select with something ticked: the note sits inside the Select bar above Clear, and nothing is drawn over the bar", () => {
    const note = "2 selected — your selection was kept";
    const E = host.value = fake({ selectMode: true, selected: new Map([["a", 1], ["b", 1]]), note, setNote: vi.fn(), toast: { text: "Approved", undo: vi.fn() }, bar: "3 new" });
    const r = draw(<BlackFriday />);
    const bar = byId(r, "select-bar");
    const inBar = bar.findAll((n) => typeof n.type === "string" && n.props["data-testid"]).map((n) => n.props["data-testid"]).filter((t) => t !== "select-bar");
    expect(inBar).toContain("bulk-note"); expect(inBar).toContain("note-close");
    expect(inBar.indexOf("bulk-note")).toBeLessThan(inBar.indexOf("bulk-clear"));   // above the bar's own row, never over it
    expect(inBar[0]).toBe("bulk-note");   // the bar's first thing
    act(() => { byId(r, "note-close").props.onClick(); });
    expect(E.setNote).toHaveBeenCalledWith(null);
    // the float layer sits at the same bottom as the bar: while something is ticked its stack is kept (the Undo toast,
    // the error, the new-rows bar) but lifted above the bar's measured height, and the note is not in it (it is in the bar)
    vi.stubGlobal("document", { getElementById: (id) => (id === "nx-float" ? {} : null) });
    const withErr = { ...E, error: "Could not save" };
    const up = draw(<Float E={withErr} barH={132} />);
    const stack = byId(up, "float-stack");
    expect(stack.props.style.marginBottom).toBeGreaterThanOrEqual(132);   // its bottom is above the bar's top: Clear is not covered
    for (const t of ["toast", "toast-undo", "error", "new-bar"]) expect(byId(up, t)).toBeTruthy();
    expect(up.root.findAll((n) => typeof n.type === "string" && ["note", "note-box", "bulk-note", "note-close"].includes(n.props["data-testid"]))).toHaveLength(0);
    // before the bar is measured: lifted by the room next.css keeps for a bar
    expect(byId(draw(<Float E={withErr} />), "float-stack").props.style.marginBottom).toBeGreaterThanOrEqual(150);
    // only the note while ticked: it is in the bar, so the float layer draws nothing
    expect(draw(<Float E={{ ...E, toast: null, bar: null }} barH={132} />).toJSON()).toBeNull();
    // the screen hands the bar's measured height to the float stack
    let measured;
    act(() => { measured = create(<NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true }}><BlackFriday /></ScreenCtx.Provider></NavProvider>,
      { createNodeMock: (el) => ({ ...mock(), getBoundingClientRect: () => ({ height: el.props["data-testid"] === "select-bar" ? 171 : 0 }) }) }); });
    expect(byId(measured, "float-stack").props.style.marginBottom).toBe(181);
    act(() => { measured.unmount(); });
    // with nothing ticked the float stack is back, the note in it
    const f = draw(<Float E={{ ...E, selected: new Map() }} />);
    expect(byId(f, "float-stack")).toBeTruthy(); expect(byId(f, "float-stack").props.style.marginBottom).toBeUndefined(); expect(byId(f, "note-box")).toBeTruthy(); expect(byId(f, "toast")).toBeTruthy();
    // and Select off: no Select bar, the note in the float layer only
    const off = draw(<Float E={{ ...E, selectMode: false }} />);
    expect(byId(off, "note-box")).toBeTruthy();
  });

  it("X1: the saved place (bf.card.ui anchor) is taken again once the screen has drawn a tab change, Select or Show under 13", () => {
    // The engine's own save runs before this screen draws the change (the host's store): it saw the old rows. The screen
    // saves again two frames after drawing it; with today's visibleAnchor read off the rows actually drawn.
    const q = [];
    vi.stubGlobal("requestAnimationFrame", (f) => { q.push(f); return q.length; });
    vi.stubGlobal("cancelAnimationFrame", (n) => { q[n - 1] = null; });
    const flush = () => { while (q.some(Boolean)) { const f = q.find(Boolean); q[q.indexOf(f)] = null; f(); } };
    let r = null; const saved = [];
    const doc = { querySelectorAll: () => r.root.findAll((n) => typeof n.type === "string" && n.props["data-row-pid"] != null)
      .map((n, i) => ({ getAttribute: () => n.props["data-row-pid"], getBoundingClientRect: () => ({ top: 120 + i * 150, bottom: 270 + i * 150 }) })) };
    const savePlace = vi.fn(() => saved.push(visibleAnchor(doc)));
    const review = [row("r1"), row("r2")], appr = [row("a1", { tab: "approved" }), row("a2", { tab: "approved" })];
    const own = new Proxy({}, { get: (o, k) => (o[k] = o[k] || vi.fn(() => Promise.resolve({ ok: true }))) });   // Approved's Done approving reads its own
    const onReview = fake({ api: own, savePlace, mainRows: review, big: review });
    const onApproved = { ...onReview, tab: "approved", mainRows: appr, big: [], apprNormal: appr };
    const wrap = () => <NavProvider nav={nav}><ScreenCtx.Provider value={{ id: 1, top: true, active: true }}><BlackFriday /></ScreenCtx.Provider></NavProvider>;
    host.value = onReview;
    act(() => { r = create(wrap(), { createNodeMock: mock }); });
    flush();
    expect(savePlace).not.toHaveBeenCalled();                     // the first draw saves nothing (nor does today's card)
    // what the engine's own save would read at its moment: the rows still drawn, To review's
    expect(visibleAnchor(doc).pid).toBe("r1");
    host.value = onApproved;
    act(() => { r.update(wrap()); });
    expect(savePlace).not.toHaveBeenCalled();                     // not before the rows are laid out
    flush();
    expect(saved).toEqual([{ pid: "a1", top: 120 }]);             // Approved's first row, as today's card saves it
    // a redraw that changes none of them (a new list, a count): nothing more is saved
    host.value = { ...onApproved, t: { ...onApproved.t, approved: 9 } };
    act(() => { r.update(wrap()); }); flush();
    expect(savePlace).toHaveBeenCalledTimes(1);
    // Show under 13 and Select each save again after the draw
    host.value = { ...onReview, showUnder: true, under: { review: [] } };
    act(() => { r.update(wrap()); }); flush();
    host.value = { ...host.value, selectMode: true };
    act(() => { r.update(wrap()); }); flush();
    expect(saved.map((a) => a.pid)).toEqual(["a1", "r1", "r1"]);
    // the screen taken away before the frames come: nothing saved after it
    host.value = onApproved;
    act(() => { r.update(wrap()); });
    act(() => { r.unmount(); }); flush();
    expect(savePlace).toHaveBeenCalledTimes(3);
  });

  it("S145L's lifts are wired but off: Approve all 30+, a posting time and the album size reach no api", async () => {
    const run = vi.fn((fn) => fn());
    const E = fake({ run, d: { ...fake().d, brain: { albumMax: 30, days: { "2026-12-24": [{ i: 0, at: "09:00", size: 10 }] } } } });
    const S = { today: ["2026-12-24", [{ i: 0, at: "09:00", size: 10 }]], editing: "2026-12-24|0", setEditing: vi.fn(), maxDraft: "12", setMaxDraft: vi.fn(), albumMax: 30 };
    // Approve all 30+, with the real makeApproveBig handed in
    let r = draw(<ApproveAll30 E={E} lift={makeApproveBig} />);
    expect(byId(r, "approve-big").props.disabled).toBe(true);
    await act(async () => { await byId(r, "approve-big").props.onClick(); });
    // a posting time: even with the row marked editing, no time box while "schedule" is off; the row's tap opens nothing
    r = draw(<SlotRow S={S} sl={S.today[1][0]} E={E} sameDay={false} ok={tested("schedule")} />);
    expect(r.root.findAll((n) => n.props["data-testid"] === "sched-time-2026-12-24|0").length).toBe(0);
    const slot = byId(r, "sched-slot-2026-12-24|0");
    expect(slot.props.disabled).toBe(true);
    act(() => { slot.props.onClick(); });
    expect(S.setEditing).not.toHaveBeenCalled();
    // the album size, with the real makeSaveAlbumMax: the copied rule would allow "12", the switch keeps it off
    expect(maxDraftOk("12", 30)).toBe(true); expect(maxDraftOk("30", 30)).toBe(false); expect(maxDraftOk("4", 30)).toBe(false); expect(maxDraftOk("31", 30)).toBe(false); expect(maxDraftOk("", 30)).toBe(false);
    r = draw(<BfMaxPerWindow S={S} busy={false} onSave={makeSaveAlbumMax({ maxDraft: S.maxDraft, setMaxDraft: S.setMaxDraft, run, api })} />);
    expect(byId(r, "scheduling-max-save").props.disabled).toBe(true);
    act(() => { byId(r, "scheduling-max-save").props.onClick(); });
    expect(S.setMaxDraft).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled(); expect(E.ensureAll).not.toHaveBeenCalled(); expect(calls()).toBe(0);
  });
});
