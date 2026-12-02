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

export function createOutbox({
  store, send, followUp = null, newProductId, now = () => Date.now(),
  setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout, backoff = BACKOFF_MS, onFeatureMissing = null,
}) {
  let uid = null;
  let drafts = [];                       // this user's, oldest first
  let snapshot = Object.freeze([]);
  const listeners = new Set();
  const busy = new Set();
  let timer = null;
  let generation = 0;                    // bumps on stop(): a result from before a sign-out is ignored

  const publish = () => {
    snapshot = Object.freeze(drafts.map((d) => ({ ...d })));
    for (const l of listeners) { try { l(); } catch { /* a listener must never stop the outbox */ } }
  };
  const persist = async (d) => {
    try { await store.put(d); if (d.unsaved) { d.unsaved = false; publish(); } }
    catch (err) { if (!d.unsaved) { d.unsaved = true; publish(); } console.warn("add-product outbox: could not write the draft to this device:", err); }
  };
  const find = (key) => drafts.find((d) => d.key === key) || null;
  const waitFor = (attempts) => backoff[Math.min(Math.max(attempts - 1, 0), backoff.length - 1)];

  function schedule() {
    if (timer) { clearTimeoutFn(timer); timer = null; }
    if (!uid) return;
    const t = now();
    let soonest = null;
    for (const d of drafts) {
      if (busy.has(d.key)) continue;
      const due = d.status === QUEUED || d.status === CREATED ? (d.nextAt || 0)
        : d.status === DONE ? (d.doneAt || t) + DONE_LINGER_MS : null;
      if (due === null) continue;
      if (soonest === null || due < soonest) soonest = due;
    }
    if (soonest === null) return;
    timer = setTimeoutFn(() => { timer = null; pump(); }, Math.max(0, soonest - t));
  }

  async function runSend(d, gen) {
    try {
      const result = await send(d.payload, d.uid);
      if (gen !== generation) return;
      d.status = CREATED; d.result = result; d.error = null; d.attempts = 0; d.nextAt = 0; d.createdAt = now();
    } catch (err) {
      if (gen !== generation) return;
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

  async function runFollowUp(d, gen) {
    try {
      const out = followUp ? await followUp(d) : null;
      if (gen !== generation) return;
      d.status = DONE; d.doneAt = now(); d.followError = null; d.notes = (out && out.notes) || [];
      // The big attachments have been delivered: do not keep them on the phone.
      d.extras = null;
    } catch (err) {
      if (gen !== generation) return;
      d.followAttempts = (d.followAttempts || 0) + 1;
      d.nextAt = now() + waitFor(d.followAttempts);
      d.followError = String((err && err.message) || err);
    }
    await persist(d);
  }

  async function pump() {
    if (!uid) return;
    const gen = generation;
    const t = now();
    const work = [];
    for (const d of [...drafts]) {
      if (busy.has(d.key)) continue;
      if (d.status === DONE && t >= (d.doneAt || 0) + DONE_LINGER_MS) {
        drafts = drafts.filter((x) => x !== d);
        store.remove(d.key).catch(() => {});
        continue;
      }
      if ((d.status !== QUEUED && d.status !== CREATED) || (d.nextAt || 0) > t) continue;
      busy.add(d.key);
      d.sending = true;
      work.push((d.status === QUEUED ? runSend(d, gen) : runFollowUp(d, gen)).finally(() => {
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
      drafts = [...stored.filter((d) => !have.has(d.key)).map((d) => ({ ...d, sending: false, nextAt: 0 })), ...drafts.filter((d) => d.uid === forUid)]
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
      const d = { key, uid, payload, extras, name, status: QUEUED, attempts: 0, nextAt: 0, acceptedAt: now(), unsaved: false, sending: false };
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
    _pump: pump,
  };
}
