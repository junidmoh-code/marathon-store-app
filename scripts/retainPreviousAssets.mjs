// ─── KEEP THE LAST RELEASES' HASHED FILES ON HOSTING (S129, 20 Dec 2026) ─────
// Every deploy used to delete the previous release's lazily loaded files, so a phone still running yesterday's page
// got the HTML fallback for them (chunkSelfHeal.js is the other half: it reloads such a phone). This copies the files
// the LIVE release (and the two before it) serve into the new build's dist/assets, so an old page keeps working
// until it reloads. Hashed names never collide with the new build's. Runs only in CI; ANY failure is swallowed:
// a deploy is never blocked by this. The list of what was kept travels in /retained.json (three generations).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const GENERATIONS = 3;
const ASSET_RE = /(?:assets\/|\.\/)([A-Za-z0-9_.\-]+\.(?:js|css))/g;
/** The hashed file names (relative, "assets/x.js") a page or script mentions. */
export function assetNamesIn(text) { return [...new Set([...String(text || "").matchAll(ASSET_RE)].map((m) => `assets/${m[1]}`))]; }
/** Newest generation first, capped. */
export function nextGenerations(live, prev, n = GENERATIONS) {
  return [live, ...(Array.isArray(prev) ? prev : [])].filter((g) => Array.isArray(g) && g.length).slice(0, n);
}

export async function retainPreviousAssets({ dist, origin = "https://marathon-club.web.app", fetchImpl = fetch, log = () => {} }) {
  const get = async (path) => {
    const res = await fetchImpl(`${origin}/${path}`, { signal: AbortSignal.timeout(15000) });
    const type = res.headers.get("content-type") || "";
    return { ok: res.ok, type, res };
  };
  try {
    const idx = await get("index.html");
    if (!idx.ok) return { kept: 0, reason: "index not served" };
    const html = await idx.res.text();
    const live = new Set(assetNamesIn(html));
    const scanned = new Set();       // every script names the files it imports: follow them until nothing new turns up
    for (let again = true; again && scanned.size < 400;) {
      again = false;
      for (const f of [...live]) {
        if (!f.endsWith(".js") || scanned.has(f)) continue;
        scanned.add(f); again = true;
        const r = await get(f);
        if (r.ok && /javascript/.test(r.type)) for (const n of assetNamesIn(await r.res.text())) live.add(n);
      }
    }
    let prev = [];
    try { const r = await get("retained.json"); if (r.ok && /json/.test(r.type)) prev = (await r.res.json()).generations || []; } catch { /* first run */ }
    const generations = nextGenerations([...live], prev);
    mkdirSync(join(dist, "assets"), { recursive: true });
    let kept = 0;
    for (const f of new Set(generations.flat())) {
      const to = join(dist, f);
      if (existsSync(to)) continue;                                   // the new build's own file
      try {
        const r = await get(f);
        if (!r.ok || /html/.test(r.type)) continue;                   // gone already: HTML fallback is not a file
        writeFileSync(to, Buffer.from(await r.res.arrayBuffer())); kept += 1;
      } catch (e) { log(`skip ${f}: ${e.message}`); }
    }
    writeFileSync(join(dist, "retained.json"), JSON.stringify({ generations, at: new Date().toISOString() }));
    return { kept, generations: generations.length };
  } catch (e) { log(`retain failed (ignored): ${e.message}`); return { kept: 0, reason: e.message }; }
}
