// ─── THE OPENED PHOTOS, KEPT ON THE PHONE (Junid, 10 Dec 2026) ──────────────
// "AI photos load slowly and only download when I open one and wait."
// The opened view now uses a 1280 px copy (bfThumb w=1280, a few hundred KB) of
// the 4 MB master, downloaded ahead of time and kept in Cache Storage:
//   • the photos of the product open and the next few go first;
//   • every other generated photo follows, in the background;
//   • one download per photo per phone — opened again, it is read from the phone.
// One queue for the whole app (not the card): it carries on when he leaves the
// card. iOS pauses a page in the background; it carries on when he is back.
// NO SERVICE WORKER (src/offline/photoCache.js says why): the page fills the cache.

const CACHE = "bf-view-v1";
const KEEP = 700;          // photos kept on the phone (about 150 MB at most); the oldest go first
const MEMORY = 24;         // decoded addresses held open at once (iOS throws away a tab that holds too much)
const BACKGROUND = 2;      // downloads at once; a photo he is waiting for gets one more
const TIMEOUT_MS = 90_000; // slow internet: one photo may take this long
const TRIES = 3;           // per photo per visit; after that the photo itself is shown
const AHEAD_MAX = 600;     // the most the background asks for in one visit (under KEEP, so it never evicts and re-asks)
const FAILS_OFF = 6;       // this many failures in a row (server not there): no more calls for a while
const OFF_MS = 10 * 60_000;

const keyOf = (url) => `https://bf-view.invalid/?u=${encodeURIComponent(url)}`;

/** A product photo in the app's storage (the only kind a 1280 px copy is made of). Pure. */
export function viewable(url) {
  try { const u = new URL(String(url)); return u.hostname === "firebasestorage.googleapis.com" && /\/o\/products%2F/i.test(u.pathname); } catch { return false; }
}

/**
 * deps: { resolve(url) → the 1280 px copy's address, caches?, fetch?, makeUrl?, dropUrl?, online?() }
 * → { want(urls, { urgent }), get(url) → Promise<address>, peek(url), idle() } or null where the phone has no cache.
 */
export function createPhotoStore(deps) {
  const store = deps.caches || (typeof caches !== "undefined" ? caches : null);
  const doFetch = deps.fetch || (typeof fetch !== "undefined" ? (...a) => fetch(...a) : null);
  const makeUrl = deps.makeUrl || ((b) => URL.createObjectURL(b));
  const dropUrl = deps.dropUrl || ((u) => URL.revokeObjectURL(u));
  const online = deps.online || (() => typeof navigator === "undefined" || navigator.onLine !== false);
  if (!store || !doFetch) return null;

  let opened = null;
  const cache = () => (opened ||= store.open(CACHE).catch((e) => { opened = null; throw e; }));
  const open = new Map();      // url → object address (the last MEMORY)
  const urgent = [];           // he is looking, or about to
  const later = [];            // everything else
  const queued = new Set();    // in urgent or later
  const running = new Map();   // url → promise
  const waiters = new Map();   // url → [{ ok, no }]
  const tries = new Map();
  const have = new Set();      // downloaded or found on the phone this visit (never asked for again in the background)
  const opening = new Map();   // url → the promise of its address (never two for one photo)
  const now = deps.now || (() => Date.now());
  let fails = 0, offUntil = 0;
  const off = () => now() < offUntil;
  const spent = (url) => (tries.get(url) || 0) >= TRIES;

  const download = async (url) => {
    const c = await cache();
    const key = keyOf(url);
    if (await c.match(key)) { have.add(url); return; }
    const stop = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = stop ? setTimeout(() => stop.abort(), TIMEOUT_MS) : null;
    try {
      const copy = await deps.resolve(url, stop && stop.signal);
      const res = await doFetch(copy, stop ? { signal: stop.signal } : undefined);
      if (!res.ok) throw new Error(`photo ${res.status}`);
      await c.put(key, res);
      have.add(url);
    } finally { if (timer) clearTimeout(timer); }
    const keys = await c.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) await c.delete(k);
  };

  // The newest used is the last to be let go, so a photo on screen is never revoked.
  const touch = (url, a) => { open.delete(url); open.set(url, a); return a; };
  const address = (url) => {
    if (open.has(url)) return Promise.resolve(touch(url, open.get(url)));
    if (opening.has(url)) return opening.get(url);
    const p = (async () => {
      const hit = await (await cache()).match(keyOf(url));
      if (!hit) throw new Error("not on the phone");
      const a = touch(url, makeUrl(await hit.blob()));
      for (const [u, old] of open) { if (open.size <= MEMORY) break; open.delete(u); dropUrl(old); }
      return a;
    })().finally(() => opening.delete(url));
    opening.set(url, p);
    return p;
  };

  const settle = (url, err) => {
    const list = waiters.get(url) || [];
    waiters.delete(url);
    for (const w of list) {
      if (err) w.no(err);
      else address(url).then(w.ok, w.no);
    }
  };

  const next = () => {
    // A photo he is waiting for may use one slot more than the background downloads.
    if (urgent.length && running.size < BACKGROUND + 1) return urgent.shift();
    if (later.length && running.size < BACKGROUND) return later.shift();
    return null;
  };
  const pump = () => {
    if (!online() || off()) { for (const url of [...waiters.keys()]) if (!running.has(url)) settle(url, new Error(off() ? "unavailable" : "offline")); return; }
    for (let url = next(); url; url = next()) {
      const u = url;
      queued.delete(u);
      const p = download(u).then(
        () => { fails = 0; tries.delete(u); running.delete(u); settle(u); pump(); },
        (e) => {
          running.delete(u);
          const n = (tries.get(u) || 0) + 1;
          tries.set(u, n);
          if (online() && ++fails >= FAILS_OFF) { offUntil = now() + OFF_MS; fails = 0; }
          settle(u, e);
          if (n < TRIES && !queued.has(u)) { queued.add(u); later.push(u); }
          pump();
        },
      );
      running.set(u, p);
    }
  };

  const add = (url, first) => {
    if (!viewable(url) || running.has(url) || spent(url)) return;
    if (!first && (have.has(url) || queued.has(url) || have.size + queued.size + running.size >= AHEAD_MAX)) return;
    for (const list of [urgent, later]) { const i = list.indexOf(url); if (i >= 0) list.splice(i, 1); }
    queued.add(url);
    (first ? urgent : later).push(url);
  };

  if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("online", () => pump());

  return {
    /** urgent: in this order, ahead of everything (the last call wins the front). */
    want(urls, { urgent: first = false } = {}) {
      const list = (urls || []).filter(Boolean);
      if (first) { later.unshift(...urgent.splice(0)); }
      for (const u of list) {
        if (first && have.has(u)) continue;
        add(u, first);
      }
      pump();
    },
    /** The address of the copy on the phone, downloading it first if need be. Rejects: use the photo itself. */
    get(url) {
      return address(url).catch(() => new Promise((ok, no) => {
        if (!viewable(url)) { no(new Error("not a product photo")); return; }
        if (off() || spent(url)) { no(new Error("unavailable")); return; }
        waiters.set(url, [...(waiters.get(url) || []), { ok, no }]);
        if (!running.has(url)) {
          have.delete(url);
          const i = later.indexOf(url); if (i >= 0) later.splice(i, 1);
          if (!urgent.includes(url)) { urgent.unshift(url); queued.add(url); }
        }
        pump();
      }));
    },
    peek: (url) => open.get(url) || null,
    ok: () => !off(),
    idle: () => !running.size && !urgent.length && !later.length,
  };
}
