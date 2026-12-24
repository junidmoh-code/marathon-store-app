// [S127-DUPLICATES] Step 2 — download changed photos, downscale with macOS sips (512 px long side, JPEG).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { planPhotos, pmap } from "./lib.mjs";
import { readJson } from "./state.mjs";

export async function fetchTo(url, file, timeoutMs = 30e3) {
  if (!/^https?:\/\//i.test(url)) throw new Error("not an http(s) photo url");
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

export function sipsDownscale(src, dest) {
  const r = spawnSync("/usr/bin/sips", ["-Z", "512", "-s", "format", "jpeg", src, "--out", dest], { encoding: "utf8", timeout: 60e3 });
  if (r.status !== 0 || !fs.existsSync(dest)) throw new Error(`sips failed: ${String(r.stderr || r.stdout || r.error?.message || "").trim().slice(0, 160)}`);
}

export async function run({ p, log = () => {}, concurrency = 4, download = fetchTo, downscale = sipsDownscale }) {
  const products = readJson(p.products, {}) || {};
  fs.mkdirSync(p.photos, { recursive: true });
  const { download: todo, remove } = planPhotos(products, fs.readdirSync(p.photos));
  for (const f of remove) fs.rmSync(path.join(p.photos, f), { force: true });
  let ok = 0, failed = 0;
  const errors = {};
  await pmap(todo, concurrency, async (t) => {
    const raw = path.join(p.photos, `.dl-${t.file}`);
    const tmpOut = path.join(p.photos, `.out-${t.file}`); // sips writes here; renamed only on success, so no half file is ever seen
    try {
      await download(t.url, raw);
      downscale(raw, tmpOut);
      fs.renameSync(tmpOut, path.join(p.photos, t.file));
      ok++;
    } catch (e) {
      failed++; // retried next run: no file is left, so planPhotos lists it again
      const m = String(e.message || e).slice(0, 80);
      errors[m] = (errors[m] || 0) + 1;
      log(`photos: ${t.pid} failed: ${m}`);
    } finally { fs.rmSync(raw, { force: true }); fs.rmSync(tmpOut, { force: true }); }
  });
  const res = { wanted: todo.length, downloaded: ok, failed, removed: remove.length, errors };
  log("photos: done", res);
  return res;
}
