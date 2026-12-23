// The PREVIEW build of the new app (S145-REDESIGN): both apps in one folder of
// their own. The link itself opens the new app; /old.html is the app staff use
// today. `npm run build` and everything production's hosting uses are untouched.
//   npx vite build --config vite.next.config.mjs
import fs from "node:fs";
import { mergeConfig } from "vite";
import base from "./vite.config.js";
const twoDoors = { name: "two-doors", enforce: "post", generateBundle(_, bundle) {
  const old = bundle["index.html"], next = bundle["new.html"]; if (!old || !next) throw new Error("both pages are needed");
  delete bundle["index.html"]; delete bundle["new.html"];
  this.emitFile({ type: "asset", fileName: "old.html", source: old.source }); this.emitFile({ type: "asset", fileName: "index.html", source: next.source });
} };
// The before/after pictures (made-up data, no sign-in): /before-after/index.html, on the preview only.
const PICS = "docs/newapp/before-after";
const pictures = { name: "before-after", generateBundle() { if (fs.existsSync(PICS)) for (const f of fs.readdirSync(PICS, { recursive: true })) if (/\.(html|webp)$/.test(f)) this.emitFile({ type: "asset", fileName: `before-after/${f}`, source: fs.readFileSync(`${PICS}/${f}`) }); } };
// The test switch must never reach the shop's live data (src/next/writes.js): a preview build that holds it does not finish.
const noTestSwitch = { name: "no-test-switch", enforce: "post", generateBundle(_, bundle) {
  for (const f of Object.values(bundle)) if (String(f.code ?? "").includes("S145-MADE-UP-DATA-BUILD")) throw new Error("the made-up-data switch is in the preview files: " + f.fileName);
} };
export default mergeConfig(base, { define: { __MADE_UP_DATA__: "false" }, plugins: [twoDoors, pictures, noTestSwitch], build: { outDir: process.env.NEXT_OUT || "dist-next", emptyOutDir: true, rollupOptions: { input: { index: "index.html", next: "new.html" } } } });
