// ─── DISPLAY REGISTRATION — THROUGH THE REAL COMPONENT ───────────────────────
//
// The smoke test that was missing when a dangling `searchRef` shipped a
// ReferenceError to production (CodeRabbit, PR #460): the whole route died on
// first render and no unit test noticed, because nothing MOUNTED the view.
//
// The screen is now one lane, not four tabs (owner, 2026-09-08), so this drives
// what it actually is: pick a wall, type a name, act on what comes back.
import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

let ROWS = {};
let CELLS1 = {};
let CELLS2 = {};
let PERMS = { permRecord: { stockRole: "admin" }, isSuperAdmin: false, hasPermission: () => true };
const registerDisplayRow = vi.fn(async () => ({ ok: true }));
const closeDisplayRow = vi.fn(async () => ({ ok: true, stockMoved: false }));
const raiseDisplayRequest = vi.fn(async () => ({ ok: true, orderId: "042" }));

vi.mock("../PermissionsContext", () => ({ usePermissions: () => PERMS }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1" } }, functions: {} }));
vi.mock("firebase/database", () => ({
  ref: () => ({}), get: async () => ({ val: () => null }), update: async () => {},
  runTransaction: async () => ({ committed: true, snapshot: { val: () => null } }),
  onValue: () => () => {}, child: () => ({}),
}));
vi.mock("./displayRowStore", () => ({
  registerDisplayRow: (...a) => registerDisplayRow(...a),
  closeDisplayRow: (...a) => closeDisplayRow(...a),
}));
const printFn = vi.fn(async () => ({ ok: true }));
const startLabelPrint = vi.fn(() => printFn);
vi.mock("./productLabel", () => ({ startLabelPrint: (...a) => startLabelPrint(...a) }));
vi.mock("./displayRequestStore", () => ({ raiseDivisionDisplayRequest: (...a) => raiseDisplayRequest(...a) }));
vi.mock("./useStock", () => ({
  useDisplayRowsState: () => ({ value: ROWS, settled: true, error: false }),
  useStockCellsState: (hub) => ({ cells: hub === "hub1" ? CELLS1 : CELLS2, settled: true, error: false }),
  // /network: no node, so the registry is its seed — the two live walls
  // (Marathon PE, Trophy) and their two gated hubs (Hub 1, Hub 2).
  usePathState: () => ({ value: null, settled: true, error: false }),
}));

const { default: View } = await import("./DisplayRegistrationView.jsx");
import CATALOGUE from "../assistant/__fixtures__/displaySearchCatalogue.json";
import { searchLikeAssistant } from "../assistant/assistantSearch";
const { _resetOutboxForTests } = await import("./displayOutbox.js");

const PRODUCTS = [
  { id: "p1", name: "Nike Dunk Low Panda", brand: "Nike", category: "Footwear", productType: "sneaker", sizes: ["6", "7", "8"] },
  { id: "p2", name: "Air Max 95", brand: "Nike", category: "Footwear", productType: "sneaker", sizes: ["7", "8"] },
  { id: "p3", name: "Retired Line", brand: "Nike", category: "Footwear", productType: "sneaker", sizes: ["8"], deactivated: true },
];
const row = (o = {}) => ({
  rowId: "r1", store: "marathon-pe", productId: "p1", productName: "Nike Dunk Low Panda",
  size: "6", sizeKey: "6", bookedHub: "hub1", status: "open",
  openedAt: "2026-09-01T00:00:00.000Z", openedVia: "send", events: {}, ...o,
});

const render = (props = {}) => {
  let t;
  act(() => { t = TestRenderer.create(<View products={PRODUCTS} onExit={() => {}} {...props} />); });
  openBars(t);
  return t;
};
// The store picker, Requested and duplicates are collapsed bars (8 Dec 2026):
// open every closed one so the assertions read what an operator sees after a tap.
function openBars(t) {
  for (let i = 0; i < 5; i++) {
    const closed = t.root.findAll((n) => n.type === "button" && n.props["aria-expanded"] === false);
    if (!closed.length) return;
    act(() => { closed[0].props.onClick(); });
  }
}
const text = (t) => {
  openBars(t);
  const out = [];
  const walk = (n) => {
    if (n == null || n === false) return;
    if (typeof n === "string" || typeof n === "number") { out.push(String(n)); return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.children) n.children.forEach(walk);
  };
  walk(t.toJSON());
  return out.join(" ");
};
const instText = (i) => {
  const out = [];
  const walk = (n) => {
    if (n == null || n === false) return;
    if (typeof n === "string" || typeof n === "number") { out.push(String(n)); return; }
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.children) n.children.forEach(walk);
    else if (n.props && n.props.children) walk(n.props.children);
  };
  walk(i.props ? i.props.children : i);
  return out.join(" ");
};
const btn = (t, label) => { openBars(t); return t.root.findAll((n) => n.type === "button").find((b) => instText(b).includes(label)); };

beforeEach(() => {
  _resetOutboxForTests();
  ROWS = {}; CELLS1 = { p1: { 6: { qty: 2 } } }; CELLS2 = {};
  PERMS = { permRecord: { stockRole: "admin" }, isSuperAdmin: false, hasPermission: () => true };
  registerDisplayRow.mockClear(); closeDisplayRow.mockClear(); raiseDisplayRequest.mockClear();
});

describe("the screen is one lane, and it mounts", () => {
  it("renders the two divisions and a single search box — no hubs, no brands, no scan", () => {
    const t = render();
    const s = text(t);
    // S78: the picker offers divisions, never a shop.
    expect(s).toMatch(/Marathon/);
    expect(s).toMatch(/Concrete/);
    expect(s).not.toMatch(/Trophy/);
    expect(s).not.toMatch(/Marathon PE/);
    // the four tabs are gone
    expect(s).not.toMatch(/Hub 1/);
    expect(s).not.toMatch(/Hub 2/);
    expect(s).not.toMatch(/Duplicate Displays/);
    expect(t.root.findAll((n) => n.type === "input")).toHaveLength(1);
  });

  it("lists a shoe the warehouse holds with no display record here", () => {
    expect(text(render())).toMatch(/Nike Dunk Low Panda/);
  });

  it("a DEACTIVATED line is never offered a display, even holding stock", () => {
    CELLS1 = { p3: { 8: { qty: 5 } } };
    expect(text(render())).not.toMatch(/Retired Line/);
  });

  it("stock at EITHER hub counts — there is no hub to pick any more", () => {
    CELLS1 = {}; CELLS2 = { p2: { 7: { qty: 3 } } };
    expect(text(render())).toMatch(/Air Max 95/);
  });
});

describe("the two answers the walk needs", () => {
  it("ON THE WALL opens a picker with NOTHING chosen, then registers", () => {
    const t = render();
    act(() => { btn(t, "On the wall").props.onClick(); });
    expect(text(t)).toMatch(/Which size is on the wall\?/);
    expect(text(t)).toMatch(/Nothing is chosen for you/);
    // The confirm reads "Pick a size" and is DEAD until a size is tapped — the
    // absolute rule, visible in the button itself.
    expect(btn(t, "Pick a size").props.disabled).toBe(true);
    act(() => { btn(t, "6").props.onClick(); });
    act(() => { btn(t, "Register — size").props.onClick(); });
    expect(registerDisplayRow).toHaveBeenCalledTimes(1);
    expect(registerDisplayRow.mock.calls[0][0].size).toBe("6");
  });

  it("...and books the row at the hub that actually HOLDS that size", () => {
    CELLS1 = {}; CELLS2 = { p1: { 7: { qty: 1 } } };      // only hub2 has it
    const t = render();
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { btn(t, "7").props.onClick(); });
    act(() => { btn(t, "Register — size").props.onClick(); });
    expect(registerDisplayRow.mock.calls[0][0].bookedHub).toBe("hub2");
  });

  it("NOT ON THE WALL raises a request and never a size", () => {
    const t = render();
    act(() => { btn(t, "Not on the wall").props.onClick(); });
    expect(raiseDisplayRequest).toHaveBeenCalledTimes(1);
    expect(raiseDisplayRequest.mock.calls[0][0].division.label).toBe("Marathon");   // S78: the request is for the division, no shop
  });

  it("NOT ON THE WALL hands the store's hub stock over, so the SOURCE hub is chosen by stock", () => {
    const t = render();
    act(() => { btn(t, "Not on the wall").props.onClick(); });
    const arg = raiseDisplayRequest.mock.calls[0][0];
    expect(arg.hubData.hub1.ready).toBe(true);
    expect(arg.hubData.hub1.cells).toBe(CELLS1);
    expect(arg.product.id).toBe("p1");
  });

  it("after the tap the row leaves the to-do list and reads 'Display requested'", async () => {
    raiseDisplayRequest.mockImplementationOnce(async () => ({
      ok: true, orderId: "042", hub: "hub1", order: { createdAt: "2026-09-24T09:42:00.000Z" } }));
    const t = render();
    await act(async () => { btn(t, "Not on the wall").props.onClick(); });
    const s = text(t);
    expect(s).toMatch(/Display requested · 24 Sep 11:42 · Hub 1/);
    expect(btn(t, "Not on the wall")).toBeUndefined();         // out of the to-do list
  });

  it("an open request already in /orders keeps the shoe out of the to-do list", () => {
    const orders = [{ id: "017", productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true,
      status: "collected", displayRefillScheduledAt: "2026-09-24T09:00:00.000Z", displayRefillHub: "hub1",
      displayRefillStatus: null, createdAt: "2026-09-24T08:50:00.000Z" }];
    const t = render({ orders });
    expect(btn(t, "Not on the wall")).toBeUndefined();
    expect(text(t)).toMatch(/Display requested/);
  });

  it("a sent request shows its size and time", () => {
    const orders = [{ id: "017", productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true,
      status: "display_request", displayRefillScheduledAt: "2026-09-24T09:00:00.000Z", displayRefillHub: "hub2",
      displayRefillStatus: "refilled", displayRefillSize: "8", displayRefilledAt: new Date().toISOString(),
      createdAt: "2026-09-24T08:50:00.000Z" }];
    expect(text(render({ orders }))).toMatch(/Sent · size 8 · \d{1,2} [A-Z][a-z]{2} \d\d:\d\d · Hub 2 — on the wall/);
  });


  // ── S129-DISPLAYREQUESTED: a shoe with an open request can still be registered ──────────────────
  const open853 = () => [{ id: "853", productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true,
    status: "display_request", displayRefillScheduledAt: "2026-12-19T11:50:00.000Z", displayRefillHub: "hub2",
    displayRefillStatus: null, createdAt: "2026-12-19T11:48:41.733Z" }];

  it("S129: a requested shoe offers On the wall, asks the size, registers it and closes its open request", async () => {
    const t = render({ orders: open853() });
    expect(btn(t, "Not on the wall")).toBeUndefined();               // it is under Requested, not the to-do list
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { btn(t, "7").props.onClick(); });
    await act(async () => { btn(t, "Register — size").props.onClick(); });
    expect(registerDisplayRow).toHaveBeenCalledTimes(1);
    const a = registerDisplayRow.mock.calls[0][0];
    expect(a.productId).toBe("p1");
    expect(a.size).toBe("7");
    expect(a.requests).toEqual([{ id: "853", createdAt: "2026-12-19T11:48:41.733Z", destShop: "marathon-pe" }]);
    expect(raiseDisplayRequest).not.toHaveBeenCalled();              // registering raises nothing
  });

  it("S129: every request line carries the DATE as well as the time", () => {
    expect(text(render({ orders: open853() }))).toMatch(/Display requested · 19 Dec 13:48 · Hub 2/);
  });

  it("S129: searching for a requested shoe finds it, and never says 'Nothing matches that here'", () => {
    const t = render({ orders: open853() });
    act(() => { t.root.findAll((n) => n.type === "input")[0].props.onChange({ target: { value: "dunk low" } }); });
    return new Promise((r) => setTimeout(r, 250)).then(() => {
      const s = text(t);
      expect(s).toMatch(/Nike Dunk Low Panda/);
      expect(s).toMatch(/Display requested/);
      expect(s).not.toMatch(/Nothing matches that here/);
      expect(btn(t, "On the wall")).toBeTruthy();
    });
  });


  // ── S129 follow-up: search reaches zero-stock sneakers; photos do not remount ──────────────────
  const typeQ = async (t, v) => {
    act(() => { t.root.findAll((n) => n.type === "input")[0].props.onChange({ target: { value: v } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 250)); });
  };
  const withZero = [...PRODUCTS,
    { id: "p9", name: "Adidas Sambarose White Black Pink", brand: "Adidas", category: "Footwear", productType: "sneaker", sizes: ["3", "4", "5"],
      hubs: ["hub3", "hub2"], barcode: "00000615", barcodes: { _: "00017400" } },
    { id: "p10", name: "Adidas Sambarose Concrete Only", brand: "Adidas", category: "Footwear", productType: "sneaker", sizes: ["5"], hubs: ["hub3"] }];

  it("S129b: a sneaker with ZERO hub stock is found by name and registers with no hub and no request", async () => {
    CELLS1 = {}; CELLS2 = {};
    const t = render({ products: withZero });
    await typeQ(t, "sambarose");
    const s = text(t);
    expect(s).toMatch(/Adidas Sambarose White Black Pink/);
    expect(s).toMatch(/none in the warehouse · no display record here/);
    expect(s).not.toMatch(/Concrete Only/);                          // another side's stock is not this wall's
    expect(btn(t, "Not on the wall").props.disabled).toBe(true);     // nothing to send: no request can be raised
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { btn(t, "4").props.onClick(); });
    await act(async () => { btn(t, "Register — size").props.onClick(); });
    const a = registerDisplayRow.mock.calls[0][0];
    expect(a.productId).toBe("p9"); expect(a.size).toBe("4"); expect(a.bookedHub).toBe(null);
    expect(raiseDisplayRequest).not.toHaveBeenCalled();
  });

  it("S129b: the label barcode 00017400 lands on that shoe", async () => {
    CELLS1 = {}; CELLS2 = {};
    const t = render({ products: withZero });
    await typeQ(t, "00017400");
    expect(text(t)).toMatch(/Adidas Sambarose White Black Pink/);
  });

  it("S129b: nothing typed -> the zero-stock shoe is NOT listed (the missing list is unchanged)", () => {
    CELLS1 = {}; CELLS2 = {};
    expect(text(render({ products: withZero }))).not.toMatch(/Sambarose/);
  });

  it("S129b: a re-render of the screen does not re-mount the photos", async () => {
    CELLS1 = { p1: { 6: { qty: 2 } } }; CELLS2 = {};
    const prods = PRODUCTS.map((p) => (p.id === "p1" ? { ...p, photoUrl: "https://example.test/p1.jpg" } : p));
    const t = render({ products: prods });
    const img1 = t.root.findAll((n) => n.type === "img")[0];
    expect(img1).toBeTruthy();
    act(() => { t.update(<View products={prods} onExit={() => {}} orders={[{ id: "900", productId: "p2", status: "ready" }]} />); });
    act(() => { t.update(<View products={prods.map((p) => ({ ...p }))} onExit={() => {}} orders={[]} />); });
    const img2 = t.root.findAll((n) => n.type === "img")[0];
    expect(img2).toBe(img1);                                         // same instance: not unmounted and rebuilt
  });


  // ── S129c: the card's search IS the assistant's: same top results on real searches ──────────────
  const cardNames = (t) => t.root.findAll((n) => n.props && n.props.style && n.props.style.fontSize === 15 && n.props.style.fontWeight === 600 && typeof n.children[0] === "string").map((n) => n.children[0]);
  const SEARCHES = ["adidas sambarose", "sambarose", "sambrose", "samba rose pink", "white black pink samba", "00017400", "00000615", "campus drak green",
    "campus dark gren cream", "green campus", "CAMPUS  GRAY", "off-white samba", "offwhite", "blazr platform", "hello kity", "stussy", "kith", "gazelle indoor",
    "dunk low grey", "adidas samba pink white"];
  it("S129c: 20 real searches give the card the same results, in the same order, as the assistant's search", async () => {
    CELLS1 = {}; CELLS2 = {};
    const prods = CATALOGUE.map((p) => ({ ...p, hubs: ["hub1", "hub2"], deactivated: undefined }));   // the whole catalogue is this wall's, no stock
    const rows = [];
    for (const q of SEARCHES) {
      const want = searchLikeAssistant(prods.filter((p) => p.categoryKey === "sneakers" || p.category === "Footwear"), q).map((p) => p.name);
      const t = render({ products: prods });
      await typeQ(t, q);
      const got = cardNames(t).filter((n) => want.includes(n));
      rows.push(`${q.padEnd(26)} | assistant top: ${String(want[0]).padEnd(38)} | card top: ${String(got[0]).padEnd(38)} | ${want.length} / ${got.length}`);
      expect(got.slice(0, 30), q).toEqual(want.slice(0, 30));
      t.unmount();
    }
    console.log("\n" + rows.join("\n"));
  }, 30000);


  // ── S129d: the card's pool is the assistant's pool; "shoe" is the assistant's rule ──────────────
  it("S129d: Nike Air force nocta (zero stock everywhere, tagged hub1+hub3) is found by its exact name and registers", async () => {
    CELLS1 = {}; CELLS2 = {};
    const prods = [...PRODUCTS, { id: "pn", name: "Nike Air force nocta", brand: "Nike", category: "Footwear", categoryKey: "sneakers", productType: "sneaker",
      hubs: ["hub1", "hub3"], sizes: ["3", "4", "5"], barcode: "00014882", barcodes: { _: "00029948" } }];
    const t = render({ products: prods });
    await typeQ(t, "Nike Air force nocta");
    expect(text(t)).toMatch(/Nike Air force nocta/);
    expect(text(t)).not.toMatch(/Nothing matches that here/);
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { btn(t, "5").props.onClick(); });
    await act(async () => { btn(t, "Register — size").props.onClick(); });
    expect(registerDisplayRow.mock.calls.at(-1)[0].productId).toBe("pn");
  });
  it("S129d: a sneaker the assistant sells with an odd or missing category key is reachable; clothing, perfume and the other side's are not", async () => {
    CELLS1 = {}; CELLS2 = {};
    const base = { brand: "Zed", sizes: ["5"] };
    const prods = [
      { ...base, id: "d1", name: "Zed Designer Loafer Gold", category: "Designer", categoryKey: "designer-shoes", productType: "sneaker" },
      { ...base, id: "d2", name: "Zed Plain Trainer Gold", productType: "sneaker" },
      { ...base, id: "d3", name: "Zed Gold Tracksuit", category: "Clothing", categoryKey: "tracksuits", productType: "clothing" },
      { ...base, id: "d4", name: "Zed Gold Perfume", category: "Perfume", categoryKey: "perfumes" },
      { ...base, id: "d6", name: "Zed Gold Jacket Mistyped", category: "Clothing", categoryKey: "jackets", productType: "sneaker" },
      { ...base, id: "d5", name: "Zed Gold Pine Only", category: "Footwear", categoryKey: "sneakers", productType: "sneaker", hubs: ["hub3"] },
    ];
    const t = render({ products: prods });
    await typeQ(t, "zed gold");
    const s = text(t);
    expect(s).toMatch(/Designer Loafer Gold/); expect(s).toMatch(/Plain Trainer Gold/);
    expect(s).not.toMatch(/Tracksuit/); expect(s).not.toMatch(/Mistyped/); expect(s).not.toMatch(/Perfume/); expect(s).not.toMatch(/Pine Only/);
  });

  it("two open requests for one wall are BOTH named, not hidden by the newer", () => {
    const base = { productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true, displayRefillHub: "hub1",
      displayRefillStatus: null, displayRefillScheduledAt: "2026-09-24T09:00:00.000Z" };
    const orders = [{ ...base, id: "017", status: "collected", createdAt: "2026-09-24T08:50:00.000Z" },
                    { ...base, id: "042", status: "display_request", createdAt: "2026-09-24T08:51:00.000Z" }];
    expect(text(render({ orders }))).toMatch(/2 open requests for this wall \(#017, #042\)/);
  });

  it("a tapped request that the stream then shows as Stock Depleted returns to the to-do list", async () => {
    raiseDisplayRequest.mockImplementationOnce(async () => ({
      ok: true, orderId: "042", hub: "hub1", order: { createdAt: "2026-09-24T09:42:00.000Z" } }));
    const t = render();
    await act(async () => { btn(t, "Not on the wall").props.onClick(); });
    expect(btn(t, "Not on the wall")).toBeUndefined();
    const orders = [{ id: "042", productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true, status: "display_request",
      displayRefillScheduledAt: "2026-09-24T09:42:00.000Z", displayRefillHub: "hub1", displayRefillStatus: "stockDepleted",
      displayRefillStockDepletedAt: new Date().toISOString(), createdAt: "2026-09-24T09:42:00.000Z" }];
    act(() => { t.update(<View products={PRODUCTS} onExit={() => {}} orders={orders} />); });
    expect(btn(t, "Not on the wall")).toBeTruthy();
  });

  it("with no stock anywhere the row says so — until stock comes back", async () => {
    // Both of Hub 1's pairs are promised to ready customer orders, so no hub
    // can give one out, though the shelf still books 2.
    const ready = (id) => ({ id, productId: "p1", destShop: "marathon-pe", hub: "hub1", status: "ready", size: "6",
      readyAt: new Date().toISOString(), createdAt: new Date().toISOString() });
    const orders = [ready("050"), ready("051")];
    raiseDisplayRequest.mockImplementationOnce(async () => ({ ok: false, noStock: true, message: "None in any warehouse" }));
    const t = render({ orders });
    await act(async () => { btn(t, "Not on the wall").props.onClick(); });
    expect(text(t)).toMatch(/none in any warehouse — nothing to send/);
    expect(btn(t, "Not on the wall").props.disabled).toBe(true);
    // A promise is collected — a pair is free again, and the row comes back.
    act(() => { t.update(<View products={PRODUCTS} onExit={() => {}} orders={[ready("050")]} />); });
    expect(text(t)).not.toMatch(/none in any warehouse — nothing to send/);
    expect(text(t)).toMatch(/in the warehouse · no display record here/);
    expect(btn(t, "Not on the wall").props.disabled).toBe(false);
  });

  it("a fresh tap is not replaced by an OLDER resolved request for the same shoe", async () => {
    const old = [{ id: "017", productId: "p1", destShop: "marathon-pe", requestDisplayPartner: true, status: "display_request",
      displayRefillScheduledAt: "2026-09-24T07:00:00.000Z", displayRefillHub: "hub1", displayRefillStatus: "stockDepleted",
      displayRefillStockDepletedAt: new Date().toISOString(), createdAt: "2026-09-24T07:00:00.000Z" }];
    raiseDisplayRequest.mockImplementationOnce(async () => ({
      ok: true, orderId: "042", hub: "hub1", order: { createdAt: "2026-09-24T09:42:00.000Z" } }));
    const t = render({ orders: old });
    await act(async () => { btn(t, "Not on the wall").props.onClick(); });
    expect(btn(t, "Not on the wall")).toBeUndefined();         // still requested
    expect(text(t)).toMatch(/Display requested · 24 Sep 11:42/);
    expect(text(t)).not.toMatch(/Stock depleted/);             // one row per shoe
  });

  it("a store-scoped device cannot request for the OTHER division", () => {
    CELLS2 = { p1: { 6: { qty: 2 } } };   // Hub 3 holds it
    const t = render({ ordersScope: "trophy" });
    act(() => { btn(t, "Concrete").props.onClick(); });
    expect(btn(t, "Not on the wall").props.disabled).toBe(true);
  });
});

describe("more than one record for one shoe (the 2026-09-24 census found one)", () => {
  it("is listed WITHOUT a search, with one close per record", () => {
    ROWS = { "marathon-pe": { p1: { r1: row({ size: "9", sizeKey: "9" }),
                                    r2: row({ rowId: "r2", size: "9", sizeKey: "9", openedAt: "2026-09-02T00:00:00.000Z" }) } } };
    const t = render();
    expect(text(t)).toMatch(/1 shoe with duplicate records/);
    const closes = t.root.findAll((n) => n.type === "button").filter((b) => instText(b).includes("Not there"));
    expect(closes).toHaveLength(2);
  });

  it("shows nothing at all when every shoe has at most one record", () => {
    ROWS = { "marathon-pe": { p1: { r1: row() } } };
    expect(text(render())).not.toMatch(/duplicate records/);
  });
});

describe("a shoe already on the record", () => {
  it("shows its size and offers a correction and a close", async () => {
    ROWS = { "marathon-pe": { p1: { r1: row() } } };
    const t = render({});
    act(() => { t.root.findAll((n) => n.type === "input")[0].props.onChange({ target: { value: "Dunk" } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 170)); });   // the 150 ms search wait
    const s = text(t);
    expect(s).toMatch(/Size\s+6/);
    expect(btn(t, "Different size")).toBeTruthy();
    expect(btn(t, "Not on the wall any more")).toBeTruthy();
  });

  it("MORE THAN ONE record lists each size with its own close — the duplicate tab's job, here", async () => {
    ROWS = { "marathon-pe": { p1: { r1: row(), r2: row({ rowId: "r2", size: "7", sizeKey: "7" }) } } };
    const t = render({});
    act(() => { t.root.findAll((n) => n.type === "input")[0].props.onChange({ target: { value: "Dunk" } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 170)); });   // the 150 ms search wait
    expect(text(t)).toMatch(/more than one record/);
    expect(btn(t, "Not there")).toBeTruthy();
    const closers = t.root.findAll((n) => n.type === "button").filter((b) => instText(b).includes("Not there"));
    expect(closers).toHaveLength(2);
    await act(async () => { closers[1].props.onClick(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(closeDisplayRow).toHaveBeenCalledTimes(1);
    expect(closeDisplayRow.mock.calls[0][0].row.rowId).toBe("r2");
    expect(closeDisplayRow.mock.calls[0][0].reason).toBe("returned");
  });
});

describe("the design constraints the owner set", () => {
  const src = () => {
    // eslint-disable-next-line
    const { readFileSync } = require("fs");
    return readFileSync(new URL("./DisplayRegistrationView.jsx", import.meta.url), "utf8");
  };

  it("uses NO orange anywhere", () => {
    const s = src().replace(/\/\/.*$/gm, "");
    expect(s).not.toMatch(/#FBBF24/i);
    expect(s).not.toMatch(/\bAMBER\b/);
    expect(s).not.toMatch(/orange/i);
  });

  it("imports no scanner and no brand filter", () => {
    const s = src();
    expect(s).not.toMatch(/AssistantLabelFinder|TongueLabelReader|barcodeListener/);
    expect(s).not.toMatch(/brandsOf/);
  });
});

describe("print label in the display check (8 Dec 2026)", () => {
  const sizeBtn = (t, label) => t.root.findAll((n) => n.type === "button").find((b) => instText(b).trim() === label);
  beforeEach(() => { printFn.mockClear(); startLabelPrint.mockClear(); printFn.mockImplementation(async () => ({ ok: true })); });

  it("Print label confirms the size, then prints — nothing is recorded", async () => {
    const t = render();
    act(() => { btn(t, "Print label").props.onClick(); });
    act(() => { sizeBtn(t, "6").props.onClick(); });
    await act(async () => { btn(t, "Print label — size 6").props.onClick(); });
    expect(startLabelPrint).toHaveBeenCalledTimes(1);
    expect(printFn).toHaveBeenCalledTimes(1);
    expect(registerDisplayRow).not.toHaveBeenCalled();
    expect(text(t)).toMatch(/Label printed/);
  });

  it("Confirm + print label records the size, then prints; a failed print does not undo it", async () => {
    printFn.mockImplementation(async () => { throw new Error("no printer"); });
    const t = render();
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { sizeBtn(t, "6").props.onClick(); });
    await act(async () => { btn(t, "Confirm + print label").props.onClick(); });
    expect(registerDisplayRow).toHaveBeenCalledTimes(1);
    expect(printFn).toHaveBeenCalledTimes(1);
    const s = text(t);
    expect(s).toMatch(/is on Marathon's record/);
    expect(s).toMatch(/Label did not print: no printer/);
  });

  it("a refused write comes back onto the list with a toast", async () => {
    registerDisplayRow.mockImplementationOnce(async () => ({ ok: false, message: "refused by the ledger" }));
    const t = render();
    act(() => { btn(t, "On the wall").props.onClick(); });
    act(() => { sizeBtn(t, "6").props.onClick(); });
    await act(async () => { btn(t, "Register — size 6").props.onClick(); });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(text(t)).toMatch(/not saved — refused by the ledger/);
    expect(btn(t, "On the wall")).toBeTruthy();       // undone: the shoe is back
  });
});

// S46 (Junid, 9 Dec 2026): the Print Labels screen opens from inside Display
// Registration, the home card having gone.
describe("Print Labels inside Display Registration", () => {
  it("the Labels button is in the header", () => {
    const t = render();
    expect(t.root.findAll((n) => n.type === "button").some((b) => instText(b) === "Labels")).toBe(true);
  });
});

describe("S68: a shoe with an open new-stock request is off the list", () => {
  const request = { id: "005", productId: "p1", requestDisplayPartner: true, destShop: null, displayDivision: 2,
    status: "display_request", createdAt: "2026-12-11T05:54:00.000Z", displayRefillScheduledAt: "2026-12-11T05:54:00.000Z", displayRefillStatus: null };
  const offered = (t) => t.root.findAll((n) => n.type === "button").some((b) => instText(b).includes("Not on the wall"));

  it("no walk buttons while it is open — it is under Requested", () => {
    const t = render({ orders: [request] });
    expect(offered(t)).toBe(false);
    expect(text(t)).toMatch(/Requested for Marathon · 1/);
  });

  it("back on the list once closed", () => {
    expect(offered(render({ orders: [{ ...request, displayRefillStatus: "stockDepleted" }] }))).toBe(true);
  });
});
