// ─── HUB 1 SINGLE PATH — engine-only requesting + parked needs in the queue ──
// (Owner order 2026-08-25.) Two contracts, one file:
//
//   CHANGE 1: hub1 raises NO reactive lines — not from a "Coming Tomorrow"
//   hold, not from Missing Sneakers, not from sale-driven rows. Hub 2 keeps
//   every lane byte-for-byte. reactiveRefillHubs.js is the one list.
//
//   (A CHANGE 2 briefly rendered parked source-gate needs inside the queue;
//   the owner removed it the same evening — the queue's waiting detail means
//   "what the next release hands you", and parked needs live on Health.)
//
// Mutation-proofed by scripts/mutation-proof-hub1-single-path.mjs.

import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { REACTIVE_REFILL_HUBS, isReactiveRefillHub } from "./reactiveRefillHubs.js";
import { onHoldRefillPlan } from "./onHoldRefill.js";
import { hubIds } from "./sectionRouting.js";
import { SEED_REGISTRY } from "../../utils/networkRegistry.js";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(HERE, p), "utf8");

describe("the one reactive-hub list", () => {
  it("hub1 is NOT reactive; hub2 is", () => {
    expect(isReactiveRefillHub("hub1")).toBe(false);
    expect(isReactiveRefillHub("hub2")).toBe(true);
    expect(REACTIVE_REFILL_HUBS).toEqual(["hub2"]);
  });
});

describe("CHANGE 1 — every reactive writer is off at hub1, untouched at hub2", () => {
  const CTX = { nowIso: "2026-08-25T10:00:00.000Z", saDate: "2026-08-25" };
  it("on-hold: hub1 refuses, hub2 plans exactly as before", () => {
    const hub1 = onHoldRefillPlan({ id: "042", productId: "p1", size: "9", qty: 1, placedAtHub: "hub1" }, CTX);
    expect(hub1).toEqual({ ok: false, reason: "unroutable_hub_hub1" });
    const hub2 = onHoldRefillPlan({ id: "042", productId: "p1", size: "9", qty: 1, placedAtHub: "hub2" }, CTX);
    expect(hub2.ok).toBe(true);
    expect(hub2.record.requestingLocation).toBe("hub2");
  });
  it("Missing Sneakers offers BOTH hubs (owner reversal 2026-08-26 — this surface left the single path)", () => {
    // The 2026-08-25 single-path order narrowed this picker to hub2; the owner
    // reversed it for Missing Products the next day ("I should get to seed
    // hub one and hub two like before"). The picker offers the full HUBS list;
    // the Tomorrow writer and sale rows stay reactive-hub-gated (tests below).
    const mf = src("./MissingFootwear.jsx");
    // The lists are asked of the network registry now (one section at a
    // time): HUBS = the section's hubs, REQUESTABLE_HUBS = its LIVE hubs. For
    // Section 2 on the registry's seed both are Hub 1 + Hub 2 — both hubs are
    // still offered, which is what this test protects.
    expect(mf).toContain("const HUBS = useMemo(() => hubIds(network, { section }), [network, section]);");
    // (since 7 Oct 2026: the hubs with SOLVE on — Hub 1 and Hub 2 for Section 2, as before)
    expect(mf).toContain("const REQUESTABLE_HUBS = useMemo(() => hubIds(network, { section, solveOnly: true }), [network, section]);");
    expect(hubIds(SEED_REGISTRY, { section: 2 })).toEqual(["hub1", "hub2"]);
    expect(hubIds(SEED_REGISTRY, { section: 2, solveOnly: true })).toEqual(["hub1", "hub2"]);
    expect(mf).not.toContain("REACTIVE_REFILL_HUBS");
    // A REQUEST (the operator's own sizes) is offered every hub of the section,
    // live or not; SOLVE (the policy's numbers) only the live ones. On Section 2
    // both lists are Hub 1 + Hub 2.
    // 22 Nov 2026: the typed-quantity Request (its REQUEST_HUBS chooser) is
    // gone with its switched-off writer, and the one chooser left offers THIS
    // list's own hubs — Hub 1 and Hub 2 on Marathon's, as this test protects.
    expect(mf).not.toContain("REQUEST_HUBS = HUBS");
    expect(mf).toContain("const SOLVE_HUBS = useMemo(() => sneakerDestinations(network, section), [network, section]);");
    expect(mf).toContain("if (stored === undefined) return REQUESTABLE_HUBS.slice(0, 1);");
    expect(mf.split("{SOLVE_HUBS.map((h) => (").length - 1).toBe(1);
    // Detection and Central-reservation math still span BOTH hubs.
    expect(mf).toContain('hubs: HUBS');
    expect(mf).toContain("RESERVING_HUBS.includes(r.requestingLocation)");
  });
  it("sale-driven rows and badges iterate REACTIVE hubs only (source pins)", () => {
    const app = appSource();
    expect(app.split("REACTIVE_REFILL_HUBS.forEach").length - 1).toBe(3);
    expect(app).toContain("activeHub && isReactiveRefillHub(activeHub) ? saleRowsFor(activeHub, activeCellFilter) : []");
    expect(app).toContain("activeHub && isReactiveRefillHub(activeHub) ? completedSaleFor(activeHub, activeCellFilter) : []");
    // The open-request badge still counts hub1 — those rows render in the tab.
    // (The counted set is the `counts` map's own keys: hub1 and hub2. The two
    // shop keys left with the Marathon / Trophy tabs, Junid 5 Dec 2026.)
    expect(app).toContain("const counts = { hub1: 0, hub2: 0 };");
    expect(app).toContain("Object.prototype.hasOwnProperty.call(counts, r.requestingLocation)");
  });
});

describe("the 06:00 waiting preview groups one product's sizes into one card", () => {
  it("groupRowsByProduct: same product folds, oldest raise wins the age pill, order preserved", async () => {
    const { groupRowsByProduct } = await import("./refillQueueCore.js");
    const rows = [
      { rowKey: "a", productId: "p1", productName: "AJ4", size: "4", qty: 1, createdMs: 200, createdAt: "B", photoUrl: "u" },
      { rowKey: "b", productId: "p2", productName: "Hoka", size: "3", qty: 2, createdMs: 150, createdAt: "C" },
      { rowKey: "c", productId: "p1", productName: "AJ4", size: "5", qty: 2, createdMs: 100, createdAt: "A" },
    ];
    const g = groupRowsByProduct(rows);
    expect(g.map((x) => x.key)).toEqual(["p1", "p2"]);
    expect(g[0].rows.map((r) => r.rowKey)).toEqual(["a", "c"]);
    expect(g[0].oldestMs).toBe(100);
    expect(g[0].oldestIso).toBe("A");
    expect(g[0].photoUrl).toBe("u");
  });
  it("RefillQueue renders the grouped waiting cards (source pin)", () => {
    const rq = src("./RefillQueue.jsx");
    expect(rq).toContain("groupRowsByProduct(waiting).map((g) => (");
    expect(rq).toContain("Release now stays PER LINE");
  });
});

describe("the status line says total units, counting individual sizes", () => {
  it("lines and units both appear; unit sums come from qty", async () => {
    const { queueStatusLine } = await import("./refillQueueCore.js");
    const s = queueStatusLine({ pickCount: 3, pickUnits: 7, waitingCount: 2, waitingUnits: 5, coveredCount: 0, windowsDisabled: false, nextLabel: "06:00" });
    expect(s).toBe("3 to pick (7 units) · next batch 06:00 · 2 waiting (5 units)");
    const legacy = queueStatusLine({ pickCount: 3, waitingCount: 2, coveredCount: 0, windowsDisabled: false, nextLabel: "06:00" });
    expect(legacy).toBe("3 to pick · next batch 06:00 · 2 waiting");
  });
  it("RefillQueue passes real unit sums (source pin)", () => {
    const rq = src("./RefillQueue.jsx");
    expect(rq).toContain("pickUnits: unitsOf(pick)");
    expect(rq).toContain("waitingUnits: unitsOf(waiting)");
  });
});
