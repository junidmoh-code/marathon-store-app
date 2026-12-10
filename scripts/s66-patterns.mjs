// S66: rebuild settings/autosolve/patterns/sneakers now (the 05:30 schedule
// does the same every day). Writes ONLY that node and its meta.
//   node scripts/s66-patterns.mjs          → write
//   node scripts/s66-patterns.mjs --dry    → print only
import { createRequire } from "module";
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const ia = require("../functions/lib/intake-autosolve.cjs");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const dry = process.argv.includes("--dry");
const dbw = dry ? { ref: (p) => (p.startsWith("settings/autosolve") ? { set: async () => {} } : db.ref(p)) } : db;
const p = await ia.refreshSneakerPatterns({ db: dbw, nowMs: Date.now() });
const rows = Object.entries(p).sort((a, b) => b[1].of - a[1].of);
const q = rows.filter(([, v]) => ia.qualifies(v));
console.log(`${rows.length} adult sneaker brands placed at Hub 1/Hub 2; ${q.length} qualify (100% at one hub, ≥${ia.MIN_PATTERN})${dry ? " [dry]" : " — written"}`);
for (const [k, v] of q) console.log(`  ${v.brand} → ${v.hub} ${v.n}/${v.of}`);
process.exit(0);
