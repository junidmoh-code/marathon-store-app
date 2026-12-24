// P28-social with the REAL write switch (src/next/writes.js, no mock): four jobs have passed
// (save-caption, unapprove, style-on, style-save). Those four controls are on and each writes only its
// own store call; every other control that writes is shown, switched off, with "Not tested yet", and its
// handler writes nothing even when it is called directly (Enter, a scan, a double tap). A fifth key
// going on fails this test. Made-up data; the store and the paid generateSocialPosts are mocks.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ generate: vi.fn(), toast: vi.fn(), nav: { tab: "you", push: vi.fn() }, screen: { active: true } }));
const WRITES = ["approvePost", "unapprovePost", "postNow", "discardPost", "retryPost", "editCaption", "reschedulePost", "setPlatforms", "resolveSending", "addStyleRef", "editStyleRef", "deleteStyleRef", "saveSocialPolicy", "requestPublisherRevive"];

vi.mock("../../firebase", () => ({ functions: {}, database: {}, storage: {}, auth: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => (name === "generateSocialPosts" ? M.generate : () => { throw new Error(`unexpected callable ${name}`); }) }));
vi.mock("../../components/social/socialStore", () => ({
  loadPostsByStatuses: vi.fn(), loadAlbum: vi.fn(), loadRefPage: vi.fn(), mergeRefPage: (a, b) => [...(a || []), ...b],
  loadSocialPolicy: vi.fn(), saveSocialPolicy: vi.fn(async () => ({ ok: true })), DEFAULT_POLICY_TIMES: { reels: ["10:00"], photos: ["12:00"], stories: [] },
  approvePost: vi.fn(async () => ({ ok: true })), unapprovePost: vi.fn(async () => ({ ok: true })), postNow: vi.fn(async () => ({ ok: true })),
  discardPost: vi.fn(async () => ({ ok: true })), retryPost: vi.fn(async () => ({ ok: true })), editCaption: vi.fn(async () => ({ ok: true })),
  reschedulePost: vi.fn(async () => ({ ok: true })), setPlatforms: vi.fn(async () => ({ ok: true })), resolveSending: vi.fn(async () => ({ ok: true })),
  addStyleRef: vi.fn(async () => ({ ok: true })), editStyleRef: vi.fn(async () => ({ ok: true })), deleteStyleRef: vi.fn(async () => ({ ok: true })), resolveRefExt: () => "jpg",
  parseTags: (t) => String(t || "").split(",").map((x) => x.trim()).filter(Boolean), REF_NOTE_MAX: 400, REF_PAGE_SIZE: 24,
  loadPublisherHeartbeat: vi.fn(async () => ({ ok: true, lastTickAt: 0 })), requestPublisherRevive: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../engine", () => ({ useRoot: () => ({ products: [], access: { canOpen: () => true } }) }));
vi.mock("../nav", () => ({ useNav: () => M.nav, useScreen: () => M.screen }));
vi.mock("./shared", () => ({ useGrow: () => [Infinity, null] }));
vi.mock("../parts", () => ({
  CheckRow: ({ title, onChange, on, ...p }) => <button type="button" onClick={() => onChange(!on)} {...p}>{title}</button>,
  DateField: ({ label, value, onChange, disabled }) => <input aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />,
  Field: ({ label, value, onChange }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
  TextArea: ({ label, value, onChange }) => <textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("../kit", () => ({
  Page: ({ title, trail, under, children, footer }) => <main title={title}>{trail}{under}{children}{footer}</main>,
  Group: ({ header, footer, children }) => <section>{header}{children}{footer}</section>,
  Row: ({ title, sub, value, right, onClick, disabled, button, icon, chevron, ...p }) => (onClick || button ? <button type="button" disabled={disabled} onClick={onClick} {...p}>{title}{sub}</button> : <div {...p}>{title}{sub}{value}{right}</div>),
  Button: ({ children, busy, disabled, kind, ...p }) => <button type="button" disabled={disabled || busy} {...p}>{children}</button>,
  IconButton: ({ label, icon, ...p }) => <button type="button" aria-label={label} {...p} />,
  Segmented: ({ options, onChange, label }) => <nav aria-label={label}>{options.map(([v, t]) => <button type="button" key={v} data-seg={v} onClick={() => onChange(v)}>{t}</button>)}</nav>,
  Sheet: ({ open, children, footer }) => (open ? <aside>{children}{footer}</aside> : null),
  Menu: ({ items, label }) => <div data-menu={label}>{items.filter(Boolean).map((i) => <button type="button" key={i.key || i.text} data-item={i.text} onClick={i.onClick}>{i.text}</button>)}</div>,
  Photo: () => <i />, Shelf: () => <i />, SkeletonRows: () => <div />, Warn: ({ text }) => <em>{text}</em>,
  State: ({ title, text }) => <div data-state={title}>{text}</div>,
  Switch: ({ on, onChange, label, disabled, ...p }) => <button type="button" role="switch" aria-label={label} disabled={disabled} onClick={() => onChange(!on)} {...p} />,
  SwitchRow: ({ title, sub, on, onChange, disabled, ...p }) => <button type="button" role="switch" disabled={disabled} onClick={() => onChange(!on)} {...p}>{title}{sub}</button>,
  cx: (...a) => a.filter(Boolean).join(" "), showToast: M.toast,
}));

const store = await import("../../components/social/socialStore");
const { SocialScreen, SocialSettings } = await import("./P28-social.jsx");

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const at = (when) => Date.UTC(2027, 0, 5, when, 0);
const post = (id, status, extra) => ({ id, status, kind: "single", caption: `Made-up caption ${id}`, platforms: { instagram: true, facebook: false, tiktok: false }, media: [{ type: "image", url: "https://example.invalid/a.jpg" }], scheduledAt: at(9), rowKey: id, ...extra });
const POSTS = [
  post("qa-draft", "draft"), post("qa-approved", "approved"), post("qa-failed", "failed", { results: { instagram: { state: "failed", attempts: 3, error: "made up" } } }),
  post("qa-sending", "posting", { results: { instagram: { state: "sending" } } }),
];

let root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  store.loadPostsByStatuses.mockResolvedValue({ posts: POSTS, truncated: false });
  store.loadAlbum.mockResolvedValue({ ok: true, raw: {} });
  store.loadRefPage.mockResolvedValue({ refs: [{ id: "qa-ref-1", type: "image", url: "https://example.invalid/r.jpg", note: "made up", tags: ["a"], enabled: true, rowKey: "r1" }], done: true });
  store.loadSocialPolicy.mockResolvedValue({ saved: true, reels: ["09:00"], photos: ["11:00"], stories: [] });
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); root = null; vi.unstubAllGlobals(); });

// The four keys in PASSED, and the ONE store write each may make. Any other key found on is a failure.
const ON = { "save-caption": "editCaption", "unapprove": "unapprovePost", "style-on": "editStyleRef", "style-save": "editStyleRef" };
// Off controls drawn as a Row/SwitchRow carry "Not tested yet" in their own text (the Buttons rely on the screen's note).
const SAYS_NOT_TESTED = ["revive", "yes-posted", "not-posted", "add-refs"];

const press = async (node) => { await act(async () => { await node.props.onClick(); }); await flush(); };
const marked = () => root.root.findAll((n) => typeof n.type === "string" && n.props["data-write"]);
const text = (n) => n.children.map((c) => (typeof c === "string" ? c : text(c))).join("");
const noWrites = () => { for (const f of WRITES) expect(store[f], f).not.toHaveBeenCalled(); expect(M.generate).not.toHaveBeenCalled(); };
const clearWrites = () => { for (const f of WRITES) store[f].mockClear(); M.generate.mockClear(); };
/**
 * Every marked control: an ON key is enabled, says nothing about being untested, and its handler calls
 * only its own store write; every other key is off and its handler writes nothing, even called directly.
 */
const check = async (seen, wrote) => {
  noWrites();                                   // drawing / opening the screen wrote nothing
  const nodes = marked(), taken = [];
  for (const n of nodes) {                      // the states, read before any handler runs
    taken.push(n.props);                        // kept: a write can redraw the screen and drop the node
    const job = n.props["data-write"]; seen.add(job);
    if (ON[job]) {
      expect(n.type, job).toBe("button");
      expect(n.props.disabled, job).toBeFalsy();
      expect(text(n), job).not.toContain("Not tested yet");
    } else {
      if (n.type === "button") expect(n.props.disabled, job).toBe(true);
      else expect(n.props["data-off"], job).toBe("");
      if (SAYS_NOT_TESTED.includes(job)) expect(text(n), job).toContain("Not tested yet");
    }
  }
  for (const props of taken) {
    const job = props["data-write"];
    clearWrites();
    const fake = { key: "Enter", target: { blur() {} }, currentTarget: { contains: () => false, blur() {} }, relatedTarget: null };
    await act(async () => { for (const h of ["onClick", "onChange", "onBlur", "onKeyDown"]) if (typeof props[h] === "function") await props[h](fake); });
    await flush();
    for (const f of WRITES) if (f !== ON[job]) expect(store[f], `${job} -> ${f}`).not.toHaveBeenCalled();
    expect(M.generate, job).not.toHaveBeenCalled();
    if (ON[job]) { expect(store[ON[job]], job).toHaveBeenCalled(); wrote.add(job); }
  }
  clearWrites();
};

it("with four passed jobs, only those four controls are on and write only their own store call; every other one is off, says Not tested yet, and writes nothing", async () => {
  const seen = new Set(), wrote = new Set();
  await act(async () => { root = create(<SocialScreen />); }); await flush();
  noWrites();
  for (const row of root.root.findAll((n) => n.type === "button" && n.props["data-act"] === "open-post")) await press(row);
  // a changed date and caption, so that the schedule box and Save Caption are drawn with something to write
  for (const f of root.root.findAll((n) => n.type === "input" && n.props["aria-label"] === "Date and Time")) await act(async () => { f.props.onChange({ target: { value: "2027-01-06T10:00" } }); });
  for (const f of root.root.findAll((n) => n.type === "textarea" && n.props["aria-label"] === "Caption")) await act(async () => { f.props.onChange({ target: { value: "A changed made-up caption" } }); });
  expect(root.root.findAll((n) => n.props["data-testid"] === "not-tested").length).toBeGreaterThan(0);
  await check(seen, wrote);

  await press(root.root.find((n) => n.props["data-seg"] === "generate"));
  await check(seen, wrote);

  await press(root.root.find((n) => n.props["data-seg"] === "styles"));
  await press(root.root.find((n) => n.props["data-act"] === "ref-open"));
  for (const f of root.root.findAll((n) => n.type === "textarea" && n.props["aria-label"] === "Note")) await act(async () => { f.props.onChange({ target: { value: "changed" } }); });
  expect(root.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);   // add-refs is still off: the upload box is not drawn
  await check(seen, wrote);
  expect(root.root.findAll((n) => n.type === "input" && n.props.type === "file")).toHaveLength(0);
  await act(async () => { root.unmount(); });

  await act(async () => { root = create(<SocialSettings />); }); await flush();
  await check(seen, wrote);

  // Every job of the screens was found. (discard-broken / delete-broken only show on a row that
  // could not be drawn; they use the same switch, in RowCatch.)
  expect([...seen].sort()).toEqual(["add-refs", "approve", "generate", "not-posted", "platforms", "policy-save", "post-now", "put-back", "revive", "save-caption", "schedule", "style-delete", "style-on", "style-save", "throw-away", "unapprove", "yes-posted"]);
  // Each of the four on keys was pressed for real and made its own write.
  expect([...wrote].sort()).toEqual(Object.keys(ON).sort());
});
