#!/usr/bin/env node
// Jamie's stock-in from Junid's own WhatsApp line (functions/lib/jamie-stockin.cjs).
// Called by marathon-dm-agent (src/jimmy/stockIn.js) from this checkout, only after
// it has checked in code that the message came from Junid's number. Prints ONE JSON line.
//
//   node scripts/jamie/stock-in.mjs in     --spec '<json>'            (or --spec-file f.json)
//   node scripts/jamie/stock-in.mjs price  --product p… [--stock 450] [--retail 899] [--ref jsi…]
//   node scripts/jamie/stock-in.mjs undo   --ref jsi…
//   node scripts/jamie/stock-in.mjs code   --code GA-2100-1A1          (who holds this style code)
//   node scripts/jamie/stock-in.mjs ref    <part> <part>…              (a stable ref for these parts)
//   node scripts/jamie/stock-in.mjs cats                               (the live categories: key, label, sizes)
//   node scripts/jamie/stock-in.mjs locs                               (the live locations: id, label)
//
// spec: { ref, location, qtys:{size:n}, productId? | create:{ name, categoryKey, sizeRun?, styleCode?,
//         codeSource?, codeUrl?, stockPrice?, retailPrice? }, photoPath?, by, source? }
//
// Exit 0 with the result (read `ok`); exit 1 with { error } (a read or write failed; running it
// again with the same ref is safe: the product key and every movement id are fixed by the ref).
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, "..", "..", "functions", "package.json"));
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] ?? null : null;
};
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

let admin = null;
try {
  const lib = require("./lib/jamie-stockin.cjs");
  const cmd = process.argv[2];
  if (cmd === "ref") { out({ ref: lib.refFor(...process.argv.slice(3)) }); process.exit(0); }
  admin = require("firebase-admin");
  const keyFile = process.env.MARATHON_SA_KEY || path.join(process.env.HOME || "", ".config", "marathon", "shopify-reconciler-sa.json");
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(require(keyFile)), databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app", storageBucket: lib.BUCKET_NAME });
  }
  const db = admin.database();
  const now = () => Date.now();
  let res;
  if (cmd === "in") {
    const spec = arg("spec") ? JSON.parse(arg("spec")) : JSON.parse(fs.readFileSync(arg("spec-file"), "utf8"));
    let sharp = null;
    try { sharp = require("sharp"); } catch { /* photo goes up as sent */ }
    const { createProductAs } = require("./createProduct/createProduct.js");
    res = await lib.stockIn(spec, { db, bucket: admin.storage().bucket(), sharp, now, createProductAs });
  } else if (cmd === "price") {
    res = await lib.fillMissingPrice({ db, now }, { productId: arg("product"), stockPrice: arg("stock"), retailPrice: arg("retail"), ref: arg("ref"), by: arg("by") || "jamie" });
  } else if (cmd === "undo") {
    res = await lib.undoStockIn({ db, now }, arg("ref"), { by: arg("by") || "jamie" });
  } else if (cmd === "cats") {
    const cats = (await db.ref("settings/productTaxonomy/cats").once("value")).val() || {};
    res = { ok: true, cats: Object.values(cats).filter((c) => c && c.active !== false && c.legacy).map((c) => ({ key: c.key, label: c.label, sizes: c.sizes || [] })) };
  } else if (cmd === "locs") {
    const locs = (await db.ref("locations").once("value")).val() || {};
    res = { ok: true, locations: Object.values(locs).filter((l) => l && l.active !== false && l.id !== "in_transit").map((l) => ({ id: l.id, label: l.label, kind: l.kind })) };
  } else if (cmd === "code") {
    res = { ok: true, holder: await lib.findByStyleCode(db, arg("code")) };
  } else {
    throw new Error("usage: stock-in.mjs in|price|undo|code|ref …");
  }
  out(res);
  await admin.app().delete().catch(() => {});
  process.exit(0);
} catch (err) {
  out({ error: String(err?.message || err).slice(0, 400) });
  await admin?.app?.().delete().catch(() => {});
  process.exit(1);
}
