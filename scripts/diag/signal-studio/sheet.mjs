// node sheet.mjs <out.png> <tile width> <img...> : a contact sheet
import sharp from "sharp"; import path from "node:path";
const [out, w0, ...f] = process.argv.slice(2); const w = +w0, cols = Math.max(1, Math.min(f.length, Math.floor(1560 / w)));
const t = await Promise.all(f.map(async (x) => { const b = await sharp(x).resize({ width: w - 8 }).png().toBuffer({ resolveWithObject: true }); return { b: b.data, h: b.info.height + 24, n: path.basename(x, ".png") }; }));
const rows = []; for (let i = 0; i < t.length; i += cols) rows.push(t.slice(i, i + cols)); let y = 0; const comp = [];
for (const r of rows) { r.forEach((c, i) => { comp.push({ input: Buffer.from(`<svg width="${w}" height="20"><text x="4" y="15" font-size="13" font-family="Helvetica" fill="#fff">${c.n}</text></svg>`), left: i * w, top: y }, { input: c.b, left: i * w, top: y + 20 }); }); y += Math.max(...r.map((c) => c.h)); }
await sharp({ create: { width: cols * w, height: y, channels: 3, background: "#333" } }).composite(comp).png().toFile(out);
