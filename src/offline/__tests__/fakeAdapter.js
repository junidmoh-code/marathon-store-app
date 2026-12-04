// A fake RTDB, faithful in the ways that have actually bitten this codebase.
//
// NOT a stub that returns what the test wants. It holds a tree and answers
// queries from it, so a test can write to the tree and then assert what a leg
// reads back — which is the only way a "the feed carries a price change" test
// can be about the feed rather than about the fixture.
//
// THE FIDELITY THAT MATTERS:
//   - an absent node answers null, and so does an EMPTY one. RTDB cannot store
//     an empty object or an empty array; writing one removes the key. A fake
//     that answered {} would hide every bug about telling those apart.
//   - keys are compared in RTDB KEY ORDER: 32-bit integer-looking keys first
//     and numerically ("9" < "10" < "001x"), then strings by code unit. It used
//     to be plain string order, which cannot represent /customers ("1".."9709")
//     or /orders ("001".."650") — the two legs the fleet failed on.
//   - `readPath` on a missing child answers null, which is how a delete
//     reaches the mirror.
//   - and every method RECORDS ITS OPTIONS. A fake that took only `(path)`
//     let production drop `{ big: true }` — reverting every large setup read
//     from the 30-second budget to the 8-second one, i.e. guaranteed timeouts
//     on a 35.8 MB node — with nothing to see. A fake that ignores an argument
//     lies about the code that ignores the same argument.

// Written here independently of src/offline/rtdbOrder.js, so a disagreement
// between the two is a failing test rather than a shared mistake.
const INT_KEY = /^-?(0*)\d{1,10}$/;
const intOf = (k) => (INT_KEY.test(k) && Math.abs(Number(k)) <= 2147483647 ? Number(k) : null);
export function rtdbKeyCompare(a, b) {
  if (a === b) return 0;
  const ai = intOf(a); const bi = intOf(b);
  if (ai !== null && bi !== null) return ai - bi || a.length - b.length;
  if (ai !== null) return -1;
  if (bi !== null) return 1;
  return a < b ? -1 : 1;
}

// `ordersBoundTo` — stand in for a SHOP-BOUND account under the live /orders
// rule: every read of /orders is refused except `orderByChild("destShop")`
// bounded to that one shop (measured against the live rules, 3 Dec 2026 —
// see rtdbAdapter.scopedKeyPageConstraints). null is an account that may
// read the whole node, which is every test written before that date.
export function createFakeRtdb(initial = {}, { ordersBoundTo = null } = {}) {
  const tree = structuredClone(initial);
  const rules = { ordersBoundTo };
  const denied = (path) => Object.assign(
    new Error(`permission_denied at /${path}: Client doesn't have permission to access the desired data.`),
    { code: "PERMISSION_DENIED" },
  );
  const refuseUnscoped = (path) => {
    if (rules.ordersBoundTo === null) return;
    if (String(path).split("/").filter(Boolean)[0] === "orders") throw denied(path);
  };
  const refuseOtherScope = (path, field, value) => {
    // The same normalisation `at()` applies to the lookup, so "orders" and
    // "/orders" are the same path for the rule and for the read.
    if (rules.ordersBoundTo === null || String(path).split("/").filter(Boolean).join("/") !== "orders") return;
    if (field !== "destShop" || value !== rules.ordersBoundTo) throw denied(path);
  };

  const at = (path) => {
    let node = tree;
    for (const seg of String(path).split("/").filter(Boolean)) {
      if (node === null || typeof node !== "object") return undefined;
      node = node[seg];
    }
    return node;
  };

  // RTDB removes a key whose value becomes an empty object or array; a read of
  // one therefore answers null, never {}.
  const normalise = (v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === "object" && Object.keys(v).length === 0) return null;
    return structuredClone(v);
  };

  // The same, all the way down: RTDB drops an empty array or object wherever
  // it sits, so a row written with `lines: []` is read back without `lines`.
  const deepNormalise = (v) => {
    if (v === undefined || v === null) return null;
    if (typeof v !== "object") return v;
    // An array is stored by NUMERIC CHILD KEY, and read back with those keys:
    // [a, null, b] is {0: a, 2: b} and returns b at index 2, not 1 (the SDK
    // rebuilds the array from the keys). Only an empty result is dropped.
    const out = Array.isArray(v) ? [] : {};
    for (const [k, child] of Object.entries(v)) {
      const n = deepNormalise(child);
      if (n === null) continue;
      out[k] = n;
    }
    return Object.keys(out).length === 0 ? null : out;
  };

  const calls = {
    readPath: [], readPathOpts: [], readKeyPage: [], readChildPage: [],
    readScopedKeyPage: [], readScopedRow: [],
    subscribeNewChanges: [], writePath: [], shallowKeys: [],
  };
  const signalListeners = new Set();

  const adapter = {
    async readPath(path, opts = {}) {
      calls.readPath.push(path);
      calls.readPathOpts.push({ path, ...opts });
      refuseUnscoped(path);
      return normalise(at(path));
    },
    async readKeyPage(path, { after = null, limit = 500, big = false } = {}) {
      calls.readKeyPage.push({ path, after, limit, big });
      refuseUnscoped(path);
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      const keys = Object.keys(node).sort(rtdbKeyCompare)
        .filter((k) => after === null || after === undefined || rtdbKeyCompare(k, String(after)) > 0)
        .slice(0, limit);
      if (!keys.length) return null;
      return Object.fromEntries(keys.map((k) => [k, structuredClone(node[k])]));
    },
    async readChildPage(path, field, { from = null, fromKey = null, limit = 500, big = false } = {}) {
      calls.readChildPage.push({ path, field, from, fromKey, limit, big });
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      // RTDB orders by (value, key) and compares strings by UTF-16 code unit —
      // NOT by localeCompare, which is locale-dependent and would order a
      // different ts format differently from the real thing.
      const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
      const rows = Object.entries(node)
        .filter(([, v]) => v && typeof v === "object")
        .sort((a, b) => cmp(String(a[1][field]), String(b[1][field])) || rtdbKeyCompare(a[0], b[0]))
        // The two-argument startAt(value, key): inclusive of that exact pair.
        .filter(([k, v]) => {
          if (from === null) return true;
          const t = String(v[field]);
          if (t !== String(from)) return t > String(from);
          return fromKey === null || rtdbKeyCompare(k, String(fromKey)) >= 0;
        })
        .slice(0, limit);
      if (!rows.length) return null;
      return Object.fromEntries(rows.map(([k, v]) => [k, structuredClone(v)]));
    },
    async readKeyRange(path, { from = null, to = null, limit = 500 } = {}) {
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      const keys = Object.keys(node).sort(rtdbKeyCompare)
        .filter((k) => (from === null || rtdbKeyCompare(k, from) >= 0) && (to === null || rtdbKeyCompare(k, to) <= 0))
        .slice(0, limit);
      if (!keys.length) return null;
      return Object.fromEntries(keys.map((k) => [k, structuredClone(node[k])]));
    },
    // orderByChild(field) startAt(value, after) endAt(value) limitToFirst: the
    // children whose field IS value, in key order, exclusive of `after`. A Map
    // in query order, like the real adapter's.
    async readScopedKeyPage(path, field, value, { after = null, limit = 500, big = false } = {}) {
      calls.readScopedKeyPage.push({ path, field, value, after, limit, big });
      refuseOtherScope(path, field, value);
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      // AS THE REAL ADAPTER DOES IT (rtdbAdapter.readScopedKeyPage): the wire
      // query is INCLUSIVE of the cursor and asks for one extra row; the
      // cursor's own row is dropped here — if it is still there. A cursor row
      // deleted or moved to another shop since the last page is simply not in
      // the answer, and the page is the `limit` rows after where it was.
      const hasCursor = after !== null && after !== undefined;
      const wire = Object.keys(node).sort(rtdbKeyCompare)
        .filter((k) => node[k] && typeof node[k] === "object" && node[k][field] === value)
        .filter((k) => !hasCursor || rtdbKeyCompare(k, String(after)) >= 0)
        .slice(0, hasCursor ? limit + 1 : limit);
      const page = new Map();
      for (const k of wire) {
        if (hasCursor && k === String(after)) continue;
        if (page.size >= limit) break;
        // A row as RTDB would hand it back: no empty-array / empty-object
        // children, which it cannot store.
        const row = deepNormalise(node[k]);
        if (row !== null) page.set(k, row);
      }
      return page.size ? page : null;
    },
    // One row through the same query: null when it is absent OR another value's.
    async readScopedRow(path, field, value, key) {
      calls.readScopedRow.push({ path, field, value, key });
      refuseOtherScope(path, field, value);
      const row = at(`${path}/${key}`);
      if (!row || typeof row !== "object" || row[field] !== value) return null;
      return deepNormalise(row);
    },
    async firstKey(path) {
      refuseUnscoped(path);
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      const keys = Object.keys(node).sort(rtdbKeyCompare);
      return keys.length ? keys[0] : null;
    },
    async lastKey(path) {
      const node = at(path);
      if (!node || typeof node !== "object") return null;
      const keys = Object.keys(node).sort(rtdbKeyCompare);
      return keys.length ? keys[keys.length - 1] : null;
    },
    // A live line, as the SDK reports once connected (connection.js).
    subscribeConnected(cb) { try { cb(true); } catch { /* ignore */ } return () => {}; },

    // The live change SIGNAL, and the device's own health WRITE. Both are part
    // of the adapter contract, and a fake that simply lacked them made the
    // engine throw an unhandled TypeError the moment a test drove the real
    // startOfflineMirror — which is how a fake stops standing in for the thing
    // it is standing in for.
    subscribeNewChanges(path, after, onSignal) {
      calls.subscribeNewChanges.push({ path, after });
      signalListeners.add(onSignal);
      return () => signalListeners.delete(onSignal);
    },
    async writePath(path, value) {
      calls.writePath.push({ path, value });
      write(path, value);
      return true;
    },
    // The REST `?shallow=true` read: a node's child KEYS and nothing else. A
    // leaf or an absent node has none.
    async shallowKeys(path) {
      calls.shallowKeys.push(path);
      refuseUnscoped(path);
      const node = at(path);
      if (!node || typeof node !== "object") return [];
      return Object.keys(node).filter((k) => node[k] !== null && node[k] !== undefined
        && !(typeof node[k] === "object" && Object.keys(node[k]).length === 0));
    },
  };

  // Test-side writers.
  const write = (path, value) => {
    const segs = String(path).split("/").filter(Boolean);
    const last = segs.pop();
    let node = tree;
    for (const s of segs) {
      if (node[s] === undefined || node[s] === null || typeof node[s] !== "object") node[s] = {};
      node = node[s];
    }
    if (value === null || value === undefined) delete node[last];
    else node[last] = structuredClone(value);
  };

  // Fire the live change signal, as one device's write reaches another's tab.
  const signal = (key) => { for (const l of signalListeners) l(key); };

  return { adapter, tree, write, read: (p) => normalise(at(p)), calls, signal, rules };
}

// A push key for a given millisecond, so a test can place a change record at a
// chosen time. Same alphabet as the server and the client.
const PUSH_CHARS = "-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz";
export function pushKeyForMs(ms, suffix = "AAAAAAAAAAAA") {
  let n = Math.max(0, Math.floor(ms));
  let out = "";
  for (let i = 0; i < 8; i += 1) { out = PUSH_CHARS[n % 64] + out; n = Math.floor(n / 64); }
  return out + suffix;
}
