// [S127-DUPLICATES] Firebase Admin access — a thin `rtdb` interface so the steps can be tested against a fake.
// NO whole-node reads of /products or /stock. GOOGLE_APPLICATION_CREDENTIALS is set by the caller; never printed.
import { createRequire } from "node:module";
import { adminRequire } from "../adminRequire.mjs";

export const DB_URL = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app";

function loadAdmin() {
  try {
    const req = createRequire(new URL("../../functions/package.json", import.meta.url));
    req.resolve("firebase-admin");
    return req("firebase-admin");
  } catch { /* a worktree has no functions/node_modules: use the main checkout's install */ }
  return adminRequire(import.meta.url)("firebase-admin");
}

export function initAdmin() {
  const admin = loadAdmin();
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: DB_URL });
  return admin;
}

/**
 * The rtdb interface every step uses:
 *   get(path) → value | null          shallowKeys(path) → string[] (REST ?shallow=true, keys only)
 *   feedHead() → last /mirror_changes key | null      feedPage(afterKey|null, limit) → [[key, {n,k,t}]...] (key > afterKey, ascending)
 *   set(path, value)                  — only ever called by publish, for /config/duplicates/*
 */
export function makeRtdb(admin = initAdmin()) {
  const db = admin.database();
  return {
    admin,
    async get(p) { return (await db.ref(p).get()).val(); },
    async shallowKeys(p) {
      const tok = await admin.credential.applicationDefault().getAccessToken();
      const res = await fetch(`${DB_URL}/${p}.json?shallow=true`, { headers: { Authorization: `Bearer ${tok.access_token}` }, signal: AbortSignal.timeout(120e3) });
      if (!res.ok) throw new Error(`shallow ${p}: HTTP ${res.status}`);
      const j = await res.json();
      return j && typeof j === "object" ? Object.keys(j) : [];
    },
    async feedHead() {
      const rows = [];
      (await db.ref("mirror_changes").orderByKey().limitToLast(1).get()).forEach((c) => { rows.push(c.key); });
      return rows[0] ?? null;
    },
    async feedPage(afterKey, limit) {
      const q = db.ref("mirror_changes").orderByKey();
      const snap = await (afterKey ? q.startAt(afterKey).limitToFirst(limit + 1) : q.limitToFirst(limit)).get();
      const rows = [];
      snap.forEach((c) => { if (!afterKey || c.key > afterKey) rows.push([c.key, c.val()]); });
      return rows.slice(0, limit);
    },
    async set(p, v) { await db.ref(p).set(v); },
  };
}
