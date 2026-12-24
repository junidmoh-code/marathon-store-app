import { describe, it, expect } from "vitest";
import { displayDivisions, mergeMissing, mergeRegistered, mergeRequests, registerShopFor, sameShopDuplicates, divisionHubs } from "./displayDivisions";
import { unregisteredAcrossHubs, registeredDisplays, otherOpenDisplayRequests } from "./displayRowCore";
import { wallRequestsFor } from "./displayRequestCore";
import { displayStores } from "./hubCleanupCore";

const SHOES = new Map([["p1", { id: "p1", name: "Shoe One" }], ["p2", { id: "p2", name: "Shoe Two" }]]);
const row = (store, pid, size = "8", id = `r-${store}-${pid}`) => ({ status: "open", sizeKey: size, size, store, productId: pid, productName: SHOES.get(pid).name, bookedHub: null, [`_id`]: id });
const rowsOf = (list) => { const r = {}; for (const x of list) { ((r[x.store] ||= {})[x.productId] ||= {})[x._id] = { ...x }; } return r; };
const cells = { p1: { 8: { qty: 2 } }, p2: { 9: { qty: 1 } } };
const missingFor = (division, rows, hubs) => mergeMissing(division.shops.map((sh) => unregisteredAcrossHubs({
  cellsByHub: Object.fromEntries(hubs.map((h) => [h, cells])), rows, store: sh, productsById: SHOES, hubs })));

const D = displayDivisions(null, displayStores(null));
const MARATHON = D.find((d) => d.label === "Marathon");
const CONCRETE = D.find((d) => d.label === "Concrete");

describe("display registration by division", () => {
  it("offers only Marathon and Concrete, with the right shops", () => {
    expect(D.map((d) => d.label)).toEqual(["Marathon", "Concrete"]);
    expect([...MARATHON.shops].sort()).toEqual(["marathon-pe", "trophy"]);
    expect([...CONCRETE.shops].sort()).toEqual(["concrete", "marathon-pine"]);
    expect(divisionHubs(null, MARATHON, ["hub1", "hub2", "hub3"])).toEqual(["hub1", "hub2"]);
    expect(divisionHubs(null, CONCRETE, ["hub1", "hub2", "hub3"])).toEqual(["hub3"]);
  });
  for (const [name, div, hubs, a, b] of [["Marathon", () => MARATHON, ["hub1", "hub2"], "marathon-pe", "trophy"], ["Concrete", () => CONCRETE, ["hub3"], "concrete", "marathon-pine"]]) {
    describe(name, () => {
      it("a shoe registered at only one shop is NOT on the missing list", () => {
        const missing = missingFor(div(), rowsOf([row(b, "p1")]), hubs).map((c) => c.productId);
        expect(missing).toEqual(["p2"]);
      });
      it("a shoe registered at neither shop appears once", () => {
        const missing = missingFor(div(), rowsOf([]), hubs).map((c) => c.productId);
        expect(missing.sort()).toEqual(["p1", "p2"]);
      });
      it("a shoe registered at both shops shows once with both sizes, nothing deleted", () => {
        const rows = rowsOf([row(a, "p1", "8"), row(b, "p1", "9")]);
        const groups = mergeRegistered(div().shops.map((sh) => registeredDisplays({ rows, store: sh, productsById: SHOES, q: "shoe" })), div().shops);
        expect(groups).toHaveLength(1);
        expect(groups[0].rows.map((r) => `${r.store}:${r.size}`).sort()).toEqual([`${a}:8`, `${b}:9`].sort());
        expect(sameShopDuplicates(rows, div().shops)).toEqual([]);
      });
      it("an open request at one shop is listed once for the division and blocks a second", () => {
        const order = { id: "77", productId: "p1", requestDisplayPartner: true, status: "display_request", destShop: b, createdAt: "2026-12-15T08:00:00Z", displayRefillScheduledAt: "2026-12-15T08:15:00Z" };
        const lists = div().shops.map((sh) => wallRequestsFor([order], sh, Date.parse("2026-12-15T09:00:00Z"), {}));
        const merged = mergeRequests(lists);
        expect(merged.filter((r) => r.productId === "p1")).toHaveLength(1);
        expect(otherOpenDisplayRequests([order], { division: div().n, productId: "p1" })).toHaveLength(1);
      });
      it("an open division request (no shop) blocks too", () => {
        const order = { id: "88", productId: "p2", requestDisplayPartner: true, status: "display_request", destShop: null, displayDivision: div().n, displayRefillScheduledAt: "2026-12-15T08:15:00Z" };
        expect(otherOpenDisplayRequests([order], { division: div().n, productId: "p2" })).toHaveLength(1);
        expect(mergeRequests(div().shops.map((sh) => wallRequestsFor([order], sh, Date.parse("2026-12-15T09:00:00Z"), {})))).toHaveLength(1);
      });
      it("a new registration keeps a shop: the one with history, else the first", () => {
        expect(registerShopFor(div(), {}, "p1")).toBe(div().shops[0]);
        expect(registerShopFor(div(), { [b]: { p1: { r: {} } } }, "p1")).toBe(b);
        expect(registerShopFor(div(), {}, "p1", { store: b })).toBe(b);
      });
    });
  }
  it("nothing crosses between the divisions", () => {
    const rows = rowsOf([row("trophy", "p1")]);
    expect(missingFor(CONCRETE, rows, ["hub3"]).map((c) => c.productId).sort()).toEqual(["p1", "p2"]);
    const cOrder = { id: "5", productId: "p1", requestDisplayPartner: true, status: "display_request", destShop: "concrete", displayRefillScheduledAt: "2026-12-15T08:15:00Z" };
    expect(otherOpenDisplayRequests([cOrder], { division: MARATHON.n, productId: "p1" })).toHaveLength(0);
    expect(mergeRequests(MARATHON.shops.map((sh) => wallRequestsFor([cOrder], sh, Date.parse("2026-12-15T09:00:00Z"), {})))).toHaveLength(0);
  });
});

// ── S94-DISPLAYSEND ─────────────────────────────────────────────────────────
import { divisionSendShop } from "./displayDivisions";
import { sendPlan } from "./displayRowCore";
import { normalizeNetwork } from "../../utils/networkRegistry";

describe("S94 division send registers at one shop of the division", () => {
  const net = normalizeNetwork(null);
  it("the shop that has had a record for the shoe, else the division's first shop (Marathon and Concrete)", () => {
    expect(divisionSendShop(net, {}, 2, "p1")).toBe("marathon-pe");
    expect(divisionSendShop(net, { trophy: { p1: { r: {} } } }, 2, "p1")).toBe("trophy");
    const concrete = divisionSendShop(net, {}, 1, "p1");
    expect(["concrete", "marathon-pine"]).toContain(concrete);
  });
  it("sendPlan opens ONE row at the picked size, marks it divisionSend, and refuses a send with no size", () => {
    const base = { rows: {}, store: "marathon-pe", productId: "p1", productName: "N", bookedHub: "hub2", rowId: "r1", at: "2026-12-17T10:00:00.000Z", orderId: "103", divisionSend: 2 };
    const ok = sendPlan({ ...base, size: "6" });
    expect(ok.ok).toBe(true);
    expect(ok.updates["settings/displayRows/marathon-pe/p1/r1"]).toMatchObject({ size: "6", status: "open", divisionSend: 2, requestOrderId: "103" });
    expect(sendPlan({ ...base, size: "" }).ok).toBe(false);
    expect(sendPlan({ ...base, size: "6", divisionSend: null }).updates["settings/displayRows/marathon-pe/p1/r1"].divisionSend).toBeUndefined();
  });
});
