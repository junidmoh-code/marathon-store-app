// Bundles src/components/stock/displayAutoShared.js (the app's own wall-walk
// order shape, open-request / open-row rules, footwear rule and order
// numbering) into CommonJS for functions/displayOnArrival, so the server raise
// builds EXACTLY the request the "Not on the wall" button builds.
//   node scripts/build-display-auto-shared.mjs
// displayAutoShared.test.js fails when the generated file is stale or pulls in firebase.
import { build } from "esbuild";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENTRY = path.join(ROOT, "src/components/stock/displayAutoShared.js");
export const OUT = path.join(ROOT, "functions/displayOnArrival/shared.generated.cjs");

export async function bundleText() {
  const res = await build({
    entryPoints: [ENTRY], bundle: true, write: false, platform: "node", format: "cjs", target: "node20",
    legalComments: "none", charset: "utf8", logLevel: "silent", absWorkingDir: ROOT,
    external: ["firebase", "firebase/*", "react"],
    banner: { js: `// GENERATED — DO NOT EDIT. Source: src/components/stock/displayAutoShared.js (node scripts/build-display-auto-shared.mjs)\n"use strict";` },
  });
  return res.outputFiles[0].text;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(OUT, await bundleText());
  console.log(`wrote ${path.relative(ROOT, OUT)}`);
}
