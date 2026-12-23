// ─── ORDER VIEW RESTORE — the classic layout is the default again ────────────
// (Junid, 2026-10-20.) The Sneaker order screen goes back to the layout staff
// know — sidebar (ORDER FOR · FLOW · Switch view · user), search with the
// brand dropdown and Featured sort, the card grid, the right-hand Order panel
// with Place order — for everyone. The sneaker wall mounts only with the
// preview on (?view=wall or localStorage mc.orderView = "wall"), and the
// "Preview new design" toggle shows for Junid and MC only.
//
// AssistantDesktop is mounted for real (react-test-renderer) from App.jsx,
// with Firebase stubbed so nothing can reach a database. Proves:
//   1. default: classic layout, no wall component mounted
//   2. wallPreview: the wall mounts instead
//   3. the toggle: absent for a normal staff account, present for Junid / MC
//   4. KEEP #1  cards draw the full-resolution photoUrl (thumbnail = fallback)
//   5. KEEP #2  "Customer wants Marathon Club deals" defaults to ticked
//   6. KEEP #3  the Confirm order panel is a fixed size (no reflow)
//   7. KEEP #4  search matches brand names, preview or not
//   8. KEEP #5  no-stock pills: dim, struck through, no ⊘ cursor, no tooltip

import { describe, it, expect, vi, beforeAll } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";
import { readFileSync } from "node:fs";

vi.mock("../../firebase", () => ({
  app: {}, database: {}, functions: {}, functionsUS: {}, storage: {}, googleProvider: {},
  auth: { currentUser: null, onAuthStateChanged: () => () => {} },
}));
// Every database call is a stub: this test cannot read or write anything.
vi.mock("firebase/database", async (orig) => {
  const real = await orig();
  const stub = {};
  for (const k of Object.keys(real)) stub[k] = typeof real[k] === "function" ? vi.fn(() => ({})) : real[k];
  const off = () => () => {};
  return { ...stub, onValue: off, onChildAdded: off, onChildChanged: off, onChildRemoved: off,
           get: async () => ({ val: () => null, exists: () => false }) };
});
vi.mock("../../offline/MirroredImg.jsx", () => ({
  MirroredImg: ({ productId, src, ...rest }) => <img src={src} data-mirrored={productId} {...rest} />,
}));

// Node has no DOM; AssistantDesktop only adds key listeners.
beforeAll(() => {
  globalThis.window ??= { addEventListener() {}, removeEventListener() {}, location: { search: "", hash: "" } };
  globalThis.document ??= { addEventListener() {}, removeEventListener() {}, activeElement: null };
});

const { AssistantDesktop } = await import("../../App.jsx");
const { default: SneakerWall } = await import("./SneakerWall.jsx");
const APP = readFileSync(new URL("../../App.jsx", import.meta.url), "utf8");

const FULL = "https://firebasestorage.googleapis.com/v0/b/b/o/products%2FpKobe%2Fphoto.jpg?alt=media&token=t";
const KOBE = { id: "pKobe", name: "Air Force 1 Low QS Kobe Yellow", brand: "Nike", retailPrice: 750, sizes: ["6", "7", "8"], photoUrl: FULL };
const SAMBA = { id: "pSamba", name: "Samba OG", brand: "Adidas", retailPrice: 1900, sizes: ["8"], photoUrl: "https://x/samba.jpg" };
const PRODUCTS = [KOBE, SAMBA];
const SHOPS = [{ id: "pe" }, { id: "trophy" }];

function mount(over = {}) {
  const props = {
    products: PRODUCTS, searchResults: PRODUCTS, effectiveShop: "pe", availableShops: SHOPS, onSelectShop: () => {},
    shopRegistry: null, search: "", setSearch: () => {}, onLabelFind: null, cart: [],
    onQuickAdd: () => 1, onRemoveOne: () => {}, onAddDisplayPartner: () => {}, onViewPhoto: () => {},
    onSwitchView: () => {}, userEmail: "yasmin@marathon.internal", mode: "sneaker", setMode: () => {},
    customerName: "", setCustomerName: () => {}, customerPhone: "", setCustomerPhone: () => {},
    marketingOptIn: true, setMarketingOptIn: () => {}, submitting: false, onPlaceOrder: async () => true,
    customerIndex: [], onPickCustomer: () => {}, onAddClothing: () => {}, onPlaceRefill: () => {},
    onOpenTracking: () => {}, trackingPending: 0,
    hubQty: () => 5, servingHubLabel: "Hub 1",
    // Kobe size 7 has no stock at the serving hub.
    sneakerOut: (p, sz) => p.id === "pKobe" && sz === "7",
    sneakerOutWhy: () => ({ booked: 0, available: 0, hubLabel: "Hub 1" }),
    sneakerDisplayInfo: () => null,
    alternativesFor: () => null, deadForOrder: () => false,
    ...over,
  };
  let r;
  act(() => { r = TestRenderer.create(<AssistantDesktop {...props} />); });
  r.props = props;   // for a re-render with new props
  return r;
}
const text = (r) => JSON.stringify(r.toJSON());
const byTestId = (r, id) => r.root.findAll(n => n.props?.["data-testid"] === id && typeof n.type === "string");

describe("default route — the classic layout, no wall", () => {
  it("renders the sidebar, search + brand + Featured, the card grid and the Order panel", () => {
    const r = mount();
    const t = text(r);
    for (const s of ["Order for", "Flow", "Sneaker order", "Clothing order", "Switch view", "Place order", "Featured", "All brands"])
      expect(t).toContain(s);
    expect(r.root.findAll(n => n.props?.className === "ad-side").length).toBe(1);
    expect(r.root.findAll(n => n.props?.className === "ad-drawer").length).toBe(1);
    expect(r.root.findAll(n => n.props?.className === "ad-card").length).toBe(2);
    // Each card: brand badge, name, price and "N sizes".
    expect(t).toContain("Air Force 1 Low QS Kobe Yellow");
    expect(t).toContain('"3"," size","s"');   // "3 sizes", as React splits it
    expect(r.root.findAll(n => n.props?.className === "ad-root").length).toBe(1);
  });
  it("mounts no wall component at all", () => {
    const r = mount();
    expect(r.root.findAllByType(SneakerWall)).toHaveLength(0);
    expect(r.root.findAll(n => typeof n.props?.className === "string" && /\bsw-|ad-root--wall/.test(n.props.className))).toHaveLength(0);
  });
  it("clothing order is the classic layout too", () => {
    const r = mount({ mode: "clothing" });
    expect(r.root.findAllByType(SneakerWall)).toHaveLength(0);
    expect(r.root.findAll(n => n.props?.className === "ad-side").length).toBe(1);
  });
});

describe("preview on (?view=wall or mc.orderView) — the wall", () => {
  it("mounts the sneaker wall instead of the classic grid", () => {
    const r = mount({ wallPreview: true });
    expect(r.root.findAllByType(SneakerWall)).toHaveLength(1);
    expect(r.root.findAll(n => n.props?.className === "ad-side")).toHaveLength(0);
    expect(r.root.findAll(n => n.props?.className === "ad-root ad-root--wall")).toHaveLength(1);
  });
  it("clothing order stays classic even with the preview on (the wall is sneakers only)", () => {
    const r = mount({ wallPreview: true, mode: "clothing" });
    expect(r.root.findAllByType(SneakerWall)).toHaveLength(0);
  });
  it("AssistantView reads the switch once and hands it down", () => {
    expect(APP).toContain("const wallPreview = useMemo(() => isWallPreviewOn({ email: assistantUser?.email }), [assistantUser?.email]);");
    expect(APP).toContain("wallPreview={wallPreview}");
    expect(APP).toContain('const wallMode = wallPreview && mode === "sneaker";');
    // The classic layout asks alternatives for the eight it has always shown.
    expect(APP).toContain("limit: wallPreview ? ALT_PANEL_MAX : MAX_ALTERNATIVES_SHOWN,");
  });
});

describe("the Preview new design toggle", () => {
  it("is absent for a normal staff session", () => {
    for (const email of ["yasmin@marathon.internal", "amanda@marathon.internal", "junidmoh@gmail.com", ""]) {
      const r = mount({ userEmail: email });
      expect(byTestId(r, "preview-toggle")).toHaveLength(0);
      expect(text(r)).not.toContain("Preview new design");
    }
  });
  it("is present for Junid's owner account and for MC", () => {
    for (const email of ["gunidmoh@gmail.com", "mc@marathon.internal"]) {
      const r = mount({ userEmail: email });
      expect(byTestId(r, "preview-toggle")).toHaveLength(1);
      expect(text(r)).toContain("Preview new design");
    }
  });
  it("inside the wall the same accounts get the way back; nobody else sees it", () => {
    expect(mount({ wallPreview: true, userEmail: "gunidmoh@gmail.com" }).root.findByType(SneakerWall).props.onLeavePreview).toBeTypeOf("function");
    expect(mount({ wallPreview: true, userEmail: "yasmin@marathon.internal" }).root.findByType(SneakerWall).props.onLeavePreview).toBeNull();
  });
  it("a staff account that arrived by a ?view=wall link gets the way back too", () => {
    const prev = globalThis.window.location;
    globalThis.window.location = { search: "?view=wall", hash: "" };
    try {
      expect(mount({ wallPreview: true, userEmail: "yasmin@marathon.internal" }).root.findByType(SneakerWall).props.onLeavePreview).toBeTypeOf("function");
    } finally { globalThis.window.location = prev; }
  });
});

describe("KEEP #1 — cards draw the high-resolution photo", () => {
  it("the card <img> is the product's own photoUrl, not the mirrored thumbnail", () => {
    const r = mount();
    const card = r.root.findAll(n => n.props?.className === "ad-card")[0];
    const img = card.findAll(n => n.type === "img")[0];
    expect(img.props.src).toBe(FULL);
    expect(img.props["data-mirrored"]).toBeUndefined();   // not MirroredImg
    expect(img.props.loading).toBe("lazy");
    expect(img.props.style.objectFit).toBe("contain");      // the old card fit
  });
  it("falls back to the mirrored thumbnail when the original fails", () => {
    const r = mount();
    const card = () => r.root.findAll(n => n.props?.className === "ad-card")[0];
    act(() => { card().findAll(n => n.type === "img")[0].props.onError(); });
    const img = card().findAll(n => n.type === "img")[0];
    expect(img.props["data-mirrored"]).toBe("pKobe");
  });
});

describe("KEEP #2 — Marathon Club deals defaults to ticked", () => {
  it("AssistantView starts ticked and resets to ticked", () => {
    expect(APP).toContain("const [marketingOptIn, setMarketingOptIn]             = useState(true);");
    expect(APP).toMatch(/const closeCheckout = \(\) => \{[^}]*setMarketingOptIn\(true\); \};/);
    expect(APP).not.toContain("setMarketingOptIn(false)");
  });
  it("the Confirm order checkbox shows it", () => {
    const r = mount({ cart: [{ product: KOBE, size: "6" }] });
    act(() => { r.root.findAll(n => n.props?.className === "ad-place")[0].props.onClick(); });
    const box = r.root.findAll(n => n.type === "input" && n.props.type === "checkbox")[0];
    expect(box.props.checked).toBe(true);
    expect(text(r)).toContain("Customer wants Marathon Club deals");
  });
});

describe("the classic quick-view carries nothing from the wall", () => {
  it("no back link, no header actions, no dialog trap; the alternatives strip is the classic one", () => {
    const r = mount();
    act(() => { r.root.findAll(n => n.props?.className === "ad-card")[0].props.onClick(); });
    const sv = r.root.findAll(n => n.type === "div" && n.props.className === "ad-sv")[0];
    expect(sv.props.role).toBeUndefined();
    expect(sv.props["aria-modal"]).toBeUndefined();
    expect(sv.props.onKeyDown).toBeUndefined();
    for (const cls of ["ad-svacts", "ad-svback"])
      expect(r.root.findAll(n => n.props?.className === cls)).toHaveLength(0);
  });
  it("the wall's popup keeps its dialog semantics", () => {
    const r = mount({ wallPreview: true });
    act(() => { r.root.findByType(SneakerWall).props.onOpenDetails(KOBE); });
    const sv = r.root.findAll(n => n.type === "div" && n.props.className === "ad-sv")[0];
    expect(sv.props.role).toBe("dialog");
  });
});

describe("KEEP #3 — the Confirm order panel is a fixed size", () => {
  const open = (over) => {
    const r = mount({ cart: [{ product: KOBE, size: "6" }], ...over });
    act(() => { r.root.findAll(n => n.props?.className === "ad-place")[0].props.onClick(); });
    return r;
  };
  it("the summary box is a fixed height whatever the cart holds", () => {
    const one = byTestId(open(), "confirm-summary")[0].props.style;
    const many = byTestId(open({ cart: Array.from({ length: 9 }, (_, i) => ({ product: i % 2 ? KOBE : SAMBA, size: String(6 + i) })) }), "confirm-summary")[0].props.style;
    expect(one.height).toBe(172);
    expect(one.maxHeight).toBeUndefined();
    expect(many).toEqual(one);
  });
  it("the phone hint's line is reserved, typed or not", () => {
    const empty = byTestId(open(), "phone-hint")[0];
    const bad = byTestId(open({ customerPhone: "071" }), "phone-hint")[0];
    expect(empty.props.style).toEqual(bad.props.style);
    expect(empty.props.style.minHeight).toBe(15);
    expect(JSON.stringify(bad.children)).toContain("Enter a 10-digit number");
  });
  it("the panel does not clip, so a customer dropdown floats instead of adding a scrollbar", () => {
    expect(byTestId(open(), "confirm-order")[0].props.style.overflow).toBe("visible");
  });
  it("on a short screen the stage scrolls — the panel has no max-height to spill past", () => {
    const panel = byTestId(open(), "confirm-order")[0];
    expect(panel.props.style.maxHeight).toBe("none");
    expect(panel.parent.props.className).toBe("ad-stage");
    expect(panel.parent.props.style.overflow).toBe("auto");
  });
});

describe("KEEP #4 — search matches brand names", () => {
  it("AssistantView's one search narrows by brand whatever the layout", () => {
    expect(APP).toContain("const brandIndex = useMemo(() => buildBrandIndex(base), [base]);");
    // the brand step lives in the shared search (assistantTextSearch.js, also used by the Display Registration card)
    expect(readFileSync(new URL("./assistantTextSearch.js", import.meta.url), "utf8")).toContain("const bq = matchBrandQuery(brandIndex, q);");
    expect(APP).toContain("assistantTextSearch({ base, fuse, brandIndex, q })");
    // Not gated on the preview.
    const filterBody = APP.slice(APP.indexOf("const filtered = useMemo(() => {"), APP.indexOf("}, [deferredSearch, base, browse, fuse, brandIndex]);"));
    expect(filterBody).not.toContain("wallPreview");
  });
});

describe("KEEP #5 — no-stock size pills", () => {
  it("dim, struck through, no ⊘ cursor, no tooltip — and an in-stock pill is untouched", () => {
    const r = mount();
    const kobe = r.root.findAll(n => n.props?.className === "ad-card")[0];
    const sz = (label) => kobe.findAll(n => n.type === "button" && n.props.className === "ad-sz")
      .find(b => b.children.includes(label));
    const out = sz("7");
    expect(out.props.style.textDecoration).toBe("line-through");
    expect(out.props.style.color).toBe("rgba(240,242,247,.62)");
    expect(out.props.style.cursor).not.toBe("not-allowed");
    expect(out.props.title).toBeUndefined();
    const ok = sz("6");
    expect(ok.props.style).toBeUndefined();
  });
  it("a clothing no-stock pill (nothing to open) has a plain arrow, not ⊘", () => {
    const r = mount({ mode: "clothing", hubQty: (pid, sz) => (sz === "7" ? 0 : 5) });
    const kobe = r.root.findAll(n => n.props?.className === "ad-card")[0];
    const out = kobe.findAll(n => n.type === "button" && n.props.className === "ad-sz").find(b => b.children.includes("7"));
    expect(out.props.disabled).toBe(true);
    expect(out.props.style.cursor).toBe("default");
    expect(out.props.style.textDecoration).toBe("line-through");
    expect(out.props.title).toBeUndefined();
  });
});

// docs/ASSISTANT-NO-PRICE-SET.md — a price that lands while the quick view is open.
describe("a price change while the quick view is open", () => {
  it("the open quick view goes from 'No price set' to the new price without reopening", () => {
    const JERSEY = { id: "p6080", name: "Manchester city soccer jersey black", brand: "", sizes: ["M"], productType: "clothing" };
    const before = [JERSEY, SAMBA];
    const r = mount({ products: before, searchResults: before });
    act(() => { r.root.findAll(n => n.props?.className === "ad-card")[0].props.onClick(); });
    const svPrice = () => r.root.findAll(n => n.type === "div" && (n.props.className === "ad-svprice" || n.props.className === "ad-noprice"))
      .map(n => n.children.join(""));
    expect(svPrice()).toEqual(["No price set"]);
    const after = [{ ...JERSEY, retailPrice: 300, stockPrice: 250 }, SAMBA];
    act(() => { r.update(<AssistantDesktop {...r.props} products={after} searchResults={after} />); });
    expect(svPrice()).toEqual(["R300"]);
    // …and the card under it agrees.
    const card = r.root.findAll(n => n.props?.className === "ad-card")[0];
    expect(JSON.stringify(card.findAll(n => n.props?.className === "ad-price").map(n => n.children))).toContain("R300");
  });

  it("an order add from the still-open quick view hands on the CURRENT record, with its price", () => {
    const JERSEY = { id: "p6080", name: "Manchester city soccer jersey black", brand: "", sizes: ["M"], productType: "clothing" };
    const added = [];
    const before = [JERSEY];
    const r = mount({ products: before, searchResults: before, mode: "clothing",
      onQuickAdd: (p, size, qty) => { added.push({ p, size, qty }); return qty; } });
    act(() => { r.root.findAll(n => n.props?.className === "ad-card")[0].props.onClick(); });
    const after = [{ ...JERSEY, retailPrice: 300 }];
    act(() => { r.update(<AssistantDesktop {...r.props} products={after} searchResults={after} />); });
    // The size pill INSIDE the quick view (the card has its own quick-add pills).
    const sv = r.root.findAll(n => n.type === "div" && n.props.className === "ad-sv")[0];
    const sizeBtn = sv.findAll(n => n.type === "button" && "aria-pressed" in n.props)[0];
    expect(sizeBtn).toBeTruthy();
    act(() => { sizeBtn.props.onClick({ stopPropagation() {}, preventDefault() {}, currentTarget: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, getBoundingClientRect: () => ({}) }, target: {} }); });
    act(() => { r.root.findAll(n => n.props?.className === "ad-svadd")[0].props.onClick({ stopPropagation() {}, preventDefault() {}, currentTarget: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, getBoundingClientRect: () => ({}) }, target: {} }); });
    expect(added).toHaveLength(1);
    expect(added[0].p.retailPrice).toBe(300);
  });
});
