// [S127-DUPLICATES] Step 1 — keep products.json current. First fill: shallow key list + one narrow read per
// (pid, field). After that: the /mirror_changes feed from the stored cursor (changed pids only).
import { FIELDS, CURSOR_MAX_AGE_MS, buildRecord, isEligible, productPidOfFeedEntry, pmap } from "./lib.mjs";
import { readJson, writeJsonAtomic } from "./state.mjs";

const FEED_PAGE = 2000;

/** Read one product's FIELDS (one narrow read each). */
export async function readFields(rtdb, pid, concurrency = FIELDS.length) {
  const vals = await pmap(FIELDS, concurrency, (f) => rtdb.get(`products/${pid}/${f}`));
  return Object.fromEntries(FIELDS.map((f, i) => [f, vals[i]]));
}

/** Changed pids since a cursor key. → { pids:Set, lastKey, pages }. Pure over the rtdb interface. */
export async function readFeed(rtdb, afterKey) {
  const pids = new Set();
  let last = afterKey, pages = 0;
  for (;;) {
    const page = await rtdb.feedPage(last, FEED_PAGE);
    pages++;
    for (const [key, entry] of page) {
      const pid = productPidOfFeedEntry(entry);
      if (pid) pids.add(pid);
      last = key;
    }
    if (page.length < FEED_PAGE) break;
  }
  return { pids, lastKey: last, pages };
}

export function summarise(products) {
  const s = { products: 0, eligible: 0, footwearEligible: 0, merged: 0, deactivated: 0, noPhoto: 0, gone: 0, studio: 0 };
  for (const r of Object.values(products)) {
    s.products++;
    if (r.gone) { s.gone++; continue; }
    if (r.mergedInto) s.merged++;
    else if (r.deactivated) s.deactivated++;
    else if (!r.photo) s.noPhoto++;
    if (isEligible(r)) { s.eligible++; if (r.footwear) s.footwearEligible++; if (r.studio) s.studio++; }
  }
  return s;
}

export const FULL_REFILL_MS = 7 * 24 * 3600e3; // a full refresh at least weekly, whatever the feed says
const PROGRESS_EVERY = 500;

export async function run({ rtdb, p, log = () => {}, now = Date.now(), limit = null, concurrency = 48 }) {
  const cursor = readJson(p.cursor);
  const products = readJson(p.products, {}) || {};
  const fullAt = Number(cursor?.fullAt ?? cursor?.at);
  const full = !cursor || cursor.partial || !Number.isFinite(cursor.at) || now - cursor.at > CURSOR_MAX_AGE_MS
    || !Number.isFinite(fullAt) || now - fullAt > FULL_REFILL_MS || Object.keys(products).length === 0;
  // Every run takes the shallow key list (keys only): it self-heals a product the feed never named (a missed or
  // expired change record) and finds the ones that vanished.
  let keys = await rtdb.shallowKeys("products");
  if (limit) keys = keys.sort().slice(0, limit);
  const here = new Set(keys);
  let pids, newCursor, mode;
  if (full) {
    mode = "full";
    const head = await rtdb.feedHead(); // taken BEFORE the fill: anything written during it is replayed next run
    pids = keys;
    newCursor = { key: head, at: now, fullAt: now, ...(limit ? { partial: true } : {}) };
  } else {
    mode = "incremental";
    const feed = await readFeed(rtdb, cursor.key);
    const set = new Set(feed.pids);
    for (const k of keys) if (!products[k] || products[k].gone) set.add(k); // in Firebase, not (or no longer) in products.json
    pids = [...set].filter((k) => here.has(k) || products[k]); // a feed pid that vanished is handled below
    newCursor = { key: feed.lastKey, at: now, fullAt };
  }
  let vanished = 0;
  if (!limit) {
    for (const pid of Object.keys(products)) if (!here.has(pid) && !products[pid].gone) { products[pid] = { ...products[pid], gone: true, seenAt: now }; vanished++; }
    pids = pids.filter((k) => here.has(k));
  }
  log(`collect: ${mode}, ${pids.length} products to read, ${vanished} vanished${limit ? ` (limit ${limit})` : ""}`);
  let changedPhoto = 0, done = 0;
  for (let i = 0; i < pids.length; i += PROGRESS_EVERY) {
    const chunk = pids.slice(i, i + PROGRESS_EVERY);
    const tasks = chunk.flatMap((pid) => FIELDS.map((f) => [pid, f]));
    const vals = await pmap(tasks, concurrency, ([pid, f]) => rtdb.get(`products/${pid}/${f}`)); // field-by-field: never a whole node
    const byPid = new Map(chunk.map((pid) => [pid, {}]));
    tasks.forEach(([pid, f], k) => { byPid.get(pid)[f] = vals[k]; });
    for (const [pid, fields] of byPid) {
      const rec = buildRecord(fields, now);
      if (!rec) { if (products[pid]) products[pid] = { ...products[pid], gone: true, seenAt: now }; continue; }
      if (products[pid] && products[pid].photoKey !== rec.photoKey) changedPhoto++;
      products[pid] = rec;
    }
    done += chunk.length;
    log(`collect: ${done}/${pids.length} read`);
  }
  writeJsonAtomic(p.products, products);
  writeJsonAtomic(p.cursor, newCursor); // cursor last: a crash before this just re-reads the same changes
  const sum = summarise(products);
  log("collect: done", { mode, read: pids.length, vanished, changedPhoto, ...sum });
  return { mode, read: pids.length, vanished, changedPhoto, ...sum };
}
