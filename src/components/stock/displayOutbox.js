// ─── DISPLAY CHECK OUTBOX (Junid, 8 Dec 2026) ────────────────────────────────
// "Every tap is instant, even on a bad signal." A display-record write from the
// Display check (On the wall / a size change / a close) goes into this outbox
// on the device FIRST; the screen updates at once, and the outbox sends it in
// the background through the SAME store functions as before
// (registerDisplayRow / closeDisplayRow — their re-read, dedupe and
// rules-validated timestamps run at send time, unchanged). It retries when the
// signal returns and survives a reload (localStorage: a handful of tiny
// entries — the offline mirror's IndexedDB keeps a fixed schema, and bumping it
// would wipe every device's copy).
//
// NOT IN HERE: "Not on the wall". That raises a display request, and queuing
// request creation would change how requests are created (CLAUDE.md rule 2).
// It still goes straight to the server, as before.
//
// A refusal from the server (ok:false with a reason) is DROPPED and reported
// through onReject, so the screen can undo the change and show a toast. A
// network-shaped failure keeps the entry for the next try.

export const OUTBOX_KEY = "mc.displayOutbox.v1";
export const RETRY_MS = 15000;
export const SEND_TIMEOUT_MS = 20000;

const storage = () => { try { return globalThis.localStorage || null; } catch { return null; } };

function load() {
  try {
    const st = storage();
    if (!st) return typeof queue === "undefined" ? [] : queue.slice();   // no storage: memory is the copy
    const raw = st.getItem(OUTBOX_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch { return typeof queue === "undefined" ? [] : queue.slice(); }   // unreadable: memory is the copy
}
function save(list) {
  try { storage()?.setItem(OUTBOX_KEY, JSON.stringify(list)); } catch { /* full or blocked: memory still holds it */ }
}

// MERGE, NEVER REPLACE (CodeRabbit #1140): the working list is what storage
// holds PLUS what this tab holds, minus what this tab has finished. A save
// that fails, or another tab's save from an older list, can then never drop
// an accepted tap or resend a finished one; a storage event re-merges and
// writes back anything the other tab's save left out.
const done = new Set();
function merged() {
  const out = [];
  const seen = new Set();
  for (const e of [...load(), ...(queue || [])]) {
    if (!e || !e.id || seen.has(e.id) || done.has(e.id)) continue;
    seen.add(e.id); out.push(e);
  }
  return out;
}

// THE ACCOUNT THAT TAPPED (CodeRabbit #1139): an entry carries the uid it was
// queued under and only that account sends it — a write queued before a
// sign-out never goes out under the next person's name.
let currentUid = () => { try { return globalThis.__mcAuth?.currentUser?.uid || null; } catch { return null; } };
export function setOutboxUidSource(fn) { currentUid = fn; }

let queue;
queue = load();
let sending = false;
let sender = null;
let timer = null;
const listeners = new Set();
const rejectors = new Set();
const sentListeners = new Set();

const emit = () => { for (const l of listeners) l(queue.length); };

/** Network-shaped: offline, timed out, or the pre-write read could not be made. */
export function isRetryable(res, online = globalThis.navigator?.onLine !== false) {
  if (!online) return true;
  const m = String(res?.message || res?.error || "");
  return /offline|network|timed? ?out|disconnect|unavailable|could not be read|failed to fetch/i.test(m);
}

export function outboxEntries() { return queue.slice(); }
/** The entries the signed-in account may send (another account's wait unseen). */
export function myOutboxEntries() { const me = currentUid(); return queue.filter((e) => !e.uid || e.uid === me); }
export function currentOutboxUid() { return currentUid(); }
export function outboxCount() { return queue.length; }

export function subscribeOutbox(fn) { listeners.add(fn); fn(queue.length); return () => listeners.delete(fn); }
export function onOutboxReject(fn) { rejectors.add(fn); return () => rejectors.delete(fn); }
export function onOutboxSent(fn) { sentListeners.add(fn); return () => sentListeners.delete(fn); }

/** The screen hands over the function that performs one entry (it holds the live ledger). */
export function setOutboxSender(fn) {
  sender = fn;
  if (fn) kickOutbox();
  return () => { if (sender === fn) sender = null; };
}

// EVERY change re-reads storage first, so two tabs never overwrite each
// other's entries (CodeRabbit #1139); removal is by id against the fresh copy.
function mutate(fn) { queue = fn(merged()); save(queue); emit(); }

export function enqueueDisplayWrite(entry) {
  const e = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, uid: currentUid(), ...entry };
  mutate((q) => [...q, e]);
  kickOutbox();
  return e;
}

const withTimeout = (p, ms) => Promise.race([
  p, new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), ms)),
]);

function schedule() {
  if (timer || !queue.length) return;
  timer = setTimeout(() => { timer = null; kickOutbox(); }, RETRY_MS);
}

export async function kickOutbox() {
  if (sending || !sender || !queue.length) { schedule(); return; }
  sending = true;
  try {
    for (;;) {
      if (!sender) break;
      queue = merged();
      const me = currentUid();
      const e = queue.find((x) => !x.uid || x.uid === me);
      if (!e) break;
      let res;
      try { res = await withTimeout(Promise.resolve(sender(e)), SEND_TIMEOUT_MS); }
      catch (err) { res = { ok: false, message: String(err?.message || err), thrown: true }; }
      const saved = res?.ok || (res && res.warning && !res.message);
      if (!saved && (res?.thrown || isRetryable(res))) break;   // keep it; try again later
      done.add(e.id);
      mutate((q) => q.filter((x) => x.id !== e.id));
      if (saved) for (const f of sentListeners) f(e, res);
      else for (const f of rejectors) f(e, res?.message || "refused");
    }
  } finally {
    sending = false;
    schedule();
  }
}

if (typeof window !== "undefined" && window.addEventListener) {
  window.addEventListener("online", () => kickOutbox());
  window.addEventListener("storage", (ev) => {
    if (ev.key !== OUTBOX_KEY) return;
    const before = load().length;
    queue = merged();
    if (queue.length !== before) save(queue);   // the other tab's save left ours out: put it back
    emit();
  });
}

export function _resetOutboxForTests() {
  queue = []; done.clear(); sending = false; sender = null; clearTimeout(timer); timer = null;
  listeners.clear(); rejectors.clear(); sentListeners.clear();
  try { storage()?.removeItem(OUTBOX_KEY); } catch { /* ignore */ }
}
