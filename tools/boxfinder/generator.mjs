// ─── THE FREE BOX GENERATOR (S38-BOXFIX, Junid 6 Dec 2026) ─────────────────────────────────────────────────────
// Junid's standing rule: no paid per-image AI for this. A DETERMINISTIC RENDER on the Mac mini with sharp: a shoe box
// drawn in the brand's colours (lid, lid line, front, side, shading, a soft shadow on a plain light background),
// with the brand's logo printed on the lid and the front. The logo is the brand's own (found once on the web with the
// same scraper and kept in Storage forever), recoloured to one ink; with no logo, the brand's name as a wordmark.
// Why not a local image model: the Mac mini has ~19 GB free disk and ~13% free RAM (Ollama holds 7.6 GB for Jamie);
// FLUX schnell / SDXL need 6–12 GB on disk and several GB of RAM, would starve Jamie, and still misspell logos. The
// render takes ~1 s, costs nothing, uses no disk beyond the finished JPEG, and always shows the right logo.
import sharp from "sharp";

// Brand colours: body, lid, ink (the logo), side shade. Unknown brands: a black box with a white logo.
export const COLOURS = {
  nike: { body: "#f36f21", lid: "#f36f21", ink: "#ffffff", band: "#e35f15" },
  jordan: { body: "#111111", lid: "#c8102e", ink: "#ffffff", band: "#1d1d1d" },
  adidas: { body: "#1f4fa0", lid: "#1f4fa0", ink: "#ffffff", band: "#173f84" },
  "new-balance": { body: "#9b9b9b", lid: "#9b9b9b", ink: "#cf2e2e", band: "#8a8a8a" },
  puma: { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  vans: { body: "#b81d24", lid: "#b81d24", ink: "#ffffff", band: "#a0171d" },
  converse: { body: "#c69c6d", lid: "#c69c6d", ink: "#1b1b1b", band: "#b88d5f" },
  lacoste: { body: "#f4f4f2", lid: "#f4f4f2", ink: "#00573f", band: "#e6e6e3" },
  on: { body: "#f4f4f2", lid: "#f4f4f2", ink: "#111111", band: "#e6e6e3" },
  asics: { body: "#001e62", lid: "#001e62", ink: "#ffffff", band: "#00184f" },
  reebok: { body: "#f4f4f2", lid: "#c8102e", ink: "#ffffff", band: "#e6e6e3" },
  skechers: { body: "#1d4f9c", lid: "#1d4f9c", ink: "#ffffff", band: "#173f80" },
  "onitsuka-tiger": { body: "#f2d100", lid: "#f2d100", ink: "#111111", band: "#dcbd00" },
  "under-armour": { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  timberland: { body: "#c69c6d", lid: "#c69c6d", ink: "#1b1b1b", band: "#b88d5f" },
  "dr-martens": { body: "#f2d100", lid: "#111111", ink: "#f2d100", band: "#dcbd00" },
  fila: { body: "#f4f4f2", lid: "#002d62", ink: "#ffffff", band: "#e6e6e3" },
  ugg: { body: "#c69c6d", lid: "#c69c6d", ink: "#1b1b1b", band: "#b88d5f" },
  crocs: { body: "#f4f4f2", lid: "#f4f4f2", ink: "#111111", band: "#e6e6e3" },
  diesel: { body: "#c8102e", lid: "#c8102e", ink: "#ffffff", band: "#b00e28" },
  gucci: { body: "#2b2b2b", lid: "#2b2b2b", ink: "#d8c08a", band: "#232323" },
  versace: { body: "#111111", lid: "#111111", ink: "#d4af37", band: "#1c1c1c" },
  dior: { body: "#d9d6d0", lid: "#d9d6d0", ink: "#1b1b1b", band: "#cbc7c0" },
  "louis-vuitton": { body: "#5a3a22", lid: "#5a3a22", ink: "#d8c08a", band: "#4b2f1b" },
  "comme-des-garcons": { body: "#f4f4f2", lid: "#f4f4f2", ink: "#c8102e", band: "#e6e6e3" },
  "the-north-face": { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  balenciaga: { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  "off-white": { body: "#f4f4f2", lid: "#f4f4f2", ink: "#111111", band: "#e6e6e3" },
  hoka: { body: "#f4f4f2", lid: "#1e4ba0", ink: "#ffffff", band: "#e6e6e3" },
  salomon: { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  birkenstock: { body: "#c69c6d", lid: "#c69c6d", ink: "#1b1b1b", band: "#b88d5f" },
};
const DEFAULT = { body: "#151515", lid: "#151515", ink: "#ffffff", band: "#1f1f1f" };
export const coloursFor = (key) => COLOURS[key] || DEFAULT;

const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const shade = (h, f) => { const [r, g, b] = hex(h); const c = (v) => Math.max(0, Math.min(255, Math.round(v * f))); return `rgb(${c(r)},${c(g)},${c(b)})`; };
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

/** A logo as ONE INK on transparency (trimmed). From a PNG with alpha, or a light-background image (dark = logo). */
export async function inkLogo(buf, ink) {
  const img = sharp(buf).rotate().ensureAlpha().resize(900, 900, { fit: "inside", withoutEnlargement: false });
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  // Does it carry real transparency? (A quarter of the pixels see-through.)
  let clear = 0; for (let i = 0; i < n; i++) if (data[i * 4 + 3] < 40) clear++;
  const hasAlpha = clear / n > 0.25;
  // Background level from the corners (for an image without alpha): logo = pixels far from it.
  const corner = (x, y) => { const i = (y * info.width + x) * 4; return (data[i] + data[i + 1] + data[i + 2]) / 3; };
  const bg = (corner(0, 0) + corner(info.width - 1, 0) + corner(0, info.height - 1) + corner(info.width - 1, info.height - 1)) / 4;
  const [r, g, b] = hex(ink);
  const out = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3];
    const lum = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    const alpha = hasAlpha ? a : Math.max(0, Math.min(255, Math.round((Math.abs(lum - bg) - 30) * 3)));
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = alpha;
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).trim({ threshold: 1 }).png().toBuffer();
}

/** The brand's name as a wordmark (when no logo is known). */
function wordmark(brand, ink, w) {
  const text = String(brand).toUpperCase();
  const size = Math.max(40, Math.min(150, Math.floor((w * 1.6) / Math.max(3, text.length))));
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${Math.round(size * 1.4)}"><text x="50%" y="${Math.round(size * 1.05)}" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial" font-weight="800" font-size="${size}" letter-spacing="${Math.round(size * 0.04)}" fill="${ink}">${xml(text)}</text></svg>`);
}

/** Fit a logo into w×h (contain), → { input, width, height }. */
async function fitLogo(png, w, h) {
  const b = await sharp(png).resize(w, h, { fit: "inside" }).png().toBuffer();
  const m = await sharp(b).metadata();
  return { input: b, width: m.width, height: m.height };
}

/**
 * Draw the box. → a 1600×1200 JPEG buffer.
 * brand: display name; key: brand key (colours); logo: a logo image buffer or null (then a wordmark).
 */
export async function renderBox({ brand, key, logo = null }) {
  const W = 1600, H = 1200;
  const c = coloursFor(key);
  // Oblique view: front face (x0..x1, y top..bottom), depth offset (dx, -dy) to the back.
  const x0 = 330, x1 = 1170, dx = 210, dy = 150;
  const lidTop = 430, lidBottom = 560, bodyBottom = 890;
  const side = shade(c.body, 0.72), sideLid = shade(c.lid, 0.7), top = shade(c.lid, 1.08);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f6f4"/><stop offset="0.7" stop-color="#ecebe8"/><stop offset="1" stop-color="#e2e1dd"/></linearGradient>
    <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <linearGradient id="front" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(c.body, 1.04)}"/><stop offset="1" stop-color="${shade(c.body, 0.9)}"/></linearGradient>
    <linearGradient id="lidf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(c.lid, 1.06)}"/><stop offset="1" stop-color="${shade(c.lid, 0.94)}"/></linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0.10"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.06"/></linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <ellipse cx="${(x0 + x1 + dx) / 2 + 10}" cy="${bodyBottom + 18}" rx="${(x1 - x0 + dx) / 2 + 90}" ry="62" fill="url(#sh)"/>
  <!-- body: side, front -->
  <polygon points="${x1},${lidBottom} ${x1 + dx},${lidBottom - dy} ${x1 + dx},${bodyBottom - dy} ${x1},${bodyBottom}" fill="${side}"/>
  <rect x="${x0}" y="${lidBottom}" width="${x1 - x0}" height="${bodyBottom - lidBottom}" fill="url(#front)"/>
  <!-- lid: top, side band, front band (slightly larger than the body) -->
  <polygon points="${x0 - 8},${lidTop} ${x0 - 8 + dx},${lidTop - dy} ${x1 + 8 + dx},${lidTop - dy} ${x1 + 8},${lidTop}" fill="${top}"/>
  <polygon points="${x1 + 8},${lidTop} ${x1 + 8 + dx},${lidTop - dy} ${x1 + 8 + dx},${lidBottom - dy + 6} ${x1 + 8},${lidBottom + 6}" fill="${sideLid}"/>
  <rect x="${x0 - 8}" y="${lidTop}" width="${x1 - x0 + 16}" height="${lidBottom - lidTop + 6}" fill="url(#lidf)"/>
  <rect x="${x0 - 8}" y="${lidTop}" width="${x1 - x0 + 16}" height="${lidBottom - lidTop + 6}" fill="url(#sheen)"/>
  <!-- the lid line and edges -->
  <rect x="${x0}" y="${lidBottom + 6}" width="${x1 - x0}" height="10" fill="#000" opacity="0.18"/>
  <line x1="${x0 - 8}" y1="${lidTop}" x2="${x1 + 8}" y2="${lidTop}" stroke="#fff" stroke-opacity="0.35" stroke-width="2"/>
  <line x1="${x1 + 8}" y1="${lidTop}" x2="${x1 + 8 + dx}" y2="${lidTop - dy}" stroke="#fff" stroke-opacity="0.25" stroke-width="2"/>
  <line x1="${x1}" y1="${lidBottom + 6}" x2="${x1}" y2="${bodyBottom}" stroke="#000" stroke-opacity="0.15" stroke-width="2"/>
  <rect x="${x0}" y="${lidBottom}" width="${x1 - x0}" height="${bodyBottom - lidBottom}" fill="url(#sheen)"/>
</svg>`;
  const layers = [];
  // The logo: big on the front of the box, small on the lid's front band.
  const ink = logo ? await inkLogo(logo, c.ink).catch(() => null) : null;
  const frontW = Math.round((x1 - x0) * 0.62), frontH = Math.round((bodyBottom - lidBottom) * 0.56);
  const bandW = Math.round((x1 - x0) * 0.3), bandH = Math.round((lidBottom - lidTop) * 0.6);
  const mk = async (w, h) => (ink ? fitLogo(ink, w, h) : fitLogo(await sharp(wordmark(brand, c.ink, w * 2)).png().toBuffer().then((b) => sharp(b).trim({ threshold: 1 }).png().toBuffer()), w, h));
  const big = await mk(frontW, frontH);
  layers.push({ input: big.input, left: Math.round((x0 + x1) / 2 - big.width / 2), top: Math.round((lidBottom + bodyBottom) / 2 - big.height / 2 + 6) });
  const small = await mk(bandW, bandH);
  layers.push({ input: small.input, left: Math.round(x0 + 40), top: Math.round((lidTop + lidBottom) / 2 - small.height / 2 + 3) });
  return sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 90 }).toBuffer();
}
