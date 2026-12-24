// [S127-DUPLICATES] Test double for the `rtdb` interface that behaves like real RTDB on the points that bite:
// null / undefined / empty array / empty object children DO NOT EXIST. Not shipped logic — used by the tests only.
export function rtdbNormalise(v) {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const o = {};
    v.forEach((x, i) => { const n = rtdbNormalise(x); if (n !== null) o[i] = n; });
    return Object.keys(o).length ? o : null;
  }
  if (typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) { const n = rtdbNormalise(x); if (n !== null) o[k] = n; }
    return Object.keys(o).length ? o : null;
  }
  return v;
}

export function fakeRtdb(initial = {}) {
  let root = rtdbNormalise(initial) || {};
  const walk = (path) => path.split("/").filter(Boolean).reduce((n, k) => (n && typeof n === "object" ? n[k] : undefined), root);
  const calls = { get: [], set: [], feedPage: 0 };
  return {
    calls,
    get root() { return root; },
    async get(p) { calls.get.push(p); const v = walk(p); return v === undefined ? null : JSON.parse(JSON.stringify(v)); },
    async shallowKeys(p) { const v = walk(p); return v && typeof v === "object" ? Object.keys(v) : []; },
    async feedHead() { const k = Object.keys(root.mirror_changes || {}).sort(); return k.length ? k[k.length - 1] : null; },
    async feedPage(after, limit) {
      calls.feedPage++;
      const all = Object.entries(root.mirror_changes || {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
      return all.filter(([k]) => !after || k > after).slice(0, limit);
    },
    async set(p, value) {
      calls.set.push(p);
      const parts = p.split("/").filter(Boolean);
      let n = root;
      for (const k of parts.slice(0, -1)) n = n[k] ||= {};
      const nv = rtdbNormalise(JSON.parse(JSON.stringify(value, (k, x) => (x && x.__serverTimestamp ? 1 : x))));
      if (nv === null) delete n[parts.at(-1)]; else n[parts.at(-1)] = nv;
    },
  };
}
