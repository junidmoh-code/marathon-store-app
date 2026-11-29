// The screen: what the iPhone holder sees, and that finished products leave.
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../shared/PrimaryPhoto", () => ({
  PrimaryPhoto: ({ product, fallback, alt }) => (product?.photoUrl ? <img data-photo={product.photoUrl} alt={alt} /> : fallback),
}));

import PhotoReplacementScreen, { _resetSessionDoneForTests } from "./PhotoReplacementScreen.jsx";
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

async function mount(props) {
  let tr;
  const actions = { replace: vi.fn(async () => ({ ok: true })), keep: vi.fn(async () => ({ ok: true })), nameOf: vi.fn(async (u) => ({ creator: "Thabo", me: "Aisha" })[u] || null), ...props.actions };
  await act(async () => { tr = TestRenderer.create(<PhotoReplacementScreen uid="me" onExit={() => {}} {...props} actions={actions} />); });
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
