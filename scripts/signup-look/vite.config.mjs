// The separate address for looking at the sign-up screens: <preview link>/signup-preview/. Built on its own, after the
// app, into the app's folder; the app's own files stay byte for byte the same, and the live site does not get it.
//   npx vite build --config scripts/signup-look/vite.config.mjs          (LOOK_OUT = the app's built folder, else dist)
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const HERE = fileURLToPath(new URL("./", import.meta.url)), REPO = resolve(HERE, "../..");
// It must stay unable to reach anything: a build that pulls in firebase stops here.
const noFirebase = { name: "no-firebase", resolveId(id) { if (/^@?firebase(\/|$)|\/firebase(\.js)?$/.test(id)) throw new Error("the look-only page may not import firebase"); return null; } };
export default defineConfig({
  root: HERE, base: "/signup-preview/", publicDir: false, plugins: [noFirebase, react()], logLevel: "error",
  build: { outDir: resolve(REPO, process.env.LOOK_OUT || "dist", "signup-preview"), emptyOutDir: true },
});
