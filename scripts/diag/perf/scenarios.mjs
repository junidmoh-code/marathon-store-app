// What the harness measures. Each scenario opens its own fresh browser context.
//
// Vocabulary, as Junid uses it: "Refill" = the Hub 2 Refill tab, "Closing" =
// its Clothing toggle, "Hub 1" = the Hub 1 Refill tab.
const FAST = !!process.env.PERF_FAST;
const url = (H) => H.ORIGIN + (FAST ? "/?perfnet=off" : "/");

// In-page helpers, installed once per page.
async function install(page) {
  await page.evaluate(() => {
    const vis = (e) => !!(e && e.offsetParent !== null);
    window.__find = (text, sel = "*") => {
      const all = [...document.querySelectorAll(sel)].filter((e) => vis(e) && (e.textContent || "").replace(/\s+/g, " ").trim().startsWith(text));
      return all.length ? all[all.length - 1] : null;                 // the innermost match
    };
    window.__rowsVisible = () => [...document.querySelectorAll("button")].some((b) => vis(b) && (b.textContent || "").trim() === "Fulfil");
    window.__tapMeasure = (text, readySrc, sel) => {
      const el = window.__find(text, sel);
      if (!el) return Promise.resolve(-2);
      return window.__measure(() => el.click(), readySrc);
    };
    window.__quiet = (ms) => new Promise((res) => {
      let last = -1; let since = performance.now();
      const t = setInterval(() => {
        const now = (window.__perfNet || {}).reads ? window.__perfNet.reads.length : 0;
        if (now !== last) { last = now; since = performance.now(); }
        else if (performance.now() - since > ms) { clearInterval(t); res(); }
      }, 100);
    });
  });
}
const netOf = (H, page) => H.net(page);
// PERF_MIRROR=1: the device has the offline mirror, as the fleet does. The
// mirror's one-off setup download runs first, unmeasured and at full speed;
// what is measured is the app opening afterwards on a phone that holds it.
const MIRROR = !!process.env.PERF_MIRROR;
async function warmMirror(H, page) {
  if (!MIRROR) return;
  await page.goto(H.ORIGIN + "/?perfnet=off", { waitUntil: "domcontentloaded", timeout: 0 });
  await page.waitForFunction(() => { try { return JSON.parse(localStorage.getItem("marathon-store.offlineMirror.serving") || "{}").legs.length >= 20; } catch { return false; } }, { timeout: 0, polling: 500 });
  await H.sleep(1500);
}
const top = (byPath, n = 8) => Object.fromEntries(Object.entries(byPath).sort((a, b) => b[1] - a[1]).slice(0, n));

export async function sourceWalk(H) {
  const { page, throttle, assets, cdp } = await H.open({ throttleAssets: true });
  await throttle();
  await warmMirror(H, page);
  const tLoad = Date.now();
  await page.goto(url(H), { waitUntil: "domcontentloaded", timeout: 0 });
  await page.waitForFunction(() => /Source\s*Restock requests/.test(document.body.innerText.replace(/\n/g, " ")), { timeout: 0 });
  const homeMs = Date.now() - tLoad;
  await install(page);
  const out = { assetBytes: assets.bytes, homeVisibleMs: homeMs, steps: [] };
  const n0 = await netOf(H, page);
  const step = async (label, text, readySrc, sel) => {
    const before = await netOf(H, page);
    const m = await page.evaluate((t, s) => { const el = window.__find(t, s); return el ? window.__settle(() => el.click()) : { settledMs: -2 }; }, text, sel || "*");
    const ms = m.settledMs; const firstMs = m.firstMs;
    const rowsShown = await page.evaluate((r) => !!(new Function(`return (${r})`)())(), readySrc);
    await page.evaluate(() => window.__quiet(1500));
    const after = await netOf(H, page);
    const d = H.diff(before, after);
    out.steps.push({ label, ms, firstMs, rowsShown, bytes: d.total, listenersOpened: d.opened, idbRows: d.idbRows, top: top(d.byPath, 5) });
    await H.shot(page, `walk-${out.steps.length}`);
  };
  const ROWS = "() => window.__rowsVisible()";
  // 1. First open of Source, tapped as soon as the tile is there (a cold open).
  await step("open Source (first open, cold)", "Source", ROWS);
  // 2. Refill = Hub 2 Refill.
  await step("Hub 2 Refill (first visit)", "Hub 2 Refill", ROWS);
  // 3. "Closing" = the Clothing toggle. Then mark the screen: open the detail and scroll.
  await step("Clothing toggle", "Clothing", `() => { const b = document.querySelector('[data-hub-line="clothing"]'); return b && b.getAttribute("aria-pressed") === "true" && window.__rowsVisible(); }`, "button");
  const marked = await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => x.offsetParent !== null && /to pick/.test(x.textContent || ""));
    if (b) b.click();
    window.scrollTo(0, 700);
    return { detailTapped: !!b };
  });
  await H.sleep(400);
  const before = await page.evaluate(() => ({ y: Math.round(window.scrollY), len: document.body.innerText.length }));
  // 4. Hub 1.
  await step("Hub 1 Refill (first visit)", "Hub 1 Refill", ROWS);
  // 5. Back to Refill — the complaint. Profiled, so the report can say where the time goes.
  const prof = await H.profile(cdp, () => step("back to Hub 2 Refill (already visited)", "Hub 2 Refill", ROWS));
  out.backProfile = { scriptMs: prof.scriptMs, top: prof.top };
  const after = await page.evaluate(() => ({
    y: Math.round(window.scrollY), len: document.body.innerText.length,
    clothingStill: (document.querySelector('[data-hub-line="clothing"]') || { getAttribute: () => null }).getAttribute("aria-pressed") === "true",
  }));
  // 6. And once more each way, now that both are visited.
  await step("Hub 1 Refill (already visited)", "Hub 1 Refill", ROWS);
  await step("Hub 2 Refill (already visited, 2nd)", "Hub 2 Refill", ROWS);
  const n1 = await netOf(H, page);
  const walk = H.diff(n0, n1);
  out.walk = { bytes: walk.total, listenersOpened: walk.opened, idbRows: walk.idbRows, byPath: top(walk.byPath, 12) };
  out.state = { marked, before, after, scrollKept: Math.abs(after.y - before.y) < 40, toggleKept: after.clothingStill, detailKept: Math.abs(after.len - before.len) < 200 };
  out.assetBytes = assets.bytes; out.assetFiles = assets.files;
  await page.browserContext().close();
  return out;
}

export async function addProduct(H) {
  const { page, throttle, cdp } = await H.open({ throttleAssets: true });
  await throttle();
  await warmMirror(H, page);
  await page.goto(url(H), { waitUntil: "domcontentloaded", timeout: 0 });
  await page.waitForFunction(() => /Admin\s*Manage products/.test(document.body.innerText.replace(/\n/g, " ")), { timeout: 0 });
  await install(page);
  const out = {};
  out.openAdminMs = await page.evaluate(() => window.__tapMeasure("Admin", `() => [...document.querySelectorAll("button")].some((b) => /^Add Product/.test((b.textContent||"").trim()))`));
  // wait for the catalogue: the lag is the list under the form
  await page.waitForFunction(() => /Footwear \((?!0\))/.test(document.body.innerText), { timeout: 0 });
  await page.evaluate(() => window.__quiet(1500));
  out.rowsInList = await page.evaluate(() => document.querySelectorAll("img").length);
  await page.evaluate(() => window.__find("Add Product", "button").click());
  await page.waitForSelector('select[aria-label="Product category"]');
  await H.sleep(500);
  const pickCategory = (key) => page.evaluate((k) => new Promise((resolve) => {
    const sel = [...document.querySelectorAll('select[aria-label="Product category"]')].find((e) => e.offsetParent !== null);
    const opt = [...sel.options].find((o) => o.value === k || o.textContent.trim() === k);
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set;
    const t0 = performance.now();
    setter.call(sel, opt.value);
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    const handler = Math.round(performance.now() - t0);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve({ handlerMs: handler, toPaintMs: Math.round(performance.now() - t0) })));
  }), key);
  out.categoryPickStep1 = await pickCategory("T-Shirts");
  await page.evaluate(() => window.__find("Continue", "button").click());
  await page.waitForFunction(() => !!document.querySelector('input[placeholder^="e.g. Nike"]'), { timeout: 60000 });
  await H.shot(page, "add-form");
  // The pick INSIDE the form (it redraws the size grid): three changes, each timed.
  out.categoryPickInForm = [];
  for (const k of ["Hoodies", "Sneakers", "T-Shirts"]) { out.categoryPickInForm.push({ to: k, ...(await pickCategory(k)) }); await H.sleep(300); }
  // …and where one pick's time goes (sampled; the profiler itself adds a little).
  const prof = await H.profile(cdp, async () => { const r = await pickCategory("Jackets"); await H.sleep(200); return r; });
  out.categoryPickProfile = { ...prof.value, scriptMs: prof.scriptMs, top: prof.top };
  await pickCategory("T-Shirts"); await H.sleep(300);
  // One keystroke in the name field, timed the same way — the same redraw.
  out.keystroke = await page.evaluate(() => new Promise((resolve) => {
    const el = document.querySelector('input[placeholder^="e.g. Nike"]');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const t0 = performance.now();
    setter.call(el, "Harness Tee Perf 1"); el.dispatchEvent(new Event("input", { bubbles: true }));
    const handler = Math.round(performance.now() - t0);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve({ handlerMs: handler, toPaintMs: Math.round(performance.now() - t0) })));
  }));
  // sizes S M L, 2 of each, into Central
  out.fill = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const log = [];
    for (const z of ["S", "M", "L"]) { const b = [...document.querySelectorAll("button[aria-pressed]")].find((x) => x.offsetParent !== null && x.textContent.trim() === z); if (b) { b.click(); log.push(z); } await sleep(50); }
    const sel = [...document.querySelectorAll("select")].find((x) => x.offsetParent !== null && x.options[0] && /location/.test(x.options[0].textContent));
    if (sel) { const o = [...sel.options].find((o2) => o2.value === "central") || sel.options[1]; const set2 = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set; set2.call(sel, o.value); sel.dispatchEvent(new Event("change", { bubbles: true })); log.push("loc:" + o.value); }
    await sleep(200);
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    const nums = [...document.querySelectorAll('input[inputmode="numeric"], input[type="number"]')].filter((x) => x.offsetParent !== null && !/price/i.test(x.placeholder || ""));
    for (const i of nums) { setter.call(i, "2"); i.dispatchEvent(new Event("input", { bubbles: true })); await sleep(30); }
    log.push(`qty:${nums.length}`);
    for (const [ph, v] of [["Stock price (R)", "100"], ["Retail price (R)", "250"]]) { const i = document.querySelector(`input[placeholder="${ph}"]`); if (i) { setter.call(i, v); i.dispatchEvent(new Event("input", { bubbles: true })); } }
    await sleep(200);
    const save = [...document.querySelectorAll("button")].find((x) => x.offsetParent !== null && /^Save Product/.test(x.textContent.trim()));
    log.push(`save:${save ? (save.disabled ? "disabled" : "enabled") : "missing"}`);
    return log;
  });
  await H.shot(page, "add-filled");
  const b = await netOf(H, page);
  // Save: time until the form is free for the next product (the name field is gone or empty and nothing says "Saving…").
  if (process.env.PERF_SERVER_CREATE) {
    // The server-side save: time until the form is clear AND the product is in
    // the "saving" list (what the person sees), then until it is in the catalogue.
    const prof = await H.profile(cdp, () => page.evaluate(() => new Promise((resolve) => {
      const save = [...document.querySelectorAll("button")].find((x) => x.offsetParent !== null && /^Save Product/.test(x.textContent.trim()));
      const free = () => { const n = document.querySelector('input[placeholder^="e.g. Nike"]'); return (!n || n.value === "") && !!document.querySelector("[data-saving-product]"); };
      const landed = () => { const ps = window.__perfDump("products") || {}; return Object.values(ps).some((p) => p && p.name === "Harness Tee Perf 1"); };
      const t0 = performance.now(); const out = {};
      save.click();
      out.handlerMs = Math.round(performance.now() - t0);
      const tick = () => {
        const now = Math.round(performance.now() - t0);
        if (out.formFreeMs == null && free()) { out.formFreeMs = now; requestAnimationFrame(() => requestAnimationFrame(() => { out.formFreePaintedMs = Math.round(performance.now() - t0); })); }
        // (the catalogue scan is the probe's own cost: at most every 100 ms, and never before the form is free)
        if (out.landedMs == null && out.formFreePaintedMs != null && now - (out.lastScan || 0) >= 100) { out.lastScan = now; if (landed()) out.landedMs = now; }
        const row = document.querySelector("[data-saving-product]");
        if (out.landedMs != null && row && /Saved/.test(row.textContent) && out.shownSavedMs == null) out.shownSavedMs = now;
        if (out.shownSavedMs != null || now > 60000) return resolve(out);
        setTimeout(tick, 8);
      };
      tick();
    })));
    const t = prof.value;
    out.saveProfile = { scriptMs: prof.scriptMs, top: prof.top };
    out.serverSave = t;
    out.saveMs = { ms: t.formFreePaintedMs ?? t.formFreeMs };
  } else
  out.saveMs = await page.evaluate(() => window.__tapMeasure("Save Product", `() => { const n = document.querySelector('input[placeholder^="e.g. Nike"]'); const saving = [...document.querySelectorAll("button")].some((x) => /^Saving…/.test((x.textContent||"").trim())); return !saving && (!n || n.value === ""); }`, "button"));
  await page.evaluate(() => window.__quiet(2500));
  const a = await netOf(H, page);
  const d = H.diff(b, a);
  out.save = { bytesRead: d.total, writes: a.writes - b.writes, top: top(d.byPath, 6) };
  out.created = await page.evaluate(() => { const ps = window.__perfDump("products"); const k = Object.keys(ps).find((id) => ps[id].name === "Harness Tee Perf 1"); if (!k) return null; const p = ps[k]; const all = window.__perfDump("stock") || {}; const at = Object.keys(all).find((l) => all[l] && all[l][k]); const st = at ? all[at][k] : null; return { id: k, sku: p.sku, barcode: p.barcode, category: p.category, subcategory: p.subcategory, productType: p.productType ?? null, sizes: p.sizes, stockAt: at || null, stock: st && Object.fromEntries(Object.entries(st).map(([z, c]) => [z, c.qty])) }; });
  await H.shot(page, "add-saved");
  await page.browserContext().close();
  return out;
}

export async function mirrorProbe(H) {
  const { page, throttle } = await H.open({});
  await throttle();
  await page.goto(url(H), { waitUntil: "domcontentloaded", timeout: 0 });
  const out = [];
  for (let i = 0; i < 8; i++) {
    await H.sleep(15000);
    out.push(await page.evaluate(() => ({
      t: Math.round(performance.now() / 1000),
      serving: localStorage.getItem("marathon-store.offlineMirror.serving"),
      text: document.body.innerText.replace(/\s+/g, " ").slice(0, 160),
      reads: (window.__perfNet || { reads: [] }).reads.length, total: (window.__perfNet || {}).total,
      last: (window.__perfNet || { reads: [] }).reads.slice(-3).map((r) => r.key.slice(0, 90)),
    })));
  }
  await H.shot(page, "mirror");
  return out;
}
