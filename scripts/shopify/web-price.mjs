// ── WEBSITE PRICES: the uplift the website adds to the app price ─────────────
//
//   node scripts/shopify/web-price.mjs snapshot <out.json>      every live product: app, stock and website price (read-only)
//   node scripts/shopify/web-price.mjs apply <rule.json>        dry run: what would change
//   node scripts/shopify/web-price.mjs apply <rule.json> --commit
//   node scripts/shopify/web-price.mjs restore <rollback.json>  put every variant's old price back (ONE command)
//
// <rule.json> is written by marathon-finance (bin/web-pricing.mjs):
// { rule: { base, share, feePct, roundTo, noStockPct, hold: { pid: true } } }
// (priceSync.mjs ruleUplift). Once applied it lives at /shopify_web_uplift/_rule and
// every product is priced by it: when listed, and when its app or stock price changes.
//
// /shopify_web_uplift/_from (ms) is when the uplifts went live: Jamie prices swaps
// on older orders at the app price they paid (marathon-dm-agent webPrice.js).
//
// WRITES: /shopify_web_uplift and Shopify variant prices. NEVER /products:
// the till's retailPrice and the stock price cannot be changed from here.
// Before the first write, apply saves EVERY live variant's price and RRP to
// ~/marathon-rollbacks and reads the file back; if that fails nothing is written.
import { createRequire } from "module";
import { mkdirSync, writeFileSync, readFileSync, renameSync } from "fs";
import { homedir } from "os";
import { join } from "path";
import { graphql } from "./client.mjs";
import { comparePrices, syncProductPrice, inBatches, variantInputsFor, validRule, readWebRule, WEB_UPLIFT_PATH } from "./priceSync.mjs";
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

async function liveRows(rule) {
  const snap = await db.ref("shopify_publish").orderByChild("state").equalTo("live").get();
  const pids = Object.entries(snap.val() || {}).filter(([, n]) => n?.liveState === "on").map(([pid]) => pid).sort();
  return (await comparePrices(db, graphql, pids, { rule, log: (l) => console.error(l) })).filter((r) => r.gid && r.variants?.length);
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
  const { rows, rule = null } = JSON.parse(readFileSync(file, "utf8"));
  let done = 0, failed = 0;
  // The rule first: with it still on, the next price sync would raise everything again.
  await setUplift("_rule", rule);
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
  // Listed since the file was saved: no old price to go back to, so it goes to the price it has without the rule.
  if (!rule) {
    const known = new Set(rows.map((r) => r.pid));
    for (const r of (await liveRows()).filter((x) => !known.has(x.pid) && x.webUplift)) {
      try {
        await setUplift(r.pid, null);
        await syncProductPrice(db, graphql, r.pid, { commit: true, source: "web-price restore", now: () => serverNowMs(db) });
      } catch (e) { failed++; console.error(`  ⚠ ${r.pid}: ${String(e?.message || e)}`); }
    }
  }
  // With no uplift left, the start date means nothing; the next apply stamps its own.
  if (!failed && rows.every((r) => r.uplift == null)) await setUplift("_from", null);
  console.log(`restored ${done} product(s), ${failed} failed, from ${file}. Run it again if any failed.`);
  process.exit(failed ? 1 : 0);
}

// ── APPLY ────────────────────────────────────────────────────────────────────
const rule = validRule(JSON.parse(readFileSync(file, "utf8")).rule);
if (!rule) { console.error("not a usable rule"); process.exit(2); }
const oldRule = await readWebRule(db);
const rows = await liveRows(rule);
const todo = rows.filter((r) => r.fixes.length || (r.webUplift || 0) !== r.uplift);
const money = todo.filter((r) => r.fixes.some((f) => f.to != null && Number(f.from) !== Number(f.to)));
console.log(`${rows.length} live products · ${money.length} website prices to change · ${todo.length - money.length} other`);
for (const r of [...money].sort((a, b) => Math.abs(b.want - b.variants[0].price) - Math.abs(a.want - a.variants[0].price)).slice(0, 25))
  console.log(`  ${r.pid}: app R${r.retail}, stock price R${r.trade ?? "?"}, website R${r.variants[0].price} → R${r.want}`);
if (!COMMIT) { console.log("Dry run: nothing written. Add --commit to apply."); process.exit(0); }

const dir = join(homedir(), "marathon-rollbacks");
mkdirSync(dir, { recursive: true });
const back = join(dir, `website-prices-${new Date().toISOString().replace(/[:.]/g, "")}.json`);
const before = rows.map((r) => ({ pid: r.pid, gid: r.gid, retail: r.retail ?? null, uplift: r.webUplift ?? null, before: r.variants }));
// Whole file to a temp name, then renamed: a crash never leaves half a rollback file.
const save = () => {
  writeFileSync(`${back}.tmp`, JSON.stringify({ writtenAt: new Date().toISOString(), restore: `node ~/marathon-store-app/scripts/shopify/web-price.mjs restore ${back}`, rule: oldRule, rows: before }));
  renameSync(`${back}.tmp`, back);
};
save();
const check = JSON.parse(readFileSync(back, "utf8"));
const variants = check.rows.reduce((n, r) => n + r.before.filter((v) => v.id && Number(v.price) >= 0).length, 0);
if (check.rows.length !== rows.length || variants !== rows.reduce((n, r) => n + r.variants.length, 0)) throw new Error(`rollback file ${back} did not read back complete: nothing written`);
console.log(`rollback file: ${back} (${check.rows.length} products, ${variants} variants)`);

// Stamped once, before the first raised price, so no order can be priced at one and read as an older one.
const from = db.ref(`${WEB_UPLIFT_PATH}/_from`);
if (!(await from.get()).val()) await from.set(await serverNowMs(db));
await setUplift("_rule", rule);
const rowOf = new Map(before.map((b) => [b.pid, b]));
let changed = 0, failed = 0, done = 0;
await inBatches(todo, WIDTH, async (r) => {
  try {
    const res = await syncProductPrice(db, graphql, r.pid, {
      commit: true, source: "web-price", now: () => serverNowMs(db),
      // The exact prices this write replaces go into the rollback file first; if that fails, the write does not happen.
      beforeWrite: async ({ gid, before: vs }) => { Object.assign(rowOf.get(r.pid), { gid, before: vs }); save(); },
    });
    if (res.changed) changed++;
    else if (!res.ok) { failed++; console.error(`  ⚠ ${r.pid}: ${res.why}`); }
  } catch (e) { failed++; console.error(`  ⚠ ${r.pid}: ${String(e?.message || e)}`); }
  if (++done % 200 === 0) console.log(`  … ${done}/${todo.length}`);
});
const after = (await liveRows()).filter((r) => r.fixes.length);
console.log(`\n${changed} product(s) re-priced on the website · ${failed} failed · ${after.length} still differ on a fresh read`);
for (const r of after.slice(0, 20)) console.log(`  ${r.pid}: website R${r.variants[0].price}, want R${r.want}`);
console.log(`RESTORE: node ~/marathon-store-app/scripts/shopify/web-price.mjs restore ${back}`);
process.exit(failed ? 1 : 0);
