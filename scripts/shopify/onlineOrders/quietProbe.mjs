// ── Which open orders have nothing to do this tick? (25 Dec 2026) ────────────
// The poll keeps every open order true, one after another, about half a second each: nearly all of it waiting for the
// database to answer. With 312 open that was 3 minutes a tick, and growing.
//
// THE RULE LIVES IN ONE PLACE. This module decides nothing about an order. It runs the poll's own keep step on it with a
// database that can only READ, several orders side by side:
//   · the step ran to its end and asked to write nothing → the order is quiet: a real run would have written nothing;
//   · it asked for ANY write, email or outside call, or anything failed → not quiet: the caller runs the real step on it,
//     one order at a time and in the same order as always, exactly as before.
// So two orders never compete for a unit side by side, and a wrong "not quiet" costs half a second, never a wrong write.
export const PROBE_WIDTH = 24;

class ProbeStop extends Error {
  constructor(what) { super(`probe: would ${what}`); this.name = "ProbeStop"; }
}

const copy = (v) => (v === undefined || v === null ? v : structuredClone(v));

/**
 * A database that reads through `db` and refuses every write: `refuse(what)` is called (and throws) instead.
 * A transaction runs its function on the value read now: undefined (declined) and null-on-null write nothing.
 * `failed` hears of every read that failed. Reads under config/ are the tick's settings: read once for the whole probe, as the tick itself does.
 */
export function readOnlyDb(db, refuse, config = new Map(), failed = () => {}) {
  const read = async (path) => { try { return await readFrom(path); } catch (e) { failed(e); throw e; } };
  const readFrom = async (path) => {
    if (!/^config\//.test(path)) return (await db.ref(path).get()).val();
    if (!config.has(path)) config.set(path, db.ref(path).get().then((s) => s.val()));
    try { return copy(await config.get(path)); } catch (e) { config.delete(path); throw e; }
  };
  const snap = (v) => ({ val: () => v, exists: () => v != null });
  const known = (path) => ({
    key: path.split("/").filter(Boolean).at(-1) ?? null,
    get: async () => snap(await read(path)),
    transaction: async (fn) => {
      const cur = await read(path);
      const next = fn(copy(cur));
      if (next === undefined) return { committed: false, snapshot: snap(cur) };
      if (next === null && cur == null) return { committed: true, snapshot: snap(null) };
      return refuse(`write ${path}`);
    },
    orderByChild: (child) => ({ equalTo: (value) => ({ get: async () => { try { return await db.ref(path).orderByChild(child).equalTo(value).get(); } catch (e) { failed(e); throw e; } } }) }),
  });
  // Anything not listed above (set, update, push, remove, or something added later) counts as a write.
  return { ref: (path) => new Proxy(known(path), { get: (t, k) => (k in t || typeof k === "symbol" || k === "then" ? t[k] : () => refuse(`${String(k)} ${path}`)) }) };
}

// What a tick can reach besides the database. Present stays present (the code asks "is there a sender?"), and using it is a write.
const OUTSIDE = ["send", "sendRefundFailed", "sendStop", "whatsappJunid", "graphql", "refundCases"];

/** Everything the probes of one tick share: settings read once. */
export const probeShared = () => ({ config: new Map(), feed: new Map() });

/** One order. → null when it is not quiet, else what a real run would have noted: { touched, logs }. */
export async function probeOrder(ctx, order, keep, shared = probeShared()) {
  let stopped = false;
  const refuse = (what) => { stopped = true; throw new ProbeStop(what); };
  // A read that fails counts too: a step that goes on without it must not make the order quiet.
  const db = readOnlyDb(ctx.db, refuse, shared.config, () => { stopped = true; });
  const logs = [];
  const probe = {
    ...ctx,
    db,
    get: async (path) => (await db.ref(path).get()).val(),
    log: (line) => logs.push(line),
    touched: new Set(),
    shelfRisk: {},
    cancelLineForFollowUp: undefined,
    courier: new Proxy({}, { get: (_, k) => (typeof k === "symbol" || k === "then" ? undefined : () => refuse(`ask the courier (${String(k)})`)) }),
    summary: { ingested: 0, cancelled: 0, flagged: 0, kept: 0, entries: 0, holds: 0, fulfilled: 0, fulfilFailed: 0, mailed: 0, errors: [], missingIndex: new Set() },
  };
  if (ctx.displayFeed) probe.displayFeed = { ...ctx.displayFeed };
  if (ctx.displayFeedEnabled) {
    probe.displayFeedEnabled = (shop) => {
      if (!shared.feed.has(shop)) shared.feed.set(shop, Promise.resolve(ctx.displayFeedEnabled(shop)));
      return shared.feed.get(shop);
    };
  }
  for (const k of OUTSIDE) if (ctx[k]) probe[k] = () => refuse(k);
  try { await keep(probe, copy(order)); } catch { return null; }
  // `stopped` and not the throw is what counts: a best-effort step may have swallowed it.
  if (stopped || probe.summary.errors.length || probe.summary.missingIndex.size || probe.summary.kept !== 1) return null;
  return { touched: probe.touched, logs };
}

/** Every order of `entries` ([id, order]), `width` side by side. → Map id → probeOrder's answer. */
export async function probeOrders(ctx, entries, keep, { width = PROBE_WIDTH, shared } = {}) {
  const out = new Map();
  const queue = entries[Symbol.iterator]();
  const worker = async () => {
    for (const [id, order] of queue) out.set(id, await probeOrder(ctx, order, (c, o) => keep(c, id, o), shared));
  };
  await Promise.all(Array.from({ length: Math.min(width, entries.length) }, worker));
  return out;
}
