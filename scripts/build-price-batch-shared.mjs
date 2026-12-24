// Bundles src/utils/priceBatch.js (THE price-batch core every app price write
// uses) into CommonJS for Cloud Functions, so the server-side special revert
// writes the exact same atomic price + history update as the app — no second
// price writer. Run after editing priceBatch.js:
//   node scripts/build-price-batch-shared.mjs
// priceBatchShared.test.js fails when the generated file is stale.
import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = path.join(ROOT, "src/utils/priceBatch.js");
export const OUT = path.join(ROOT, "functions/specialRevert/priceBatch.generated.cjs");

export async function bundleText() {
  const res = await build({
    entryPoints: [ENTRY], bundle: true, write: false, platform: "node", format: "cjs", target: "node20",
    legalComments: "none", charset: "utf8", logLevel: "silent", absWorkingDir: ROOT,
    banner: { js: `// GENERATED — DO NOT EDIT. Source: src/utils/priceBatch.js (node scripts/build-price-batch-shared.mjs)\n"use strict";` },
  });
  return res.outputFiles[0].text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, await bundleText());
  console.log(`wrote ${path.relative(ROOT, OUT)}`);
}
