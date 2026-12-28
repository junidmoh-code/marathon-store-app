// ─── THE FLAG IS NOW READ, NOT JUST WRITTEN ──────────────────────────────────
// BUG 1, proven live 2026-08-31: "Air foce 1" sat in the Deactivated list
// ("Deactivated 31 Aug by gunidmoh") AND still rendered as an orderable
// Tap-to-add card in the product grid. The write was fine; nothing read it.
//
// These pins hold every surface that lists products for ordering, requesting,
// refilling or selecting to the same contract:
//
//   BROWSE  drops deactivated records — the grid, the CR refill list, the
//           engine decision queue, the introduce-to-engine migration, display
//           registration.
//   SEARCH  in the ADMIN section keeps them and MARKS them — a typed query
//           must still find the copy the operator is looking at. In the
//           ASSISTANT VIEW it does not: 2026-09-05 (BUG 1) a marked search hit
//           was read as "no stock" and cost the sale, so that screen gates its
//           whole pool. Marathon Pine is exempt, by config, not by code.
//   MERGE PICKER / DEACTIVATED LIST  keep them by design.

import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { browsableProducts, isDeactivated, orderSizeOut } from "../../utils/deactivation.js";
import { computeUnintroduced } from "./introduceExistingCore.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => fs.readFileSync(path.resolve(here, rel), "utf8");

const live = { id: "pLive", name: "Air force 1", productType: "sneaker" };
const dead = { id: "pDead", name: "Air foce 1", productType: "sneaker", deactivated: { at: 1, by: "u", byName: "gunidmoh" } };

describe("browsableProducts — the one browse filter", () => {
  it("drops deactivated records and keeps everything else", () => {
    expect(browsableProducts([live, dead]).map((p) => p.id)).toEqual(["pLive"]);
  });
  it("tolerates null/undefined input", () => {
    expect(browsableProducts(null)).toEqual([]);
    expect(browsableProducts(undefined)).toEqual([]);
  });
  it("never mutates the caller's array", () => {
    const list = [live, dead];
    browsableProducts(list);
    expect(list).toHaveLength(2);
  });
  it("agrees with the predicate the engine uses", () => {
    expect(isDeactivated(dead)).toBe(true);
    expect(isDeactivated(live)).toBe(false);
    // and the size rule is unchanged: deactivated is out for ANY product type
    expect(orderSizeOut(dead, { clothingOrder: false, hubQty: 99 })).toBe(true);
    expect(orderSizeOut(live, { clothingOrder: false, hubQty: 99 })).toBe(false);
  });
});

describe("the ordering grid (App.jsx AssistantView) — phone AND desktop", () => {
  const app = appSource();
  it("gates the WHOLE pool, so browse and search cannot disagree", () => {
    // 2026-09-05, BUG 1: the gate moved from `browse` into `base` — the single
    // pool the grid, the Fuse index, the code-hit branch, the desktop overlay
    // and the tongue-label finder all derive from.
    expect(app).toContain("products, wantsClothing, storeMode: effectiveStoreMode, showDeactivated, isDeactivated,");
    expect(app).toContain("const showDeactivated = showsDeactivated(deactivatedShops, effectiveShop);");
  });
  it("browses from a filtered list, and an EXEMPT store keeps them", () => {
    expect(app).toContain("const browse = useMemo(() => (showDeactivated ? base : browsableProducts(base)), [base, showDeactivated]);");
  });
  it("an EMPTY query renders `browse`, so a deactivated product has no card", () => {
    expect(app).toContain("if (!q) return browse;");
  });
  it("a TYPED query searches `base` — which the gate has already narrowed", () => {
    expect(app).toContain("const fuse = useMemo(() => new Fuse(base, {");
    // The code lookup moved to components/assistant/assistantCodeLookup.js (shared with Stock Locator);
    // it is still called on `base` (S98: the photo's number first).
    expect(app).toContain("const codeHits = assistantCodeHits(base, q);");
  });
  it("the tongue-label finder is handed the same gated pool", () => {
    expect(app).toContain("<AssistantLabelFinder products={base}");
  });
  it("the desktop overlay is handed the SAME browse list — one memo, no drift", () => {
    expect(app).toContain("products={browse} searchResults={filtered}");
  });
  it("…and the SAME ordering predicate, so the two layouts cannot disagree", () => {
    // Dropping this prop is silent: AssistantDesktop defaults it to the bare
    // isDeactivated, which would quietly restore strict behaviour on the
    // desktop at an EXEMPT store while the phone stayed exempt.
    expect(app).toContain("deadForOrder={deadForOrder}");
    expect(app).toContain("const deadForOrder = useCallback(");
    expect(app).toContain("(p) => !showDeactivated && isDeactivated(p),");
  });
  it("a deactivated product that DOES surface (an exempt store) is marked on every card", () => {
    // phone photo grid, CR refill card, desktop card
    // phone photo grid (the sky AssistantPhone card, fed from App.jsx)
    const phone = read("../sky/AssistantPhone.jsx");
    // The chip slot also carries Pine/Concrete's UNAVAILABLE (main #878); the
    // deactivated chip still comes first.
    expect(app).toContain("renderDeactivated={(p) => (isDeactivated(p) ? <DeactivatedChip small />");
    expect(app).toContain("isDead={deadForOrder}");
    expect(phone).toContain("{renderDeactivated ? renderDeactivated(p) : null}");
    expect(phone).toContain("Deactivated — no sizes on offer");
    // CR refill card
    expect(app).toContain("{product.name}{isDeactivated(product) && <DeactivatedChip small />}");
  });
});

describe("the other lists a product can be requested or refilled from", () => {
  it("the engine decision queue owes no decision on a retired line", () => {
    const q = read("./NoTargetQueue.jsx");
    expect(q.split("if (isDeactivated(p)) continue;").length - 1).toBe(3);   // all three card loops
  });
  it("Introduce-to-engine refuses to arm a deactivated product", () => {
    const byId = new Map([[live.id, { ...live, productType: "clothing" }], [dead.id, { ...dead, productType: "clothing" }]]);
    const allStock = { "marathon-pe": { pLive: { M: { qty: 3 } }, pDead: { M: { qty: 3 } } } };
    const out = computeUnintroduced(allStock, {}, byId, ["marathon-pe"], null);
    expect(out.map((i) => i.pid)).toEqual(["pLive"]);
  });
  it("display registration will not offer a retired line a new display", () => {
    expect(read("./DisplayRegistrationView.jsx"))
      .toContain("predicate: (p) => productIsFootwear(p) && !isDeactivated(p)");
  });
  it("Missing Footwear, Missing Products, Move Excess and the leftovers list already guard", () => {
    expect(read("./MissingFootwear.jsx")).toContain("isDeactivated(byId.get(card.pid))");
    expect(read("./missingProductsCore.js")).toContain("if (isDeactivated(p)) continue;");
    expect(read("./missingFootwearCore.js")).toContain("if (isDeactivated(p)) continue;");
    // Move Excess's card build lives in moveExcessCore.js (the screen calls it).
    expect(read("./moveExcessCore.js")).toContain("if (isDeactivated(p)) continue;");
    expect(read("./MoveExcess.jsx")).toContain("computeMoveExcessCards(");
  });
});

describe("the two staff tools open to EVERYONE, not just the stock section", () => {
  // Barcodes and Print Labels are reachable from the role tiles by any signed-in
  // staff member (App.jsx: "ROLES.BARCODES is open to everyone"), so they are
  // not "the admin section" and a retired line must not be printable or
  // findable there either. Both gate inside their own `predicate`, which is
  // shared by the empty-query list AND the searchProducts branch — one filter,
  // browse and search.
  it("the barcode catalogue drops deactivated records", () => {
    const bc = read("./BarcodeCatalog.jsx");
    expect(bc).toContain("      !isDeactivated(p) &&");
    expect(bc).toContain("searchProducts(products, search, { limit: 500, predicate })");
  });
  it("Print Labels drops them too", () => {
    const lp = read("../LabelPrintView.jsx");
    expect(lp).toContain("      if (isDeactivated(p)) return false;");
    expect(lp).toContain("searchProducts(products, query, { predicate, limit: 2000 })");
  });
});

describe("the three places it MUST stay visible", () => {
  it("the merge picker keeps it and marks it", () => {
    expect(read("./mergeSearch.js")).toContain('const mark = isDeactivated(product) ? " · deactivated" : "";');
  });
  it("the Deactivated list is not footwear-gated and not identity-gated", () => {
    const core = read("./hubCleanupCore.js");
    expect(core).toContain("export function buildDeactivatedRows({ products = [], allStock = null })");
    expect(core).toContain("if (!p || !p.id || isMergedAway(p) || !isDeactivated(p)) continue;");
  });
  it("and one tap puts it back", () => {
    expect(read("./hubCleanupStore.js")).toContain("export async function reactivateProduct(productId)");
    expect(read("./HubCleanup.jsx")).toContain("doReactivate(product)");
  });
});
