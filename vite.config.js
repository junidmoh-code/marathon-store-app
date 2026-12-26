import { defineConfig, configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";
import { linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { packCardList } from "./src/utils/cardPhotoPath.js";
import { keepTopNames } from "./scripts/keepTopNames.mjs";
import { retainPreviousAssets } from "./scripts/retainPreviousAssets.mjs";

// Build identity for the auto-update checker: the git sha names the code, the
// timestamp distinguishes rebuilds of the same sha. The SAME value is baked
// into the bundle (__BUILD_VERSION__) and emitted as /version.json — a running
// tab polls the json and compares it against its baked-in copy
// (src/update/updateChecker.js). Mirrors the marathon-pos-app setup.
function gitSha() {
  try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "nogit"; }
}
const buildVersion = `${gitSha()}.${Date.now()}`;

function emitVersionJson() {
  return {
    name: "emit-version-json",
    apply: "build",
    writeBundle(options) {
      writeFileSync(
        resolve(options.dir ?? "dist", "version.json"),
        JSON.stringify({ version: buildVersion, builtAt: new Date().toISOString() }),
      );
    },
  };
}

// CI only: carry the previous releases' hashed files into this build so a phone on an older page is not stranded.
function retainAssets() {
  return {
    name: "retain-previous-assets",
    apply: "build",
    async writeBundle(options) {
      if (!process.env.CI) return;
      const r = await retainPreviousAssets({ dist: options.dir ?? "dist", log: (m) => console.warn("[retain]", m) });
      console.log("[retain] kept", r.kept, "older files", r.reason || "");
    },
  };
}

// The sky preview and its phone apps only: SKY_CARDS names the folder of small photos made by scripts/thumbs/card-photos.mjs.
// Unset (every other build, the live site's too) = nothing is added. SKY_CARDS_LIST_ONLY=1 = the list without the photos.
function skyCards() {
  return {
    name: "sky-cards",
    apply: "build",
    writeBundle(options) {
      const from = process.env.SKY_CARDS;
      if (!from) return;
      const to = resolve(options.dir ?? "dist", "cards");
      mkdirSync(to, { recursive: true });
      const list = readFileSync(resolve(from, "index.json"), "utf8");   // the list first: every name in it has its file already
      const listed = Object.entries(JSON.parse(list).cards).map(([id, tag]) => `${id}.${tag}.webp`);
      if (!process.env.SKY_CARDS_LIST_ONLY) {
        const there = new Set(readdirSync(from));
        for (const f of listed) { if (!there.has(f)) throw new Error(`small photo missing: ${f}`); linkSync(resolve(from, f), resolve(to, f));   /* a link, not a copy: 214 MB on a full disk */ }
      }
      writeFileSync(resolve(to, "index.json"), JSON.stringify(packCardList(JSON.parse(list).cards)));   // the short form: under half on the line
      console.log("[sky-cards]", listed.length, process.env.SKY_CARDS_LIST_ONLY ? "names" : "photos");
    },
  };
}

export default defineConfig({
  plugins: [react(), keepTopNames(), emitVersionJson(), retainAssets(), skyCards()],
  define: {
    __BUILD_VERSION__: JSON.stringify(buildVersion),
    // The stores' checkers' sign-in (src/checkers/open.js): a salted hash, only for the phone apps, set by mobile-sky/scripts/build-web.sh.
    __SKY_CHECKERS__: JSON.stringify(process.env.SKY_CHECKERS || ""),
    // NO API KEY IS BAKED INTO THIS BUNDLE, and none may be added. The photo
    // cleanup action used to define __GEMINI_API_KEY__ here from the build
    // machine's env, which put a spendable Google key in front of anyone who
    // viewed the site's JavaScript. Every paid image call now lives in a Cloud
    // Function (generateProductPhotos in functions/index.js) holding the key as
    // a Cloud Functions secret the build never sees. A `define` is a public
    // string — treat every entry here as published.
    // Pinned by src/noBakedKeys.test.js.
  },
  // ── CRASH REPORTS KEEP READABLE NAMES ──────────────────────────────────────
  // Without names the production stack for the Social outage read
  // "null is not an object (evaluating 's.some')" inside a component minified
  // to a single letter. Every component and top-level function therefore keeps
  // its name (scripts/keepTopNames.mjs), so a stack in AppErrorBoundary names
  // PostRow and Queue. NOT esbuild.keepNames: that also wraps every function a
  // component makes while drawing, on every draw. Deliberately NOT sourcemaps:
  // those would publish the whole source next to a bundle served to the public.
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        // THE LIBRARIES GET A FILE OF THEIR OWN. They change only when a
        // dependency is upgraded, and this app is deployed several times a
        // day: in one file with the app's code, every deploy made every phone
        // download React and Firebase again. In their own file — named by its content, cached for
        // good — a deploy re-downloads the app's code only. Loaded up front in
        // parallel with it, exactly as before; nothing is fetched later.
        // Named packages only: anything else from node_modules (the 3 MB HEIC
        // converter above all) stays where its own import() put it. So do the
        // barcode reader (utils/scannerLib.js) and web push: only a scan, or a
        // phone that has allowed notifications, needs them.
        manualChunks(id) {
          if (/[\\/]@?firebase[\\/](messaging|installations)[\\/]/.test(id)) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|firebase|@firebase|fuse\.js|idb)[\\/]/.test(id)) return "vendor";
          return undefined;
        },
      },
    },
  },
  test: {
    // The Cloud Functions suite (functions/) uses node:test and runs via
    // `node --test` from functions/ — exclude it from vitest, which can't run it.
    exclude: [...configDefaults.exclude, "functions/**"],
  },
});
