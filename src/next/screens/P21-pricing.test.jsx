// P21-pricing (S145-REDESIGN): a price change is always shown before it is saved, and every write goes through the old
// engine's own function. The engines are stand-ins here (vi.fn): no store, no Firebase, no real product, no price changed.
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { act, create } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── light stand-ins for the kit: the same props, drawn plainly so the test can press them ──
vi.mock("../kit", async () => {
  const R = await import("react");
  const h = (R.default || R).createElement;
  const Btn = ({ children, onClick, disabled, busy, kind, ...p }) => h("button", { ...p, onClick, disabled: disabled || busy }, children);
  return {
    Page: ({ title, trail, under, footer, children }) => h("div", { "data-page": title }, trail, under, children, footer),
    Group: ({ header, footer, children }) => h("section", null, header, children, footer),
    Row: ({ title, sub, value, right, onClick, disabled, button, chevron, check, ...p }) => h("div", null, onClick ? h("button", { ...p, onClick, disabled }, title) : title, sub, value, right),
    NavRow: () => null,
    Segmented: ({ options, value, onChange, label }) => h("div", { "data-seg": label }, options.map(([v, t]) => h("button", { key: v, "data-seg-option": v, "aria-pressed": v === value, onClick: () => onChange(v) }, t))),
    Search: ({ children }) => h("div", null, children),
    Button: Btn,
    IconButton: ({ icon, label, size, ...p }) => h("button", { "aria-label": label, ...p }),
    Sheet: ({ open, title, label, footer, children }) => (open ? h("div", { "data-sheet": title, "aria-label": label }, children, footer) : null),
    Cover: ({ open, title, children }) => (open ? h("div", { "data-cover": title }, children) : null),
    ActionSheet: () => null,
    Alert: ({ open, title, message, buttons }) => (open ? h("div", { "data-alert": title }, message, buttons.map((b, i) => h("button", { key: i, "data-alert-button": b.text, disabled: b.disabled, onClick: b.onClick }, b.text))) : null),
    Menu: () => null,
    State: ({ title, text }) => h("div", { "data-state": title }, text),
    SkeletonRows: () => h("div", { "data-skeleton": "" }),
    Warn: ({ text }) => h("span", null, text),
    SplitBar: () => null,
    SwitchRow: ({ title, on, onChange }) => h("button", { "data-switch": title, "aria-checked": !!on, onClick: () => onChange(!on) }),
    Icon: () => null,
    cx: (...a) => a.filter(Boolean).join(" "),
  };
});
vi.mock("../parts", async () => {
  const R = await import("react");
  const h = (R.default || R).createElement;
  return {
    CurrentAppRow: () => null,
    Field: ({ label, value, onChange, onEnter, prefix, suffix, clear, error, hint, inputMode, ...p }) => h("input", { ...p, "data-label": label, "data-enter": onEnter ? "on" : "off", value: value ?? "", onChange: (e) => onChange(e.target.value) }),
    PickerRow: ({ label, value, onChange }) => h("button", { "data-picker": label, "data-value": value ?? "", onClick: () => onChange("picked") }),
    ChoiceList: ({ options, onChange }) => h("div", { "data-choices": "" }, options.map((o) => h("button", { key: String(o.value), "data-choice": o.value, disabled: !!o.disabled, onClick: () => onChange(o.value) }, o.label))),
    CheckRow: ({ title, on, onChange }) => h("button", { "data-check": title, "aria-checked": !!on, onClick: () => onChange(!on) }),
    DateField: () => null,
    LongList: ({ items, Row }) => h("ul", null, items.map((i) => h("li", { key: i.id, "data-plan-row": i.id }, Row ? h(Row, i) : i.name))),
  };
});
// The one write switch: on here, so the buttons can be pressed (as in the made-up-data build). The "stay off" tests
// below set W.real and go through the real src/next/writes.js, where nothing has passed yet.
const W = vi.hoisted(() => ({ real: false }));
vi.mock("../writes", async () => { const real = await vi.importActual("../writes"); return { MADE_UP: true, writeSwitch: (passed) => (job) => (W.real ? real.writeSwitch(passed)(job) : true) }; });
vi.mock("./shared", () => ({ ProductPic: () => null, Photos: () => null, useGrow: (n) => [n, null] }));
vi.mock("../nav", () => ({ useNav: () => ({ tab: "products" }) }));
// A category in the made-up registry here may be assigned; the real check (legacy fields) is the old file's, not tested here.
vi.mock("../../utils/productTaxonomy.js", async (orig) => ({ ...(await orig()), isAssignable: (reg, key) => !!reg?.cats?.[key] }));
vi.mock("../../components/admin/PriceFlag.engine.jsx", () => ({ usePriceFlagEngine: () => ({ why: null }) }));
const priceEdit = { current: null };
vi.mock("../../components/stock/MarketingView.engine.jsx", () => ({ useMarketingPriceEditEngine: (args) => { priceEdit.current.args = args; return priceEdit.current; } }));
const E = { current: {} };
vi.mock("../hosts/P21-pricing.jsx", () => ({
  useMissingPrices: () => E.current.missing,
  useBulkPricing: () => E.current.bulk,
  useSpecials: () => E.current.specials,
  useMarketing: () => E.current.marketing,
  useCategoriesEngines: () => E.current.categories,
  useTaxonomyScreen: () => E.current.taxonomy,
}));

import { MissingPrices } from "./P21-pricing-prices.jsx";
import { BulkPricing } from "./P21-pricing-bulk.jsx";
import { Specials } from "./P21-pricing-specials.jsx";
import { Marketing } from "./P21-pricing-marketing.jsx";
import { Categories } from "./P21-pricing-categories.jsx";
import { Taxonomy } from "./P21-pricing-taxonomy.jsx";
import { mayWrite } from "./P21-pricing-shared.jsx";

beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterEach(() => { vi.unstubAllGlobals(); E.current = {}; });

// Made-up products only.
const P1 = { id: "p-test-1", name: "Test Shoe One", sku: "T1", category: "Footwear", stockPrice: 100, retailPrice: 200 };
const P2 = { id: "p-test-2", name: "Test Shirt Two", sku: "T2", category: "Clothing" };
const PLAN = { ok: true, count: 1, rows: [{ pid: P1.id, name: P1.name, fromStock: 100, toStock: 90, fromRetail: 200, toRetail: 180 }] };

const draw = async (el) => { let r; await act(async () => { r = create(el); }); return r; };
const byAct = (r, a) => r.root.findAll((n) => n.type === "button" && n.props["data-act"] === a);
const press = async (node) => { await act(async () => { node.props.onClick(); }); };
const text = (r) => JSON.stringify(r.toJSON());

const missingBase = () => ({
    CATEGORY_FILTERS: [["all", "All"]], filter: "all", sort: "newest", search: "", summary: { all: 2 }, empty: null,
    list: [P2], pageItems: [P2], page: 1, totalPages: 1, liveSelected: new Set([P2.id]), pageAllSelected: false,
    bulkStock: "50", bulkRetail: "120", bulkOverwrite: false, bulkPreviewOpen: false, bulkPlan: PLAN, bulkBusy: false,
    lastBatch: null, editProduct: null, saving: false, costDraft: "", retailDraft: "", photoView: null, fmtDate: () => "—",
    setSearch: vi.fn(), setPage: vi.fn(), setSort: vi.fn(), setFilter: vi.fn(), setSelected: vi.fn(), setBulkStock: vi.fn(), setBulkRetail: vi.fn(),
    setBulkOverwrite: vi.fn(), setBulkPreviewOpen: vi.fn(), setLastBatch: vi.fn(), setEditProduct: vi.fn(), setCostDraft: vi.fn(), setRetailDraft: vi.fn(), setPhotoView: vi.fn(),
    openBulkPreview: vi.fn(), applyBulkFill: vi.fn(), undoLastBatch: vi.fn(), openEdit: vi.fn(), savePrice: vi.fn(), toggleSelect: vi.fn(), togglePage: vi.fn(),
  });

describe("products.prices (Missing Prices)", () => {
  const base = missingBase;
  it("Preview opens the preview; nothing is written until Apply inside it", async () => {
    const M = base(); E.current.missing = M;
    const r = await draw(<MissingPrices />);
    expect(byAct(r, "confirm")).toHaveLength(0);
    await press(byAct(r, "preview")[0]);
    expect(M.openBulkPreview).toHaveBeenCalledTimes(1);
    expect(M.applyBulkFill).not.toHaveBeenCalled();
    E.current.missing = { ...M, bulkPreviewOpen: true };
    await act(async () => { r.update(<MissingPrices />); });
    expect(r.root.findAll((n) => n.props["data-plan-row"] === P1.id)).toHaveLength(1);
    await press(byAct(r, "confirm")[0]);
    expect(M.applyBulkFill).toHaveBeenCalledTimes(1);
  });
  it("the overwrite switch shows only when products would be kept as is, and goes to the engine", async () => {
    const M = { ...base(), bulkPreviewOpen: true, bulkPlan: { ...PLAN, skippedAlready: [{ pid: P1.id, name: P1.name }] } }; E.current.missing = M;
    const r = await draw(<MissingPrices />);
    const sw = r.root.findAll((n) => n.props["data-switch"] === "Overwrite Existing Prices");
    expect(sw).toHaveLength(1);
    await press(sw[0]);
    expect(M.setBulkOverwrite).toHaveBeenCalledWith(true);
  });
  it("one product: tapping the row opens it, Save and Next calls savePrice", async () => {
    const M = base(); E.current.missing = M;
    const r = await draw(<MissingPrices />);
    await press(byAct(r, "edit")[0]);
    expect(M.openEdit).toHaveBeenCalledWith(P2);
    E.current.missing = { ...M, editProduct: P2 };
    await act(async () => { r.update(<MissingPrices />); });
    await press(byAct(r, "save-next")[0]);
    expect(M.savePrice).toHaveBeenCalledTimes(1);
  });
  it("the whole name shows, in the list and in Set Price: nothing around it cuts it (looks check 12, 320 px)", async () => {
    const LONG = "Test Runner Long Name Model 2 Extra Wide Made Up Colour Dusty Pink and Light Grey";
    const P = { ...P2, id: "p-test-long", name: LONG };
    const M = { ...base(), list: [P], pageItems: [P], liveSelected: new Set() }; E.current.missing = M;
    const r = await draw(<MissingPrices />);
    const cut = (n) => { for (let x = n; x; x = x.parent) if (/nx-clip/.test(String(x.props?.className || ""))) return true; return false; };
    const holders = () => r.root.findAll((n) => n.type === "span" && n.children.includes(LONG));
    expect(holders()).toHaveLength(1);
    expect(holders().some(cut)).toBe(false);
    E.current.missing = { ...M, editProduct: P };
    await act(async () => { r.update(<MissingPrices />); });
    expect(holders()).toHaveLength(2);
    expect(holders().some(cut)).toBe(false);
    // The Fill Missing Prices preview (Check Before Saving): the same whole name, no one-line cut.
    const plan = { ok: true, count: 1, rows: [{ pid: P.id, name: LONG, fromStock: 0, toStock: 50, fromRetail: 0, toRetail: 120 }] };
    E.current.missing = { ...M, bulkPreviewOpen: true, bulkPlan: plan };
    await act(async () => { r.update(<MissingPrices />); });
    const inPlan = holders().filter((n) => { for (let x = n; x; x = x.parent) if (x.props?.["data-plan-row"] === P.id) return true; return false; });
    expect(inPlan).toHaveLength(1);
    expect(inPlan.some(cut)).toBe(false);
  });
  it("Undo calls the engine's undo, once", async () => {
    const M = { ...base(), lastBatch: { batchId: "b1", count: 3 } }; E.current.missing = M;
    const r = await draw(<MissingPrices />);
    await press(byAct(r, "undo")[0]);
    expect(M.undoLastBatch).toHaveBeenCalledTimes(1);
  });
});

describe("products.pricing (Bulk Pricing)", () => {
  const base = () => ({
    search: "", filter: "all", categories: ["all"], page: 1, totalPages: 1, list: [P1], pageItems: [P1], selected: new Set([P1.id]),
    mode: "percent", percentDraft: "-10", stockDraft: "", retailDraft: "", applyToStock: true, applyToRetail: true, asSpecial: false, canSpecial: false, special: false,
    previewOpen: false, busy: false, notice: null, guardDown: false, history: [{ batchId: "b1", action: "bulk_change", label: "-10%", count: 1, at: "2026-12-01T10:00:00Z" }],
    restoreCandidate: null, plan: PLAN, selectable: () => true, pageAllSelected: false,
    setSearch: vi.fn(), setFilter: vi.fn(), setPage: vi.fn(), setSelected: vi.fn(), setMode: vi.fn(), setPercentDraft: vi.fn(), setStockDraft: vi.fn(), setRetailDraft: vi.fn(),
    setApplyToStock: vi.fn(), setApplyToRetail: vi.fn(), setAsSpecial: vi.fn(), setPreviewOpen: vi.fn(), setNotice: vi.fn(), setRestoreCandidate: vi.fn(),
    reloadSpecials: vi.fn(), toggleSelect: vi.fn(), togglePage: vi.fn(), openPreview: vi.fn(), applyPlan: vi.fn(), openRestore: vi.fn(), doRestore: vi.fn(),
  });
  it("Preview first, Apply inside the preview", async () => {
    const B = base(); E.current.bulk = B;
    const r = await draw(<BulkPricing />);
    expect(byAct(r, "confirm")).toHaveLength(0);
    await press(byAct(r, "preview")[0]);
    expect(B.openPreview).toHaveBeenCalledTimes(1);
    expect(B.applyPlan).not.toHaveBeenCalled();
    E.current.bulk = { ...B, previewOpen: true };
    await act(async () => { r.update(<BulkPricing />); });
    expect(text(r)).toContain("Apply -10% to 1 products");
    await press(byAct(r, "confirm")[0]);
    expect(B.applyPlan).toHaveBeenCalledTimes(1);
  });
  it("an invalid plan shows no preview at all, as BulkPricePreview returns null", async () => {
    const B = { ...base(), previewOpen: true, plan: { ok: false, error: "x" } }; E.current.bulk = B;
    const r = await draw(<BulkPricing />);
    expect(byAct(r, "confirm")).toHaveLength(0);
    expect(text(r)).not.toContain("Check Before Saving");
  });
  it("Restore asks first: the history row opens the check, only its button restores", async () => {
    const B = base(); E.current.bulk = B;
    const r = await draw(<BulkPricing />);
    await press(byAct(r, "restore")[0]);
    expect(B.openRestore).toHaveBeenCalledWith("b1");
    expect(B.doRestore).not.toHaveBeenCalled();
    E.current.bulk = { ...B, restoreCandidate: { batchId: "b1", record: { label: "-10%", count: 1 }, drift: [] } };
    await act(async () => { r.update(<BulkPricing />); });
    await press(byAct(r, "confirm-restore")[0]);
    expect(B.doRestore).toHaveBeenCalledTimes(1);
  });
  it("specials batches are not offered for restore, as today", async () => {
    const B = { ...base(), history: [{ batchId: "s1", action: "special_start", label: "x", count: 1, at: "2026-12-01T10:00:00Z" }] }; E.current.bulk = B;
    const r = await draw(<BulkPricing />);
    expect(byAct(r, "restore")).toHaveLength(0);
  });
});

describe("products.specials", () => {
  const base = () => ({
    specials: {}, active: [{ pid: P1.id, name: P1.name, price: 150, wasPrice: 200, startedAt: "2026-12-01T10:00:00Z" }], liveById: new Map([[P1.id, P1]]),
    notice: null, busy: false, endSelected: new Set(), endPreview: null, search: "", addSelected: new Set(), mode: "percent", percentDraft: "20", priceDraft: "", plannedEnd: "",
    startPreview: null, candidates: [], selectedProducts: [], overdue: () => false,
    setNotice: vi.fn(), setEndSelected: vi.fn(), setEndPreview: vi.fn(), setSearch: vi.fn(), setAddSelected: vi.fn(), setMode: vi.fn(), setPercentDraft: vi.fn(), setPriceDraft: vi.fn(),
    setPlannedEnd: vi.fn(), setStartPreview: vi.fn(), refresh: vi.fn(), toggleAdd: vi.fn(), toggleEnd: vi.fn(), openStartPreview: vi.fn(), doStart: vi.fn(), openEndPreview: vi.fn(), doEnd: vi.fn(),
  });
  it("ending a special shows its preview first", async () => {
    const S = { ...base(), endSelected: new Set([P1.id]) }; E.current.specials = S;
    const r = await draw(<Specials />);
    await press(byAct(r, "end")[0]);
    expect(S.openEndPreview).toHaveBeenCalledTimes(1);
    expect(S.doEnd).not.toHaveBeenCalled();
    E.current.specials = { ...S, endPreview: PLAN };
    await act(async () => { r.update(<Specials />); });
    await press(byAct(r, "confirm")[0]);
    expect(S.doEnd).toHaveBeenCalledTimes(1);
    expect(S.doStart).not.toHaveBeenCalled();
  });
  it("starting a special shows its preview first", async () => {
    const S = { ...base(), addSelected: new Set([P2.id]), selectedProducts: [P2] }; E.current.specials = S;
    const r = await draw(<Specials />);
    await press(byAct(r, "preview")[0]);
    expect(S.openStartPreview).toHaveBeenCalledTimes(1);
    expect(S.doStart).not.toHaveBeenCalled();
    E.current.specials = { ...S, startPreview: PLAN };
    await act(async () => { r.update(<Specials />); });
    await press(byAct(r, "confirm")[0]);
    expect(S.doStart).toHaveBeenCalledTimes(1);
  });
});

describe("products.marketing", () => {
  const base = () => ({
    lists: [{ id: "l1", label: "List One", count: 1 }], open: { id: "l1", label: "List One", blurb: "Test list" }, ready: true,
    contents: [{ id: P1.id, name: P1.name, product: P1, missing: false }], specials: {}, guardDown: false, error: null, busy: false, priceBusy: false,
    liveSelected: new Set([P1.id]), selected: new Set([P1.id]), mode: "percent", percentDraft: "-5", stockDraft: "", retailDraft: "", previewOpen: false, plan: PLAN,
    notice: null, lastBatch: null, editTarget: null, productsById: { [P1.id]: P1 }, selectable: () => true,
    setOpenListId: vi.fn(), setSelected: vi.fn(), setMode: vi.fn(), setPercentDraft: vi.fn(), setStockDraft: vi.fn(), setRetailDraft: vi.fn(), setPreviewOpen: vi.fn(),
    setNotice: vi.fn(), setLastBatch: vi.fn(), setEditTarget: vi.fn(), setGuardDown: vi.fn(), reloadSpecials: vi.fn(), toggleSelect: vi.fn(), removeItem: vi.fn(),
    openPreview: vi.fn(), applyPlan: vi.fn(), undoLastBatch: vi.fn(),
  });
  it("Preview first, Apply inside the preview", async () => {
    const M = base(); E.current.marketing = M;
    const r = await draw(<Marketing />);
    await press(byAct(r, "preview")[0]);
    expect(M.openPreview).toHaveBeenCalledTimes(1);
    expect(M.applyPlan).not.toHaveBeenCalled();
    E.current.marketing = { ...M, previewOpen: true };
    await act(async () => { r.update(<Marketing />); });
    await press(byAct(r, "confirm")[0]);
    expect(M.applyPlan).toHaveBeenCalledTimes(1);
  });
  it("one product's price: the old modal's engine, with the old onSaved", async () => {
    const M = { ...base(), editTarget: P1 }; E.current.marketing = M;
    priceEdit.current = { stockDraft: "100", retailDraft: "200", saving: false, err: null, setStockDraft: vi.fn(), setRetailDraft: vi.fn(), save: vi.fn() };
    const r = await draw(<Marketing />);
    await press(byAct(r, "save-price")[0]);
    expect(priceEdit.current.save).toHaveBeenCalledTimes(1);
    expect(priceEdit.current.args.getCurrent()).toBe(P1);
    priceEdit.current.args.onSaved("Saved.", true);
    expect(M.setEditTarget).toHaveBeenCalledWith(null);
    expect(M.setGuardDown).toHaveBeenCalledWith(true);
    expect(M.setNotice).toHaveBeenCalledWith({ kind: "ok", text: "Saved. ⚠ The on-special check could not read /specials for this write." });
  });
  it("tapping a row opens the price edit, not a write", async () => {
    const M = base(); E.current.marketing = M;
    const r = await draw(<Marketing />);
    await press(byAct(r, "edit-price")[0]);
    expect(M.setEditTarget).toHaveBeenCalledWith(P1);
    expect(M.applyPlan).not.toHaveBeenCalled();
  });
});

const categoriesAssign = () => ({
    q: "", legacyFilter: "", brandFilter: "", sel: new Set([P2.id]), bulkKey: "", confirm: null, busy: false, savingId: null, undo: null, baseline: 2, msg: "",
    photoView: null, pickFor: null, cats: [{ key: "shirts" }], groups: [{ top: "clothing", label: "Clothing", options: [{ key: "shirts", label: "Shirts" }] }],
    remaining: 1, unstampedSneakers: [], done: 1, pct: 50, legacyOptions: [], brandOptions: [], list: [P2], visible: [P2], selectedList: [P2],
    setQ: vi.fn(), setLegacyFilter: vi.fn(), setBrandFilter: vi.fn(), setSel: vi.fn(), setBulkKey: vi.fn(), setConfirm: vi.fn(), setMsg: vi.fn(), setPhotoView: vi.fn(),
    setShown: vi.fn(), setPickFor: vi.fn(), toggle: vi.fn(), selectAllMatching: vi.fn(), applyAssign: vi.fn(), assignOne: vi.fn(), doUndo: vi.fn(),
  });
const categoriesReview = () => ({
    q: "", sel: new Set(), bulkSub: "", confirmOpen: false, busy: false, savingId: null, undo: null, baseline: 0, SELECT_CAP: 500, subToTop: {}, remaining: 0, organised: 0,
    list: [], subCount: () => 0, selectedList: [], setQ: vi.fn(), setBulkSub: vi.fn(), setConfirmOpen: vi.fn(), setUndo: vi.fn(),
    toggle: vi.fn(), selectAllMatching: vi.fn(), clearSel: vi.fn(), applyAssign: vi.fn(), assignOne: vi.fn(), doUndo: vi.fn(),
  });

describe("products.categories", () => {
  const assign = categoriesAssign, review = categoriesReview;
  it("Assign asks first; only the question's button writes", async () => {
    const A = { ...assign(), bulkKey: "shirts" }; E.current.categories = { assign: A, review: review(), registry: { cats: { shirts: { key: "shirts", label: "Shirts" } } }, source: "live" };
    const r = await draw(<Categories />);
    await press(byAct(r, "assign")[0]);
    expect(A.setConfirm).toHaveBeenCalledWith({ kind: "bulk", items: [P2], key: "shirts" });
    expect(A.applyAssign).not.toHaveBeenCalled();
    E.current.categories = { ...E.current.categories, assign: { ...A, confirm: { kind: "bulk", items: [P2], key: "shirts" } } };
    await act(async () => { r.update(<Categories />); });
    const yes = r.root.findAll((n) => n.type === "button" && n.props["data-alert-button"] === "Assign 1");
    expect(yes[0].props.disabled).toBe(false);
    await press(yes[0]);
    expect(A.applyAssign).toHaveBeenCalledWith([P2], "shirts");
  });
  it("the large photo lists the categories in the cover itself (no sheet under it); a choice assigns that product", async () => {
    const pic = { ...P2, photoUrl: "https://example.test/t.jpg" };
    const A = { ...assign(), photoView: pic }; E.current.categories = { assign: A, review: review(), registry: { cats: { shirts: { key: "shirts", label: "Shirts" } } }, source: "live" };
    const r = await draw(<Categories />);
    const cover = r.root.find((n) => n.props["data-cover"] === P2.name);
    expect(cover.findAll((n) => n.props["data-picker"] === "Pick Category")).toHaveLength(0);
    const shirts = cover.find((n) => n.type === "button" && n.props["data-choice"] === "shirts");
    expect(shirts.props.disabled).toBe(false);
    await press(shirts);
    expect(A.setPhotoView).toHaveBeenCalledWith(null);
    expect(A.assignOne).toHaveBeenCalledWith(pic, "shirts");
  });
  it("Uncategorised: Review and Assign asks first, with before and after", async () => {
    const R = { ...review(), sel: new Set([P2.id]), selectedList: [P2], bulkSub: "Shirts", subToTop: { Shirts: "Clothing" }, remaining: 4, subCount: () => 7, list: [P2] };
    E.current.categories = { assign: assign(), review: R, registry: { cats: {} }, source: "live" };
    const r = await draw(<Categories />);
    await press(r.root.findAll((n) => n.type === "button" && n.props["data-seg-option"] === "sort")[0]);
    await press(byAct(r, "review")[0]);
    expect(R.setConfirmOpen).toHaveBeenCalledWith(true);
    expect(R.applyAssign).not.toHaveBeenCalled();
    E.current.categories = { ...E.current.categories, review: { ...R, confirmOpen: true } };
    await act(async () => { r.update(<Categories />); });
    expect(text(r)).toContain("Uncategorized: \",\"4\",\" → \",\"3");
    await press(r.root.findAll((n) => n.type === "button" && n.props["data-alert-button"] === "Assign 1")[0]);
    expect(R.applyAssign).toHaveBeenCalledWith([P2], "Shirts");
  });
});

describe("products.settings.taxonomy", () => {
  it("someone without product admin sees No Access and no controls", async () => {
    E.current.taxonomy = { allowed: false, panel: "sizes", setPanel: vi.fn(), registry: {}, source: "live" };
    const r = await draw(<Taxonomy />);
    expect(r.root.findAll((n) => n.props["data-state"] === "No Access")).toHaveLength(1);
    expect(r.root.findAll((n) => n.type === "button")).toHaveLength(0);
  });
});

// The keys in PASSED, read from the switch file itself, so these checks follow PASSED without being edited:
// every key NOT in it must stay off, exactly as strictly as before.
const PASSED_KEYS = (() => {
  const src = fs.readFileSync(path.resolve(__dirname, "./P21-pricing-shared.jsx"), "utf8");
  const block = src.match(/\nconst PASSED = \{([\s\S]*?)\};\n/);
  if (!block) throw new Error("PASSED not found in P21-pricing-shared.jsx");
  return [...block[1].matchAll(/^\s*"([^"]+)":\s*true,/gm)].map((m) => m[1]);
})();
const isOff = (k) => !PASSED_KEYS.includes(k);
// Missing Prices: its three writing buttons, their job and the engine call each would make.
const MISSING_ACTS = [["confirm", "prices.fill", "applyBulkFill"], ["save-next", "prices.save", "savePrice"], ["undo", "prices.undo", "undoLastBatch"]];

describe("price writes stay off until their same-writes job has passed (the real switch, src/next/writes.js)", () => {
  beforeEach(() => { W.real = true; });
  afterEach(() => { W.real = false; });
  it("every key not in PASSED is off, every key in it is on, and the preview is not the made-up-data build", async () => {
    const jobs = ["prices.save", "prices.fill", "prices.undo", "pricing.apply", "pricing.restore", "specials.start", "specials.end", "marketing.apply", "marketing.save", "marketing.remove", "marketing.undo", "categories.assign", "categories.sort", "taxonomy.size", "taxonomy.create", "taxonomy.edit"];
    expect(PASSED_KEYS.filter((k) => !jobs.includes(k))).toEqual([]);   // PASSED names only real P21 jobs
    expect(jobs.filter(isOff).filter((j) => mayWrite(j))).toEqual([]);
    expect(PASSED_KEYS.filter((j) => !mayWrite(j))).toEqual([]);
    expect((await vi.importActual("../writes")).MADE_UP).toBe(false);
  });
  it("every price-writing button whose key is not in PASSED is off and says Not tested yet; Enter is off too", async () => {
    E.current.missing = { ...missingBase(), bulkPreviewOpen: true, editProduct: P2, lastBatch: { count: 1 } };
    const r = await draw(<MissingPrices />);
    const off = MISSING_ACTS.filter(([, job]) => isOff(job));
    expect(off.length).toBeGreaterThan(0);
    for (const [a] of off) expect(byAct(r, a)[0].props.disabled).toBe(true);
    expect(r.root.findAll((n) => n.props["data-untested"]).map((n) => n.props["data-untested"]).sort()).toEqual(off.map(([, job]) => job).sort());
    if (isOff("prices.save")) {
      const inputs = r.root.findAll((n) => n.type === "input");
      expect(inputs.length).toBeGreaterThan(0);
      expect(inputs.filter((n) => n.props["data-enter"] === "on")).toHaveLength(0);
    }
  });
  it("a press that gets past the disabled button (Enter, a double tap) still writes nothing, for every key not in PASSED", async () => {
    const M = { ...missingBase(), bulkPreviewOpen: true, editProduct: P2, lastBatch: { count: 1 } }; E.current.missing = M;
    const r = await draw(<MissingPrices />);
    const off = MISSING_ACTS.filter(([, job]) => isOff(job));
    expect(off.length).toBeGreaterThan(0);
    for (const [a] of off) await press(byAct(r, a)[0]);
    for (const [, , fn] of off) expect(M[fn]).not.toHaveBeenCalled();
  });
  it("the keys that must stay off tonight (no batch-3 YES) are not in PASSED", () => {
    const STAY_OFF = ["prices.save", "prices.fill", "categories.assign", "taxonomy.size", "taxonomy.create", "taxonomy.edit"];
    expect(STAY_OFF.filter((k) => PASSED_KEYS.includes(k))).toEqual([]);
  });
  it("Marketing: the off Remove button has the visible words Not tested yet beside it, not only in its label", async () => {
    const M = { lists: [{ id: "l1", label: "List One", count: 1 }], open: { id: "l1", label: "List One", blurb: "Test list" }, ready: true,
      contents: [{ id: P1.id, name: P1.name, product: P1, missing: false }], specials: {}, liveSelected: new Set(), selected: new Set(), mode: "percent", percentDraft: "",
      previewOpen: false, plan: null, lastBatch: null, editTarget: null, busy: false, selectable: () => true, removeItem: vi.fn(), setOpenListId: vi.fn(), setSelected: vi.fn() };
    E.current.marketing = M;
    const r = await draw(<Marketing />);
    const words = r.root.findAll((n) => n.type === "span" && n.props["data-untested"] === "marketing.remove");
    const remove = byAct(r, "remove")[0];
    if (isOff("marketing.remove")) {
      expect(words).toHaveLength(1);
      expect(words[0].props.children).toBe("Not tested yet");
      expect(remove.props.disabled).toBe(true);
      await press(remove);
      expect(M.removeItem).not.toHaveBeenCalled();
    } else {
      expect(words).toHaveLength(0);
    }
  });
  it("the Assign question's button is off and writes nothing", async () => {
    const A = { ...categoriesAssign(), confirm: { kind: "bulk", items: [P2], key: "shirts" } };
    E.current.categories = { assign: A, review: categoriesReview(), registry: { cats: { shirts: { key: "shirts", label: "Shirts" } } }, source: "live" };
    const r = await draw(<Categories />);
    const yes = r.root.findAll((n) => n.type === "button" && n.props["data-alert-button"] === "Not tested yet");
    expect(yes[0].props.disabled).toBe(true);
    await press(yes[0]);
    expect(A.applyAssign).not.toHaveBeenCalled();
  });
});

describe("BulkPricingTab's invalid-plan effect runs once (lifted into the engine, ba0ba908)", () => {
  it("is in the old screen's whole text once (its engine piece put back), and the host does not repeat it", () => {
    // src/engine/testSetup.js answers a read of BulkPricingTab.jsx with its whole text, engine pieces in place.
    const read = (p) => fs.readFileSync(path.resolve(__dirname, p), "utf8");
    const whole = read("../../components/admin/BulkPricingTab.jsx");
    const host = read("../hosts/P21-pricing.jsx");
    const line = "if (previewOpen && plan && !plan.ok) {";
    expect(whole.split(line).length - 1).toBe(1);
    expect(host).not.toContain(line);
    expect(host).toContain("useBulkPricingEngine({ products: app.products || [] })");
  });
});
