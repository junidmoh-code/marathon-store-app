// The browser's HEIC leg converts at FULL size: heicTo gets no `options`
// (where a resize hint would go) and the master quality.
import { describe, it, expect, vi } from "vitest";

const heicTo = vi.fn(async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }));
vi.mock("heic-to", () => ({ heicTo }));
vi.mock("../firebase", () => ({ storage: {} }));
vi.mock("firebase/storage", () => ({ ref: () => ({}), uploadBytes: async () => {} }));

import { browserMasterDeps } from "./photoMasterBrowser.js";
import { MASTER_HEIC_JPEG_QUALITY } from "./photoMaster.js";

describe("browser HEIC → JPEG", () => {
  it("passes exactly blob/type/quality — no resize options", async () => {
    const file = new Blob([new Uint8Array(10)], { type: "image/heic" });
    await browserMasterDeps.heicToJpeg(file, MASTER_HEIC_JPEG_QUALITY);
    expect(heicTo).toHaveBeenCalledTimes(1);
    expect(heicTo.mock.calls[0][0]).toEqual({ blob: file, type: "image/jpeg", quality: MASTER_HEIC_JPEG_QUALITY });
  });
});
