// node scripts/diag/bundle-list.mjs [n]: what the FIRST load carries, file by file, minified (esbuild; no files written, no network).
// "First load" = everything main.jsx reaches by plain imports. Files behind import() are listed apart, by the size they add.
import { build } from "esbuild"; import path from "node:path"; import { fileURLToPath } from "node:url"; import { gzipSync } from "node:zlib";
const root = fileURLToPath(new URL("../../", import.meta.url)), n = Number(process.argv[2]) || 60;
const r = await build({
  absWorkingDir: root, entryPoints: ["src/main.jsx"], bundle: true, splitting: true, format: "esm", outdir: "/nowhere", write: false, metafile: true, minify: true, keepNames: true, jsx: "automatic", target: "es2020", logLevel: "error",
  loader: { ".png": "file", ".jpg": "file", ".webp": "file", ".svg": "file", ".woff2": "file", ".mp3": "file", ".mp4": "file" }, external: ["/fonts/*", "/assets/*", "/icons/*", "/hero/*"],
  define: { __BUILD_VERSION__: '"x"', "import.meta.env": '{"MODE":"production","PROD":true,"DEV":false}', "process.env.NODE_ENV": '"production"' },
});
const outs = r.metafile.outputs, entry = Object.keys(outs).find((k) => outs[k].entryPoint === "src/main.jsx");
const first = new Set(); const walk = (k) => { if (!outs[k] || first.has(k)) return; first.add(k); for (const i of outs[k].imports) if (i.kind === "import-statement") walk(i.path); }; walk(entry);
const css = Object.keys(outs).filter((k) => k.endsWith(".css")), kb = (b) => (b / 1024).toFixed(1).padStart(8) + " KB", mods = new Map();
for (const k of first) for (const [m, v] of Object.entries(outs[k].inputs)) mods.set(m, (mods.get(m) || 0) + v.bytesInOutput);
const pkg = (m) => { const i = m.lastIndexOf("node_modules/"); if (i < 0) return null; const p = m.slice(i + 13).split("/"); return p[0][0] === "@" ? p.slice(0, 2).join("/") : p[0]; };
const libs = new Map(); let app = 0; for (const [m, b] of mods) { const p = pkg(m); if (p) libs.set(p, (libs.get(p) || 0) + b); else app += b; }
const gz = (ks) => r.outputFiles.filter((f) => ks.some((k) => f.path.endsWith("/" + path.basename(k)))).reduce((s, f) => s + gzipSync(f.contents).length, 0);
const top = (es, c = n) => [...es].sort((a, b) => b[1] - a[1]).slice(0, c).map(([m, b]) => `${kb(b)}  ${m}`).join("\n");
console.log(`FIRST LOAD js ${kb([...first].reduce((s, k) => s + outs[k].bytes, 0))} (gzip ${kb(gz([...first]))}) = app ${kb(app)} + libraries ${kb([...libs.values()].reduce((a, b) => a + b, 0))}`);
console.log(`css ${css.map((k) => `${path.basename(k)} ${kb(outs[k].bytes)}`).join(", ")}\n\nLIBRARIES\n${top(libs, 30)}\n\nOUR FILES\n${top([...mods].filter(([m]) => !pkg(m)))}`);
console.log("\nON DEMAND (own size)\n" + top(Object.keys(outs).filter((k) => k.endsWith(".js") && !first.has(k)).map((k) => [outs[k].entryPoint || `${path.basename(k)} (shared)`, outs[k].bytes]), 60));
