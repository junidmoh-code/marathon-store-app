// ─── REFILL HEALTH SCAN (Cloud Function I/O wrapper) ──────────────────────────
// Hourly, on the hour, during trading hours (07:00-19:00 SAST inclusive, 13 runs
// a day): snapshot the RTDB, ask lib/refill-engine.cjs (pure, tested) what
// should happen, then apply it:
//   • close finished/cancelled refill locks
//   • create refill intents — per destination MODE from /config/refillEngine:
//       off    → compute exceptions only
//       shadow → record what WOULD be ordered in /refill_engine/shadow
//       live   → create /refill_requests + a real R### "Shop Refill" order for
//                store legs (the warehouse Clothing tab flow is UNCHANGED — the
//                battle-tested fulfillCRBatch split-lock does the actual move);
//                hub2 legs get /refill_requests only, fulfilled via the
//                Transfer screen's "Open refill requests" prefill.
//   • write /stock_exceptions/latest (dashboard) and /stock_confidence (hourly
//     — and now genuinely hourly: every run starts on the hour)
//
// SAFETY: the engine NEVER writes /stock — with ONE owner-mandated exception
// (2026-09-23): the refusal write-off below, which erases a phantom count after
// the location rejected the size 3 times in a row with no stock movement of it there (MIN_REJECTS, Junid 5 Dec 2026; was two different days). It writes one cell per
// write-off, only through applyMovementAdmin (ledger row type refusal_writeoff,
// guarded by the exact count it planned from), and never touches another size
// or location (functions/lib/refusal-writeoff.cjs). Claim-before-act lock so overlapping
// runs can't double-create. Idempotency = one open lock per (dest,product,size)
// in /refill_engine/open; R-numbers are daily-recycled and never used as
// identity. Kill switch: /config/refillEngine/enabled = false.
//
// DEPLOY (scoped — NEVER bare --only functions, POS shares this project):
//   firebase deploy --only functions:refillHealthScan

const { onSchedule } = require("firebase-functions/v2/scheduler");
const receivingSession = require("./lib/receiving-session.cjs");
const skipWatch = require("./lib/skip-watch.cjs");
const receivingHold = require("./lib/receiving-hold.cjs");
const admin = require("firebase-admin");
const engine = require("./lib/refill-engine.cjs");
const networkRegistry = require("./lib/network-registry.cjs");
const stockTrust = require("./lib/stock-trust.cjs");
const { isCentralFedProduct } = require("./lib/central-fed.cjs");
const { loadNetwork } = require("./lib/network-load.cjs");
const concreteDivision = require("./lib/concrete-division.cjs");
const refusalWriteoff = require("./lib/refusal-writeoff.cjs");
const { requestUntouched, pickInProgress } = require("./lib/shop-source-rule.cjs");
const { runStockAuditPass } = require("./stockAudit/dailyPass.cjs");
const pausedLocations = require("./lib/paused-locations.cjs");
const hub3Pull = require("./lib/hub3-pull.cjs");
const pineDesigner = require("./lib/pine-designer.cjs");

const LOCK_STEAL_MS = 10 * 60e3;
// The ledger slice every run reads. HELD AT 45 — the reduction to 31 was
// implemented, reviewed, and reverted.
//
// The obvious lookbacks are the 30-day confidence score and the confirmed-out
// gate (config.confirmedOutDays, default 14), so 31 looked like the smallest
// safe window. It is not: `ledgerTouched()` (lib/refill-engine.cjs:540) has NO
// time bound of its own. It protects an OPEN refill request whose pick is
// physically recorded in the ledger — `inFlight` — and that flag is what stops
// the request being withdrawn as "awaiting_upstream" when the source reads
// empty, and what skips the auto-resize. Its evidence is whatever movements the
// slice happens to contain.
//
// Nothing closes an open intent for age: the staleIntentHours branch only
// REPORTS (stuckRefills), it never withdraws. So an intent can outlive any
// window, and the moment its pick falls outside the slice it silently loses its
// in-flight guard and can be cancelled or resized while a warehouse pick is in
// progress. Found by adversarial review (Codex, PR review 2026-08-04).
//
// Live check the same day: 188 open intents, oldest 11 days — so 45 carries
// roughly 4x headroom and the hazard is not active. Narrowing to 31 would save
// ~1.5 MB/run (~$4/month); the cadence change in this PR saves ~$65/month. That
// is not a trade worth making against a silent withdrawal of an in-flight order.
//
// To narrow it safely, bound intent age first (close or escalate a stuck intent
// rather than only reporting it), then the window can follow that bound.
const MOVEMENTS_WINDOW_DAYS = 45;      // confidence (30d) + confirmed-out gate + in-flight ledger evidence
const RUNS_KEEP_DAYS = 7;

// Universe → placedStore string the app writes on refill orders. It is also
// the "is this destination a SHOP?" test: a shop leg gets an R### order card,
// a hub leg a /refill_requests row only. Read from the network registry
// (location.universe, stores only) — Marathon PE and Trophy "central", Marathon
// Pine "pine", exactly the three values this file used to list, and Concrete
// "concrete". A hub, or a location the registry does not know, has none.
function shopUniverse(network, dest) {
  const reg = network && network.locations ? network : networkRegistry.SEED_REGISTRY;
  const l = Object.prototype.hasOwnProperty.call(reg.locations, dest) ? reg.locations[dest] : null;
  return l && l.type === "store" && l.universe ? l.universe : null;
}

// ── the ONE way this file writes a multi-path update ──────────────────────────
// Every `db.ref().update(...)` goes through here. Two live outages (2026-07-22
// #269, 2026-07-24) came from malformed payloads reaching .update(), which
// validates its argument SYNCHRONOUSLY and throws — so the old
// `.update(x).catch(() => {})` never caught them (the catch is never attached)
// while silently swallowing every genuine write failure. Both problems, one fix:
//   • sanitizeUpdate() strips undefined values / forbidden keys BEFORE the call
//   • anything stripped, or any real write failure, is LOGGED not swallowed
//   • the scan CONTINUES (these writes are recomputed from live state every run,
//     so a lost one reappears next pass — that resilience is deliberate and is
//     why this returns false instead of rethrowing)
// opts.strict — for ALL-OR-NOTHING writes (the intent-creation update, where a
// half-written request/order/lock is worse than none). In strict mode anything
// stripped aborts the whole write instead of persisting a partial record.
//
// RETURN VALUE = "did this write LAND?", not "was it clean?". Callers use it for
// the run-record counts, so a degraded-but-persisted write must report TRUE:
// returning false for it made counts.closes / streakOps / retryOps UNDER-report
// writes that actually happened — the exact opposite of the audit-trail intent.
// Sanitizer problems are surfaced by the log line above, never by this boolean.
// (CodeRabbit, PR #276.)
async function safeUpdate(db, upd, label, opts = {}) {
  const { safe, problems } = engine.sanitizeUpdate(upd);
  if (problems.length) {
    // A bug at the write site. Loud, but never fatal — see the block comment.
    console.error(`[refill-scan] ${label}: ${opts.strict ? "ABORTED write —" : "dropped"} ${problems.length} malformed entr${problems.length === 1 ? "y" : "ies"}:`, problems.slice(0, 20));
    if (opts.strict) return false;   // strict: nothing written, so nothing landed
  }
  if (!Object.keys(safe).length) return false;   // nothing left to write
  try {
    await db.ref().update(safe);
    return true;                                 // it landed (possibly degraded)
  } catch (e) {
    console.error(`[refill-scan] ${label}: update failed:`, e && e.message ? e.message : e);
    return false;
  }
}

// Same protection for single-node .set() writes. `.set()` validates its argument
// exactly like `.update()` does, so the snapshot writes below (stock_exceptions,
// stock_confidence, shadow) are the same outage class — and the riskiest of the
// lot, since plan.exceptions is a dozen freeform record arrays assembled across
// many branches: one future field without a default would take the scan down
// again on a code path the update-guard never sees. (CodeRabbit, PR #276.)
async function safeSet(db, path, value, label) {
  const { safe, problems } = engine.sanitizeUpdate({ [path]: value });
  if (problems.length) {
    console.error(`[refill-scan] ${label}: dropped ${problems.length} malformed entr${problems.length === 1 ? "y" : "ies"}:`, problems.slice(0, 20));
  }
  if (!(path in safe)) return false;
  try {
    await db.ref(path).set(safe[path]);
    return true;                                 // landed — see safeUpdate's note
  } catch (e) {
    console.error(`[refill-scan] ${label}: set failed:`, e && e.message ? e.message : e);
    return false;
  }
}

async function drawRefillNumber(db, nowMs) {
  // EXACT mirror of App.jsx getNextRefillNumber(): daily reset keyed by the
  // device-local SA date string (0-based month), 001–999 wrap, "R" prefix.
  const todayKey = engine.saTodayKey(nowMs);
  const res = await db.ref("refillCounter").transaction((current) => {
    if (!current || current.day !== todayKey) return { day: todayKey, counter: 1 };
    return { day: todayKey, counter: current.counter >= 999 ? 1 : current.counter + 1 };
  });
  return "R" + String(res.snapshot.val()?.counter ?? 1).padStart(3, "0");
}

// ─── resize drop classification (pure) ───────────────────────────────────────
// Turns a transaction outcome into a stable reason string for counts.resizeDropped.
// Pure and exported so the reasons are unit-testable without Firebase — the whole
// point is that a drop is nameable, and a name nobody can assert on drifts.
//
//   order_txn_error      — the order transaction threw (network / rules)
//   order_guard_bailed   — callback returned undefined: in-flight (clothingPlanGen),
//                          already actioned (clothingRefillStatus), or not autoRefill
//   order_vanished       — committed against a null node: the order is gone, so the
//                          close path owns this cell, not the resize path
//   request_txn_error    — the request transaction threw
//   request_not_open     — callback returned undefined: status !== "open"
//   request_vanished     — committed against a null node
//   request_qty_mismatch — DEFENSIVE ONLY, unreachable through the real API: RTDB
//                          RETRIES the handler against a concurrent write rather
//                          than committing a divergent value, so a committed
//                          snapshot always holds what the callback returned. Kept
//                          because the lock must never follow a qty we did not
//                          write, and a future SDK change must fail loudly rather
//                          than silently. (CodeRabbit, PR #286.)
//   lock_write_failed    — request+order moved but the lock write was rejected;
//                          the one drop that leaves state INCONSISTENT for a scan
function resizeDropReason(stage, { threw = false, committed = false, exists = false, qty, want } = {}) {
  if (threw) return `${stage}_txn_error`;
  if (!committed) return stage === "order" ? "order_guard_bailed" : "request_not_open";
  if (!exists) return `${stage}_vanished`;
  if (stage === "request" && qty !== want) return "request_qty_mismatch";
  return `${stage}_unknown`;
}

// ─── apply resizes (owner approval 2026-07-13) ───────────────────────────────
// Same identity, history preserved: the warehouse ORDER transaction decides
// (bails on any touched/in-flight card — exactly the withdraw guard), then the
// request and the lock follow. A bailed resize retries next scan.
//
// DROP ACCOUNTING (2026-07-28): all three `continue`/else paths below discard a
// resize the plan asked for. Until now they did it silently — no counter, no
// log, no exception row — so a planned resize that never landed was invisible in
// the run record. Live evidence of the cost: STORE legs (which have an order, so
// they run the order transaction) landed 186 resizes on 2026-07-13 and then fell
// to ~1/day, while HUB legs (no orderId, so that transaction is skipped
// entirely) kept flowing — 150 landed, most recently the same day this was
// written. Two weeks of one-directional under-delivery nobody could see, because
// `resized` only ever counts successes.
//
// This does NOT change behaviour: every drop still drops. It only names why.
//
// EXTRACTED FROM runScan so the accounting is testable: `db` and the safeSet
// writer are injected, so a fake ref can drive every branch without Firebase.
// (CodeRabbit, PR #286 — the first version tested only the classifier, which
// left `dropResize`, `counts.resizeDropped` and the lock-write branch unpinned.)
async function applyResizes({ db, resizes, startedAt, setFn }) {
  let resized = 0;
  const resizeDrops = {};
  const dropResize = (reason) => { resizeDrops[reason] = (resizeDrops[reason] || 0) + 1; };

  for (const rz of resizes) {
    let proceed = true;
    let dropReason = null;
    // A CLAIMED request (a pick in progress) is decided BEFORE its order is
    // touched, so a refused resize never leaves the order at the new quantity
    // and the request at the old one (CodeRabbit, PR #677). RefillQueue claims
    // only order-less rows today (hub legs, first batches), so this is a
    // backstop; the request transaction below re-checks either way.
    if (rz.orderId && rz.refillId && await requestClaimed(db, rz.refillId)) { dropResize("request_claimed"); continue; }
    if (rz.orderId) {
      try {
        const r = await db.ref(`orders/${rz.orderId}`).transaction((cur) => {
          if (cur === null) return null;                                 // cold-cache probe (null-tolerant)
          if (cur.clothingRefillStatus != null || cur.clothingPlanGen != null || !cur.autoRefill) return; // in-flight/touched
          return { ...cur, qty: rz.to, updatedAt: startedAt };
        });
        proceed = r.committed && r.snapshot.exists();                    // vanished order → let the close path own it
        if (!proceed) dropReason = resizeDropReason("order", { committed: r.committed, exists: r.snapshot.exists() });
      } catch { proceed = false; dropReason = resizeDropReason("order", { threw: true }); }
    }
    if (!proceed) { dropResize(dropReason || "order_unknown"); continue; }

    // The rr transaction is the decider for its own node (review 2026-07-13): if
    // it bails — resolved concurrently, e.g. Hub 2 legs fulfilled between plan
    // and apply — the lock is NOT touched and the resize does NOT count.
    // resizedFrom comes from the authoritative in-transaction value, never the
    // planning snapshot.
    if (rz.refillId) {
      let ok = false;
      let rrDrop = null;
      try {
        const r2 = await db.ref(`refill_requests/${rz.refillId}`).transaction((cur) => {
          if (cur === null) return null;                                 // probe
          if (cur.status !== "open") return;
          if (pickInProgress(cur)) return;                               // never resized mid-pick
          return { ...cur, qty: rz.to, resizedAt: startedAt, resizedFrom: cur.qty ?? rz.from };
        });
        ok = r2.committed && r2.snapshot.exists() && r2.snapshot.val()?.qty === rz.to;
        if (!ok) rrDrop = resizeDropReason("request", {
          committed: r2.committed, exists: r2.snapshot.exists(),
          qty: r2.snapshot.val()?.qty, want: rz.to,
        });
      } catch { ok = false; rrDrop = resizeDropReason("request", { threw: true }); }
      if (!ok) { dropResize(rrDrop || "request_unknown"); continue; }
    }

    // Through safeSet like every other write: `.set()` AND `db.ref(path)` both
    // validate synchronously, so a bare `.set(x).catch()` here is the exact
    // anti-pattern PR #276 removed — the last write in the file whose path
    // components are data-derived.
    if (await setFn(db, `refill_engine/open/${rz.dest}/${rz.pid}/${rz.sizeKey}/qty`, rz.to, `resize ${rz.dest}/${rz.pid}/${rz.sizeKey}`)) resized++;
    else dropResize("lock_write_failed");   // order+request MOVED but the lock did not — inconsistent for one scan
  }
  return { resized, resizeDrops };
}

// ─── APPLY: SATISFIED-BY-STOCK WITHDRAWALS ───────────────────────────────────
// The lock-less half of reconciliation (see the long note above
// `satisfiedClosures` in refill-engine.cjs). Each closure writes exactly ONE
// node — the request's own status. It must never touch
// /refill_engine/open/{dest}/{pid}/{sizeKey}: some OTHER live lock may sit on
// the same cell, and nulling it would strand a request the engine is waiting on.
//
// LIVE CELL RE-CHECK. The transaction guards the STATUS, not the stock condition
// that justified the withdrawal, and the plan came from a snapshot that may be a
// minute old. If the covering units sold or moved in that gap, cancelling is
// wrong AND — for a Missing Sneakers request — unrecoverable: that screen only
// shows products with zero units at BOTH hubs, so nothing ever re-raises the
// ask. An engine-created request would self-heal on the next scan; these do not,
// so they get the extra read. Withdrawals are rare (10 on the day this shipped).
//
// ONE UNIT STILL SATISFIES ONE REQUEST — even here. The plan allocates a cell
// oldest-first across siblings, but this loop re-reads the LIVE cell
// independently per closure, and a naive `live >= s.qty` test would re-open the
// very hole the plan's allocation closes: two siblings each asking 2 against a
// cell the plan saw holding 4, with the live cell since dropped to 2, would BOTH
// pass, and the second would be cancelled against units the first already
// claimed. `consumed` carries the allocation into the apply pass. A closure that
// fails the check consumes nothing — being stale must not deprive a later
// sibling of stock that is genuinely there. (CodeRabbit, PR #332.)
//
// A closure consumes on passing the check, not on the transaction committing. An
// aborted transaction means the request was resolved by someone else in the gap;
// re-crediting its units would need a second pass for a case whose only cost is
// that one sibling stays visible as work until the next scan — the safe
// direction, and self-healing.
//
// db is injected so the whole apply path is testable without firebase-admin.
// TIME-BOXED, like the intent loop. Two serial RTDB round trips per closure, and
// this pass runs BEFORE the intent apply — so an unbounded version could spend
// the whole function budget here and defer every refill of the day. The scenario
// is not hypothetical: it is precisely this PR's own subject. A bulk manual
// transfer covering hundreds of lock-less requests is exactly what produces a
// large satisfiedClosures list.
//
// Stopping early loses nothing — the plan is recomputed from scratch every scan,
// so an unprocessed withdrawal simply re-decides next run. The break is reported
// rather than silent, so the run record never implies the pass completed.
// (CodeRabbit, PR #332.)
async function applySatisfied({ db, closures, startedAt, deadlineMs = Infinity }) {
  let satisfied = 0, stale = 0, deferred = 0;
  // Hub-present withdrawals (shop-source-rule.cjs) a pick beat in the gap: the
  // caller drops the same pass's asks for their cells (Sonnet review, PR #673).
  const refusedHubPresent = [];
  const errors = [];
  const consumed = new Map();
  for (let i = 0; i < closures.length; i++) {
    const s = closures[i];
    if (Date.now() > deadlineMs) {
      // Count from the INDEX, not from satisfied+stale — a closure can also end
      // in neither (a transaction that threw is an error, not a stale skip), so
      // deriving the remainder arithmetically would under-report.
      deferred = closures.length - i;
      errors.push(`satisfied pass hit its time budget — ${deferred} withdrawal(s) defer to the next scan`);
      break;
    }
    // DEACTIVATED-PRODUCT withdrawals carry no stock condition — the request
    // is cancelled because the product is a finished line, not because units
    // arrived — so the live-cell proof below has nothing to verify and would
    // wrongly mark every one of them stale (the cell is empty by definition).
    // The status transaction still guards against a request resolved meanwhile.
    // A hub-present withdrawal is not about the destination's cell (its reason
    // is the hub's presence; it asks for qty 0): no stock read to prove it.
    // A never-kept withdrawal (Concrete perfume) is about the category, not the
    // cell: no stock proof either.
    if (!s.deactivated && !s.hubPresent && !s.neverKept) {
      const cellKey = `${s.dest}|${s.pid}|${s.sizeKey}`;
      const already = consumed.get(cellKey) || 0;
      try {
        const live = (await db.ref(`stock/${s.dest}/${s.pid}/${s.sizeKey}/qty`).once("value")).val();
        if (!(Math.max(Number(live) || 0, 0) >= already + s.qty)) { stale++; continue; }
      } catch {
        // Read failed — we cannot prove the units are still there, so we do not
        // cancel. The next scan re-decides from truth.
        stale++; continue;
      }
      consumed.set(cellKey, already + s.qty);
    }
    try {
      const res = await db.ref(`refill_requests/${s.refillId}`).transaction((cur) => {
        // NULL-TOLERANT (the #199 lesson): the first pass runs against the cold
        // local cache and sees null even when the node exists. Returning
        // undefined there ABORTS permanently — how 2,304 status writes were once
        // silently lost. Returning null re-probes; a missing node no-ops.
        if (cur === null) return null;
        if (cur.status && cur.status !== "open") return;      // resolved meanwhile — leave it
        if (pickInProgress(cur)) return;                      // claimed by a picker — never withdrawn mid-pick
        if (hub3Pull.claimLive(cur, Date.now())) return;      // Hub 3 is sending it right now (hub3PullSend)
        if (s.requireUntouched && !requestUntouched(cur)) return;   // a pick landed in the gap — it wins
        return {
          ...cur,
          status: s.rrStatus,
          resolvedAt: startedAt,
          cancelReason: s.cancelReason,
          // The audit trail a human needs to believe the withdrawal: what the
          // cell held at the moment the engine decided the ask was met — or,
          // for a finished line, the fact that deactivation is the reason.
          ...(s.deactivated
            ? { deactivatedProduct: true }
            : s.neverKept ? { neverKeptAt: s.dest }
              : { satisfiedBy: { location: s.dest, onHand: s.have, requested: s.qty } }),
        };
      });
      if (res?.committed && res.snapshot?.val()?.status === s.rrStatus) satisfied++;
      else if (s.requireUntouched && res?.snapshot?.val()?.status === "open") refusedHubPresent.push(s);
    } catch (e) {
      errors.push(`satisfied ${s.refillId}: ${e?.message || e}`);
    }
  }
  return { satisfied, stale, deferred, errors, refusedHubPresent };
}

// ─── the request + lock records for ONE live intent (pure) ────────────────────
// Extracted so the fields the NEXT scan depends on are testable without
// firebase-admin. A PASS-THROUGH leg (refill-engine.cjs, 2026-09-23) is a
// Central→hub request raised for the shops the hub feeds; its lock MUST carry
// `passThrough`, because that is the only thing that tells the next scan's
// reconcile to judge it by the shops' need rather than the hub's own target —
// without it the leg reads "not needed" and is withdrawn an hour later. The
// request carries the same two fields (inside createdFrom, with the rest of
// its provenance, and `forDests` at the top level so a queue can say who it
// is for) — never undefined: absent unless the intent is a pass-through.
function intentRecords({ intent, startedAt, runId, rrKey, orderId = null, orderCreatedAt = null }) {
  const { productId: pid, size, qty, source, dest } = intent;
  const pt = intent.passThrough
    ? { passThrough: intent.passThrough, forDests: Array.isArray(intent.forDests) ? intent.forDests : [] }
    : null;
  const rr = {
    productId: pid, size, qty, requestingLocation: dest, status: "open",
    createdFrom: { engine: true, runId, source, ...(pt || {}) }, createdAt: startedAt,
    // THE SOURCE TAG (Junid, 1 Nov 2026): the scan is the only requester;
    // refillRequestSourceGuard rejects a request that is neither scan nor Solve.
    requestSource: "scan",
    ...(pt ? { forDests: pt.forDests } : {}),
  };
  const lock = { qty, source, createdAt: startedAt, runId, refillId: rrKey, orderId, orderCreatedAt, ...(pt || {}) };
  return { rr, lock };
}

function shadowSyncUpdates({ shadowNode, products, orders, refillRequests, runId, startedAt, network = null, config = null }) {
      const upd = {};
      const wantOrders = new Set();
      const wantRrs = new Set();
      for (const [dest, byPid] of Object.entries(shadowNode)) {
        for (const [pid, bySize] of Object.entries(byPid)) {
          for (const [sizeKey, s] of Object.entries(bySize)) {
            const p = products[pid] || {};
            // (A store leg FROM CENTRAL — central-fed clothing — shadows as a
            // request row too, never as an order card at a hub.)
            if (!shopUniverse(network, dest) || (s.source === "central" && isCentralFedProduct(config, network, dest, p))) {
              // HUB legs (hub1 AND hub2) shadow as refill_requests rows in
              // their own queue tab — never as clothing-shaped store orders.
              // The pre-2026-08-25 predicate was `dest === "hub2"`, which sent
              // a hub1 shadow plan into the store Clothing queue as a bogus
              // order. hub2 keeps its historic key byte-for-byte; other hubs
              // get the dest in the key so two hubs can't collide on one
              // pid/size. The sweep's SHDWrr- prefix covers both formats.
              const key = dest === "hub2" ? `SHDWrr-${pid}-${sizeKey}` : `SHDWrr-${dest}-${pid}-${sizeKey}`;
              wantRrs.add(key);
              const existing = refillRequests[key];
              upd[`refill_requests/${key}`] = {
                // `size` is a raw-size FIELD, not a key — decode the half-size
                // ("5_5"→"5.5") so queue availability lookups and the UI match.
                productId: pid, size: sizeKey === "_" ? "" : String(sizeKey).replace(/(\d)_(\d)/g, "$1.$2"), qty: s.qty,
                requestingLocation: dest, status: "open", shadow: true,
                // A pass-through preview says who it is for, like the live row.
                ...(s.passThrough ? { forDests: s.forDests || [] } : {}),
                requestSource: "scan",
                createdFrom: { engine: true, shadow: true, runId, source: s.source, ...(s.passThrough ? { passThrough: s.passThrough, forDests: s.forDests || [] } : {}) },
                createdAt: existing?.createdAt || startedAt,
              };
            } else {
              const key = `SHDW-${dest}-${pid}-${sizeKey}`;
              wantOrders.add(key);
              const existing = orders[key];
              const createdAt = existing?.createdAt || startedAt;
              upd[`orders/${key}`] = {
                id: key, productId: pid, productName: p.name || "Unknown",
                productPhoto: p.photo || null, productPhotoUrl: p.photoUrl ?? null,
                size: sizeKey === "_" ? "" : String(sizeKey).replace(/(\d)_(\d)/g, "$1.$2"), sentSize: null, qty: s.qty,
                customerName: "Shop Refill", customerPhone: null,
                hub: s.source, placedAtHub: s.source,
                placedStore: shopUniverse(network, dest) || "central", destShop: dest,
                productType: "clothing", requestDisplay: false, requestDisplayPartner: false,
                status: "incoming", createdAt, updatedAt: startedAt,
                readyAt: null, outOfStockAt: null, comingTomorrowAt: null, collectedAt: null,
                displayRefillScheduledAt: null, displayRefillHub: null, displayRefillStatus: null,
                displayRefilledAt: null, displayRefillStockDepletedAt: null, displayRefilledBy: null,
                clothingRefillStatus: null, clothingRefilledAt: null, clothingOutOfStockAt: null,
                clothingRefilledBy: null,
                autoRefill: true, autoShadow: true, autoRefillPriority: s.priority, autoRefillRunId: runId,
              };
            }
          }
        }
      }
      // Delete stale shadow artifacts (fulfilled plans, live-flipped legs).
      for (const key of Object.keys(orders)) {
        if (key.startsWith("SHDW-") && !wantOrders.has(key)) upd[`orders/${key}`] = null;
      }
      for (const key of Object.keys(refillRequests)) {
        if (key.startsWith("SHDWrr-") && !wantRrs.has(key)) upd[`refill_requests/${key}`] = null;
      }
      return upd;
}

// Intents a refused shop ← Central withdrawal makes redundant: the shop's own
// cell, and any leg raised FOR that shop at the same product/size (pure).
function dropIntentsForRefused(intents, refused) {
  const keys = new Set(refused.map((c) => `${c.dest}|${c.pid}|${c.sizeKey}`));
  return (intents || []).filter((i) => {
    if (keys.has(`${i.dest}|${i.productId}|${i.sizeKey}`)) return false;
    return !(Array.isArray(i.forDests) && i.forDests.some((d) => keys.has(`${d}|${i.productId}|${i.sizeKey}`)));
  });
}

// Is this request claimed by a picker right now? One scoped read of the claim
// itself; an unreadable answer is "claimed" (never touch an order on doubt).
async function requestClaimed(db, refillId) {
  try {
    const p = (await db.ref(`refill_requests/${refillId}/picking`).once("value")).val();
    return pickInProgress({ picking: p });
  } catch { return true; }
}

// The transaction body that closes one /refill_requests row for a plan close
// (lifted out of runScan unchanged so it can be tested without firebase-admin).
function closeRequestTxn(cur, c, startedAt) {
  // NULL-TOLERANT (the #199 lesson, relearned 2026-07-13 the hard
  // way): the FIRST pass runs against the cold local cache and sees
  // null even when the node exists. Returning undefined there ABORTS
  // permanently — 2,304 statuses silently never wrote. Returning
  // null probes: a real node fails the compare and the callback
  // re-runs with true data; a genuinely-missing node no-ops.
  if (cur === null) return null;
  if (cur.status && cur.status !== "open") return;             // resolved meanwhile — leave it
  // A picker has claimed it (RefillQueue writes the marker BEFORE moving
  // stock): no close of any kind lands mid-pick. The caller keeps the lock.
  if (pickInProgress(cur)) return;
  // A shop ← Central withdrawal (lib/shop-source-rule.cjs) is for an UNTOUCHED
  // request only: a pick that landed in the snapshot gap wins, always.
  if (c.requireUntouched && !requestUntouched(cur)) return;
  return {
    ...cur, status: c.rrStatus, resolvedAt: startedAt, ...(c.cancelReason ? { cancelReason: c.cancelReason } : {}),
    // A hub's "out of stock" on a shop line: keep WHEN it was said
    // and WHICH location said it — the refusal write-off counts
    // calendar days by it — and, since 2026-09-23, WHO: the account
    // lands in resolvedBy, the field Central's queue has always
    // written, so the write-off names both the same way. Lines
    // refused before then carry no account and stay as they were.
    ...(c.humanReject && c.refusedAt ? { refusedAt: c.refusedAt } : {}),
    ...(c.humanReject && c.denier ? { refusedByLoc: c.denier } : {}),
    ...(c.humanReject && c.refusedByUid && !cur.resolvedBy ? { resolvedBy: c.refusedByUid } : {}),
    // …and since 2026-09-25 WHICH PHONE, in the field Central's queue writes.
    ...(c.humanReject && c.refusedByDeviceId && !cur.resolvedDeviceId ? { resolvedDeviceId: c.refusedByDeviceId } : {}),
  };
}

// DIVISION-ONLY RUN (Junid, 10 Nov 2026): `runScan({ divisionOnly: true })` —
// reachable only through _runDivisionRelease, never from the schedule (the
// scheduler hands in its own event object). It plans exactly as the hourly scan
// does, then applies ONLY work whose destination is Hub 3, Pine or Concrete:
// no refusal write-off, no Marathon intent/close/resize/retry/streak, no shadow
// sync, no exceptions snapshot, stock audit or confidence write. Marathon's
// lines are raised by the next scheduled run, at their normal time.
// The one-shot flag's claim. Null-tolerant (the #199 lesson): the cold-cache
// first pass sees null and probes; the real pass stamps this run. Claimed only
// when the committed node carries THIS run's id.
function divisionOnceTxn(cur, runId, startedAt) {
  if (cur === null) return null;
  if (!cur || cur.requested !== true || cur.consumedAt) return;
  return { ...cur, consumedAt: startedAt, consumedBy: runId };
}
async function claimDivisionReleaseOnce(db, runId, startedAt) {
  try {
    const res = await db.ref("config/refillEngine/divisionReleaseOnce").transaction((cur) => divisionOnceTxn(cur, runId, startedAt));
    return !!(res && res.committed && res.snapshot && res.snapshot.val() && res.snapshot.val().consumedBy === runId);
  } catch { return false; }
}

// Every list of work the scan applies, cut to Hub 3 / Pine / Concrete
// destinations. Mutates and returns the plan (pure otherwise).
const PLAN_WORK_LISTS = Object.freeze(["intents", "closes", "resizes", "retryOps", "streakOps", "satisfiedClosures"]);
function scopePlanToDivision(plan) {
  const mine = (x) => !!x && concreteDivision.DIVISION_LOCATIONS.includes(x.dest);
  for (const k of PLAN_WORK_LISTS) if (Array.isArray(plan[k])) plan[k] = plan[k].filter(mine);
  return plan;
}

// ─── HUB 3 → HUB 1 / HUB 2 SNEAKER LEG (lib/hub3-pull.cjs, Junid 5 Dec 2026) ──
// Runs after the normal plan is applied, on every scheduled scan (hourly — not
// held for the Central release windows). /config/refillEngine/hub3Pull.mode:
//   off    → nothing (the rollback switch; no deploy needed)
//   shadow → the list it WOULD raise, at /refill_engine/hub3Pull/shadow
//   live   → /refill_requests rows (source hub3, createdFrom.via hub3_pull),
//            no engine lock: the engine counts them as inbound/promised.
// Reads: keyed only — Hub 3's cells for candidate products when the scan did
// not load Hub 3, the website reservations of those products, and its own
// small proven node. Never throws: a failure is logged on the run record.
async function applyHub3Pull({ db, plan, config, products, stock, refillRequests, openIndex, movements, runId, startedAt, nowMs, paused, ledgerDays = MOVEMENTS_WINDOW_DAYS, receivingHold: rhold = null }) {
  const cfg = hub3Pull.hub3PullConfig(config, ledgerDays);
  // The mirror of open rows is kept whatever the mode, so rows raised before a
  // switch-off can still be answered from the Hub 3 tab.
  const mirror = {};
  for (const [id, r] of Object.entries(refillRequests || {})) if (hub3Pull.isHub3PullRow(r) && r.status === "open" && !r.shadow) mirror[id] = hub3Pull.openMirrorEntry(r);
  // The snapshot is minutes old: a row Hub 3 answered meanwhile must not come
  // back. One keyed status read per mirrored row (a handful).
  await Promise.all(Object.keys(mirror).map(async (id) => {
    const st = await db.ref(`refill_requests/${id}/status`).once("value").then((x) => x.val()).catch(() => "open");
    if (st !== "open") delete mirror[id];
  }));
  const writeMirror = () => safeSet(db, hub3Pull.OPEN_PATH, Object.keys(mirror).length ? mirror : null, "hub3Pull open mirror");
  // OFF (the rollback) or Hub 3 PAUSED: nothing new is raised, but rows already
  // open are still withdrawn when no longer needed and closed from the ledger
  // when sent — the engine's satisfied pass leaves Hub 3 rows to this leg, so
  // nothing else would (Sonnet review, #1118).
  const idle = cfg.mode === "off" || !!(paused && paused.has(hub3Pull.HUB3));
  const openRows = Object.values(refillRequests || {}).filter((r) => hub3Pull.isHub3PullRow(r) && r.status === "open");
  if (idle && !openRows.length) {
    await writeMirror();
    return cfg.mode === "off" ? { mode: "off", open: Object.keys(mirror).length } : { mode: cfg.mode, skipped: "hub3_paused" };
  }
  const cands = idle ? [] : (plan.hub3PullCandidates || []).filter((c) => hub3Pull.isSneaker(products[c.pid]));
  const pids = [...new Set([...cands.map((c) => c.pid), ...openRows.map((r) => r.productId)])].filter(Boolean);
  const view = { central: stock.central || {}, hub1: stock.hub1 || {}, hub2: stock.hub2 || {}, hub3: {} };
  const reservations = {};
  await Promise.all(pids.map(async (pid) => {
    const [h3, res] = await Promise.all([
      stock.hub3 ? Promise.resolve(stock.hub3[pid] || null) : db.ref(`stock/hub3/${pid}`).once("value").then((x) => x.val()),
      db.ref(`online_reservations/${pid}`).once("value").then((x) => x.val()),
    ]);
    if (h3) view.hub3[pid] = h3;
    if (res) reservations[pid] = res;
  }));
  const proven = (await db.ref(hub3Pull.PROVEN_PATH).once("value")).val() || {};
  const p = hub3Pull.planHub3Pull({ nowMs, config, products, stock: view, candidates: cands, refillRequests, openIndex, movements, reservations, proven, ledgerDays, idle, ...(rhold ? { holdCentralFirst: true, holdCells: rhold.holdCells, holdPids: rhold.holdPids } : {}) });
  const summary = { mode: cfg.mode, candidates: cands.length, considered: p.considered, planned: p.intents.length, capped: p.capped, cappedByHub: p.cappedByHub, plannedByHub: { hub1: p.intents.filter((i) => i.dest === "hub1").length, hub2: p.intents.filter((i) => i.dest === "hub2").length }, withdrawals: p.withdrawals.length, skipped: p.skipped, byStep: {} };
  for (const i of p.intents) summary.byStep[i.step] = (summary.byStep[i.step] || 0) + 1;
  if (Object.keys(p.provenWrites).length) {
    const upd = Object.fromEntries(Object.entries(p.provenWrites).map(([k, v]) => [`${hub3Pull.PROVEN_PATH}/${k}`, v]));
    await safeUpdate(db, upd, "hub3Pull proven");
    summary.proven = Object.keys(p.provenWrites).length;
  }
  const rowOf = (i) => ({ dest: i.dest, productId: i.productId, name: products[i.productId]?.name || null, size: i.size, qty: i.qty, step: i.step,
    hub3Have: i.hub3Have, hub3Free: i.hub3Free, destHave: i.destHave, target: i.target, hub3LastSaleAt: i.hub3LastSaleAt || null, evidence: i.evidence || null,
    ...(i.supersedes ? { supersedes: i.supersedes, supersededQty: i.supersededQty } : {}) });
  summary.zeroSize = cfg.zeroSize;
  if (p.pineExcluded.length) summary.pineExcluded = p.pineExcluded.length;
  // ZERO-SIZE DRY RUN: the list the rule would raise, written every scan in
  // "shadow" (nothing raised from it).
  if (cfg.zeroSize === "shadow" && !idle) {
    const zByHub = { hub1: 0, hub2: 0 };
    for (const z of p.zeroShadow) zByHub[z.dest] = (zByHub[z.dest] || 0) + 1;
    await safeSet(db, hub3Pull.ZERO_SHADOW_PATH, { computedAt: startedAt, runId, byHub: zByHub, intents: p.zeroShadow.map(rowOf), pineExcluded: p.pineExcluded }, "hub3Pull zeroShadow");
    summary.zeroShadow = zByHub;
  } else if (cfg.zeroSize !== "shadow") {
    // Not in dry run: no stale list lingers.
    await safeSet(db, hub3Pull.ZERO_SHADOW_PATH, null, "hub3Pull zeroShadow clear");
  }
  // Rows whose send landed but never closed: closed as SENT from the ledger.
  // In every non-off mode (it records what already happened; it raises nothing).
  let finalized = 0;
  for (const f of p.finalize) {
    const cell = (await db.ref(require("./lib/admin-movement.cjs").cellPath(hub3Pull.HUB3, f.pid, f.size)).once("value")).val();
    const hub3QtyAfter = cell && typeof cell.qty === "number" ? cell.qty : 0;
    const res = await db.ref(`refill_requests/${f.refillId}`).transaction((cur) => {
      if (cur == null) return null;
      if (hub3Pull.claimLive(cur, Date.now())) return undefined;
      return hub3Pull.answerTxn(cur, { send: f.qty, nowIso: startedAt, uid: "system:hub3-pull-finalize", hub3QtyAfter, movementId: `h3p_${f.refillId}` });
    }).catch(() => null);
    if (res && res.committed && res.snapshot.val()?.status === "fulfilled") { finalized++; delete mirror[f.refillId]; }
  }
  if (finalized) summary.finalized = finalized;
  if (cfg.mode === "shadow" && !idle) {
    await safeSet(db, hub3Pull.SHADOW_PATH, { computedAt: startedAt, runId, config: cfg, summary, intents: p.intents.map(rowOf), withdrawals: p.withdrawals }, "hub3Pull shadow");
    await writeMirror();
    return summary;
  }
  // LIVE (and OFF/PAUSED, withdrawals only). Withdrawals first (Central comes
  // first), each a guarded transaction.
  let withdrawn = 0;
  const withdrawnIds = new Set();
  for (const w of p.withdrawals) {
    const res = await db.ref(`refill_requests/${w.refillId}`).transaction((cur) => {
      if (cur == null) return null;
      if (cur.status !== "open" || Number(cur.sentQty) > 0 || cur.picking || hub3Pull.claimLive(cur, Date.now()) || !hub3Pull.isHub3PullRow(cur)) return undefined;
      return { ...cur, status: "cancelled", cancelReason: w.cancelReason, resolvedAt: startedAt };
    }).catch(() => null);
    if (res && res.committed && res.snapshot.val()?.status === "cancelled") { withdrawn++; withdrawnIds.add(w.refillId); delete mirror[w.refillId]; }
  }
  summary.withdrawn = withdrawn;
  if (idle) {
    summary.open = Object.keys(mirror).length;
    if (paused && paused.has(hub3Pull.HUB3)) summary.skipped = "hub3_paused";
    await writeMirror();
    return summary;
  }
  let created = 0;
  const upd = {};
  // A superseding zero-size row is raised only once the row it replaces has
  // been withdrawn (a row being sent or picked meanwhile stands as it is).
  const toRaise = p.intents.filter((i) => !i.supersedes || withdrawnIds.has(i.supersedes));
  if (toRaise.length < p.intents.length) summary.supersedeSkipped = p.intents.length - toRaise.length;
  for (const intent of toRaise) {
    const key = db.ref("refill_requests").push().key;
    upd[`refill_requests/${key}`] = hub3Pull.pullRequestRecord({ intent, startedAt, runId });
  }
  if (Object.keys(upd).length && await safeUpdate(db, upd, "hub3Pull requests", { strict: true })) {
    created = toRaise.length;
    for (const [path, rr] of Object.entries(upd)) mirror[path.slice("refill_requests/".length)] = hub3Pull.openMirrorEntry(rr);
  } else if (toRaise.some((i) => i.supersedes)) {
    // The old rows were withdrawn but the new ones did not land: the cells are
    // candidates again next scan (the engine no longer sees them inbound).
    summary.supersedeLost = toRaise.filter((i) => i.supersedes).length;
    console.warn(`hub3Pull: ${summary.supersedeLost} superseded rows withdrawn, replacements not written — re-raised next scan`);
  }
  summary.created = created;
  summary.open = Object.keys(mirror).length;
  await writeMirror();
  await safeSet(db, `${hub3Pull.SHADOW_PATH.replace(/shadow$/, "lastLive")}`, { computedAt: startedAt, runId, summary, intents: toRaise.map(rowOf) }, "hub3Pull lastLive");
  return summary;
}

// ─── PINE DESIGNER MOVE upkeep (lib/pine-designer.cjs, Junid 5 Dec 2026) ─────
// Raises nothing: the rows were raised once by scripts/pine-designer-raise.mjs.
// Every scan rebuilds the Concrete tab's small mirror from the open rows, and
// with /config/refillEngine/pineDesigner/mode = "off" (the rollback) withdraws
// every open row nobody is sending and nothing has moved for. Never throws.
async function applyPineDesigner({ db, config, refillRequests, movements, startedAt, nowMs }) {
  const moved = new Set();
  for (const m of movements || []) if (m && m.link && m.link.refillId) moved.add(String(m.link.refillId));
  const plan = pineDesigner.planUpkeep({ config, refillRequests, movedRefillIds: moved, nowMs });
  const mirror = plan.mirror;
  // The snapshot is minutes old: a row answered meanwhile must not come back.
  await Promise.all(Object.keys(mirror).map(async (id) => {
    const st = await db.ref(`refill_requests/${id}/status`).once("value").then((x) => x.val()).catch(() => "open");
    if (st !== "open") delete mirror[id];
  }));
  let withdrawn = 0;
  for (const id of plan.withdrawals) {
    const res = await db.ref(`refill_requests/${id}`).transaction((cur) => {
      if (cur == null) return null;
      if (cur.status !== "open" || Number(cur.sentQty) > 0 || pineDesigner.claimLive(cur, Date.now()) || !pineDesigner.isPineDesignerRow(cur)) return undefined;
      return { ...cur, status: "cancelled", cancelReason: pineDesigner.WITHDRAW_REASON, resolvedAt: startedAt };
    }).catch(() => null);
    const after = res && res.snapshot ? res.snapshot.val() : null;
    if (res && res.committed && after?.status === "cancelled") withdrawn++;
    else if (after && after.status === "open") mirror[id] = pineDesigner.openMirrorEntry(after);
  }
  // Rows raised AFTER this scan's snapshot (the raise script ran meanwhile)
  // are in the live mirror but not in `mirror`: keep any whose row is still
  // open, so the scan never blanks a fresh batch (architect review).
  const live = (await db.ref(pineDesigner.OPEN_PATH).once("value").then((x) => x.val()).catch(() => null)) || {};
  const withdrawnIds = new Set(plan.withdrawals);
  await Promise.all(Object.keys(live).filter((id) => !(id in mirror) && !withdrawnIds.has(id) && !(refillRequests && refillRequests[id])).map(async (id) => {
    const row = await db.ref(`refill_requests/${id}`).once("value").then((x) => x.val()).catch(() => null);
    if (pineDesigner.isPineDesignerRow(row) && row.status === "open") mirror[id] = pineDesigner.openMirrorEntry(row);
  }));
  await safeSet(db, pineDesigner.OPEN_PATH, Object.keys(mirror).length ? mirror : null, "pineDesigner open mirror");
  return { mode: plan.mode, open: Object.keys(mirror).length, oldestOpenDays: plan.oldestOpenDays, ...(plan.withdrawals.length ? { withdrawn } : {}) };
}

async function runScan(opts) {
  let divisionOnly = !!(opts && opts.divisionOnly === true && opts.__oneOff === "division-release");
  const db = admin.database();
  const nowMs = Date.now();
  const runId = new Date(nowMs).toISOString().slice(0, 16).replace(/:/g, "-") + (divisionOnly ? "-division" : ""); // 2026-07-12T10-15
  const startedAt = new Date(nowMs).toISOString();

  // ── claim (null-tolerant: cold-cache first pass sees null) ─────────────────
  const lockRef = db.ref("refill_engine/lock");
  const lockRes = await lockRef.transaction((cur) => {
    if (cur && nowMs - (cur.ts || 0) < LOCK_STEAL_MS) return; // held → abort
    return { ts: nowMs, runId };
  });
  if (!lockRes.committed || lockRes.snapshot.val()?.runId !== runId) return;

  const counts = { intents: 0, shadow: 0, closes: 0, exceptions: 0, errors: [] };
  try {
    const config = (await db.ref("config/refillEngine").once("value")).val();
    // ── scanIntervalMinutes IS NOT A DIAL ────────────────────────────────────
    // It has never been read by any code — cadence is owned by the schedule on
    // the exported function, which Cloud Scheduler enforces. Left in the
    // database it reads as the control for exactly the thing it cannot change,
    // which is how a 15-minute overnight cadence survived unquestioned.
    //
    // NOT wired up deliberately. Making it a live throttle would mean gating the
    // run on a persisted last-run time, and a misread there stops refill intents
    // being created at all — a silent outage of the thing that restocks shops,
    // traded for a dial whose job the schedule already does. The live control
    // that DOES exist and is honoured on every run is `enabled`.
    //
    // ACTION FOR THE OWNER: delete /config/refillEngine/scanIntervalMinutes in
    // the console. This warning exists so it cannot be forgotten quietly — a
    // code change cannot remove a database field.
    if (config && config.scanIntervalMinutes !== undefined) {
      console.warn(
        "refillHealthScan: /config/refillEngine/scanIntervalMinutes is DEAD and controls nothing " +
        `(value: ${JSON.stringify(config.scanIntervalMinutes)}). Cadence comes from the function's ` +
        "schedule (every 60 minutes from 07:00 to 19:00, Africa/Johannesburg). Delete the field."
      );
    }
    if (!config || config.enabled !== true) {
      await db.ref(`refill_engine/runs/${runId}`).set({ startedAt, skipped: "engine disabled" });
      await skipWatch.noteSkip(db, runId, "engine disabled");
      return;
    }
    // RECEIVING SESSION (owner decision 2026-07-12 v6): while Central is
    // receiving/counting/distributing a supplier shipment, automation must not
    // interrupt the receiving process. S125 Part 3 (Junid, 19 Dec 2026) narrowed
    // the stand-down to what that needs: only legs whose SOURCE is Central (and
    // hub cells Central's distribution credited this session) are held, plus the
    // Central write-offs, exceptions/confidence/audit writes and the one-shot
    // division release. Shop-from-hub and hub-from-hub work keeps flowing every
    // hour. Nothing is stored for a held leg: the first scan after the session
    // closes recomputes it, and the lock/inbound dedupe raises it once.
    // S125 (Junid, 19 Dec 2026): the pause is never open-ended. A session with no
    // receiving activity for 2 h, or still open at 19:00, is closed here the way
    // the Health button closes it, and THIS run carries on as a normal run.
    const receiving = await receivingSession.resolveReceivingSession(db, nowMs);
    if (receiving.closed) counts.receivingSessionAutoClosed = receiving.reason;
    const liveReceive = receiving.paused === true;
    // ONE-SHOT DIVISION RELEASE (Junid, 10 Nov 2026): a person writes
    // config/refillEngine/divisionReleaseOnce = { requested: true } and runs the
    // scheduler job once; THIS run claims the flag (transaction — two runs can
    // never both claim it) and goes division-only. The flag is spent. Claimed only past the
    // early exits (engine off, receiving session), so a skipped run never burns it.
    if (!divisionOnly && !liveReceive && config?.divisionReleaseOnce?.requested === true && !config.divisionReleaseOnce.consumedAt) {
      if (await claimDivisionReleaseOnce(db, runId, startedAt)) divisionOnly = true;
    }
    // The network registry: sections, and which locations are LIVE. Only the
    // legs it allows are read at all — a location that is not live costs no
    // stock read and gets no routing (lib/network-registry.cjs).
    const network = await loadNetwork(db, { nowMs });
    // config.routes names today's legs; a live location it does not name is
    // routed by the registry — a hub from Central, a store from every hub that
    // holds any of its back stock (engine.networkRouting). The read list is
    // the allowed legs' two ends and nothing else.
    const routing = engine.networkRouting(config, network);
    const liveRoutes = routing.routes;
    const locs = [...new Set([...Object.keys(liveRoutes), ...Object.values(liveRoutes), ...routing.locs])];
    // The ledger window must cover the LONGEST lookback that reads it — the
    // confidence score (30d) and the config-adjustable confirmed-out window —
    // else arrivals older than the window silently stop counting as lift
    // evidence and a size stays confirmed-out longer than configured.
    const windowDays = Math.max(MOVEMENTS_WINDOW_DAYS, (Number(config.confirmedOutDays) || 14) + 1);
    const windowStart = new Date(nowMs - windowDays * 864e5).toISOString();
    const [targetDecisions, targets, products, openIndex, refillRequests, orders, rejectStreak, retryState, heldLines, writeoffCursors, locations, movementsSnap, ...stockSnaps] = await Promise.all([
      db.ref("stock_targets_decisions").once("value").then((s) => s.val() || {}),
      db.ref("stock_targets").once("value").then((s) => s.val() || {}),
      db.ref("products").once("value").then((s) => s.val() || {}),
      db.ref("refill_engine/open").once("value").then((s) => s.val() || {}),
      db.ref("refill_requests").once("value").then((s) => s.val() || {}),
      db.ref("orders").once("value").then((s) => s.val() || {}),
      db.ref("refill_engine/rejectStreak").once("value").then((s) => s.val() || {}),
      db.ref("refill_engine/retryState").once("value").then((s) => s.val() || {}),
      // Count-integrity hold lane: central→hub credits parked in transit until
      // the owner releases the box. computeRefillPlan counts them as INBOUND —
      // without this read every held cell double-orders (see refill-engine.cjs).
      db.ref("settings/stockHold/held").once("value").then((s) => s.val() || {}),
      // Refusal write-off cursors: one small entry per cell ever written off
      // (the run it consumed), so a run is never written off twice.
      db.ref("refill_engine/refusalWriteoffCursor").once("value").then((s) => s.val() || {}),
      // The location registry (~10 tiny rows): which ids are SHOPS, so the
      // shop-source rule (lib/shop-source-rule.cjs) never depends on a list in
      // code. A failed read fails the scan like every other read here — never
      // a scan run with the registry silently missing.
      db.ref("locations").once("value").then((s) => s.val() || null),
      db.ref("stock_movements").orderByChild("ts").startAt(windowStart).once("value"),
      ...locs.map((l) => db.ref(`stock/${l}`).once("value").then((s) => [l, s.val() || {}])),
    ]);
    const stock = Object.fromEntries(stockSnaps);
    const movements = Object.values(movementsSnap.val() || {});

    // ── WRITE-OFF AFTER 3 REJECTS IN A ROW (owner rule 2026-09-23; 3 uninterrupted rejects since 5 Dec 2026)
    // BEFORE the engine plans: a location (Hub 1, Hub 2, Central) that rejected
    // one size 3 times with no stock movement of it in between has its paper count for that
    // one cell erased, through applyMovementAdmin. The snapshot is patched to
    // match, so THIS scan already plans from the empty cell — the item leaves
    // Recount Needed and the cell asks upstream as usual. Every input is one
    // the scan has already read; the only extra reads are a user's name per
    // refuser and the ledger row per write-off. A failure here is logged and
    // the scan carries on (the next run re-plans from the same records).
    if (!divisionOnly) try {
      const woSnap = { nowMs, config, stock, products, refillRequests, movements, rejectStreak, cursors: writeoffCursors, windowStartMs: Date.parse(windowStart), network };
      const wo = refusalWriteoff.planRefusalWriteoffs(woSnap);
      // A paused location (Hub 3 being counted) takes no write-off: the count
      // is the truth there, never a refusal history.
      wo.writeoffs = pausedLocations.withoutPausedWriteoffs(wo.writeoffs, pausedLocations.pausedLocationSet(config));
      // CENTRAL RECEIVE HOLD: a Central cell is being counted; no write-off erases it now.
      if (liveReceive) wo.writeoffs = pausedLocations.withoutPausedWriteoffs(wo.writeoffs, new Set([receivingHold.CENTRAL]));
      if (wo.writeoffs.length) {
        const r = await refusalWriteoff.applyRefusalWriteoffs({
          db, writeoffs: wo.writeoffs, snapshot: woSnap, nowMs, runId,
          update: (patch, label) => safeUpdate(db, patch, label),
          maxPerRun: config.refusalWriteoff?.maxPerRun, deadlineMs: Date.now() + 60e3,
        });
        if (r.deferredForTime) counts.refusalWriteoffNextRun = r.deferredForTime;
        counts.refusalWriteoffs = r.applied.length;
        counts.refusalWriteoffUnits = r.units;
        if (r.skipped.length) counts.refusalWriteoffSkipped = r.skipped.slice(0, 25);
      }
      if (wo.deferred.length) counts.refusalWriteoffDeferred = wo.deferred.length;
    } catch (e) {
      counts.errors.push(`refusal write-off: ${String(e && e.message ? e.message : e)}`);
    }

    // PAUSED LOCATIONS (/config/refillEngine/pausedLocations/{loc} = true —
    // Hub 3 while it is recounted, Junid 6 Nov 2026): the plan is computed as
    // always, then the paused location's share AS A DESTINATION is held — no
    // new request, close, resize or retry there. Nothing paused → the same
    // plan object, unchanged.
    const paused = pausedLocations.pausedLocationSet(config);
    // SEATING (lib/concrete-division.cjs): a scoped read of the three division
    // locations only, and only with the division's key on. Anything holding
    // units there is seated; the plan reads this scan's seats, written below.
    let seatPlan = null;
    let ownerPlan = null;
    if (concreteDivision.concreteDivisionPolicy(config)) {
      const scoped = (path) => Promise.all(concreteDivision.DIVISION_LOCATIONS.map(
        (l) => db.ref(`${path}/${l}`).once("value").then((s) => [l, s.val() || {}]))).then(Object.fromEntries);
      // Seats, and the tombstones a release leaves (so a moved-out product's
      // leftover zero cells do not seat it again) — three small nodes each.
      const [seats, releases] = await Promise.all([scoped(concreteDivision.SEATS_PATH), scoped(concreteDivision.SEAT_RELEASES_PATH)]);
      seatPlan = concreteDivision.planSeats({ rawStock: stock, seats, movements, releases, products, nowIso: new Date(nowMs).toISOString() });
      // ONE SHOP PER PRODUCT (Junid, 24 Nov 2026): a non-footwear product seated
      // at both Pine and Concrete is supplied to one of them. The owners are one
      // small node (only products seated at both), decided once and kept.
      const owners = (await db.ref(concreteDivision.DIVISION_OWNER_PATH).once("value")).val() || {};
      ownerPlan = concreteDivision.planDivisionOwners({ seats: seatPlan.effective, rawStock: stock, openIndex, refillRequests, owners, products, nowIso: new Date(nowMs).toISOString() });
      // PERSIST FIRST (CodeRabbit, #978): an owner the plan acts on must be the
      // one the next scan reads. If the write fails, this scan plans with the
      // owners already stored only — a new decision waits for a scan that saves it.
      if (Object.keys(ownerPlan.writes).length) {
        const ownerUpd = Object.fromEntries(Object.entries(ownerPlan.writes).map(([pid, v]) => [`${concreteDivision.DIVISION_OWNER_PATH}/${pid}`, v]));
        if (await safeUpdate(db, ownerUpd, "division owners")) {
          counts.divisionOwners = { decided: ownerPlan.decided, cleared: ownerPlan.cleared };
        } else {
          // Stored owners stand; a product decided only now is HELD at both shops
          // (no new request at either) until a later scan saves its owner.
          const stored = Object.fromEntries(Object.entries(owners).filter(([, v]) => v && typeof v === "object"));
          for (const [pid, v] of Object.entries(ownerPlan.writes)) if (v && !stored[pid]) stored[pid] = { hold: true };
          ownerPlan = { ...ownerPlan, effective: stored };
          counts.divisionOwnersHeldUnsaved = Object.values(stored).filter((v) => v.hold === true).length;
        }
      }
    }
    const seatArgs = seatPlan ? { seats: seatPlan.effective, divisionOwners: ownerPlan ? ownerPlan.effective : {} } : {};
    // CENTRAL RECEIVE HOLD: sources whose legs wait, and the hub cells Central's
    // distribution credited this session (units that may still be in boxes).
    const holdSources = liveReceive ? new Set([receivingHold.CENTRAL]) : new Set();
    // The guard must never switch itself off: an unreadable open time falls back to 12 h ago.
    const sessionOpenedMs = liveReceive ? receivingHold.sessionOpenedMs(receiving.openedAt, nowMs) : null;
    // The movements above were read in the SAME batch as the stock cells, and Central's
    // distribution does not take the run lock: a credit can be in a stock cell that this
    // snapshot holds with no movement beside it (CodeRabbit, #1276). So while a receive is
    // live, read this session's movements again NOW, after every stock read, and guard on both.
    let guardMovements = movements;
    if (liveReceive) {
      try {
        const fresh = (await db.ref("stock_movements").orderByChild("ts").startAt(new Date(sessionOpenedMs).toISOString()).once("value")).val();
        guardMovements = [...movements, ...Object.values(fresh || {})];
      } catch (e) {
        counts.errors.push(`receiving hold movements re-read: ${String(e && e.message ? e.message : e)}`);
      }
    }
    const holdCells = liveReceive
      ? receivingHold.centralFedCells({ movements: guardMovements, openedAtMs: sessionOpenedMs, encodeSizeKey: engine.encodeSizeKey })
      : new Set();
    const holdPids = liveReceive ? receivingHold.receivedPids({ movements: guardMovements, openedAtMs: sessionOpenedMs }) : new Set();
    const plan = pausedLocations.withoutPausedDestinations(engine.computeRefillPlan({
      nowMs, config, targets, stock, products, openIndex, refillRequests, orders, movements, targetDecisions, rejectStreak, retryState, heldLines, locations,
      network, holdSources, holdCells, ...seatArgs,
    }), paused);
    if (liveReceive) counts.receivingHold = receivingHold.holdSummary({
      session: { openedAt: receiving.openedAt, deadlineMs: receiving.deadlineMs },
      held: plan.held || {},
    });
    if (seatPlan && Object.keys(seatPlan.writes).length) {
      const seatUpd = Object.fromEntries([
        ...Object.entries(seatPlan.writes).map(([k, v]) => [`${concreteDivision.SEATS_PATH}/${k}`, v]),
        ...Object.entries(seatPlan.releaseWrites || {}).map(([k, v]) => [`${concreteDivision.SEAT_RELEASES_PATH}/${k}`, v]),
      ]);
      if (await safeUpdate(db, seatUpd, "division seats")) counts.seats = { seated: seatPlan.seated, released: seatPlan.released };
    }
    if (ownerPlan) counts.divisionOwnersHeld = Object.keys(ownerPlan.effective).length;
    if (paused.size) counts.paused = { locations: [...paused].sort(), held: plan.pausedDropped || {} };
    if (divisionOnly) {
      scopePlanToDivision(plan);
      counts.scope = "division";
    }
    counts.errors.push(...plan.errors);

    // ── apply closes ──────────────────────────────────────────────────────────
    // Lock removals are a plain bulk update, but refill_request statuses and
    // order deletions are CONDITIONAL transactions (review 2026-07-13): the
    // plan was computed from a snapshot that may be a minute old — a request
    // fulfilled or an order resolved in the meantime must never be clobbered
    // by a stale cancel/delete. A skipped conditional simply re-reconciles on
    // the next scan (stateless).
    if (plan.closes.length) {
      // ORDER OF OPERATIONS (Sonnet MEDIUM, 2026-07-13): for withdraw-type
      // closes the order transaction runs FIRST and is the decider — if it
      // bails (the card was touched by a fulfilment in the snapshot gap), the
      // request is NOT cancelled and the lock is NOT removed; the next scan
      // re-reconciles from truth. This keeps orders/{id} and
      // refill_requests/{id} from ever disagreeing about what happened.
      let applied = 0, withdrawn = 0;
      const refusedHubPresent = [];
      for (const c of plan.closes) {
        let proceed = true;
        // Same backstop for a withdrawal that deletes an order: a claimed
        // request keeps its order (and, below, its lock) — CodeRabbit, PR #677.
        if (c.removeOrderId && c.refillId && await requestClaimed(db, c.refillId)) continue;
        if (c.removeOrderId) {
          try {
            const res = await db.ref(`orders/${c.removeOrderId}`).transaction((cur) => {
              if (!cur) return null;                                     // already gone — fine
              if (cur.clothingRefillStatus != null || cur.clothingPlanGen != null || !cur.autoRefill) return; // touched — abort
              return null;
            });
            proceed = res.committed;
          } catch { proceed = false; }
        }
        if (!proceed) continue;   // fulfilment won the race — leave rr + lock for the next scan
        if (c.refillId && c.rrStatus) {
          try {
            const res = await db.ref(`refill_requests/${c.refillId}`).transaction((cur) => closeRequestTxn(cur, c, startedAt));
            // A withdrawal that must find the request untouched and did not
            // (picked, or resolved, in the gap) keeps its lock: the lock is
            // what tells the next scan the shop's units are already coming.
            // Only a request still OPEN was refused (a pick won); one resolved
            // elsewhere just keeps its lock for the normal close next scan.
            if (c.requireUntouched && !(res && res.committed)) { if (res?.snapshot?.val()?.status === "open") refusedHubPresent.push(c); continue; }
            // ANY close the request refused while still OPEN (a pick in
            // progress) keeps its lock: the lock is the engine's record that
            // units are coming. Only a request resolved elsewhere loses it.
            if (!(res && res.committed) && res?.snapshot?.val()?.status === "open") continue;
            // The plan said "human reject", but the LIVE request resolved as
            // fulfilled in the snapshot gap (contradictory human actions in one
            // window): the fulfilment wins — never record a strike against a
            // request that was actually served; reset instead (fulfilment
            // resets, same as the fulfilled-close path).
            if (res && !res.committed && res.snapshot?.val()?.status === "fulfilled" && c.streakOp?.op === "inc") {
              c.streakOp = { op: "reset" };
            }
          } catch {
            if (c.requireUntouched) { refusedHubPresent.push(c); continue; }   // outcome unknown — keep the lock, the next scan re-decides
            // Transaction outcome unknown (network) — drop an inc rather than
            // risk a false strike; the reject, if real, recurs via the rr
            // branch on a later scan. Resets stay (benign either way).
            if (c.streakOp?.op === "inc") delete c.streakOp;
          }
        }
        // Lock removal + this close's streak op in ONE multi-path update: a
        // bailed close (proceed=false above) applies neither, and a lost
        // fulfilment-reset re-emerges with the close itself on the next scan
        // (the lock still exists) instead of being a one-shot event.
        const closeUpd = { [`refill_engine/open/${c.dest}/${c.pid}/${c.sizeKey}`]: null };
        if (c.streakOp) {
          closeUpd[`refill_engine/rejectStreak/${c.dest}/${c.pid}/${c.sizeKey}`] =
            c.streakOp.op === "inc" ? { count: c.streakOp.count, lastTs: c.streakOp.ts, by: c.streakOp.by || null } : null;
        }
        // Count what ACTUALLY landed. The run record is the audit trail read
        // during an incident — it must not assert closes that never happened.
        if (!(await safeUpdate(db, closeUpd, `close ${c.dest}/${c.pid}/${c.sizeKey}`))) continue;
        applied++;
        if (c.cancelReason) withdrawn++;
      }
      counts.closes = applied;
      if (withdrawn) counts.withdrawn = withdrawn;
      // The plan released a withdrawn request's inbound and may have re-raised
      // the shop's need in the SAME pass (shop ← hub, or a hub ← Central
      // pass-through for the shop). A withdrawal the apply refused — a pick
      // won — leaves the Central request live, so those intents would ask a
      // second time: drop them; the next scan re-plans from truth (Fable
      // review, PR #673).
      if (refusedHubPresent.length) {
        plan.intents = dropIntentsForRefused(plan.intents, refusedHubPresent);
        counts.hubPresentRefused = refusedHubPresent.length;
      }
    }

    // ── apply satisfied-by-stock withdrawals ─────────────────────────────────
    // The lock-less half of reconciliation (see the long note above
    // `satisfiedClosures` in refill-engine.cjs). These requests have NO entry in
    // /refill_engine/open, so this loop deliberately writes exactly ONE node
    // each — the request's own status. It must never touch
    // /refill_engine/open/{dest}/{pid}/{sizeKey}: some OTHER live lock may sit
    // on the same cell, and nulling it would strand a request the engine is
    // still waiting on.
    //
    // Same null-tolerant conditional transaction as the close path, and for the
    // same reason (#199): the first callback pass runs against a cold local
    // cache and sees null even when the node exists — returning `undefined`
    // there aborts permanently, which is how 2,304 status writes were once
    // silently lost. Returning null re-probes; a genuinely absent node no-ops.
    //
    // The `status === "open"` guard is the whole safety story for the race with
    // a picker: if Central fulfilled or rejected the request in the snapshot
    // gap, that write wins and this one stands down. The next scan re-decides
    // from truth, exactly like every other reconciliation here.
    if (plan.satisfiedClosures?.length) {
      // Half the function's apply budget, so a huge satisfied list can never
      // starve the intent loop that follows (which takes the other half).
      const r = await applySatisfied({
        db, closures: plan.satisfiedClosures, startedAt, deadlineMs: nowMs + 100e3,
      });
      if (r.satisfied) counts.satisfied = r.satisfied;
      // Reported so a run record never asserts a withdrawal that did not happen.
      if (r.stale) counts.satisfiedStale = r.stale;
      if (r.deferred) counts.satisfiedDeferred = r.deferred;
      counts.errors.push(...r.errors);
      if (r.refusedHubPresent && r.refusedHubPresent.length) {
        plan.intents = dropIntentsForRefused(plan.intents, r.refusedHubPresent);
        counts.hubPresentRefused = (counts.hubPresentRefused || 0) + r.refusedHubPresent.length;
      }
    }

    // ── apply the deficit-loop's self-heal streak resets ──────────────────────
    // (Close-derived ops ride inside each close's own update above.) These are
    // recomputed from live state every scan, so a lost write simply reappears.
    // Staff can also delete a streak from Health — "Recounted, ask again" —
    // via the delete-only rules carve-out on /refill_engine/rejectStreak.
    if (plan.streakOps && plan.streakOps.length) {
      // A cell whose close carried a streak op THIS scan must not also take a
      // snapshot-derived self-heal reset — the close's op (e.g. a fresh inc)
      // is newer truth and would be clobbered to null.
      const closedCells = new Set((plan.closes || []).filter((c) => c.streakOp).map((c) => `${c.dest}|${c.pid}|${c.sizeKey}`));
      const upd = {};
      for (const op of plan.streakOps) {
        if (closedCells.has(`${op.dest}|${op.pid}|${op.sizeKey}`)) continue;
        upd[`refill_engine/rejectStreak/${op.dest}/${op.pid}/${op.sizeKey}`] =
          op.op === "inc" ? { count: op.count, lastTs: op.ts, by: op.by || null } : null;
      }
      // Reported only when the write actually landed (see the close loop).
      const ok = Object.keys(upd).length ? await safeUpdate(db, upd, "streakOps") : true;
      counts.streakOps = ok ? Object.keys(upd).length : 0;
    }

    // ── apply resizes (owner approval 2026-07-13) ─────────────────────────────
    // Same identity, history preserved: the warehouse ORDER transaction decides
    // (bails on any touched/in-flight card — exactly the withdraw guard), then
    // the request and the lock follow. A bailed resize retries next scan.
    if (plan.resizes && plan.resizes.length) {
      const { resized, resizeDrops } = await applyResizes({
        db, resizes: plan.resizes, startedAt, setFn: safeSet,
      });
      if (resized) counts.resized = resized;
      // Same shape as `withdrawn` / `resized`: present only when non-zero, so a
      // clean run stays quiet and any value at all is a signal worth reading.
      if (Object.keys(resizeDrops).length) counts.resizeDropped = resizeDrops;
    }

    // ── apply retry ops (24h auto-retry) ──────────────────────────────────────
    // Retry state and history are recomputed from live state every scan, so a
    // lost write simply reappears on the next pass.
    if (plan.retryOps && plan.retryOps.length) {
      const upd = {};
      for (const op of plan.retryOps) {
        if (op.op === "reset") {
          upd[`refill_engine/retryState/${op.dest}/${op.pid}/${op.sizeKey}`] = null;
        } else if (op.op === "reject" || op.op === "retry") {
          // ONE shape for both ops — they write the SAME node, so drifting field
          // lists is exactly how the 2026-07-24 outage happened (the "retry"
          // branch omitted two fields the "reject" branch set). `?? null` keeps
          // every field defined even if a future op forgets one: RTDB accepts
          // null, and rejects undefined by throwing synchronously.
          upd[`refill_engine/retryState/${op.dest}/${op.pid}/${op.sizeKey}`] = {
            retryCount: op.retryCount ?? 0,
            firstRejectedAt: op.firstRejectedAt ?? null,
            lastRejectedAt: op.lastRejectedAt ?? null,
            lastRetryAt: op.lastRetryAt ?? null,
            nextRetryAt: op.nextRetryAt ?? null,
            lastRejectionReason: op.lastRejectionReason ?? null,
            source: op.source ?? null,
          };
        } else if (op.op === "history") {
          // epoch-ms in the key (NOT op.timestamp's ISO string — its "." is an
          // RTDB-forbidden key char that crashed every scan, 2026-07-22).
          const histKey = engine.retryHistoryKey(op.dest, op.pid, op.sizeKey, op.timestamp);
          upd[`refill_engine/retryHistory/${histKey}`] = {
            type: op.type ?? null,
            timestamp: op.timestamp ?? null,
            rejectionReason: op.rejectionReason ?? null,
            retryAttempt: op.retryAttempt ?? null,
            source: op.source ?? null,
            destination: op.destination ?? null,
            qty: op.qty ?? null,
          };
        }
      }
      const ok = Object.keys(upd).length ? await safeUpdate(db, upd, "retryOps") : true;
      counts.retryOps = ok ? plan.retryOps.length : 0;
    }

    // ── act on intents, by destination mode ──────────────────────────────────
    const shadowNode = {};
    const liveByDest = new Map();
    for (const intent of plan.intents) {
      // The plan carries each leg's mode: the config.mode entry, or — for a
      // live location config.mode does not name — "live" (engine.networkRouting).
      const mode = intent.mode || "off";
      if (mode === "shadow") {
        ((shadowNode[intent.dest] ||= {})[intent.productId] ||= {})[intent.sizeKey] = {
          qty: intent.qty, source: intent.source, priority: intent.priority, runId, computedAt: startedAt,
          ...(intent.passThrough ? { passThrough: intent.passThrough, forDests: intent.forDests || [] } : {}),
        };
        counts.shadow++;
      } else if (mode === "live") {
        if (!liveByDest.has(intent.dest)) liveByDest.set(intent.dest, []);
        liveByDest.get(intent.dest).push(intent);
      }
    }
    // Shadow is a full replace each run, so satisfied plans disappear on their own.
    // (A division-only run leaves the shadow and its queue copies to the schedule.)
    // CENTRAL RECEIVE HOLD: Central-sourced shadow entries are not recomputed while
    // Central receives; keep the previous ones so their queue copies are not swept.
    if (liveReceive && !divisionOnly) {
      const prevShadow = (await db.ref("refill_engine/shadow").once("value")).val();
      const frozen = receivingHold.freezeCentralShadow(prevShadow, shadowNode);
      if (frozen && counts.receivingHold) counts.receivingHold.shadowCentralFrozen = frozen;
    }
    if (!divisionOnly) await safeSet(db, "refill_engine/shadow", Object.keys(shadowNode).length ? shadowNode : null, "shadow");

    // ── SHADOW COPIES in the REAL queues (owner decision 2026-07-12 v4) ───────
    // While a destination runs in shadow, its planned requests appear in the
    // actual operational surfaces — the warehouse Clothing queue and the Source
    // Hub 2 Refill queue — as read-only "AUTO (Shadow)" artifacts, so staff see
    // exactly how Live Mode will look. Deterministic keys make this a SYNC, not
    // an append: each scan upserts the current plan and deletes stale entries
    // (and any leg that flipped to live sheds its shadows automatically).
    //   store legs → /orders/SHDW-{dest}-{pid}-{sizeKey}   (autoShadow: true)
    //   hub2 legs  → /refill_requests/SHDWrr-{pid}-{sizeKey} (shadow: true)
    // Shadow orders carry NO insight events, take NO open locks, never touch
    // the refill counter, and the engine's inbound math ignores them
    // (autoRefill orders are excluded there). UI renders them read-only;
    // fulfillCRBatch refuses them outright as a second line of defence.
    if (!divisionOnly) {
      const upd = shadowSyncUpdates({ shadowNode, products, orders, refillRequests, runId, startedAt, network, config });
      if (Object.keys(upd).length) await safeUpdate(db, upd, "shadow sweep");
    }

    // TIME-BOXED apply (review 2026-07-13): creating intents is serial RTDB
    // I/O; an unbounded backlog (e.g. the first scan after a bulk target
    // migration computed 4,849 intents) would blow the 300s function timeout
    // mid-write. The engine is stateless — anything not applied this run is
    // simply re-proposed next scan — so stopping at a deadline loses nothing.
    const applyDeadlineMs = nowMs + 200e3;
    let applyDeferred = 0;
    applyLoop:
    for (const [dest, intents] of liveByDest) {
      const isStoreLeg = shopUniverse(network, dest) != null;
      // ONE R-number per destination per run (mirrors "one R### per cart"), and
      // ONE shared createdAt per destination — the warehouse Clothing tab groups
      // cards by (product, destShop, createdAt), so a shared stamp makes all of
      // one product's sizes land on a single per-store card. Drawn LAZILY after
      // the first successful claim, so a run whose claims all lose never burns
      // a number (review 2026-07-13).
      let refillNum = null;
      const destCreatedAt = new Date().toISOString();
      let lineIdx = 0;
      for (const intent of intents) {
        if (Date.now() > applyDeadlineMs) {
          applyDeferred = plan.intents.length - counts.intents - counts.shadow;
          counts.errors.push(`apply time budget reached — ${applyDeferred} intents defer to the next scan`);
          break applyLoop;
        }
        const { productId: pid, sizeKey, size, qty, source } = intent;
        // THE SECTION WALL, re-checked at the write: the plan already holds
        // only live, same-side legs, so this never fires — it is the guarantee
        // that no request or order card is ever raised across the wall or for
        // a location that is not live, whatever produced the intent.
        if (!networkRegistry.autoRouteAllowed(network, source, dest)) {
          counts.errors.push(`section wall: refused ${source}→${dest} for ${pid}/${sizeKey}`);
          continue;
        }
        // TRUSTED CELLS ONLY, re-checked at the write (lib/stock-trust.cjs): at a
        // "solved products only" destination the plan holds only trusted cells,
        // so this never fires — it is the guarantee that no request is ever
        // raised for an uncounted legacy cell there, whatever produced the intent.
        // A PASS-THROUGH leg is raised for trusted SHOP cells (forDests) and
        // passes through the hub's cell — it is checked against those, never the
        // hub's own. The plan raises one only through an EMPTY hub cell, which
        // the box then trusts when it lands (a refill leg onto nothing).
        const cellOk = intent.passThrough
          ? (Array.isArray(intent.forDests) && intent.forDests.length > 0
            && intent.forDests.every((d) => !networkRegistry.trustedCellsOnly(network, d) || stockTrust.cellTrusted(stock?.[d]?.[pid]?.[sizeKey])))
          : stockTrust.cellTrusted(stock?.[dest]?.[pid]?.[sizeKey]);
        // Hub 3's seated sneakers, and a seated non-sneaker on a Pine or
        // Concrete shelf, are counted stock (concrete-division.cjs): the plan
        // flags exactly those, and only for that destination.
        if (networkRegistry.trustedCellsOnly(network, dest) && !cellOk && !concreteDivision.seatedIntentTrusted(intent, dest)) {
          counts.errors.push(`untrusted cell: refused ${source}→${dest} for ${pid}/${sizeKey}`);
          continue;
        }
        // Idempotency lock FIRST — create-if-absent; a concurrent/manual intent wins.
        const lockPath = `refill_engine/open/${dest}/${pid}/${sizeKey}`;
        const claim = await db.ref(lockPath).transaction((cur) => (cur ? undefined : {
          qty, source, createdAt: startedAt, runId, pending: true,
        }));
        if (!claim.committed || claim.snapshot.val()?.runId !== runId) continue;

        const rrKey = db.ref("refill_requests").push().key;
        let orderId = null, orderCreatedAt = null, order = null, insight = null;
        // A store leg FROM CENTRAL (central-fed clothing, lib/central-fed.cjs)
        // is a /refill_requests row only — Central picks it from the shop's
        // Source tab, like a first batch. An R### order card would sit at a hub
        // that is not its source, where no queue would ever show it.
        if (isStoreLeg && !(source === "central" && isCentralFedProduct(config, network, dest, products[pid]))) {
          if (!refillNum) refillNum = await drawRefillNumber(db, nowMs);
          lineIdx += 1;
          orderId = `${refillNum}-${lineIdx}`;
          orderCreatedAt = destCreatedAt;
          const p = products[pid] || {};
          // EXACT shape of placeRefillRequests' order node (App.jsx) + autoRefill
          // marker so the engine's inbound math can tell its own orders apart.
          order = {
            id: orderId, productId: pid, productName: p.name || "Unknown",
            productPhoto: p.photo || null, productPhotoUrl: p.photoUrl ?? null,
            size, sentSize: null, qty, customerName: "Shop Refill", customerPhone: null,
            hub: source, placedAtHub: source,
            placedStore: shopUniverse(network, dest) || "central", destShop: dest,
            productType: "clothing", requestDisplay: false, requestDisplayPartner: false,
            status: "incoming", createdAt: orderCreatedAt, updatedAt: orderCreatedAt,
            readyAt: null, outOfStockAt: null, comingTomorrowAt: null, collectedAt: null,
            displayRefillScheduledAt: null, displayRefillHub: null, displayRefillStatus: null,
            displayRefilledAt: null, displayRefillStockDepletedAt: null, displayRefilledBy: null,
            clothingRefillStatus: null, clothingRefilledAt: null, clothingOutOfStockAt: null,
            clothingRefilledBy: null,
            autoRefill: true, autoRefillPriority: intent.priority, autoRefillRunId: runId,
          };
          insight = {
            timestamp: orderCreatedAt, productId: pid, productName: p.name || "Unknown",
            productCategory: p.category || "", productType: "clothing", size, qty,
            customerName: "Shop Refill", customerPhone: null, orderNumber: orderId,
            action: "placed", placedAtHub: source,
            // Engine-placed marker (review 2026-07-13): withdraw/recreate cycles
            // append new "placed" rows — analytics must be able to exclude
            // engine churn from human demand.
            autoRefill: true,
          };
        }
        // ONE atomic multi-path update per intent (review 2026-07-13): request,
        // order, insight and the finalized lock land together or not at all —
        // no window where a claimed lock points at nothing (the orphaned-
        // pending self-heal in the engine covers a crash before this line).
        const { rr, lock } = intentRecords({ intent, startedAt, runId, rrKey, orderId, orderCreatedAt });
        const upd = {
          [`refill_requests/${rrKey}`]: rr,
          [lockPath]: lock,
        };
        if (order) {
          upd[`orders/${orderId}`] = order;
          upd[`insights_log/${db.ref("insights_log").push().key}`] = insight;
        }
        // strict: a malformed payload must NOT half-create an intent. Failing
        // here leaves the claimed lock pending-without-refillId, which the
        // engine's orphaned-pending self-heal reclaims after an hour, and the
        // deficit simply re-proposes — the stateless design absorbs it.
        if (await safeUpdate(db, upd, `intent ${intent.dest}/${intent.productId}/${intent.sizeKey}`, { strict: true })) {
          counts.intents++;
        }
      }
    }

    // ── HUB 3 → HUB 1 / HUB 2 sneaker leg (Junid 5 Dec 2026) ─────────────────
    if (!divisionOnly) try {
      counts.hub3Pull = await applyHub3Pull({ db, plan, config, products, stock, refillRequests, openIndex, movements, runId, startedAt, nowMs, paused, ledgerDays: windowDays, receivingHold: liveReceive ? { holdCells, holdPids } : null });
    } catch (e) {
      counts.errors.push(`hub3Pull: ${String(e && e.message ? e.message : e)}`);
    }
    // ── PINE DESIGNER MOVE upkeep: mirror + rollback switch (Junid 5 Dec 2026) ──
    if (!divisionOnly) try {
      counts.pineDesigner = await applyPineDesigner({ db, config, refillRequests, movements, startedAt, nowMs });
    } catch (e) {
      counts.errors.push(`pineDesigner: ${String(e && e.message ? e.message : e)}`);
    }

    // ── exceptions snapshot + hourly confidence ──────────────────────────────
    // The division policy audit is a check, not an exception queue: left out
    // so this run-record number means what it always meant.
    counts.exceptions = Object.entries(plan.exceptions).reduce((t, [k, e]) => (k === "divisionPolicy" ? t : t + e.count), 0);
    // Plan-side resize suppression (engine stats) — surfaced through the SAME
    // counts object as resizeDropped so both halves of the resize pipeline are
    // visible on one run record, present only when non-zero.
    if (plan.stats?.resizeSuppressed) counts.resizeSuppressed = plan.stats.resizeSuppressed;
    // CENTRAL RECEIVE HOLD: exceptions / audit / confidence describe Central's cells and
    // are wrong mid-receive (units sit in boxes, distribution credits hubs first). They
    // are render caches, so the last snapshot stays until the first run after close.
    if (liveReceive && counts.receivingHold) counts.receivingHold.writesHeld = ["exceptions", "confidence", "stockAudit"];
    if (!liveReceive) {
    if (!divisionOnly) await safeSet(db, "stock_exceptions/latest", { computedAt: startedAt, runId, stats: plan.stats, ...plan.exceptions }, "exceptions snapshot");
    }

    // ── STOCK AUDIT — the once-a-day shelf-walk lists ────────────────────────
    // Rides on the snapshot this run already holds (orders, stock, products,
    // movements) — it re-reads none of it. One tiny kill-switch read per run;
    // everything else only on the first run after 07:00 SAST. See
    // stockAudit/dailyPass.cjs for the exact cost.
    //
    // WRAPPED, and deliberately not rethrown: these lists are a render cache
    // recomputed from live state on the next pass, so a failure here must never
    // stop the thing that restocks the shops. Same contract as safeUpdate.
    if (!liveReceive) {
    if (!divisionOnly) try {
      const auditRes = await runStockAuditPass({
        db, app: admin.app(), nowMs,
        stock, products, orders, movements,
        setFn: safeSet, updFn: safeUpdate, network,
      });
      if (auditRes && !auditRes.skipped) counts.stockAudit = auditRes;
    } catch (e) {
      console.error("[refill-scan] stock audit pass failed:", e && e.message ? e.message : e);
    }
    if (!divisionOnly && new Date(nowMs).getUTCMinutes() < 15) {
      const confidence = engine.computeConfidence({ nowMs, stock, movements, openIndex, products });
      await safeSet(db, "stock_confidence", { computedAt: startedAt, byLocation: confidence }, "confidence");
    }
    }

    // ── run record + prune old runs (keys are time-sortable) ─────────────────
    // A flag-claimed division run keeps its lock id but records under a
    // "-division" key, so an hourly run in the same minute never overwrites it.
    const recordId = divisionOnly && !runId.endsWith("-division") ? `${runId}-division` : runId;
    await safeSet(db, `refill_engine/runs/${recordId}`, {
      startedAt, finishedAt: new Date().toISOString(),
      mode: config.mode || {}, counts: { ...counts, errors: counts.errors.length ? counts.errors : null },
      policy: plan.policy || null,   // which switch/throttle state this run used
      ...(divisionOnly ? { divisionOnly: true } : {}),
    }, "run record");
    const cutoffKey = new Date(nowMs - RUNS_KEEP_DAYS * 864e5).toISOString().slice(0, 16).replace(/:/g, "-");
    const oldRuns = await db.ref("refill_engine/runs").orderByKey().endAt(cutoffKey).limitToFirst(200).once("value");
    if (oldRuns.exists()) {
      const del = {};
      oldRuns.forEach((c) => { del[c.key] = null; });
      await db.ref("refill_engine/runs").update(del);
    }
    console.log("refillHealthScan:", JSON.stringify({ runId, ...counts, errors: counts.errors.length }));
  } catch (e) {
    console.error("refillHealthScan FAILED:", e);
    await db.ref(`refill_engine/runs/${runId}`).update({ startedAt, error: String(e.message || e) }).catch(() => {});
    throw e;
  } finally {
    // Release only our own lock — a stolen/newer lock stays.
    await lockRef.transaction((cur) => (cur && cur.runId === runId ? null : undefined)).catch(() => {});
  }
}

// ── CADENCE — hourly, on the hour, trading hours only ────────────────────────
// "every 15 minutes from 07:00 to 19:00" (49 runs/day) → "every 60 minutes from
// 07:00 to 19:00" (13 runs/day). Thirty-six runs a day stop happening; nothing
// else about the scan changes.
//
// WHAT A RUN READS, weighed node by node against live data 2026-09-20 by
// reading exactly what the snapshot block below reads:
//
//   stock_movements (45d)  15.73 MB      stock/hub1              0.52 MB
//   refill_requests         8.68 MB      stock/trophy            0.49 MB
//   products                4.47 MB      stock/marathon-pine     0.29 MB
//   orders                  2.51 MB      refill_engine/*         0.25 MB
//   stock_targets           1.67 MB      stock/hub3              0.12 MB
//   stock/marathon-pe       1.54 MB      config + 3 small nodes  0.01 MB
//   stock/hub2              1.48 MB      ─────────────────────────────────
//   stock/central           1.35 MB      TOTAL PER RUN          39.11 MB
//
// So 49 runs is 1.87 GB/day and 13 runs is 0.50 GB/day — about $1.87/day
// falling to $0.50/day, ~$41 a month.
//
// NOT the figure the Cost Watch card shows, and the difference is worth
// knowing. That card attributes Admin-SDK reads from Google addresses BY PATH
// SIGNATURE, not by function name (the profiler does not record one): the
// `fn:refillHealthScan*` lines cover /refill_requests, /stock_movements and
// /stock_targets only — 26 MB of the 39 — while this run's reads of /products,
// /orders and the seven /stock nodes land under generic `cloud-function:` lines
// it shares with every other function. The card is a floor, not the total.
//
// WHY NOT ONCE A DAY (PR #616, held 2026-09-19). Store-leg orders are minted at
// `orders/${refillNum}-${lineIdx}` — see the apply loop above. refillNum comes
// from /refillCounter, which RESETS every SA day, and lineIdx restarts at 1 per
// destination per run. So the keys a run occupies are decided by how many draws
// precede it that day, and yesterday's run-k orders are overwritten by today's
// run-k orders. The engine detects that (refill-engine.cjs: `orderLost`),
// cancels the request and drops the lock, and the NEXT run re-proposes.
//
// That self-heal is what the cadence has to keep alive, and it needs two things:
//
//   1. the re-proposal must happen soon. It is ONE run: the same plan that
//      raises the order_lost close also carries a fresh intent for the cell,
//      and the closes are applied above, before the apply loop, so the lock is
//      gone by the time the new claim is made. At 60 minutes a vanished
//      warehouse card is back within the hour. At one run a day, 24 hours.
//   2. the re-proposal must land on a DIFFERENT key. /refillCounter is strictly
//      increasing within a day, so run k+1 always draws a number run k did not.
//      At one run a day there IS no run k+1: the re-proposal comes round the
//      next day, draws R001 again, and lands on the very key that was just
//      clobbered — it never converges. That is the hazard, and it is a property
//      of having exactly one run, not of having fewer runs.
//
// Pinned in test/refill-hourly-order-keys.test.cjs, which drives the real
// drawRefillNumber and the real computeRefillPlan rather than restating either.
//
// MEASURED, not modelled: the number of live order keys a day's draws rewrite is
// cadence-INVARIANT, because it equals the number of lines written, which the
// cadence does not change. Replaying the last five trading days' own orders
// against an hourly draw table (scripts/audit/refill-cadence-key-reach.mjs),
// hourly vs the 15-minute cadence it replaces: 231 vs 292, 59 vs 64, 113 vs
// 112, 135 vs 134, 122 vs 128. Lower on three days and higher by ONE on two —
// not "never more", which is what an earlier draft of this comment claimed
// while the counter-examples sat in the same sentence. The honest reading is
// that the cadence changes how a day's lines are grouped, not how many there
// are, so the reach does not move.
//
// EVERY TIMER RE-CHECKED AGAINST A 60-MINUTE GAP:
//   • LOCK_STEAL_MS (10 min) — the next run is 60 min later, so a dead run's
//     lock is always stale and always steals cleanly. Strictly safer than at 15
//     minutes, where a run lasting >10 min could be joined by the next one.
//   • the /stock_confidence gate (getUTCMinutes() < 15) — every scheduled run
//     starts at minute 0, so it fires on EVERY run. Confidence was ALREADY
//     hourly (the :00 run of each hour passed the gate); what changes is that
//     the gate stops being a throttle over 4 runs and becomes a no-op, so a
//     skipped or late run is the only way an hour goes uncomputed. (The sibling
//     job already on this exact schedule, strandedTransitSweep, has fired at
//     :00 — once :01 — every hour for the last two days; Cloud Logging,
//     2026-09-20.)
//   • recheckCooldownMinutes — LIVE VALUE 1440, and rejectCooldownHours
//     defaults to 24h. A 60-minute gap is ≤4% late on a 24h window, not the
//     doubling that one run a day would have caused.
//   • rejectStreakLimit (live 4) — counts human rejections, not runs.
//   • staleIntentHours (live 168) — REPORTS stuckRefills, never withdraws.
//   • the daily /refillCounter — ~16 draws a day instead of ~39; 999 is
//     unreachable either way, and fewer draws means fewer R-numbers recycled.
//   • RUNS_KEEP_DAYS (7) — 91 run records instead of ~342.
//   • the 200s apply budget — bounded by maxIntentsPerRun, not by the gap.
//
// WHAT THE OWNER MAY WANT TO TURN: maxIntentsPerRun is LIVE 75. It was a
// per-15-minute throttle; it is now a per-hour one, so the ceiling is 13 × 75 =
// 975 intents a day against 199–667 observed. The busiest single hour in the
// last week would have computed ~161 and been throttled to 75, spilling 86 into
// the next hour — a delay, since the engine is stateless and re-proposes.
// maxFootwearIntentsPerRun is LIVE 25, i.e. 325 a day, and that breaker has
// already fired at the current cadence (44 computed, capped to 25, 2026-09-17).
// Both are live config under /config/refillEngine; neither needs a deploy.
//
// App Engine cron syntax ("every N minutes from HH:MM to HH:MM") is used rather
// than unix-cron because it is INCLUSIVE of the end time: it fires at 07:00,
// 08:00 … 19:00, thirteen times. `*/60 7-19 * * *` is the same thing only by
// accident of the minute field, and the family it belongs to (`*/15 7-19`) is
// exactly the overshoot this window was drawn to avoid.
//
// timeZone is set EXPLICITLY: Cloud Scheduler defaults to UTC, which in SAST
// (UTC+2, no DST) would shift the whole window two hours and run the "morning
// sweep" at 09:00 local while leaving 05:00–07:00 uncovered.
//
// DEPLOY: scoped only — `firebase deploy --only functions:refillHealthScan`.
// A bare `--only functions` would touch the POS app's functions in this shared
// project (see the header note).
exports.refillHealthScan = onSchedule(
  {
    schedule: "every 60 minutes from 07:00 to 19:00",
    timeZone: "Africa/Johannesburg",
    region: "europe-west1",
    timeoutSeconds: 300,
    // 1 GiB (10 Nov 2026): at 512 MiB the run was killed for memory at 09:00,
    // 10:00 and 12:00 UTC that day (Cloud Run "Memory limit of 512 MiB
    // exceeded"), leaving no run record and raising nothing.
    memory: "1GiB",
  },
  runScan
);
exports._runScan = runScan; // exported for one-off manual invocation in tests/smoke
// One-off: plan as the hourly scan does, apply only Hub 3 / Pine / Concrete work.
exports._runDivisionRelease = () => runScan({ divisionOnly: true, __oneOff: "division-release" });
exports._scopePlanToDivision = scopePlanToDivision;
exports._divisionOnceTxn = divisionOnceTxn;
exports._resizeDropReason = resizeDropReason; // pure — unit-tested in test/resize-drop-observability.test.cjs
exports._applyResizes = applyResizes;      // db + writer injected — apply-path accounting is testable with a fake ref
exports._applySatisfied = applySatisfied;  // db injected — the satisfied-withdrawal apply path is testable without firebase-admin
exports._shadowSyncUpdates = shadowSyncUpdates; // pure — hub-leg vs store-leg shadow shape is testable without firebase-admin
exports._closeRequestTxn = closeRequestTxn; // pure — the request side of a plan close
exports._dropIntentsForRefused = dropIntentsForRefused; // pure — a refused withdrawal never asks twice
exports._intentRecords = intentRecords;     // pure — pass-through marking on the lock + request is testable
exports._shopUniverse = shopUniverse;       // pure — which destinations are SHOP legs, and their placedStore
exports._applyHub3Pull = applyHub3Pull;     // db injected — the Hub 3 leg's apply path is testable with a fake ref
exports._applyPineDesigner = applyPineDesigner; // db injected — the Pine designer upkeep (mirror + rollback) is testable with a fake ref
