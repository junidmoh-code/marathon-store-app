// ── WEBSITE PRICES: the uplift the website adds to the app price ─────────────
//
//   node scripts/shopify/web-price.mjs snapshot <out.json>      every live product: app, stock and website price (read-only)
//   node scripts/shopify/web-price.mjs apply <plan.json>        dry run: what would change
//   node scripts/shopify/web-price.mjs apply <plan.json> --commit
//   node scripts/shopify/web-price.mjs restore <rollback.json>  put every variant's old price back (ONE command)
//
// <plan.json> is written by marathon-finance (bin/web-pricing.mjs):
// { products: [{ pid, gid, retail, uplift }] }, where retail is the app price
// it was worked out from. A product whose app price or Shopify mapping has moved
// since is skipped and listed.
//
// /shopify_web_uplift/_from (ms) is when the uplifts went live: Jamie prices swaps
// on older orders at the app price they paid (marathon-dm-agent webPrice.js).
//
// WRITES: /shopify_web_uplift/{pid} and Shopify variant prices. NEVER /products:
// the till's retailPrice and the stock price cannot be changed from here.
// Before the first write, apply saves EVERY live variant's price and RRP to
// ~/marathon-rollbacks and reads the file back; if that fails nothing is written.
import { createRequire } from "module";
import { mkdirSync, writeFileSync, readFileSync, renameSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { graphql } from "./client.mjs";
import { comparePrices, syncProductPrice, inBatches, variantInputsFor, WEB_UPLIFT_PATH } from "./priceSync.mjs";
import { serverNowMs } from "./publishNode.mjs";
import { IS_MARATHON } from "./storeConfig.mjs";

const [cmd, file] = process.argv.slice(2);
const COMMIT = process.argv.includes("--commit");
const WIDTH = 4; // products written at once; client.mjs waits when Shopify's bucket runs low
if (!["snapshot", "apply", "restore"].includes(cmd) || !file) { console.error("usage: web-price.mjs snapshot|apply|restore <file> [--commit]"); process.exit(2); }
if (!IS_MARATHON) { console.error("web-price.mjs is for the Marathon website only"); process.exit(2); }

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin");
// The reconciler's own key, so the one restore command works from a plain shell.
process.env.GOOGLE_APPLICATION_CREDENTIALS ||= join(homedir(), ".config/marathon/shopify-reconciler-sa.json");
admin.initializeApp({ databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app" });
const db = admin.database();
const setUplift = (pid, v) => db.ref(`${WEB_UPLIFT_PATH}/${pid}`).set(v);

async function liveRows() {
  const snap = await db.ref("shopify_publish").orderByChild("state").equalTo("live").get();
  const pids = Object.entries(snap.val() || {}).filter(([, n]) => n?.liveState === "on").map(([pid]) => pid).sort();
  return (await comparePrices(db, graphql, pids, { log: (l) => console.error(l) })).filter((r) => r.gid && r.variants?.length);
}

async function pushVariants(gid, variants) {
  const r = await graphql(
    `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
      productVariantsBulkUpdate(productId: $productId, variants: $variants) { userErrors { field message } } }`,
    { productId: gid, variants }, { mutation: true });
  const errs = r.productVariantsBulkUpdate.userErrors;
  if (errs?.length) throw new Error(JSON.stringify(errs));
}

if (cmd === "snapshot") {
  const rows = await liveRows();
  const out = await inBatches(rows, 25, async (r) => ({
    pid: r.pid, gid: r.gid, name: (await db.ref(`products/${r.pid}/name`).get()).val(), retail: Number(r.retail) || null,
    trade: Number(r.trade) || null, rrp: r.wantCompareAt == null ? null : Number(r.wantCompareAt), price: Number(r.variants[0].price),
  }));
  writeFileSync(file, JSON.stringify(out.filter((p) => p.retail > 0)));
  console.log(`${out.length} live products → ${file}`);
  process.exit(0);
}

if (cmd === "restore") {
  const { rows } = JSON.parse(readFileSync(file, "utf8"));
  let done = 0, failed = 0;
  const saved = new Map(); // pid → its row, for products put back to their saved prices
  const pushSaved = (row) => pushVariants(row.gid, variantInputsFor(row.before.map((v) => ({ id: v.id, to: v.price, toCompareAt: v.compareAtPrice ?? null }))));
  await inBatches(rows, WIDTH, async (row) => {
    try {
      // The uplift first, so the next price sync agrees. One already running may still push the raised price: the
      // check at the end puts that right.
      await setUplift(row.pid, row.uplift ?? null);
      const retail = (await db.ref(`products/${row.pid}/retailPrice`).get()).val();
      if (Number(retail) === Number(row.retail)) {
        await pushSaved(row);
        saved.set(row.pid, row);
      } else { // the app price was edited since: today's app price is the right one, not the old website price
        const r = await syncProductPrice(db, graphql, row.pid, { commit: true, source: "web-price restore", now: () => serverNowMs(db) });
        if (!r.ok) throw new Error(r.why);
      }
      done++;
    } catch (e) { failed++; console.error(`  ⚠ ${row.pid}: ${String(e?.message || e)}`); }
  });
  // A price sync that was already running may have pushed the raised price back: the saved price goes up again.
  for (const r of await liveRows()) {
    const row = saved.get(r.pid);
    const live = row && new Map(r.variants.map((v) => [v.id, v]));
    if (!row || row.before.every((v) => !live.has(v.id) || Number(live.get(v.id).price) === Number(v.price))) continue;
    try { await pushSaved(row); } catch (e) { failed++; console.error(`  ⚠ ${r.pid}: ${String(e?.message || e)}`); }
  }
  // With no uplift left, the start date means nothing; the next apply stamps its own.
  if (!failed && rows.every((r) => r.uplift == null)) await setUplift("_from", null);
  console.log(`restored ${done} product(s), ${failed} failed, from ${file}. Run it again if any failed.`);
  process.exit(failed ? 1 : 0);
}

// ── APPLY ────────────────────────────────────────────────────────────────────
const plan = new Map(JSON.parse(readFileSync(file, "utf8")).products.map((p) => [p.pid, p]));
const rows = await liveRows();
const todo = [], skipped = [];
for (const r of rows) {
  const p = plan.get(r.pid);
  if (!p) skipped.push([r.pid, "not in the plan"]);
  else if (p.gid !== r.gid || Number(r.retail) !== p.retail) skipped.push([r.pid, "app price or listing moved since the plan"]);
  else if (!Number.isFinite(p.uplift) || p.uplift < 0 || p.uplift > p.retail) skipped.push([r.pid, `odd uplift ${p.uplift}`]);
  else if ((r.webUplift || 0) !== p.uplift || r.fixes.length) todo.push({ ...r, uplift: p.uplift });
}
console.log(`${rows.length} live products · ${todo.length} to change · ${skipped.length} skipped`);
for (const [pid, why] of skipped.slice(0, 30)) console.log(`  ${pid}: ${why}`);
if (!COMMIT) { console.log("Dry run: nothing written. Add --commit to apply."); process.exit(0); }
if (!todo.length) { console.log("nothing to change."); process.exit(0); }

const dir = join(homedir(), "marathon-rollbacks");
mkdirSync(dir, { recursive: true });
const back = join(dir, `website-prices-${new Date().toISOString().replace(/[:.]/g, "")}.json`);
const before = rows.map((r) => ({ pid: r.pid, gid: r.gid, retail: r.retail ?? null, uplift: r.webUplift ?? null, before: r.variants }));
// Whole file to a temp name, then renamed: a crash never leaves half a rollback file.
const save = () => {
  writeFileSync(`${back}.tmp`, JSON.stringify({ writtenAt: new Date().toISOString(), restore: `node ~/marathon-store-app/scripts/shopify/web-price.mjs restore ${back}`, rows: before }));
  renameSync(`${back}.tmp`, back);
};
save();
const check = JSON.parse(readFileSync(back, "utf8"));
const variants = check.rows.reduce((n, r) => n + r.before.filter((v) => v.id && Number(v.price) >= 0).length, 0);
if (check.rows.length !== rows.length || variants !== rows.reduce((n, r) => n + r.variants.length, 0)) throw new Error(`rollback file ${back} did not read back complete: nothing written`);
console.log(`rollback file: ${back} (${check.rows.length} products, ${variants} variants)`);

const rowOf = new Map(before.map((b) => [b.pid, b]));
let changed = 0, failed = 0, done = 0;
await inBatches(todo, WIDTH, async (r) => {
  try {
    // The app price again, right before the write: an edit since the plan leaves this product alone.
    const now = (await db.ref(`products/${r.pid}/retailPrice`).get()).val();
    if (Number(now) !== Number(r.retail)) { failed++; console.error(`  ⚠ ${r.pid}: app price moved to R${now} since the plan, left as it is`); return; }
    await setUplift(r.pid, r.uplift || null);
    let checkpointed = true;
    const res = await syncProductPrice(db, graphql, r.pid, {
      commit: true, source: "web-price", now: () => serverNowMs(db),
      // The exact prices this write replaces go into the rollback file first; if that fails, the write does not happen.
      beforeWrite: async ({ gid, before: vs }) => {
        checkpointed = false;
        if (gid !== r.gid) throw new Error("listing moved since the plan");
        rowOf.get(r.pid).before = vs;
        save();
        checkpointed = true;
      },
    }).catch(async (e) => {
      // The rollback row was not saved, so nothing was written to Shopify: the uplift goes back too.
      if (!checkpointed) await setUplift(r.pid, r.webUplift ?? null);
      throw e;
    });
    if (res.changed) changed++;
    else if (!res.ok) { failed++; console.error(`  ⚠ ${r.pid}: ${res.why}`); }
  } catch (e) { failed++; console.error(`  ⚠ ${r.pid}: ${String(e?.message || e)}`); }
  if (++done % 200 === 0) console.log(`  … ${done}/${todo.length}`);
});
// Stamped once, after the prices are up: an order placed in between counts as an old one.
const from = db.ref(`${WEB_UPLIFT_PATH}/_from`);
if (!(await from.get()).val()) await from.set(await serverNowMs(db));
const after = (await liveRows()).filter((r) => r.fixes.length);
console.log(`\n${changed} product(s) re-priced on the website · ${failed} failed · ${after.length} still differ on a fresh read`);
console.log(`RESTORE: node ~/marathon-store-app/scripts/shopify/web-price.mjs restore ${back}`);
process.exit(failed || after.length ? 1 : 0);
