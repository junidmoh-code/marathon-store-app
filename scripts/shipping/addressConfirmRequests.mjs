// ── CONFIRM ADDRESS FROM THE POS (Junid, 2 Dec 2026) ─────────────────────────
// "Make sure Junid never needs a CLI for this again." Nine packed orders sat at "Packed, courier not booked: address
// check" from 26 Nov to 2 Dec because the only way past the gate was `node scripts/shipping/addressHold.mjs --confirm`.
//
//   the POS          Online Orders → the held order → Confirm address: the customer's address beside what the gate says,
//                    "Book as written" or "Fix the code/town". Shown to Junid and the online packer (Yusuf) only.
//   the callable     onlineAddressConfirm (marathon-pos-app functions) checks WHO is asking on the server (Junid's verified
//                    email, or an active onlinePacker login), takes `by` from that identity (never from the tablet), and
//                    writes REQUESTS/<order key> with the Admin SDK. Clients cannot write shipping_recon at all (no rule
//                    opens it), so a request here was always made by that callable.
//   THIS listener    in the fast-ship process on the Mac mini: every request is applied through confirmAddress() (the
//                    CLI's own code path: "--as-is" stays a person's decision and is refused for Jamie), the outcome is
//                    written on the order (shipping/addressConfirm) for the POS to show, and the request is removed. A
//                    packed order confirmAddress hands back goes pending, and fast-ship's own listener books it.
//
// ONCE: the request is claimed in a transaction (state "applying") before confirmAddress runs, so two processes, or a
// listener that sees the same request twice, apply it once. A claim older than CLAIM_STALE_MS (a process that died
// mid-apply) may be claimed again: an apply that already landed is recognised by the hold it resolved (same person,
// at or after the request) and recorded as applied; confirmAddress keeps the customer's original addressBefore.
// Each order has its own queue: a slow apply holds up only that order, never the others.
import { confirmAddress, freshTransaction } from "./addressHold.mjs";
import { assertSafeSegment } from "../../src/utils/sizeKey.js";

export const REQUESTS = "shipping_recon/addressConfirmRequests";
// Long enough that a slow apply is never claimed a second time while the first is still running (CodeRabbit, #1054).
export const CLAIM_STALE_MS = 10 * 60_000;
export const MAX_TRIES = 3;
export const HOLD_PREFIX = "address check: ";
const str = (v) => String(v ?? "").trim();
const FIELD_MAX = 80;

/**
 * A request as the callable wrote it → the confirmAddress options, or { why } when it cannot be applied. Pure.
 * The callable already validated it; this is the listener's own check (a request is data, never trusted blindly).
 */
export function readRequest(req) {
  if (!req || typeof req !== "object") return { why: "empty request" };
  const by = str(req.by);
  if (!by) return { why: "the request does not say who made it" };
  const asIs = req.asIs === true;
  const opts = { by, asIs };
  for (const f of ["zip", "suburb", "city"]) {
    const v = str(req[f]);
    if (!v) continue;
    if (v.length > FIELD_MAX || /[\u0000-\u001f]/.test(v)) return { why: `the ${f} is not a usable value` };
    opts[f] = v;
  }
  if (opts.zip != null && !/^\d{4}$/.test(opts.zip)) return { why: `postal code "${opts.zip}" is not 4 digits` };
  if (!asIs && opts.zip == null && opts.suburb == null && opts.city == null) return { why: "nothing to fix: type a code, suburb or town, or choose Book as written" };
  return { opts };
}

/** The outcome the POS shows, from what confirmAddress returned. Pure. */
export function outcomeOf(res, req, at) {
  const base = { at, by: str(req?.by), asIs: req?.asIs === true, ...(str(req?.zip) ? { zip: str(req.zip) } : {}), ...(str(req?.suburb) ? { suburb: str(req.suburb) } : {}), ...(str(req?.city) ? { city: str(req.city) } : {}) };
  if (!res?.ok) return { ...base, state: "refused", why: str(res?.why).slice(0, 400) || "not applied" };
  return {
    ...base, state: "applied", handedBack: !!res.handedBack, cleared: !!res.cleared,
    // An order that is no longer at "courier not booked: address check" (it moved on meanwhile) is confirmed but not re-booked.
    ...(res.handedBack ? {} : { why: "address confirmed; the order was not waiting on the address check any more, so nothing was re-booked" }),
  };
}

/**
 * Apply ONE request. → { key, state: "applied" | "refused" | "skipped" | "retry", why?, handedBack? }
 * deps: { now, log, confirm } (confirm = confirmAddress; tests pass their own).
 */
export async function applyConfirmRequest(db, key, { now = () => Date.now(), log = () => {}, confirm = confirmAddress } = {}) {
  try { assertSafeSegment(key, "order key"); } catch { return { key, state: "skipped", why: "unsafe key" }; }
  const reqRef = db.ref(`${REQUESTS}/${key}`);
  const at = now();
  let claimed = null;
  const tx = await freshTransaction(reqRef, (cur) => {
    if (!cur || typeof cur !== "object") return undefined;
    if (cur.state === "applying" && at - (Number(cur.claimedAt) || 0) < CLAIM_STALE_MS) return undefined;
    // Claimed MAX_TRIES times already (a process that died mid-apply each time): taken once more only to give up.
    claimed = { ...cur, state: "applying", claimedAt: at, tries: (Number(cur.tries) || 0) + 1 };
    return claimed;
  });
  if (!tx?.committed) return { key, state: "skipped", why: "already being applied, or gone" };
  const req = tx.snapshot?.val?.() ?? claimed;
  // No order under that key: the request is dropped, and nothing is written under online_orders (never a stray node).
  const status = (await db.ref(`online_orders/${key}/status`).get()).val();
  if (status == null) {
    await reqRef.remove();
    log(`  ✎ ${key}: address confirm dropped — no such order`);
    return { key, state: "refused", why: "no such order" };
  }
  const orderRef = db.ref(`online_orders/${key}/shipping/addressConfirm`);
  const refuse = async (why) => {
    await orderRef.set(outcomeOf({ ok: false, why }, req, at));
    await reqRef.remove();
    log(`  ✎ ${key}: address confirm refused — ${why}`);
    return { key, state: "refused", why };
  };
  // Still waiting on the address check NOW (architect review, #1054): a request that sat while the order was booked or
  // moved on never rewrites the address of an order that is no longer held.
  const [fulfilState, courierError] = await Promise.all([db.ref(`online_orders/${key}/fulfilState`).get(), db.ref(`online_orders/${key}/courierError`).get()]).then((s) => s.map((x) => x.val()));
  if (!(status === "packed" && fulfilState === "courier_failed" && String(courierError ?? "").startsWith(HOLD_PREFIX))) {
    // The confirm already landed (a run that stopped before recording it): record it as applied, never as refused.
    const hold = (await db.ref(`online_orders/${key}/shipping/addressHold`).get()).val();
    if (hold && ["confirmed", "cleared"].includes(hold.state) && str(hold.resolvedBy) === str(req.by) && Number(hold.resolvedAt) >= (Number(req.at) || 0)) {
      const out = { ...outcomeOf({ ok: true, handedBack: true, cleared: hold.state === "cleared" }, req, at), recovered: true };
      await orderRef.set(out);
      await reqRef.remove();
      log(`  ✎ ${key}: address confirm by ${out.by} had already landed — recorded as applied`);
      return { key, state: "applied", handedBack: true };
    }
    return refuse("this order is not waiting on the address check any more");
  }
  if ((Number(req.tries) || 0) > MAX_TRIES) return refuse(`could not be applied after ${MAX_TRIES} tries; try again or tell Junid`);
  const read = readRequest(req);
  if (read.why) return refuse(read.why);
  let res;
  try {
    res = await confirm(db, key, { ...read.opts, now: at });
  } catch (e) {
    const why = String(e?.message || e).slice(0, 200);
    if ((Number(req.tries) || 0) >= MAX_TRIES) {
      await orderRef.set(outcomeOf({ ok: false, why: `could not be applied (${why}); try again or tell Junid` }, req, at));
      await reqRef.remove();
      log(`  ✎ ${key}: address confirm failed ${req.tries} times — given up (${why})`);
      return { key, state: "refused", why };
    }
    // Released for the next pass (the stale-claim window, or the next child event / restart).
    // "retry", not "queued": the timer below takes it again (no instant loop on a failing database).
    await reqRef.update({ state: "retry", claimedAt: null, lastError: why });
    log(`  ✎ ${key}: address confirm failed (${why}) — kept for another try`);
    return { key, state: "retry", why };
  }
  const out = outcomeOf(res, req, at);
  await orderRef.set(out);
  await reqRef.remove();
  log(`  ✎ ${key}: address confirm by ${out.by}${out.asIs ? " (as written)" : ""} — ${out.state}${out.handedBack ? ", handed back to the ship step" : ""}${out.why ? ` (${out.why})` : ""}`);
  return { key, state: out.state, why: out.why, handedBack: !!out.handedBack };
}

/**
 * Listen to the request queue (a tiny node: one row per order waiting on a confirm, removed once applied). Every
 * request present at start and every new one is applied, one at a time. A request released for another try is picked
 * up again by `retryEvery` (the stale-claim window). → stop()
 */
export function listenForConfirmRequests(db, apply, { onCancel = () => {}, retryEvery = CLAIM_STALE_MS, log = () => {} } = {}) {
  const ref = db.ref(REQUESTS);
  const chains = new Map(); // order key → its own queue (one order's slow apply never holds up another's)
  const queue = (key) => {
    const next = (chains.get(key) ?? Promise.resolve()).then(() => apply(key)).catch((e) => log(`  ! address confirm ${key}: ${String(e?.message || e).slice(0, 200)}`));
    chains.set(key, next);
    next.then(() => { if (chains.get(key) === next) chains.delete(key); });
  };
  const onAdd = (snap) => queue(snap.key);
  const onChange = (snap) => { if (snap.val()?.state === "queued") queue(snap.key); };
  ref.on("child_added", onAdd, onCancel);
  ref.on("child_changed", onChange, onCancel);
  // A claim left by a process that died mid-apply, or a release after an error, is retried here.
  const timer = setInterval(async () => {
    try { for (const key of Object.keys((await ref.get()).val() ?? {})) queue(key); } catch { /* next pass */ }
  }, retryEvery);
  timer.unref?.();
  return () => { ref.off("child_added", onAdd); ref.off("child_changed", onChange); clearInterval(timer); };
}
