// Every icon of app two, made from public/icons/icon-source-sky.png.   node mobile-sky/scripts/make-icons.mjs
import sharp from "sharp"; import fs from "node:fs"; import { fileURLToPath } from "node:url";
const here = fileURLToPath(new URL("..", import.meta.url)), src = `${here}/../public/icons/icon-source-sky.png`;
const ios = `${here}/ios/MarathonSky/Assets.xcassets`, res = `${here}/android/app/src/main/res`;
await sharp(src).resize(1024, 1024).removeAlpha().png().toFile(`${ios}/AppIcon.appiconset/icon-1024.png`);
const round = Buffer.from(`<svg width="480" height="480"><rect width="480" height="480" rx="110"/></svg>`);
await sharp(await sharp(src).resize(480, 480).toBuffer()).composite([{ input: round, blend: "dest-in" }]).png().toFile(`${ios}/Mark.imageset/Mark.png`);
for (const [d, px] of Object.entries({ mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 })) {
  fs.mkdirSync(`${res}/mipmap-${d}`, { recursive: true });
  await sharp(src).resize(px, px).png().toFile(`${res}/mipmap-${d}/ic_background.png`);
  await sharp({ create: { width: px, height: px, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toFile(`${res}/mipmap-${d}/ic_foreground.png`);
}
fs.mkdirSync(`${here}/docs/store`, { recursive: true });
await sharp(src).resize(512, 512).removeAlpha().png().toFile(`${here}/docs/store/play-icon-512.png`);
