// ─── P30-network tests: A FAKE FIREBASE THAT ANSWERS WITH MADE-UP DATA AND WRITES DOWN EVERY WRITE ──
// For the "opening a screen writes nothing" tests. Reads answer from DATA (made up); every write, upload or
// server call is pushed to `log` and does nothing.
export const log = [];
const DATA = {
  // a photo from before thumbnails: today's backgrounds would make and save its thumbnail when opened
  "settings/tvBackgrounds": { mode: "default", photos: { p1: { url: "https://example.com/1.jpg", path: "products/tv-backgrounds/1.jpg", name: "Made-up wall", order: 1 } } },
  "settings/tvAd": { enabled: false, intervalSeconds: 900, durationSeconds: 120 },
  "online_orders/config/enabled": true,
  "mirror_devices": { "dev-1": { deviceId: "dev-1", label: "Made-up tablet", at: 1, switchOn: true } },
};
const pathOf = (r) => (typeof r === "string" ? r : r?.path ?? r?._path ?? "");
const snap = (p) => { const v = DATA[p] ?? null; return { val: () => v, exists: () => v != null, key: p.split("/").pop(), forEach: () => false }; };
const wrote = (kind) => (r, v) => { log.push([kind, pathOf(r), v]); return Promise.resolve(); };

export const db = {
  getDatabase: () => ({}),
  ref: (_db, p = "") => ({ path: p }),
  child: (r, p) => ({ path: `${pathOf(r)}/${p}` }),
  query: (r) => r, orderByChild: () => null, orderByKey: () => null, equalTo: () => null, startAt: () => null, endAt: () => null, limitToLast: () => null, limitToFirst: () => null,
  onValue: (r, ok) => { Promise.resolve().then(() => ok(snap(pathOf(r)))); return () => {}; },
  onChildAdded: () => () => {}, onChildChanged: () => () => {}, onChildRemoved: () => () => {}, off: () => {},
  get: (r) => Promise.resolve(snap(pathOf(r))),
  set: wrote("set"), update: wrote("update"), remove: wrote("remove"),
  push: (r, v) => { log.push(["push", pathOf(r), v]); return { key: "k1", path: `${pathOf(r)}/k1`, then: (f) => Promise.resolve().then(f) }; },
  runTransaction: wrote("transaction"), onDisconnect: () => ({ set: wrote("onDisconnect"), update: wrote("onDisconnect"), remove: wrote("onDisconnect"), cancel: () => Promise.resolve() }),
  serverTimestamp: () => ({ ".sv": "timestamp" }), increment: (n) => ({ ".sv": { increment: n } }),
};
export const storage = {
  getStorage: () => ({}), ref: (_s, p = "") => ({ fullPath: p }),
  uploadBytes: wrote("upload"), uploadBytesResumable: wrote("upload"), uploadString: wrote("upload"), deleteObject: wrote("deleteObject"),
  getDownloadURL: () => Promise.resolve("https://example.com/x.jpg"), getBlob: () => Promise.resolve(new Blob([])),
};
export const functions = { getFunctions: () => ({}), httpsCallable: (_f, name) => async (data) => { log.push(["call", name, data]); return { data: {} }; } };
