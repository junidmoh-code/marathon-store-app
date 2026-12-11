// S69 live test: create one test clothing product at Central (stock first, then
// the product, so the deployed intakeAutoSolve plans it), tagged to the given
// device so the pop-up opens there.  `create <deviceId>` | `reverse <pid>`.
// reverse: backs up, moves every intake move back (s69rev_ ids), then removes
// the test product, its stock cells, its intake record, its ledger/dispatch rows.
import { writeFileSync } from "fs"; import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const [cmd, arg] = process.argv.slice(2);
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
const { applyMovementAdmin } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const LOCS = ["central", "marathon-pe", "concrete", "hub2", "trophy", "marathon-pine", "hub1", "hub3", "in_transit"];
(async () => {
  if (cmd === "create") {
    const now = Date.now(), pid = `p${now}`, nowIso = new Date(now).toISOString();
    for (const [size, q] of [["M", 3], ["L", 3]]) {
      const r = await applyMovementAdmin(db, { type: "received", productId: pid, size, qty: q, to: "central", movementId: `s69test_recv_${pid}_${size}`, actor: "system:s69-intakefix", actorRole: "intake", reason: "S69 TEST intake (reversed after the test)" }, { nowIso });
      console.log("received", size, r.ok ? "ok" : r.reason);
    }
    await db.ref(`products/${pid}`).set({ id: pid, name: "S69 TEST intake - ignore", brand: "G-Star", brandSource: "list", category: "Clothing", categoryKey: "pants", subcategory: "Cargos & Pants", productType: "clothing", sizes: ["M", "L"], createdBy: { at: now, deviceId: arg, uid: "s69-test" }, s69Test: true });
    console.log("created", pid); process.exit(0);
  }
  if (cmd === "reverse") {
    const pid = arg;
    const backup = { product: await once(`products/${pid}`), intake: await once(`settings/autosolve/intake/${pid}`), stock: {}, movements: {}, dispatch: {} };
    for (const l of LOCS) backup.stock[l] = await once(`stock/${l}/${pid}`);
    // No productId index on stock_movements: probe the known ids only (no whole-node read).
    const ids = []; for (const k of ["M", "L"]) { ids.push(`s69test_recv_${pid}_${k}`); for (const l of LOCS) { ids.push(`intake_${pid}_${l}_${k}`); ids.push(`s69rev_intake_${pid}_${l}_${k}`); } }
    const probe = async () => { const o = {}; for (const id of ids) { const m = await once(`stock_movements/${id}`); if (m) o[id] = m; } return o; };
    const mv = await probe();
    backup.movements = mv;
    for (const id of Object.keys(mv)) backup.dispatch[id] = await once(`central_dispatch/${id}`);
    const f = join(process.env.HOME, "brain/reports", `S69-test-reverse-backup-${pid}.json`); writeFileSync(f, JSON.stringify(backup, null, 1)); console.log("backup", f);
    const nowIso = new Date().toISOString();
    for (const [id, m] of Object.entries(mv)) if (id.startsWith("intake_")) {
      const r = await applyMovementAdmin(db, { type: "transfer_out", productId: pid, size: m.size, qty: m.qty, from: m.to, to: "central", movementId: `s69rev_${id}`, actor: "system:s69-intakefix", actorRole: "intake", reason: "S69 TEST reversed" }, { nowIso });
      console.log("moved back", id, m.qty, r.ok ? "ok" : r.reason);
    }
    const after = {}; for (const l of LOCS) { const s = await once(`stock/${l}/${pid}`); if (s) after[l] = Object.fromEntries(Object.entries(s).map(([k, c]) => [k, c?.qty])); }
    console.log("stock after move-back:", JSON.stringify(after));
    const del = { [`products/${pid}`]: null, [`settings/autosolve/intake/${pid}`]: null };
    for (const l of LOCS) del[`stock/${l}/${pid}`] = null;
    const all = await probe();
    for (const id of Object.keys(all)) { del[`stock_movements/${id}`] = null; del[`central_dispatch/${id}`] = null; }
    await db.ref().update(del);
    const left = { product: await once(`products/${pid}`), intake: await once(`settings/autosolve/intake/${pid}`), movements: Object.keys(await probe()).length };
    for (const l of LOCS) if (await once(`stock/${l}/${pid}`)) left[l] = "STILL THERE";
    console.log("after removal:", JSON.stringify(left)); process.exit(0);
  }
})().catch((e) => { console.error(e); process.exit(1); });
