// ─── ONE SOURCE, MANY SCREENS — the lifecycle, without React ─────────────────
//
// The ref-counted store PR #300 wrote for /insights_log
// (src/insights/insightsLogStore.js), with the log-specific line taken out so
// any data source can use it. insightsLogStore.js is now this with one
// argument, and its tests are this module's tests too.
//
// What it promises, whatever the source:
//
//   1. ONE open source no matter how many consumers retain it.
//   2. LAZY — nothing opens until the first retain().
//   3. KEPT ACROSS A SCREEN CHANGE — the last consumer leaving only arms a
//      timer; a screen that mounts inside `releaseDelayMs` finds the source
//      open and the last answer in getSnapshot(), and paints from it at once.
//   4. RELEASED — closed, and the cached answer dropped, `releaseDelayMs` after
//      the last release(), so a phone that has moved on is not holding
//      megabytes for nobody.
//   5. destroy() closes NOW (sign-out): release() only arms the timer.
//
// `open(onData)` is injected and returns its own close function. Timers are
// injected so the tests own the clock.

export function createRefCountedStore({
  open,
  initial = null,
  // What an answer becomes before it is stored (the insights log maps an empty
  // array back to its one frozen EMPTY, so consumers keep reference equality).
  normalize = (data) => data,
  releaseDelayMs = 5 * 60 * 1000,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
} = {}) {
  let consumers = 0;
  let closeFn = null;      // non-null ⇒ the source is open
  let timer = null;
  let snapshot = initial;
  const listeners = new Set();

  const emit = () => { for (const l of [...listeners]) l(); };

  const cancelPendingRelease = () => {
    if (timer !== null) { clearTimeoutFn(timer); timer = null; }
  };

  const openNow = () => {
    if (closeFn) return;                         // already open — the whole point
    // A source may answer synchronously, before open() has returned its close
    // function; `opening` keeps a closeNow() inside that answer from being lost.
    let closedDuringOpen = false;
    closeFn = () => { closedDuringOpen = true; };
    const close = open((data) => {
      if (closedDuringOpen) return;
      snapshot = normalize(data);
      emit();
    });
    if (closedDuringOpen) { try { close && close(); } catch { /* already gone */ } return; }
    closeFn = close || (() => {});
  };

  const closeNow = () => {
    if (!closeFn) return;
    const close = closeFn;
    closeFn = null;
    close();
    snapshot = initial;                          // drop the cached answer — heap back
    emit();
  };

  return {
    retain() {
      consumers += 1;
      cancelPendingRelease();
      openNow();
    },
    release() {
      consumers = Math.max(0, consumers - 1);
      if (consumers > 0) return;                 // someone else still needs it
      cancelPendingRelease();
      // No hold asked for: close in the same tick, as a bare listener would.
      if (!(releaseDelayMs > 0)) { closeNow(); return; }
      timer = setTimeoutFn(() => {
        timer = null;
        if (consumers === 0) closeNow();
      }, releaseDelayMs);
    },
    // SYNCHRONOUS teardown (sign-out, app teardown). release() only ARMS the
    // delay timer, so draining consumers through it would leave the source
    // open for up to releaseDelayMs with no consumer that could ever reuse it.
    destroy() {
      consumers = 0;
      cancelPendingRelease();
      closeNow();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot() { return snapshot; },
    // Test/diagnostic surface only.
    _state() { return { consumers, isOpen: !!closeFn, hasPendingRelease: timer !== null }; },
  };
}
