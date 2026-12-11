// S69 live test of RECEIVE into an existing product (Junid 12:36 / 12:54), against
// the live database with the deployed code (main a19499f5): an "existing" test
// clothing product (saved an hour ago, so the save trigger ignores it) whose
// Marathon PE already holds 1 M; stock received at Central; restockIntake plans
// the pop-up (only each place's shortfall); every size confirmed (moves on
// Confirm); then EVERYTHING reversed: moves back, product, stock, movements,
// dispatch rows, intake record, archive, round, restock list, History row,
// alternation flag.   node scripts/s69-test-restock.mjs run
import { writeFileSync } from "fs"; import { dirname, join } from "path"; import { fileURLToPath } from "url"; import { adminRequire } from "./adminRequire.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const req = adminRequire(import.meta.url); const admin = req("firebase-admin");
const { applyMovementAdmin } = req(join(ROOT, "functions", "lib", "admin-movement.cjs"));
const ia = req(join(ROOT, "functions", "lib", "intake-autosolve.cjs"));
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database(); const once = async (p) => (await db.ref(p).once("value")).val();
const LOCS = ["central", "marathon-pe", "concrete", "hub2", "trophy", "marathon-pine", "hub1", "hub3", "in_transit"];
const out = { steps: [] }; const say = (...a) => { console.log(...a); out.steps.push(a.join(" ")); };
(async () => {
  const now = Date.now(), pid = `p${now - 3600e3}`, iso = () => new Date().toISOString(), A = "system:s69-test";
  const product = { id: pid, name: "S69 TEST receive - ignore", brand: "G-Star", brandSource: "list", category: "Clothing", categoryKey: "pants", subcategory: "Cargos & Pants", productType: "clothing", sizes: ["M", "L"], createdBy: { at: now - 3600e3, uid: "s69-test" }, s69Test: true };
  const altKey = `refill_engine/autosolve/alternate/clothing/${ia.clothingPatternKey ? ia.clothingPatternKey(product) : "g-star__pants"}`;
  const altBefore = await once(altKey); say("alternation flag before", altKey, JSON.stringify(altBefore));
  await db.ref(`products/${pid}`).set(product);
  const recv = (size, qty, to, tag) => applyMovementAdmin(db, { type: "received", productId: pid, size, qty, to, movementId: `s69test_${tag}_${pid}_${size}`, actor: A, actorRole: "intake", reason: "S69 TEST receive (reversed after the test)" }, { nowIso: iso() });
  say("Marathon PE already holds M×1:", (await recv("M", 1, "marathon-pe", "seed")).ok);
  for (const [s, q] of [["M", 4], ["L", 4]]) say("received at Central", s, q, (await recv(s, q, "central", "recv")).ok);
  const r = await ia.restockIntake({ db, uid: A, isSuper: true, data: { pid, deviceId: "s69-test-device" }, nowMs: Date.now() });
  say("restockIntake →", JSON.stringify(r));
  let rec = await once(`settings/autosolve/intake/${pid}`);
  say("pop-up plan:", JSON.stringify(Object.fromEntries(Object.entries(rec.steps || {}).map(([k, st]) => [k, `${st.loc}: ${Object.values(st.lines || {}).map((l) => `${l.size}×${l.qty} (want ${l.want})`).join(", ")}`]))), "status", rec.status, "round", rec.round);
  if (rec.status === "ask") { const c = await ia.chooseClothingShop({ db, uid: A, isSuper: true, data: { pid, shop: "marathon-pe" }, nowMs: Date.now() }); say("staff chose Marathon PE", JSON.stringify(c)); rec = await once(`settings/autosolve/intake/${pid}`); }
  for (const step of ["s1", "s2", "s3"]) for (const k of Object.keys(rec.steps?.[step]?.lines || {})) {
    const c = await ia.confirmIntakeSize({ db, uid: A, isSuper: true, data: { pid, step, key: k }, nowMs: Date.now() });
    say("Confirm", step, rec.steps[step].loc, k, "→", JSON.stringify(c));
  }
  rec = await once(`settings/autosolve/intake/${pid}`);
  const stock = {}; for (const l of LOCS) { const s = await once(`stock/${l}/${pid}`); if (s) stock[l] = Object.fromEntries(Object.entries(s).filter(([k]) => k !== "_meta").map(([k, c]) => [k, c?.qty])); }
  say("after Confirm: record", rec.status, "history", rec.historyKey, "| stock", JSON.stringify(stock));
  // ── REVERSE ──
  const ids = []; for (const k of ["M", "L"]) { ids.push(`s69test_seed_${pid}_${k}`, `s69test_recv_${pid}_${k}`); for (const l of LOCS) for (const rd of ["", "r1_"]) { ids.push(`intake_${pid}_${rd}${l}_${k}`, `s69rev_intake_${pid}_${rd}${l}_${k}`); } }
  const probe = async () => { const o = {}; for (const id of ids) { const m = await once(`stock_movements/${id}`); if (m) o[id] = m; } return o; };
  const mv = await probe();
  const backup = { rec, stock, mv, history: rec.historyKey ? await once(`settings/missingProductsSolved/${rec.historyKey}`) : null, altBefore };
  writeFileSync(join(process.env.HOME, "brain/reports", `S69-receive-test-backup-${pid}.json`), JSON.stringify(backup, null, 1));
  for (const [id, m] of Object.entries(mv)) if (id.startsWith("intake_")) say("moved back", id, (await applyMovementAdmin(db, { type: "transfer_out", productId: pid, size: m.size, qty: m.qty, from: m.to, to: "central", movementId: `s69rev_${id}`, actor: A, actorRole: "intake", reason: "S69 TEST reversed" }, { nowIso: iso() })).ok);
  const del = { [`products/${pid}`]: null, [`settings/autosolve/intake/${pid}`]: null, [`settings/autosolve/intakeArchive/${pid}`]: null, [`settings/autosolve/intakeRound/${pid}`]: null, [`settings/autosolve/intakeRestocks/${pid}`]: null, [`settings/autosolve/answers/clothing/${pid}`]: null, [`refill_engine/seats/hub3/${pid}`]: null, [altKey]: altBefore ?? null };
  if (rec.historyKey) del[`settings/missingProductsSolved/${rec.historyKey}`] = null;
  for (const l of LOCS) del[`stock/${l}/${pid}`] = null;
  for (const id of Object.keys(await probe())) { del[`stock_movements/${id}`] = null; del[`central_dispatch/${id}`] = null; }
  await db.ref().update(del);
  const left = { product: await once(`products/${pid}`), intake: await once(`settings/autosolve/intake/${pid}`), restockList: await once(`settings/autosolve/intakeRestocks/${pid}`), history: rec.historyKey ? await once(`settings/missingProductsSolved/${rec.historyKey}`) : null, movements: Object.keys(await probe()).length, alt: JSON.stringify(await once(altKey)) };
  for (const l of LOCS) if (await once(`stock/${l}/${pid}`)) left[l] = "STILL THERE";
  say("REVERSED — left behind:", JSON.stringify(left));
  writeFileSync(join(process.env.HOME, "brain/reports", "S69-receive-test.txt"), out.steps.join("\n") + "\n");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
