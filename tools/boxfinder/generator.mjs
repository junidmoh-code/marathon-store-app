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
// S38 (7 Dec): watch, jewellery, perfume and eyewear houses.
Object.assign(COLOURS, {
  cartier: { body: "#7d1622", lid: "#7d1622", ink: "#d4b46a", band: "#6c121d" },
  rolex: { body: "#0f4d2f", lid: "#0f4d2f", ink: "#c9a74a", band: "#0c3f26" },
  "patek-philippe": { body: "#2b1d14", lid: "#2b1d14", ink: "#d4b46a", band: "#22170f" },
  "audemars-piguet": { body: "#141414", lid: "#141414", ink: "#ffffff", band: "#1e1e1e" },
  tiffany: { body: "#81d8d0", lid: "#81d8d0", ink: "#111111", band: "#72c9c1" },
  hermes: { body: "#f37021", lid: "#f37021", ink: "#4a2c17", band: "#e0631a" },
  chanel: { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  swarovski: { body: "#f4f4f2", lid: "#f4f4f2", ink: "#0b2a4a", band: "#e6e6e3" },
  "ray-ban": { body: "#111111", lid: "#111111", ink: "#e4002b", band: "#1c1c1c" },
  "tom-ford": { body: "#111111", lid: "#111111", ink: "#ffffff", band: "#1c1c1c" },
  "yves-saint-laurent": { body: "#111111", lid: "#111111", ink: "#d4b46a", band: "#1c1c1c" },
  ysl: { body: "#111111", lid: "#111111", ink: "#d4b46a", band: "#1c1c1c" },
});
const DEFAULT = { body: "#151515", lid: "#151515", ink: "#ffffff", band: "#1f1f1f" };
// A box kind's own look when the brand has no colours of its own (a dust bag is always cloth).
const KIND_DEFAULT = {
  watch: { body: "#161616", lid: "#161616", ink: "#d8c08a", band: "#202020" },
  jewellery: { body: "#1b2a4a", lid: "#1b2a4a", ink: "#d8c08a", band: "#16233e" },
  bag: { body: "#e7e0d1", lid: "#e7e0d1", ink: "#3a2a1a", band: "#d9d1bf" },
};
export const coloursFor = (key, kind = "shoe") => {
  if (kind === "bag") return KIND_DEFAULT.bag;
  return COLOURS[key] || KIND_DEFAULT[kind] || DEFAULT;
};

// The shape of each box kind (S38, Junid 7 Dec: "a watch gets a watch box … never a shoebox for a non-shoe").
// Lidded boxes: front x0..x1, lid lidTop..lidBottom, body down to bodyBottom, depth dx/dy. The SHOE is exactly the
// box drawn since 6 Dec.
const CUBOID = {
  shoe: { x0: 330, x1: 1170, dx: 210, dy: 150, lidTop: 430, lidBottom: 560, bodyBottom: 890 },
  watch: { x0: 560, x1: 1010, dx: 180, dy: 130, lidTop: 500, lidBottom: 640, bodyBottom: 890 },
  jewellery: { x0: 610, x1: 960, dx: 150, dy: 105, lidTop: 600, lidBottom: 705, bodyBottom: 890 },
  belt: { x0: 440, x1: 1110, dx: 240, dy: 165, lidTop: 690, lidBottom: 770, bodyBottom: 890 },
  wallet: { x0: 560, x1: 1020, dx: 190, dy: 130, lidTop: 705, lidBottom: 785, bodyBottom: 890 },
  perfume: { x0: 640, x1: 950, dx: 150, dy: 105, lidTop: 300, lidBottom: 304, bodyBottom: 890, sleeve: true },
  gift: { x0: 520, x1: 1080, dx: 200, dy: 140, lidTop: 520, lidBottom: 630, bodyBottom: 890 },
};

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
function wordmark(brand, ink, w, fit = 1.6) {
  const text = String(brand).toUpperCase();
  // fit: the shoebox keeps its 1.6 (unchanged); the other kinds use 1.3, so long names are never clipped.
  const size = Math.max(40, Math.min(150, Math.floor((w * fit) / Math.max(3, text.length))));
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
export async function renderBox({ brand, key, logo = null, kind = "shoe", plain = false }) {
  if (kind === "cap") return renderRound({ brand, key, logo, plain });
  if (kind === "glasses") return renderCase({ brand, key, logo, plain });
  if (kind === "bag") return renderDustBag({ brand, key, logo, plain });
  const W = 1600, H = 1200;
  const c = coloursFor(key, kind);
  // Oblique view: front face (x0..x1, y top..bottom), depth offset (dx, -dy) to the back.
  const g = CUBOID[kind] || CUBOID.gift;
  const { x0, x1, dx, dy, lidTop, lidBottom, bodyBottom } = g;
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
  if (plain) return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer(); // an unknown maker: a plain box, no made-up name
  // The logo: big on the front of the box, small on the lid's front band.
  const mk = await marker(brand, logo, c.ink, kind === "shoe" ? 1.6 : 1.3);
  const frontW = Math.round((x1 - x0) * 0.62), frontH = Math.round((bodyBottom - lidBottom) * (g.sleeve ? 0.3 : 0.56));
  const bandW = Math.round((x1 - x0) * 0.3), bandH = Math.round((lidBottom - lidTop) * 0.6);
  const big = await mk(frontW, frontH);
  const bigTop = g.sleeve ? Math.round(lidBottom + (bodyBottom - lidBottom) * 0.3 - big.height / 2) : Math.round((lidBottom + bodyBottom) / 2 - big.height / 2 + 6);
  layers.push({ input: big.input, left: Math.round((x0 + x1) / 2 - big.width / 2), top: bigTop });
  if (kind === "shoe" && lidBottom - lidTop >= 40) { // the lid band's small mark: the shoebox only (too small on the others)
    const small = await mk(bandW, bandH);
    layers.push({ input: small.input, left: Math.round(x0 + Math.min(40, (x1 - x0) * 0.06)), top: Math.round((lidTop + lidBottom) / 2 - small.height / 2 + 3) });
  }
  return sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 90 }).toBuffer();
}

/** (w, h) → the brand's mark fitted there: its logo in one ink, else its name as a wordmark. */
async function marker(brand, logo, inkColour, fit = 1.3) {
  const ink = logo ? await inkLogo(logo, inkColour).catch(() => null) : null;
  return async (w, h) => (ink ? fitLogo(ink, w, h) : fitLogo(await sharp(wordmark(brand, inkColour, w * 2, fit)).png().toBuffer().then((b) => sharp(b).trim({ threshold: 1 }).png().toBuffer()), w, h));
}

const BG = `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6f6f4"/><stop offset="0.7" stop-color="#ecebe8"/><stop offset="1" stop-color="#e2e1dd"/></linearGradient>
    <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`;
const round = (c, id) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${shade(c, 0.72)}"/><stop offset="0.35" stop-color="${shade(c, 1.08)}"/><stop offset="0.7" stop-color="${shade(c, 0.98)}"/><stop offset="1" stop-color="${shade(c, 0.7)}"/></linearGradient>`;
const finish = async (svg, layers) => sharp(Buffer.from(svg)).composite(layers).jpeg({ quality: 90 }).toBuffer();

/** A CAP BOX: a round hat box (cylinder with a lid band), the mark on the front. */
async function renderRound({ brand, key, logo, plain }) {
  const W = 1600, H = 1200, c = coloursFor(key, "cap");
  const cx = 800, rx = 340, ry = 96, top = 470, lidBottom = 590, bottom = 885;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${BG}${round(c.body, "bodyg")}${round(c.lid, "lidg")}</defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <ellipse cx="${cx + 20}" cy="${bottom + 10}" rx="${rx + 110}" ry="70" fill="url(#sh)"/>
  <path d="M${cx - rx},${lidBottom} L${cx - rx},${bottom} A${rx},${ry} 0 0 0 ${cx + rx},${bottom} L${cx + rx},${lidBottom} Z" fill="url(#bodyg)"/>
  <path d="M${cx - rx - 10},${top} L${cx - rx - 10},${lidBottom} A${rx + 10},${ry + 3} 0 0 0 ${cx + rx + 10},${lidBottom} L${cx + rx + 10},${top} Z" fill="url(#lidg)"/>
  <ellipse cx="${cx}" cy="${top}" rx="${rx + 10}" ry="${ry + 3}" fill="${shade(c.lid, 1.1)}"/>
  <ellipse cx="${cx}" cy="${top}" rx="${rx + 10}" ry="${ry + 3}" fill="none" stroke="#fff" stroke-opacity="0.3" stroke-width="3"/>
  <path d="M${cx - rx},${lidBottom + 6} A${rx},${ry} 0 0 0 ${cx + rx},${lidBottom + 6}" fill="none" stroke="#000" stroke-opacity="0.2" stroke-width="10"/>
</svg>`;
  if (plain) return finish(svg, []);
  const mk = await marker(brand, logo, c.ink);
  const big = await mk(Math.round(rx * 1.1), Math.round((bottom - lidBottom) * 0.5));
  return finish(svg, [{ input: big.input, left: Math.round(cx - big.width / 2), top: Math.round((lidBottom + bottom + ry * 0.6) / 2 - big.height / 2) }]);
}

/** A GLASSES CASE: a hard capsule case with its seam, the mark on the lid half. */
async function renderCase({ brand, key, logo, plain }) {
  const W = 1600, H = 1200, c = coloursFor(key, "glasses");
  const x = 400, y = 600, w = 800, h = 280, r = 140, seam = y + Math.round(h * 0.56);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${BG}
    <linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(c.body, 1.18)}"/><stop offset="0.45" stop-color="${shade(c.body, 1.0)}"/><stop offset="1" stop-color="${shade(c.body, 0.7)}"/></linearGradient>
    <linearGradient id="hl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <ellipse cx="${x + w / 2 + 14}" cy="${y + h + 8}" rx="${w / 2 + 90}" ry="52" fill="url(#sh)"/>
  <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="url(#cg)"/>
  <rect x="${x + 40}" y="${y + 14}" width="${w - 80}" height="${Math.round(h * 0.3)}" rx="${Math.round(h * 0.15)}" fill="url(#hl)"/>
  <line x1="${x + 30}" y1="${seam}" x2="${x + w - 30}" y2="${seam}" stroke="#000" stroke-opacity="0.35" stroke-width="5"/>
  <line x1="${x + 30}" y1="${seam + 4}" x2="${x + w - 30}" y2="${seam + 4}" stroke="#fff" stroke-opacity="0.12" stroke-width="2"/>
</svg>`;
  if (plain) return finish(svg, []);
  const mk = await marker(brand, logo, c.ink);
  const big = await mk(Math.round(w * 0.42), Math.round((seam - y) * 0.45));
  return finish(svg, [{ input: big.input, left: Math.round(x + w / 2 - big.width / 2), top: Math.round((y + seam) / 2 - big.height / 2 + 8) }]);
}

/** A DUST BAG: a soft cloth drawstring bag, the mark printed in the middle. */
async function renderDustBag({ brand, key, logo, plain }) {
  const W = 1600, H = 1200, c = coloursFor(key, "bag");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs>${BG}
    <linearGradient id="cloth" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${shade(c.body, 0.84)}"/><stop offset="0.3" stop-color="${shade(c.body, 1.03)}"/><stop offset="0.65" stop-color="${shade(c.body, 1.0)}"/><stop offset="1" stop-color="${shade(c.body, 0.82)}"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <ellipse cx="814" cy="900" rx="520" ry="62" fill="url(#sh)"/>
  <path d="M640,300 C660,280 690,312 715,292 C740,272 765,306 790,288 C815,270 840,304 865,286 C890,268 915,302 940,286 C955,278 965,290 962,300 L930,400 L672,400 Z" fill="${shade(c.body, 0.96)}"/>
  <path d="M672,400 C600,450 410,560 380,740 C362,850 420,895 520,898 L1080,898 C1180,895 1238,850 1220,740 C1190,560 1000,450 930,400 Z" fill="url(#cloth)"/>
  <path d="M664,398 C760,416 840,416 938,398" fill="none" stroke="${shade(c.body, 0.62)}" stroke-width="12" stroke-linecap="round"/>
  <path d="M700,300 L712,398 M760,295 L770,404 M820,292 L825,408 M880,292 L872,406 M930,298 L912,400" fill="none" stroke="${shade(c.body, 0.8)}" stroke-width="4" opacity="0.8"/>
  <path d="M640,470 C600,560 560,650 560,760 M960,470 C1000,560 1040,650 1040,760 M800,420 C790,520 812,620 800,700" fill="none" stroke="${shade(c.body, 0.88)}" stroke-width="6" opacity="0.7"/>
  <path d="M760,414 C740,470 728,510 716,560 M846,414 C866,466 884,500 900,546" fill="none" stroke="${c.ink}" stroke-width="7" stroke-linecap="round"/>
  <circle cx="715" cy="566" r="12" fill="${c.ink}"/><circle cx="902" cy="552" r="12" fill="${c.ink}"/>
</svg>`;
  if (plain) return finish(svg, []);
  const mk = await marker(brand, logo, c.ink);
  const big = await mk(440, 180);
  return finish(svg, [{ input: big.input, left: Math.round(800 - big.width / 2), top: Math.round(745 - big.height / 2) }]);
}
