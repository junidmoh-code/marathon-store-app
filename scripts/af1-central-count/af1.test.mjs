// The AF1 correction against the fake RTDB, through the real applyMovementAdmin.
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { YL, WHITE, JAFER_RECEIVE_IDS, POS2_ADD_IDS, planCorrection } from "./core.mjs";
import { run, readState } from "./apply.mjs";

const require = createRequire(import.meta.url);
const { makeFakeDb } = require("../../functions/test/helpers/fake-rtdb.cjs");
const NOW = "2026-11-29T08:00:00.000Z";
const EXPECT = { branch: "c", gap: 75 - 121 };   // the dry run of world()
const c = (qty, v = 1) => ({ qty, v, mv: "m0", lastType: "received" });

// A small network shaped like the live one: Central holds Yellow Logo that is
// really White; Hub 1 holds the 3 genuine Yellow Logo pairs plus wrong ones.
function world({ centralWhite = { 3: c(11), 10: c(20) }, centralYl = { 3: c(9), 6: c(35) }, jaferType = "received" } = {}) {
  return {
    locations: { central: { name: "Central" }, hub1: { name: "Hub 1" }, hub3: { name: "Hub 3" }, concrete: { name: "Concrete" } },
    products: { [YL]: { name: "Nike Air Force 1 White Yellow Logo" }, [WHITE]: { name: "Nike Air Force 1 White" } },
    stock: {
      central: { [YL]: centralYl, [WHITE]: centralWhite },
      hub1: { [YL]: { 4: c(2), 5: c(2), 7: c(3) }, [WHITE]: { 4: c(2), 5: c(2) } },
      hub3: { [YL]: { 9: c(7), 5: c(3), 3: c(3) }, [WHITE]: { 5: c(3), 3: c(5), 9: c(3) } },
      concrete: { [WHITE]: { 5: c(6), 9: c(6) } },
    },
    stock_movements: {
      [JAFER_RECEIVE_IDS[0]]: { type: jaferType, productId: WHITE, to: "concrete", from: jaferType === "received" ? null : "central", size: "5", qty: 6 },
      [JAFER_RECEIVE_IDS[1]]: { type: jaferType, productId: WHITE, to: "concrete", from: jaferType === "received" ? null : "central", size: "9", qty: 6 },
      [POS2_ADD_IDS[0]]: { type: "adjustment", productId: WHITE, to: "hub3", size: "5", qty: 5 },
      [POS2_ADD_IDS[1]]: { type: "adjustment", productId: WHITE, to: "hub3", size: "5", qty: 1 },
      [POS2_ADD_IDS[2]]: { type: "adjustment", productId: WHITE, to: "hub3", size: "3", qty: 2 },
      [POS2_ADD_IDS[3]]: { type: "adjustment", productId: WHITE, to: "hub3", size: "9", qty: 7 },
      [POS2_ADD_IDS[4]]: { type: "adjustment", productId: WHITE, to: "hub1", size: "5", qty: 1 },
    },
    settings: { hubSneakerCount: { sessions: { central: { sessionId: "s1", openedAt: "2026-08-03" } } } },
  };
}
const q = (db, loc, pid, k) => db.state.root.stock?.[loc]?.[pid]?.[k]?.qty ?? 0;
const sumAll = (db) => Object.values(db.state.root.stock).reduce((a, l) => a + [YL, WHITE].reduce((b, p) => b + Object.entries(l[p] || {}).filter(([k]) => k !== "_meta").reduce((x, [, cell]) => x + (cell.qty || 0), 0), 0), 0);

describe("Central branch", () => {
  it("(c): any gap but 0 or a receive-booked 12 → nothing guessed, count card", async () => {
    const plan = planCorrection(await readState(makeFakeDb(world())));
    expect(plan.central).toMatchObject({ whiteBefore: 31, ylBefore: 44, whiteAfterMove: 75, gap: 75 - 121, branch: "c" });
    expect(plan.jaferRebook).toEqual([]);
  });
  it("(a): equal to 121 after the move → done", async () => {
    const plan = planCorrection(await readState(makeFakeDb(world({ centralWhite: { 3: c(70) }, centralYl: { 6: c(51) } }))));
    expect(plan.central.branch).toBe("a");
  });
  it("(b): exactly 12 over and Jafer's entry booked as receives → −12 at Central in his sizes", async () => {
    const plan = planCorrection(await readState(makeFakeDb(world({ centralWhite: { 5: c(40), 9: c(30) }, centralYl: { 6: c(63) } }))));
    expect(plan.central).toMatchObject({ gap: 12, branch: "b", whiteFinal: 121 });
    expect(plan.jaferRebook.map((d) => [d.size, d.qty])).toEqual([["5", 6], ["9", 6]]);
    expect(plan.totals.change).toBe(-16 - 12);
  });
  it("12 over but Jafer's entry was already a transfer → (c)", async () => {
    const plan = planCorrection(await readState(makeFakeDb(world({ centralWhite: { 5: c(40), 9: c(30) }, centralYl: { 6: c(63) }, jaferType: "transfer_in" }))));
    expect(plan.central.branch).toBe("c");
  });
});

describe("apply", () => {
  it("moves Yellow Logo onto White everywhere, keeps the 3 genuine pairs, reverses the 16, total −16", async () => {
    const db = makeFakeDb(world());
    const before = sumAll(db);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.applied).toBe(true);
    expect(r.verify).toMatchObject({ ok: true, problems: [], notes: [], centralYl: 0, change: -16 });
    expect(sumAll(db)).toBe(before - 16);
    // Central: all Yellow Logo onto White, same size.
    expect([q(db, "central", YL, "3"), q(db, "central", YL, "6")]).toEqual([0, 0]);
    expect([q(db, "central", WHITE, "3"), q(db, "central", WHITE, "6")]).toEqual([20, 35]);
    // Hub 1: genuine 4×1, 5×2 stay; the rest moves; the 2POS +1 on 5 comes off White.
    expect([q(db, "hub1", YL, "4"), q(db, "hub1", YL, "5"), q(db, "hub1", YL, "7")]).toEqual([1, 2, 0]);
    expect([q(db, "hub1", WHITE, "4"), q(db, "hub1", WHITE, "5"), q(db, "hub1", WHITE, "7")]).toEqual([3, 1, 3]);
    // Hub 3: each cell gets its Yellow Logo pairs, then loses what 2POS added (9: −7, 5: −6, 3: −2).
    expect([q(db, "hub3", WHITE, "9"), q(db, "hub3", WHITE, "5"), q(db, "hub3", WHITE, "3")]).toEqual([3, 0, 6]);
    // Concrete (Jafer) untouched in branch (c).
    expect(q(db, "concrete", WHITE, "5")).toBe(6);
    // Every write is a ledger row from the writer, with a reason.
    const rows = Object.entries(db.state.root.stock_movements).filter(([id]) => id.startsWith("af1fix20261129_"));
    expect(rows.length).toBe(r.written.length);
    expect(rows.every(([, m]) => m.type === "adjustment" && m.actor === "system:af1-correction-20261129" && m.reason && m.ts === NOW)).toBe(true);
  });

  it("a rerun writes nothing more (idempotent ids, plan now empty)", async () => {
    const db = makeFakeDb(world());
    await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    const snap = JSON.stringify(db.state.root.stock);
    const r2 = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r2.applied).toBe(true);
    expect(r2.written).toEqual([]);
    expect(JSON.stringify(db.state.root.stock)).toBe(snap);
  });

  it("a Yellow Logo cell that changed since the plan stops the run; a half-done pair is finished on rerun", async () => {
    const db = makeFakeDb(world());
    // Simulate a crash after the Yellow Logo leg of central/3: debit by hand through the writer.
    const { applyMovementAdmin } = require("../../functions/lib/admin-movement.cjs");
    await applyMovementAdmin(db, { type: "adjustment", from: "central", productId: YL, size: "3", qty: 9, movementId: "af1fix20261129_yl_central_3", actor: "x", reason: "t", expectQty: 9 }, { nowIso: NOW });
    const before = sumAll(db);
    expect(before).toBe(sumAll(makeFakeDb(world())) - 9);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.applied).toBe(true);
    expect(q(db, "central", WHITE, "3")).toBe(20);   // 11 + the 9 from the half-done pair
    expect(r.verify).toMatchObject({ ok: true, change: -16 });
    expect(sumAll(db)).toBe(sumAll(makeFakeDb(world())) - 16);
  });

  it("refuses to debit a cell that a sale changed between plan and write", async () => {
    const db = makeFakeDb(world());
    const racing = { ref(...a) {
      const real = db.ref(...a);
      if (a[0] !== `stock/central/${YL}/6`) return real;
      return { ...real, transaction: (fn) => { db.state.root.stock.central[YL][6].qty = 34; return real.transaction(fn); }, once: real.once.bind(real) };
    } };
    const r = await run(racing, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.applied).toBe("partial");
    expect(r.stoppedAt).toMatch(/Yellow Logo central 6/);
  });

  it("dry run writes nothing", async () => {
    const db = makeFakeDb(world());
    const snap = JSON.stringify(db.state.root);
    expect((await run(db, { apply: false, nowIso: NOW, log: () => {} })).dryRun).toBe(true);
    expect(JSON.stringify(db.state.root)).toBe(snap);
  });

  it("branch (c) stales a current count record for White at Central so the card asks again", async () => {
    const w = world();
    w.settings.hubSneakerCount.counted = { central: { s1: { [`${WHITE}::3`]: { actual: 11, at: 1 } } } };
    const db = makeFakeDb(w);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.staled).toEqual([`${WHITE}::3`]);
    expect(db.state.root.settings.hubSneakerCount.counted.central.s1[`${WHITE}::3`]).toMatchObject({ staleAt: NOW, staleDelta: 9 });
  });

  it("a 2POS row that is not the recorded increase on White blocks the whole run", async () => {
    const w = world();
    w.stock_movements[POS2_ADD_IDS[3]].productId = YL;
    const db = makeFakeDb(w);
    const snap = JSON.stringify(db.state.root);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.applied).toBe(false);
    expect(JSON.stringify(db.state.root)).toBe(snap);
  });

  it("refuses when Central moved since the dry run (branch or gap differs)", async () => {
    const db = makeFakeDb(world());
    const snap = JSON.stringify(db.state.root);
    const r = await run(db, { apply: true, nowIso: NOW, expect: { branch: "c", gap: -45 }, log: () => {} });
    expect(r.applied).toBe(false);
    expect(r.refused.join(" ")).toMatch(/moved since the dry run/);
    expect(JSON.stringify(db.state.root)).toBe(snap);
    expect((await run(db, { apply: true, nowIso: NOW, log: () => {} })).applied).toBe(false);   // no expectation named
  });

  it("finishes a debit whose cell landed but whose ledger row did not (crash in the writer)", async () => {
    const w = world();
    // The writer's own in-flight stamp: cell already debited 35 → 0, row missing.
    w.stock.central[YL][6] = { qty: 0, v: 2, mv: "af1fix20261129_yl_central_6", relMv: "af1fix20261129_yl_central_6", relBefore: 35, lastType: "adjustment" };
    const db = makeFakeDb(w);
    // The dry run in this state sees the 35 missing from Central.
    expect((await run(db, { apply: false, nowIso: NOW, log: () => {} })).plan.central.gap).toBe(75 - 35 - 121);
    // The apply first finishes the half-done pair (35 back onto White), then
    // the Central figure no longer matches that dry run, so it stops there.
    const r1 = await run(db, { apply: true, nowIso: NOW, expect: { branch: "c", gap: 75 - 35 - 121 }, log: () => {} });
    expect(r1.applied).toBe(false);
    expect(q(db, "central", WHITE, "6")).toBe(35);
    // A fresh dry run shows the true figure, and the apply then completes.
    expect((await run(db, { apply: false, nowIso: NOW, log: () => {} })).plan.central.gap).toBe(75 - 121);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.applied).toBe(true);
    expect(db.state.root.stock_movements.af1fix20261129_yl_central_6).toMatchObject({ qty: 35, from: "central", productId: YL });
    expect(q(db, "central", WHITE, "6")).toBe(35);
    expect(sumAll(db)).toBe(sumAll(makeFakeDb(world())) - 16);
  });

  it("a staff sale during the run is explained; verify stays ok", async () => {
    const db = makeFakeDb(world());
    let sold = false;
    const selling = { ref(...a) {
      const real = db.ref(...a);
      if (a[0] !== "locations" || sold) return real;
      return { ...real, once: async (e) => {
        if (db.state.root.stock_movements.af1fix20261129_white_central_3 && !sold) {
          sold = true;
          db.state.root.stock.hub1[WHITE][4].qty -= 1;
          db.state.root.stock_movements.sale1 = { type: "sold", productId: WHITE, from: "hub1", size: "4", qty: 1, ts: "2026-11-29T08:00:01.000Z" };
        }
        return real.once(e);
      } };
    } };
    // trigger the sale between apply and verify by reading locations again
    const r = await run(selling, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    await selling.ref("locations").once("value");
    const { verify } = await import("./apply.mjs");
    const v = await verify(db, { plan: r.plan, before: await (await import("./apply.mjs")).readState(makeFakeDb(world())), startedIso: NOW });
    expect(v.unexplained).toBe(0);
    expect(v.ok).toBe(true);
  });

  it("the count-card prefix read uses a real key range", async () => {
    const w = world();
    w.settings.hubSneakerCount.counted = { central: { s1: { [`${WHITE}::3`]: { actual: 11, at: 1 }, [`${WHITE}::10`]: { actual: 20, at: 1 }, ["p1777979694048::3"]: { actual: 1, at: 1 } } } };
    const db = makeFakeDb(w);
    const ranged = { ref(...a) {
      const real = db.ref(...a);
      return { ...real, orderByKey() {
        const r = {};
        const qy = { startAt(k) { r.s = k; return qy; }, endAt(k) { r.e = k; return qy; }, async once() {
          const v = (await real.once()).val() || {};
          const hit = Object.entries(v).filter(([k]) => k >= r.s && k <= r.e);
          return { val: () => (hit.length ? Object.fromEntries(hit) : null) };
        } };
        return qy;
      } };
    } };
    const { countCard } = await import("./apply.mjs");
    expect(Object.keys((await countCard(ranged)).records).sort()).toEqual([`${WHITE}::10`, `${WHITE}::3`]);
  });

  it("only a cell this run changed is staled on the count card", async () => {
    const w = world();
    w.settings.hubSneakerCount.counted = { central: { s1: { [`${WHITE}::10`]: { actual: 20, at: 1 } } } };
    const db = makeFakeDb(w);
    const r = await run(db, { apply: true, nowIso: NOW, expect: EXPECT, log: () => {} });
    expect(r.staled).toEqual([]);
    expect(db.state.root.settings.hubSneakerCount.counted.central.s1[`${WHITE}::10`].staleAt).toBeUndefined();
  });
});

