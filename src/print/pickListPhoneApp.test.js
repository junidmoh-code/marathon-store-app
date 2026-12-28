// The pick list in the phone apps: nothing is opened (on Android it would replace the app), and the words say where to print. Browsers as before.
import { afterEach, expect, it, vi } from "vitest";
import { openPickList, pickListProblem } from "./pickList.js";
const spec = { title: "T", route: "A → B", generatedBy: "x", groups: [] };
const set = (userAgent, open) => { vi.stubGlobal("navigator", { userAgent }); vi.stubGlobal("window", { open }); };
afterEach(() => vi.unstubAllGlobals());
it("phone app: opens nothing and says it cannot print", () => {
  const open = vi.fn(); set("Mozilla/5.0 (Linux; Android 16) MarathonSkyApp/1.0", open);
  expect(openPickList(spec)).toBe(false); expect(open).not.toHaveBeenCalled(); expect(pickListProblem()).toContain("cannot print");
});
it("browser: a new tab as before; a blocked one says so in the same words as before", () => {
  const doc = { open: vi.fn(), write: vi.fn(), close: vi.fn() }, open = vi.fn(() => ({ document: doc })); set("Mozilla/5.0 (iPhone) Safari/604.1", open);
  expect(openPickList(spec)).toBe(true); expect(open).toHaveBeenCalledWith("", "_blank"); expect(doc.write).toHaveBeenCalledTimes(1);
  set("Mozilla/5.0 (iPhone) Safari/604.1", () => null);
  expect(openPickList(spec)).toBe(false); expect(pickListProblem()).toBe("popup blocked — allow popups for this site and retry");
});

it("a pick list that did not print gets no tick line above its failure", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../components/stock/MoveExcess.jsx", import.meta.url), "utf8");
  expect(src).toContain("failed: [pickListProblem()], print: true");
  expect(src).toMatch(/\{!lastResult\.print && <span[^\n]*✓<\/span>\}/);
});
