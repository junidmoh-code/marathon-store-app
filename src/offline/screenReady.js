// "The screen has its products" — one flag, per page load.
//
// The saved-copy download (MirrorGate) is a ONE-TIME ~100 MB job on a fresh
// phone (customers, orders, refills, logs...). Started at sign-in it shares the
// phone's connection with the screen the person is actually waiting for, so on
// a weak signal the product list arrived last. The download now waits for the
// first products to arrive (or a cap), so the screen gets the connection first.
// Nothing here reads or writes data.
let ready = false;
const waiters = new Set();

export function markScreenReady() {
  if (ready) return;
  ready = true;
  for (const f of [...waiters]) f();
  waiters.clear();
}

export const screenIsReady = () => ready;

/** Resolves when the first products have arrived, or after maxMs, whichever is first. */
export function whenScreenReady(maxMs = 45000) {
  return new Promise((resolve) => {
    if (ready) { resolve(); return; }
    let t = null;
    const done = () => { clearTimeout(t); waiters.delete(done); resolve(); };
    t = setTimeout(done, maxMs);
    waiters.add(done);
  });
}

export function resetScreenReadyForTests() { ready = false; waiters.clear(); }
