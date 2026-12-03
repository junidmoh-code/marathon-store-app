// ── A fake RTDB faithful where the poller depends on it ─────────────────────
//   • nulls, empty objects and EMPTY ARRAYS are dropped, and a parent left
//     empty goes with them — what the real server does, and what a test must
//     see or it believes in nodes that do not exist;
//   • a transaction runs its update function on a COLD-CACHE null first (the
//     Admin SDK does, in a fresh process — every tick is one), then on the
//     server value; returning undefined aborts;
//   • orderByChild(...).equalTo(...) answers from the children, like an index;
//   • { ".sv": { increment: n } } resolves against the stored number.
//   • `reads` counts what the server is asked for through the ordinary handle: exact gets (with their paths),
//     queries, and transactions that had to download their node first (`coldTxn`).
//   • listenHandle() is a SECOND handle on the same data with listeners (liveQueries.mjs), modelled on the
//     Admin SDK: a listened query keeps a copy; a transaction on a child of that copy runs on the COPY first —
//     declining there ends it with no server check (a local decline), a write is compared with the server and
//     run again on the server's value when the copy was behind. With { lag: true } the copy only moves when
//     the test calls deliver(), so a test can hold the copy behind the server.
// Every write is logged in `writes` as [op, path, value].
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const parts = (path) => String(path).split("/").filter(Boolean);

function normalize(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const out = v.map(normalize);
    if (out.every((x) => x === null)) return null;
    // Holes stay holes (RTDB keys them by index); trailing nulls go.
    while (out.length && out[out.length - 1] === null) out.pop();
    return out;
  }
  if (typeof v === "object") {
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      const n = normalize(x);
      if (n !== null) out[k] = n;
    }
    return Object.keys(out).length ? out : null;
  }
  return v;
}

export function fakeDb(initial = {}, { failWritesUnder = null, missingIndexes = [] } = {}) {
  let root = normalize(clone(initial)) || {};
  const writes = [];
  let keySeq = 0;

  const at = (path) => {
    let n = root;
    for (const p of parts(path)) {
      if (n === null || typeof n !== "object") return null;
      n = n[p];
      if (n === undefined) return null;
    }
    return n === undefined ? null : clone(n);
  };
  const resolveSv = (path, v) => {
    if (v && typeof v === "object" && v[".sv"]?.increment !== undefined) {
      return (Number(at(path)) || 0) + v[".sv"].increment;
    }
    return v;
  };
  const setAt = (path, value) => {
    if (failWritesUnder && String(path).startsWith(failWritesUnder)) throw new Error(`PERMISSION_DENIED: ${path}`);
    const ps = parts(path);
    const v = normalize(clone(resolveSv(path, value)));
    if (!ps.length) { root = v || {}; return; }
    // Materialise the path as plain objects (an array parent becomes an
    // object keyed by index, which is how the server stores it anyway).
    const stack = [root];
    let n = root;
    for (const p of ps.slice(0, -1)) {
      if (n[p] === null || typeof n[p] !== "object") n[p] = {};
      n = n[p];
      stack.push(n);
    }
    if (v === null) delete n[ps.at(-1)];
    else n[ps.at(-1)] = v;
    root = normalize(root) || {};
  };

  const snap = (v, key) => ({
    val: () => v, exists: () => v !== null, key,
    child: (k) => snap(v && typeof v === "object" && v[k] !== undefined ? v[k] : null, k),
  });
  const reads = { exact: 0, log: [], queries: 0, coldTxn: 0 };
  const handles = [];
  const wrote = () => { for (const h of handles) if (!h.lag) h.deliver(); };

  const ref = (path = "") => ({
    key: parts(path).at(-1) ?? null,
    get: async () => { reads.exact++; reads.log.push(path); return snap(at(path), parts(path).at(-1)); },
    once: async () => snap(at(path), parts(path).at(-1)), // the functions-side modules read with once("value")
    set: async (value) => { writes.push(["set", path, clone(value)]); setAt(path, value); wrote(); },
    update: async (obj) => {
      writes.push(["update", path, clone(obj)]);
      // Multi-path: all or nothing, like the server.
      const before = clone(root);
      try {
        for (const [k, v] of Object.entries(obj)) setAt(`${path}/${k}`, v);
      } catch (e) { root = before; throw e; }
      wrote();
    },
    remove: async () => { writes.push(["remove", path, null]); setAt(path, null); wrote(); },
    push: () => {
      const key = `-K${String(++keySeq).padStart(6, "0")}`;
      return { key, ...ref(`${path}/${key}`) };
    },
    transaction: async (fn) => {
      reads.coldTxn++;
      const cold = fn(null);
      const current = at(path);
      // The real SDK with no cached value: an update function that answers the
      // cold null pass with undefined ABORTS there — the server is never asked
      // (architect review, #777: closeHubOrders did this and never closed).
      if (cold === undefined) return { committed: false, snapshot: snap(current) };
      const next = current === null ? cold : fn(clone(current));
      if (next === undefined) return { committed: false, snapshot: snap(current) };
      writes.push(["txn", path, clone(next)]);
      setAt(path, next);
      wrote();
      return { committed: true, snapshot: snap(at(path)) };
    },
    orderByChild: (child) => ({
      equalTo: (value) => ({
        get: async () => {
          if (missingIndexes.includes(child)) throw new Error(`Index not defined, add ".indexOn": "${child}", for path "/${path}", to the rules`);
          reads.queries++;
          return snap(matching(path, child, value));
        },
        // The index probe (liveQueries.mjs): same index rule, never any data it would match.
        limitToFirst: () => ({ get: async () => {
          if (missingIndexes.includes(child)) throw new Error(`Index not defined, add ".indexOn": "${child}", for path "/${path}", to the rules`);
          return snap(matching(path, child, value));
        } }),
      }),
    }),
  });
  const matching = (path, child, value) => {
    const node = at(path) || {};
    const out = {};
    for (const [k, v] of Object.entries(node)) if (v && v[child] === value) out[k] = v;
    return Object.keys(out).length ? out : null;
  };

  // ── The second handle: listeners and the copies they keep ──────────────────
  function listenHandle({ lag = false, mute = false } = {}) {
    const listeners = []; // { path, child, value, cb, onErr, copy }
    const stats = { listens: 0, wholeNodeListens: 0, localDeclines: 0, verifiedWrites: 0, reruns: 0 };
    let connCbs = [];
    const h = {
      lag,
      deliver() { for (const l of [...listeners]) { l.copy = matching(l.path, l.child, l.value); l.cb(snap(clone(l.copy))); } },
    };
    handles.push(h);
    const copyOf = (path) => {
      const ps = parts(path);
      for (const l of listeners) {
        const base = parts(l.path);
        if (ps.length !== base.length + 1 || base.some((b, i) => b !== ps[i])) continue;
        if (l.copy && l.copy[ps.at(-1)] !== undefined) return { l, key: ps.at(-1) };
      }
      return null;
    };
    const href = (path = "") => {
      const plain = ref(path);
      if (path === ".info/connected") {
        return { on: (_e, cb) => { connCbs.push(cb); return cb; }, off: (_e, cb) => { connCbs = connCbs.filter((c) => c !== cb); } };
      }
      return {
        ...plain,
        transaction: async (fn) => {
          const hit = copyOf(path);
          if (!hit) return plain.transaction(fn); // nothing held: the SDK downloads the node first
          const cached = clone(hit.l.copy[hit.key]);
          let next = fn(clone(cached));
          if (next === undefined) { stats.localDeclines++; return { committed: false, snapshot: snap(cached) }; } // NO server check
          let server = at(path);
          if (JSON.stringify(server) !== JSON.stringify(cached)) {
            // The server refuses a write built on a copy that is behind; the SDK runs the update on its value.
            stats.reruns++;
            if (server === null) delete hit.l.copy[hit.key]; else hit.l.copy[hit.key] = clone(server);
            next = fn(server === null ? null : clone(server));
            if (next === undefined) return { committed: false, snapshot: snap(server) };
          }
          stats.verifiedWrites++;
          writes.push(["txn", path, clone(next)]);
          setAt(path, next);
          wrote();
          if (lag) { const now = at(path); if (now === null) delete hit.l.copy[hit.key]; else hit.l.copy[hit.key] = clone(now); } // its own write is always in its copy
          return { committed: true, snapshot: snap(at(path)) };
        },
        orderByChild: (child) => ({
          equalTo: (value) => ({
            ...plain.orderByChild(child).equalTo(value),
            on: (_event, cb, onErr) => {
              stats.listens++;
              // The real server does NOT refuse a listener on an un-indexed query: it sends the whole node.
              if (missingIndexes.includes(child)) stats.wholeNodeListens++;
              if (mute) return cb; // a listener that never answers
              const l = { path, child, value, cb, onErr, copy: matching(path, child, value) };
              listeners.push(l);
              Promise.resolve().then(() => { if (listeners.includes(l)) cb(snap(clone(l.copy))); });
              return cb;
            },
            off: (_event, cb) => { const i = listeners.findIndex((l) => l.cb === cb); if (i >= 0) listeners.splice(i, 1); },
          }),
        }),
      };
    };
    return {
      db: { ref: href },
      stats,
      deliver: h.deliver,
      get listening() { return listeners.length; },
      setConnected: (v) => { for (const cb of [...connCbs]) cb(snap(v)); },
      cancel: (why = "permission_denied") => { for (const l of [...listeners]) { listeners.splice(listeners.indexOf(l), 1); l.onErr?.(new Error(why)); } },
    };
  }

  return {
    db: { ref },
    writes,
    reads,
    listenHandle,
    read: (path) => at(path),
    get root() { return root; },
  };
}

export const increment = (n) => ({ ".sv": { increment: n } });
