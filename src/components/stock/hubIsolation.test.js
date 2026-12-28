// ─── WHAT THIS CHANGE DID *NOT* TOUCH (2026-09-05) ───────────────────────────
//
// Hub 2 sneakers gained the grid ✕ and the Tomorrow gate. Exactly two things
// were supposed to change, and this file is the fence around everything else:
//
//   • HUB 3 (Pine) and THE SHOPS must be byte-identical to what they were the
//     day before. Pine's grid has never been gated and its queue rows have
//     never probed Central; the shops are order DESTINATIONS, never a
//     supplying hub, so they run neither surface at all.
//   • HUB 2 CLOTHING must be byte-identical. It already worked. The only thing
//     that happened to it is that its zero-test now calls availableUnits
//     instead of its own copy of the same arithmetic — a definition merge, and
//     hub2SneakerAvailability.test.js exhausts the proof that it changes no
//     answer. What is pinned HERE is that its cell LOOKUP was left alone, and
//     that its warehouse rows are still not probed at Central: a customer
//     clothing order in the central universe is stamped hub:"hub2", so the
//     first cut of the Tomorrow rule swept every one of them into the gate.
//     Review caught it; the hub2 arm is footwear-only and this file says so.
//   • AND EVERYTHING ELSE HUB 2 CARRIES. Hub 2 is where the non-sneaker
//     catalogue lives — perfume, bags, accessories. A perfume order takes the
//     SNEAKER checkout branch and is stamped productType:"sneaker", so a
//     type-based hub2 test swept perfume in too (round 2 of review). The gate
//     asks isFootwearProduct — the category, the same question the grid gate
//     asks — and an unknown product is not probed at all.
//
// NOTE ON THE COMMIT 4 "RE-PIN": there was nothing to re-pin. The pre-change
// App.jsx comment claimed hub2's exclusion was "pinned by test", but no test on
// main asserted it — the fences below are the first. Said plainly rather than
// implying an old pin was re-scoped.
//
// A note on shape: the two hub predicates were lifted out of App.jsx into the
// pure modules they belong to (gatedSneakerHub → availabilityCore, centralFedRow
// → tomorrowGate) precisely so these fences could be behavioural tests rather
// than source-string pins alone. Source pins remain where the behaviour lives
// inside the component and cannot be reached any other way.
import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gatedSneakerHub, GATED_SNEAKER_HUBS, readyPromisedByCell, cellAvailability, promisedKey, resolveSneakerSourcing } from "./availabilityCore";
import { centralFedRow, CENTRAL_FED_HUBS, tomorrowTapOutcome } from "./tomorrowGate";
import { orderSizeOut } from "../../utils/deactivation";
import { decodeSizeKey } from "../../utils/sizeKey";
import { normalizeNetwork } from "../../utils/networkRegistry";

const HERE = dirname(fileURLToPath(import.meta.url));
const src = (p) => readFileSync(join(HERE, p), "utf8");
// The order screen's size gate and ✕ note moved to
// components/assistant/assistantOrderModel.js (2026-10-19, the sneaker wall);
// the pins read it alongside App.jsx so they keep guarding the same text.
const app = () => appSource() + "\n" + src("../assistant/assistantOrderModel.js");

const SNEAKER  = { id: "s1", category: "Footwear", productType: "sneaker" };
const CLOTHING = { id: "c1", category: "Clothing", productType: "clothing" };
const PERFUME  = { id: "f1", category: "Perfumes" };
const SHOPS = ["marathon-pe", "trophy", "pine", "central"];

// ─── FENCE 1: HUB 3 AND THE SHOPS ────────────────────────────────────────────
describe("Hub 3 and the shops are untouched by the sneaker availability gate", () => {
  it("the gate covers hub1 and hub2 — and nothing else, ever", () => {
    expect(GATED_SNEAKER_HUBS).toEqual(["hub1", "hub2"]);
  });
  // 9 Nov 2026 (Junid): Hub 3 is counted and is gated like Hub 1 and Hub 2.
  // Switched out of service on the Network card it is ungated again.
  it("a Hub 3-routed sneaker is gated on Hub 3 — and ungated when Hub 3 is out of service", () => {
    expect(gatedSneakerHub(SNEAKER, "hub3")).toBe("hub3");
    const off = normalizeNetwork({ locations: { hub3: { solve: true, autoRefill: "off" } } });
    expect(gatedSneakerHub(SNEAKER, "hub3", off)).toBe(null);
    expect(gatedSneakerHub(SNEAKER, "hub1", off)).toBe("hub1");
  });
  it("a shop is never the supplying hub — no shop id can arm the gate", () => {
    for (const shop of SHOPS) expect(gatedSneakerHub(SNEAKER, shop)).toBe(null);
  });
  it("hub1 and hub2 DO arm it, and each answers as itself", () => {
    expect(gatedSneakerHub(SNEAKER, "hub1")).toBe("hub1");
    expect(gatedSneakerHub(SNEAKER, "hub2")).toBe("hub2");
  });
  it("a null / missing / unknown routing answer never arms it", () => {
    for (const h of [null, undefined, "", "hubC", "hub9", "HUB1"]) {
      expect(gatedSneakerHub(SNEAKER, h)).toBe(null);
    }
  });
  it("non-footwear keeps yesterday's behaviour even on a gated hub (PR #446 rule)", () => {
    expect(gatedSneakerHub(CLOTHING, "hub2")).toBe(null);
    expect(gatedSneakerHub(PERFUME, "hub2")).toBe(null);
    expect(gatedSneakerHub({ ...SNEAKER, productType: "clothing" }, "hub1")).toBe(null);
    expect(gatedSneakerHub(null, "hub1")).toBe(null);
  });
  it("Pine devices subscribe to NEITHER hub subtree — no stream that could never gate", () => {
    const a = app();
    // Sections: "Pine" became "any shop that is not Marathon PE / Trophy"
    // (onSection2Hubs = usesSection2Hubs(registry, shop)), so Concrete skips
    // them too.
    expect(a).toContain('useStockCellsState(!onSection2Hubs ? null : "hub1")');
    expect(a).toContain('useStockCellsState(!onSection2Hubs ? null : "hub2")');
  });
  it("hub3 promises never book a hub1 or hub2 cell", () => {
    const rows = [{ status: "ready", productId: "s1", size: "8", hub: "hub3", placedAtHub: "hub3" }];
    const PRODUCTS = { s1: SNEAKER };
    expect(readyPromisedByCell(rows, "hub1", PRODUCTS)).toEqual({});
    expect(readyPromisedByCell(rows, "hub2", PRODUCTS)).toEqual({});
    expect(readyPromisedByCell(rows, "hub3", PRODUCTS)["s1::8"]).toBe(1);
  });
});

describe("Hub 3 and the shops are untouched by the Tomorrow gate", () => {
  it("the row rule covers hub1 and hub2 — and nothing else, ever", () => {
    expect(CENTRAL_FED_HUBS).toEqual(["hub1", "hub2"]);
  });
  it("a hub3 row is NOT probed — it keeps offering Tomorrow, as it always has", () => {
    expect(centralFedRow({ hub: "hub3", placedAtHub: "hub3" }, SNEAKER)).toBe(false);
    expect(centralFedRow({ placedAtHub: "hub3" }, SNEAKER)).toBe(false);   // legacy hub-less shape
  });
  it("a hubC (customer clothing) row is NOT probed", () => {
    expect(centralFedRow({ hub: "hub1", placedAtHub: "hubC" }, SNEAKER)).toBe(false);
    expect(centralFedRow({ placedAtHub: "hubC" }, SNEAKER)).toBe(false);
  });
  it("hub1's answer is unchanged, character for character", () => {
    // The pre-2026-09-05 expression, re-evaluated here against the extracted
    // predicate for every shape a row can take. hub1 must agree everywhere.
    const legacyHub1Row = (o) => (o.hub || "hub1") === "hub1"
      && o.placedAtHub !== "hub3" && o.placedAtHub !== "hubC";
    const SHAPES = [
      {}, { hub: "hub1" }, { hub: "hub1", placedAtHub: "hub1" },
      { hub: "hub1", placedAtHub: "hub3" }, { hub: "hub1", placedAtHub: "hubC" },
      { placedAtHub: "hub1" }, { placedAtHub: "hub3" }, { placedAtHub: "hubC" },
      { hub: "hub3" }, { hub: "hub3", placedAtHub: "hub3" },
      { hub: "hubC" },
      // hub2 shapes belong in the SAME sweep, or the third branch below is
      // dead code claiming coverage it never runs (round-3 review).
      { hub: "hub2" }, { hub: "hub2", placedAtHub: "hub2" },
      { hub: "hub2", placedAtHub: "hub3" }, { hub: "hub2", placedAtHub: "hubC" },
    ];
    // Every shape, crossed with every product kind a row can carry. A hub1 row
    // must answer the legacy expression whatever the product is; outside hub2
    // no old FALSE may flip; and a hub2 row may only turn true for footwear.
    for (const o of SHAPES) {
      for (const [label, p] of [["sneaker", SNEAKER], ["clothing", CLOTHING],
                                ["perfume", PERFUME], ["unknown", undefined]]) {
        const got = centralFedRow(o, p);
        if (legacyHub1Row(o)) {
          expect(got, `hub1 shape must be unchanged for ${label}`).toBe(true);
        } else if ((o.hub || "hub1") !== "hub2") {
          expect(got, `non-hub2 shape must stay false for ${label}`).toBe(false);
        } else {
          // A hub2 shape still listed under hub3/hubC is refused outright;
          // otherwise it turns true for footwear and nothing else.
          const listedElsewhere = o.placedAtHub === "hub3" || o.placedAtHub === "hubC";
          expect(got, `hub2 shape gates on footwear only (${label})`)
            .toBe(!listedElsewhere && p === SNEAKER);
        }
      }
    }
  });
  it("hub2 FOOTWEAR is the ONLY row class that changed", () => {
    expect(centralFedRow({ hub: "hub2" }, SNEAKER)).toBe(true);
    expect(centralFedRow({ hub: "hub2", placedAtHub: "hub2" }, SNEAKER)).toBe(true);
    expect(centralFedRow({ hub: "hub2", placedAtHub: "hub3" }, SNEAKER)).toBe(false);   // still listed under hub3 too
  });
  it("HUB 2 CLOTHING is not probed — it always offered Tomorrow and still does", () => {
    // Round 1 of review: a customer clothing order placed in the central
    // universe is stamped hub:"hub2", placedAtHub:"hub2" (App.jsx placedHub =
    // CR_HUB_BY_UNIVERSE[...] for a clothing line), so a bare hub2 disjunct
    // swept every Hub 2 clothing row into the gate. Hub 2 clothing was live and
    // correct and had to stay byte-identical.
    const row = { hub: "hub2", placedAtHub: "hub2" };
    expect(centralFedRow(row, CLOTHING)).toBe(false);
    expect(centralFedRow({ ...row, productType: "clothing" }, CLOTHING)).toBe(false);
    // A Hub 2 SNEAKER row is the thing that changed, and only it.
    expect(centralFedRow(row, SNEAKER)).toBe(true);
  });
  it("HUB 2 PERFUME is not probed either — 'not clothing' was never the same as 'is a sneaker'", () => {
    // Round 2 of review, and the sharper half. A perfume record carries
    // hubs:["hub2"] and NO productType (the new-product form omits it for that
    // category), and its customer order takes the SNEAKER checkout branch —
    // which stamps productType:"sneaker". So a type-based test read a perfume
    // as a gated Hub 2 sneaker, and a perfume Central does not hold would have
    // offered "Out of stock" and auto-sent that to a customer. The gate asks
    // the category, exactly as the grid gate does.
    const row = { hub: "hub2", placedAtHub: "hub2", productType: "sneaker" };
    expect(centralFedRow(row, PERFUME)).toBe(false);
    expect(centralFedRow(row, { id: "b1", category: "Bags" })).toBe(false);
    expect(centralFedRow(row, SNEAKER)).toBe(true);
  });
  it("ONE predicate, both surfaces — the grid and the warehouse cannot disagree about a shoe", () => {
    // Round 3 of review: asking isFootwearProduct directly drops the grid's
    // second clause, so a Footwear record stamped productType "clothing" would
    // be ungated on the grid yet probed here — the ✕ absent while the warehouse
    // refuses to promise the same pair. The Tomorrow arm calls the grid's own
    // gatedSneakerHub, so the two answers are the same answer by construction.
    const row = { hub: "hub2", placedAtHub: "hub2" };
    const ODDITY = { id: "x1", category: "Footwear", productType: "clothing" };
    expect(gatedSneakerHub(ODDITY, "hub2")).toBe(null);
    expect(centralFedRow(row, ODDITY)).toBe(false);
    for (const p of [SNEAKER, CLOTHING, PERFUME, ODDITY, { id: "b1", category: "Bags" }]) {
      expect(centralFedRow(row, p)).toBe(gatedSneakerHub(p, "hub2") === "hub2");
    }
  });
  it("an UNKNOWN product is not probed — fail-open toward yesterday's behaviour", () => {
    // A false "Out of stock" tells a customer their order is dead; a false
    // Tomorrow merely keeps the promise a human just made. Same asymmetry the
    // rest of this module is built on.
    const row = { hub: "hub2", placedAtHub: "hub2" };
    expect(centralFedRow(row, undefined)).toBe(false);
    expect(centralFedRow(row, null)).toBe(false);
    expect(centralFedRow(row, {})).toBe(false);
  });
  it("HUB 1 asks nothing about the product — its rule is the 2026-08-25 one, verbatim", () => {
    // hub1 carries neither clothing nor perfume, so there is nothing to filter;
    // adding a test there for symmetry would change a rule already right.
    for (const p of [SNEAKER, CLOTHING, PERFUME, undefined, null]) {
      expect(centralFedRow({ hub: "hub1" }, p)).toBe(true);
      expect(centralFedRow({ productType: "clothing" }, p)).toBe(true);
    }
  });
  it("the fail-open rule is untouched: unknown Central availability still offers Tomorrow", () => {
    expect(tomorrowTapOutcome(null)).toBe("tomorrow");
    expect(tomorrowTapOutcome(0)).toBe("out_of_stock");
    expect(tomorrowTapOutcome(1)).toBe("tomorrow");
  });
  it("an ungated row still short-circuits to the Tomorrow outcome, with no read", () => {
    const a = app();
    expect(a).toContain('if (!gatedRow) { await onOutcome("tomorrow"); return; }');
    expect(a).toContain("if (!gatedRow) return undefined;");
    // The row's own catalogue record reaches the gate — from the map the
    // warehouse already builds, never a read.
    expect(a).toContain("const gatedRow = centralFedRow(order, product);");
    // The card no longer offers Schedule for Tomorrow at all (Junid, 26 Nov 2026 11:32: no on-hold orders).
    expect(a).not.toContain("<TomorrowActionButton order={order}");
  });
});

// ─── FENCE 2: HUB 2 CLOTHING ─────────────────────────────────────────────────
describe("Hub 2 clothing behaves exactly as it did before this change", () => {
  it("clothing never enters the sneaker gate, at hub2 or anywhere", () => {
    expect(gatedSneakerHub(CLOTHING, "hub2")).toBe(null);
    expect(gatedSneakerHub(CLOTHING, "hub1")).toBe(null);
  });
  it("orderSizeOut is still the clothing predicate, unchanged", () => {
    expect(orderSizeOut(CLOTHING, { clothingOrder: true, hubQty: 0 })).toBe(true);
    expect(orderSizeOut(CLOTHING, { clothingOrder: true, hubQty: 1 })).toBe(false);
    // A sneaker never gets the clothing zero-test — that is the sneaker gate's job.
    expect(orderSizeOut(SNEAKER, { clothingOrder: false, hubQty: 0 })).toBe(false);
  });
  it("the clothing cell LOOKUP reads the decoded cell key (owner decision 2026-09-10, #600)", () => {
    // This pin used to demand the RAW declared size. That was changed on
    // purpose on 2026-09-10: the one-size "Free Size" chip lives in the "_"
    // cell and half sizes in "5.5" (decoded), so the raw lookup greyed every
    // one-size accessory out. The lookup now goes through decodedCellKey and
    // through clothingCellsOf (per-product hub). Out-of-date test, not a fault.
    expect(app()).toContain("const hubQty = (pid, size) => availableUnits(clothingCellsOf(pid)?.[pid]?.[decodedCellKey(size)]?.qty);");
  });
  it("the clothing grey-out still reads the SERVING hub, chosen by universe", () => {
    const a = app();
    // Sections: the same literal is still Marathon PE's / Trophy's answer; every
    // other shop's comes from the registry through servingHubFor.
    expect(a).toContain('const servingHub = servingHubFor(sectionNet, effectiveShop, CR_HUB_BY_UNIVERSE[effectiveStoreMode] || "hub2") || "__off__";');
    expect(a).toContain("const servingHubCells = useStockCells(servingHub);");
    expect(a).toContain('const CR_HUB_BY_UNIVERSE = { central: "hub2", pine: "hub3" };');
  });
  it("clothing nets no promises — the resolver's promise term is footwear-only", () => {
    const rows = [{ status: "ready", productId: "c1", size: "M", hub: "hub2" }];
    expect(readyPromisedByCell(rows, "hub2", { c1: CLOTHING })).toEqual({});
  });
  it("all three clothing chip surfaces still go through orderSizeOut", () => {
    // A bare count has no surface identity (review: three calls on ONE surface
    // would pass it), so name the three call sites by the variable each surface
    // actually uses: the hover grid's `p`, the quick-view's `qv`, the phone
    // sheet's `selected`. All three must still compose the clothing predicate.
    const a = app();
    // Each also carries the per-store deactivation override added 2026-09-05
    // (the Pine exemption) — the clothing term itself is untouched.
    expect(a).toContain("orderSizeOut(p, { clothingOrder, hubQty: hubQty(p.id, sz), deactivated: deadForOrder(p) })");
    expect(a).toContain("orderSizeOut(qv, { clothingOrder, hubQty: hubQty(qv.id, sz), deactivated: deadForOrder(qv) })");
    expect(a).toContain("orderSizeOut(selected, { clothingOrder: clothing, hubQty: hubQty(selected.id, s), deactivated: deadForOrder(selected) })");
  });
});

// ─── FENCE 3: THE DISPLAY-PAIR LANE STAYS HUB 1'S ────────────────────────────
// Display slots and the display register are hub1-scoped, and
// pendingDisplayPullsByCell is NOT hub-scoped at all. Letting Hub 2 ride those
// would put a Hub 1 pull claim's ✕ on an unrelated Hub 2 cell.
describe("the display-pair lane did not follow the gate to Hub 2", () => {
  it("the PULL predicate is still hub1-only, separate from sneakerHubOf", () => {
    const a = app();
    // Takes the size since 2026-09-06 (the serving hub is a per-size answer
    // once routing is stock-aware), but it is still DERIVED from sneakerHubOf
    // and still tests for hub1 — that is what this fence is about.
    expect(a).toContain('const sneakerServedByHub1 = (p, s) => sneakerHubOf(p, s) === "hub1";');
    // ONE SOURCE since 2026-09-07. The register was a second source and it is
    // what made one display draw two markers; it is gone from this screen
    // entirely (docs/display-marker-findings.md). The register must never come
    // back as a term.
    //
    // THE PULL'S MAP IS STILL HUB 1'S, and it is named rather than spelled out
    // now: the per-hub maps are derived from GATED_SNEAKER_HUBS, so the literal
    // this used to pin no longer appears anywhere. What matters is unchanged —
    // the pull reads hub1's map and only hub1's, under its own name.
    expect(a).toContain("const hub1DisplayUnits = displayUnitsByHub.hub1;");
    expect((a.match(/hub1DisplayUnits\[/g) || []).length,
      "hub1DisplayUnits grew a reader — if that is the marker, the lanes have merged").toBe(1);
    expect(a).toContain('slotsAfterOrderExits(onSection2Hubs ? displaySlots : divisionSlotsState.value, ordersForExits)');
    // An /orders read error means "cannot verify" for EVERY order-derived gate,
    // not just this one — folded into ordersSettled so all three inherit it.
    expect(a).toContain("const ordersSettled = orders?.settled === true && orders?.error !== true;");
    expect(a).toContain("const ordersForExits = ordersSettled ? orders : null;");
    // THE SELF-HEAL IS A WRITE PATH, and these are the four things that keep it
    // from becoming a write storm. There is no render test for an effect that
    // only writes, so the wiring is pinned here.
    //   • it does not run before BOTH subscriptions have answered — an empty
    //     slots map would otherwise read as "no record" and mint creates;
    //   • a read ERROR keeps it off, for the same reason;
    //   • every repair is remembered BEFORE the write and never un-remembered,
    //     so one attempt per repair per session and a persistent failure
    //     cannot resubmit on every unrelated till transaction;
    //   • the event's own instant is passed through, so a repair is judged by
    //     the writers' fence exactly as the dropped write would have been.
    // Both subscriptions must have ANSWERED and neither may be in error — an
    // /orders error after a first success leaves `settled` true, so the error
    // flag is checked too.
    expect(a).toContain("if (!displaySlotsState.settled || displaySlotsState.error || !ordersSettled) return;");
    // and a repair loses ties inside the transaction, not only in its own fence
    expect(a.match(/loseTies: true/g) || []).toHaveLength(2);
    expect(a).toContain("const repairs = displaySlotRepairs(displaySlots, ordersForExits);");
    expect(a).toContain("if (repairedRef.current.has(k)) continue;");
    expect(a).toContain("repairedRef.current.add(k);");
    expect(a).not.toMatch(/repairedRef\.current\.delete/);
    expect(a).toContain("orderId: r.orderId, at: r.at");
    // and the three exit writers stamp the transition's own instant.
    //
    // The REFILL one moved (2026-09-08): the send now writes the display ROW
    // ledger and the slot in one operation (displayRowStore.sendDisplayRow), so
    // App.jsx passes the instant IN and the `source: "display_refill"` literal
    // lives in the store. The property is unchanged and is still pinned, in
    // both halves — App.jsx hands over `now`, and the store stamps that instant
    // rather than call time. It is pinned in two files because it is now a fact
    // about two files; asserting only the App half would let the store start
    // stamping its own clock.
    expect(a).toContain("at: order.createdAt,");
    expect(a.match(/source: "manual", orderId: order\.id, at: now,/g) || []).toHaveLength(1);
    // App.jsx hands the transition's own instant to the row writer, and hands
    // the ORDER's instant for the request that preceded it. Matched on the
    // named arguments rather than on a block of surrounding text, so a comment
    // edit cannot break the pin and a dropped argument still does.
    expect(a).toMatch(/sendDisplayRow\(\{[\s\S]{0,2000}?\bat: now,/);
    expect(a).toMatch(/sendDisplayRow\(\{[\s\S]{0,2000}?\brequestedAt: order\.createdAt \|\| null,/);
    const store = src("./displayRowStore.js");
    expect(store).toContain('source: "display_refill", orderId, at: when,');
    expect(a).not.toMatch(/useDisplayRegister/);
    expect(a).not.toMatch(/hubSneakerCount\/register/);
  });
  it("hub2's promised map is READY ORDERS ONLY — no pull claims folded in", () => {
    const a = app();
    expect(a).toContain('readyPromisedByCell(orders, "hub2", productsById)');
    // NOT `not.toContain("mergePromised(hub2ReadyPromised")` — review showed
    // that assertion is defeated by a line break, a rename, or by ALSO building
    // a merged map alongside the ready one. There is exactly ONE promise merge
    // in the file and it is hub1's; a second one is what this refuses.
    expect(a.match(/mergePromised\(/g) || []).toHaveLength(1);
    expect(a).toContain("mergePromised(hub1ReadyPromised, hub1PullPromised)");
  });
  it("and behaviourally: a pull claim on a cell cannot lower hub2's availability", () => {
    // The source pin above says the wiring is right; this says what the wiring
    // is FOR. A pending display-pair pull is netted at hub1 and must not be at
    // hub2 — the map is keyed pid::size with no hub term, so a hub2 cell would
    // otherwise inherit a Hub 1 claim's ✕.
    const cells = { s1: { 8: { qty: 1 } } };
    const pull = { [promisedKey("s1", "8")]: 1 };
    expect(cellAvailability({ cells, promised: pull, productId: "s1", size: "8" })).toBe(0);   // hub1's netting
    expect(cellAvailability({ cells, promised: {}, productId: "s1", size: "8" })).toBe(1);     // hub2's
  });
  // THE DISPLAY-ONLY CHECK IS GONE (owner spec 2026-09-07). It was the amber
  // tier: when the display pair was a size's last Hub 1 availability the tile
  // stopped selecting and diverted into a request. A marker is not a gate, so
  // it was deleted. What this fence was protecting — that the display lane
  // never reaches Hub 2 — is now protected by there being no lane-driven gate
  // at all, and by the two pins below on the readers that remain.
  it("the deleted display-only gate has not come back anywhere", () => {
    expect(app()).not.toContain("sneakerDisplayOnly");
    expect(app()).not.toContain("displayOnly(available");
  });
  // ── THE TWO LANES SPLIT, AND THIS FENCE SPLIT WITH THEM ───────────────────
  // This used to say "the glyph's own reader is hub1-scoped", and that was the
  // right fence while the marker rode the pull lane's map. It no longer does.
  // A glyph answers "is a unit of this size on a shop floor" — every hub's
  // shops have walls, and Trophy's displays are booked hub2, Pine's hub3.
  // Keeping the marker on Hub 1 hid every one of them.
  //
  // What this fence is actually for survives intact and is now stated where it
  // belongs: the PULL may not leave Hub 1. So the two are pinned apart.
  it("the MARKER reads the hub that serves the size — every hub's walls, not just Hub 1's", () => {
    expect(app()).toContain('const sneakerDisplayInfo = (p, s, outSize = false) => {');
    // The serving hub's OWN map. Not hub1DisplayUnits, and not a merge of all
    // three: a Hub 2 size marked by a Hub 1 slot would claim a wall that has
    // nothing to do with the shelf the pair would come off.
    // S70: still the serving hub's own map first; the extra sources are this
    // shop's side only (sectionMarkerUnits) and never feed the pull lane.
    expect(app()).toContain('servingMap: hub ? displayUnitsByHub[hub] : null,');
    expect(app()).not.toContain('sneakerServedByHub1(p, s) ? hub1DisplayUnits');
  });
  // ONE MAP PER GATED HUB, AND THE LIST IS NOT WRITTEN TWICE. The first cut
  // hardcoded hub1/hub2/hub3 and this pin held it byte-for-byte — which meant
  // it fenced a hub3 map that sneakerHubOf can never key into, because
  // gatedSneakerHub answers only from GATED_SNEAKER_HUBS (review, 2026-09-08).
  // The maps are derived from that constant now, so the marker can never be
  // wider — or narrower — than the availability lane it hangs off.
  it("…and the maps are derived from the sneaker gate, not from a list beside it", () => {
    expect(app()).toContain('GATED_SNEAKER_HUBS.map((h) => [h, displayUnitsByCell(displaySlotsLive, h)])');
    expect(app(), "a hardcoded hub map is back beside the derived one")
      .not.toMatch(/hub[123]: displayUnitsByCell\(displaySlotsLive/);
  });
  // THE RESIDUAL, PINNED SO IT CANNOT BE CLAIMED AWAY AGAIN. Pine's hub3 slots
  // draw no glyph, and the reason is upstream of anything the marker does:
  // hub3 is not in the sneaker gate, so no size ever resolves to it. The
  // commit that widened the marker said Pine was fixed; it was not. If hub3
  // is ever admitted to the gate this test goes red and the claim can be made.
  // It was admitted on 9 Nov 2026, and this test went red as promised: a Hub 3
  // size now resolves to hub3. Pine and Concrete still get no glyph, because
  // the screen builds no Hub 3 slot map and their devices have no slots feed.
  it("hub3 IS in the gate, so a Pine / Concrete size resolves to hub3 — and to nothing when Hub 3 is out of service", () => {
    expect(GATED_SNEAKER_HUBS).toEqual(["hub1", "hub2"]);
    const pineShoe = { id: "p3", category: "Footwear", productType: "sneaker" };
    expect(gatedSneakerHub(pineShoe, "hub3")).toBe("hub3");
    expect(resolveSneakerSourcing({
      product: pineShoe, taggedHub: gatedSneakerHub(pineShoe, "hub3"), size: "7",
      hubData: { hub3: { cells: { p3: { 7: { qty: 1 } } }, promised: {}, ready: true } },
    })).toEqual({ hub: "hub3", available: 1 });
    const off = normalizeNetwork({ locations: { hub3: { solve: true, autoRefill: "off" } } });
    expect(resolveSneakerSourcing({
      product: pineShoe, taggedHub: gatedSneakerHub(pineShoe, "hub3", off), size: "7", network: off,
      hubData: { hub1: { cells: {}, promised: {}, ready: true }, hub2: { cells: {}, promised: {}, ready: true } },
    }).hub).toBe(null);
  });
  // THE HALF THAT MAY NOT WIDEN. pendingDisplayPullsByCell is keyed
  // pid::sizeKey with NO hub term, so it may only be netted against a hub whose
  // lane actually raises those claims. The pull is charged at hub1, verified at
  // hub1 and netted at hub1 — and widening the marker must not be mistaken for
  // having widened this.
  it("the PULL lane is still Hub 1's alone", () => {
    expect(app()).toContain('const sneakerServedByHub1 = (p, s) => sneakerHubOf(p, s) === "hub1";');
    expect(app()).toContain('const hub1DisplayUnits = displayUnitsByHub.hub1;');
    // Its map reaches exactly one reader: the checkout pre-flight that verifies
    // a line already carrying displayPairRequest.
    const uses = (app().match(/hub1DisplayUnits\[/g) || []).length;
    expect(uses, "hub1DisplayUnits grew a second reader — check it is not the marker").toBe(1);
    expect(app()).toContain('const d = hub1DisplayUnits[promisedKey(item.product.id, item.size)];');
  });
  it("and the pull claim map is netted into Hub 1's availability and nowhere else", () => {
    expect(app()).toContain('mergePromised(hub1ReadyPromised, hub1PullPromised)');
    expect(app()).toContain('const sneakerPromisedMap = (hub) => (hub === "hub2" ? hub2ReadyPromised : hub1Promised);');
    // One call, and it is hub1's.
    expect((app().match(/pendingDisplayPullsByCell\(/g) || []).length).toBe(1);
  });
});

// ─── FENCE 3b: THE TILE AND THE ORDER LINE CANNOT DISAGREE (2026-09-06) ──────
// Once the sourcing hub became a stock question, there were two places that
// could answer it: the tile's gate and placeOrders. If those ever diverge, a
// size can be offered by one hub and the order placed against the other — the
// 2026-09-06 defect inverted, and silent. There is ONE answer, and placement
// reads it.
describe("stock-aware sourcing has exactly one answer", () => {
  it("placement routes through the same allocation the tile was gated on", () => {
    // ONE allocation of the cart, walked once (allocateSneakerCart, a pure
    // function with its own behavioural tests), read by both. The tile asks
    // "can I add one more?" and the checkout asks "where does THIS line come
    // from?" — different questions, the same walk, so they cannot disagree.
    // Keyed by the LINE OBJECT, so no index can drift out of step with it.
    expect(app()).toContain("const cartAllocation = useMemo(() => allocateSneakerCart({");
    expect(app()).toContain("(cartAllocation.hubOf.get(item) || computeHubForItem(item))");
    expect(app()).toContain("consumedByHub: cartAllocation.consumed.get(");
  });
  it("and there is exactly one call to the routing resolver in the file", () => {
    // resolveSneakerSourcing since 2026-09-06 — the routing and availability
    // answers merged into one call when the CART became part of the question
    // (they were two, and they disagreed). resolveSneakerSourcingHub is now a
    // wrapper over it and the screen no longer calls it at all. The fence is
    // unchanged in intent: exactly ONE place in this file decides the hub.
    // ONE call in this file — the tile's. The checkout's allocation moved into
    // availabilityCore as a pure function, which is why counting call sites is
    // a weak fence and this no longer pretends otherwise: the real invariant is
    // that BOTH read one allocation, and that is asserted above and covered
    // behaviourally in sourcingCart.test.js.
    expect((app().match(/resolveSneakerSourcing\(/g) || [])).toHaveLength(1);
    expect((app().match(/resolveSneakerSourcingHub\(/g) || [])).toHaveLength(0);
    expect(app()).toContain("const sneakerSourcing = (p, s) => resolveSneakerSourcing({");
  });
  it("computeHubForItem itself is untouched — it is still the TAG router", () => {
    // The stock-aware layer sits ON it, never inside it: hub3/Pine, clothing
    // and the display-refill patch at line ~11140 all still get the raw tag.
    expect(app()).toContain('return getProductHubs(item.product).find(h => h === "hub1" || h === "hub2") || "hub1";');
    // Sections: the non-Section-2 branch asks the registry (Pine → Hub 3).
    expect(app()).toContain('if (!onSection2Hubs) return placementHub(sectionNet, effectiveShop, item.product, () => null);');
  });
});

// ─── FENCE 4: ONE PATH, NOT THREE ────────────────────────────────────────────
describe("Hub 2 did not get its own code path", () => {
  it("there is no hub2-specific gate, predicate or note function", () => {
    const a = app();
    for (const forbidden of ["hub2SneakerOut", "sneakerOutHub2", "hub2Avail", "sneakerServedByHub2"]) {
      expect(a).not.toContain(forbidden);
    }
  });
  it("one sneakerOut, and it routes by hub name", () => {
    const a = app();
    expect(a).toContain("const sneakerOut = (p, s) => {");
    // It reads the resolver's OWN availability now rather than recomputing one
    // beside it — that recomputation is precisely how the cart came to be
    // subtracted against a hub chosen without it. Still one sneakerOut, still
    // indexed by hub NAME, which is what this fence is about.
    expect(a).toContain("const { hub, available } = sneakerSourcing(p, s);");
    expect(a).toContain('const sneakerCellsState = (hub) => (hub === "hub2" ? hub2CellsState : hub1CellsState);');
    expect(a).toContain('const sneakerPromisedMap = (hub) => (hub === "hub2" ? hub2ReadyPromised : hub1Promised);');
  });
  it("the gate never opens before that hub's own subtree has settled", () => {
    expect(app()).toContain("return !!hub && st.settled && !st.error;");
  });
  it("the ✕ note names the hub that refused, not a hard-coded Hub 1", () => {
    const a = app();
    expect(a).toContain('const hub = w?.hubLabel || "Hub 1";');
    expect(a).toContain("hubLabel: HUB_LABELS[hub] || hub,");
    expect(a).toContain("Size ${sz} isn't available at ${hub} right now");
  });
  it("a hub's own orders book its own cells and NOTHING books another hub's", () => {
    // Rewritten after review called the previous version tautological: it fed
    // each hub its own matching order and asserted both got the same number,
    // which cellAvailability (hub-less by signature) cannot fail. The real
    // question is CROSS-hub, so ask that: one hub1 order, and check what each
    // hub's map does with it. The fixture goes through decodeByProduct like
    // production, per hub2SneakerAvailability.test.js's own fixture rule.
    const PRODUCTS = { s1: SNEAKER };
    const cells = { s1: { [decodeSizeKey("8")]: { qty: 2 } } };
    const NOW = Date.parse("2026-09-05T10:05:00.000Z");
    const hub1Order = [{ status: "ready", productId: "s1", size: "8", hub: "hub1", readyAt: "2026-09-05T10:00:00.000Z" }];
    const atHub1 = readyPromisedByCell(hub1Order, "hub1", PRODUCTS, NOW);
    const atHub2 = readyPromisedByCell(hub1Order, "hub2", PRODUCTS, NOW);
    expect(cellAvailability({ cells, promised: atHub1, productId: "s1", size: "8" })).toBe(1);   // booked here
    expect(cellAvailability({ cells, promised: atHub2, productId: "s1", size: "8" })).toBe(2);   // not there
    // And the mirror, so neither direction is assumed from the other.
    const hub2Order = [{ ...hub1Order[0], hub: "hub2" }];
    expect(cellAvailability({ cells, promised: readyPromisedByCell(hub2Order, "hub2", PRODUCTS, NOW), productId: "s1", size: "8" })).toBe(1);
    expect(cellAvailability({ cells, promised: readyPromisedByCell(hub2Order, "hub1", PRODUCTS, NOW), productId: "s1", size: "8" })).toBe(2);
  });
});
