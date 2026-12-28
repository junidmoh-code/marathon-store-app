// ─── BLACK FRIDAY CARD — WHERE JUNID WAS (21 Nov 2026) ──────────────────────
// If iOS throws the card away while he is in another app, the reload must put
// him back exactly where he was: same tab, same row, Select mode and ticks, the
// photo or popup he had open. Kept on the device:
//   localStorage  "bf.card.ui"       { at, tab, scrollY, anchor: { pid, top }, selectMode, showUnder, onlySel,
//                                      selLabel, sel: { at, sigs }, viewer: { pid, id }, findPid, heights }
//   sessionStorage "bf.card.list"    the last list the server sent (the card draws it at once, then refreshes)
//   IndexedDB "bf-card" / kv "list"  the same list, kept when the app is closed: reopening draws it at once
//                                    and the server's answer replaces it quietly (fast open, 21 Nov 2026)
//   sessionStorage "bf.card.find"    the Find online results on screen
// The ticks are also saved on the server (selection/{uid}); the newer copy wins.
// Every read and write is guarded: a full or blocked storage never breaks the card.

const UI_KEY = "bf.card.ui";
const LIST_KEY = "bf.card.list";
const FIND_KEY = "bf.card.find";
export const STATE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const store = (kind) => { try { return kind === "local" ? globalThis.localStorage : globalThis.sessionStorage; } catch { return null; } };
const get = (kind, key) => { try { const v = store(kind)?.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; } };
const put = (kind, key, v) => { try { store(kind)?.setItem(key, JSON.stringify(v)); return true; } catch { return false; } };

/** The saved place, if recent enough. */
export function loadUi(nowMs = Date.now()) {
  const s = get("local", UI_KEY);
  return s && typeof s === "object" && nowMs - Number(s.at || 0) < STATE_MAX_AGE_MS ? s : null;
}
export function saveUi(state, nowMs = Date.now()) {
  return put("local", UI_KEY, { ...state, at: nowMs });
}
/** The last list the server sent (main section), for an instant first paint. */
export function loadList() { return get("session", LIST_KEY); }
export function saveList(d) {
  if (!d) return false;
  if (put("session", LIST_KEY, d)) return true;
  try { store("session")?.removeItem(LIST_KEY); } catch { /* nothing to free */ }
  return false;
}
export function loadFind(pid) { const f = get("session", FIND_KEY); return f && f.pid === pid ? f.result : null; }
export function saveFind(pid, result) { return result ? put("session", FIND_KEY, { pid, result }) : false; }

/**
 * The ticks to put back: the device's copy when it is newer than the server's (a tick made just before
 * iOS closed the tab may not have reached the server). → { sigs, label } | null. Pure.
 */
export function pickSelection(server, local) {
  const s = server && server.sigs ? { at: Number(server.at) || 0, sigs: server.sigs, label: server.label || null } : null;
  const l = local && local.sigs ? { at: Number(local.at) || 0, sigs: local.sigs, label: local.label || null } : null;
  if (!s) return l && Object.keys(l.sigs).length ? l : null;
  if (!l) return s;
  return l.at > s.at ? l : s;
}

/** The first row visible below the top of the screen: { pid, top } (for coming back to the same row). */
export function visibleAnchor(doc = globalThis.document, topMargin = 0) {
  if (!doc || !doc.querySelectorAll) return null;
  for (const el of doc.querySelectorAll("[data-row-pid]")) {
    const r = el.getBoundingClientRect();
    if (r.bottom > topMargin + 4) return { pid: el.getAttribute("data-row-pid"), top: Math.round(r.top) };
  }
  return null;
}
/** Scroll so that the anchored row sits where it was. → true when it was found. */
export function scrollToAnchor(anchor, win = globalThis.window, doc = globalThis.document) {
  if (!anchor || !doc || !doc.querySelector || !win) return false;
  const el = doc.querySelector(`[data-row-pid="${String(anchor.pid).replace(/"/g, "")}"]`);
  if (!el) return false;
  const dy = el.getBoundingClientRect().top - Number(anchor.top || 0);
  if (Math.abs(dy) > 1) win.scrollBy(0, dy);
  return true;
}

/** How far the anchored row stands from where it was. → px, or null when it is not drawn. */
export function offAnchor(anchor, doc = globalThis.document) {
  const el = anchor && doc && doc.querySelector ? doc.querySelector(`[data-row-pid="${String(anchor.pid).replace(/"/g, "")}"]`) : null;
  return el ? el.getBoundingClientRect().top - Number(anchor.top || 0) : null;
}

/** How far to scroll to an anchored row that is not drawn: from a drawn row, over the rows in between. rows: in drawn order. → px, or null */
export function stepsTo(anchor, rows, heightOf, doc = globalThis.document) {
  if (!anchor || !doc || !doc.querySelectorAll) return null;
  const at = new Map((rows || []).map((r, i) => [r.pid, i])), to = at.get(anchor.pid);
  if (to === undefined) return null;
  let best = null; // the drawn row nearest to it
  for (const el of doc.querySelectorAll("[data-row-pid]")) {
    const i = at.get(el.getAttribute("data-row-pid"));
    if (i !== undefined && (!best || Math.abs(to - i) < Math.abs(to - best.i))) best = { i, top: el.getBoundingClientRect().top };
  }
  if (!best) return null;
  let y = best.top;
  for (let i = best.i; i < to; i++) y += heightOf(rows[i]);
  for (let i = to; i < best.i; i++) y -= heightOf(rows[i]);
  return Math.round(y - Number(anchor.top || 0));
}

// ── the last list, kept on the phone across app closes (IndexedDB: room for a 2 MB list) ──
const IDB_NAME = "bf-card";
const IDB_STORE = "kv";
function idb() {
  return new Promise((ok, no) => {
    let req;
    try { req = globalThis.indexedDB.open(IDB_NAME, 1); } catch (e) { no(e); return; }
    req.onupgradeneeded = () => { try { req.result.createObjectStore(IDB_STORE); } catch { /* exists */ } };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
    req.onblocked = () => no(new Error("blocked"));
  });
}
/** The list kept on the phone (or null): never older than STATE_MAX_AGE_MS. */
export async function loadListIdb(nowMs = Date.now()) {
  try {
    if (!globalThis.indexedDB) return null;
    const db = await idb();
    const v = await new Promise((ok) => {
      const r = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get("list");
      r.onsuccess = () => ok(r.result || null);
      r.onerror = () => ok(null);
    });
    db.close();
    return v && v.d && nowMs - Number(v.at || 0) < STATE_MAX_AGE_MS ? v.d : null;
  } catch { return null; }
}
export async function saveListIdb(d, nowMs = Date.now()) {
  try {
    if (!d || !globalThis.indexedDB) return false;
    const db = await idb();
    const ok = await new Promise((done) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put({ at: nowMs, d }, "list");
      tx.oncomplete = () => done(true);
      tx.onerror = () => done(false);
      tx.onabort = () => done(false);
    });
    db.close();
    return ok;
  } catch { return false; }
}
