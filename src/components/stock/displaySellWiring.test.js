// Display pair selling (Junid, 10 Dec 2026): source pins for the wiring that
// lives inside App.jsx and cannot be mounted cheaply.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const APP = appSource();

describe("display pair selling wiring", () => {
  it("every size grid asks the 14-day prompt before selecting or adding", () => {
    expect(APP).toContain("if (!pendingDisplayPartner && askAgedDisplay(selected, s)) { setNaNote(null); return; }");
    expect(APP).toContain("if (!qvDP && onAgedDisplay?.(qv, sz)) { setQvNa(null); return; }");
    expect(APP).toMatch(/\} else if \(size && !sneakerOut\(p, size\) && askAgedDisplay\(p, size\)\) \{[\s\S]{0,120}?return 0;/);
  });
  it("a ✕ size, clothing and partner mode never prompt; only Marathon's walls", () => {
    expect(APP).toContain("if (!p || !s || !onSection2Hubs || !effectiveShop) return null;");
    expect(APP).toContain("if (sneakerOut(p, s)) return null;");
    expect(APP).toContain("if (hasOpenDisplayRequest(withIndexedRequests(orders, openDisplayIndex), { store: effectiveShop, productId: p.id, network: sectionNet })) return null;");
    expect(APP).toContain("!(unitsHere.stores || []).includes(effectiveShop)");
  });
  it("a pull counts once per order, and a failed pull is taken off the count", () => {
    expect(APP).toContain("const path = displaySaleEntryPath(at, order.id);");
    expect(APP).toContain("runTransaction(ref(database, path), (cur) => (cur == null ? entry : undefined))");
    expect(APP).toContain("update(ref(database, salePath), { cancelled: true })");
  });
  it("the counter is drawn on both layouts", () => {
    // phone: its room is kept, hidden, only while the number is not known yet
    expect(APP).toContain('<DisplaySellCounter sold={displaySoldToday ?? 0} style={displaySoldToday === null ? { visibility: "hidden" } : null} />');
    expect(APP).toContain("<DisplaySellCounter sold={displaySoldToday} style=");
  });
});
