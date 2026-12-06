// ─── THE ONE LIST, RENDERED FOR REAL (owner spec 2026-08-08) ─────────────────
// refillQueueCore.test.js pins the pure bridge; this renders the actual
// component, because every directive here is a WIRING claim:
//
//   1. A former hold is an ORDINARY request line — no badge, no order number,
//      no customer name, nothing marking it. The worked example is built
//      verbatim: Adidas Adi 2000 White Grey, size 5 from a sale and size 7
//      from a hold, two identical lines in one list.
//   2. Every row has the SAME actions with the SAME wording — Fulfil and
//      Out of Stock — whatever raised it. The old "Transfer N units to Hub"
//      button is gone.
//   3. Release windows gate EVERYTHING: a clothing sale cell waits for the
//      next window exactly like a sneaker request. No category, no origin
//      exempt. The admin early-release override survives, requests only.
//   4. The page is quiet: ONE status line, and none of the old chrome.
//
// Fixed clock: serverNowMs = 2026-08-07T10:00:00Z = 12:00 SA. Default windows
// 06:00/14:00 SA → last release 04:00Z, next 14:00 SA.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import React from "react";
import TestRenderer, { act } from "react-test-renderer";

const NOW = Date.parse("2026-08-07T10:00:00.000Z");

const paths = {};   // onValue subscriptions
const gets = {};    // one-shot get() reads
const rejects = new Set();   // paths whose get() fails (offline simulation)
const updateMock = vi.fn(() => Promise.resolve());
// runTransaction, modelled on the real client: the FIRST pass sees the cold
// local cache (null); a null answer is a probe that fails the server's
// compare, so the body re-runs against the true node. undefined = abort.
const txnWrites = [];
const txnMock = vi.fn(async (r, fn) => {
  const id = r.path.split("/")[1];
  const server = paths["refill_requests"]?.[id] ?? null;
  let next = fn(null);
  if (next === null && server !== null) next = fn(JSON.parse(JSON.stringify(server)));
  if (next === undefined) return { committed: false, snapshot: { val: () => server } };
  txnWrites.push({ path: r.path, value: next });
  return { committed: true, snapshot: { val: () => next } };
});
vi.mock("firebase/database", () => ({
  ref: (_db, path) => ({ path }),
  onValue: (r, cb) => { cb({ val: () => paths[r.path] ?? null }); return () => {}; },
  update: (...a) => updateMock(...a),
  runTransaction: (...a) => txnMock(...a),
  serverTimestamp: () => ({ ".sv": "timestamp" }),
  get: (r) => rejects.has(r.path) ? Promise.reject(new Error("offline")) : Promise.resolve({ val: () => gets[r.path] ?? null }),
  // The per-device reject log (src/device/rejectCount.js).
  push: (...a) => pushMock(...a),
  set: () => Promise.resolve(),
  increment: (n) => ({ increment: n }),
}));
const pushMock = vi.fn(() => Promise.resolve());
vi.mock("firebase/auth", () => ({ onAuthStateChanged: (_a, cb) => { cb({ uid: "u1" }); return () => {}; } }));
vi.mock("../../firebase", () => ({ database: {}, auth: { currentUser: { uid: "u1" } } }));
const perm = { permRecord: { stockRole: "warehouse" }, isSuperAdmin: false };
vi.mock("../PermissionsContext", () => ({ usePermissions: () => ({ ...perm }) }));
const applyMovementMock = vi.fn(() => Promise.resolve({ ok: true }));
vi.mock("./applyMovement", () => ({ applyMovement: (...a) => applyMovementMock(...a) }));
vi.mock("../../utils/serverTime", () => ({ serverNowIso: () => new Date(NOW).toISOString(), serverNowMs: () => NOW }));
// These cases exercise the SALE-ROW machinery (Fulfil / Out of Stock on a
// sale line, release windows over sale cells). Sale-raised requests are OFF
// live (config/saleRaisedRequests.js, Junid 24 Oct) — the machinery stays for
// the day they are switched back on, so it is tested with the switch ON here.
// saleRaisedOff.render.test.jsx pins the live setting: no sale row is work.
vi.mock("../../config/saleRaisedRequests", () => ({ SALE_RAISED_REQUESTS: true }));

const { default: RefillQueue } = await import("./RefillQueue.jsx");
const { pendingSaleRows } = await import("./refillQueueCore.js");
const { setDeviceGatesForTest } = await import("../../device/deviceGatesSwitch.js");
const { setDeviceIdentity } = await import("../../device/enrolment.js");

// 05:00 SA — before the 06:00 release → pickable. 07:00+ SA — waiting for 14:00.
const RELEASED_AT = "2026-08-07T03:00:00.000Z";
const WAITING_AT = "2026-08-07T05:00:00.000Z";

const PRODUCTS = [
  { id: "adi", name: "Adidas Adi 2000 White Grey", photoUrl: null },
  { id: "boot", name: "Timberland Premium 6-Inch Wheat", photoUrl: null },
  { id: "cap", name: "New Era 9Forty Navy", photoUrl: null },
  { id: "tee", name: "Essentials Tee Olive", photoUrl: null },
];

const fulfilCtx = {
  canTransfer: true, actorRole: "warehouse", locationsReg: undefined,
  knownLoc: () => true,
  resolveId: (p) => p.productId || null,
};

// The worked example's sale half + a WAITING clothing sale cell, built through
// the REAL bridge so the row shape can never drift from production.
function saleRowsFixture() {
  return pendingSaleRows({
    counts: {
      adi: { productName: "Adidas Adi 2000 White Grey", productId: "adi", nameKey: "adidas_adi_2000_white_grey", photo: "", photoUrl: null, sizes: { 5: 1 } },
      tee: { productName: "Essentials Tee Olive", productId: "tee", nameKey: "essentials_tee_olive", photo: "", photoUrl: null, sizes: { L: 1 } },
    },
    responses: {}, progress: {}, date: "2026-08-07",
    tsBySize: { adi: { 5: Date.parse(RELEASED_AT) }, tee: { L: Date.parse("2026-08-07T05:30:00.000Z") } },
    fallbackMs: Date.parse("2026-08-06T22:00:00.000Z"),
  });
}

const textOf = (n) => {
  if (n == null || n === false) return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  return textOf(n.children);
};
const buttonsOf = (tree, label) =>
  tree.root.findAll((n) => n.type === "button" && textOf(n.props.children).trim() === label);
const sizeLineOf = (tree, size, origin) =>
  tree.root.findAll((n) => n.props && n.props["data-size"] === size && n.props["data-origin"] === origin)[0];
const rowLineOf = (tree, rowKey) =>
  tree.root.findAll((n) => n.props && n.props["data-row"] === rowKey)[0];
const lineButton = (line, label) =>
  line.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).trim() === label);
function renderQueue(props = {}) {
  let tree;
  act(() => {
    tree = TestRenderer.create(
      <RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} saleRows={saleRowsFixture()} {...props} />
    );
  });
  return tree;
}
function renderText(props = {}) {
  const tree = renderQueue(props);
  const text = textOf(tree.toJSON());
  tree.unmount();
  return text;
}

beforeEach(() => {
  for (const k of Object.keys(paths)) delete paths[k];
  for (const k of Object.keys(gets)) delete gets[k];
  updateMock.mockClear(); txnMock.mockClear(); txnWrites.length = 0;
  applyMovementMock.mockClear();
  rejects.clear();
  perm.permRecord = { stockRole: "warehouse" };
  perm.isSuperAdmin = false;
  paths["refill_requests"] = {
    // The worked example's hold half: size 7 raised by a customer hold. The
    // stamp and order id are IN THE DATA — the row must show none of it.
    holdreq: { productId: "adi", size: "7", qty: 1, requestingLocation: "hub1", status: "open",
               createdAt: RELEASED_AT,
               createdFrom: { manual: true, source: "central", via: "on_hold", orderId: "042", orderDate: "2026-08-07" } },
    // An engine request, released.
    bootreq: { productId: "boot", size: "7", qty: 2, requestingLocation: "hub1", status: "open",
               createdAt: RELEASED_AT, createdFrom: { engine: true, source: "central" } },
    // A sneaker request raised AFTER the 06:00 release → waiting.
    capreq: { productId: "cap", size: "M", qty: 1, requestingLocation: "hub1", status: "open",
              createdAt: WAITING_AT, createdFrom: { manual: true, source: "central", via: "missing_sneakers" } },
  };
  paths["stock/hub1"] = null;
  paths["refill_engine/open"] = null;
  paths["config/refillEngine"] = null;   // absent → default 06:00/14:00
  gets["refill_requests/holdreq"] = paths["refill_requests"].holdreq;
  gets["refill_requests/bootreq"] = paths["refill_requests"].bootreq;
  gets["stock/central/adi/7"] = { qty: 3 };
  gets["stock/central/adi/5"] = { qty: 2 };
  gets["stock/central/boot/7"] = { qty: 5 };
});

describe("1 · a former hold is an ordinary request line — the worked example, exactly", () => {
  it("size 5 (sale) and size 7 (hold) are two ordinary lines INSIDE ONE CARD of the same product", () => {
    const tree = renderQueue();
    const out = textOf(tree.toJSON());
    // ONE box per product (owner correction 2026-08-08) — the name renders once
    expect(out.match(/Adidas Adi 2000 White Grey/g)).toHaveLength(1);
    // …and both size lines live inside it, indistinguishable by origin
    expect(sizeLineOf(tree, "5", "sale")).toBeTruthy();
    expect(sizeLineOf(tree, "7", "request")).toBeTruthy();
    // every size line carries the SAME actions; the engine row too (3 lines total)
    expect(buttonsOf(tree, "Fulfil")).toHaveLength(3);
    expect(buttonsOf(tree, "Out of Stock")).toHaveLength(3);
    tree.unmount();
  });

  it("sizes of one product NEVER split into separate boxes; different products get their own", () => {
    const tree = renderQueue();
    // two products on screen (adi grouped incl. both origins, boot) → exactly 2 cards
    const cards = tree.root.findAll((n) =>
      n.type === "div" && n.props.style?.background === "rgba(4,5,10,1)" &&
      n.children.some?.(() => true) && textOf(n.children).includes("size"));
    const cardTexts = cards.map((c) => textOf(c.children));
    expect(cardTexts.filter((t) => t.includes("Adidas Adi 2000 White Grey"))).toHaveLength(1);
    expect(cardTexts.filter((t) => t.includes("Timberland"))).toHaveLength(1);
    tree.unmount();
  });

  it("NOTHING marks the hold: no badge, no order number, no customer name, no hold wording", () => {
    const out = renderText();
    expect(out).not.toContain("CUSTOMER HOLD");
    expect(out).not.toContain("#042");
    expect(out).not.toContain("042");
    expect(out).not.toContain("Customer waiting");
    expect(out).not.toMatch(/on hold/i);
    expect(out).not.toMatch(/\bheld\b/i);
  });

  it("the queue renders NO customer-notification path — fulfil moves stock, nothing messages anyone", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(new URL("./RefillQueue.jsx", import.meta.url), "utf8");
    for (const banned of ["sendWhatsApp", "whatsapp", "order_tomorrow", "order_ready", "notifyCustomer", "customerPhone"]) {
      expect(src.toLowerCase()).not.toContain(banned.toLowerCase());
    }
  });
});

describe("2 · one list, one design — identical rows, identical actions, identical wording", () => {
  it("the old per-origin buttons are gone: no 'Transfer N units to Hub', no reject-✕ footer", () => {
    const tree = renderQueue();
    const labels = tree.root.findAll((n) => n.type === "button").map((n) => textOf(n.props.children));
    expect(labels.find((l) => /Transfer \d+ unit/.test(l))).toBeUndefined();
    expect(labels.find((l) => l.includes("Reject request"))).toBeUndefined();
    expect(labels.find((l) => l.includes("Available"))).toBeUndefined();   // resolvable rows all say Fulfil
    tree.unmount();
  });

  it("Fulfil on a REQUEST row keeps the exact movement contract (central, auto_refill reason, rrf_ id)", async () => {
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});   // panel loads availability
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    expect(confirm).toBeTruthy();
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();

    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    expect(applyMovementMock.mock.calls[0][0]).toEqual({
      type: "transfer_out", productId: "boot", size: "7", qty: 2,
      from: "central", to: "hub1", actorRole: "warehouse",
      reason: "hub1_auto_refill",
      movementId: "rrf_bootreq",
      link: { refillId: "bootreq" },
    });
    // and the request is marked fulfilled in the same breath
    const patch = updateMock.mock.calls.at(-1)[1];
    expect(patch["refill_requests/bootreq/status"]).toBe("fulfilled");
    expect(patch["refill_requests/bootreq/fulfilledBy"]).toEqual({ movementId: "rrf_bootreq", qty: 2 });
    expect(patch["refill_requests/bootreq/resolvedBy"]).toBe("u1");
  });

  it("Fulfil CLAIMS the request before it moves stock, and the fulfil write ends the claim (a scan between the two cannot touch it)", async () => {
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();
    const claimIdx = txnMock.mock.calls.findIndex(([r]) => r.path === "refill_requests/bootreq");
    expect(claimIdx, "a claim transaction on the request").toBeGreaterThanOrEqual(0);
    const claimWrite = txnWrites.find((w) => w.path === "refill_requests/bootreq" && w.value?.picking);
    expect(claimWrite.value.picking).toMatchObject({ atMs: { ".sv": "timestamp" }, movementId: "rrf_bootreq", by: "u1" });
    expect(typeof claimWrite.value.picking.token).toBe("string");
    expect(txnMock.mock.invocationCallOrder[claimIdx]).toBeLessThan(applyMovementMock.mock.invocationCallOrder[0]);
    const patch = updateMock.mock.calls.at(-1)[1];
    expect(patch["refill_requests/bootreq/status"]).toBe("fulfilled");
    expect(patch).toHaveProperty("refill_requests/bootreq/picking", null);
  });

  it("another device's fresh claim stops Fulfil before any stock moves", async () => {
    paths["refill_requests"].bootreq = { ...paths["refill_requests"].bootreq, picking: { atMs: NOW - 1000, movementId: "rrf_bootreq_9", by: "u2" } };
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    expect(applyMovementMock).not.toHaveBeenCalled();
    expect(textOf(tree.root.children)).toMatch(/being picked on another device/);
    tree.unmount();
  });

  it("re-validates against the CLAIMED row: a resize that landed before the claim caps what moves", async () => {
    // the list and the live read say 2; a scan resized it to 1 just before the claim landed
    const before = paths["refill_requests"].bootreq;
    paths["refill_requests"].bootreq = { ...before, qty: 2 };
    gets["refill_requests/bootreq"] = { ...before, qty: 2 };
    txnMock.mockImplementationOnce(async (r, fn) => {
      const server = { ...before, qty: 1 };
      let next = fn(null);
      if (next === null) next = fn(JSON.parse(JSON.stringify(server)));
      if (next === undefined) return { committed: false, snapshot: { val: () => server } };
      txnWrites.push({ path: r.path, value: next });
      return { committed: true, snapshot: { val: () => next } };
    });
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();
    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    expect(applyMovementMock.mock.calls[0][0].qty, "the claimed row asks 1 — never the 2 the earlier read saw").toBe(1);
  });

  it("a failed movement releases the claim it took", async () => {
    applyMovementMock.mockImplementationOnce(() => Promise.resolve({ ok: false, reason: "boom" }));
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();
    expect(txnMock.mock.calls.some(([r]) => r.path === "refill_requests/bootreq/picking")).toBe(true);
  });

  it("Fulfil on a SALE row keeps the Source contract (picked warehouse, source_refill, seeded id)", async () => {
    const onSaleProgress = vi.fn();
    const tree = renderQueue({ onSaleProgress });
    const fulfilBtn = lineButton(sizeLineOf(tree, "5", "sale"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();

    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    const mv = applyMovementMock.mock.calls[0][0];
    expect(mv.type).toBe("transfer_out");
    expect(mv.reason).toBe("source_refill");
    expect(mv.allowNegative).toBe(true);
    expect(mv.to).toBe("hub1");
    expect(mv.movementId).toBe("srcful_2026-08-07_adi_5_0");
    expect(onSaleProgress).toHaveBeenCalledWith(expect.objectContaining({ key: "adi", size: "5" }), 1, true,
      expect.objectContaining({ counted: true }));
  });

  it("PARTIAL FULFIL deducts the sent tranche — ask ×2, send 1, ×1 stays open (owner correction)", async () => {
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});   // panel loads availability (5 counted at Central)
    // stepper down from the default full ask (2) to 1
    const minus = tree.root.findAll((n) => n.type === "button" && textOf(n.props.children) === "−")[0];
    await act(async () => { minus.props.onClick(); });
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();

    // one unit moved, under the historic bare id (first tranche)
    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    expect(applyMovementMock.mock.calls[0][0]).toMatchObject({ qty: 1, movementId: "rrf_bootreq" });
    // the request is NOT fulfilled — the remainder is deducted and stays open
    const patch = updateMock.mock.calls.at(-1)[1];
    expect(patch["refill_requests/bootreq/qty"]).toBe(1);
    expect(patch["refill_requests/bootreq/sentQty"]).toBe(1);
    expect(Object.keys(patch).find((k) => k.includes("/status"))).toBeUndefined();
  });

  it("the SECOND tranche gets its own idempotent movement id and closes the request with the true total", async () => {
    // the live record already carries the first tranche: 1 of the original 2 sent
    paths["refill_requests"].bootreq = { ...paths["refill_requests"].bootreq, qty: 1, sentQty: 1 };
    gets["refill_requests/bootreq"] = paths["refill_requests"].bootreq;
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();

    // a FRESH id — the bare rrf_ id already names tranche one; reusing it would
    // make applyMovement swallow this send as a duplicate
    expect(applyMovementMock.mock.calls[0][0]).toMatchObject({ qty: 1, movementId: "rrf_bootreq_1" });
    const patch = updateMock.mock.calls.at(-1)[1];
    expect(patch["refill_requests/bootreq/status"]).toBe("fulfilled");
    expect(patch["refill_requests/bootreq/fulfilledBy"]).toEqual({ movementId: "rrf_bootreq_1", qty: 1, totalQty: 2 });
  });

  it("a FAILED live read aborts the send — never a guessed tranche id (CodeRabbit, PR #338)", async () => {
    rejects.add("refill_requests/bootreq");
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    const out = textOf(tree.toJSON());
    tree.unmount();
    expect(applyMovementMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(out).toContain("Nothing was sent");
  });

  it("a RETRY after a failed bookkeeping write credits what actually moved, not the new pick", async () => {
    // Tranche one (1 unit) is already in the ledger under the bare id, but the
    // qty/sentQty write failed — the request still reads qty 2 / sentQty 0.
    // The picker retries asking for the full 2: nothing must move again, ONE
    // unit is credited, and ×1 stays open instead of the request closing over
    // a unit that never shipped.
    gets["stock_movements/rrf_bootreq"] = { qty: 1, productId: "boot" };
    const tree = renderQueue();
    const fulfilBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    tree.unmount();
    expect(applyMovementMock).not.toHaveBeenCalled();
    const patch = updateMock.mock.calls.at(-1)[1];
    expect(patch["refill_requests/bootreq/qty"]).toBe(1);
    expect(patch["refill_requests/bootreq/sentQty"]).toBe(1);
    expect(Object.keys(patch).find((k) => k.includes("/status"))).toBeUndefined();
  });

  it("a partially-sent request line SHOWS its progress (sentQty renders)", () => {
    paths["refill_requests"].bootreq = { ...paths["refill_requests"].bootreq, qty: 1, sentQty: 1 };
    const tree = renderQueue();
    const line = rowLineOf(tree, "req:bootreq");
    expect(textOf(line.children)).toContain("1 sent");
    tree.unmount();
  });

  it("Out of Stock on a REQUEST row is the human rejection — cancelled with NO cancelReason", async () => {
    const tree = renderQueue();
    const oosBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock");
    paths["refill_requests"].bootreq.cancelReason = "awaiting_upstream";   // stale, from an earlier lifecycle
    await act(async () => { await oosBtn.props.onClick(); });
    tree.unmount();
    expect(updateMock).not.toHaveBeenCalled();
    // optimistic like the update() it replaced — the row leaves the list on
    // the tap, not after a round trip (Sonnet review, PR #643)
    expect(txnMock.mock.calls[0][2]?.applyLocally).not.toBe(false);
    expect(txnWrites).toHaveLength(1);
    const { path, value } = txnWrites[0];
    expect(path).toBe("refill_requests/bootreq");
    expect(value.status).toBe("cancelled");
    expect(value.rejectedBy).toBe("warehouse");
    expect(value.resolvedBy).toBe("u1");
    expect(value.resolvedAt).toBe(new Date(NOW).toISOString());
    // cancelReason is CLEARED, never set to a value: the engine reads
    // "cancelled with no cancelReason" as the human rejection. A stale reason
    // from an earlier lifecycle must not survive the reject and demote it to
    // an engine withdrawal (CodeRabbit, PR #337).
    expect(value).not.toHaveProperty("cancelReason");
    // every field the refusal does not set survives the whole-node write
    expect(value).toMatchObject({ productId: "boot", size: "7", requestingLocation: "hub1" });
    expect(applyMovementMock).not.toHaveBeenCalled();
  });

  // REGRESSION (live -P28C3fKttMx5YtJGvp2, PR #642 second-brain review): the
  // list still showed the request open, but another device had already sent
  // it. Out of Stock must leave the sent request exactly as it is, and log
  // the blocked tap on the request.
  it.each([
    ["fulfilled by another device", { status: "fulfilled", fulfilledBy: { movementId: "rrf_bootreq", qty: 2 }, resolvedBy: "u9" }],
    ["fulfilledBy recorded, status not yet caught up", { fulfilledBy: { movementId: "rrf_bootreq", qty: 2, uncounted: true } }],
    ["withdrawn by the engine", { status: "cancelled", cancelReason: "no_longer_needed" }],
    ["mid-send: the movement is recorded, the request not yet marked", {}, { "stock_movements/rrf_bootreq": { qty: 2, productId: "boot", ts: new Date(NOW - 5000).toISOString() } }],
  ])("Out of Stock on a request already SENT or CLOSED (%s) is a no-op, logged as blocked", async (_label, sent, moved = {}) => {
    const tree = renderQueue();                        // the list: still open
    const oosBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock");
    Object.assign(paths["refill_requests"].bootreq, sent);   // the server: already sent / closed
    Object.assign(gets, moved);
    const before = JSON.parse(JSON.stringify(paths["refill_requests"].bootreq));
    await act(async () => { await oosBtn.props.onClick(); });
    const out = textOf(tree.toJSON());
    tree.unmount();
    expect(txnMock).toHaveBeenCalledTimes(1);
    expect(txnWrites).toHaveLength(0);                  // nothing written to the request
    expect(paths["refill_requests"].bootreq).toEqual(before);
    expect(updateMock).toHaveBeenCalledTimes(1);        // …only the blocked-tap log
    const [logRef, log] = updateMock.mock.calls[0];
    expect(logRef.path).toBe(`refill_requests/bootreq/blockedRefusals/${NOW}`);
    // The device that pressed it rides along (src/device/deviceStamp.js).
    const { deviceId, personName, ...rest } = log;
    expect("deviceId" in log && "personName" in log).toBe(true);
    expect(rest).toEqual({ atMs: NOW, byUid: "u1", byRole: "warehouse", sawStatus: sent.status || "open",
      ...(Object.keys(moved).length ? { midSend: true } : {}) });
    expect(out).not.toContain("failed — retry");        // staff see nothing new
  });

  // A STUCK send (movement recorded long ago, the request never marked — the
  // fulfiller's bookkeeping write failed and nobody retried) must not wedge
  // the button: the row sits in the list, and Out of Stock works as it always
  // has (review of the fix delta, PR #643).
  it("an OLD tranche movement with the request still open does not block Out of Stock", async () => {
    gets["stock_movements/rrf_bootreq"] = { qty: 2, productId: "boot", ts: new Date(NOW - 3 * 3600e3).toISOString() };
    const tree = renderQueue();
    await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(txnWrites).toHaveLength(1);
    expect(txnWrites[0].value.status).toBe("cancelled");
  });

  it("Out of Stock on the REMAINDER of a partly sent request still refuses it — and keeps what was sent", async () => {
    Object.assign(paths["refill_requests"].bootreq, { qty: 1, sentQty: 1 });
    const tree = renderQueue();
    const oosBtn = lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock");
    await act(async () => { await oosBtn.props.onClick(); });
    tree.unmount();
    expect(txnWrites).toHaveLength(1);
    expect(txnWrites[0].value).toMatchObject({ status: "cancelled", sentQty: 1 });
  });

  it("a THROWING confirm never wedges the row or the panel at 'Transferring…' (finally reset)", async () => {
    const onSaleProgress = vi.fn(() => { throw new Error("progress write exploded"); });
    const tree = renderQueue({ onSaleProgress });
    const fulfilBtn = lineButton(sizeLineOf(tree, "5", "sale"), "Fulfil");
    await act(async () => { fulfilBtn.props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick().catch(() => {}); });
    await act(async () => {});
    const out = textOf(tree.toJSON());
    expect(out).not.toContain("Transferring…");
    // the panel surfaced the failure instead of dying silently
    expect(out).toContain("progress write exploded");
    tree.unmount();
  });

  it("Out of Stock on a SALE row writes the response record and moves no stock", async () => {
    const onSaleResponse = vi.fn();
    const tree = renderQueue({ onSaleResponse });
    const oosBtn = lineButton(sizeLineOf(tree, "5", "sale"), "Out of Stock");
    await act(async () => { oosBtn.props.onClick(); });
    tree.unmount();
    expect(onSaleResponse).toHaveBeenCalledWith(expect.objectContaining({ key: "adi", size: "5", date: "2026-08-07" }), "out_of_stock");
    expect(applyMovementMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
  });
});

describe("3 · release windows gate EVERYTHING — no category, no origin exempt", () => {
  it("a clothing SALE cell raised after the window waits exactly like a sneaker REQUEST", () => {
    const out = renderText();
    expect(out).not.toContain("New Era 9Forty Navy");     // waiting sneaker request
    expect(out).not.toContain("Essentials Tee Olive");    // waiting clothing sale cell
    expect(out).toContain("3 to pick");
    expect(out).toContain("next batch 14:00");
    expect(out).toContain("2 waiting");
  });

  it("releaseWindows === false releases everything — the escape hatch still works", () => {
    paths["config/refillEngine"] = { releaseWindows: false };
    const out = renderText();
    expect(out).toContain("New Era 9Forty Navy");
    expect(out).toContain("Essentials Tee Olive");
    expect(out).toContain("5 to pick");
    expect(out).not.toContain("next batch");
  });

  it("an earlyRelease stamp frees that one request mid-gap", () => {
    paths["refill_requests"].capreq.earlyRelease = { at: "x", by: "u9", reason: "urgent" };
    const out = renderText();
    expect(out).toContain("New Era 9Forty Navy");
    expect(out).toContain("4 to pick");
  });

  it("admin taps the status line, sees the waiting rows, and Release now exists ONLY for request rows", async () => {
    perm.permRecord = { stockRole: "admin" };
    const tree = renderQueue();
    const statusBtn = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("waiting"));
    act(() => { statusBtn.props.onClick(); });
    const out = textOf(tree.toJSON());
    expect(out).toContain("New Era 9Forty Navy");         // waiting request, listed
    expect(out).toContain("Essentials Tee Olive");        // waiting sale cell, listed
    const releaseBtns = tree.root.findAll((n) => n.type === "button" && textOf(n.props.children).includes("Release now"));
    expect(releaseBtns).toHaveLength(1);                  // the sale cell gets NO override — nothing to stamp

    vi.stubGlobal("window", { prompt: vi.fn(() => "customer at the counter") });
    await act(async () => { await releaseBtns[0].props.onClick(); });
    vi.unstubAllGlobals();
    tree.unmount();
    const [refArg, patch] = updateMock.mock.calls[0];
    expect(refArg.path).toBe("refill_requests/capreq");
    const stampKeys = Object.keys(patch).filter((k) => k.startsWith("stamps/"));
    expect(stampKeys).toHaveLength(1);
    expect(patch[stampKeys[0]]).toMatchObject({ action: "early-release" });
    delete patch[stampKeys[0]];
    expect(patch).toEqual({ earlyRelease: { at: new Date(NOW).toISOString(), by: "u1", reason: "customer at the counter" } });
  });

  it("staff see the waiting count but no Release now anywhere", () => {
    const tree = renderQueue();
    const statusBtn = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("waiting"));
    act(() => { statusBtn.props.onClick(); });
    const out = textOf(tree.toJSON());
    tree.unmount();
    expect(out).not.toContain("Release now");
  });
});

describe("4 · the quiet page — one status line, none of the old chrome", () => {
  it("exactly one status line; the old banners and toggles are gone", () => {
    const out = renderText();
    // Units ride with the counts since 2026-08-25 — the owner reads quantity.
    expect(out).toContain("3 to pick (4 units) · next batch 14:00 · 2 waiting");
    for (const chrome of ["Release windows", "Accumulating", "ready to fulfil", "Refill Pending",
                          "Open queue", "Fulfilled history", "waiting behind it", "In the background"]) {
      expect(out).not.toContain(chrome);
    }
  });

  it("empty between windows: the line says when the next batch lands — never a broken screen", () => {
    paths["refill_requests"] = { capreq: paths["refill_requests"].capreq };
    const out = renderText({ saleRows: [] });
    expect(out).toContain("Nothing to pick — next batch lands 14:00 · 1 waiting");
  });
});

// ── NO LINE NAMES A SHOP (owner order 2026-10-03) ───────────────────────────
// A pass-through request is raised at a hub FOR the shops it feeds, and its
// row used to say "for Marathon PE". Central's packers read that as "send this
// box to Marathon PE" and did — 6 boxes in the week after 23 Sep were sold at
// the shop while the system held them at Hub 2. Every line on a hub's list now
// reads as going to that hub: no shop name, whatever forDests holds. The
// engine keeps forDests on the record; this screen never renders it.
describe("a hub's picking list names no shop", () => {
  for (const [hub, shops] of [["hub2", ["marathon-pe", "trophy"]], ["hub3", ["marathon-pine", "concrete"]]]) {
    it(`${hub}: a pass-through line (forDests ${shops.join(" + ")}) shows no shop name, exactly like an ordinary line`, () => {
      paths["refill_requests"] = {
        pt: { productId: "tee", size: "M", qty: 2, requestingLocation: hub, status: "open", createdAt: RELEASED_AT,
              forDests: shops, createdFrom: { engine: true, source: "central", passThrough: "disputed", forDests: shops } },
        own: { productId: "tee", size: "L", qty: 1, requestingLocation: hub, status: "open", createdAt: RELEASED_AT,
               createdFrom: { engine: true, source: "central" } },
      };
      const tree = renderQueue({ dest: hub, saleRows: [] });
      const pt = rowLineOf(tree, "req:pt");
      expect(pt, "the pass-through row renders").toBeTruthy();
      const text = textOf(tree.root.children);
      for (const name of ["Marathon PE", "Trophy", "Pine", "Concrete", "marathon-pe", "trophy", "marathon-pine", "concrete"]) {
        expect(text, name).not.toContain(name);
      }
      expect(tree.root.findAll((n) => n.props && n.props["data-for-shops"] != null)).toHaveLength(0);
      tree.unmount();
    });
  }

  it("Fulfil and Out of Stock sit side by side on every line: one row that never wraps", () => {
    paths["refill_requests"] = {
      pt: { productId: "tee", size: "M", qty: 2, requestingLocation: "hub2", status: "open", createdAt: RELEASED_AT,
            forDests: ["marathon-pe"], createdFrom: { engine: true, source: "central", passThrough: "no_target", forDests: ["marathon-pe"] } },
      own: { productId: "tee", size: "L", qty: 1, requestingLocation: "hub2", status: "open", createdAt: RELEASED_AT,
             createdFrom: { engine: true, source: "central" } },
    };
    const tree = renderQueue({ dest: "hub2", saleRows: [] });
    for (const key of ["req:pt", "req:own"]) {
      const line = rowLineOf(tree, key);
      const rows = line.findAll((n) => n.props && n.props["data-line-actions"] != null);
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row.props.style.flexWrap).toBe("nowrap");
      const labels = row.findAll((n) => n.type === "button").map((b) => textOf(b.children));
      expect(labels.some((l) => /Fulfil|Available/.test(l))).toBe(true);
      expect(labels).toContain("Out of Stock");
    }
    tree.unmount();
  });
});

// ─── A QUARANTINED PHONE SENDS AND REJECTS NOTHING (2026-09-25) ──────────────
// On 25 Sep 2026 one phone falsely refused four Hub 2 orders. Junid can
// quarantine a phone on the Mirror Fleet screen; the queue now asks, BEFORE
// anything moves, whether THIS phone is quarantined (its own flag, one read).
// A quarantined phone: no transaction, no movement, no log — and a message.
// A healthy phone's Out of Stock names the phone on the request and logs the
// reject to /device_rejects under that phone.
describe("device quarantine and the phone on the refusal (device gates ON)", () => {
  const PHONE = "2964c145-ecad-4f61-9f7a-304231af0e01";
  const store = new Map();
  // The gated behaviour. The gates ship paused (src/device/deviceGatesSwitch.js);
  // the paused behaviour is pinned in the describe below.
  afterEach(() => setDeviceGatesForTest(null));
  beforeEach(() => {
    setDeviceGatesForTest(true);
    store.clear();
    store.set("marathon.deviceId", PHONE);
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    pushMock.mockClear();
  });

  it("a quarantined phone's Out of Stock writes nothing and says why", async () => {
    gets[`mirror_switch/quarantine/${PHONE}`] = { on: true, at: 1, by: "gunidmoh@gmail.com" };
    const tree = renderQueue();
    await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    const out = textOf(tree.toJSON());
    tree.unmount();
    expect(txnMock).not.toHaveBeenCalled();
    expect(txnWrites).toHaveLength(0);
    expect(updateMock).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    expect(out).toContain("paused by Junid");
  });

  it("a quarantined phone's Fulfil moves no stock", async () => {
    gets[`mirror_switch/quarantine/${PHONE}`] = true;
    const tree = renderQueue();
    await act(async () => { lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil").props.onClick(); });
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    const out = textOf(tree.toJSON());
    tree.unmount();
    expect(applyMovementMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(out).toContain("paused by Junid");
  });

  it("a RELEASED phone ({ on: false }) works exactly as before", async () => {
    gets[`mirror_switch/quarantine/${PHONE}`] = { on: false };
    const tree = renderQueue();
    await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(txnWrites).toHaveLength(1);
  });

  it("the flag cannot be read (offline) → the press goes ahead; the database rule is the backstop", async () => {
    rejects.add(`mirror_switch/quarantine/${PHONE}`);
    const tree = renderQueue();
    await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(txnWrites).toHaveLength(1);
  });

  it("a healthy phone's Out of Stock names the phone on the request and logs it under that phone", async () => {
    const tree = renderQueue();
    await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(txnWrites).toHaveLength(1);
    expect(txnWrites[0].value.resolvedDeviceId).toBe(PHONE);
    expect(txnWrites[0].value.resolvedBy).toBe("u1");
    expect(pushMock).toHaveBeenCalledTimes(1);
    const [logRef, rec] = pushMock.mock.calls[0];
    expect(logRef.path).toBe(`device_rejects/2026-08-07/${PHONE}`);
    expect(rec).toEqual({ at: NOW, uid: "u1", kind: "request", ref: "bootreq", hub: "central", pid: "boot", size: "7" });
  });

  it("a SALE row's Out of Stock is gated too, and counted against the phone when it goes through", async () => {
    const onSaleResponse = vi.fn();
    gets[`mirror_switch/quarantine/${PHONE}`] = { on: true };
    let tree = renderQueue({ onSaleResponse });
    await act(async () => { await lineButton(sizeLineOf(tree, "5", "sale"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(onSaleResponse).not.toHaveBeenCalled();
    expect(pushMock).not.toHaveBeenCalled();
    delete gets[`mirror_switch/quarantine/${PHONE}`];
    tree = renderQueue({ onSaleResponse });
    await act(async () => { await lineButton(sizeLineOf(tree, "5", "sale"), "Out of Stock").props.onClick(); });
    tree.unmount();
    expect(onSaleResponse).toHaveBeenCalledTimes(1);
    expect(onSaleResponse.mock.calls[0][1]).toBe("out_of_stock");
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock.mock.calls[0][1]).toMatchObject({ kind: "sale", pid: "adi", size: "5" });
  });
});

// ─── DEVICE GATES PAUSED (2026-10-13) — THE SHIPPED DEFAULT ──────────────────
// The device gates are off (src/device/deviceGatesSwitch.js): an unenrolled
// phone, an enrolled phone and a phone Junid quarantined all reject (Out of
// Stock = the request is cancelled) and fulfil exactly as before #640/#647 —
// and each reject still carries the passive record of which phone, and when.
describe("device gates PAUSED: every phone rejects, cancels and fulfils", () => {
  const PHONE = "57070bab-8813-4164-9165-2f16fd7f9244";
  const store = new Map();
  const DEVICES = {
    unenrolled: () => setDeviceIdentity({ claims: null, permRecord: { username: "mc", deviceCodeRequired: true }, user: { email: "mc@marathon.internal" } }),
    enrolled: () => setDeviceIdentity({
      claims: { deviceId: PHONE, eid: "e1", personName: "Sipho", personId: "p1", section: 2 },
      permRecord: { username: "mc", deviceCodeRequired: true, deviceGate: { [PHONE]: "e1" } },
      user: { email: "mc@marathon.internal" },
    }),
    quarantined: () => {
      setDeviceIdentity({ claims: null, permRecord: { username: "mc" }, user: { email: "mc@marathon.internal" } });
      gets[`mirror_switch/quarantine/${PHONE}`] = { on: true, at: 1, by: "gunidmoh@gmail.com" };
      // …and the cached "you are quarantined" a phone keeps for three days.
      store.set("marathon.deviceQuarantine", JSON.stringify({ deviceId: PHONE, on: true, heardAt: NOW }));
    },
  };
  beforeEach(() => {
    setDeviceGatesForTest(null);   // the shipped switch, not an override
    store.clear();
    store.set("marathon.deviceId", PHONE);
    globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
    pushMock.mockClear();
  });
  afterEach(() => setDeviceIdentity({ claims: null, permRecord: null, user: null }));

  for (const [kind, setUp] of Object.entries(DEVICES)) {
    it(`${kind} phone: Out of Stock cancels the request and records the phone + server time`, async () => {
      setUp();
      const tree = renderQueue();
      await act(async () => { await lineButton(rowLineOf(tree, "req:bootreq"), "Out of Stock").props.onClick(); });
      const out = textOf(tree.toJSON());
      tree.unmount();
      expect(out).not.toContain("paused by Junid");
      expect(txnWrites).toHaveLength(1);
      const rec = txnWrites[0].value;
      expect(rec.status).toBe("cancelled");
      expect(rec.resolvedDeviceId).toBe(PHONE);
      expect(rec.resolvedDeviceAtMs).toBe(NOW);   // serverNowMs, never Date.now
      const stamps = Object.values(rec.stamps || {});
      expect(stamps).toHaveLength(1);
      expect(stamps[0]).toMatchObject({ deviceId: PHONE, atMs: NOW, action: "reject" });
    });

    it(`${kind} phone: Fulfil moves the stock`, async () => {
      setUp();
      const tree = renderQueue();
      await act(async () => { lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil").props.onClick(); });
      const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
      await act(async () => { await confirm.props.onClick(); });
      const out = textOf(tree.toJSON());
      tree.unmount();
      expect(out).not.toContain("paused by Junid");
      expect(applyMovementMock).toHaveBeenCalled();
    });

    it(`${kind} phone: a SALE row's Out of Stock goes through`, async () => {
      setUp();
      const onSaleResponse = vi.fn();
      const tree = renderQueue({ onSaleResponse });
      await act(async () => { await lineButton(sizeLineOf(tree, "5", "sale"), "Out of Stock").props.onClick(); });
      tree.unmount();
      expect(onSaleResponse).toHaveBeenCalledTimes(1);
      expect(onSaleResponse.mock.calls[0][1]).toBe("out_of_stock");
    });
  }
});

// ── SEND IN THE BACKGROUND (S25-FASTSAVE, Junid 5 Dec 2026) ──────────────────
// The same fulfil, unchanged — but the panel closes on tap and the write runs
// behind it: the line says "Sending…" and is locked until its own write ends,
// the automatic app reload is held off meanwhile, and a refusal lands on the
// line in red because the panel that used to show it is gone.
describe("S25 · Send runs in the background", async () => {
  const { isUpdateBusy } = await import("../../update/updateChecker.js");
  const { sendResultMsg, isProblemMsg } = await import("./RefillQueue.jsx");
  const openAndConfirm = async (tree) => {
    await act(async () => { lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil").props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
  };

  it("the panel closes before the write finishes; the line says Sending… and is locked; the reload waits", async () => {
    let finish;
    applyMovementMock.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const tree = renderQueue();
    await openAndConfirm(tree);
    // the write is still on the wire
    expect(typeof finish).toBe("function");
    expect(tree.root.findAll((n) => n.type === "button").some((n) => textOf(n.props.children).includes("Transfer & Fulfil")), "panel closed").toBe(false);
    const line = rowLineOf(tree, "req:bootreq");
    expect(textOf(line.children)).toContain("Sending…");
    expect(lineButton(line, "Fulfil").props.disabled, "the same line cannot be sent twice").toBe(true);
    expect(lineButton(line, "Out of Stock").props.disabled).toBe(true);
    expect(isUpdateBusy(), "no automatic reload while a send is on the wire").toBe(true);
    // the other lines stay usable meanwhile
    expect(lineButton(rowLineOf(tree, "req:holdreq"), "Fulfil").props.disabled).toBeFalsy();
    await act(async () => { finish({ ok: true }); });
    await act(async () => {});
    expect(isUpdateBusy()).toBe(false);
    expect(updateMock.mock.calls.at(-1)[1]["refill_requests/bootreq/status"]).toBe("fulfilled");
    expect(textOf(rowLineOf(tree, "req:bootreq").children)).toMatch(/2 units → .*✓/);
    tree.unmount();
  });

  it("leaving the screen mid-send keeps the reload held until the write ends", async () => {
    let finish;
    applyMovementMock.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const tree = renderQueue();
    await openAndConfirm(tree);
    tree.unmount();
    expect(isUpdateBusy()).toBe(true);
    await act(async () => { finish({ ok: true }); });
    await act(async () => {});
    expect(isUpdateBusy()).toBe(false);
    expect(updateMock.mock.calls.at(-1)[1]["refill_requests/bootreq/status"]).toBe("fulfilled");
  });

  it("a refused send says so on the line, in red, and the line is usable again", async () => {
    applyMovementMock.mockImplementationOnce(() => Promise.resolve({ ok: false, reason: "insufficient_stock" }));
    const tree = renderQueue();
    await openAndConfirm(tree);
    await act(async () => {});
    const line = rowLineOf(tree, "req:bootreq");
    const msg = line.findAll((n) => n.type === "div" && /^Not sent: /.test(textOf(n.props.children)))[0];
    expect(msg, textOf(line.children)).toBeTruthy();
    expect(msg.props.style.color).toBe("#F87171");   // ui.js RED
    expect(lineButton(line, "Fulfil").props.disabled).toBeFalsy();
    expect(isUpdateBusy()).toBe(false);
    tree.unmount();
  });

  it("a double tap inside one render starts ONE send", async () => {
    let finish;
    applyMovementMock.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const tree = renderQueue();
    await act(async () => { lineButton(rowLineOf(tree, "req:bootreq"), "Fulfil").props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { confirm.props.onClick(); confirm.props.onClick(); });
    await act(async () => {});
    expect(applyMovementMock).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ ok: true }); });
    await act(async () => {});
    tree.unmount();
  });

  it("leave and come back mid-send: the line is still locked and says Sending…", async () => {
    let finish;
    applyMovementMock.mockImplementationOnce(() => new Promise((res) => { finish = res; }));
    const first = renderQueue();
    await openAndConfirm(first);
    first.unmount();
    const again = renderQueue();
    const line = rowLineOf(again, "req:bootreq");
    expect(textOf(line.children)).toContain("Sending…");
    expect(lineButton(line, "Fulfil").props.disabled).toBe(true);
    await act(async () => { finish({ ok: true }); });
    await act(async () => {});
    expect(lineButton(rowLineOf(again, "req:bootreq"), "Fulfil").props.disabled).toBeFalsy();
    again.unmount();
  });

  it("a send that ends between a queue's first render and its subscription is caught up", async () => {
    const { _linesSendingForTests: inFlight, _finishedMsgsForTests: done } = await import("./RefillQueue.jsx");
    inFlight.add("req:bootreq");
    let tree;
    tree = TestRenderer.create(<RefillQueue products={PRODUCTS} dest="hub1" fulfilCtx={fulfilCtx} saleRows={saleRowsFixture()} />);   // effects not yet flushed
    inFlight.delete("req:bootreq");
    done.set("req:bootreq", "Not sent: insufficient_stock");
    await act(async () => {});                                                           // the subscription effect runs now
    const line = rowLineOf(tree, "req:bootreq");
    expect(lineButton(line, "Fulfil").props.disabled).toBeFalsy();
    expect(textOf(line.children)).toContain("Not sent: insufficient_stock");
    done.clear();
    act(() => tree.unmount());
  });

  it("two different lines send at the same time", async () => {
    const fin = [];
    applyMovementMock.mockImplementation(() => new Promise((res) => { fin.push(res); }));
    const tree = renderQueue();
    await openAndConfirm(tree);
    await act(async () => { lineButton(rowLineOf(tree, "req:holdreq"), "Fulfil").props.onClick(); });
    await act(async () => {});
    const confirm = tree.root.findAll((n) => n.type === "button").find((n) => textOf(n.props.children).includes("Transfer & Fulfil"));
    await act(async () => { await confirm.props.onClick(); });
    await act(async () => {});
    expect(fin).toHaveLength(2);
    await act(async () => { fin.forEach((f) => f({ ok: true })); });
    await act(async () => {});
    applyMovementMock.mockImplementation(() => Promise.resolve({ ok: true }));
    expect(isUpdateBusy()).toBe(false);
    tree.unmount();
  });

  it("wording: refused → Not sent; moved but not recorded → Tap Send again to finish", () => {
    expect(sendResultMsg({ ok: true })).toBe(null);
    expect(sendResultMsg({ ok: false, reason: "This line is being picked on another device, or was just resolved — refresh. Nothing was sent." })).toMatch(/^Not sent: This line/);
    expect(sendResultMsg({ ok: false, reason: "Sent, but marking it fulfilled failed — retry (stock will not move twice)." })).toMatch(/^Tap Send again to finish: Sent, but/);
    expect(isProblemMsg("Not sent: x")).toBe(true);
    expect(isProblemMsg("Tap Send again to finish: x")).toBe(true);
    expect(isProblemMsg("2 units → Hub 1 ✓")).toBe(false);
  });
});
