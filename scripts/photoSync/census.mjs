// Read-only census (S65-PHOTOSYNC): approved picks vs the product's display photo.
import { createRequire } from "node:module";
const admin = createRequire(new URL("../../functions/package.json", import.meta.url))("firebase-admin");
import { writeFileSync } from "node:fs";
import { isAiPhotoUrl } from "../../src/utils/aiPhoto.js";
import { samePhoto } from "../../src/utils/approvedPhoto.js";
admin.initializeApp({ credential: admin.credential.applicationDefault(),
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const kid = (p) => db.ref(p).once("value").then((s) => s.val());
const picks = (await kid("bf_campaign_2026/picks")) || {};
const rows = [];
const F = ["photoUrl", "photoUrlOriginal", "studioPhotoUrl", "photoSource", "photoUpdatedAt", "studioPhotoSource", "mergedInto"];
const ids = Object.keys(picks);
for (let i = 0; i < ids.length; i += 25) {
  await Promise.all(ids.slice(i, i + 25).map(async (pid) => {
    const k = picks[pid];
    if (!k || k.state !== "approved") return;
    const v = await Promise.all(F.map((f) => kid(`products/${pid}/${f}`)));
    const p = Object.fromEntries(F.map((f, j) => [f, v[j]]));
    rows.push({ pid, src: k.src || null, photoFrom: k.photoFrom || null, sig: k.sig, shown: k.shown || null, approvedAt: k.approvedAt || k.at, ...p,
      showsApproved: !!k.shown && samePhoto(p.photoUrl, k.shown), shownIsAi: isAiPhotoUrl(k.shown) });
  }));
}
writeFileSync(process.argv[2], JSON.stringify(rows, null, 1));
const c = (f) => rows.filter(f).length;
console.log({ picks: ids.length, approved: rows.length,
  showsApproved: c((r) => r.showsApproved), noShown: c((r) => !r.shown),
  approvedApp: c((r) => r.photoFrom === "app" || (r.shown && r.shown === r.photoUrl && !r.shownIsAi)),
  needSwitch: c((r) => r.shown && !r.showsApproved),
  needSwitchAi: c((r) => r.shown && !r.showsApproved && r.shownIsAi),
  byFrom: rows.filter((r) => r.shown && !r.showsApproved).reduce((a, r) => (a[r.photoFrom || r.src || "?"] = (a[r.photoFrom || r.src || "?"] || 0) + 1, a), {}),
  studioEqShown: c((r) => r.shown && r.studioPhotoUrl === r.shown && !r.showsApproved),
  noProduct: c((r) => !r.photoUrl), merged: c((r) => r.mergedInto) });
process.exit(0);
