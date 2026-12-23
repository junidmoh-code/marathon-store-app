// P28-social: the new Social screens call today's store with today's arguments.
// Made-up data only. The store, Firebase and the paid generateSocialPosts are mocks:
// nothing here can reach a database, spend money or post anything.
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({ generate: vi.fn(), toast: vi.fn(), nav: { tab: "you", push: vi.fn() }, screen: { active: true } }));

// Here every write button is on, as in the made-up-data build. P28-social.off.test.jsx renders the same
// screens with the real switch and finds every one of them off.
vi.mock("../writes", () => ({ MADE_UP: true, writeSwitch: () => () => true }));
vi.mock("../../firebase", () => ({ functions: {}, database: {}, storage: {}, auth: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (_f, name) => (name === "generateSocialPosts" ? M.generate : () => { throw new Error(`unexpected callable ${name}`); }) }));
vi.mock("../../components/social/socialStore", () => ({
  loadPostsByStatuses: vi.fn(), loadAlbum: vi.fn(), loadRefPage: vi.fn(), mergeRefPage: (a, b) => [...(a || []), ...b],
  loadSocialPolicy: vi.fn(), saveSocialPolicy: vi.fn(), DEFAULT_POLICY_TIMES: { reels: ["10:00"], photos: ["12:00"], stories: [] },
  approvePost: vi.fn(async () => ({ ok: true })), unapprovePost: vi.fn(async () => ({ ok: true })), postNow: vi.fn(async () => ({ ok: true })),
  discardPost: vi.fn(async () => ({ ok: true })), retryPost: vi.fn(async () => ({ ok: true })), editCaption: vi.fn(async () => ({ ok: true })),
  reschedulePost: vi.fn(async () => ({ ok: true })), setPlatforms: vi.fn(async () => ({ ok: true })), resolveSending: vi.fn(async () => ({ ok: true })),
  addStyleRef: vi.fn(), editStyleRef: vi.fn(async () => ({ ok: true })), deleteStyleRef: vi.fn(async () => ({ ok: true })), resolveRefExt: () => "jpg",
  parseTags: (t) => String(t || "").split(",").map((x) => x.trim()).filter(Boolean), REF_NOTE_MAX: 400, REF_PAGE_SIZE: 24,
  loadPublisherHeartbeat: vi.fn(async () => ({ ok: true, lastTickAt: 0 })), requestPublisherRevive: vi.fn(async () => ({ ok: true })),
}));
vi.mock("../engine", () => ({ useShop: () => null, shopNow: () => null, useRoot: () => ({ products: [{ id: "p1", name: "Made Up Tee", retailPrice: 200 }], access: { canOpen: () => true } }) }));
vi.mock("../nav", () => ({ useNav: () => M.nav, useScreen: () => M.screen }));
vi.mock("./shared", () => ({ useGrow: () => [Infinity, null] }));
vi.mock("../parts", async () => ({
  CurrentAppRow: (await vi.importActual("../parts/currentapp")).CurrentAppRow,
  CheckRow: ({ title, onChange, on, ...p }) => <button type="button" data-kind="check" data-on={!!on} onClick={() => onChange(!on)} {...p}>{title}</button>,
  DateField: ({ label, value, onChange }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
  Field: ({ label, value, onChange }) => <input aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
  TextArea: ({ label, value, onChange }) => <textarea aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
vi.mock("../kit", () => {
  const Kids = ({ children }) => <>{children}</>;
  return {
    Page: ({ title, trail, under, children, footer }) => <main title={title}>{trail}{under}{children}{footer}</main>,
    Group: ({ header, footer, children }) => <section>{header}{children}{footer}</section>,
    Row: ({ title, sub, value, right, onClick, disabled, button, icon, chevron, ...p }) => (onClick || button ? <button type="button" disabled={disabled} onClick={onClick} {...p}>{title}{sub}</button> : <div {...p}>{title}{sub}{value}{right}</div>),
    Button: ({ children, busy, disabled, kind, ...p }) => <button type="button" disabled={disabled || busy} {...p}>{children}</button>,
    IconButton: ({ label, icon, ...p }) => <button type="button" aria-label={label} {...p} />,
    Segmented: ({ options, onChange, label }) => <nav aria-label={label}>{options.map(([v, t]) => <button type="button" key={v} data-seg={v} onClick={() => onChange(v)}>{t}</button>)}</nav>,
    Sheet: ({ open, children, footer }) => (open ? <aside>{children}{footer}</aside> : null),
    Menu: ({ items, label }) => <div data-menu={label}>{items.filter(Boolean).map((i) => <button type="button" key={i.key || i.text} data-item={i.text} onClick={i.onClick}>{i.text}</button>)}</div>,
    Photo: () => <i />, Shelf: () => <i />, SkeletonRows: () => <div data-testid="skeleton" />, Warn: ({ text }) => <em>{text}</em>,
    State: ({ title, text, action }) => <div data-state={title}>{text}{action && <button type="button" onClick={action.onClick}>{action.text}</button>}</div>,
    Switch: ({ on, onChange, label, disabled }) => <button type="button" role="switch" aria-label={label} disabled={disabled} data-write-switch="" onClick={() => onChange(!on)} />,
    SwitchRow: ({ title, on, onChange, disabled }) => <button type="button" role="switch" data-switch={title} disabled={disabled} data-write-switch="" onClick={() => onChange(!on)}>{title}</button>,
    cx: (...a) => a.filter(Boolean).join(" "), showToast: M.toast, Kids,
  };
});

const store = await import("../../components/social/socialStore");
const { SocialScreen, SocialSettings, landsAs } = await import("./P28-social.jsx");
const { wholeSource } = await import("../../engine/appSource.js");
const fs = await import("node:fs");

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byAct = (root, a) => root.root.findAll((n) => n.type === "button" && n.props["data-act"] === a);
const press = async (node) => { await act(async () => { await node.props.onClick(); }); await flush(); };
const draft = { id: "post-1", status: "draft", kind: "single", caption: "A made-up caption for testing only", platforms: { instagram: true, facebook: false, tiktok: false }, media: [{ type: "image", url: "https://example.invalid/a.jpg" }], scheduledAt: Date.UTC(2027, 0, 5, 9, 0), rowKey: "k1" };

let root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks(); M.nav.tab = "you"; M.screen.active = true;
  store.loadPostsByStatuses.mockResolvedValue({ posts: [draft], truncated: false });
  store.loadAlbum.mockResolvedValue({ ok: true, raw: {} });
  store.loadRefPage.mockResolvedValue({ refs: [], done: true });
  store.loadSocialPolicy.mockResolvedValue({ saved: true, reels: ["09:00"], photos: ["11:00", "13:00"], stories: ["15:00"] });
  store.saveSocialPolicy.mockResolvedValue({ ok: true });
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); root = null; vi.unstubAllGlobals(); });

describe("you.social, Queue", () => {
  it("reads the drafts once, as today, and Approve writes approvePost(id) only", async () => {
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    expect(store.loadPostsByStatuses).toHaveBeenCalledTimes(1);
    expect(store.loadPostsByStatuses).toHaveBeenCalledWith(["draft"]);
    expect(byAct(root, "approve")).toHaveLength(0);              // the row is closed: the sheet is not drawn
    await press(byAct(root, "open-post")[0]);
    await press(byAct(root, "approve")[0]);
    expect(store.approvePost).toHaveBeenCalledWith("post-1");
    expect(store.approvePost).toHaveBeenCalledTimes(1);
    for (const f of ["postNow", "discardPost", "setPlatforms", "reschedulePost", "editCaption"]) expect(store[f]).not.toHaveBeenCalled();
    expect(store.loadPostsByStatuses).toHaveBeenCalledTimes(2);   // today's onChanged reload
  });
  it("Throw Away writes discardPost(id), and a platform switch writes setPlatforms with the whole set", async () => {
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    await press(byAct(root, "open-post")[0]);
    await press(root.root.find((n) => n.props["data-switch"] === "Facebook"));
    expect(store.setPlatforms).toHaveBeenCalledWith("post-1", { instagram: true, facebook: true, tiktok: false });
    await press(byAct(root, "discard")[0]);
    expect(store.discardPost).toHaveBeenCalledWith("post-1");
  });
  it("the filter menu reads the statuses today's filter reads", async () => {
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    await press(root.root.find((n) => n.props["data-item"] === "Approved"));
    expect(store.loadPostsByStatuses).toHaveBeenLastCalledWith(["approved", "posting"]);
  });
  it("reads nothing while another tab is in front", async () => {
    M.nav.tab = "stock";
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    expect(store.loadPostsByStatuses).not.toHaveBeenCalled();
  });
  it("a failed read is an error with Try Again, not an empty queue", async () => {
    store.loadPostsByStatuses.mockRejectedValueOnce(new Error("permission denied"));
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    expect(root.root.findAll((n) => n.props["data-state"] === "The Queue Did Not Load")).toHaveLength(1);
    expect(root.root.findAll((n) => n.props["data-state"] === "Nothing Here")).toHaveLength(0);
  });
});

describe("word for word", () => {
  it("every copied piece of today's wiring is found, unchanged, in today's files", () => {
    const norm = (t) => t.replace(/\s+/g, " ").trim();
    const old = ["SocialView.jsx", "StyleLibraryCard.jsx", "AlbumCard.jsx", "PolicyCard.jsx"].map((f) => norm(wholeSource(`components/social/${f}`))).join("\n");
    const mine = fs.readFileSync("src/next/screens/P28-social.jsx", "utf8");
    const pieces = [...mine.matchAll(/\/\*@copy ([\w-]+)\*\/([\s\S]*?)\/\*@copy end\*\//g)].map((m) => [m[1], norm(m[2])]);
    expect(pieces.map(([n]) => n)).toEqual(["cover-src", "sched-blur", "approve", "post-now", "unapprove", "retry", "discard", "save-caption", "platforms", "yes-posted", "not-posted", "broken-discard", "reel", "ref-save", "ref-switch", "lands-a", "lands-b"]);
    for (const [name, text] of pieces) expect(old.includes(text), name).toBe(true);
    // the reel test is today's badge AND today's Reels filter, so the two can never disagree
    const reel = pieces.find(([n]) => n === "reel")[1], album = norm(wholeSource("components/social/AlbumCard.jsx"));
    expect(album).toContain(`{(${reel}) && (`);
    expect(album).toContain(`if (filter === "reels") return all.filter((e) => ${reel});`);
  });
});

describe("you.social, Generate (paid: a mock only)", () => {
  it("one tap on Generate makes one call with today's arguments, and a second tap while it runs makes none", async () => {
    let finish; M.generate.mockImplementation(() => new Promise((r) => { finish = r; }));
    await act(async () => { root = create(<SocialScreen />); }); await flush();
    await press(root.root.find((n) => n.props["data-seg"] === "generate"));
    const btn = byAct(root, "generate")[0];
    act(() => { btn.props.onClick(); }); act(() => { btn.props.onClick(); });
    expect(M.generate).toHaveBeenCalledTimes(1);
    expect(M.generate).toHaveBeenCalledWith({ kinds: ["single"], style: "house", platforms: { instagram: true, facebook: true, tiktok: false }, format: "feed" });
    await act(async () => { finish({ data: { created: [], skipped: [] } }); }); await flush();
  });
});

describe("you.social.settings", () => {
  it("shows the saved times and Save writes saveSocialPolicy with exactly them", async () => {
    await act(async () => { root = create(<SocialSettings />); }); await flush();
    expect(root.root.find((n) => n.props["data-testid"] === "policy-total").props.children).toBe(4);
    await press(byAct(root, "policy-save")[0]);
    expect(store.saveSocialPolicy).toHaveBeenCalledWith({ reels: ["09:00"], photos: ["11:00", "13:00"], stories: ["15:00"] });
  });
  it("the sentence under the counts says what today's says", () => {
    expect(landsAs({ reels: ["a"], photos: ["b"], stories: ["c"] })).toBe("On Instagram and Facebook that lands as 3 feed posts (2 photos, 1 reel) and 2 stories. Each story's picture goes on the feed too — one picture, both places, nothing extra made. Each reel goes out as a story too — the same video file, encoded once.");
  });
});
