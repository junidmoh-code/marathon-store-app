// Shared driver: serves a QA build on localhost and opens pages in headless Chrome with all other hosts blocked.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import puppeteer from "puppeteer";
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".mp4": "video/mp4", ".mp3": "audio/mpeg" };
export const SIZES = {
  small: [320, 568], iphone: [390, 844], iphoneMax: [440, 956], android: [360, 800], androidMax: [412, 915], play: [360, 720], tablet: [820, 1180], desktop: [1440, 900],
};
export async function serve(dir) {
  const s = http.createServer((q, r) => { const p = path.join(dir, path.normalize("/" + decodeURIComponent(q.url.split("?")[0]))); const f = fs.existsSync(p) && fs.statSync(p).isFile() ? p : path.extname(p) ? null : path.join(dir, "index.html"); if (!f) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); return { url: `http://127.0.0.1:${s.address().port}`, close: () => s.close() };
}
export const launch = () => puppeteer.launch({ headless: "shell", args: ["--no-sandbox", "--disable-gpu", "--mute-audio"] });
/** Opens the app. role = the persisted workspace (localStorage marathon_role), hash = "#admin/cost", store = extra localStorage. */
export async function open(browser, base, { size = "iphone", as = "super", role = null, hash = "", store = {}, wait = 900, reducedMotion = false, path: at = "/" } = {}) {
  const [width, height] = SIZES[size]; const phone = size !== "desktop";
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: Number(process.env.QA_SCALE) || (phone ? 2 : 1), isMobile: phone, hasTouch: phone });
  if (phone) await page.setUserAgent("Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36", { platform: "Android", platformVersion: "14", architecture: "", model: "K", mobile: true, brands: [{ brand: "Chromium", version: "140" }] });
  if (reducedMotion) await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  page.errors = []; page.on("pageerror", (e) => page.errors.push(String(e.message || e))); page.on("console", (m) => m.type() === "error" && !/ERR_FAILED|404/.test(m.text()) && page.errors.push("console: " + m.text().slice(0, 300)));
  page.on("dialog", (d) => d.accept());
  await page.setRequestInterception(true); page.on("request", (r) => (r.url().startsWith(base) || /^(data|blob):/.test(r.url()) ? r.continue() : r.abort()));
  await page.evaluateOnNewDocument((role, store) => { if (sessionStorage.getItem("qa.boot")) return; sessionStorage.setItem("qa.boot", "1"); if (role) localStorage.setItem("marathon_role", role); for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); }, role, { marathon_bg: "1", ...store });   // not a first opening: the sharp picture at once
  await page.goto(`${base}${at}?as=${as}${hash}`, { waitUntil: "load" }); await new Promise((r) => setTimeout(r, wait));
  page.done = () => ctx.close(); return page;
}
