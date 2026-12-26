// node scripts/diag/frame-pictures.mjs <build> <folder> : the light frame a tap shows, and the screen after it, day and night.
// The frame normally lives for one or two pictures of the screen, so the screen's own file is held back to catch it.
import { serve, launch, open } from "./signal-studio/drive.mjs";
const [, , dir, out] = process.argv, s = await serve(dir), b = await launch(), W = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (p, q) => p.evaluate((q) => { const e = document.querySelector(q); e?.click(); return !!e; }, q);
for (const skin of ["day", "night"]) for (const card of ["stock", "health"]) {
  const p = await open(b, s.url, { wait: 2500, store: { marathon_skin: skin } });
  await click(p, '[data-testid="home-tile-admin"]'); await W(700);
  const c = await p.createCDPSession(); await c.send("Network.enable"); await c.send("Network.emulateNetworkConditions", { offline: false, latency: 1500, downloadThroughput: 1e7, uploadThroughput: 1e7 });
  await click(p, `[data-testid="home-card-${card}"]`); await W(350);
  const frame = await p.evaluate(() => { const e = document.querySelector("[data-screen-frame]"), h = document.querySelector("[data-testid=sky-shellbar]"); return { frame: !!e, header: h?.innerText.trim() || null, theme: document.documentElement.dataset.theme || document.documentElement.className }; });
  await p.screenshot({ path: `${out}/frame-${card}-${skin}.png` }); await W(5000); await p.screenshot({ path: `${out}/after-${card}-${skin}.png` });
  console.log(skin, card, JSON.stringify(frame), p.errors.slice(0, 2).join(" / ")); await p.done();
}
await b.close(); s.close();
