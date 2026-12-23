// A fake Realtime Database for the layout-shift harness: the snapshot's nodes,
// listeners, and writes that land after a delay and echo to every listener —
// the way the real database behaves under the screen. Never talks to Firebase.
import { buildSeed } from "./seed.js";
const store = { root: buildSeed() };
// window.__reads: every path read, and whether made-up data was there. window.__writes: every write (all stay in memory).
const W = typeof window === "undefined" ? {} : window; W.__reads = {}; W.__writes = []; W.__qa = { set: (p, v) => { put(p, v); notify([p]); }, get: (p) => at(p) };
const seen = (r) => { W.__reads[r.path] = at(r.path) != null; };
const listeners = new Map();   // path → Set(cb)
const split = (p) => String(p || "").split("/").filter(Boolean);
const at = (path) => { let n = store.root; for (const k of split(path)) { if (n == null || typeof n !== "object") return null; n = n[k]; } return n ?? null; };
const put = (path, v) => {
  const ks = split(path); let n = store.root;
  for (let i = 0; i < ks.length - 1; i++) { if (n[ks[i]] == null || typeof n[ks[i]] !== "object") n[ks[i]] = {}; n[ks[i]] = Array.isArray(n[ks[i]]) ? { ...n[ks[i]] } : { ...n[ks[i]] }; n = n[ks[i]]; }
  if (v === null) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = v;
};
const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
const snap = (path, v) => ({ val: () => clone(v), exists: () => v != null, key: split(path).pop() || null, forEach: (fn) => { for (const [k, x] of Object.entries(v || {})) fn({ key: k, val: () => clone(x) }); } });
const notify = (written) => {
  for (const [p, cbs] of listeners) {
    if (!written.some((w) => w === p || w.startsWith(`${p}/`) || p.startsWith(`${w}/`) || p === "")) continue;
    // copy-on-write above keeps unchanged subtrees identical, as the SDK does
    for (const cb of cbs) cb(snap(p, at(p)));
  }
};
export const LATENCY = { ms: 250 };
export function seed(root) { store.root = root; }
export const getDatabase = () => ({ fake: true, app: { options: { databaseURL: "https://qa.invalid" } } });
// The one REST read the app makes (?shallow=true key lists) is answered from the fake tree too.
if (typeof window !== "undefined") { const real = window.fetch.bind(window); window.fetch = async (u, o) => { const s = String(u?.url || u); if (!s.startsWith("https://qa.invalid/")) return real(u, o); const v = at(decodeURIComponent(new URL(s).pathname.replace(/\.json$/, ""))); return new Response(JSON.stringify(v && typeof v === "object" ? Object.fromEntries(Object.keys(v).map((k) => [k, true])) : v)); }; }
export const ref = (_db, path) => ({ path: path ?? "", key: split(path).pop() || null, toString: () => path });
export const connectDatabaseEmulator = () => {};
export const child = (r, p) => ref(null, `${r.path}/${p}`);
const q = (name) => (...a) => ({ q: name, a });
export const query = (r, ...parts) => ({ ...r, parts });
export const orderByChild = q("orderByChild"); export const orderByKey = q("orderByKey"); export const equalTo = q("equalTo");
export const startAt = q("startAt"); export const endAt = q("endAt"); export const endBefore = q("endBefore"); export const startAfter = q("startAfter"); export const orderByValue = q("orderByValue");
export const limitToLast = q("limitToLast"); export const limitToFirst = q("limitToFirst");
const cmp = (a, b) => (a === b ? 0 : a == null ? -1 : b == null ? 1 : typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : 1);
const filtered = (r) => {
  const v = at(r.path); if (!r.parts || !v || typeof v !== "object") return v;
  const part = (n) => r.parts.find((x) => x.q === n); const by = part("orderByChild");
  const keyOf = ([k, x]) => (by ? by.a[0].split("/").reduce((o, p) => o?.[p], x) ?? null : part("orderByValue") ? x : k);
  let e = Object.entries(v).sort((a, b) => cmp(keyOf(a), keyOf(b)) || cmp(a[0], b[0]));
  const lim = (n, f) => { const p = part(n); if (p) e = e.filter((x) => f(cmp(keyOf(x), p.a[0]))); };
  lim("equalTo", (c) => c === 0); lim("startAt", (c) => c >= 0); lim("startAfter", (c) => c > 0); lim("endAt", (c) => c <= 0); lim("endBefore", (c) => c < 0);
  if (part("limitToLast")) e = e.slice(-part("limitToLast").a[0]); if (part("limitToFirst")) e = e.slice(0, part("limitToFirst").a[0]);
  return Object.fromEntries(e);
};
export function onValue(r, cb, err, opts) {
  seen(r); if (r.path === ".info/connected") { setTimeout(() => cb(snap(r.path, true)), 0); return () => {}; } if (r.path === ".info/serverTimeOffset") { setTimeout(() => cb(snap(r.path, 0)), 0); return () => {}; }
  if ((opts || (typeof err === "object" && err))?.onlyOnce) { setTimeout(() => cb(snap(r.path, filtered(r))), 30); return () => {}; }
  const s = listeners.get(r.path) || new Set(); listeners.set(r.path, s);
  const fn = r.parts ? (x) => cb(snap(r.path, filtered(r))) : cb;
  s.add(fn);
  setTimeout(() => fn(snap(r.path, filtered(r))), 30);
  return () => s.delete(fn);
}
export const onChildAdded = () => () => {}; export const onChildChanged = onChildAdded; export const onChildRemoved = onChildAdded; export const off = () => {};
export const get = (r) => (seen(r), 0) || new Promise((res) => setTimeout(() => res(snap(r.path, filtered(r))), 40));
export const update = (r, patch) => { W.__writes.push({ path: r.path, patch: clone(patch) }); return updateLater(r, patch); };
const updateLater = (r, patch) => new Promise((res) => setTimeout(() => {
  const base = r.path ? `${r.path}/` : "";
  const written = [];
  for (const [k, v] of Object.entries(patch || {})) { put(base + k, clone(v)); written.push(base + k); }
  notify(written); res();
}, LATENCY.ms));
export const set = (r, v) => update(ref(null, split(r.path).slice(0, -1).join("/")), { [split(r.path).pop()]: v });
export const remove = (r) => set(r, null);
let n = 0;
export const push = (r) => ({ ...ref(null, `${r.path}/-H${Date.now().toString(36)}${(n++).toString(36)}`) });
export const runTransaction = (r, fn) => new Promise((res) => setTimeout(() => {
  W.__writes.push({ path: r.path, tx: true });
  const cur = clone(at(r.path)); const next = fn(cur);
  if (next !== undefined) { put(r.path, clone(next)); notify([r.path]); }
  res({ committed: next !== undefined, snapshot: snap(r.path, next === undefined ? cur : next) });
}, LATENCY.ms));
export const serverTimestamp = () => Date.now();
export const increment = (x) => x;
export const goOffline = () => {}; export const goOnline = () => {};
export const onDisconnect = () => ({ set: async () => {}, remove: async () => {}, cancel: async () => {} });
