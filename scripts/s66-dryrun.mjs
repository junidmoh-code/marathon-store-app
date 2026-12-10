// S66 READ-ONLY dry run: what intake auto-solve would decide and plan for a
// real product, against live config and live Central stock. Writes NOTHING.
//   node scripts/s66-dryrun.mjs <pid> [--units 20] [--shop trophy]
// --units N pretends Central received N pieces spread evenly over its sizes.
import { createRequire } from "module";
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
const ia = require("../functions/lib/intake-autosolve.cjs");
const engine = require("../functions/lib/refill-engine.cjs");
const { loadNetwork } = require("../functions/lib/network-load.cjs");
admin.initializeApp({ credential: admin.credential.applicationDefault(), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const [pid] = process.argv.slice(2).filter((a) => !a.startsWith("--") && !/^\d+$/.test(a) && !["trophy", "marathon-pe"].includes(a));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const val = async (p) => (await db.ref(p).once("value")).val();
const product = await val(`products/${pid}`);
if (!product) { console.log("no product", pid); process.exit(1); }
let central = (await val(`stock/central/${pid}`)) || {};
const units = Number(arg("--units")) || 0;
if (units) {
  const sizes = ia.realSizes(product).length ? ia.realSizes(product) : ["_"];
  central = {}; sizes.forEach((s, i) => { central[ia.sizeKeyOf(s)] = { qty: Math.floor(units / sizes.length) + (i < units % sizes.length ? 1 : 0) }; });
}
console.log(`${product.name} [${product.brand} / ${product.categoryKey}] sizes ${JSON.stringify(ia.realSizes(product))}`);
console.log("Central:", Object.fromEntries(Object.entries(central).map(([k, c]) => [k, c.qty])));
if (ia.isClothingProduct(product)) {
  const pk = ia.clothingPatternKey(product);
  const [pattern, blocked] = await Promise.all([val(`settings/autosolve/patterns/clothing/${pk}`), val(`settings/autosolve/blocked/clothing/${pk}`)]);
  const d = ia.clothingDecision({ product, pattern, blocked });
  console.log("decision:", d);
  const shop = arg("--shop") || d.shop || "marathon-pe";
  const [config, network] = await Promise.all([val("config/refillEngine"), loadNetwork(db)]);
  const side = ia.SIDE_OF[shop];
  const wS = ia.clothingWantsForTest({ engine, config, network, product, pid, loc: shop, centralRow: central });
  const wC = ia.clothingWantsForTest({ engine, config, network, product, pid, loc: side, centralRow: central });
  const hub2 = ia.clothingWantsForTest({ engine, config, network, product, pid, loc: "hub2", centralRow: central });
  console.log(`policy ${shop}:`, Object.fromEntries(Object.entries(wS).map(([k, v]) => [k, v.want])), ` ${side}:`, Object.fromEntries(Object.entries(wC).map(([k, v]) => [k, v.want])), " hub2:", Object.fromEntries(Object.entries(hub2).map(([k, v]) => [k, v.want])));
  for (const first of ["a", "b"]) {
    const plan = ia.planClothing({ product, shop, side, wantsShop: wS, wantsSide: wC, free: ia.freeAtCentral(central, []), first });
    const tot = (l) => (l || []).reduce((t, x) => t + x.qty, 0);
    const left = {}; for (const [k, c] of Object.entries(central)) left[k] = c.qty;
    for (const l of [...plan[shop], ...plan[side]]) left[l.key] -= l.qty;
    const h2 = Object.entries(hub2).map(([k, v]) => [k, Math.min(v.want, Math.max(left[k] || 0, 0))]).filter(([, q]) => q > 0);
    console.log(`first=${first} mode=${plan.mode}: ${shop} ${tot(plan[shop])} ${JSON.stringify(plan[shop].map((l) => `${l.size}×${l.qty}`))} | ${side} ${tot(plan[side])} ${JSON.stringify(plan[side].map((l) => `${l.size}×${l.qty}`))} | Hub 2 leftover ${h2.reduce((t, [, q]) => t + q, 0)} ${JSON.stringify(h2.map(([k, q]) => `${k}×${q}`))}`);
  }
} else {
  const bk = ia.brandKeyOf(product.brand);
  const [pattern, blocked] = await Promise.all([val(`settings/autosolve/patterns/sneakers/${bk}`), val(`settings/autosolve/blocked/sneakers/${bk}`)]);
  const d = ia.sneakerDecision({ product, pattern, blocked });
  console.log("decision:", d);
  if (d.auto) {
    const [footwearRun, hub3Leg, kidsPolicy] = await Promise.all([val("config/refillEngine/footwearRunByLocation"), val("config/refillEngine/policyGroups/footwear-all/policy/hub3"), val("config/refillEngine/categoryPolicy/kids-shoes")]);
    const pol = ia.sneakerPolicies({ product, hub: d.hub, kids: !!d.kids, footwearRun, hub3Leg, kidsPolicy });
    console.log(`policy ${d.hub}:`, pol.hubRun, " hub3:", pol.hub3Run);
    const plan = ia.planSneaker({ product, hub: d.hub, policies: pol, free: ia.freeAtCentral(central, []), first: "a" });
    const tot = (l) => l.reduce((t, x) => t + x.qty, 0);
    console.log(`mode=${plan.mode}: ${d.hub} ${tot(plan[d.hub])} ${JSON.stringify(plan[d.hub].map((l) => `${l.size}×${l.qty}`))} | hub3 ${tot(plan.hub3)} ${JSON.stringify(plan.hub3.map((l) => `${l.size}×${l.qty}`))}`);
  }
}
process.exit(0);
