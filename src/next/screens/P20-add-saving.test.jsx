// P20-add, products.add.saving: the outbox's products as today's "NEW PRODUCTS" list says them (the lifted row
// engine is the real one), today's buttons calling what AdminView passes, "Try now" off until tested.
// The outbox, the admin engine, FindBox and the callable are fakes: no database, no network.
// (react-test-renderer: this checkout has no DOM.)
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ drafts: [], A: null, nav: null, screen: { id: 1, top: true, active: true, canBack: true }, retryNow: null, dismiss: null, issuesCall: null, issues: null, openOld: null }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A, useSaveIssues: () => m.issues }));
vi.mock("../nav", async (orig) => ({ ...(await orig()), useNav: () => m.nav, useScreen: () => m.screen }));
vi.mock("../registry", () => ({ SCREENS: { "products.add": { title: "Add Product" }, "products.distribute": { title: "Share Out" } }, openOldApp: (...a) => m.openOld(...a) }));
vi.mock("../../createProduct/outboxBrowser", () => ({ useSavingProducts: () => m.drafts, outbox: { retryNow: (...a) => m.retryNow(...a), dismiss: (...a) => m.dismiss(...a) }, startProductOutbox: () => {} }));
vi.mock("../../update/updateChecker.js", () => ({ setUpdateBusy: () => {} }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (fns, name) => (name === "productSaveIssues" ? (...a) => m.issuesCall(...a) : vi.fn()) }));
vi.mock("./P19-catalogue-box.jsx", () => ({ FindBoxPanel: () => <span data-testid="findbox" />, UploadBoxPanel: () => <span data-testid="uploadbox" />, hasBoxTools: (p) => p.categoryKey !== "clothing", boxKindOf: () => "shoe" }));
vi.mock("../kit", () => {
  const Page = ({ title, children, footer }) => <div data-page={title}>{children}{footer}</div>;
  const Group = ({ header, footer, children }) => <section>{header}{children}{footer}</section>;
  const Row = ({ title, sub, value, right, onClick, disabled, button, red, icon, ...p }) => (onClick ? <button type="button" onClick={onClick} disabled={disabled} {...p}>{title}{sub}{value}{right}</button> : <div {...p}>{title}{sub}{value}{right}</div>);
  const State = ({ title, text, action }) => <div>{title}{text}{action && <button type="button" data-act="state-action" onClick={action.onClick}>{action.text}</button>}</div>;
  return { Page, Group, Row, State };
});

import { OUTBOX_OFF, SavingScreen, mayWrite } from "./P20-add-saving.jsx";

let root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {}, id: 1 }, { key: "products.add", params: {}, id: 2 }, { key: "products.add.saving", params: {}, id: 3 }] }, push: vi.fn(), pop: vi.fn() };
  m.A = { distribProduct: null, onFixDraft: vi.fn(), onDraftReceived: vi.fn() };
  m.retryNow = vi.fn(); m.dismiss = vi.fn(); m.openOld = vi.fn(); m.drafts = []; m.issuesCall = vi.fn(); m.issues = null; m.screen = { id: 1, top: true, active: true, canBack: true }; root = null;
});
afterEach(async () => { if (root) await act(async () => { root.unmount(); }); vi.unstubAllGlobals(); });
const draw = async () => { await act(async () => { if (root) root.update(<SavingScreen />); else root = create(<SavingScreen />); }); };
const words = (n) => (n == null ? "" : typeof n === "string" ? n : Array.isArray(n) ? n.map(words).join("") : words(n.children));
const text = () => words(root.toJSON());
const all = (pred) => root.root.findAll((n) => typeof n.type === "string" && pred(n.props));
const one = (name) => { const l = all((p) => p["data-act"] === name || p["data-testid"] === name); expect(l.length, name).toBeGreaterThan(0); return l[0]; };
const tap = async (node) => { await act(async () => { node.props.onClick(); }); };

const saved = (over = {}) => ({
  key: "k1", name: "Test Runner One", status: "done", onDisk: true,
  result: { productId: "p1", sku: "SKU-1", received: [{ size: "8", added: 2 }], recvLoc: "central", warnings: [] },
  payload: { productId: "p1", form: { categoryKey: "sneakers" } }, ...over,
});

describe("the one write switch (src/next/writes.js, not mocked here)", () => {
  it("Try Now is off: nothing has passed, and this is not the made-up build", () => {
    expect(mayWrite("saving.trynow")).toBe(false);
  });
});

describe("products.add.saving", () => {
  it("while today's outbox is not started here (productOutbox off), it never says Nothing Saving: it sends the person to today's app", async () => {
    expect(mayWrite("productOutbox")).toBe(false);
    await draw();
    expect(text()).not.toContain("Nothing Saving");
    expect(text()).toContain(OUTBOX_OFF);
    expect(OUTBOX_OFF).toBe("Unsent products on this phone aren't shown here yet. Open the current app to see and send them.");
    await tap(one("state-action"));
    expect(m.openOld).toHaveBeenCalledWith("products.list");
    m.drafts = [saved()]; await draw();   // products it does have are still listed, with the same words above them
    expect(text()).toContain("Test Runner One"); expect(text()).toContain(OUTBOX_OFF);
  });
  it("each status in today's words", async () => {
    m.drafts = [
      { key: "a", name: "A", status: "queued", onDisk: false },
      { key: "b", name: "B", status: "queued", onDisk: true },
      { key: "c", name: "C", status: "created", result: { sku: "S3" }, extras: { form: { photoBlob: {} } }, followError: true },
      { key: "d", name: "D", status: "rejected", error: { message: "Name already used." } },
      { key: "e", name: "E", status: "queued", onDisk: true, unsaved: true },
    ];
    await draw();
    for (const t of ["Saving…", "Saved on this phone · sending…", "Saved · sending photo…", "Not saved", "Name already used.",
      "The product is saved. Its photo is still being sent.", "This phone could not keep a copy. Keep the app open until it says Saved."]) expect(text(), t).toContain(t);
  });
  it("waiting for signal: Try Now is there but off until tested", async () => {
    m.drafts = [{ key: "w", name: "W", status: "queued", onDisk: true, error: { retrying: true }, sending: false }];
    await draw();
    expect(text()).toContain("Saved on this phone · waiting for signal");
    expect(text()).toContain("No connection to the server yet.");
    expect(mayWrite("saving.trynow")).toBe(false);
    expect(one("try-now").props.disabled).toBe(true); expect(text()).toContain("Not tested yet");
    await tap(one("try-now"));   // the handler itself checks too (Enter, a double tap)
    expect(m.retryNow).not.toHaveBeenCalled();
  });
  it("refused: back into the form, everything kept", async () => {
    m.drafts = [{ key: "r", name: "R", status: "rejected", error: { featureMissing: true } }];
    await draw();
    expect(text()).toContain("The quick save is not available right now.");
    await tap(one("fix"));
    expect(m.A.onFixDraft).toHaveBeenCalledWith("r"); expect(m.nav.pop).toHaveBeenCalled();   // the form is the screen under
    m.nav.stacks.products = [{ key: "products.home", params: {}, id: 1 }, { key: "products.add.saving", params: {}, id: 3 }];
    await tap(one("fix")); expect(m.nav.push).toHaveBeenCalledWith("products.add");
  });
  it("saved with stock: today's follow-up button, box tools, warnings and Understood", async () => {
    m.drafts = [saved({ result: { ...saved().result, warnings: [{ kind: "barcodes_not_minted" }] } })];
    await draw();
    expect(text()).toContain("SKU SKU-1 · received 8×2");
    m.drafts = [saved({ result: { ...saved().result, sku: undefined } })]; await draw();   // just saved, no SKU yet: never "SKU undefined"
    expect(text()).not.toContain("undefined"); expect(text()).toContain("No SKU yet · received 8×2");
    m.drafts = [saved({ result: { ...saved().result, warnings: [{ kind: "barcodes_not_minted" }] } })]; await draw();
    expect(text()).toContain("No shop barcode was made");
    expect(words(one("received").children)).toBe("Distribute / print labelsNot tested yet"); expect(one("received").props.disabled).toBe(true);
    await tap(one("received")); expect(m.A.onDraftReceived).not.toHaveBeenCalled();   // gated: print.open
    expect(all((p) => p["data-testid"] === "findbox")).toHaveLength(1); expect(all((p) => p["data-testid"] === "uploadbox")).toHaveLength(1);
    expect(words(one("dismiss").children)).toBe("Understood");
    await tap(one("dismiss")); expect(m.dismiss).toHaveBeenCalledWith("k1");
  });
  it("the follow-up's words follow where the stock went; Hide when there is nothing to understand", async () => {
    m.drafts = [saved({ result: { ...saved().result, recvLoc: "hub1", printedBarcode: "123" } }), saved({ key: "k2", result: { ...saved().result, recvLoc: "hub1" }, payload: { productId: "p2", form: { categoryKey: "clothing" } } })];
    await draw();
    expect(all((p) => p["data-act"] === "received").map((b) => words(b.children).replace("Not tested yet", ""))).toEqual(["Received", "Print labels"]);
    expect(all((p) => p["data-testid"] === "findbox")).toHaveLength(1);
    expect(all((p) => p["data-act"] === "dismiss").map((b) => words(b.children))).toEqual(["Hide", "Hide"]);
  });
  it("still sending: no follow-up and no Hide yet", async () => {
    m.drafts = [{ key: "q", name: "Q", status: "queued", onDisk: true }];
    await draw();
    expect(all((p) => p["data-act"] === "received")).toHaveLength(0); expect(all((p) => p["data-act"] === "dismiss")).toHaveLength(0);
  });
  it("photos on their way are counted", async () => {
    m.drafts = [{ key: "c", name: "C", status: "created", result: { sku: "S3" }, extras: { form: { photoBlob: {} } }, error: { retrying: true } }];
    await draw();
    expect(words(one("photo-queue").children)).toContain("1 photo uploading");
    expect(text()).toContain("Waiting for signal");
  });
  it("needs a person: P19's shared list, in today's words, only while the Products tab is in front; no read of its own", async () => {
    m.issues = [{ productId: "p7", name: "Test Tee", sku: "SKU-7", savedAt: 0, missing: ["photo", "barcode"] }];
    await draw();
    expect(m.issuesCall).not.toHaveBeenCalled();
    expect(text()).toContain("Needs a Person · 1"); expect(text()).toContain("SKU SKU-7 · saved");
    expect(text()).toContain("Saved, but no photo arrived — find it in All Products and add the photo"); expect(text()).not.toContain("search for it below"); expect(text()).toContain("no barcode — open it from Stock → Barcodes and print a label.");
    m.nav = { ...m.nav, tab: "stock" }; await draw();
    expect(text()).not.toContain("Needs a Person");
  });
  it("needs a person: before the host is up (null) or an empty list shows nothing", async () => {
    m.issues = null; await draw(); expect(text()).not.toContain("Needs a Person");
    m.issues = []; await draw(); expect(text()).not.toContain("Needs a Person");
  });
  it("stock at Central goes on to Share Out once, only from the screen on top", async () => {
    const p = { id: "p1", name: "Test Runner One", sizes: ["8"] };
    m.screen = { id: 1, top: false, active: false, canBack: true }; m.A = { ...m.A, distribProduct: p }; await draw();
    expect(m.nav.push).not.toHaveBeenCalled();
    m.screen = { id: 1, top: true, active: true, canBack: true }; await draw(); await draw();
    expect(m.nav.push).toHaveBeenCalledTimes(1);
    expect(m.nav.push).toHaveBeenCalledWith("products.distribute", { productId: "p1", from: "add", title: "Still Saving" });
  });
});
