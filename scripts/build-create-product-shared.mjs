// Bundles src/createProduct/createProductCore.js (and the pure modules it
// imports) into ONE CommonJS file the createProduct Cloud Function requires:
//
//     node scripts/build-create-product-shared.mjs          # write it
//     node scripts/build-create-product-shared.mjs --check  # exit 1 if stale
//
// A function deploy ships only functions/, so the function cannot import from
// src/. Copying the logic by hand would be a second version that drifts; this
// is the SAME source, compiled. src/createProduct/sharedBundle.test.js runs the
// check in the suite, so a change to the core that is not rebuilt fails CI.
import { build } from "esbuild";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = path.join(ROOT, "src/createProduct/createProductCore.js");
export const OUT = path.join(ROOT, "functions/createProduct/shared.generated.cjs");

const BANNER = `// GENERATED — DO NOT EDIT. Source: src/createProduct/createProductCore.js
// Rebuild: node scripts/build-create-product-shared.mjs
// (src/createProduct/sharedBundle.test.js fails if this file is stale.)
"use strict";`;

export async function bundleText() {
  const res = await build({
    entryPoints: [ENTRY], bundle: true, write: false, platform: "node", format: "cjs", target: "node20",
    legalComments: "none", charset: "utf8", logLevel: "silent", absWorkingDir: ROOT,
    banner: { js: BANNER },
  });
  // esbuild writes each module's path in a comment; they are repo-relative
  // (absWorkingDir), so the output is the same on every machine.
  return res.outputFiles[0].text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = await bundleText();
  if (process.argv.includes("--check")) {
    const have = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
    if (have !== text) { console.error("functions/createProduct/shared.generated.cjs is STALE — run: node scripts/build-create-product-shared.mjs"); process.exit(1); }
    console.log("shared.generated.cjs is up to date");
  } else {
    writeFileSync(OUT, text);
    console.log(`wrote ${path.relative(ROOT, OUT)} (${text.length} bytes)`);
  }
}
