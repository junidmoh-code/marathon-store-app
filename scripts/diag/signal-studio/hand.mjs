import fs from "node:fs"; import { serve, launch, open } from "./drive.mjs";
const scr = JSON.parse(fs.readFileSync("scripts/diag/signal-studio/screens.json")); const L = await serve(process.argv[4] || "../out/live"), N = await serve(process.argv[5] || "../out/skin"), b = await launch(); const W = (ms) => new Promise((r) => setTimeout(r, ms));
// step: "text" (starts with; name or aria-label) or "css:selector"
const F = {
 shop: ["assistant", ["Trophy","Switch to Trophy"]], shopPine: ["assistant", ["Pine","Switch to Pine"]], shopConcrete: ["assistant", ["Concrete","Switch to Concrete"]],
 deactivate: ["assistant", ["css:.ap-card:nth-of-type(2) .sky-plus", "Actions for", "Deactivate"]],
 tabs1: ["stock-excess", ["Duplicates"]], tabs2: ["stock-excess", ["Set Qty"]], tabs3: ["stock-excess", ["Count"]],tabs4:["stock-excess",["History"]],
 approve: ["social-post-open", ["Approve"]], insta: ["social-post-open", ["Instagram"]], throwAway: ["social-post-open", ["Throw away"]],
 notArrived: ["stock_hold-lines", ["Not arrived"]], notArrivedBox: ["stock_hold-lines", ["Not arrived", "📦 Box arrived|Box arrived"]], box: ["stock_hold-lines", ["📦 Box arrived|Box arrived"]], back: ["stock_hold-lines", ["Not arrived", "↩ It IS here|It IS here"]],
 display: ["display_checks", ["Check Display", "Display Confirmed"]], displayNo: ["display_checks", ["Check Display", "No Stock Available"]], release: ["source-fulfil-panel", ["Release now"]],
 helperOff: ["stock_hold", ["✓ admin-plus"]], helperOn: ["stock_hold", ["✓ admin-plus", "admin-plus"]], helperOther: ["stock_hold", ["thandi"]], holdLines: ["stock_hold", ["Check the lines", "Not arrived"]],
 releaseHub3: ["source-hub3", ["4 to pick", "Release now"]], dispSize: ["warehouse-hub1-display-size", ["=3", "Size 3 is on the display"]],
 clothShop: ["assistant-clothing", ["Trophy", "Switch to Trophy"]], clothOff: ["assistant-clothing", ["Actions for", "Deactivate"]],
 postInsta: ["social", ["css:[data-post-id],[role=button]", "Instagram"]], publisher: ["social", ["Revive publisher"]], boxFind: ["new-arrivals", ["Find box", "Generate box"]],
};
const NEW = process.argv[3] ? JSON.parse(process.argv[3]) : {}; const only = process.argv[2];

for (const [k, [n, steps]] of Object.entries(F)) { if (only && !new RegExp(only).test(k)) continue; const out = [];
 for (const [w, s] of [["live", L], ["new", N]]) { const sc0 = scr.find((x) => x.name === n), sc = w === "live" ? { ...sc0, tap: [] } : sc0, p = await open(b, s.url, { ...sc, size: "iphone" });
  const go = (q) => p.evaluate((q) => { let e; if (q.startsWith("css:")) e = document.querySelector(q.slice(4)); else if (q[0] === "=") e = [...document.querySelectorAll("button")].find((x) => x.getClientRects().length && x.textContent.trim() === q.slice(1)); else { const t = q.split("|"); const nm = (x) => (x.getAttribute("aria-label") || x.textContent).trim(), tx = (x) => x.textContent.trim(); e = [...document.querySelectorAll("button,[role=button],[role=tab],a,span,div")].filter((x) => x.getClientRects().length && t.some((y) => nm(x).startsWith(y) || tx(x).startsWith(y))).sort((a, c) => (c.tagName === "BUTTON") - (a.tagName === "BUTTON") || nm(a).length - nm(c).length)[0]; } if (!e) return "MISSING " + q; if (e.disabled) return "OFF " + q; e.click(); return "ok"; }, q);
  const log = []; for (const c of [...(sc.tap || []).map((x) => "css:" + x), ...(sc.click || [])]) { log.push(await go(c)); await W(600); }
  await p.evaluate(() => { window.prompt = () => "test"; window.confirm = () => true; window.__writes && (window.__writes.length = 0); window.__log && (window.__log.length = 0); }); for (const c of (w === "new" && NEW[k]) || steps) { log.push(await go(c)); await W(1500); }
  const w2 = await p.evaluate(() => JSON.stringify([...(window.__writes || []), ...(window.__log || []).filter((x) => x.k === "call" || x.k === "upload")]).replace(/1[67]\d{11}/g, "T").replace(/20\d\d-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/r20\d{15}/g, "ROW").replace(/T_[a-z0-9]{6,8}/g, "T_ID").replace(/"[0-9a-f-]{36}"/g, '"ID"')); const btn = await p.evaluate(() => [...document.querySelectorAll("button")].filter((x) => x.getClientRects().length).map((x) => (x.getAttribute("aria-label") || x.textContent).trim().slice(0, 28) + (x.disabled ? "(off)" : "")).slice(0).join(" / "));
  out.push({ w, log, w2, btn }); await p.done(); }
 const same = out[0].w2 === out[1].w2; console.log(`## ${k} saves ${same ? "SAME" : "DIFFER"}`, out.map((o) => o.w + " " + o.log.filter((x) => x !== "ok").join(",")).join(" ; "), same ? out[0].w2.slice(0, 330) : ""); if (!same) { let i = 0; while (out[0].w2[i] === out[1].w2[i]) i++; console.log("   first difference at", i, "of", out[0].w2.length, out[1].w2.length, "\n   ", out[0].w2.slice(Math.max(0, i - 80), i + 160), "\n   ", out[1].w2.slice(Math.max(0, i - 80), i + 160)); } if (!same || out.some((o) => o.log.some((x) => x !== "ok"))) out.forEach((o) => console.log("  ", o.w, o.w2.slice(0, 420), "\n     ", o.btn)); }
await b.close(); L.close(); N.close();
