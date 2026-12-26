// A small stand-in for the database, for the unit tests and the made-up-data build. Like the real one, a transaction's
// first call sees null when `nullFirst` is on.
export function memDb(root = {}, { nullFirst = false, changed = () => {} } = {}) {
  const parts = (p) => p.split("/").filter(Boolean), copy = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  const get = (p) => { let n = root; for (const k of parts(p)) n = n?.[k]; return copy(n); };
  const drop = (v) => { if (v && typeof v === "object") { for (const k of Object.keys(v)) if (v[k] === null || v[k] === undefined) delete v[k]; else drop(v[k]); } return v; };
  const put = (p, v) => { const ks = parts(p), last = ks.pop(); let n = root; for (const k of ks) n = n[k] ??= {}; if (v === null || v === undefined) delete n[last]; else n[last] = drop(copy(v)); touched.push(p); changed(root); };
  const touched = [];
  const snap = (v) => ({ val: () => v, exists: () => v !== null });
  return {
    root, touched,
    ref: (p) => ({
      once: async () => snap(get(p)),
      set: async (v) => put(p, v),
      remove: async () => put(p, null),
      transaction: async (fn) => {
        const stored = get(p);
        if (nullFirst && stored !== null && fn(null) === undefined) return { committed: false, snapshot: snap(null) };
        const next = fn(copy(stored));
        if (next === undefined) return { committed: false, snapshot: snap(stored) };
        put(p, next); return { committed: true, snapshot: snap(get(p)) };
      },
    }),
  };
}
