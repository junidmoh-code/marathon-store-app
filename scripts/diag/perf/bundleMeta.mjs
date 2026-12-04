// What the main bundle is made of, by folder / package (esbuild's own
// accounting; nothing is written). Run from the repo root:
//     node scripts/diag/perf/bundleMeta.mjs
import { build } from "esbuild";

const dataurl = Object.fromEntries([".png", ".svg", ".jpg", ".jpeg", ".webp", ".woff2", ".woff", ".mp3", ".wav", ".gif"].map((e) => [e, "dataurl"]));
const r = await build({
  entryPoints: ["src/main.jsx"], bundle: true, minify: true, write: false, metafile: true, format: "esm",
  outdir: "meta-out", splitting: true, logLevel: "silent",
  loader: { ...dataurl, ".css": "empty", ".json": "json" },
  define: { "import.meta.env.MODE": '"production"', "import.meta.env.DEV": "false", "import.meta.env.PROD": "true", "import.meta.env": "{}" },
}).catch((e) => { console.error((e.errors || [e]).slice(0, 5)); process.exit(1); });

const outs = Object.entries(r.metafile.outputs).filter(([k]) => k.endsWith(".js")).sort((a, b) => b[1].bytes - a[1].bytes);
for (const [k, o] of outs.slice(0, 8)) console.log(k, `${Math.round(o.bytes / 1024)} kB`);
const groups = {};
for (const [inp, v] of Object.entries(outs[0][1].inputs)) {
  const parts = inp.split("/");
  const g = inp.startsWith("node_modules/") ? `nm:${parts.slice(1, parts[1].startsWith("@") ? 3 : 2).join("/")}` : parts.slice(0, 3).join("/");
  groups[g] = (groups[g] || 0) + v.bytesInOutput;
}
console.log("\nmain chunk, by source:");
for (const [g, b] of Object.entries(groups).sort((a, b) => b[1] - a[1]).slice(0, Number(process.argv[2]) || 40)) console.log(String(Math.round(b / 1024)).padStart(6), "kB", g);
