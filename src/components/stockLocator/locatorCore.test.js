import { describe, it, expect } from "vitest";
import { locatorView, labelNumberOf, locationKind, LOCATOR_LOCATION_IDS, READ_LOCATION_IDS } from "./locatorCore";

const cell = (qty) => ({ qty });
const row = (v, id) => v.rows.find((r) => r.id === id);

describe("locatorView", () => {
  it("lists all 8 locations when there is no stock, transit hidden", () => {
    const v = locatorView({ id: "p", sizes: null }, {}, {});
    expect(v.rows.map((r) => r.id)).toEqual(LOCATOR_LOCATION_IDS);
    expect(v.total).toBe(0);
    expect(v.inStockCount).toBe(0);
    expect(READ_LOCATION_IDS).toHaveLength(9);
  });
  it("reads array-shaped cells with holes", () => {
    const a = []; a[6] = cell(4); a[7] = cell(3);
    const v = locatorView({ sizes: ["6", "7", "8"] }, { hub1: a }, {});
    expect(row(v, "hub1").sizes.map((s) => [s.label, s.qty])).toEqual([["6", 4], ["7", 3]]);
    expect(row(v, "hub1").total).toBe(7);
  });
  it("skips _meta and non-finite qty", () => {
    const v = locatorView({ sizes: [] }, { central: { _: cell(2), _meta: { qty: 9 }, M: { qty: "x" }, L: { qty: NaN } } }, {});
    expect(row(v, "central").total).toBe(2);
  });
  it("counts an undeclared size", () => {
    const v = locatorView({ sizes: ["S", "M"] }, { central: { S: cell(1), XXXL: cell(5) } }, {});
    expect(row(v, "central").sizes.map((s) => s.label)).toEqual(["S", "XXXL"]);
    expect(v.total).toBe(6);
  });
  it("negative shows as 0", () => {
    const v = locatorView({ sizes: ["S"] }, { central: { S: cell(-4), M: cell(3) } }, {});
    expect(row(v, "central").total).toBe(3);
    expect(v.bySize.map((s) => s.key)).toEqual(["M"]);
  });
  it("half size 7_5 labelled 7.5", () => {
    const v = locatorView({ sizes: ["7", "7.5"] }, { trophy: { "7_5": cell(2), 7: cell(1) } }, {});
    expect(row(v, "trophy").sizes.map((s) => s.label)).toEqual(["7", "7.5"]);
  });
  it("one size '_' has label null", () => {
    const v = locatorView({ sizes: [] }, { hub2: { _: cell(3) } }, {});
    expect(row(v, "hub2").sizes).toEqual([{ key: "_", label: null, qty: 3 }]);
  });
  it("orders rows by total desc, ties in location order, zero rows last", () => {
    const v = locatorView({ sizes: [] }, { central: { _: cell(5) }, hub1: { _: cell(5) }, trophy: { _: cell(9) } }, {});
    expect(v.rows.map((r) => r.id).slice(0, 3)).toEqual(["trophy", "hub1", "central"]);
    expect(v.rows.slice(3).map((r) => r.id)).toEqual(["marathon-pe", "marathon-pine", "concrete", "hub2", "hub3"]);
    expect(v.inStockCount).toBe(3);
  });
  it("shows transit only when > 0, last among stocked rows by total", () => {
    expect(locatorView({}, { in_transit: { _: cell(0) } }, {}).rows.some((r) => r.id === "in_transit")).toBe(false);
    const v = locatorView({}, { in_transit: { _: cell(2) }, central: { _: cell(2) } }, {});
    expect(v.rows.map((r) => r.id).slice(0, 2)).toEqual(["central", "in_transit"]);
    expect(row(v, "in_transit").label).toBe("In Transit");
  });
  it("bySize sums across locations in catalogue order", () => {
    const v = locatorView({ sizes: ["S", "M"] }, { central: { M: cell(1), S: cell(2) }, hub1: { S: cell(1) } }, {});
    expect(v.bySize.map((s) => [s.label, s.qty])).toEqual([["S", 3], ["M", 1]]);
  });
});

describe("helpers", () => {
  it("labelNumberOf", () => {
    expect(labelNumberOf({ barcodes: { _: "00041487" } })).toBe("41487");
    expect(labelNumberOf({ barcode: "00000012" })).toBe("12");
    expect(labelNumberOf({ barcode: "600123" })).toBeNull();
    expect(labelNumberOf(null)).toBeNull();
  });
  it("locationKind", () => {
    expect(locationKind("trophy")).toBe("Shop");
    expect(locationKind("hub3")).toBe("Hub");
    expect(locationKind("central")).toBe("Warehouse");
    expect(locationKind("in_transit")).toBe("On the road");
  });
});

describe("one size declared as the '_' sentinel", () => {
  it("labels the '_' cell null (shown as One size), never '_'", async () => {
    const { locatorView } = await import("./locatorCore");
    const v = locatorView({ id: "p", sizes: ["_"] }, { central: { _: { qty: 3 } } }, undefined);
    expect(v.rows[0].sizes).toEqual([{ key: "_", label: null, qty: 3 }]);
  });
});
