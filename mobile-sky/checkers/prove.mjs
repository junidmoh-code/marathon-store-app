// node mobile-sky/checkers/prove.mjs <phone build> <out dir> [first tile] [how many] [size]
// Opens the phone build as the phone shell does, signs in as the stores' checkers and writes down EVERY address the browser asks for,
// from the press on Sign in, through the screens and their buttons, a reload and leaving. All other hosts are cut off (no name resolves),
// so nothing can reach the live shop from here; an attempt is still written down. Exit 1 = something outside was asked for after the sign-in.
import fs from "node:fs"; import puppeteer from "puppeteer"; import { serve, SIZES } from "../../scripts/diag/signal-studio/drive.mjs";
import { readDoor } from "./door.mjs";   // the private file; its values are never printed or written here
const [dir, out, from = "0", many = "99", size = "iphone"] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true }); const door = readDoor(), WRONG = door.pin === "0000" ? "1111" : "0000";
const W = (ms) => new Promise((r) => setTimeout(r, ms)), s = await serve(dir);
const b = await puppeteer.launch({ headless: "shell", args: ["--no-sandbox", "--disable-gpu", "--mute-audio", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const p = await (await b.createBrowserContext()).newPage(); const [width, height] = SIZES[size]; await p.setViewport({ width, height, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) MarathonSkyApp/1.0");
const asked = [], errors = [], refused = []; let part = "sign-in screen"; const note = (url, how) => asked.push({ part, how, url, page: p.url().replace(s.url, "") });
const c = await p.createCDPSession(); await c.send("Network.enable");
c.on("Network.requestWillBeSent", (e) => note(e.request.url, e.request.method)); c.on("Network.webSocketCreated", (e) => note(e.url, "WEBSOCKET"));
await p.exposeFunction("__refused", (x) => refused.push(`${part}: ${x}`));
await p.evaluateOnNewDocument(() => document.addEventListener("securitypolicyviolation", (e) => window.__refused(`${e.violatedDirective} ${e.blockedURI}`)));
p.on("pageerror", (e) => errors.push(`${part}: ${String(e.message || e).slice(0, 200)}`)); p.on("dialog", (d) => d.accept().catch(() => {}));
const type = async (name, pin) => { for (const [i, v] of [[0, name], [1, pin]]) await p.evaluate((i, v) => { const e = document.querySelectorAll("form input")[i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, i, v); await W(150); };
const go = () => p.evaluate(() => document.querySelector("form button[type=submit]").click());
const outside = (x) => !x.url.startsWith(s.url) && !/^(data|blob):/.test(x.url);
const text = () => p.evaluate(() => document.body.innerText);
const shot = (n) => p.screenshot({ path: `${out}/${n}.png` });
const say = {}; const ok = (k, v) => { say[k] = v; console.log(v === true ? "ok  " : "FAIL", k, v === true ? "" : v); };

await p.goto(`${s.url}/`, { waitUntil: "load" }); await p.waitForSelector("form input", { timeout: 20000 }); await W(1500);
await p.evaluate(() => { localStorage.setItem("left.by.real", "x"); });
const deep = await p.evaluate(() => history.length);
if (process.env.BEFORE) {   // an ordinary name (nobody's): the same request, letter for letter, as the build from before this change. It cannot leave: no name resolves.
  const ask = async (page, base) => {
    const sent = []; page.on("request", (r) => /identitytoolkit/.test(r.url()) && sent.push(`${r.method()} ${r.url()} ${r.postData() || ""}`)); await page.goto(base, { waitUntil: "load" }); await page.waitForSelector("form input"); await W(800);
    for (const [i, v] of [[0, "nobody_here"], [1, "1234"]]) await page.evaluate((i, v) => { const e = document.querySelectorAll("form input")[i]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); }, i, v);
    await W(200); await page.evaluate(() => document.querySelector("form button[type=submit]").click()); await W(2500); return sent; };
  const t = await serve(process.env.BEFORE), q = [await (await b.createBrowserContext()).newPage(), await (await b.createBrowserContext()).newPage()]; const [now, was] = [await ask(q[0], s.url), await ask(q[1], t.url)]; t.close();
  ok(`an ordinary name asks the sign-in server the same as before (${was.length} request)`, was.length > 0 && JSON.stringify(now) === JSON.stringify(was) || JSON.stringify({ now, was }).slice(0, 400));
}
part = "wrong PIN"; await type(door.username, WRONG); await go(); await W(1200);
ok("a wrong PIN does not open it", !p.url().includes("/checkers/") && (await p.$("form input")) !== null);
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(m?js|html|css|json|txt|xml)$/.test(f)).map((f) => fs.readFileSync(`${dir}/${f}`, "utf8"));
ok("neither the name nor the PIN can be read in the build's files", !files.some((t) => t.includes(door.username) || new RegExp(`["'\`]${door.pin}["'\`]`).test(t)));
part = "from Sign in"; await type(door.username, door.pin); const nav = p.waitForNavigation({ waitUntil: "load" }); await go(); await nav; await W(2500);
ok("the right PIN opens the made-up shop", p.url() === `${s.url}/checkers/index.html`); await shot("home");
ok("Android's back at its Home leaves the app, as in the real app: no page behind it", (await p.evaluate(() => history.length)) === deep);
ok("the line is there", (await text()).includes("Made-up data for app review"));
ok("a real sign-in's storage is not seen", await p.evaluate(() => localStorage.getItem("left.by.real") === null && window.indexedDB === undefined && window.caches === undefined));
const tiles = await p.evaluate(() => { const v = (e) => e.getClientRects().length; return [...new Set([...document.querySelectorAll("button,[role=button],a")].filter(v).map((e) => (e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 60)))].filter(Boolean); });
fs.writeFileSync(`${out}/tiles.json`, JSON.stringify(tiles, null, 1)); const did = [];
const press = (label) => p.evaluate((l) => { const e = [...document.querySelectorAll("button,[role=button],a")].filter((e) => e.getClientRects().length && !e.disabled).find((e) => (e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 60) === l); if (!e) return false; e.scrollIntoView({ block: "center" }); e.click(); return true; }, label);
const leaveWords = /sign ?out|log ?out/i; let saves = 0, calls = 0;
for (const [i, t] of tiles.entries()) {
  if (i < +from || i >= +from + +many || leaveWords.test(t)) continue;
  part = `reload before ${t}`; await p.reload({ waitUntil: "load" }); await W(1300);
  part = `screen ${t}`; if (!(await press(t))) { did.push({ t, missing: true }); continue; } await W(1300); await shot(`${String(i).padStart(2, "0")}-${t.replace(/\W+/g, "-").slice(0, 30)}`);
  const inner = (await p.evaluate(() => [...document.querySelectorAll("button,[role=button],a")].filter((e) => e.getClientRects().length && !e.disabled).map((e) => (e.getAttribute("aria-label") || e.textContent).trim().replace(/\s+/g, " ").slice(0, 60)))).filter((l, k, a) => l && a.indexOf(l) === k && !leaveWords.test(l) && !/^(back|home|close)/i.test(l));
  // up to 14 of its buttons, those that save first
  const order = [...inner.filter((l) => /save|send|ready|done|confirm|place|mark|approve|print|receive|add|collect/i.test(l)), ...inner].filter((l, k, a) => a.indexOf(l) === k).slice(0, 14); let n = 0;
  for (const l of order) { part = `screen ${t} > ${l}`; if (await press(l)) { n++; await W(350); } if (!p.url().includes("/checkers/")) break; }
  const k = await p.evaluate(() => ({ w: (window.__writes || []).length, c: (window.__calls || []).length, chars: document.body.innerText.length })).catch(() => ({ w: 0, c: 0, chars: 0 })); saves += k.w; calls += k.c; did.push({ t, pressed: n, writes: k.w, calls: k.c, chars: k.chars, url: p.url().replace(s.url, "") });
}
part = "a reload"; await p.reload({ waitUntil: "load" }); await W(1500); ok("a reload stays in the made-up shop", p.url().includes("/checkers/index.html") && (await text()).includes("Made-up data"));
ok("the made-up shop can save", saves > 0);
const after = asked.filter((x) => !["sign-in screen", "wrong PIN"].includes(x.part)), out1 = after.filter(outside);
ok(`outside addresses asked for from Sign in to leaving: ${out1.length} of ${after.length}`, out1.length === 0 || out1.slice(0, 5));
ok("nothing had to be refused by the page's policy", refused.length === 0 || refused.slice(0, 8));
part = "leaving"; const n2 = p.waitForNavigation({ waitUntil: "load", timeout: 9000 }).catch(() => null); await p.evaluate(() => window.auth.signOut()); await n2; await p.waitForSelector("form input", { timeout: 20000 }).catch(() => {}); await W(800);
ok("leaving shows the normal sign-in", (await text()).includes("Enter your username and 4-digit PIN") && p.url() === `${s.url}/`);
ok("nothing of it stays", await p.evaluate(async () => sessionStorage.getItem("marathon.checkers") === null && localStorage.getItem("left.by.real") === "x" && !JSON.stringify({ ...localStorage, ...sessionStorage }).includes("qa-") && !(window.auth?.currentUser)));
part = "typed address"; await p.goto(`${s.url}/checkers/index.html`, { waitUntil: "load" }).catch(() => {}); await W(1500);
ok("the page typed by hand, without the sign-in, goes to the normal sign-in", p.url() === `${s.url}/` && (await text()).includes("Enter your username"));
fs.writeFileSync(`${out}/network.json`, JSON.stringify({ say, saves, calls, hosts: Object.entries(asked.reduce((o, x) => { const k = `${["sign-in screen", "wrong PIN", "leaving", "typed address"].includes(x.part) ? x.part : "made-up shop"} | ${outside(x) ? new URL(x.url).host : "own files"}`; o[k] = (o[k] || 0) + 1; return o; }, {})), did, errors, refused, asked }, null, 1));
console.log(`screens opened ${did.filter((d) => !d.missing).length} of ${did.length}, buttons pressed ${did.reduce((a, d) => a + (d.pressed || 0), 0)}, writes ${saves}, server calls answered inside ${calls}, page errors ${errors.length}`); console.log([...new Set(errors)].slice(0, 12).join("\n"));
await b.close(); s.close(); process.exit(Object.values(say).every((v) => v === true) ? 0 : 1);
