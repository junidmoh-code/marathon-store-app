import { adminRequire } from "./adminRequire.mjs";
const req = adminRequire(import.meta.url);
const admin = req("firebase-admin");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const tok = (await admin.app().options.credential.getAccessToken()).access_token;
const base = "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app/";
for (const p of process.argv.slice(2)) {
  const shallow = p.endsWith("?");
  const path = shallow ? p.slice(0, -1) : p;
  const r = await fetch(`${base}${path}.json${shallow ? "?shallow=true" : ""}`, { headers: { Authorization: "Bearer " + tok } });
  const t = await r.text();
  console.log("==", path, t.length > 4000 ? t.slice(0, 4000) + "…(" + t.length + ")" : t);
}
process.exit(0);
