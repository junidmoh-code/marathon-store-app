// ─── CONCRETE-ONLY ON THE MARATHON STORE (Junid, 20 Nov 2026) ────────────────
// A product marked concreteProduct sells on the Concrete website ONLY. The
// Marathon reconciler therefore:
//   1. refuses to turn one ON (reconcile.mjs, at apply time), and
//   2. turns OFF any that are live on marathonclub.co.za — this module.
//
// NO WHOLE-NODE READ. Concrete-only products are found through the small
// index /settings/concreteOnlyIndex/{pid} (written in the same multi-path
// update as the mark — src/utils/concreteListing.js), never by scanning
// /products. Each indexed pid is then RE-READ from /products/{pid}: the index
// is a pointer, the product record is the truth, so a stale index entry (a
// console edit) can never take a Marathon product down.
//
// The off is an ordinary intent — desiredState "off" plus the standard off
// record (publishAudit.js, reason "concrete_only") — so the reconciler's own
// off path does the Shopify side in the same tick and the page shows why.
import { isConcreteProduct, CONCRETE_INDEX_PATH } from "../../src/utils/concreteListing.js";
import { buildOffRecord, offAuditFields } from "../../src/components/shopify/publishAudit.js";
import { assertSafeSegment } from "../../src/utils/sizeKey.js";

export const MARATHON_PUBLISH_PATH = "shopify_publish";
const BATCH = 25;
// Every field isConcreteProduct (src/utils/concreteListing.js) and needsMarathonOff (below) look at. A field
// added to either function must be added here; concreteOnly.test.mjs fails if the two drift apart.
export const PRODUCT_FLAGS = Object.freeze(["concreteProduct", "listOnConcrete"]);
export const NODE_FLAGS = Object.freeze(["desiredState", "state", "liveState"]);

/** Live on (or going on to) the Marathon storefront, so an off is needed. */
export function needsMarathonOff(node) {
  if (!node || typeof node !== "object") return false;
  if (node.desiredState === "off") return false;
  if (node.desiredState === "on") return true;
  return node.state === "live" && node.liveState !== "off";
}

/**
 * PURE: the fields that turn a Marathon publish node off because the product
 * is Concrete-only. `at` = server epoch ms (also the off-log key).
 */
export function concreteOnlyOffFields(node, { at, actor }) {
  if (!(Number.isFinite(at) && at > 0)) throw new Error("concreteOnlyOffFields: `at` must be server epoch ms");
  const record = buildOffRecord({ at, actor, reasonCode: "concrete_only" });
  return {
    desiredState: "off",
    updatedAt: at,
    updatedBy: actor,
    ...offAuditFields(node, record, at),
  };
}

/**
 * Turn off, on Marathon, every Concrete-only product still live there.
 * Returns { checked, turnedOff: [pid], skipped: [{pid, why}] }.
 *   db         Admin SDK database
 *   nowMs      () => Promise<server epoch ms>
 *   actor      "script:<name>"
 *   commit     false = report only
 */
export async function enforceConcreteOnlyOnMarathon(db, { nowMs, actor, commit = false, log = () => {} }) {
  const index = (await db.ref(CONCRETE_INDEX_PATH).get()).val() || {};
  const out = { checked: 0, turnedOff: [], skipped: [] };
  const pids = [];
  for (const pid of Object.keys(index)) {
    try { assertSafeSegment(pid, "productId"); pids.push(pid); } catch { out.skipped.push({ pid, why: "unsafe id" }); }
  }
  // Scoped reads in parallel batches (two per product), never a /products scan:
  // hundreds of Concrete products must not add minutes to every tick
  // (Sonnet review, PR #952 S3).
  for (let i = 0; i < pids.length; i += BATCH) {
    const batch = pids.slice(i, i + BATCH);
    const got = await Promise.all(batch.map(async (pid) => {
      // ONLY THE FIELDS THE TWO DECISIONS READ (Junid, 3 Dec 2026). This runs on every reconcile tick for every
      // indexed product, and it used to download each product record and each publish node whole — about 3 KB a
      // product, 70–80 MB a day — to look at five small fields. isConcreteProduct reads concreteProduct and
      // listOnConcrete; needsMarathonOff reads desiredState, state and liveState. A product or node that does
      // not exist reads as null for every field, which both functions already answer "no" to.
      const [concreteProduct, listOnConcrete, desiredState, state, liveState] = await Promise.all([
        ...PRODUCT_FLAGS.map((f) => db.ref(`products/${pid}/${f}`).get().then((s) => s.val())),
        ...NODE_FLAGS.map((f) => db.ref(`${MARATHON_PUBLISH_PATH}/${pid}/${f}`).get().then((s) => s.val())),
      ]);
      const product = concreteProduct == null && listOnConcrete == null ? null : { ...(concreteProduct != null ? { concreteProduct } : {}), ...(listOnConcrete != null ? { listOnConcrete } : {}) };
      const node = desiredState == null && state == null && liveState == null ? null : { desiredState, state, liveState };
      return { pid, product, node };
    }));
    for (const { pid, product, node } of got) {
      out.checked++;
      if (!isConcreteProduct(product)) { out.skipped.push({ pid, why: "index says Concrete-only but the product record does not" }); continue; }
      if (!needsMarathonOff(node)) continue;
      if (commit) {
        // Re-read the product right before the off: an unmark that landed
        // since the batch read must win (substitute Sonnet review, PR #952).
        if (!isConcreteProduct((await db.ref(`products/${pid}`).get()).val())) continue;
        const at = await nowMs();
        // A TRANSACTION on the node: the off record is merged into the log as
        // it stands at commit time, so a concurrent off record is never lost
        // (CodeRabbit, PR #952); an intent that went off meanwhile is left be.
        const r = await db.ref(`${MARATHON_PUBLISH_PATH}/${pid}`).transaction((cur) => {
          if (cur === null) return cur;          // cold-cache first pass: retried with the server value
          if (!needsMarathonOff(cur)) return;    // abort — nothing to do any more
          return { ...cur, ...concreteOnlyOffFields(cur, { at, actor }) };
        });
        if (!r?.committed || r.snapshot?.val() == null) continue;
        log(`  marathon: ${pid} is Concrete-only — switching its Marathon listing off`);
      }
      out.turnedOff.push(pid);
    }
  }
  return out;
}
