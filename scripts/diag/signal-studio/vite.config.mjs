// The REAL app with every firebase entry point swapped for the fakes beside this file.
// For QA and screenshots only: it cannot reach the live project, and is never deployed.
//   npx vite build --config scripts/diag/signal-studio/vite.config.mjs
import { defineConfig } from "vite"; import react from "@vitejs/plugin-react"; import { fileURLToPath } from "node:url";
const H = fileURLToPath(new URL("./", import.meta.url));
const SRC = process.env.QA_SRC || fileURLToPath(new URL("../../../", import.meta.url));
export default defineConfig({
  root: SRC, plugins: [react()], logLevel: "error",
  resolve: { alias: ["app", "auth", "database", "functions", "storage", "messaging"].map((m) => ({ find: `firebase/${m}`, replacement: `${H}${m}.js` })) },
  ...(process.env.QA_NAMES ? { esbuild: { keepNames: true } } : {}),
  define: { __BUILD_VERSION__: JSON.stringify("qa.0"), __SKY_CHECKERS__: JSON.stringify(process.env.SKY_CHECKERS || "") },
  build: { outDir: process.env.QA_OUT || "/tmp/s145-qa", emptyOutDir: true, minify: !!process.env.QA_MIN },
});
