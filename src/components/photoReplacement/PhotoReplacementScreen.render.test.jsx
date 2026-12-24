// The screen: what the iPhone holder sees, and that finished products leave.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../shared/PrimaryPhoto", () => ({
  PrimaryPhoto: ({ product, fallback, alt }) => (product?.photoUrl ? <img data-photo={product.photoUrl} alt={alt} /> : fallback),
}));

import PhotoReplacementScreen, { _resetSessionDoneForTests, upNextRows, UP_NEXT_PAGE } from "./PhotoReplacementScreen.jsx";
import { PHOTO_REPLACEMENT_GO_LIVE_MS as LIVE } from "../../utils/photoReplacement";

const url = (id) => `https://x/products%2F${id}%2Fphoto.jpg?v=1`;
const A = { id: `p${LIVE + 1000}`, name: "Air Max 90 white", photoUrl: url("a"), sizes: ["6", "7", "8"], createdBy: { uid: "creator", at: LIVE + 1000 } };
const B = { id: `p${LIVE + 2000}`, name: "Dunk grey", createdBy: { uid: "me", at: LIVE + 2000 } };
const MINE = { id: `p${LIVE + 500}`, name: "My own shot", photoUrl: url("m"), createdBy: { uid: "me", at: LIVE + 500 },
               photoMaster: { path: "products/m/master/1.jpg", by: "me", forUrl: url("m") } };
const OLD = { id: "p1700000000000", name: "old catalogue", photoUrl: url("o") };

const text = (tr, id) => tr.root.findAll((n) => n.props["data-testid"] === id)
  .map((n) => [].concat(n.children).flat(Infinity).map((c) => (typeof c === "string" ? c : "")).join("")).join("");
const byId = (tr, id) => tr.root.findAll((n) => n.props["data-testid"] === id)[0] || null;
const nameShown = (tr) => byId(tr, "pr-name").props.children;

async function mount(props, options) {
  let tr;
  const actions = { replace: vi.fn(async () => ({ ok: true })), keep: vi.fn(async () => ({ ok: true })), nameOf: vi.fn(async (u) => ({ creator: "Thabo", me: "Aisha" })[u] || null), ...props.actions };
  await act(async () => { tr = TestRenderer.create(<PhotoReplacementScreen uid="me" onExit={() => {}} {...props} actions={actions} />, options); });
  return { tr, actions };
}

describe("PhotoReplacementScreen", () => {
  beforeEach(() => _resetSessionDoneForTests());
  it("shows the first new product big, with sizes and who added it — never the old catalogue", async () => {
    const { tr } = await mount({ products: [OLD, B, A] });
    expect(nameShown(tr)).toBe("Air Max 90 white");
    expect(text(tr, "pr-counts")).toContain("2 to go");
    const all = JSON.stringify(tr.toJSON());
    expect(all).toContain("Sizes: ");
    expect(all).toContain("6 · 7 · 8");
    expect(all).not.toContain("old catalogue");
    expect(text(tr, "pr-added")).toContain("Thabo");
  });

  it("the camera input opens the REAR camera; the library input does not force the camera", async () => {
    const { tr } = await mount({ products: [A] });
    const cam = byId(tr, "pr-camera-input");
    expect(cam.props.capture).toBe("environment");
    expect(cam.props.accept).toBe("image/*");
    expect(byId(tr, "pr-library-input").props.capture).toBeUndefined();
  });

  it("'Use this one' only on my own photo with a master; otherwise only Replace", async () => {
    const { tr } = await mount({ products: [MINE, A] });
    expect(nameShown(tr)).toBe("My own shot");
    expect(byId(tr, "pr-keep")).not.toBe(null);
    expect(text(tr, "pr-camera")).toContain("Replace");
    const other = await mount({ products: [A] });
    expect(byId(other.tr, "pr-keep")).toBe(null);
  });

  it("a taken photo replaces it, the product leaves, the next one shows, done counts go up", async () => {
    const { tr, actions } = await mount({ products: [A, B] });
    const file = { name: "IMG.JPG", size: 3e6 };
    await act(async () => { byId(tr, "pr-camera").props.onClick(); });
    await act(async () => { byId(tr, "pr-camera-input").props.onChange({ target: { files: [file], value: "x" } }); });
    expect(actions.replace).toHaveBeenCalledWith(A, file, { uid: "me" });
    expect(nameShown(tr)).toBe("Dunk grey");
    expect(text(tr, "pr-counts")).toContain("1 to go");
    expect(text(tr, "pr-counts")).toContain("1 done");
    expect(text(tr, "pr-counts")).toContain("you today 1");
  });

  it("Use this one marks it done without a photo", async () => {
    const { tr, actions } = await mount({ products: [MINE, A] });
    await act(async () => { byId(tr, "pr-keep").props.onClick(); });
    expect(actions.keep).toHaveBeenCalledWith(MINE, { uid: "me" });
    expect(actions.replace).not.toHaveBeenCalled();
    expect(nameShown(tr)).toBe("Air Max 90 white");
  });

  it("a failed save keeps the product and says why", async () => {
    const { tr } = await mount({ products: [A, B], actions: { replace: vi.fn(async () => ({ ok: false, message: "The full-resolution photo could not be saved" })) } });
    await act(async () => { byId(tr, "pr-camera").props.onClick(); });
    await act(async () => { byId(tr, "pr-camera-input").props.onChange({ target: { files: [{ size: 1 }], value: "" } }); });
    expect(nameShown(tr)).toBe("Air Max 90 white");
    expect(JSON.stringify(tr.toJSON())).toContain("could not be saved");
  });

  it("skip moves it to the back", async () => {
    const { tr } = await mount({ products: [A, B] });
    await act(async () => { byId(tr, "pr-skip").props.onClick(); });
    expect(nameShown(tr)).toBe("Dunk grey");
  });

  it("an empty queue says so", async () => {
    const { tr } = await mount({ products: [OLD, { ...A, photoReplaced: { at: LIVE + 9, by: "x", how: "replaced" } }] });
    expect(byId(tr, "pr-empty")).not.toBe(null);
  });

  it("the photo goes to the product the camera was opened FOR, even if the list shifted meanwhile", async () => {
    const { tr, actions } = await mount({ products: [A, B] });
    await act(async () => { byId(tr, "pr-camera").props.onClick(); });          // camera opened for A
    await act(async () => { tr.update(<PhotoReplacementScreen uid="me" onExit={() => {}} actions={actions}
      products={[{ ...A, photoReplaced: { at: LIVE + 3, by: "other", how: "replaced" } }, B]} />); }); // A done elsewhere
    expect(nameShown(tr)).toBe("Dunk grey");
    await act(async () => { byId(tr, "pr-camera-input").props.onChange({ target: { files: [{ size: 1 }], value: "" } }); });
    expect(actions.replace).not.toHaveBeenCalled();                             // never written onto B
    expect(JSON.stringify(tr.toJSON())).toContain("no longer in the list");
  });

  it("a finished product does not come back when the card is reopened before the mirror catches up", async () => {
    const first = await mount({ products: [A, B] });
    await act(async () => { byId(first.tr, "pr-camera").props.onClick(); });
    await act(async () => { byId(first.tr, "pr-camera-input").props.onChange({ target: { files: [{ size: 1 }], value: "" } }); });
    await act(async () => { first.tr.unmount(); });
    const again = await mount({ products: [A, B] });                             // catalogue still says A is not done
    expect(nameShown(again.tr)).toBe("Dunk grey");
    expect(text(again.tr, "pr-counts")).toContain("1 to go");
  });

  it("the session's finished list is per person — the next account on a shared phone starts from the catalogue", async () => {
    const first = await mount({ products: [A, B] });
    await act(async () => { byId(first.tr, "pr-camera").props.onClick(); });
    await act(async () => { byId(first.tr, "pr-camera-input").props.onChange({ target: { files: [{ size: 1 }], value: "" } }); });
    await act(async () => { first.tr.unmount(); });
    const other = await mount({ products: [A, B], uid: "someone-else" });
    expect(nameShown(other.tr)).toBe("Air Max 90 white");
  });
});

// Junid, 3 Dec 2026: any product in the list can be picked — the list no longer stops at six.
describe("the whole list can be picked from", () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${LIVE + 1000 + i}`, name: `Shoe ${i}`, photoUrl: url(`s${i}`), createdBy: { uid: "creator", at: LIVE + 1000 + i } }));
  const rows = (tr) => tr.root.findAll((n) => n.props["data-testid"] === "pr-upnext-row" && typeof n.type === "string");
  beforeEach(() => { _resetSessionDoneForTests(); delete globalThis.IntersectionObserver; });

  it("lists every product waiting, not six, and the last one can be picked", async () => {
    const products = many(40);
    const { tr } = await mount({ products });
    expect(text(tr, "pr-counts")).toContain("40 to go");
    expect(rows(tr)).toHaveLength(39); // all but the one shown big
    expect(text(tr, "pr-upnext-head")).toContain("39");
    const shownBig = nameShown(tr);
    const last = rows(tr).at(-1);
    const lastName = JSON.stringify(TestRenderer.create(<div>{last.props.children}</div>).toJSON()).match(/Shoe \d+/)[0];
    expect(lastName).not.toBe(shownBig);
    await act(async () => { last.props.onClick(); });
    expect(nameShown(tr)).toBe(lastName);
    expect(rows(tr)).toHaveLength(39); // still everything else
  });

  it("with a scroll observer, rows mount a page at a time, and more arrive as the end comes into view — with no cap", async () => {
    const observers = [];
    globalThis.IntersectionObserver = class { constructor(cb) { this.cb = cb; observers.push(this); } observe() {} disconnect() { this.gone = true; } };
    const { tr } = await mount({ products: many(UP_NEXT_PAGE * 2 + 11) }, { createNodeMock: () => ({}) });
    expect(rows(tr)).toHaveLength(UP_NEXT_PAGE);
    expect(byId(tr, "pr-upnext-more")).not.toBeNull();
    const live = () => observers.filter((o) => !o.gone).at(-1);
    await act(async () => { live().cb([{ isIntersecting: true }]); });
    expect(rows(tr)).toHaveLength(UP_NEXT_PAGE * 2);
    await act(async () => { byId(tr, "pr-upnext-more").props.onClick(); }); // the button is the same thing by hand
    expect(rows(tr)).toHaveLength(UP_NEXT_PAGE * 2 + 10);
    expect(byId(tr, "pr-upnext-more")).toBeNull();
    delete globalThis.IntersectionObserver;
  });

  it("upNextRows: everything but the current one, in order; `shown` limits what is mounted, never what exists", () => {
    const q = many(10);
    expect(upNextRows(q, q[0]).rows.map((p) => p.id)).toEqual(q.slice(1).map((p) => p.id));
    expect(upNextRows(q, q[3], 4)).toEqual({ rows: [q[0], q[1], q[2], q[4]], total: 9 });
    expect(upNextRows([], null)).toEqual({ rows: [], total: 0 });
  });

  it("the screen opens no database listener or read of its own: the rows come from the catalogue it is given", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./PhotoReplacementScreen.jsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/firebase\/database|onValue\(|\bget\(ref|getDatabase/);
    // Row thumbnails go through PrimaryPhoto (the 300px thumbnail, loading="lazy"), never a full-size photo.
    const row = src.slice(src.indexOf('data-testid="pr-upnext-row"'), src.indexOf('data-testid="pr-upnext-more"'));
    expect(row).toContain("<PrimaryPhoto product={p}");
    expect(row).not.toContain('size="full"');
  });
});
