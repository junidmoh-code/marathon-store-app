#!/usr/bin/env node
// One-off (4 Dec): the first 80 promotions did not keep photoUrlOriginal (Regenerate starts from it). Sets it from the rollback files
// only where the replaced photo is the staff photo.jpg and none is kept yet. --apply to write.
import { readFileSync, readdirSync } from "fs"; import { homedir } from "os"; import { join } from "path";
import { adminRequire } from "../adminRequire.mjs"; import { storagePathOfUrl } from "../../src/utils/primaryPhoto.js";
const admin = adminRequire(import.meta.url)("firebase-admin"); const APPLY = process.argv.includes("--apply");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const DIR = join(homedir(), "brain/workers/S12-PHOTO/rollback"); let set = 0, had = 0, other = 0;
const seen = new Set();
for (const f of readdirSync(DIR).filter((x) => /^promote-.*\.json$/.test(x)).sort())
  for (const e of JSON.parse(readFileSync(join(DIR, f), "utf8"))) {
    if (seen.has(e.pid)) continue; seen.add(e.pid);
    if (storagePathOfUrl(e.prevPhotoUrl) !== `products/${e.pid}/photo.jpg`) { other++; continue; }
    if ((await db.ref(`products/${e.pid}/photoUrlOriginal`).once("value")).val()) { had++; continue; }
    if (APPLY) await db.ref(`products/${e.pid}`).update({ photoUrlOriginal: e.prevPhotoUrl }); set++;
  }
console.log(APPLY ? "set" : "would set", set, "already had", had, "previous photo not the staff photo", other); process.exit(0);
