// THE MADE-UP SHOP FOR THE STORES' CHECKERS (README.md): the same app built a second time, into web/checkers beside the real one,
// with Firebase swapped for the local stand-ins. Run by mobile-sky/scripts/build-web.sh after the real app; never on its own, never for the web.
import { defineConfig } from "vite"; import react from "@vitejs/plugin-react"; import { fileURLToPath } from "node:url"; import { readFileSync } from "node:fs"; import { createHash } from "node:crypto";
import { keepTopNames } from "../../scripts/keepTopNames.mjs";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const HERE = at("./"), REPO = at("../../"), FAKES = at("../../scripts/diag/signal-studio/"), WEB = process.env.SKY_WEB || at("../web");
const sha = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const swap = (s, from, to) => { if (!s.includes(from)) throw new Error(`checkers: index.html has no ${from}`); return s.replace(from, () => to); };

// The app's own page, with the wall first, the line, and a policy that lets it reach its own files and nothing else.
function page() {
  const wall = readFileSync(`${HERE}wall.js`, "utf8");
  let h = readFileSync(`${REPO}index.html`, "utf8");
  h = swap(h, 'src="/src/main.jsx"', 'src="./main.js"'); h = swap(h, '<link rel="manifest" href="/manifest.json" />', "");
  h = swap(h, "</head>", `<style>:root{--checkers-top:calc(env(safe-area-inset-top,0px) + 20px)}
#checkers-line{position:fixed;top:0;left:0;right:0;z-index:2147483646;box-sizing:border-box;height:var(--checkers-top);padding-top:env(safe-area-inset-top,0px);background:#7a3e00;color:#fff;font:600 12px/20px Urbanist,system-ui,sans-serif;text-align:center;white-space:nowrap;overflow:hidden;pointer-events:none}
#checkers-note{position:fixed;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 90px);z-index:2147483646;padding:12px 16px;border-radius:14px;background:#7a3e00;color:#fff;font:600 14px/1.4 Urbanist,system-ui,sans-serif;text-align:center}
#checkers-note[hidden]{display:none}</style></head>`);
  const inline = [...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  // marathonsky: is the iPhone app's own address (AppFiles.swift): only that app answers it, with its own files.
  const own = "'self' marathonsky:";
  const csp = `default-src 'none'; script-src ${own} 'wasm-unsafe-eval' ${[wall, ...inline].map(sha).join(" ")}; style-src ${own} 'unsafe-inline'; img-src ${own} data: blob:; font-src ${own} data:; media-src ${own} data: blob:; connect-src ${own} data: blob:; worker-src ${own} blob:; frame-src ${own} blob:; form-action 'none'; base-uri 'none'`;
  return swap(h, '<meta charset="UTF-8" />', `<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="${csp}" /><script>${wall}</script>`);
}

// Words and addresses that belong to the real shop are taken out of the code this build uses. The source is not changed.
const WORDS = [
  [/env\(safe-area-inset-top(?:, ?0px)?\)/g, "var(--checkers-top)", /\.(css|jsx?)$/],
  [/https:\/\/europe-west1-(?:marathon-club|\$\{app\.options\.projectId\})\.cloudfunctions\.net/g, "https://made-up.invalid"],
  [/https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/marathon-club\.firebasestorage\.app\/o\/qa-made-up%2F\$\{n\}\.jpg\?alt=media/g, "/icons/icon-192-sky.png", /signal-studio\/more\.js$/],
  [/<link [^>]*https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*\/>/g, "{null}", /\.jsx$/],   // the TV boards' web fonts: the made-up shop asks nobody
  [/firebasestorage\\*\.googleapis\\*\.com|fonts\.googleapis\.com|fonts\.gstatic\.com|marathon-pos\.web\.app|marathon-club\.web\.app|marathon-club\.firebasestorage\.app/g, "made-up.invalid"],
  [/[\w.]+@gmail\.com/g, (m, n) => `owner${n ? 2 : ""}@example.invalid`, /src\/config\/superAdmins\.js$/],
  [/\]: "(?:Junid|Jafer)"/g, ']: "Owner"', /src\/config\/superAdmins\.js$/],
  [/name: "Yusuf"/g, 'name: "Packer"', /shippingConfig\.js$/],
  [/Cloudfoam/g, "Softstep", /signal-studio\//],   // a real maker's word in the made-up names
];
const CONTACT = "junidmoh@gmail.com";   // the public contact in the privacy policy (src/screens/PrivacyPage.jsx); every other such address stops the build
function madeUp() {
  return {
    name: "checkers-made-up", enforce: "pre",
    resolveId(id, from) { if (from && /(^|\/)firebase(\.js)?$/.test(id) && id.startsWith(".") && from.startsWith(`${REPO}src/`)) return `${HERE}firebase.js`;
      if (from && /\/phoneUnlock(\.js)?$/.test(id)) return `${HERE}phoneUnlock.js`; },
    transform(code, id) {
      const f = id.split("?")[0]; if (f.includes("node_modules") || !/\.(css|m?jsx?)$/.test(f)) return null;
      let out = code; for (const [re, to, only] of WORDS) if (!only || only.test(f)) { let n = 0; out = out.replace(re, typeof to === "function" ? (m) => to(m, n++) : () => to); }
      return out === code ? null : { code: out, map: null };
    },
    transformIndexHtml: { order: "pre", handler: page },
    // The build fails rather than carry an address of the live system or an owner's address.
    generateBundle(_o, files) {
      const bad = /googleapis\.com|gstatic\.com|cloudfunctions\.net|firebaseio\.com|firebasedatabase\.app|firebasestorage\.app|firebaseapp\.com|\.web\.app|run\.app|AIza[\w-]{10}|gmail\.com/g;
      const hits = Object.values(files).flatMap((f) => { const s = String(f.code ?? f.source ?? "").replaceAll(CONTACT, ""); return [...s.matchAll(bad)].map((m) => `${f.fileName}: …${s.slice(Math.max(0, m.index - 60), m.index + 60)}…`); });
      if (hits.length) this.error(`checkers: a live address is still in the made-up shop:\n${hits.join("\n")}`);
    },
  };
}

export default defineConfig({
  root: at("../"), publicDir: `${REPO}public`, logLevel: "warn", plugins: [madeUp(), react(), keepTopNames()],
  resolve: { alias: [
    ...["app", "auth", "storage"].map((m) => ({ find: `firebase/${m}`, replacement: `${HERE}${m === "app" ? "made" : m}.js` })),
    ...["database", "functions", "messaging"].map((m) => ({ find: `firebase/${m}`, replacement: `${FAKES}${m}.js` })),
  ] },
  // The same build number as the app it sits in: another one would make it look for an update for ever.
  define: { __BUILD_VERSION__: JSON.stringify(JSON.parse(readFileSync(`${WEB}/version.json`, "utf8")).version), __SKY_CHECKERS__: JSON.stringify("") },
  build: { outDir: WEB, emptyOutDir: false, copyPublicDir: false, assetsDir: "checkers/a", rollupOptions: { input: at("./index.html") } },
});
