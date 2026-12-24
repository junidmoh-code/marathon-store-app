// ─── P30-network: TV ADS DRAWS THE AD, THE BACKGROUNDS AND THE BANNER, AND CALLS ONLY TODAY'S ACTIONS ──
// The three hooks are today's code (lifted; lift.test.js proves it). Here the host's values are made up,
// and the kit is drawn as plain elements.
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const h = vi.hoisted(() => ({ ad: null, choice: null, bg: null, promo: null }));
const gate = vi.hoisted(() => ({ off: true }));
const toasts = vi.hoisted(() => []);
vi.mock("../../firebase", () => ({ database: {}, functions: {}, storage: {}, auth: {} }));
vi.mock("../hosts/P30-network.jsx", () => ({ useTvAd: () => h.ad, useTvChoice: () => h.choice, useTvBackgrounds: () => h.bg, useTvPromo: () => h.promo }));
vi.mock("../engine", () => ({ useRoot: () => ({}) }));
vi.mock("../nav", () => ({ useNav: () => ({ pop: () => {} }) }));
vi.mock("../writes", () => ({ MADE_UP: false, writeSwitch: () => () => !gate.off }));   // the one switch, turned by the test
// The off view reads one division's backgrounds as today's card does (utils/tvBackgrounds): the read is fed
// made-up photos here, and every database write fails the test.
const db = vi.hoisted(() => ({ reads: [], val: null, writes: [] }));
vi.mock("firebase/database", () => {
  const w = (name) => (...a) => { db.writes.push(name); throw new Error(`write ${name} while off`); };
  return { ref: (_d, path) => ({ path }), onValue: (r, cb) => { db.reads.push(r.path); cb({ val: () => db.val }); return () => {}; },
    set: w("set"), update: w("update"), remove: w("remove"), push: w("push"), runTransaction: w("runTransaction") };
});
vi.mock("../kit", async () => {
  const R = await import("react");
  const box = (name) => ({ children, title, sub, value, header, footer, text, right, button, icon, check, red, ...p }) =>
    R.createElement(p.onClick ? "button" : "div", { ...p, "data-part": name }, header, title, sub, value, text, right, children, footer);
  return {
    Page: box("Page"), Group: box("Group"), Row: box("Row"), Warn: ({ text }) => R.createElement("span", null, text), Icon: () => null,
    SkeletonRows: () => R.createElement("div", { "data-part": "Skeleton" }), showToast: (t) => toasts.push(t),
    SwitchRow: ({ title, sub, on, onChange, disabled }) => R.createElement("button", { "data-part": "SwitchRow", "data-title": title, disabled, onClick: () => onChange(!on) }, title, sub),
    Segmented: ({ label, options, value, onChange }) => R.createElement("div", { "data-seg": label }, options.map(([v, t]) => R.createElement("button", { key: v, "data-v": v, "aria-pressed": v === value, onClick: () => onChange(v) }, t))),
    Alert: ({ open, title, buttons }) => (open ? R.createElement("div", { "data-part": "Alert" }, title, buttons.map((b) => R.createElement("button", { key: b.text, disabled: b.disabled, onClick: b.onClick, "data-alert": b.text }, b.text))) : null),
  };
});

const { TvScreens } = await import("./P30-network-tv.jsx");

const fn = () => vi.fn();
const ad = (x = {}) => ({ loaded: true, settings: { enabled: true, mediaUrl: "https://example.com/ad.jpg", mediaType: "image", updatedAt: 0 }, uploading: false, removing: false, confirmRemove: false, error: "",
  intervalMinInput: "15", intervalSecInput: "0", durationMinInput: "2", durationSecInput: "0", setIntervalMinInput: fn(), setIntervalSecInput: fn(), setDurationMinInput: fn(), setDurationSecInput: fn(),
  toggleEnabled: fn(), onFile: fn(), removeAd: fn(), setConfirmRemove: fn(), commitInterval: fn(), commitDuration: fn(), ...x });
const P1 = { id: "p1", url: "https://example.com/1.jpg", thumbUrl: "https://example.com/1t.jpg", name: "Wall one", days: [], order: 1 };
const P2 = { id: "p2", url: "https://example.com/2.jpg", name: "Wall two", days: [1, 2], order: 2 };
const bg = (x = {}) => ({ engineReady: true, cfg: { photos: [P1, P2], mode: "rotate", defaultId: "p1", rotateSeconds: 300 }, shown: [P1, P2], dayFilter: null, today: 2, onScreen: P1, defaultPhoto: P1,
  confirmId: "", uploading: "", error: "", dayLabel: "", dayTagged: 0, minInput: "5", secInput: "0", setMinInput: fn(), setSecInput: fn(),
  setDayFilter: fn(), tapDay: fn(), move: fn(), save: fn(), removePhoto: fn(), setConfirmId: fn(), onFiles: fn(), commitRotate: fn(), ...x });
const promo = (x = {}) => ({ engineReady: true, cfg: { enabled: false, style: "tape" }, showing: null, uploading: false, error: "", save: fn(), onFile: fn(), ...x });

const text = (n) => (typeof n === "string" ? n : (n?.children || []).map(text).join(" "));
const squash = (t) => text({ children: [].concat(t.toJSON()) }).replace(/\s+/g, "");
const has = (t, s) => expect(squash(t)).toContain(s.replace(/\s+/g, ""));
const mounted = [];
const render = (v) => { Object.assign(h, v); let t; act(() => { t = TestRenderer.create(<TvScreens />); }); mounted.push(t); return t; };
const byAct = (t, a) => t.root.findAll((n) => n.props?.["data-act"] === a && typeof n.type === "string");
const sw = (t, title) => t.root.find((n) => n.props?.["data-title"] === title);
afterEach(() => { act(() => { while (mounted.length) mounted.pop().unmount(); }); gate.off = true; toasts.length = 0; });

describe("TV Ads, the new screen", () => {
  it("waits for every part (nothing jumps); a part that does not answer is drawn with its own placeholder after a moment", () => {
    vi.useFakeTimers();
    try {
      gate.off = false;
      const t = render({ ad: null, choice: { division: "marathon", setDivision: fn(), busy: false }, bg: React.createElement("div"), promo: React.createElement("div") });
      expect(t.root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);
      expect(squash(t)).not.toContain("Loadingbackgrounds…");
      act(() => { vi.advanceTimersByTime(1600); });
      expect(t.root.findAll((n) => n.props?.["data-part"] === "Skeleton")).toHaveLength(1);   // the ad's own
      has(t, "Loading backgrounds…"); has(t, "Loading promo banner…");
    } finally { vi.useRealTimers(); }
  });

  it("draws the ad, every photo with its days, the mode and the banner", () => {
    gate.off = false;
    const t = render({ ad: ad(), choice: { division: "marathon", setDivision: fn(), busy: false }, bg: bg(), promo: promo() });
    for (const s of ["Show on TV", "The overlay will pop up on the queue screen.", "Remove Ad", "Every", "For", "TV Background", "2 photos. Today the TV rotates",
      "On TV Now · Default · Wall one", "Wall two", "Move Earlier", "Make Default", "Remove Photo", "Add Marathon Photos", "Default Photo", "Rotate Photos",
      "Change photo every", "TV Promo Banner", "Off: the TV shows its normal footer.", "Black Friday Tape", "My Photo"]) has(t, s);
    expect(byAct(t, "photo-day")).toHaveLength(14);
  });

  it("every control that writes is switched off, with Not tested yet beside it", () => {
    const A = ad(), B = bg(), Pr = promo();
    const t = render({ ad: A, choice: { division: "marathon", setDivision: fn(), busy: false }, bg: B, promo: Pr });
    expect(sw(t, "Show on TV").props.disabled).toBe(true);
    expect(sw(t, "TV Promo Banner").props.disabled).toBe(true);
    for (const a of ["remove-ad", "photo-day", "move-later", "make-default", "remove-photo"]) for (const b of byAct(t, a)) expect(b.props.disabled).toBe(true);
    for (const i of t.root.findAll((n) => n.type === "input")) expect(i.props.disabled).toBe(true);
    expect(byAct(t, "open-current-app")).toHaveLength(1);   // backgrounds save thumbnails when opened: not opened at all
    expect(t.root.findAll((n) => n.props?.["data-v"] === "default")).toHaveLength(0);
    act(() => { t.root.find((n) => n.props?.["data-v"] === "photo").props.onClick(); });
    expect(B.save).not.toHaveBeenCalled(); expect(Pr.save).not.toHaveBeenCalled();
    has(t, "Not tested yet");
  });

  it("while backgrounds are off, the photos of the TV chosen are shown, read only: one read of that TV's own node, no write", () => {
    db.reads.length = 0; db.writes.length = 0;
    db.val = { mode: "rotate", defaultId: "a", rotateSeconds: 300, photos: { a: { url: "https://example.com/a.jpg", thumbUrl: "https://example.com/at.jpg", name: "Made-up wall", order: 1 }, b: { url: "https://example.com/b.jpg", name: "Made-up two", days: [1, 2], order: 2 } } };
    const setDivision = fn();
    const t = render({ ad: ad(), choice: { division: "concrete", setDivision, busy: false }, bg: null, promo: promo() });
    expect(db.reads).toEqual(["settings/tvBackgroundsConcrete"]);
    const imgs = t.root.findAll((n) => n.type === "img").map((n) => n.props.src);
    expect(imgs).toEqual(expect.arrayContaining(["https://example.com/at.jpg", "https://example.com/b.jpg"]));
    has(t, "2 Photos · Rotate Photos"); has(t, "Default"); has(t, "Mon Tue");
    for (const a of ["photo-day", "move-later", "make-default", "remove-photo", "add-backgrounds"]) expect(byAct(t, a)).toHaveLength(0);
    act(() => { t.root.find((n) => n.props?.["data-v"] === "marathon").props.onClick(); }); expect(setDivision).toHaveBeenCalledWith("marathon");
    expect(db.writes).toEqual([]);
    db.val = null;
  });

  it("once tested, each control calls today's action", () => {
    gate.off = false;
    const A = ad(), B = bg(), Pr = promo();
    const t = render({ ad: A, choice: { division: "marathon", setDivision: fn(), busy: false }, bg: B, promo: Pr });
    act(() => { sw(t, "Show on TV").props.onClick(); }); expect(A.toggleEnabled).toHaveBeenCalled();
    act(() => { byAct(t, "photo-day")[0].props.onClick(); }); expect(B.tapDay).toHaveBeenCalledWith(P1, 1);
    act(() => { byAct(t, "move-later")[0].props.onClick(); }); expect(B.move).toHaveBeenCalledWith(P1, 1);
    act(() => { byAct(t, "make-default")[1].props.onClick(); }); expect(B.save).toHaveBeenCalledWith({ defaultId: "p2" });
    act(() => { t.root.find((n) => n.props?.["data-v"] === "default").props.onClick(); }); expect(B.save).toHaveBeenCalledWith({ mode: "default" });
    act(() => { sw(t, "TV Promo Banner").props.onClick(); }); expect(Pr.save).toHaveBeenCalledWith({ enabled: true });
    act(() => { t.root.find((n) => n.props?.["data-v"] === "photo").props.onClick(); }); expect(Pr.save).toHaveBeenCalledWith({ style: "photo" });
    const blur = t.root.find((n) => n.props?.["data-act"] === "interval-min"); act(() => { blur.props.onBlur(); }); expect(A.commitInterval).toHaveBeenCalled();
    // the removes ask first: the card marks it, the Alert's button is the card's second call
    const t2 = render({ ad: ad({ confirmRemove: true, removeAd: A.removeAd }), bg: bg({ confirmId: "p2", removePhoto: B.removePhoto }) });
    for (const b of t2.root.findAll((n) => n.props?.["data-alert"] === "Remove")) act(() => { b.props.onClick(); });
    expect(A.removeAd).toHaveBeenCalled(); expect(B.removePhoto).toHaveBeenCalledWith(P2);
  });

  it("an upload pins the TV chosen, as today", () => {
    gate.off = false;
    const C = { division: "marathon", setDivision: fn(), busy: true };
    const t = render({ ad: ad(), choice: C, bg: bg(), promo: promo() });
    act(() => { t.root.find((n) => n.props?.["data-v"] === "concrete").props.onClick(); });
    expect(C.setDivision).not.toHaveBeenCalled();
    expect(toasts[0].text).toMatch(/Wait for the upload to finish/);
  });

  it("each call the new screen writes out is today's, letter for letter", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
    const mine = read("./P30-network-tv.jsx");
    const bg = read("../../components/TvBackgroundsSection.jsx") + read("../../components/TvBackgroundsSection.engine.jsx");
    const promoOld = read("../../components/TvPromoSection.jsx"), adOld = read("../../components/TvAdSettingsCard.jsx");
    // [in the new screen, in today's file]
    const SAME = [
      ["B.tapDay(p, d.day)", "tapDay(p, d.day)", bg], ["B.move(p, -1)", "move(p, -1)", bg], ["B.move(p, 1)", "move(p, 1)", bg],
      ["B.save({ defaultId: p.id })", "save({ defaultId: p.id })", bg], ["B.save({ mode })", "save({ mode })", bg], ["B.removePhoto(p)", "removePhoto(p)", bg],
      ["commit={only(\"tv.bg.rotate\", B.commitRotate)}", "onBlur={commitRotate}", bg],
      ["P.save({ enabled: !cfg.enabled })", "save({ enabled: !cfg.enabled })", promoOld], ["P.save({ style })", "save({ style })", promoOld],
      ["commit={only(\"tv.ad.interval\", A.commitInterval)}", "onBlur={commitInterval}", adOld], ["commit={only(\"tv.ad.duration\", A.commitDuration)}", "onBlur={commitDuration}", adOld],
    ];
    for (const [now, then, old] of SAME) { expect(mine, now).toContain(now); expect(old, then).toContain(then); }
    expect(mine).toContain("onBlur={off ? undefined : commit}");   // the fields save when left, as today
  });
});
