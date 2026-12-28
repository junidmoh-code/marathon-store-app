// The size sheet of a product is drawn on document.body, above #root (z-index 1).
// Its photo opens FROM that sheet, so it must be drawn on document.body too, higher
// than the sheet; inside #root it opened behind it (found by a tester, 26 Dec 2026).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("Barcodes on a phone: the big photo", () => {
  const src = read("./BarcodeCatalog.jsx");
  const phone = src.slice(src.indexOf("PHONE / TABLET"));
  const photo = phone.slice(phone.indexOf("{lightbox &&"), phone.indexOf("<Toast", phone.indexOf("{lightbox &&")));

  it("is drawn on the page itself, not inside #root", () => {
    expect(photo).toMatch(/^\{lightbox && createPortal\(/);
    expect(photo).toMatch(/document\.body,\s*\)\}/);
  });

  it("lies above the sheet", () => {
    const sheet = Number(read("../../styles/sky.css").match(/\.sky-ovl-root \{[^}]*z-index: (\d+)/)[1]);
    expect(Number(photo.match(/zIndex: (\d+)/)[1])).toBeGreaterThan(sheet);
  });
});
