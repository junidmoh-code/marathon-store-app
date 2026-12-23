// Makes every launcher, splash and notification image for both phone apps from the app's own icons in public/icons.
//   node mobile/android/scripts/make-icons.mjs        (uses the repo's existing "sharp")
import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../../", import.meta.url));
const src = (f) => `${root}public/icons/${f}`;
const res = `${root}mobile/android/app/src/main/res/`;
const save = (img, dir, name) => { mkdirSync(dir, { recursive: true }); return img.png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(`${dir}/${name}`); };
const px = (f, n) => sharp(src(f)).resize(n, n);
// The tile itself, without the black margin round it (1254 px master, tile at 100..1154).
const tile = (n) => sharp(src("icon-source.png")).extract({ left: 100, top: 98, width: 1054, height: 1056 }).resize(n, n, { fit: "fill" }).removeAlpha();
// Android draws the small notification icon from its alpha only, so it must be a plain white shape: the M, traced from the icon.
const M = (n) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="392 401 470 470" width="${n}" height="${n}"><path fill="#fff" d="M412 476H465L628 655 790 476H842V795L790 742V553L628 731 465 553V742L412 795Z"/></svg>`));
for (const [d, k] of [["mdpi", 1], ["hdpi", 1.5], ["xhdpi", 2], ["xxhdpi", 3], ["xxxhdpi", 4]]) {
  await save(tile(48 * k), `${res}mipmap-${d}`, "ic_launcher.png");
  await save(px("icon-512-maskable-circuit.png", 82 * k), `${res}mipmap-${d}`, "ic_maskable.png");
  await save(px("icon-source.png", 300 * Math.min(k, 3)).png({ palette: true }), `${res}drawable-${d}`, "splash.png");
  await save(M(24 * k), `${res}drawable-${d}`, "ic_notification_icon.png");
}
const ios = `${root}mobile/ios/MarathonStore/Assets.xcassets/`;
await save(tile(1024), `${ios}AppIcon.appiconset`, "icon-1024.png");          // no alpha: Apple refuses transparency
await save(sharp(src("icon-source.png")).resize(720, 720).removeAlpha(), `${ios}Mark.imageset`, "Mark.png");
await save(px("icon-512-circuit.png", 512), `${root}mobile/docs/play`, "icon-512.png");
