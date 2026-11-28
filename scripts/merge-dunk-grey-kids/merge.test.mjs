// The duplicate-dunk merge, end to end against the fake RTDB (real delete
// semantics: empty objects/arrays vanish) and the app's real performMerge.
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { KEEP_ID, REMOVE_ID, MERGE_NOTE, mapSizes, narrowDb } from "./core.mjs";
import { investigate } from "./investigate.mjs";
import { planFrom } from "./plan.mjs";
import { run } from "./apply.mjs";

const require = createRequire(import.meta.url);
const { makeFakeDb } = require("../../functions/test/helpers/fake-rtdb.cjs");

const NOW = Date.parse("2026-11-28T15:00:00.000Z");
const SIZES = ["24", "25", "26", "31", "32"];
const cell = (qty, v = 1) => ({ qty, v, mv: "m0", lastType: "received" });
const base = (over = {}) => ({
  locations: { central: { name: "Central" }, hub1: { name: "Hub 1" }, hub3: { name: "Hub 3" } },
  products: {
    [KEEP_ID]: { name: "Nike SB dunk low grey small", styleCode: "845013-100", styleCodeNormalised: "845013100", brand: "Nike", categoryKey: "kids-shoes", sizes: SIZES, barcodes: { 24: "00039616" } },
    [REMOVE_ID]: { name: "Nike dunk low  grey and white", brand: "Nike", categoryKey: "kids-shoes", sizes: SIZES, barcodes: { 24: "00040275", 31: "00040282" } },
  },
  style_code_index: { 845013100: { productId: KEEP_ID } },
  barcodes: {
    "00039616": { productId: KEEP_ID, size: "24" },
    "00040275": { productId: REMOVE_ID, size: "24" },
    "00040282": { productId: REMOVE_ID, size: "31" },
  },
  stock: {
    central: { [KEEP_ID]: { 31: cell(2), 32: cell(1) }, [REMOVE_ID]: { 24: cell(3), 25: cell(3), 31: cell(4), 32: cell(5) } },
    hub1: { [KEEP_ID]: { 24: cell(2) } },
    hub3: { [KEEP_ID]: { 26: cell(2) }, [REMOVE_ID]: { 24: cell(0, 0), 25: cell(0, 0) } },
  },
  stock_movements: {
    s1: { productId: KEEP_ID, type: "sold", qty: 1, size: "24", from: "hub1", ts: "2026-11-28T14:54:57.789Z" },
  },
  ...over,
});

describe("size map", () => {
  it("same labels map 1:1; any other label is left unmapped, never converted", () => {
    expect(mapSizes(["24", "25"], ["24", "25", "26"])).toEqual({ pairs: [{ from: "24", to: "24" }, { from: "25", to: "25" }], unmapped: [] });
    expect(mapSizes(["11C", "24"], ["24"]).unmapped).toEqual(["11C"]);
    expect(mapSizes(undefined, ["24"])).toEqual({ pairs: [], unmapped: [] }); // RTDB drops empty arrays
  });
});

describe("plan (dry run)", () => {
  it("transfers every duplicate unit into the original at the same location and keeps the total", async () => {
    const db = makeFakeDb(base());
    const { plan, safeToApply } = planFrom(await investigate(db));
    expect(safeToApply).toBe(true);
    expect(plan.totals).toMatchObject({ keepBefore: 7, removeBefore: 15, combinedBefore: 22, keepAfter: 22, combinedAfter: 22 });
    expect(plan.totalsUnchanged).toBe(true);
    expect(plan.rows.find((r) => r.loc === "central" && r.size === "31")).toMatchObject({ duplicateQty: 4, originalBefore: 2, originalAfter: 6, action: "transfer" });
    expect(plan.rows.filter((r) => r.loc === "hub3").every((r) => r.action === "empty-cell-dropped")).toBe(true);
  });

  it("an open refill request on the duplicate blocks the merge", async () => {
    const db = makeFakeDb(base({ refill_requests: { r1: { productId: REMOVE_ID, status: "open", size: "24", qty: 3, requestingLocation: "hub3" }, r2: { productId: REMOVE_ID, status: "fulfilled", size: "25" } } }));
    const out = planFrom(await investigate(db));
    expect(out.safeToApply).toBe(false);
    expect(out.blockers.join(" ")).toMatch(/1 open refill request/);
  });

  it("a size the original does not carry blocks the merge and is listed", async () => {
    const w = base();
    w.products[REMOVE_ID].sizes = [...SIZES, "11C"];
    w.stock.central[REMOVE_ID]["11C"] = cell(2);
    const out = planFrom(await investigate(makeFakeDb(w)));
    expect(out.safeToApply).toBe(false);
    expect(out.plan.unmappedHeld).toEqual([{ loc: "central", size: "11C", qty: 2 }]);
  });

  it("a duplicate carrying its own style code, or another category, is not merged", async () => {
    const w = base();
    w.products[REMOVE_ID].styleCodeNormalised = "DH9765001";
    w.products[REMOVE_ID].categoryKey = "sneakers";
    const out = planFrom(await investigate(makeFakeDb(w)));
    expect(out.safeToApply).toBe(false);
    expect(out.blockers.join(" ")).toMatch(/style code.*different shoe/);
    expect(out.blockers.join(" ")).toMatch(/Different categories/);
  });

  it("a cell counted under the original (a write-off, total would drop) blocks the merge", async () => {
    const w = base({ settings: { hubSneakerCount: { sessions: { central: { sessionId: "s1" } }, counted: { central: { s1: { [`${KEEP_ID}::31`]: { at: 1 } } } } } } });
    const out = planFrom(await investigate(makeFakeDb(w)));
    expect(out.plan.countedRemovals.map((r) => r.size)).toEqual(["31"]);
    expect(out.plan.totalsUnchanged).toBe(false);
    expect(out.safeToApply).toBe(false);
  });
});

// The fake's orderByKey() ignores startAt/endAt; real RTDB honours them. This
// wrapper applies the real inclusive key range, so a prefix query whose upper
// bound is wrong (e.g. endAt without the \uf8ff suffix) finds nothing here too.
function ranged(db) {
  return { ref(p = "") {
    const real = db.ref(p);
    return { ...real, orderByKey() {
      const r = {};
      const q = { startAt(k) { r.s = k; return q; }, endAt(k) { r.e = k; return q; }, async once() {
        const v = (await real.once()).val() || {};
        const hit = Object.entries(v).filter(([k]) => (r.s === undefined || k >= r.s) && (r.e === undefined || k <= r.e));
        return { val: () => (hit.length ? Object.fromEntries(hit) : null) };
      } };
      return q;
    } };
  } };
}

describe("prefix reads (real key-range semantics)", () => {
  it("finds a display-register slot and a count record under the duplicate/original by prefix", async () => {
    const w = base({ settings: { hubSneakerCount: {
      sessions: { central: { sessionId: "s1" } },
      counted: { central: { s1: { [`${KEEP_ID}::31`]: { at: 1 }, [`${REMOVE_ID}::25`]: { at: 1 } } } },
      register: { hub3: { [`${REMOVE_ID}__24`]: { at: 1 }, [`${KEEP_ID}__26`]: { at: 1 } } },
    } } });
    const inv = await investigate(ranged(makeFakeDb(w)));
    expect(inv.refs.displayRegister).toEqual([`hub3/${REMOVE_ID}__24`]);
    expect(inv.refs.countedRecords).toEqual([`central/s1/${REMOVE_ID}::25`]);
    const out = planFrom(inv);
    expect(out.plan.countedRemovals.map((r) => r.size)).toEqual(["31"]);
    expect(out.safeToApply).toBe(false);
  });
});

describe("apply", () => {
  it("refuses when a request on the duplicate opens between the plan and the merge", async () => {
    const db = makeFakeDb(base());
    let reads = 0;
    const racing = { ref(p = "") {
      const real = db.ref(p);
      if (p !== "refill_requests") return real;
      return { ...real, orderByChild(f) { const q = real.orderByChild(f); return { equalTo(v) { return { async once() {
        reads += 1;
        if (reads === 2) db.state.root.refill_requests = { late: { productId: REMOVE_ID, status: "open", size: "24", qty: 1 } };
        return q.equalTo(v).once();
      } }; } }; } };
    } };
    const before = JSON.stringify(db.state.root.stock);
    const r = await run(racing, { apply: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(false);
    expect(r.refused.join(" ")).toMatch(/changed during preparation \(1 open, 0 planned\)/);
    expect(JSON.stringify(db.state.root.stock)).toBe(before);
  });

  it("refuses — and writes nothing — while a blocker stands", async () => {
    const w = base({ refill_requests: { r1: { productId: REMOVE_ID, status: "open", size: "24", qty: 3 } } });
    const db = makeFakeDb(w);
    const before = JSON.stringify(db.state.root);
    const r = await run(db, { apply: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(false);
    expect(JSON.stringify(db.state.root)).toBe(before);
  });

  it("dry run writes nothing", async () => {
    const db = makeFakeDb(base());
    const before = JSON.stringify(db.state.root);
    expect((await run(db, { apply: false, nowMs: NOW, log: () => {} })).dryRun).toBe(true);
    expect(JSON.stringify(db.state.root)).toBe(before);
  });

  it("merges through the app's own performMerge, with the note on every movement, and verifies", async () => {
    const db = makeFakeDb(base());
    const r = await run(db, { apply: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(true);
    expect(r.verify).toMatchObject({ ok: true, problems: [] });
    const root = db.state.root;
    expect(root.stock.central[KEEP_ID]).toMatchObject({ 24: { qty: 3, v: 0 }, 25: { qty: 3 }, 31: { qty: 6, v: 2 }, 32: { qty: 6 } });
    // The duplicate's nodes are gone everywhere — the empty hub3 husk too.
    expect(root.stock.central[REMOVE_ID]).toBeUndefined();
    expect(root.stock.hub3[REMOVE_ID]).toBeUndefined();
    expect(root.stock.hub3[KEEP_ID]).toEqual({ 26: cell(2) });
    expect(root.products[REMOVE_ID].mergedInto).toBe(KEEP_ID);
    expect(root.products[KEEP_ID].styleCodeNormalised).toBe("845013100");
    expect(root.barcodes["00040275"].productId).toBe(KEEP_ID);
    expect(root.barcodes["00040282"].productId).toBe(KEEP_ID);
    const merges = Object.values(root.stock_movements).filter((m) => m.link?.mergeId);
    expect(merges).toHaveLength(8);
    expect(merges.every((m) => m.reason === "product_merge" && m.note === MERGE_NOTE)).toBe(true);
    const sumKeep = Object.values(root.stock).reduce((t, l) => t + Object.values(l[KEEP_ID] || {}).reduce((a, c) => a + c.qty, 0), 0);
    expect(sumKeep).toBe(22);
  });

  it("never reads /barcodes or /style_code_index whole", async () => {
    const db = makeFakeDb(base());
    const guarded = {
      ref(p = "") {
        const real = db.ref(p);
        if (p === "barcodes" || p === "style_code_index") {
          return { ...real, get: () => { throw new Error(`whole read of ${p}`); }, once: () => { throw new Error(`whole read of ${p}`); }, orderByChild: real.orderByChild };
        }
        return real;
      },
    };
    const nd = narrowDb(guarded, { loserId: REMOVE_ID, barcodeCodes: ["00040275", "00040282"], note: "n" });
    expect(Object.keys((await nd.ref("barcodes").get()).val())).toEqual(["00040275", "00040282"]);
    expect((await nd.ref("style_code_index").get()).val()).toBeNull();
  });
});

describe("apply with --repoint-requests (Junid, 28 Nov 2026)", () => {
  const reqs = () => ({
    r1: { productId: REMOVE_ID, status: "open", size: "24", qty: 3, requestingLocation: "hub3", stamps: { a: { action: "raise", personName: "Jafer" } } },
    r2: { productId: REMOVE_ID, status: "open", size: "31", qty: 1, requestingLocation: "hub1" },
    done: { productId: REMOVE_ID, status: "fulfilled", size: "25", qty: 1, requestingLocation: "hub3" },
  });

  it("moves the open requests to the original in the merge's own update, and nothing else about them", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const r = await run(db, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(true);
    expect(r.verify).toMatchObject({ ok: true, problems: [], originalTotal: 22 });
    expect(r.repointed).toEqual(["r1", "r2"]);
    const rr = db.state.root.refill_requests;
    expect(rr.r1).toMatchObject({ productId: KEEP_ID, status: "open", size: "24", qty: 3, requestingLocation: "hub3" });
    expect(rr.r1.repointedFrom).toMatchObject({ productId: REMOVE_ID, atMs: NOW, mergeId: r.result.mergeId, note: MERGE_NOTE });
    expect(Object.values(rr.r1.stamps).map((x) => x.action)).toEqual(["raise", "merge-repoint"]);
    expect(rr.done.productId).toBe(REMOVE_ID); // closed history is left alone
    // The pairs they ask for now sit in the original's Central cells.
    expect(db.state.root.stock.central[KEEP_ID][24].qty).toBe(3);
  });

  it("without the flag, the same open requests still refuse the merge", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const before = JSON.stringify(db.state.root);
    expect((await run(db, { apply: true, nowMs: NOW, log: () => {} })).applied).toBe(false);
    expect(JSON.stringify(db.state.root)).toBe(before);
  });

  it("a partly sent request is never re-pointed automatically", async () => {
    const w = base({ refill_requests: { r1: { productId: REMOVE_ID, status: "open", size: "24", qty: 3, sentQty: 1 } } });
    const db = makeFakeDb(w);
    const r = await run(db, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(false);
    expect(r.refused.join(" ")).toMatch(/partly sent/);
  });

  it("a request sent while the merge is prepared aborts the whole merge: no stock moves, no request moves", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const keyReads = {};
    const racing = { ref(p = "") {
      const real = db.ref(p);
      if (!/^refill_requests\/r\d$/.test(p)) return real;
      return { ...real, async once(e) {
        keyReads[p] = (keyReads[p] || 0) + 1;
        if (p === "refill_requests/r2") db.state.root.refill_requests.r2.sentQty = 1;
        return real.once(e);
      } };
    } };
    const before = JSON.stringify(db.state.root.stock);
    const r = await run(racing, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(false);
    expect(r.refused.join(" ")).toMatch(/r2 changed/);
    expect(JSON.stringify(db.state.root.stock)).toBe(before);
    expect(db.state.root.refill_requests.r1.productId).toBe(REMOVE_ID);
    expect(db.state.root.products[REMOVE_ID].mergedInto).toBeUndefined();
  });

  it("finds a printed-label barcode row missing from the duplicate's own map, and repoints it", async () => {
    const w = base();
    w.barcodes["00040290"] = { productId: REMOVE_ID, size: "25" };   // printed label, not in the map
    w.barcodes["00099999"] = { productId: REMOVE_ID, size: "26" };   // far outside the range: not read
    const inv = await investigate(ranged(makeFakeDb(w)));
    expect(Object.keys(inv.refs.barcodeRows).sort()).toEqual(["00040275", "00040282", "00040290"]);
    const db = makeFakeDb(w);
    const r = await run(db, { apply: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(true);
    expect(db.state.root.barcodes["00040290"].productId).toBe(KEEP_ID);
  });

  it("a sale on the original during the run is reported as a note, not a failed merge", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const selling = { ref(p = "") {
      const real = db.ref(p);
      if (p !== `products/${REMOVE_ID}/mergedInto`) return real;
      return { ...real, async once(e) { db.state.root.stock.hub1[KEEP_ID][24].qty -= 1; return real.once(e); } };
    } };
    const r = await run(selling, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.verify.ok).toBe(true);
    expect(r.verify).toMatchObject({ originalTotal: 21, expectedTotal: 22 });
    expect(r.verify.totalNote).toMatch(/holds 21 in all, expected 22/);
  });

  it("no request read lands between the merge's stock fences and its commit", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const log = [];
    const watched = { ref(p = "") {
      const real = db.ref(p);
      const wrap = { ...real, async once(e) { log.push(`read ${p}`); return real.once(e); }, async get() { log.push(`read ${p}`); return real.get ? real.get() : real.once("value"); } };
      if (p === "") wrap.update = async (u) => { log.push("commit"); return real.update(u); };
      return wrap;
    } };
    const r = await run(watched, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.applied).toBe(true);
    const commit = log.indexOf("commit");
    const lastRequestRead = log.slice(0, commit).map((x, i) => [x, i]).filter(([x]) => x.startsWith("read refill_requests/")).pop()[1];
    const lastStockRead = log.slice(0, commit).map((x, i) => [x, i]).filter(([x]) => x.startsWith("read stock/")).pop()[1];
    expect(lastRequestRead).toBeLessThan(lastStockRead);
  });

  it("a sale on a transferred cell after the commit is a note, not a failure", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const selling = { ref(p = "") {
      const real = db.ref(p);
      if (p !== `stock/central/${KEEP_ID}/31`) return real;
      return { ...real, async once(e) { if (db.state.root.products[REMOVE_ID].mergedInto) db.state.root.stock.central[KEEP_ID][31].qty = 5; return real.once(e); } };
    } };
    const r = await run(selling, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.verify.ok).toBe(true);
    expect(r.verify.notes.join(" ")).toMatch(/central 31: original holds 5, plan said 6/);
  });

  it("the post-commit sweep moves a clean late request and leaves a partly sent one", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const late = { ref(p = "") {
      const real = db.ref(p);
      if (p !== "") return real;
      return { ...real, async update(u) {
        const out = await real.update(u);
        if (Object.keys(u).some((k) => k.startsWith("product_merges/"))) {
          Object.assign(db.state.root.refill_requests, {
            l1: { productId: REMOVE_ID, status: "open", size: "25", qty: 1 },
            l2: { productId: REMOVE_ID, status: "open", size: "26", qty: 2, sentQty: 1 },
          });
        }
        return out;
      } };
    } };
    const r = await run(late, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.lateRepointed).toEqual(["l1"]);
    expect(r.lateLeft).toEqual(["l2"]);
    expect(db.state.root.refill_requests.l1.productId).toBe(KEEP_ID);
    expect(db.state.root.refill_requests.l2.productId).toBe(REMOVE_ID);
    expect(r.verify.ok).toBe(false); // l2 still names the duplicate: the operator must look
  });

  it("never asks for db.ref(\"\") — the Admin SDK refuses an empty path (live run, 28 Nov 2026)", async () => {
    const db = makeFakeDb(base({ refill_requests: reqs() }));
    const strict = { ref(...a) {
      if (a.length && a[0] === "") throw new Error('child failed: path argument was an invalid path = "".');
      return db.ref(...a);
    } };
    const r = await run(strict, { apply: true, repointRequests: true, nowMs: NOW, log: () => {} });
    expect(r.refused).toBeUndefined();
    expect(r.applied).toBe(true);
    expect(r.verify.ok).toBe(true);
  });
});

