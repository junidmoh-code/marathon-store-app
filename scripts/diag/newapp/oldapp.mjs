// oldapp.mjs <build dir> : today's app on the lifted engine still opens, on made-up data: the hub picker
// (no hub saved), a hub chosen, "Switch hub", a saved hub the person may not use, the order screen, the home.
import { launch, open, serve } from "../signal-studio/drive.mjs";
const S = await serve(process.argv[2]), B = await launch(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)); let bad = 0;
const text = (p) => p.evaluate(() => document.body.innerText);
const click = (p, re) => p.evaluate((src) => { const re = new RegExp(src, "i"); const all = [...document.querySelectorAll("button,[role=button],div,span")].filter((e) => re.test((e.innerText || e.title || e.getAttribute("aria-label") || "").trim()) && e.getBoundingClientRect().width); const e = all.sort((a, b) => (a.innerText || "").length - (b.innerText || "").length)[0]; e?.click(); return !!e; }, re);
const check = async (name, p, want) => { const t = await text(p); const crash = /hit an error/i.test(t), ok = !crash && want.test(t); if (!ok) bad += 1; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : JSON.stringify(t.slice(0, 300)), p.errors.length ? `errors: ${[...new Set(p.errors)].slice(0, 3).join(" | ")}` : ""); };
{ const p = await open(B, S.url, { size: "iphone", as: "warehouse", role: "warehouse", store: {}, wait: 1500 });
  await check("no hub saved: the picker", p, /hub 1/i); await click(p, "^hub 1"); await wait(900); await check("hub chosen: the queue", p, /incoming/i);
  const sw = await click(p, "^(⇄ ?)?(switch hub|switch|change hub)"); await wait(700); console.log("     switch hub pressed:", sw); await check("switch hub: the picker again", p, /hub 2/i); await p.done(); }
{ const p = await open(B, S.url, { size: "iphone", as: "warehouse", role: "warehouse", store: { warehouseHub: "no-such-hub" }, wait: 1500 }); await check("a hub that is not there", p, /hub/i); await p.done(); }
{ const p = await open(B, S.url, { size: "iphone", as: "assistant", role: "assistant", wait: 1500 }); await check("the order screen", p, /sneakers|clothing/i); await p.done(); }
{ const p = await open(B, S.url, { size: "iphone", as: "super", wait: 1500 }); await check("the home", p, /warehouse/i); await p.done(); }
await B.close(); S.close(); console.log(bad ? `${bad} FAILED` : "all good"); process.exit(bad ? 1 : 0);
