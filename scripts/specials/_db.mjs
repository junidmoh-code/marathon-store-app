import { adminRequire } from "../adminRequire.mjs";
const req = adminRequire(new URL("../_.mjs", import.meta.url).href);
export const admin = req("firebase-admin");
if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
export const db = admin.database();
