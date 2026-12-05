// Where Add Product drafts live on the device: one small IndexedDB database of
// its own (the offline mirror's is rebuilt and wiped on its own schedule — a
// product somebody typed in must not go with it). Blobs (the photo) are stored
// as they are; IndexedDB keeps them on disk.
const DB_NAME = "mc-add-product";
const STORE = "drafts";

function open(idb) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "key" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
    req.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
}
const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
  tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"));
});
// What is written: the draft without its in-memory flags.
const row = ({ sending, unsaved, onDisk, ...d }) => { void sending; void unsaved; void onDisk; return d; };

export function createDraftStore(idb = typeof indexedDB !== "undefined" ? indexedDB : null) {
  let dbp = null;
  const db = () => {
    if (!idb) return Promise.reject(new Error("This browser has no device storage."));
    if (!dbp) dbp = open(idb).catch((e) => { dbp = null; throw e; });
    return dbp;
  };
  return {
    async put(draft) { const d = await db(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(row(draft)); await done(tx); },
    async remove(key) { const d = await db(); const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).delete(key); await done(tx); },
    async list(uid) {
      const d = await db();
      const tx = d.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).getAll();
      const all = await new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error); });
      return all.filter((x) => x && x.uid === uid);
    },
  };
}

/** For tests and for a browser with no IndexedDB: the same contract, in memory. */
export function createMemoryDraftStore() {
  const rows = new Map();
  return {
    rows,
    async put(draft) { rows.set(draft.key, structuredClone(row(draft))); },
    async remove(key) { rows.delete(key); },
    async list(uid) { return [...rows.values()].filter((x) => x.uid === uid).map((x) => structuredClone(x)); },
  };
}
