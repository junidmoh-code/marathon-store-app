// A fake Realtime Database for the perf harness (scripts/diag/perf). The real
// app runs against it, unmodified. It keeps a made-up dataset in memory, answers
// the SDK calls the app makes (queries included), and MODELS THE NETWORK: every
// first answer of a listener and every get() waits RTT + bytes / throughput,
// and its bytes are added to window.__perfNet by path. Never talks to Firebase.
const store = { root: {} };
const listeners = new Set();   // { path, parts, cb, kind }
const split = (p) => String(p || "").split("/").filter(Boolean);
const norm = (p) => split(p).join("/");
const at = (path) => { let n = store.root; for (const k of split(path)) { if (n == null || typeof n !== "object") return null; n = n[k]; } return n ?? null; };
const isEmpty = (v) => v == null || (typeof v === "object" && Object.keys(v).length === 0);
const resolveSv = (v) => {
  if (v && typeof v === "object") {
    if (v[".sv"] === "timestamp") return Date.now();
    if (Array.isArray(v)) return v.map(resolveSv);
    const o = {}; for (const [k, x] of Object.entries(v)) { const r = resolveSv(x); if (!isEmpty(r) || r === 0 || r === false || r === "") o[k] = r; } return o;
  }
  return v;
};
function put(path, raw) {
  const v = resolveSv(raw);
  const ks = split(path);
  if (!ks.length) { store.root = v || {}; return; }
  const chain = [store.root]; let n = store.root;
  for (let i = 0; i < ks.length - 1; i++) {
    if (n[ks[i]] == null || typeof n[ks[i]] !== "object") n[ks[i]] = {}; else n[ks[i]] = { ...n[ks[i]] };
    n = n[ks[i]]; chain.push(n);
  }
  if (isEmpty(v) && v !== 0 && v !== false && v !== "") delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = v;
  // real RTDB deletes empty containers all the way up
  for (let i = chain.length - 1; i > 0; i--) if (Object.keys(chain[i]).length === 0) delete chain[i - 1][ks[i - 1]];
}

// ── the network model ─────────────────────────────────────────────────────
// Chrome's "Slow 4G" preset: 1.6 Mbit/s down, ~560 ms round trip.
export const NET = { rttMs: 560, bytesPerMs: (1.6 * 1000 * 1000) / 8 / 1000, on: true };
const perf = () => {
  if (typeof window === "undefined") return { bytes: {}, reads: [], total: 0 };
  if (!window.__perfNet) window.__perfNet = { bytes: {}, reads: [], total: 0, open: 0, opened: 0 };
  return window.__perfNet;
};
const sizeOf = (v) => (v == null ? 4 : JSON.stringify(v).length);
function account(key, v, kind) {
  const n = sizeOf(v); const p = perf();
  p.bytes[key] = (p.bytes[key] || 0) + n; p.total += n;
  p.reads.push({ key, bytes: n, kind, at: Math.round(performance.now()) });
  return n;
}
const wait = (bytes) => new Promise((res) => setTimeout(res, NET.on ? NET.rttMs + bytes / NET.bytesPerMs : 0));

// ── queries ───────────────────────────────────────────────────────────────
const P = (name) => (...a) => ({ q: name, a });
export const orderByChild = P("orderByChild"); export const orderByKey = P("orderByKey"); export const orderByValue = P("orderByValue");
export const equalTo = P("equalTo"); export const startAt = P("startAt"); export const startAfter = P("startAfter");
export const endAt = P("endAt"); export const endBefore = P("endBefore");
export const limitToLast = P("limitToLast"); export const limitToFirst = P("limitToFirst");
const cmp = (a, b) => {
  const ta = a == null ? 0 : typeof a === "boolean" ? 1 : typeof a === "number" ? 2 : typeof a === "string" ? 3 : 4;
  const tb = b == null ? 0 : typeof b === "boolean" ? 1 : typeof b === "number" ? 2 : typeof b === "string" ? 3 : 4;
  if (ta !== tb) return ta - tb;
  return a < b ? -1 : a > b ? 1 : 0;
};
function evaluate(r) {
  const v = at(r.path);
  const parts = r.parts;
  if (!parts || !parts.length || v == null || typeof v !== "object") return v;
  const find = (n) => parts.find((x) => x.q === n);
  const by = find("orderByChild"); const byKey = find("orderByKey"); const byVal = find("orderByValue");
  const keyOf = by ? (k, x) => { let n = x; for (const s of split(by.a[0])) n = n == null ? null : n[s]; return n ?? null; }
    : byVal ? (k, x) => x : (k) => k;
  void byKey;
  let rows = Object.entries(v).map(([k, x]) => ({ k, x, o: keyOf(k, x) }));
  rows.sort((a, b) => cmp(a.o, b.o) || cmp(a.k, b.k));
  const eq = find("equalTo"); const sa = find("startAt"); const saf = find("startAfter"); const ea = find("endAt"); const eb = find("endBefore");
  if (eq) rows = rows.filter((r2) => cmp(r2.o, eq.a[0]) === 0);
  if (sa) rows = rows.filter((r2) => cmp(r2.o, sa.a[0]) >= 0);
  if (saf) rows = rows.filter((r2) => cmp(r2.o, saf.a[0]) > 0);
  if (ea) rows = rows.filter((r2) => cmp(r2.o, ea.a[0]) <= 0);
  if (eb) rows = rows.filter((r2) => cmp(r2.o, eb.a[0]) < 0);
  const lf = find("limitToFirst"); const ll = find("limitToLast");
  if (lf) rows = rows.slice(0, lf.a[0]);
  if (ll) rows = rows.slice(Math.max(0, rows.length - ll.a[0]));
  if (!rows.length) return null;
  const out = {}; for (const r2 of rows) out[r2.k] = r2.x;
  return out;
}
const keyFor = (r) => (r.parts && r.parts.length ? `${r.path}?${r.parts.map((p) => `${p.q}=${p.a.join(",")}`).join("&")}` : r.path || "/");

// ── snapshots ─────────────────────────────────────────────────────────────
function snap(path, v) {
  const s = {
    key: split(path).pop() || null,
    ref: ref(null, path),
    val: () => v ?? null,
    exists: () => v != null,
    hasChild: (c) => at2(v, c) != null,
    hasChildren: () => v != null && typeof v === "object" && Object.keys(v).length > 0,
    child: (c) => snap(`${path}/${c}`, at2(v, c)),
    forEach: (fn) => { for (const [k, x] of Object.entries(v && typeof v === "object" ? v : {})) if (fn(snap(`${path}/${k}`, x)) === true) return true; return false; },
    toJSON: () => v ?? null,
  };
  Object.defineProperty(s, "size", { get: () => (v && typeof v === "object" ? Object.keys(v).length : 0) });
  return s;
}
const at2 = (v, c) => { let n = v; for (const k of split(c)) { if (n == null || typeof n !== "object") return null; n = n[k]; } return n ?? null; };

// ── the SDK surface ───────────────────────────────────────────────────────
export function seed(root) { store.root = root || {}; if (typeof window !== "undefined") window.__perfDump = (p) => at(p); }
export function _dump(path) { return at(path); }
export const getDatabase = () => ({ fake: true });
export const connectDatabaseEmulator = () => {};
export const enableLogging = () => {};
export function ref(_db, path) {
  const p = norm(path);
  return { path: p, key: split(p).pop() || null, get parent() { return ref(null, split(p).slice(0, -1).join("/")); }, toString: () => `fake://${p}` };
}
export const child = (r, p) => ref(null, `${r.path}/${p}`);
export const query = (r, ...parts) => ({ ...r, path: r.path, parts: [...(r.parts || []), ...parts] });

const special = (path) => (path === ".info/connected" ? true : path === ".info/serverTimeOffset" ? 0 : undefined);

export function onValue(r, cb, errOrOpts, maybeOpts) {
  const opts = typeof errOrOpts === "object" && errOrOpts ? errOrOpts : (maybeOpts || {});
  const sp = special(r.path);
  if (sp !== undefined) { const t = setTimeout(() => cb(snap(r.path, sp)), 0); return () => clearTimeout(t); }
  const entry = { r, cb, live: true, answered: false };
  const p = perf(); p.open += 1; p.opened += 1;
  listeners.add(entry);
  const v0 = evaluate(r);
  wait(account(keyFor(r), v0, "listen")).then(() => {
    if (!entry.live) return;
    entry.answered = true;
    cb(snap(r.path, evaluate(r)));
    if (opts.onlyOnce) { entry.live = false; listeners.delete(entry); p.open -= 1; }
  });
  return () => { if (!entry.live) return; entry.live = false; listeners.delete(entry); p.open -= 1; };
}
export function onChildAdded(r, cb) {
  const entry = { r, cb, live: true, answered: false, kind: "childAdded", seen: new Set() };
  const p = perf(); p.open += 1; p.opened += 1;
  listeners.add(entry);
  const v0 = evaluate(r);
  wait(account(keyFor(r), v0, "childAdded")).then(() => {
    if (!entry.live) return;
    entry.answered = true;
    for (const [k, x] of Object.entries(evaluate(r) || {})) { entry.seen.add(k); cb(snap(`${r.path}/${k}`, x)); }
  });
  return () => { if (!entry.live) return; entry.live = false; listeners.delete(entry); p.open -= 1; };
}
export const onChildChanged = () => () => {};
export const onChildRemoved = () => () => {};
export const off = () => {};
export function get(r) {
  const sp = special(r.path);
  if (sp !== undefined) return Promise.resolve(snap(r.path, sp));
  const v0 = evaluate(r);
  return wait(account(keyFor(r), v0, "get")).then(() => snap(r.path, evaluate(r)));
}
const overlaps = (a, b) => a === b || a === "" || b === "" || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
function notify(written) {
  for (const e of [...listeners]) {
    if (!e.live || !e.answered) continue;
    if (!written.some((w) => overlaps(e.r.path, w))) continue;
    const v = evaluate(e.r);
    if (e.kind === "childAdded") {
      for (const [k, x] of Object.entries(v || {})) if (!e.seen.has(k)) { e.seen.add(k); e.cb(snap(`${e.r.path}/${k}`, x)); }
    } else e.cb(snap(e.r.path, v));
  }
}
const WRITE = () => (NET.on ? NET.rttMs : 0);
function count(kind, n) { const p = perf(); p.writes = (p.writes || 0) + 1; p.reads.push({ key: kind, bytes: n, kind: "write", at: Math.round(performance.now()) }); }
export function update(r, patch) {
  count("update", sizeOf(patch));
  return new Promise((res) => setTimeout(() => {
    const base = r.path ? `${r.path}/` : ""; const written = [];
    for (const [k, v] of Object.entries(patch || {})) { put(base + k, v == null ? null : JSON.parse(JSON.stringify(v))); written.push(norm(base + k)); }
    notify(written); res();
  }, WRITE()));
}
export function set(r, v) {
  count("set", sizeOf(v));
  return new Promise((res) => setTimeout(() => { put(r.path, v == null ? null : JSON.parse(JSON.stringify(v))); notify([r.path]); res(); }, WRITE()));
}
export const remove = (r) => set(r, null);
// What a Cloud Function's own write looks like from the phone: no trip of the
// phone's, just the change arriving on whatever is listening.
export function _serverApply(patch) {
  const written = [];
  for (const [k, v] of Object.entries(patch || {})) { put(k, v == null ? null : JSON.parse(JSON.stringify(v))); written.push(norm(k)); }
  notify(written);
}
let n = 0;
export function push(r, value) {
  const k = `-P${Date.now().toString(36)}${(n++).toString(36).padStart(4, "0")}`;
  const out = ref(null, `${r.path}/${k}`);
  // Resolves with a plain copy, not `out` itself: a thenable that resolves to itself never settles.
  if (value !== undefined) { const p = set(out, value); const plain = { ...out }; out.then = (a, b) => p.then(() => plain).then(a, b); }
  return out;
}
export function runTransaction(r, fn) {
  count("txn", 0);
  return new Promise((res) => setTimeout(() => {
    const cur = at(r.path); const next = fn(cur == null ? null : JSON.parse(JSON.stringify(cur)));
    if (next !== undefined) { put(r.path, next); notify([r.path]); }
    res({ committed: next !== undefined, snapshot: snap(r.path, at(r.path)) });
  }, WRITE()));
}
export const serverTimestamp = () => ({ ".sv": "timestamp" });
export const increment = (x) => x;
export const goOffline = () => {}; export const goOnline = () => {};
export const onDisconnect = () => ({ set: async () => {}, remove: async () => {}, cancel: async () => {}, update: async () => {} });
