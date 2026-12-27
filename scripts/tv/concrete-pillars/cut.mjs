// Cuts the two renders (lights off, lights on; 3840×2160 PNG) into the pictures
// the Concrete TV board draws, at 4K and at 1080p.
//   node scripts/tv/concrete-pillars/cut.mjs <off.png> <on.png>
// Render first: blender -b -P scripts/tv/concrete-pillars/scene.py -- on|off <out.png> 100 72
import sharp from "sharp";
import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PILLARS, LIT_BOX, slabBox, slabOutline, windowOutline } from "../../../src/components/tv/concretePillars.js";
const [off, on] = process.argv.slice(2);
const OUT = fileURLToPath(new URL("../../../public/tv/concrete/", import.meta.url));
const FADE = { incoming: [0, 40], ready: [16, 38], oos: [14, 0] }; // stage px faded at the left, right
const save = async (img, name) => { await img.webp({ quality: 86, alphaQuality: 90, effort: 6, smartSubsample: true }).toFile(OUT + name); console.log(name, Math.round(statSync(OUT + name).size / 1024), "KB"); };
for (const [tag, s] of [["4k", 2], ["hd", 1]]) {
  const size = [1920 * s, 1080 * s];
  // The depth of the windows: darker at the top and down both sides.
  // Not over the light around the lit slabs: that is brighter than any shade.
  const shadeFor = (lit) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}" viewBox="0 0 1920 1080"><defs>
    <linearGradient id="v" x2="0" y2="1"><stop offset="0" stop-color="#080605" stop-opacity=".82"/><stop offset=".12" stop-color="#080605" stop-opacity=".5"/><stop offset=".32" stop-color="#080605" stop-opacity=".12"/><stop offset=".6" stop-color="#080605" stop-opacity="0"/></linearGradient>
    <linearGradient id="h"><stop offset="0" stop-color="#080605" stop-opacity=".5"/><stop offset=".16" stop-color="#080605" stop-opacity="0"/><stop offset=".84" stop-color="#080605" stop-opacity="0"/><stop offset=".93" stop-color="#080605" stop-opacity=".45"/><stop offset="1" stop-color="#080605" stop-opacity=".1"/></linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
    <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080"><rect width="1920" height="1080" fill="#fff"/>${lit ? PILLARS.filter((p) => p.slab).map((p) => `<polygon points="${slabOutline(p).map((q) => q.join(",")).join(" ")}" fill="#000" stroke="#000" stroke-width="26" stroke-linejoin="round" filter="url(#soft)"/>`).join("") : ""}</mask></defs><g mask="url(#m)">
    ${PILLARS.map((p) => { const pts = windowOutline(p).map((q) => q.join(",")).join(" "); return `<polygon points="${pts}" fill="url(#v)"/><polygon points="${pts}" fill="url(#h)"/>`; }).join("")}</g></svg>`);
  const load = async (f, shade) => { const b = await sharp(f).toColourspace("srgb").resize(...size).png().toBuffer(); return shade ? sharp(b).composite([{ input: shade }]).png().toBuffer() : b; };
  const offBuf = await load(off, shadeFor(false)), onBuf = await load(on, shadeFor(true)), bareBuf = await load(on, null); // the slab stands in front of the shade
  await save(sharp(offBuf).removeAlpha(), `pillars-dark-${tag}.webp`);
  const cut = async (box, svg, name, from = onBuf) => {
    const [l, t, r, b] = box.map((v) => v * s), w = r - l, h = b - t;
    const region = await sharp(from).extract({ left: l, top: t, width: w, height: h }).ensureAlpha().png().toBuffer();
    const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg(w, h, l, t)}</svg>`);
    await save(sharp(region).composite([{ input: mask, blend: "dest-in" }]), name);
  };
  for (const p of PILLARS) {
    const [fl, fr] = FADE[p.id];
    await cut(LIT_BOX[p.id], (w, h) => `<defs><linearGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="${fl ? 0 : 1}"/><stop offset="${(fl * s) / w}" stop-color="#fff"/><stop offset="${1 - (fr * s) / w}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="${fr ? 0 : 1}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`, `pillars-${p.id}-${tag}.webp`);
    if (p.slab) await cut(slabBox(p), (w, h, l, t) => `<polygon fill="#fff" points="${slabOutline(p).map(([x, y]) => `${x * s - l},${y * s - t}`).join(" ")}"/>`, `slab-${p.id}-${tag}.webp`, bareBuf);
  }
}
