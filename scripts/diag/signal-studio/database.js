// A fake Realtime Database for the layout-shift harness: the snapshot's nodes,
// listeners, and writes that land after a delay and echo to every listener —
// the way the real database behaves under the screen. Never talks to Firebase.
import { buildSeed } from "./seed.js";
const store = { root: buildSeed() };
// qa.long: several hundred rows in every list, copied from the seeded ones.
const grow = (root) => {
  const many = (obj, total, rekey) => { const e = Object.entries(obj || {}); if (!e.length) return; const have = e.length; for (let i = 0; i < total - have; i++) { const [k, v] = e[i % have]; const key = `${k}x${String(i).padStart(4, "0")}`; obj[key] = rekey(JSON.parse(JSON.stringify(v)), key, i); } };
  const id = (v, key) => (v && typeof v === "object" && "id" in v ? { ...v, id: key } : v);
  const ids = Object.keys(root.products || {}); const had = ids.length;
  many(root.products, 600, (v, key, i) => ({ ...v, id: key, name: `${v.name} #${i}`, sku: `9${i}`, barcode: `9${String(i).padStart(7, "0")}` }));
  for (const loc of Object.values(root.stock || {})) { const own = Object.keys(loc); Object.keys(root.products).slice(had).forEach((k, i) => { const from = ids[i % had]; if (own.includes(from)) loc[k] = JSON.parse(JSON.stringify(loc[from])); }); }
  for (const node of ["orders", "refill_requests", "insights_log", "stock_movements", "customers", "transfers"]) many(root[node], 700, id);
};
const win = typeof window === "undefined" ? {} : window;
// window.__log: everything the app did to the fakes, in order (press.mjs compares it between two builds).
// window.__pending: fake work still in flight.
const LOG = (win.__log = win.__log || []); win.__pending = win.__pending || 0;
const log = (e) => LOG.push(e);
const flag = (k) => { try { return win.localStorage.getItem(k); } catch { return null; } };
let online = !flag("qa.offline"); const waiting = [];
if (flag("qa.long")) grow(store.root);
// window.__reads: every path read, and whether made-up data was there. window.__writes: every write (all stay in memory).
const W = typeof window === "undefined" ? {} : window; W.__reads = {}; W.__writes = []; W.__qa = { set: (p, v) => { put(p, v); notify([p]); }, get: (p) => at(p), online: (v) => setOnline(v) };
const seen = (r) => { W.__reads[r.path] = at(r.path) != null; };
const spec = (r) => (r.parts ? " " + r.parts.map((p) => `${p.q}(${p.a.join(",")})`).join(" ") : "");
const listeners = new Map();   // path → Set(cb)
const split = (p) => String(p || "").split("/").filter(Boolean);
const at = (path) => { let n = store.root; for (const k of split(path)) { if (n == null || typeof n !== "object") return null; n = n[k]; } return n ?? null; };
const put = (path, v) => {
  const ks = split(path); let n = store.root;
  for (let i = 0; i < ks.length - 1; i++) { if (n[ks[i]] == null || typeof n[ks[i]] !== "object") n[ks[i]] = {}; n[ks[i]] = Array.isArray(n[ks[i]]) ? { ...n[ks[i]] } : { ...n[ks[i]] }; n = n[ks[i]]; }
  if (v === null) delete n[ks[ks.length - 1]]; else n[ks[ks.length - 1]] = v;
};
const clone = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));
// increment() is a marker until it reaches the tree, as in the SDK.
const resolve = (v, cur) => (v && typeof v === "object" && v[".sv"]?.increment != null ? (typeof cur === "number" ? cur : 0) + v[".sv"].increment : v);
const snap = (path, v) => ({ val: () => clone(v), exists: () => v != null, key: split(path).pop() || null, forEach: (fn) => { for (const [k, x] of Object.entries(v || {})) fn({ key: k, val: () => clone(x) }); } });
const notify = (written) => {
  for (const [p, cbs] of listeners) {
    if (!written.some((w) => w === p || w.startsWith(`${p}/`) || p.startsWith(`${w}/`) || p === "")) continue;
    // copy-on-write above keeps unchanged subtrees identical, as the SDK does
    for (const cb of cbs) cb(snap(p, at(p)));
  }
};
export const LATENCY = { ms: 250 };
const later = (fn, ms) => { win.__pending++; setTimeout(() => { try { fn(); } finally { win.__pending--; } }, ms); };
const setOnline = (v) => {
  online = !!v; const cbs = listeners.get(".info/connected");
  for (const cb of cbs || []) cb(snap(".info/connected", online));
  if (online) for (const fn of waiting.splice(0)) fn();
};
export function seed(root) { store.root = root; }
export const getDatabase = () => ({ fake: true, app: { options: { databaseURL: "https://qa.invalid" } } });
// The one REST read the app makes (?shallow=true key lists) is answered from the fake tree too.
if (typeof window !== "undefined") { const real = window.fetch.bind(window); window.fetch = async (u, o) => { const s = String(u?.url || u); if (!s.startsWith("https://qa.invalid/")) return real(u, o); log({ k: "rest", path: s.slice(19) }); const v = at(decodeURIComponent(new URL(s).pathname.replace(/\.json$/, ""))); return new Response(JSON.stringify(v && typeof v === "object" ? Object.fromEntries(Object.keys(v).map((k) => [k, true])) : v)); }; }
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
  seen(r);
  if (r.path === ".info/serverTimeOffset") { later(() => cb(snap(r.path, Number(flag("qa.offset")) || 0)), 0); return () => {}; }
  const once = !!(opts || (typeof err === "object" && err))?.onlyOnce;
  if (r.path === ".info/connected") {
    later(() => cb(snap(r.path, online)), 0);
    if (once) return () => {};
    const s = listeners.get(r.path) || new Set(); listeners.set(r.path, s); s.add(cb); return () => s.delete(cb);
  }
  log({ k: once ? "read" : "listen", path: r.path + spec(r) });
  if (once) { later(() => cb(snap(r.path, filtered(r))), 30); return () => {}; }
  const s = listeners.get(r.path) || new Set(); listeners.set(r.path, s);
  const fn = r.parts ? () => cb(snap(r.path, filtered(r))) : (x) => cb(x);
  s.add(fn);
  later(() => s.has(fn) && fn(snap(r.path, filtered(r))), 30);
  return () => { if (s.delete(fn)) log({ k: "unlisten", path: r.path + spec(r) }); };
}
// These three never fire here. window.__childListens keeps what was asked for (newapp/writes.mjs reads it; __log is unchanged).
const childListen = (op) => (r) => { (W.__childListens = W.__childListens || []).push({ op, path: r.path + spec(r) }); return () => {}; };
export const onChildAdded = childListen("added"); export const onChildChanged = childListen("changed"); export const onChildRemoved = childListen("removed"); export const off = () => {};
export const get = (r) => {
  seen(r); log({ k: "get", path: r.path + spec(r) });
  return new Promise((res, rej) => later(() => (online || listeners.get(r.path)?.size ? res(snap(r.path, filtered(r))) : rej(new Error("Error: Client is offline."))), 40));
};
// A write echoes to listeners after LATENCY. Offline, it echoes locally and the promise waits for the connection.
// window.__lost: values the real database refuses (undefined, NaN, functions) but the JSON copy in the log cannot show.
const lost = (v, at, out = []) => { if (v === undefined || typeof v === "function" || (typeof v === "number" && !Number.isFinite(v))) out.push(`${at} = ${String(v).slice(0, 20)}`); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) lost(x, `${at}/${k}`, out); return out; };
const noteLost = (path, v) => { const l = lost(v, path); if (l.length) (W.__lost = W.__lost || []).push(...l); };
// A job can ask for a refused write, store: { "qa.refuse": "push_assignments/" }: as the real SDK does it, the change shows at once, then goes back
// and the promise fails. It is logged like any other: the two apps must have asked for the same.
const REFUSE = flag("qa.refuse"); const refused = (path, patch) => !!REFUSE && Object.keys(patch || {}).some((k) => (path ? `${path}/${k}` : k).startsWith(REFUSE));
const write = (op, path, patch, value) => {
  noteLost(path, patch);
  const entry = { k: "write", op, path, value: clone(value) };
  log(entry); W.__writes.push({ path, patch: clone(patch) });
  const apply = () => {
    const base = path ? `${path}/` : ""; const written = [];
    for (const [k, v] of Object.entries(patch || {})) { put(base + k, clone(resolve(v, at(base + k)))); written.push(base + k); }
    notify(written);
  };
  if (online && refused(path, patch)) return new Promise((_, rej) => {
    const keys = Object.keys(patch).map((k) => (path ? `${path}/${k}` : k)), was = keys.map((k) => [k, clone(at(k))]);
    apply(); later(() => { for (const [k, v] of was) put(k, v); notify(keys); rej(Object.assign(new Error("PERMISSION_DENIED: Permission denied"), { code: "PERMISSION_DENIED" })); }, LATENCY.ms);
  });
  return new Promise((res) => {
    if (online) return later(() => { apply(); res(); }, LATENCY.ms);
    entry.offline = true; later(apply, 0); waiting.push(res);
  });
};
export const update = (r, patch) => write("update", r.path, patch, patch);
const one = (op, r, v) => { const k = split(r.path); const last = k.pop(); return write(op, k.join("/"), { [last]: v }, v); };
const atPath = (p) => (e) => { e.path = p; };
export const set = (r, v) => { const p = one("set", r, v); atPath(r.path)(LOG[LOG.length - 1]); return p; };
export const remove = (r) => { const p = one("remove", r, null); atPath(r.path)(LOG[LOG.length - 1]); return p; };
// Keys are a plain counter, so the same presses make the same keys in two builds. The returned ref is
// "thenable" like the SDK's: push(ref, value) writes, and both .then and .catch work.
let n = 0;
export const push = (r, value) => {
  const plain = ref(null, `${r.path}/-Hqa${String(++n).padStart(6, "0")}`);
  const done = value === undefined ? Promise.resolve(plain) : set(plain, value).then(() => plain);
  return { ...plain, then: done.then.bind(done), catch: done.catch.bind(done) };
};
export const runTransaction = (r, fn) => new Promise((res, rej) => {
  const run = () => later(() => {
    const cur = clone(at(r.path)); let next;
    try { next = fn(cur); } catch (e) { log({ k: "tx", path: r.path, threw: String(e.message || e) }); rej(e); return; }
    // (a transaction the rules refuse: nothing is changed, and it rejects, as the real SDK does)
    if (next !== undefined && REFUSE && r.path.startsWith(REFUSE)) { log({ k: "tx", path: r.path, refused: true, value: clone(next) }); rej(Object.assign(new Error("PERMISSION_DENIED: Permission denied"), { code: "PERMISSION_DENIED" })); return; }
    if (next !== undefined) noteLost(r.path, next);
    log({ k: "tx", path: r.path, committed: next !== undefined, value: clone(next) });
    W.__writes.push({ path: r.path, tx: true });
    if (next !== undefined) { put(r.path, clone(resolve(next, cur))); notify([r.path]); }
    res({ committed: next !== undefined, snapshot: snap(r.path, next === undefined ? cur : next) });
  }, LATENCY.ms);
  if (online) run(); else { log({ k: "tx-queued", path: r.path }); waiting.push(run); }
});
export const serverTimestamp = () => Date.now();
export const increment = (x) => ({ ".sv": { increment: x } });
export const goOffline = () => { log({ k: "goOffline" }); }; export const goOnline = () => { log({ k: "goOnline" }); };
export const onDisconnect = (r) => ({ set: async (v) => { log({ k: "onDisconnect", op: "set", path: r?.path, value: clone(v) }); }, update: async (v) => { log({ k: "onDisconnect", op: "update", path: r?.path, value: clone(v) }); }, remove: async () => { log({ k: "onDisconnect", op: "remove", path: r?.path }); }, cancel: async () => { log({ k: "onDisconnect", op: "cancel", path: r?.path }); } });
