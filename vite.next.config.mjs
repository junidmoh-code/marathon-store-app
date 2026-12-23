// The PREVIEW build of the new app (S145-REDESIGN): both apps in one folder of
// their own. The link itself opens the new app; /old.html is the app staff use
// today. `npm run build` and everything production's hosting uses are untouched.
//   npx vite build --config vite.next.config.mjs
import { mergeConfig } from "vite";
import base from "./vite.config.js";
const twoDoors = { name: "two-doors", enforce: "post", generateBundle(_, bundle) {
  const old = bundle["index.html"], next = bundle["new.html"]; if (!old || !next) throw new Error("both pages are needed");
  delete bundle["index.html"]; delete bundle["new.html"];
  this.emitFile({ type: "asset", fileName: "old.html", source: old.source }); this.emitFile({ type: "asset", fileName: "index.html", source: next.source });
} };
export default mergeConfig(base, { plugins: [twoDoors], build: { outDir: process.env.NEXT_OUT || "dist-next", emptyOutDir: true, rollupOptions: { input: { index: "index.html", next: "new.html" } } } });
