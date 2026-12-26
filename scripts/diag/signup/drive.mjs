// Walks the working sign-up on made-up data in a real browser, and takes the pictures.
//   node scripts/diag/signup/drive.mjs <build with the switch on> <build with it off, holding signup-preview/> <pictures folder>
import fs from "node:fs"; import assert from "node:assert/strict"; import { serve, launch, open } from "../signal-studio/drive.mjs";
const [on, off, out] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const b = await launch(); const A = await serve(on), B = await serve(off); const errs = [];
const tap = async (p, t) => { await p.evaluate((x) => { const e = [...document.querySelectorAll("button")].find((q) => q.textContent.trim() === x); if (!e) throw new Error("no button " + x); e.click(); }, t); await wait(120); };
const at = (p) => p.evaluate(() => document.querySelector("[data-testid=signup]")?.dataset.at || null);
const until = async (p, want) => { for (let i = 0; i < 40; i++) { if ((await at(p)) === want) return; await wait(100); } throw new Error(`wanted ${want}, is ${await at(p)}: ${await p.evaluate(() => document.body.innerText.slice(0, 300))}`); };
const said = (p) => p.evaluate(() => document.querySelector("[role=alert]")?.textContent || null);
const pic = async (p, n) => { await p.evaluate(() => document.activeElement?.blur?.()); const wide = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(wide <= 0, `${n} is ${wide} too wide`); await p.screenshot({ path: `${out}/${n}.png` }); };
for (const size of ["iphone", "tablet", "small"]) for (const skin of ["day", "night"]) {
  const n = (s) => `${s}.${size}.${skin}`, p = await open(b, A.url, { as: "none", size, store: { marathon_skin: skin }, wait: 1500 });
  await until(p, "start"); await pic(p, n("1-start"));
  await tap(p, "Log in"); await p.type("input[name=tel]", "0830000001"); await tap(p, "Send the code"); await wait(500); assert.match(await said(p), /no account yet/); await pic(p, n("3-login-no-account"));
  await tap(p, "Back"); await tap(p, "Create an account"); await p.type("input[name=name]", "Made Up"); await p.evaluate(() => { const i = document.querySelector("input[name=tel]"); i.select(); }); await p.type("input[name=tel]", "0820000099");
  await tap(p, "Send the code"); await wait(500); assert.match(await said(p), /could not be sent/); await pic(p, n("2-create-send-failed"));
  await p.evaluate(() => document.querySelector("input[name=tel]").select()); await p.type("input[name=tel]", "0820000001"); await tap(p, "Send the code"); await until(p, "code");
  assert.match(await p.evaluate(() => document.body.innerText), /New code in \d+ s/);
  const code = await p.evaluate(() => window.__code), wrong = code === "000000" ? "000001" : "000000";
  await p.type("input[name=one-time-code]", wrong); await wait(500); assert.match(await said(p), /4 tries left/); await p.evaluate(() => document.getElementById("qa-wa")?.remove()); await pic(p, n("4-code-wrong"));
  await p.type("input[name=one-time-code]", code); await until(p, "waiting"); await wait(300); await pic(p, n("5-waiting"));
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll("button, a, input")].filter((e) => e.getClientRects().length).map((e) => e.textContent)), ["Log out"]);
  assert.deepEqual(await p.evaluate(() => Object.values(window.__signup.signup.waiting).map((w) => w.state)), ["waiting", "waiting"]);
  for (const hash of ["#admin/cost", "#black-friday", "#photo-replacement"]) { await p.evaluate((h) => { location.hash = h; }, hash); await wait(300); assert.equal(await at(p), "waiting"); }
  await p.reload(); await until(p, "waiting"); assert.equal((await p.evaluate(() => (window.__writes || []).length)), 0);
  await tap(p, "Log out"); await until(p, "start"); await tap(p, "Staff sign-in with a PIN"); assert.ok(await p.$("input"));
  errs.push(...p.errors); await p.done();
  // the switch off: today's screen; and the look-only address
  const q = await open(b, B.url, { as: "none", size, store: { marathon_skin: skin }, wait: 1200 }); assert.equal(await at(q), null); assert.deepEqual(await q.evaluate(() => (window.__calls || []).filter((c) => c.name === "signUp")), []); await pic(q, n("0-switch-off")); errs.push(...q.errors); await q.done();
  const l = await open(b, B.url, { path: "/signup-preview/index.html", as: "none", size, store: { marathon_skin: skin }, wait: 600 }); const asked = []; l.on("request", (r) => { if (!/\.(woff2|webp|js|css)$/.test(new URL(r.url()).pathname)) asked.push(r.url()); });
  await pic(l, n("6-look")); await tap(l, "Create an account"); await tap(l, "Send the code"); await until(l, "code"); await tap(l, "Continue"); await until(l, "waiting").catch(async () => { await tap(l, "Waiting"); await until(l, "waiting"); });
  assert.deepEqual(asked, []); assert.deepEqual(await l.evaluate(() => Object.keys(localStorage)), ["marathon_skin"]); errs.push(...l.errors); await l.done();
}
await b.close(); A.close(); B.close(); // ERR_CACHE_MISS: the test browser's own line on a reload while requests are watched, two each time; anything else counts.
assert.deepEqual(errs.filter((e) => !/net::ERR_CACHE_MISS/.test(e)), []); console.log("all good:", fs.readdirSync(out).length, "pictures");
