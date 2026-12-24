// Perf harness build: the REAL app (src/main.jsx and everything under it), in
// production mode, with every firebase entry point swapped for a fake over a
// made-up dataset. Local only; never deployed.
//   PERF_OUT=<dir> npx vite build --config scripts/diag/perf/vite.config.mjs
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "url";
import path from "path";
const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, "../../..");
const SRC = path.join(ROOT, "src");
export default defineConfig({
  root: ROOT,
  plugins: [react(), {
    name: "perf-fakes",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "firebase/database") return path.join(here, "fakeDb.js");
      if (/^firebase\/(app|auth|functions|storage|messaging|analytics)$/.test(source)) return path.join(here, "fakeFirebase.js");
      if (!importer || !source.startsWith(".")) return null;
      const abs = path.resolve(path.dirname(importer), source);
      if (abs === path.join(SRC, "firebase") || abs === path.join(SRC, "firebase.js")) return path.join(here, "fakeFirebase.js");
      return null;
    },
    transformIndexHtml: { order: "pre", handler(html) {
      if (!html.includes('src="/src/main.jsx"')) throw new Error("perf harness: index.html no longer names /src/main.jsx");
      return html.replace('src="/src/main.jsx"', 'src="/scripts/diag/perf/entry.jsx"');
    } },
  }],
  define: { __BUILD_VERSION__: JSON.stringify("perf-harness") },
  esbuild: { keepNames: true },
  build: { outDir: process.env.PERF_OUT || path.join(here, "dist"), emptyOutDir: true, chunkSizeWarningLimit: 99999, minify: process.env.PERF_NOMINIFY ? false : "esbuild" },
  logLevel: "warn",
});
