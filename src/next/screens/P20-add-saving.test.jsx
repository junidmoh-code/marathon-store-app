// P20-add, products.add.saving: the outbox's products as today's "NEW PRODUCTS" list says them (the lifted row
// engine is the real one), today's buttons calling what AdminView passes, "Try now" off until tested.
// The outbox, the admin engine, FindBox and the callable are fakes: no database, no network.
// (react-test-renderer: this checkout has no DOM.)
import React from "react";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ drafts: [], A: null, nav: null, screen: { id: 1, top: true, active: true, canBack: true }, retryNow: null, dismiss: null, issuesCall: null }));
vi.mock("../hosts/P19-catalogue.jsx", () => ({ useAdmin: () => m.A }));
vi.mock("../nav", () => ({ useNav: () => m.nav, useScreen: () => m.screen }));
vi.mock("../registry", () => ({ SCREENS: { "products.add": { title: "Add Product" }, "products.distribute": { title: "Share Out" } } }));
vi.mock("../../createProduct/outboxBrowser", () => ({ useSavingProducts: () => m.drafts, outbox: { retryNow: (...a) => m.retryNow(...a), dismiss: (...a) => m.dismiss(...a) }, startProductOutbox: () => {} }));
vi.mock("../../update/updateChecker.js", () => ({ setUpdateBusy: () => {} }));
vi.mock("../../firebase", () => ({ functions: {} }));
vi.mock("firebase/functions", () => ({ httpsCallable: (fns, name) => (name === "productSaveIssues" ? (...a) => m.issuesCall(...a) : vi.fn()) }));
vi.mock("../../components/shared/FindBox", () => ({ default: () => <span data-testid="findbox" />, UploadBox: () => <span data-testid="uploadbox" />, hasBoxTools: (p) => p.categoryKey !== "clothing", boxKindOf: () => "shoe" }));
vi.mock("../kit", () => {
  const Page = ({ title, children, footer }) => <div data-page={title}>{children}{footer}</div>;
  const Group = ({ header, footer, children }) => <section>{header}{children}{footer}</section>;
  const Row = ({ title, sub, value, right, onClick, disabled, button, red, icon, ...p }) => (onClick ? <button type="button" onClick={onClick} disabled={disabled} {...p}>{title}{sub}{value}{right}</button> : <div {...p}>{title}{sub}{value}{right}</div>);
  const State = ({ title, text }) => <div>{title}{text}</div>;
  return { Page, Group, Row, State };
});

import fs from "node:fs";
import { SavingScreen, TRY_NOW_TESTED } from "./P20-add-saving.jsx";

let root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  m.nav = { tab: "products", stacks: { products: [{ key: "products.home", params: {}, id: 1 }, { key: "products.add", params: {}, id: 2 }, { key: "products.add.saving", params: {}, id: 3 }] }, push: vi.fn(), pop: vi.fn() };
  m.A = { distribProduct: null, onFixDraft: vi.fn(), onDraftReceived: vi.fn() };
  m.retryNow = vi.fn(); m.dismiss = vi.fn(); m.drafts = []; m.issuesCall = vi.fn(async () => ({ data: { issues: [] } })); m.screen = { id: 1, top: true, active: true, canBack: true }; root = null;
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

describe("Try Now's switch (decided when the app is built)", () => {
  const load = async (version) => {
    vi.resetModules();
    if (version === undefined) delete globalThis.__BUILD_VERSION__; else globalThis.__BUILD_VERSION__ = version;
    try { return (await import("./P20-add-saving.jsx")).TRY_NOW_TESTED; } finally { delete globalThis.__BUILD_VERSION__; }
  };
  it.each([undefined, "", "qa", "qa.1", "QA.0", " qa.0", "3f9a1c2.1766476800000", 0, null])("off when the build version is %j", async (v) => {
    expect(await load(v)).toBe(false);
  });
  it("on only in the made-up-data build", async () => { expect(await load("qa.0")).toBe(true); });
  it("never through window.__qa", async () => {
    vi.stubGlobal("window", { __qa: {} });
    expect(await load(undefined)).toBe(false);
  });
});

describe("products.add.saving", () => {
  it("says when nothing is saving", async () => {
    await draw();
    expect(text()).toContain("Nothing Saving");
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
    expect(TRY_NOW_TESTED).toBe(false);
    expect(one("try-now").props.disabled).toBe(true); expect(text()).toContain("Not tested yet");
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
    expect(text()).toContain("No shop barcode was made");
    expect(words(one("received").children)).toBe("Distribute / print labels");
    await tap(one("received")); expect(m.A.onDraftReceived).toHaveBeenCalledWith(m.drafts[0]);
    expect(all((p) => p["data-testid"] === "findbox")).toHaveLength(1); expect(all((p) => p["data-testid"] === "uploadbox")).toHaveLength(1);
    expect(words(one("dismiss").children)).toBe("Understood");
    await tap(one("dismiss")); expect(m.dismiss).toHaveBeenCalledWith("k1");
  });
  it("the follow-up's words follow where the stock went; Hide when there is nothing to understand", async () => {
    m.drafts = [saved({ result: { ...saved().result, recvLoc: "hub1", printedBarcode: "123" } }), saved({ key: "k2", result: { ...saved().result, recvLoc: "hub1" }, payload: { productId: "p2", form: { categoryKey: "clothing" } } })];
    await draw();
    expect(all((p) => p["data-act"] === "received").map((b) => words(b.children))).toEqual(["Received", "Print labels"]);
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
  it("needs a person: today's productSaveIssues answer, in today's words, only while the Products tab is in front", async () => {
    m.issuesCall = vi.fn(async () => ({ data: { issues: [{ productId: "p7", name: "Test Tee", sku: "SKU-7", savedAt: 0, missing: ["photo", "barcode"] }] } }));
    await draw();
    await act(async () => { await Promise.resolve(); });
    expect(m.issuesCall).toHaveBeenCalledTimes(1); expect(m.issuesCall).toHaveBeenCalledWith({});
    expect(text()).toContain("Needs a Person · 1"); expect(text()).toContain("SKU SKU-7 · saved");
    expect(text()).toContain("Saved, but no photo arrived"); expect(text()).toContain("no barcode — open it from Stock → Barcodes and print a label.");
    m.nav = { ...m.nav, tab: "stock" }; await draw();
    expect(text()).not.toContain("Needs a Person");
  });
  it("needs a person: a failed or empty answer shows nothing", async () => {
    m.issuesCall = vi.fn(async () => { throw new Error("no signal"); });
    await draw(); await act(async () => { await Promise.resolve(); });
    expect(text()).not.toContain("Needs a Person");
  });
  it("the productSaveIssues read is a word-for-word copy of SaveIssuesList.jsx", () => {
    const mine = fs.readFileSync(new URL("./P20-add-saving.jsx", import.meta.url), "utf8");
    const old = fs.readFileSync(new URL("../../createProduct/SaveIssuesList.jsx", import.meta.url), "utf8");
    const from = mine.indexOf("  const [issues, setIssues] = useState([]);"), to = mine.indexOf("  }, []);\n", from) + "  }, []);\n".length;
    expect(from).toBeGreaterThan(0);
    const copy = mine.slice(from, to);
    expect(copy.split("\n").length).toBeGreaterThan(14);
    expect(old).toContain(copy);
    expect(old).toContain("const REFRESH_MS = 10 * 60 * 1000;"); expect(mine).toContain("const REFRESH_MS = 10 * 60 * 1000;");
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
