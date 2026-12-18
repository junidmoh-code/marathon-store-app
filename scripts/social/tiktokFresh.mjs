// ── TIKTOK FRESH SUPPLY (S103, 18 Dec 2026; Junid 06:36) ─────────────────────
// When the checked backlog cannot fill a run, the poster posts FRESH pictures made from products that are live and in
// stock now. Each fresh picture is made from an existing studio photograph (free, local: sharp + the house design layer;
// no image model, no paid API) with the product's name and its LIVE price drawn on. The price it draws is RECORDED with
// the picture (drawn: { state: "known", prices: { pid: price } }), so tiktokCheck compares the recorded price with the
// live price right before the post: a price that moved, a sold-out product or an unpublished one holds the post.
//
// This file is the pure part plus the small store (~/.marathon-tiktok/fresh.json + fresh/*.jpg). Everything that touches
// the network comes in through `deps`, so the tests never reach TikTok, Shopify or Firebase.
//
// BUFFER: refill() keeps FRESH_TARGET ready pictures (at least FRESH_MIN are always wanted). "Ready" means the check
// passes for it right now; a picture whose price moved is discarded (and its product may be made again at the new price),
// one that is only sold out is kept for a few days (it may come back) but does not count.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { CheckUnavailable } from "./tiktokCheck.mjs";

export const FRESH_TARGET = 15;
export const FRESH_MIN = 12;
export const SOLD_OUT_KEEP_MS = 3 * 24 * 3600000;
export const MAX_REFILL_MS = 6 * 60000; // a refill never delays a slot by more than this
export const MAX_MAKE_TRIES = 60;      // products looked at per refill (each costs a few reads); never an unbounded walk

/** Caption: name and the live price, once. tiktokCheck rewrites the price again at post time if it moved. */
export function freshCaption(name, price) {
  const n = String(name || "").replace(/\s+/g, " ").trim();
  return `${n} — R${Number(price)} online now.\nShop at marathonclub.co.za`;
}

/** The queue candidate for a stored fresh entry (same shape tiktokQueue.buildQueue makes, so the same check and post path run). */
export function candidateFromEntry(e) {
  return {
    key: e.key, media: "PHOTO", urls: [pathToFileURL(e.file).href], caption: e.caption, kind: "single", isAigc: false,
    at: e.madeAt, ids: [e.key], pid: e.pid, fresh: true,
    products: [{ pid: e.pid, handle: e.handle, name: e.name, price: e.price }],
    drawn: { state: "known", prices: { [e.pid]: e.price } },
  };
}

export class FreshStore {
  constructor(dir) { this.dir = dir; this.file = join(dir, "fresh.json"); this.picDir = join(dir, "fresh"); }
  read() {
    try {
      const j = JSON.parse(readFileSync(this.file, "utf8"));
      if (!j || typeof j !== "object" || !Array.isArray(j.entries) || !Array.isArray(j.used)) throw new Error("shape");
      return j;
    } catch (e) {
      if (e.code === "ENOENT") return { entries: [], used: [] };
      throw new Error(`fresh buffer unreadable (${e.code || e.message}); not touching it`);
    }
  }
  write(j) {
    mkdirSync(this.dir, { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(j, null, 1));
    renameSync(tmp, this.file);
  }
  pictureFor(pid) { mkdirSync(this.picDir, { recursive: true }); return join(this.picDir, `${pid}.jpg`); }
  drop(e) { try { rmSync(e.file, { force: true }); } catch { /* gone */ } }
}

/** The fresh candidates the poster may post: every stored entry whose picture is still on disk. Pure read, no network. */
export function freshQueue(store) {
  let j; try { j = store.read(); } catch { return []; }
  return j.entries.filter((e) => e && e.file && existsSync(e.file)).sort((a, b) => a.madeAt - b.madeAt).map(candidateFromEntry);
}

/** After a post: the product is used for good (never made again). The entry and its picture go. */
export function markPosted(store, key) {
  try {
    const j = store.read(); const e = j.entries.find((x) => x.key === key);
    if (!e) return;
    j.entries = j.entries.filter((x) => x.key !== key);
    if (!j.used.includes(e.pid)) j.used.push(e.pid);
    store.write(j); store.drop(e);
  } catch { /* the ledger is the real never-repost memory; this only tidies */ }
}

/**
 * Bring the buffer to `target` ready pictures.
 *   deps.check(c)        -> tiktokCheck.checkCandidate result; THROWS CheckUnavailable when the check could not run
 *   deps.excluded()      -> Set of pids that must not be made (already posted on TikTok, backlog products posted, ...)
 *   deps.products()      -> async iterator of candidate products { pid, ... } in the order to try
 *   deps.make(prod)      -> { entry } (the picture is written, entry has key/pid/handle/name/price/file/caption/madeAt) | { skip: why }
 * Returns { ready, made, discarded, skipped, unavailable? }. Never throws for a check that could not run: it stops and says so.
 */
export async function refill({ store, deps, target = FRESH_TARGET, now = Date.now, log = () => {}, maxTries = MAX_MAKE_TRIES, maxMs = MAX_REFILL_MS }) {
  const t0 = now();
  const out = { ready: 0, made: 0, discarded: 0, kept: 0, skipped: 0 };
  const j = store.read();
  const keep = [];
  const gone = deps.excluded(); // already sent to TikTok (any outcome): such a picture can never post, so it never counts as ready
  try {
    for (const e of j.entries) {
      if (!e?.file || !existsSync(e.file)) { out.discarded++; continue; }
      if (gone.has(e.pid)) { store.drop(e); if (!j.used.includes(e.pid)) j.used.push(e.pid); out.discarded++; continue; }
      const r = await deps.check(candidateFromEntry(e));
      if (r.ok) { keep.push(e); out.ready++; continue; }
      const k = r.hold?.kind;
      if (k === "stock" && now() - e.madeAt < SOLD_OUT_KEEP_MS) { keep.push(e); out.kept++; continue; }
      log(`fresh: discarding ${e.key} (${k}: ${r.hold?.reason})`); store.drop(e); out.discarded++;
      // a moved price frees the product to be made again at its new price; anything else leaves it used
      if (k !== "price" && k !== "drawn") { if (!j.used.includes(e.pid)) j.used.push(e.pid); } else j.used = j.used.filter((p) => p !== e.pid);
    }
  } catch (e) {
    if (!(e instanceof CheckUnavailable)) throw e;
    out.unavailable = e.message; // keep everything as it was; nothing is made or dropped on a check that could not run
    return out;
  }
  j.entries = keep;
  store.write(j);
  if (out.ready >= target) return out;

  const held = new Set(keep.map((e) => e.pid));
  const ex = gone;
  let tries = 0;
  try {
    for await (const prod of deps.products()) {
      if (out.ready >= target || tries >= maxTries || now() - t0 > maxMs) break;
      if (ex.has(prod.pid) || held.has(prod.pid) || j.used.includes(prod.pid)) continue;
      tries++;
      let m;
      try { m = await deps.make(prod); } catch (e) { if (e instanceof CheckUnavailable) throw e; out.skipped++; log(`fresh: ${prod.pid} not made (${String(e.message).slice(0, 120)})`); continue; }
      if (!m?.entry) { out.skipped++; log(`fresh: ${prod.pid} not made (${m?.skip || "no reason"})`); continue; }
      // the same check a post gets, on the finished picture: a made picture that does not pass is never kept
      const r = await deps.check(candidateFromEntry(m.entry));
      if (!r.ok) { store.drop(m.entry); out.skipped++; log(`fresh: ${prod.pid} made but held (${r.hold?.kind}: ${r.hold?.reason})`); continue; }
      j.entries.push(m.entry); held.add(prod.pid); out.ready++; out.made++;
      store.write(j);
    }
  } catch (e) {
    if (!(e instanceof CheckUnavailable)) throw e;
    out.unavailable = e.message;
  }
  return out;
}
