// ─── WEBSITE PRICE OF A PRODUCT, READ LIVE (Junid, 17 Dec 2026) ───────────────
// The POS "Replace" screen (Website orders) must price the replacement at what a website customer would pay for it
// today, not at its store price. The tablet cannot read /shopify_web_uplift (the rule and the uplifts are admin-only), so it asks here.
// The answer is worked out by functions/lib/web-price-rule.mjs — the same module the Shopify price push and the swap use.
//
//   webPriceFor  callable  { pid }  →  { ok, pid, cents, retailCents, upliftRands, source: "rule"|"stored"|"none" }
//
// A price that cannot be read is an error ("unavailable"), never the store price: the screen says it could not be checked.
// Same door as the other packing callables (canPackWebOrders). Reads exact paths only.
//
// DEPLOY (scoped): firebase deploy --only functions:webPriceFor

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { canPackWebOrders } = require("../lib/web-order-packer.cjs");

const SAFE_PID = /^p\d{1,20}$/;

async function handle(db, request, { canPack = canPackWebOrders, rule } = {}) {
  const uid = request.auth && request.auth.uid;
  if (!uid || request.auth.token?.firebase?.sign_in_provider === "anonymous") throw new HttpsError("unauthenticated", "Sign in first.");
  const pid = String(request.data?.pid ?? "");
  if (!SAFE_PID.test(pid)) throw new HttpsError("invalid-argument", "Which product?");
  let allowed;
  try { allowed = await canPack(db, uid, request.auth.token); } catch { throw new HttpsError("unavailable", "Could not check access. Try again."); }
  if (!allowed) throw new HttpsError("permission-denied", "Website orders are not on this login.");
  const { websitePriceFor, upliftPathFor } = rule || (await import("../lib/web-price-rule.mjs"));
  const get = async (p) => (await db.ref(p).get()).val();
  const orderKey = request.data?.orderKey == null ? null : String(request.data.orderKey);
  if (orderKey != null && !/^[A-Za-z0-9_-]{1,120}$/.test(orderKey)) throw new HttpsError("invalid-argument", "Which order?");
  let r;
  try {
    // The order's own store decides which uplift node prices it (a Concrete order carries sourceStore: "concrete").
    const sourceStore = orderKey ? await get(`online_orders/${orderKey}/sourceStore`) : null;
    r = await websitePriceFor(get, pid, { uplift: upliftPathFor(sourceStore) });
  } catch (e) {
    console.error("webPriceFor read failed", pid, e?.message || e);
    throw new HttpsError("unavailable", "The website price could not be read. Try again.");
  }
  if (!r) throw new HttpsError("failed-precondition", "This product has no retail price.");
  return { ok: true, pid, ...r };
}

exports.handle = handle;
exports.webPriceFor = onCall({ region: "europe-west1", memory: "256MiB", timeoutSeconds: 30 }, (request) => handle(admin.database(), request));
