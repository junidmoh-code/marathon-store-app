// ─── THE ADD PRODUCT OUTBOX — the engine, with nothing of the browser in it ──
//
// Save on the Add Product form hands a DRAFT here and is free at once. This
// keeps the draft on the device, sends it to the createProduct function in the
// background, and keeps trying until the server has answered — through a dead
// signal, a closed app, a reload. Nothing is faked:
//
//   • "Saving…" stays up until the server says the product exists;
//   • a failure that trying again can fix (no signal, a timeout, a busy
//     server) is retried by itself, with a growing wait, for ever;
//   • a failure only a person can fix (a rule refused it, the category went
//     away) stops, turns the row red with the server's own words, and keeps
//     every field so one tap puts it back in the form;
//   • the same key is sent every time, so however many times it is sent the
//     server makes ONE product.
//
// After the product exists its follow-ups run the same way (the photo upload,
// the label's other codes): retried, never blocking the product itself.
//
// Everything real is injected — the store (IndexedDB), the sender (the
// callable), the follow-ups, the clock and the timers — so the tests drive the
// very code the app runs.

export const QUEUED = "queued";       // not yet confirmed by the server
export const CREATED = "created";     // the product exists; follow-ups still running
export const DONE = "done";           // everything finished
export const REJECTED = "rejected";   // needs a person

export const BACKOFF_MS = [2000, 5000, 10000, 20000, 40000, 60000];
export const DONE_LINGER_MS = 10 * 60 * 1000;   // a finished row stays visible this long

// What a failed send means. `retry` is the default on purpose: a failure this
// does not recognise must never be the reason a product is dropped.
const PERSON_CODES = new Set(["invalid-argument", "permission-denied", "failed-precondition", "out-of-range"]);
const MISSING_CODES = new Set(["not-found", "unimplemented"]);
export function classifySendError(err) {
  const code = String((err && err.code) || "").replace(/^functions\//, "");
  if (code === "already-exists" && err && err.details && err.details.kind === "id-taken") return "new-id";
  if (MISSING_CODES.has(code)) return "feature-missing";
  // "resource-exhausted" is also what a busy platform answers (HTTP 429): only
  // the function's own "the counters have run out" needs a person.
  if (code === "resource-exhausted") return err && err.details && err.details.kind === "counters-exhausted" ? "reject" : "retry";
  if (PERSON_CODES.has(code)) return "reject";
  return "retry";
}

// ── ONE PHOTO AT A TIME (S25-FASTSAVE, Junid 5 Dec 2026) ─────────────────────
// Saves are instant now, so three products can be handed over in a minute and
// each owes a photo, a source shot and a 1-8 MB camera master. Sent all at once
// on a weak warehouse signal they share the line and the FIRST product's photo
// lands last. Follow-ups (the uploads) therefore run one draft at a time,
// oldest first; createProduct calls are tiny and are never held behind them.
export const FOLLOW_UP_CONCURRENCY = 1;
// A follow-up that has not finished in this long is treated as a failed try
// (its late answer is ignored) so one stuck upload cannot hold every other
// photo, and the auto reload, for ever. The uploads also give up by
// themselves after STALL_MS without progress (outboxBrowser.js).
export const FOLLOW_UP_TIMEOUT_MS = 20 * 60 * 1000;

/** Drafts whose photo has not reached the server yet (the "N photos uploading" counter). */
export function photosPending(drafts) {
  let n = 0;
  for (const d of drafts || []) {
    if ((d.status === QUEUED || d.status === CREATED) && d.extras && d.extras.form && d.extras.form.photoBlob) n += 1;
  }
  return n;
}

export function createOutbox({
  store, send, followUp = null, newProductId, now = () => Date.now(),
  setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout, backoff = BACKOFF_MS, onFeatureMissing = null,
  followConcurrency = FOLLOW_UP_CONCURRENCY, followTimeoutMs = FOLLOW_UP_TIMEOUT_MS,
}) {
  let uid = null;
  let drafts = [];                       // this user's, oldest first
  let snapshot = Object.freeze([]);
  const listeners = new Set();
  const busy = new Map();                // key -> the run token of the try on the wire
  let runSeq = 0;
  let timer = null;
  let generation = 0;                    // bumps on stop(): a result from before a sign-out is ignored

  const publish = () => {
    snapshot = Object.freeze(drafts.map((d) => ({ ...d })));
    for (const l of listeners) { try { l(); } catch { /* a listener must never stop the outbox */ } }
  };
  const persist = async (d) => {
    try { await store.put(d); const was = d.onDisk; d.onDisk = true; if (d.unsaved || !was) { d.unsaved = false; publish(); } }
    catch (err) { if (!d.unsaved) { d.unsaved = true; publish(); } console.warn("add-product outbox: could not write the draft to this device:", err); }
  };
  const find = (key) => drafts.find((d) => d.key === key) || null;
  const waitFor = (attempts) => backoff[Math.min(Math.max(attempts - 1, 0), backoff.length - 1)];

  function schedule() {
    if (timer) { clearTimeoutFn(timer); timer = null; }
    if (!uid) return;
    const t = now();
    let soonest = null;
    // A finished follow-up calls pump() itself, so a draft only WAITING FOR A
    // SLOT needs no timer (one would fire at once, find no slot, and spin).
    const slotsFull = drafts.filter((d) => busy.has(d.key) && d.status === CREATED).length >= followConcurrency;
    for (const d of drafts) {
      if (busy.has(d.key)) continue;
      if (slotsFull && d.status === CREATED) continue;
      const due = d.status === QUEUED || d.status === CREATED ? (d.nextAt || 0)
        : d.status === DONE ? (d.doneAt || t) + DONE_LINGER_MS : null;
      if (due === null) continue;
      if (soonest === null || due < soonest) soonest = due;
    }
    if (soonest === null) return;
    timer = setTimeoutFn(() => { timer = null; pump(); }, Math.max(0, soonest - t));
  }

  async function runSend(d, gen, token) {
    const stale = () => gen !== generation || busy.get(d.key) !== token;
    try {
      const result = await send(d.payload, d.uid);
      if (stale()) return;
      d.status = CREATED; d.result = result; d.error = null; d.attempts = 0; d.nextAt = 0; d.createdAt = now();
    } catch (err) {
      if (stale()) return;
      const kind = classifySendError(err);
      if (kind === "new-id") {
        // Two devices picked the same id. Nothing was written: same key, new id.
        d.payload = { ...d.payload, productId: newProductId() };
        d.nextAt = 0;
      } else if (kind === "reject" || kind === "feature-missing") {
        d.status = REJECTED;
        d.error = { code: String((err && err.code) || ""), message: String((err && err.message) || err), featureMissing: kind === "feature-missing" };
        if (kind === "feature-missing" && onFeatureMissing) { try { onFeatureMissing(); } catch { /* best-effort */ } }
      } else {
        d.attempts = (d.attempts || 0) + 1;
        d.nextAt = now() + waitFor(d.attempts);
        d.error = { code: String((err && err.code) || ""), message: String((err && err.message) || err), retrying: true };
      }
    }
    await persist(d);
  }

  async function runFollowUp(d, gen, token) {
    const stale = () => gen !== generation || busy.get(d.key) !== token;
    let watchdog = null;
    try {
      // checkpoint: a finished step (the photo is up, the source shot is up)
      // is written to the device at once, so a reload or a closed app halfway
      // through never sends a finished upload again.
      const run = followUp ? followUp(d, { checkpoint: () => (stale() ? Promise.resolve() : persist(d)) }) : Promise.resolve(null);
      const timeout = new Promise((_, reject) => { watchdog = setTimeoutFn(() => reject(new Error("The photo upload stalled. It will be tried again.")), followTimeoutMs); });
      const out = await Promise.race([run, timeout]);
      if (stale()) return;
      d.status = DONE; d.doneAt = now(); d.followError = null; d.notes = (out && out.notes) || [];
      // The big attachments have been delivered: do not keep them on the phone.
      d.extras = null;
    } catch (err) {
      if (stale()) return;
      d.followAttempts = (d.followAttempts || 0) + 1;
      d.nextAt = now() + waitFor(d.followAttempts);
      d.followError = String((err && err.message) || err);
    } finally {
      if (watchdog) clearTimeoutFn(watchdog);
    }
    await persist(d);
  }

  async function pump() {
    if (!uid) return;
    const gen = generation;
    const t = now();
    const work = [];
    let following = drafts.filter((d) => busy.has(d.key) && d.status === CREATED).length;
    for (const d of [...drafts]) {
      if (busy.has(d.key)) continue;
      if (d.status === DONE && t >= (d.doneAt || 0) + DONE_LINGER_MS) {
        drafts = drafts.filter((x) => x !== d);
        store.remove(d.key).catch(() => {});
        continue;
      }
      if ((d.status !== QUEUED && d.status !== CREATED) || (d.nextAt || 0) > t) continue;
      if (d.status === CREATED) {
        if (following >= followConcurrency) continue;
        following += 1;
      }
      // A token per try: a try from before a sign-out/sign-in (stop() then
      // start()) can still finish later, and must neither clear the NEW try's
      // busy mark nor write its own result over it (Sonnet review, #1106).
      const token = ++runSeq;
      busy.set(d.key, token);
      d.sending = true;
      work.push((d.status === QUEUED ? runSend(d, gen, token) : runFollowUp(d, gen, token)).finally(() => {
        if (busy.get(d.key) !== token) return;
        busy.delete(d.key); d.sending = false;
        if (gen === generation) { publish(); pump(); }
      }));
    }
    publish();
    schedule();
    await Promise.all(work);
  }

  return {
    /** Start for the signed-in user: load their drafts from the device and resume. */
    async start(forUid) {
      if (!forUid) return;
      if (uid === forUid) { pump(); return; }
      generation += 1;
      uid = forUid;
      const gen = generation;
      let stored = [];
      try { stored = await store.list(forUid); } catch (err) { console.warn("add-product outbox: could not read this device's drafts:", err); }
      if (gen !== generation) return;
      const have = new Set(drafts.map((d) => d.key));
      drafts = [...stored.filter((d) => !have.has(d.key)).map((d) => ({ ...d, sending: false, nextAt: 0, onDisk: true })), ...drafts.filter((d) => d.uid === forUid)]
        .sort((a, b) => (a.acceptedAt || 0) - (b.acceptedAt || 0));
      publish();
      pump();
    },
    /** Sign-out: stop at once. The drafts stay on the device for this user's next sign-in. */
    stop() {
      generation += 1;
      uid = null; drafts = []; busy.clear();
      if (timer) { clearTimeoutFn(timer); timer = null; }
      publish();
    },
    /**
     * Take a draft. SYNCHRONOUS: by the time this returns the draft is in the
     * list the screen shows, and the form may clear. `persisted` settles when
     * it is on the device's disk.
     */
    accept({ key, payload, extras = null, name }) {
      if (!uid) throw new Error("The outbox has no signed-in user.");
      // onDisk: false until the device has stored it — a reload before then
      // would lose it, so the update checker waits (holdsReload).
      const d = { key, uid, payload, extras, name, status: QUEUED, attempts: 0, nextAt: 0, acceptedAt: now(), unsaved: false, onDisk: false, sending: false };
      drafts = [...drafts, d];
      publish();
      const persisted = persist(d);
      pump();
      return { key, persisted };
    },
    /** A tap on a waiting row, or the line coming back: try now. */
    retryNow(key = null) {
      for (const d of drafts) if ((!key || d.key === key) && (d.status === QUEUED || d.status === CREATED)) d.nextAt = 0;
      return pump();
    },
    /** Hand a rejected (or not yet sent) draft back to the form, and forget it here. */
    takeBack(key) {
      const d = find(key);
      // Only a REJECTED draft comes back. One still being tried may already
      // hold its id, barcode and style-code claims on the server under this
      // key; saving it again under a new key would strand them (CodeRabbit,
      // #1055). It keeps trying under its own key instead.
      if (!d || busy.has(key) || d.status !== REJECTED) return null;
      drafts = drafts.filter((x) => x !== d);
      store.remove(key).catch(() => {});
      publish(); schedule();
      return d;
    },
    /** Dismiss a finished row. */
    dismiss(key) {
      const d = find(key);
      if (!d || d.status !== DONE) return false;
      drafts = drafts.filter((x) => x !== d);
      store.remove(key).catch(() => {});
      publish(); schedule();
      return true;
    },
    subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
    getSnapshot: () => snapshot,
    /**
     * Must the app NOT reload itself now? True while a draft exists only in
     * memory (the device refused to store it) or something is on the wire.
     * Drafts safely on disk survive a reload and resume by themselves.
     */
    holdsReload() {
      return drafts.some((d) => d.status !== DONE && (d.unsaved || !d.onDisk || busy.has(d.key)));
    },
    _pump: pump,
  };
}
