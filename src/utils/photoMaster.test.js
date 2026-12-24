// THE MASTER IS NEVER RESIZED. Real camera-sized JPEGs (made with sharp), fed
// through the same prepareMaster the browser runs, must come out as the very
// same bytes at the very same pixel size.
import { describe, it, expect, vi } from "vitest";
import sharp from "sharp";
import {
  prepareMaster, masterFormat, exifOrientation, photoMasterPath, photoMasterRecord,
  masterBacksCurrentPhoto, masterHistoryExtra, MASTER_HEIC_JPEG_QUALITY, MASTER_CACHE_CONTROL,
} from "./photoMaster.js";
import { uploadPhotoMaster, uploadPhotoMasterBestEffort } from "./photoMasterBrowser.js";
import { pixelSizeFromHeader } from "../components/shopify/imageSize.js";

vi.mock("../firebase", () => ({ storage: {}, database: {} }));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytes: async () => {} }));

const pixelSize = async (blob) => pixelSizeFromHeader(new Uint8Array(await blob.slice(0, 128 * 1024).arrayBuffer()));

async function cameraJpeg(width, height, orientation = 1) {
  const buf = await sharp({ create: { width, height, channels: 3, background: { r: 200, g: 40, b: 40 } } })
    .jpeg({ quality: 92 }).withMetadata({ orientation }).toBuffer();
  return new File([buf], "IMG_0001.JPG", { type: "image/jpeg" });
}
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

describe("prepareMaster — the never-resize guarantee", () => {
  it("a 12 MP iPhone JPEG comes out as the SAME object, bytes and pixel size", async () => {
    const file = await cameraJpeg(4032, 3024, 6);
    const heicToJpeg = vi.fn();
    const m = await prepareMaster(file, { pixelSize, heicToJpeg });
    expect(m.blob).toBe(file);
    expect(await bytesOf(m.blob)).toEqual(await bytesOf(file));
    expect(m.bytes).toBe(file.size);
    expect([m.width, m.height]).toEqual([4032, 3024]);
    expect(m.orientation).toBe(6);         // EXIF kept, and recorded
    expect(m.contentType).toBe("image/jpeg");
    expect(m.ext).toBe("jpg");
    expect(m.converted).toBe(null);
    expect(heicToJpeg).not.toHaveBeenCalled();
  });

  it("a 48 MP frame is not capped either (no 2400 / 800 ceiling anywhere)", async () => {
    const file = await cameraJpeg(8064, 6048);
    const m = await prepareMaster(file, { pixelSize });
    expect(m.blob).toBe(file);
    expect([m.width, m.height]).toEqual([8064, 6048]);
  });

  it("PNG and WebP are kept as given", async () => {
    const png = new File([await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#fff" } }).png().toBuffer()], "a.png");
    const webp = new File([await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#fff" } }).webp().toBuffer()], "b.webp");
    for (const f of [png, webp]) {
      const m = await prepareMaster(f, { pixelSize });
      expect(m.blob).toBe(f);
      expect([m.width, m.height]).toEqual([3000, 2000]);
    }
  });

  it("a mislabelled file is judged by its bytes, not its type", async () => {
    const jpg = await cameraJpeg(4032, 3024);
    const odd = new File([await jpg.arrayBuffer()], "photo", { type: "" });
    const m = await prepareMaster(odd, { pixelSize });
    expect(m.blob).toBe(odd);
    expect(m.contentType).toBe("image/jpeg");
  });

  it("HEIC is converted at full size: no resize options, q0.95", async () => {
    // ftyp box, major brand heic
    const heicHead = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x68, 0x65, 0x69, 0x63]);
    const heic = new File([heicHead, new Uint8Array(1000)], "IMG_0002.HEIC", { type: "image/heic" });
    const out = await cameraJpeg(4032, 3024);
    const heicToJpeg = vi.fn(async () => out);
    const m = await prepareMaster(heic, { pixelSize, heicToJpeg });
    expect(heicToJpeg).toHaveBeenCalledTimes(1);
    expect(heicToJpeg.mock.calls[0]).toEqual([heic, MASTER_HEIC_JPEG_QUALITY]);
    expect(MASTER_HEIC_JPEG_QUALITY).toBeGreaterThanOrEqual(0.92);
    expect(m.blob).toBe(out);
    expect(m.converted).toBe("heic");
    expect([m.width, m.height]).toEqual([4032, 3024]);
    expect(m.contentType).toBe("image/jpeg");
  });

  it("AVIF carrying the generic mif1 brand is kept as given — never sent to the HEIC converter", async () => {
    const avifHead = new Uint8Array([0, 0, 0, 28, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0, 0, 0, 0,
      0x6d, 0x69, 0x66, 0x31, 0x61, 0x76, 0x69, 0x66, 0x6d, 0x69, 0x61, 0x66]); // avif / mif1 avif miaf
    const generic = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x69, 0x66, 0x31, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31, 0x61, 0x76, 0x69, 0x66]); // mif1 major, avif compatible
    for (const head of [avifHead, generic]) {
      const f = new File([head, new Uint8Array(100)], "x.avif", { type: "image/avif" });
      const heicToJpeg = vi.fn();
      const m = await prepareMaster(f, { heicToJpeg });
      expect(heicToJpeg).not.toHaveBeenCalled();
      expect(m.blob).toBe(f);
      expect(m.contentType).toBe("image/avif");
    }
  });

  it("HEIC with no converter fails loudly instead of storing something else", async () => {
    const heic = new File([new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0])], "x.heic");
    await expect(prepareMaster(heic, {})).rejects.toThrow();
  });
});

describe("the browser upload sends the master untouched", () => {
  it("uploads the camera file itself to products/{pid}/master/{at}.jpg, immutable", async () => {
    const file = await cameraJpeg(4032, 3024, 1);
    const upload = vi.fn(async () => {});
    const r = await uploadPhotoMaster("p1795873880324", file, { by: "uid1" }, { now: () => 1796000000000, upload, pixelSize, nonce: () => "k3x9qa" });
    expect(r.path).toBe("products/p1795873880324/master/1796000000000-k3x9qa.jpg");
    expect(upload).toHaveBeenCalledTimes(1);
    const [path, blob, meta] = upload.mock.calls[0];
    expect(path).toBe(r.path);
    expect(blob).toBe(file);
    expect(meta.cacheControl).toBe(MASTER_CACHE_CONTROL);
    expect(meta.contentType).toBe("image/jpeg");
    const rec = r.record("https://x/photo.jpg?v=1");
    expect(rec).toMatchObject({ path: r.path, width: 4032, height: 3024, bytes: file.size, at: 1796000000000, by: "uid1", forUrl: "https://x/photo.jpg?v=1" });
    expect(Object.values(rec).includes(undefined)).toBe(false);
  });

  it("best-effort retries once, then gives null (never throws)", async () => {
    const file = await cameraJpeg(100, 100);
    const upload = vi.fn(async () => { throw new Error("offline"); });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await uploadPhotoMasterBestEffort("p1", file, {}, { now: () => 5, upload, pixelSize })).toBe(null);
    expect(upload).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe("helpers", () => {
  it("photoMasterPath refuses bad ids and stamps", () => {
    expect(photoMasterPath("p1", 10)).toBe("products/p1/master/10.jpg");
    expect(photoMasterPath("../x", 10)).toBe(null);
    expect(photoMasterPath("p1", 0)).toBe(null);
    expect(photoMasterPath("p1", 10, "../")).toBe("products/p1/master/10.jpg");
    expect(photoMasterPath("p1", 10, "jpg", "ab12")).toBe("products/p1/master/10-ab12.jpg");
    expect(photoMasterPath("p1", 10, "jpg", "../x")).toBe("products/p1/master/10.jpg");
  });
  it("masterFormat sniffs bytes", () => {
    expect(masterFormat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])).kind).toBe("jpeg");
    expect(masterFormat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])).kind).toBe("png");
    expect(masterFormat(new Uint8Array(4), { name: "a.dng", type: "image/x-adobe-dng" })).toMatchObject({ kind: "other", ext: "dng", contentType: "image/x-adobe-dng" });
  });
  it("exifOrientation reads 1 when absent", async () => {
    const f = await cameraJpeg(10, 10);
    expect(exifOrientation(new Uint8Array(await f.arrayBuffer()))).toBe(1);
    expect(exifOrientation(new Uint8Array([1, 2, 3]))).toBe(1);
  });
  it("masterBacksCurrentPhoto only for the photo it was taken for", () => {
    const p = { photoMaster: { path: "products/p1/master/1.jpg", forUrl: "u1" } };
    expect(masterBacksCurrentPhoto(p, "u1")).toBe(true);
    expect(masterBacksCurrentPhoto(p, "u2")).toBe(false);
    expect(masterBacksCurrentPhoto({}, "u1")).toBe(false);
    expect(masterBacksCurrentPhoto({ photoMaster: { forUrl: "u1" } }, "u1")).toBe(false);
  });
  it("masterHistoryExtra keeps the replaced master reachable", () => {
    expect(masterHistoryExtra({ photoMaster: { path: "a", forUrl: "u" } })).toEqual({ master: "a", masterForUrl: "u" });
    expect(masterHistoryExtra({})).toBe(null);
  });
  it("photoMasterRecord nulls missing values", () => {
    const r = photoMasterRecord({ contentType: "image/jpeg", bytes: 3 }, { path: "x", at: 1 });
    expect(Object.values(r).includes(undefined)).toBe(false);
  });
});
